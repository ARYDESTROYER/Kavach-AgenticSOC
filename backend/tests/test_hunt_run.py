"""Round 20 HUNT part 2 (SPEC 5.2, 9.1 items 55, 56, 58 to 62): one run of the daily event
review, end to end over the HUNT evaluation corpus.

The run is driven by the real schedule tick (which claims the fire date and submits the
``hunt_run`` job) and the real job runner's ``_execute``. It reads the corpus's two
Elasticsearch sources through the real connector and the push source from its ring, writes
the report's two documents, the index, the day record, the lead day document, the lead index
and the metrics month, and finishes the job with the report's state (HUNT-D43)."""

from __future__ import annotations

import asyncio
from datetime import timedelta
from typing import Any

import pytest

from app.constants import JobStatus
from app.engine import hunt_run as hr
from app.engine import hunt_schedule as sched
from app.engine.hunt_jobs import JobNotCreated
from app.state import AppState
from app.stores.hunts import SCHEDULE_KEY, hunt_store_for
from hunt_run_support import audit_rows, day0, enable, make_state, report, scheduled_run

NATIVE_AND_RING = ("corpus-siem", "corpus-edr", "corpus-ring")


@pytest.fixture
def run() -> Any:
    loop = asyncio.new_event_loop()
    yield loop.run_until_complete
    loop.close()


async def _schedule(state: AppState) -> dict[str, Any]:
    return sched.with_defaults(await hunt_store_for(state.kv).read(SCHEDULE_KEY))


async def _claimed_job(state: AppState) -> tuple[Any, str, str]:
    """Claim and submit the fire date's run without executing it: ``(job, token, run_id)``."""
    d0 = day0()
    await enable(state, d0 + timedelta(minutes=30))
    result = await sched.tick(state, now=d0 + timedelta(hours=6, minutes=1))
    assert result.submitted
    run_id = str((await _schedule(state))["active_run"]["run_id"])
    claimed = await state.jobs.claim_next("worker-hunt", lease_millis=300_000)
    assert claimed is not None
    return claimed[0], claimed[1], run_id


# --------------------------------------------------------------------------- #
# A whole run
# --------------------------------------------------------------------------- #
def test_a_scheduled_run_writes_every_document_and_follows_the_report(run) -> None:
    async def go() -> None:
        state, _stack = await make_state(0)
        job, run_id = await scheduled_run(state)
        rep = await report(state, run_id)
        # The legacy store declares no events feed: it is skipped and listed, so partial.
        assert rep["state"] == "partial" and job.status == JobStatus.PARTIAL
        skipped = {s["source_id"]: s["skipped_reason"] for s in rep["sources"] if not s["read"]}
        assert skipped == {"corpus-undeclared": "no_event_feed"}
        assert [s["slot"] for s in rep["slots"]] == [1, 2, 3, 4, 5, 6]
        assert all(s["outcome"] != "not_run" for s in rep["slots"])
        assert rep["leads"] and len(rep["leads"]) <= 40
        assert sum(1 for lead in rep["leads"] if lead["review_sample"]) == min(3, len(rep["leads"]))
        assert all(lead["lead_id"] == f"{run_id}.{lead['lead_key']}" for lead in rep["leads"])
        assert job.result.kind == "hunt_run" and job.result.counts["leads"] == len(rep["leads"])
        assert rep["random_review"]["seeds"] and rep["random_review"]["n_actual"] > 0
        store = hunt_store_for(state.kv)
        index = await store.read("index")
        assert [r["run_id"] for r in index["rows"]] == [run_id]
        assert index["rows"][0]["state"] == "partial" and index["rows"][0]["leads"] == len(rep["leads"])
        doc = await _schedule(state)
        assert doc["active_run"] is None
        day = sched.day_record(doc, day0().date().isoformat())
        assert day["state"] == "partial" and day["leads"] == len(rep["leads"]) and day["run_id"] == run_id
        assert len((await store.read(f"l-{rep['reviewed_date']}"))["rows"]) == len(rep["leads"])
        assert len((await store.read("lead_index"))["keys"]) == len(rep["leads"])
        month = await store.read(f"m-{rep['reviewed_date'][:7]}")
        assert month["days"][rep["reviewed_date"]]["runs"] == 1
        assert "_pending" not in (await store.read(f"r-{run_id}"))
        slot_rows = await audit_rows(state, action="hunt.slot_finished")
        assert len(slot_rows) == 6 and all(r["actor"] == "daily_event_review" for r in slot_rows)

    run(go())


def test_a_second_run_reads_seen_in_earlier_reports(run) -> None:
    async def go() -> None:
        state, _stack = await make_state(0, sources=NATIVE_AND_RING)
        _job, first = await scheduled_run(state)
        first_keys = {lead["lead_key"] for lead in (await report(state, first))["leads"]}
        # A manual run over the same day.
        run_id, _job_id = await hr.start_manual(state, actor="", generation="", context=None,
                                                now=day0() + timedelta(hours=7))
        claimed = await state.jobs.claim_next("worker-hunt", lease_millis=300_000)
        await state.job_runner._execute(*claimed)  # noqa: SLF001
        second = await report(state, run_id)
        again = [lead for lead in second["leads"] if lead["lead_key"] in first_keys]
        assert all(not lead["new"] and lead["earlier_reports"] >= 1 and lead["first_report_date"]
                   for lead in again)

    run(go())


def test_only_readable_sources_succeed(run) -> None:
    async def go() -> None:
        state, _stack = await make_state(0, sources=NATIVE_AND_RING)
        job, run_id = await scheduled_run(state)
        rep = await report(state, run_id)
        assert rep["state"] == "succeeded" and job.status == JobStatus.SUCCEEDED
        assert job.failures == []

    run(go())


def test_no_readable_source_fails_with_its_code(run) -> None:
    async def go() -> None:
        state, _stack = await make_state(0, sources=("corpus-undeclared",))
        job, run_id = await scheduled_run(state)
        assert job.status == JobStatus.FAILED
        assert job.failures[-1].reason.startswith("hunt_no_readable_source: No selected source could be read.")
        rep = await report(state, run_id)
        assert rep["state"] == "failed" and rep["failure_code"] == "hunt_no_readable_source"
        doc = await _schedule(state)
        assert doc["active_run"] is None
        day = sched.day_record(doc, day0().date().isoformat())
        assert (day["state"], day["reason"]) == ("failed", "hunt_no_readable_source")

    run(go())


def test_a_read_limit_ends_the_job_partial(run, monkeypatch) -> None:
    async def go() -> None:
        state, _stack = await make_state(0, sources=NATIVE_AND_RING)

        async def no_reads(run_: Any, slot: Any) -> None:
            slot.outcome, slot.not_run_reason = "not_run", "read_limit"
            run_.flag("read_limit")

        monkeypatch.setattr(hr, "slot_rare", no_reads)
        job, run_id = await scheduled_run(state)
        rep = await report(state, run_id)
        rare = next(s for s in rep["slots"] if s["slot"] == 3)
        assert (rare["outcome"], rare["not_run_reason"]) == ("not_run", "read_limit")
        assert rep["state"] == "partial" and job.status == JobStatus.PARTIAL

    run(go())


# --------------------------------------------------------------------------- #
# Runs that stop
# --------------------------------------------------------------------------- #
def test_a_run_after_a_factory_reset_is_superseded_and_writes_nothing(run) -> None:
    async def go() -> None:
        state, _stack = await make_state(0)
        job, token, run_id = await _claimed_job(state)
        await hunt_store_for(state.kv).blank(SCHEDULE_KEY)
        await state.job_runner._execute(job, token)  # noqa: SLF001
        final = await state.jobs.get(job.job_id)
        assert final.status == JobStatus.FAILED
        assert final.failures[-1].reason.startswith("hunt_superseded")
        assert await hunt_store_for(state.kv).read_report(run_id) is None
        assert (await hunt_store_for(state.kv).read(SCHEDULE_KEY)) == {}

    run(go())


def test_a_cancelled_run_ends_cancelled_and_clears_the_active_run(run) -> None:
    async def go() -> None:
        state, _stack = await make_state(0)
        job, token, _run_id = await _claimed_job(state)
        await state.jobs.request_cancel(job.job_id, job.actor, job.actor_generation)
        await state.job_runner._execute(job, token)  # noqa: SLF001
        final = await state.jobs.get(job.job_id)
        assert final.status == JobStatus.CANCELLED
        doc = await _schedule(state)
        assert doc["active_run"] is None
        day = sched.day_record(doc, day0().date().isoformat())
        assert (day["state"], day["reason"]) == ("failed", "cancelled")

    run(go())


def test_demo_mode_mid_run_records_the_day_missed(run, monkeypatch) -> None:
    async def go() -> None:
        state, _stack = await make_state(0)
        job, token, _run_id = await _claimed_job(state)
        monkeypatch.setattr(AppState, "demo_active", property(lambda self: True))
        await state.job_runner._execute(job, token)  # noqa: SLF001
        monkeypatch.undo()
        final = await state.jobs.get(job.job_id)
        assert final.status == JobStatus.FAILED and final.failures[-1].reason.startswith("job_demo_mode")
        doc = await _schedule(state)
        day = sched.day_record(doc, day0().date().isoformat())
        assert (day["state"], day["reason"], day["audit_pending"]) == ("missed", "demo", False)
        assert doc["active_run"] is None
        assert len(await audit_rows(state, action="hunt.day_missed")) == 1

    run(go())


@pytest.mark.parametrize("status,code,paused", [("lost", "hunt_owner_lost", True),
                                                ("unknown", "hunt_owner_unverified", False)])
def test_an_owner_lost_mid_run(run, monkeypatch, status: str, code: str, paused: bool) -> None:
    async def go() -> None:
        state, _stack = await make_state(0)
        job, token, run_id = await _claimed_job(state)
        lost = {"value": False}
        real = hr.slot_indicators

        async def sweep_then_lose(run_: Any, slot: Any) -> None:
            await real(run_, slot)
            lost["value"] = True  # the owner is lost before the second method's boundary

        async def alive(_job: Any) -> bool:
            return not lost["value"]

        async def check(*_a: Any, **_k: Any) -> sched.OwnerCheck:
            return sched.OwnerCheck(status if lost["value"] else "alive")

        monkeypatch.setattr(hr, "slot_indicators", sweep_then_lose)
        monkeypatch.setattr(state.job_runner, "_permission_alive", alive)
        monkeypatch.setattr(sched, "owner_check", check)
        await state.job_runner._execute(job, token)  # noqa: SLF001
        final = await state.jobs.get(job.job_id)
        assert final.status == JobStatus.FAILED and final.failures[-1].reason.startswith(code)
        rep = await report(state, run_id)
        assert rep["state"] == "failed" and rep["failure_code"] == code
        assert [s["slot"] for s in rep["slots"]] == [1]  # what was read is kept
        doc = await _schedule(state)
        assert doc["active_run"] is None
        assert (doc["state"] == "paused") is paused
        assert len(await audit_rows(state, action="hunt.schedule_paused")) == (1 if paused else 0)

    run(go())


def test_a_restart_fails_the_method_in_flight_and_runs_the_rest(run) -> None:
    async def go() -> None:
        state, _stack = await make_state(0, sources=NATIVE_AND_RING)
        job, token, run_id = await _claimed_job(state)
        # The worker that held the lease died while slot 2 was running: the recovery marks
        # it failed (``stores/jobs.py``), and the new worker resumes the rest.
        await state.jobs.begin_item(job.job_id, token, "first_seen")
        await state.jobs.complete_item(job.job_id, token, "first_seen", error="worker interrupted")
        current = await state.jobs.get(job.job_id)
        await state.job_runner._execute(current, token)  # noqa: SLF001
        final = await state.jobs.get(job.job_id)
        rep = await report(state, run_id)
        slot2 = next(s for s in rep["slots"] if s["slot"] == 2)
        assert slot2["outcome"] == "inconclusive" and "slot_interrupted" in rep["partial_flags"]
        assert [s["slot"] for s in rep["slots"]] == [1, 2, 3, 4, 5, 6]
        assert rep["state"] == "partial" and final.status == JobStatus.PARTIAL

    run(go())


def test_the_time_limit_stops_the_remaining_methods(run, monkeypatch) -> None:
    async def go() -> None:
        state, _stack = await make_state(0, sources=NATIVE_AND_RING)
        real = hr.slot_rare

        async def slow(run_: Any, slot: Any) -> None:
            await real(run_, slot)
            run_.started_at = run_.started_at - timedelta(hours=3)

        monkeypatch.setattr(hr, "slot_rare", slow)
        job, run_id = await scheduled_run(state)
        rep = await report(state, run_id)
        later = [s for s in rep["slots"] if s["slot"] > 3]
        assert later and all((s["outcome"], s["not_run_reason"]) == ("not_run", "time_limit") for s in later)
        assert rep["failure_code"] == "hunt_time_limit" and rep["state"] == "partial"
        assert job.status == JobStatus.PARTIAL

    run(go())


# --------------------------------------------------------------------------- #
# Run now (HUNT-D30)
# --------------------------------------------------------------------------- #
def test_run_now_takes_the_allowance_and_one_run_at_a_time(run) -> None:
    async def go() -> None:
        state, _stack = await make_state(0, sources=NATIVE_AND_RING, plan={"max_manual_runs_per_day": 2})
        now = day0() + timedelta(hours=7)
        first, _ = await hr.start_manual(state, actor="", generation="", context=None, now=now)
        with pytest.raises(hr.ManualRunRefused) as busy:
            await hr.start_manual(state, actor="", generation="", context=None, now=now)
        assert (busy.value.status, busy.value.code) == (409, "hunt_running")
        claimed = await state.jobs.claim_next("worker-hunt", lease_millis=300_000)
        await state.job_runner._execute(*claimed)  # noqa: SLF001
        await hr.start_manual(state, actor="", generation="", context=None, now=now)
        claimed = await state.jobs.claim_next("worker-hunt", lease_millis=300_000)
        await state.job_runner._execute(*claimed)  # noqa: SLF001
        with pytest.raises(hr.ManualRunRefused) as spent:
            await hr.start_manual(state, actor="", generation="", context=None, now=now)
        assert (spent.value.status, spent.value.code) == (429, "hunt_runs_exhausted")
        assert spent.value.message == "You have used today's 2 manual runs."
        rows = await audit_rows(state, action="hunt.run_requested")
        assert len(rows) == 2
        assert (await report(state, first))["kind"] == "manual"

    run(go())


@pytest.mark.parametrize(("limit", "schedule_on", "message"), [
    (0, False, "Run now is off: Manual runs a day is set to 0."),
    (0, True, "Run now is off: Manual runs a day is set to 0. The scheduled run still runs at 06:00 (UTC)."),
    (1, False, "You have used today's manual run."),
    (1, True, "You have used today's manual run. The scheduled run still runs at 06:00 (UTC)."),
    (2, False, "You have used today's 2 manual runs."),
    (2, True, "You have used today's 2 manual runs. The scheduled run still runs at 06:00 (UTC)."),
])
def test_the_manual_runs_refusal_reads_right_for_every_limit(run, limit, schedule_on, message) -> None:
    """DOC-6: at 0 nobody has used anything (Run now is off), at 1 there is no count, and
    the scheduled run's time follows while the schedule is on."""
    async def go() -> None:
        state, _stack = await make_state(0, sources=NATIVE_AND_RING, plan={"max_manual_runs_per_day": limit})
        now = day0() + timedelta(hours=7)
        if schedule_on:
            await enable(state, day0() + timedelta(minutes=30))
        store = hunt_store_for(state.kv)

        def used(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
            doc = sched.with_defaults(payload)
            doc["manual_runs"] = {"day": now.date().isoformat(), "count": limit}
            return doc

        await store.mutate(SCHEDULE_KEY, used)
        with pytest.raises(hr.ManualRunRefused) as refused:
            await hr.start_manual(state, actor="", generation="", context=None, now=now)
        assert (refused.value.status, refused.value.code) == (429, "hunt_runs_exhausted")
        assert refused.value.message == message
        assert (await _schedule(state))["active_run"] is None

    run(go())


def test_run_now_refunds_the_allowance_when_the_job_cannot_be_created(run, monkeypatch) -> None:
    async def go() -> None:
        state, _stack = await make_state(0, sources=NATIVE_AND_RING)

        async def refuse(*_a: Any, **_k: Any) -> Any:
            raise JobNotCreated("JobCapacityError")

        import app.engine.hunt_jobs as hj

        monkeypatch.setattr(hj, "submit_manual", refuse)
        with pytest.raises(hr.ManualRunRefused) as refused:
            await hr.start_manual(state, actor="", generation="", context=None, now=day0() + timedelta(hours=7))
        assert (refused.value.status, refused.value.code) == (503, "hunt_store_unavailable")
        doc = await _schedule(state)
        assert doc["active_run"] is None
        assert sched.manual_runs_today(doc, day0() + timedelta(hours=7)) == 0
        assert len(await audit_rows(state, action="hunt.run_request_failed")) == 1

    run(go())


# --------------------------------------------------------------------------- #
# Notices and the Standup (9.1 items 59, 61)
# --------------------------------------------------------------------------- #
def test_a_run_sends_one_report_notice_and_no_generic_job_row(run) -> None:
    async def go() -> None:
        state, _stack = await make_state(0, sources=NATIVE_AND_RING)
        _job, run_id = await scheduled_run(state)
        items, _total = await state.real_inbox.list_for_user("")
        hunt = [i for i in items if i.category == "hunt_report"]
        assert len(hunt) == 1 and hunt[0].url == f"#/hunts?run={run_id}"
        assert hunt[0].body.startswith("Daily event review of ")
        assert not [i for i in items if i.category == "jobs" and "hunt" in (i.title or "").lower()]
        from app.engine.hunt_standup import daily_review, drop_cache

        drop_cache()
        line = await daily_review(state)
        assert line is not None and line["run_id"] == run_id and line["state"] == "succeeded"

    run(go())


# --------------------------------------------------------------------------- #
# HUNT part 2 review fixes (HUNT2-R1, R6, R7)
# --------------------------------------------------------------------------- #
def _count_reads(stack: Any) -> list[str]:
    """Spy on every corpus client's log searches: the source of each read sent."""
    sent: list[str] = []
    for sid, client in stack.clients.items():
        real = client.search_logs

        async def spy(pattern: Any, body: Any, _real: Any = real, _sid: str = sid, **kw: Any) -> Any:
            sent.append(_sid)
            return await _real(pattern, body, **kw)

        client.search_logs = spy
    return sent


def test_a_claimed_run_reads_nothing_once_the_schedule_is_off(run) -> None:
    async def go() -> None:
        state, stack = await make_state(0)
        job, token, run_id = await _claimed_job(state)
        sent = _count_reads(stack)
        store = hunt_store_for(state.kv)
        # Turned off by a write that left the claim (another process, or a write before the fix).
        await store.mutate(SCHEDULE_KEY, lambda p, r: {**sched.with_defaults(p), "state": "off"})
        result = await sched.tick(state, now=day0() + timedelta(hours=6, minutes=3))
        assert result.submitted is None
        await state.job_runner._execute(job, token)  # noqa: SLF001
        assert sent == []
        assert [r for r in await audit_rows(state, action_type="es_query")] == []
        final = await state.jobs.get(job.job_id)
        assert final.status == JobStatus.CANCELLED
        doc = await _schedule(state)
        assert doc["active_run"] is None
        day = sched.day_record(doc, day0().date().isoformat())
        assert (day["state"], day["reason"]) == ("failed", "cancelled")
        assert await store.read_report(run_id) is None

    run(go())


def test_a_run_stops_at_its_next_boundary_once_the_review_is_re_enabled(run, monkeypatch) -> None:
    async def go() -> None:
        state, stack = await make_state(0)
        job, token, run_id = await _claimed_job(state)
        real = hr.slot_indicators

        async def then_re_enable(run_: Any, slot: Any) -> None:
            await real(run_, slot)
            await enable(state, day0() + timedelta(hours=6, minutes=2))

        monkeypatch.setattr(hr, "slot_indicators", then_re_enable)
        sent = _count_reads(stack)
        await state.job_runner._execute(job, token)  # noqa: SLF001
        rep = await report(state, run_id)
        assert (rep["state"], rep["failure_code"]) == ("failed", "cancelled")
        assert [s["slot"] for s in rep["slots"]] == [1]
        assert set(rep["reads"]["by_slot"]) <= {"1"} and len(sent) == rep["reads"]["by_source"].get(
            "corpus-siem", 0) + rep["reads"]["by_source"].get("corpus-edr", 0)
        final = await state.jobs.get(job.job_id)
        assert final.status == JobStatus.CANCELLED
        assert (await _schedule(state))["active_run"] is None

    run(go())


def test_a_slot_turned_off_after_the_job_was_created_reads_not_run_off(run) -> None:
    async def go() -> None:
        state, _stack = await make_state(0)
        job, token, run_id = await _claimed_job(state)
        assert "rare" in job.item_states
        prefs = state.prefs.model_copy(deep=True)
        prefs.hunting.slots = prefs.hunting.slots.model_copy(update={"rare": False})
        await state.update_prefs(prefs)
        await state.job_runner._execute(job, token)  # noqa: SLF001
        rep = await report(state, run_id)
        rare = next(s for s in rep["slots"] if s["slot"] == 3)
        assert (rare["outcome"], rare["not_run_reason"], rare["reads"]) == ("not_run", "off", 0)
        assert "3" not in rep["reads"]["by_slot"]
        # The read plan the run recorded reserves nothing for the slot it did not run.
        assert "rare" not in rep["plan"]["reserved"] or rep["plan"]["reserved"]["rare"] == 0

    run(go())


def test_a_cases_reset_during_a_run_leaves_no_report(run, monkeypatch) -> None:
    async def go() -> None:
        from app.engine.reset import reset_service

        state, _stack = await make_state(0)
        job, token, run_id = await _claimed_job(state)
        store = hunt_store_for(state.kv)
        real = hr.slot_first_seen

        async def reset_during(run_: Any, slot: Any) -> None:
            await real(run_, slot)
            await reset_service(state, "cases")
            assert await store.read_report(run_id) is None

        monkeypatch.setattr(hr, "slot_first_seen", reset_during)
        await state.job_runner._execute(job, token)  # noqa: SLF001
        assert await store.read_report(run_id) is None
        assert (await store.read("index")).get("rows") in (None, [])
        final = await state.jobs.get(job.job_id)
        assert final.status in (JobStatus.CANCELLED, JobStatus.FAILED)

    run(go())


def test_the_scope_names_only_the_events_feeds_it_reads() -> None:
    """HUNT-D3: the review reads a source's declared Events feeds only, so a source's alerts
    feed (and an ignore feed, or one that declares no role) is not listed as read."""
    from types import SimpleNamespace

    from app.config import IndexPattern

    feeds = [
        IndexPattern(id="alerts", pattern="logs-alerts-*", role="alerts", label="Detections"),
        IndexPattern(id="events", pattern="logs-*", role="events", label="ECS event logs"),
        IndexPattern(id="muted", pattern="logs-noise-*", role="ignore", label="Noise"),
        IndexPattern(id="legacy", pattern="legacy-*", label="Legacy"),
    ]
    src = SimpleNamespace(source_id="siem", name="SIEM", mode="native", feeds=feeds, skipped_reason=None)
    entry = hr._scope_entry(None, src, None)  # noqa: SLF001
    assert entry["feeds"] == [{"feed_id": "events", "label": "ECS event logs"}]

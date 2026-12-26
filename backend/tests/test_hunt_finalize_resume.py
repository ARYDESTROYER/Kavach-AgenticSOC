"""Round 20 HUNT (SPEC 5.2, HUNT-D43): a ``hunt_run`` job that resumes after a restart never
loses or recounts a finished report's work.

The process is stopped at a chosen point of ``finalize`` (a ``BaseException`` that no handler
catches, as a killed process leaves the job: running, its lease held and ``finalize``
processing). The lease is then expired and the job claimed again, as lease recovery does
(``stores/jobs.py`` marks the interrupted ``finalize`` item failed), and run on the real runner.

After the resume the report keeps its leads; the lead day rows, the lead index, the index row
and the metrics month count the run exactly once; the notice is sent once; and the job ends
with the report's own state."""

from __future__ import annotations

import asyncio
from collections import Counter
from typing import Any

import pytest
from hunt_run_support import day0, make_state, purge_on_the_fire_date, report
from test_hunt_run import _claimed_job

from app.constants import JobStatus
from app.engine import hunt_run as hr
from app.engine import hunt_schedule as sched
from app.state import AppState
from app.stores.hunts import SCHEDULE_KEY, hunt_store_for

NATIVE_AND_RING = ("corpus-siem", "corpus-edr", "corpus-ring")
STATUS = {"succeeded": JobStatus.SUCCEEDED, "partial": JobStatus.PARTIAL, "failed": JobStatus.FAILED}


class _Crash(BaseException):
    """The process stops here: nothing in the handler or the runner catches it."""


@pytest.fixture(autouse=True)
def _purge_on_the_fire_date(monkeypatch: pytest.MonkeyPatch) -> None:
    # Ruling I46: the metrics months these cases read are the corpus's (December 2026).
    purge_on_the_fire_date(monkeypatch)


@pytest.fixture
def run() -> Any:
    loop = asyncio.new_event_loop()
    yield loop.run_until_complete
    loop.close()


def _stop_at(monkeypatch: pytest.MonkeyPatch, name: str, *, after: bool, call: int = 1) -> dict[str, int]:
    """Stop the process at the ``call``-th call of ``hunt_run.<name>`` (before it, or after it
    has done its work)."""
    real = getattr(hr, name)
    seen = {"calls": 0, "stops": 0}

    async def wrapped(*args: Any, **kwargs: Any) -> Any:
        seen["calls"] += 1
        here = seen["calls"] == call
        if here and not after:
            seen["stops"] += 1
            raise _Crash(name)
        result = await real(*args, **kwargs)
        if here and after:
            seen["stops"] += 1
            raise _Crash(name)
        return result

    monkeypatch.setattr(hr, name, wrapped)
    return seen


async def _crash(state: AppState, job: Any, token: str) -> None:
    with pytest.raises(_Crash):
        await state.job_runner._execute(job, token)  # noqa: SLF001
    held = await state.jobs.get(job.job_id)
    assert held.status == JobStatus.RUNNING and held.item_states["finalize"] == "processing"


async def _resume(state: AppState, job_id: str) -> Any:
    """Expire the lease and claim the job again, as lease recovery does, then run it."""
    doc = await state.kv.get_strict("jobs", "jobs")
    doc["jobs"][job_id]["lease_expires_at_millis"] = 0
    await state.kv.put_strict("jobs", "jobs", doc)
    claimed = await state.jobs.claim_next("worker-after-restart", lease_millis=300_000)
    assert claimed is not None and claimed[0].job_id == job_id
    await state.job_runner._execute(*claimed)  # noqa: SLF001
    return await state.jobs.get(job_id)


async def _notices(state: AppState, run_id: str) -> int:
    items, _total = await state.real_inbox.list_for_user("")
    return sum(1 for i in items if i.category == "hunt_report" and i.url == f"#/hunts?run={run_id}")


async def _counted_once(state: AppState, run_id: str, leads: list[dict[str, Any]]) -> None:
    """The run's leads are in every document exactly once."""
    store = hunt_store_for(state.kv)
    rep = await report(state, run_id)
    reviewed = rep["reviewed_date"]
    keys = sorted(lead["lead_key"] for lead in leads)
    assert keys and sorted(lead["lead_key"] for lead in rep["leads"]) == keys
    day = await store.read(f"l-{reviewed}")
    rows = [r for r in day.get("rows") or [] if r.get("run_id") == run_id]
    assert sorted(r["lead_id"] for r in rows) == sorted(f"{run_id}.{k}" for k in keys)
    assert day.get("more_in_reports", 0) == 0
    index_keys = (await store.read("lead_index"))["keys"]
    assert {k: index_keys[k][2] for k in keys} == {k: 1 for k in keys}
    summaries = [r for r in (await store.read("index"))["rows"] if r["run_id"] == run_id]
    assert len(summaries) == 1 and summaries[0]["leads"] == len(keys) and summaries[0]["state"] == rep["state"]
    entry = (await store.read(f"m-{reviewed[:7]}"))["days"][reviewed]
    assert entry["runs"] == 1 and len(entry["per_run"]) == 1
    assert entry["reads"] == rep["reads"]["used"] and entry["per_run"][0][0] == rep["reads"]["used"]
    assert entry["all"][0] == len(keys) and entry["all"][1] == sum(1 for x in rep["leads"] if x["new"])
    assert {slot: sum(v.values()) for slot, v in entry["outcomes"].items()} == {
        str(s["slot"]): 1 for s in rep["slots"]}
    families = {1: "indicators", 2: "first_seen", 3: "rare", 4: "random"}
    ran = Counter(s.get("hunt_id") or families.get(s["slot"]) for s in rep["slots"] if s["outcome"] != "not_run")
    ran.pop(None, None)
    assert entry["mr"] == dict(ran)
    assert await _notices(state, run_id) == 1
    doc = sched.with_defaults(await store.read(SCHEDULE_KEY))
    assert doc["active_run"] is None
    record = sched.day_record(doc, day0().date().isoformat())
    assert (record["state"], record["leads"]) == (rep["state"], len(keys))


def _private_free(rep: dict[str, Any]) -> None:
    assert not [k for k in rep if str(k).startswith("_")]


# --------------------------------------------------------------------------- #
# A stop after the report's save, before the day is ended
# --------------------------------------------------------------------------- #
def test_a_resume_after_the_report_was_saved_keeps_its_leads_and_counts_once(run, monkeypatch) -> None:
    async def go() -> None:
        state, _stack = await make_state(0, sources=NATIVE_AND_RING)
        job, token, run_id = await _claimed_job(state)
        _stop_at(monkeypatch, "_write_lead_rows", after=False)
        await _crash(state, job, token)
        saved = await report(state, run_id)
        assert saved["state"] == "succeeded" and saved["leads"]
        final = await _resume(state, job.job_id)
        rep = await report(state, run_id)
        assert rep["state"] == "succeeded" and final.status == JobStatus.SUCCEEDED
        assert [(x["lead_key"], x["new"], x["score"]) for x in rep["leads"]] == \
            [(x["lead_key"], x["new"], x["score"]) for x in saved["leads"]]
        assert not [f for f in final.failures if f.reason.startswith("hunt_")]
        assert final.result.counts["leads"] == len(rep["leads"])
        _private_free(rep)
        await _counted_once(state, run_id, saved["leads"])

    run(go())


@pytest.mark.parametrize("step", ["_write_lead_rows", "_update_lead_index", "_update_index", "_update_metrics"])
def test_a_resume_after_a_step_was_applied_counts_it_once(run, monkeypatch, step: str) -> None:
    async def go() -> None:
        state, _stack = await make_state(0, sources=NATIVE_AND_RING)
        job, token, run_id = await _claimed_job(state)
        _stop_at(monkeypatch, step, after=True)
        await _crash(state, job, token)
        saved = await report(state, run_id)
        final = await _resume(state, job.job_id)
        rep = await report(state, run_id)
        assert final.status == STATUS[rep["state"]] == JobStatus.SUCCEEDED
        await _counted_once(state, run_id, saved["leads"])

    run(go())


def test_a_lead_graded_before_the_resume_keeps_its_grade(run, monkeypatch) -> None:
    """The lead rows were written, then a person graded one before the job resumed: the
    resume never writes the rows again."""
    async def go() -> None:
        from app.engine.hunt_leads import find_lead, grade_lead

        state, _stack = await make_state(0, sources=NATIVE_AND_RING)
        job, token, run_id = await _claimed_job(state)
        _stop_at(monkeypatch, "_write_lead_rows", after=True)
        await _crash(state, job, token)
        saved = await report(state, run_id)
        store = hunt_store_for(state.kv)
        lead_id = saved["leads"][0]["lead_id"]
        await grade_lead(store, await find_lead(store, lead_id), "useful", actor="")
        await _resume(state, job.job_id)
        rows = {r["lead_id"]: r for r in (await store.read(f"l-{saved['reviewed_date']}"))["rows"]}
        assert (rows[lead_id]["state"], rows[lead_id]["grade"]) == ("graded", "useful")
        await _counted_once(state, run_id, saved["leads"])

    run(go())


def test_a_lead_graded_before_its_rows_were_written_keeps_its_grade(run, monkeypatch) -> None:
    """The report was saved (so it is shown with its leads) and the job stopped before it
    wrote the lead rows; a person graded a lead in that time, which gives the lead its row.
    The resume adds the run's other rows and keeps that one as the person left it, and the
    grade's counters move once."""
    async def go() -> None:
        from app.engine.hunt_leads import find_lead, grade_lead

        state, _stack = await make_state(0, sources=NATIVE_AND_RING)
        job, token, run_id = await _claimed_job(state)
        _stop_at(monkeypatch, "_write_lead_rows", after=False)
        await _crash(state, job, token)
        saved = await report(state, run_id)
        reviewed = saved["reviewed_date"]
        store = hunt_store_for(state.kv)
        sample = next(lead for lead in saved["leads"] if lead["review_sample"])
        await grade_lead(store, await find_lead(store, sample["lead_id"]), "useful", actor="")
        graded = (await store.read(f"m-{reviewed[:7]}"))["days"][reviewed]["all"]
        await _resume(state, job.job_id)
        rows = {r["lead_id"]: r for r in (await store.read(f"l-{reviewed}"))["rows"]}
        assert (rows[sample["lead_id"]]["state"], rows[sample["lead_id"]]["grade"]) == ("graded", "useful")
        assert sum(1 for r in rows.values() if r["state"] == "graded") == 1
        after = (await store.read(f"m-{reviewed[:7]}"))["days"][reviewed]["all"]
        assert after[2:] == graded[2:]  # the grade's counters, unchanged by the resume
        await _counted_once(state, run_id, saved["leads"])
        # A second grade replaces the first rather than counting it again.
        await grade_lead(store, await find_lead(store, sample["lead_id"]), "useful", actor="")
        assert (await store.read(f"m-{reviewed[:7]}"))["days"][reviewed]["all"] == after

    run(go())


@pytest.mark.parametrize("stop", ["cancel", "demo"])
def test_a_stop_met_by_the_resumed_job_does_not_fail_the_saved_report(run, monkeypatch, stop: str) -> None:
    """The resumed job's first checkpoint meets a cancellation or Demo Mode: the report's
    reads are done, so the job finishes its steps and ends with the report's state (never
    ``failed (cancelled)`` or a day ``missed``)."""
    async def go() -> None:
        state, _stack = await make_state(0, sources=NATIVE_AND_RING)
        job, token, run_id = await _claimed_job(state)
        _stop_at(monkeypatch, "_write_lead_rows", after=False)
        await _crash(state, job, token)
        saved = await report(state, run_id)
        if stop == "cancel":
            await state.jobs.request_cancel(job.job_id, job.actor, job.actor_generation)
        else:
            monkeypatch.setattr(AppState, "demo_active", property(lambda self: True))
        final = await _resume(state, job.job_id)
        monkeypatch.setattr(AppState, "demo_active", property(lambda self: False))
        rep = await report(state, run_id)
        assert (rep["state"], rep["failure_code"]) == ("succeeded", None)
        assert final.status == JobStatus.SUCCEEDED
        await _counted_once(state, run_id, saved["leads"])

    run(go())


# --------------------------------------------------------------------------- #
# A stop after the day was ended, before the job finished
# --------------------------------------------------------------------------- #
def test_a_resume_after_the_day_was_ended_finishes_with_the_report_state(run, monkeypatch) -> None:
    async def go() -> None:
        state, _stack = await make_state(0)
        job, token, run_id = await _claimed_job(state)
        _stop_at(monkeypatch, "_end_day", after=True)
        await _crash(state, job, token)
        store = hunt_store_for(state.kv)
        core_before = await store.read_doc(f"r-{run_id}")
        detail_before = await store.read_doc(f"x-{run_id}")
        schedule_before = await store.read(SCHEDULE_KEY)
        assert schedule_before["active_run"] is None
        final = await _resume(state, job.job_id)
        rep = await report(state, run_id)
        # The legacy store declares no events feed, so the report is partial (as without a stop).
        assert rep["state"] == "partial" and final.status == JobStatus.PARTIAL
        assert not [f for f in final.failures if f.reason.startswith("hunt_superseded")]
        assert await store.read_doc(f"r-{run_id}") == core_before
        assert await store.read_doc(f"x-{run_id}") == detail_before
        assert await store.read(SCHEDULE_KEY) == schedule_before
        await _counted_once(state, run_id, rep["leads"])

    run(go())


# --------------------------------------------------------------------------- #
# A run that stopped (Demo Mode, its owner) and saved its failed report, then a restart
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("when", ["before", "after"])
@pytest.mark.parametrize("cause", ["demo", "owner", "cancel"])
def test_a_resume_after_a_stopped_run_was_saved_keeps_its_end(run, monkeypatch, cause: str, when: str) -> None:
    """The run stopped mid-way and saved its failed report with what it read; the process
    stopped before (or just after) the day was ended. Demo Mode and the owner check have
    passed by the restart (a cancellation stays asked for): the resumed job runs no more
    methods, never rewrites the report, sends no second notice and ends with the stop's own
    status and code (not ``hunt_superseded``)."""
    async def go() -> None:
        from hunt_run_support import audit_rows

        state, _stack = await make_state(0, sources=NATIVE_AND_RING)
        job, token, run_id = await _claimed_job(state)
        on = {"value": False}
        real = hr.slot_rare if cause == "demo" else hr.slot_indicators

        async def then_stop(run_: Any, slot: Any) -> None:
            await real(run_, slot)
            on["value"] = True
            if cause == "cancel":
                await state.jobs.request_cancel(job.job_id, job.actor, job.actor_generation)

        status = JobStatus.CANCELLED if cause == "cancel" else JobStatus.FAILED
        if cause == "cancel":
            monkeypatch.setattr(hr, "slot_rare", then_stop)
            code, day = "cancelled", ("failed", "cancelled")
        elif cause == "demo":
            monkeypatch.setattr(hr, "slot_rare", then_stop)
            monkeypatch.setattr(AppState, "demo_active", property(lambda self: on["value"]))
            code, day = "job_demo_mode", ("missed", "demo")
        else:
            async def alive(_job: Any) -> bool:
                return not on["value"]

            async def check(*_a: Any, **_k: Any) -> sched.OwnerCheck:
                return sched.OwnerCheck("unknown" if on["value"] else "alive")

            monkeypatch.setattr(hr, "slot_indicators", then_stop)
            monkeypatch.setattr(state.job_runner, "_permission_alive", alive)
            monkeypatch.setattr(sched, "owner_check", check)
            code, day = "hunt_owner_unverified", ("failed", "hunt_owner_unverified")
        _stop_at(monkeypatch, "_end_day", after=when == "after")
        with pytest.raises(_Crash):
            await state.job_runner._execute(job, token)  # noqa: SLF001
        assert (await state.jobs.get(job.job_id)).status == JobStatus.RUNNING
        saved = await report(state, run_id)
        assert (saved["state"], saved["failure_code"]) == ("failed", code) and saved["leads"]
        store = hunt_store_for(state.kv)
        reviewed = saved["reviewed_date"]
        untouched = ("lead_index", f"m-{reviewed[:7]}", f"l-{reviewed}", f"r-{run_id}", f"x-{run_id}")
        before = {key: await store.read_doc(key) for key in untouched}
        on["value"] = False  # gone by the restart
        final = await _resume(state, job.job_id)
        rep = await report(state, run_id)
        assert (rep["state"], rep["failure_code"]) == ("failed", code)
        assert [(x["lead_key"], x["score"]) for x in rep["leads"]] == \
            [(x["lead_key"], x["score"]) for x in saved["leads"]]
        assert [s["slot"] for s in rep["slots"]] == [s["slot"] for s in saved["slots"]]
        _private_free(rep)
        assert final.status == status and final.failures[-1].reason.startswith(code)
        assert not [f for f in final.failures if f.reason.startswith("hunt_superseded")]
        assert final.result.counts["leads"] == len(rep["leads"])
        assert await _notices(state, run_id) == 1
        for key, doc in before.items():
            assert await store.read_doc(key) == doc, key
        summaries = [r for r in (await store.read("index"))["rows"] if r["run_id"] == run_id]
        assert len(summaries) == 1 and (summaries[0]["state"], summaries[0]["leads"]) == ("failed", len(rep["leads"]))
        doc = sched.with_defaults(await store.read(SCHEDULE_KEY))
        assert doc["active_run"] is None
        record = sched.day_record(doc, day0().date().isoformat())
        assert (record["state"], record["reason"]) == day
        assert len(await audit_rows(state, action="hunt.day_missed")) == (1 if cause == "demo" else 0)

    run(go())


# --------------------------------------------------------------------------- #
# Two stops in a row
# --------------------------------------------------------------------------- #
def test_two_resumes_in_a_row_still_count_once(run, monkeypatch) -> None:
    async def go() -> None:
        state, _stack = await make_state(0, sources=NATIVE_AND_RING)
        job, token, run_id = await _claimed_job(state)
        _stop_at(monkeypatch, "_write_lead_rows", after=True)
        _stop_at(monkeypatch, "_update_metrics", after=True)
        await _crash(state, job, token)
        saved = await report(state, run_id)
        doc = await state.kv.get_strict("jobs", "jobs")
        doc["jobs"][job.job_id]["lease_expires_at_millis"] = 0
        await state.kv.put_strict("jobs", "jobs", doc)
        claimed = await state.jobs.claim_next("worker-two", lease_millis=300_000)
        assert claimed is not None
        with pytest.raises(_Crash):
            await state.job_runner._execute(*claimed)  # noqa: SLF001
        final = await _resume(state, job.job_id)
        rep = await report(state, run_id)
        assert final.status == JobStatus.SUCCEEDED and rep["state"] == "succeeded"
        await _counted_once(state, run_id, saved["leads"])

    run(go())


def test_an_uninterrupted_run_counts_once_and_serves_no_private_field(run) -> None:
    async def go() -> None:
        from hunt_run_support import scheduled_run

        state, _stack = await make_state(0, sources=NATIVE_AND_RING)
        job, run_id = await scheduled_run(state)
        rep = await report(state, run_id)
        assert job.status == JobStatus.SUCCEEDED and job.failures == []
        _private_free(rep)
        await _counted_once(state, run_id, rep["leads"])
        exported = await hunt_store_for(state.kv).export_rows()
        for row in exported:
            if row["kind"] == "report":
                _private_free(row["report"])
        # The documents' bookkeeping of the runs they hold is not exported.
        months = [row["metrics"] for row in exported if row["kind"] == "metrics_month"]
        assert months and not [m for m in months if "applied_runs" in m]
        assert not [row for row in exported if "applied_runs" in row.get("row", {})]

    run(go())

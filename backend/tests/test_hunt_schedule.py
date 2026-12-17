"""Round 20 HUNT (SPEC 5.1, 4.8.1, 9.1 items 36 to 43): the daily event review's schedule loop.

One :func:`app.engine.hunt_schedule.tick` per test step with an injected clock, over a real
``AppState`` (in-memory Elasticsearch, the real ``hunts`` store, the real jobs registry):
enabling never looks back, the claim submits exactly one job with the fire date's
idempotency key, missed days carry their reason and exactly one audit row, ``active_run``
never sticks, and two loops racing on one store claim once."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest

from app.config import Secrets, SourceInstance
from app.constants import HUNTS_NS, JobKind, JobStatus, SourceType
from app.engine import hunt_schedule as sched
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.state import AppState
from app.stores.hunts import SCHEDULE_KEY, hunt_store_for

UTC = timezone.utc


def at(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=UTC)


async def make_state(*, days: list[str] | None = None, local_time: str = "06:00", zone: str = "UTC",
                     catch_up: int = 12) -> AppState:
    mock = MockProvider()
    state = AppState.create(secrets=Secrets(), es=InMemoryESClient(),
                            provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
    await state.startup(start_poller=False)
    prefs = state.prefs.model_copy(deep=True)
    prefs.setup_complete = True
    prefs.sources = [SourceInstance(id="siem", source_type=SourceType.ELASTICSEARCH, is_primary=True,
                                    config={"data_view_pattern": "logs-*"})]
    plan = prefs.hunting.model_copy(update={"sources": ["siem"]})
    plan.schedule = plan.schedule.model_copy(update={
        "days": days or list(sched.WEEKDAYS), "local_time": local_time, "timezone": zone, "catch_up_hours": catch_up})
    prefs.hunting = plan
    await state.update_prefs(prefs)
    return state


async def enable(state: AppState, when: datetime, *, owner: str = "", generation: str = "",
                 auth_off: bool | None = None) -> None:
    store = hunt_store_for(state.kv)

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc = sched.with_defaults(payload)
        doc.update({"state": "on", "owner": owner, "owner_display": owner, "owner_generation": generation,
                    "owner_auth_off": (not state.auth.is_enabled) if auth_off is None else auth_off,
                    "generation": int(doc["generation"]) + 1,
                    "enabled_at": sched.iso(when), "changed_at": sched.iso(when), "salt": sched.new_salt()})
        return doc

    await store.mutate(SCHEDULE_KEY, change)


async def schedule(state: AppState) -> dict[str, Any]:
    return sched.with_defaults(await hunt_store_for(state.kv).read(SCHEDULE_KEY))


async def audit_rows(state: AppState, action: str) -> list[dict[str, Any]]:
    rows = await state.control_audit.records(limit=500)
    return [r for r in rows if r.get("action") == action]


@pytest.fixture
def run() -> Any:
    loop = asyncio.new_event_loop()
    yield loop.run_until_complete
    loop.close()


def test_enabling_after_the_fire_time_claims_nothing_today(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-16T10:00:00"))
        result = await sched.tick(state, at("2026-12-16T10:01:00"))
        assert result.claimed is None and result.missed == []
        doc = await schedule(state)
        assert doc["days"] == []
        fire = sched.next_fire(state.prefs, now=at("2026-12-16T10:01:00"), enabled_at=at("2026-12-16T10:00:00"))
        assert fire is not None and fire.fire_date == "2026-12-17" and fire.reviewed_date == "2026-12-16"
        # Tomorrow's fire claims and submits one job.
        result = await sched.tick(state, at("2026-12-17T06:00:30"))
        assert result.claimed == "2026-12-17" and result.submitted
        doc = await schedule(state)
        record = sched.day_record(doc, "2026-12-17")
        assert record["state"] == "claimed" and record["reviewed_date"] == "2026-12-16"
        assert record["job_id"] == result.submitted
        job = await state.jobs.get(result.submitted)
        assert job.kind == JobKind.HUNT_RUN and job.params["reviewed_date"] == "2026-12-16"
        assert {(p.resource, p.action) for p in job.required_permissions} == set(sched.SCHEDULED_GRANTS)
        assert job.fresh_authorized_until_millis == 0
        assert doc["active_run"]["job_id"] == result.submitted
        # A second pass claims nothing more.
        again = await sched.tick(state, at("2026-12-17T06:02:00"))
        assert again.claimed is None and again.submitted is None
        await state.shutdown()

    run(go())


def test_enabling_on_a_sunday_records_no_missed_friday(run: Any) -> None:
    async def go() -> None:
        state = await make_state(days=["mon", "tue", "wed", "thu", "fri"])
        # 2026-12-20 is a Sunday.
        await enable(state, at("2026-12-20T09:00:00"))
        result = await sched.tick(state, at("2026-12-20T09:01:00"))
        assert result.missed == [] and (await schedule(state))["days"] == []
        await state.shutdown()

    run(go())


def test_re_enabling_after_30_days_records_no_missed_day(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-11-01T09:00:00"))
        store = hunt_store_for(state.kv)
        await store.mutate(SCHEDULE_KEY, lambda p, r: {**sched.with_defaults(p), "state": "off"})
        await enable(state, at("2026-12-16T09:00:00"))
        result = await sched.tick(state, at("2026-12-16T09:01:00"))
        assert result.missed == [] and (await schedule(state))["days"] == []
        await state.shutdown()

    run(go())


@pytest.mark.parametrize("late,claimed", [(timedelta(hours=11, minutes=59), True),
                                          (timedelta(hours=12, minutes=1), False)])
def test_catch_up(run: Any, late: timedelta, claimed: bool) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        result = await sched.tick(state, at("2026-12-16T06:00:00") + late)
        if claimed:
            assert result.claimed == "2026-12-16"
        else:
            assert result.missed == [("2026-12-16", "backend_down")]
            assert len(await audit_rows(state, "hunt.day_missed")) == 1
        await state.shutdown()

    run(go())


def test_gates_record_their_missed_reason(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        prefs = state.prefs.model_copy(deep=True)
        prefs.caps = prefs.caps.model_copy(update={"kill_switch": True})
        await state.update_prefs(prefs)
        result = await sched.tick(state, at("2026-12-16T06:05:00"))
        assert result.missed == [("2026-12-16", "gated_kill_switch")]
        # Lifting the kill switch later reads nothing for that date.
        prefs = state.prefs.model_copy(deep=True)
        prefs.caps = prefs.caps.model_copy(update={"kill_switch": False})
        await state.update_prefs(prefs)
        result = await sched.tick(state, at("2026-12-16T07:00:00"))
        assert result.claimed is None and result.missed == []
        await state.shutdown()

    run(go())


def test_setup_incomplete_waits_then_records_gated_setup(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        prefs = state.prefs.model_copy(update={"setup_complete": False})
        await state.update_prefs(prefs)
        result = await sched.tick(state, at("2026-12-16T07:00:00"))
        assert result.waiting == "gated_setup" and result.missed == []
        result = await sched.tick(state, at("2026-12-16T18:30:00"))
        assert result.missed == [("2026-12-16", "gated_setup")]
        await state.shutdown()

    run(go())


def test_a_paused_schedule_records_missed_days(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        store = hunt_store_for(state.kv)
        await store.mutate(SCHEDULE_KEY, lambda p, r: {**sched.with_defaults(p), "state": "paused",
                                                       "paused_reason": "owner_lost"})
        result = await sched.tick(state, at("2026-12-16T06:05:00"))
        assert result.missed == [("2026-12-16", "owner_lost")]
        await state.shutdown()

    run(go())


def test_no_sources_pauses_and_later_fires_are_missed(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        from app.config import Preferences

        dumped = state.prefs.model_dump(mode="json")
        dumped["sources"] = []
        await state.update_prefs(Preferences.model_validate(dumped))
        assert state.prefs.hunting.sources == []
        result = await sched.tick(state, at("2026-12-16T06:05:00"))
        assert result.paused == "no_sources"
        doc = await schedule(state)
        assert doc["state"] == "paused" and sched.pause_sentence(doc) == sched.PAUSE_NO_SOURCES
        assert sched.day_record(doc, "2026-12-16")["reason"] == "no_sources"
        assert len(await audit_rows(state, "hunt.schedule_paused")) == 1
        await state.shutdown()

    run(go())


async def _paused_no_sources(state: AppState) -> None:
    result = await sched.tick(state, at("2026-12-16T06:05:00"))
    assert result.paused == "no_sources", result
    doc = await schedule(state)
    assert doc["state"] == "paused" and doc["paused_reason"] == "no_sources"
    assert len(await audit_rows(state, "hunt.schedule_paused")) == 1


def test_a_deleted_source_on_a_model_copy_write_path_pauses_the_review(run: Any) -> None:
    """OPS-1: a writer that removes the only source with ``model_copy`` (the validators do not
    run) no longer leaves its id in ``hunting.sources``: the write path repairs it as the load
    does, and the next tick pauses with no_sources."""
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        await state.mutate_prefs(lambda p: p.model_copy(update={"sources": []}))
        assert state.prefs.hunting.sources == []
        await _paused_no_sources(state)
        await state.shutdown()

    run(go())


def test_the_tick_pauses_when_none_of_the_plans_sources_is_configured(run: Any) -> None:
    """OPS-1, defence in depth: a plan naming only sources that are no longer configured
    pauses as an empty one does, and Run now refuses it."""
    from app.engine import hunt_run as hr

    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        # Bypass every repair: the live prefs keep naming a source that is gone.
        state.prefs = state.prefs.model_copy(update={"sources": []})
        assert state.prefs.hunting.sources == ["siem"]
        await _paused_no_sources(state)
        with pytest.raises(hr.ManualRunRefused) as refused:
            await hr.start_manual(state, actor="", generation="", context=None, now=at("2026-12-16T07:00:00"))
        assert (refused.value.status, refused.value.code) == (422, "hunt_no_sources")
        await state.shutdown()

    run(go())


def test_a_sources_reset_pauses_the_review(run: Any) -> None:
    """OPS-1: a sources reset drops the review's sources with the sources."""
    from app.engine.reset import reset_service

    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        await reset_service(state, "sources")
        assert state.prefs.sources == [] and state.prefs.hunting.sources == []
        await _paused_no_sources(state)
        await state.shutdown()

    run(go())


def test_the_delete_route_drops_the_source_from_the_review_and_records_it(secrets, mock_provider) -> None:
    """OPS-1: DELETE /api/sources/{id} drops the id from hunting.sources in the same audited
    write (its row's changes name it), and the next tick pauses with no_sources."""
    from contextlib import asynccontextmanager

    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.api.routes import router
    from app.api.routes_hunts import router as hunts_router
    from tests.conftest import mount_moved_routers

    holder: dict[str, Any] = {}

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        app.state.tlsoc = state
        holder["state"] = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    api.include_router(router)
    api.include_router(hunts_router)
    mount_moved_routers(api)
    with TestClient(api) as client:
        state = holder["state"]
        resp = client.delete("/api/sources/siem")
        assert resp.status_code == 200, resp.text
        assert state.prefs.hunting.sources == []
        rows = client.portal.call(audit_rows, state, "source.deleted")
        assert len(rows) == 1
        fields = {c.get("field") for c in rows[0].get("changes") or []}
        assert any(str(f).startswith("hunting") for f in fields), fields
        client.portal.call(_paused_no_sources, state)
        refused = client.post("/api/hunts/runs", json={})
        assert refused.status_code == 422 and refused.json()["detail"]["code"] == "hunt_no_sources", refused.text


def test_a_manual_run_makes_the_claim_wait_then_busy(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        store = hunt_store_for(state.kv)
        await store.mutate(SCHEDULE_KEY, lambda p, r: {**sched.with_defaults(p), "active_run": {
            "run_id": "hunt-aaaaaaaaaaaa", "job_id": None, "kind": "manual", "reviewed_date": "2026-12-16",
            "started_at": "2026-12-16T05:59:00.000Z", "slot": 0, "of": 0}})
        result = await sched.tick(state, at("2026-12-16T06:01:00"))
        assert result.waiting == "busy" and result.claimed is None
        result = await sched.tick(state, at("2026-12-16T18:30:00"))
        assert ("2026-12-16", "busy") in result.missed
        await state.shutdown()

    run(go())


def test_two_loops_racing_claim_once(run: Any) -> None:
    async def go() -> None:
        from app.stores.memory import EsKVStore

        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))

        class _Replica:
            """A second process: the same documents through its own KV and stores."""

            def __init__(self, base: AppState) -> None:
                self._base = base
                self.kv = EsKVStore(base.kv._es)

            def __getattr__(self, name: str) -> Any:
                return getattr(self._base, name)

        replica = _Replica(state)
        now = at("2026-12-16T06:00:30")
        first, second = await asyncio.gather(sched.tick(state, now), sched.tick(replica, now))
        claims = [r for r in (first, second) if r.claimed]
        assert len(claims) == 1
        jobs = [j for j in await state.jobs.list_for_actor("") if j.kind == JobKind.HUNT_RUN]
        assert len(jobs) == 1
        await state.shutdown()

    run(go())


def test_a_missed_day_across_two_replicas_writes_one_row(run: Any) -> None:
    async def go() -> None:
        from app.stores.memory import EsKVStore

        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))

        class _Replica:
            def __init__(self, base: AppState) -> None:
                self._base = base
                self.kv = EsKVStore(base.kv._es)

            def __getattr__(self, name: str) -> Any:
                return getattr(self._base, name)

        now = at("2026-12-16T19:00:00")
        await asyncio.gather(sched.tick(state, now), sched.tick(_Replica(state), now))
        assert len(await audit_rows(state, "hunt.day_missed")) == 1
        await state.shutdown()

    run(go())


def test_a_pending_day_row_is_written_on_the_next_tick(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        real = state.control_audit.record_strict
        calls = {"n": 0}

        async def failing(**kw: Any) -> Any:
            if kw.get("action") == "hunt.day_missed" and calls["n"] == 0:
                calls["n"] += 1
                raise RuntimeError("audit down")
            return await real(**kw)

        state.control_audit.record_strict = failing  # type: ignore[method-assign]
        await sched.tick(state, at("2026-12-16T19:00:00"))
        doc = await schedule(state)
        assert sched.day_record(doc, "2026-12-16")["audit_pending"] is True
        assert await audit_rows(state, "hunt.day_missed") == []
        await sched.tick(state, at("2026-12-16T19:01:00"))
        doc = await schedule(state)
        assert sched.day_record(doc, "2026-12-16")["audit_pending"] is False
        assert len(await audit_rows(state, "hunt.day_missed")) == 1
        await state.shutdown()

    run(go())


def test_a_claim_without_a_job_is_resubmitted_with_the_same_key(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        original = state.jobs.create
        failures = {"n": 1}

        async def full(job: Any) -> Any:
            if failures["n"]:
                failures["n"] -= 1
                from app.stores.jobs import JobCapacityError

                raise JobCapacityError("full")
            return await original(job)

        state.jobs.create = full  # type: ignore[method-assign]
        result = await sched.tick(state, at("2026-12-16T06:00:30"))
        assert result.claimed == "2026-12-16" and result.submitted is None
        doc = await schedule(state)
        assert doc["active_run"]["job_id"] is None
        result = await sched.tick(state, at("2026-12-16T06:01:30"))
        assert result.submitted
        doc = await schedule(state)
        assert doc["active_run"]["job_id"] == result.submitted == sched.day_record(doc, "2026-12-16")["job_id"]
        await state.shutdown()

    run(go())


def test_a_claim_without_a_job_past_catch_up_fails_and_clears_active_run(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))

        async def full(job: Any) -> Any:
            from app.stores.jobs import JobCapacityError

            raise JobCapacityError("full")

        state.jobs.create = full  # type: ignore[method-assign]
        await sched.tick(state, at("2026-12-16T06:00:30"))
        await sched.tick(state, at("2026-12-16T18:30:00"))
        doc = await schedule(state)
        assert doc["active_run"] is None
        record = sched.day_record(doc, "2026-12-16")
        assert (record["state"], record["reason"]) == ("failed", "hunt_store_unavailable")
        assert len(await audit_rows(state, "hunt.day_failed")) == 1
        await state.shutdown()

    run(go())


def test_a_claimed_day_whose_job_was_pruned_is_job_lost(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        result = await sched.tick(state, at("2026-12-16T06:00:30"))
        assert result.submitted
        original = state.jobs.get

        async def gone(job_id: str) -> Any:
            return None if job_id == result.submitted else await original(job_id)

        state.jobs.get = gone  # type: ignore[method-assign]
        repaired = await sched.tick(state, at("2026-12-16T06:01:30"))
        assert repaired.cleared_active and ("2026-12-16", "hunt_job_lost") in repaired.failed
        doc = await schedule(state)
        assert doc["active_run"] is None
        assert sched.day_record(doc, "2026-12-16")["state"] == "failed"
        assert len(await audit_rows(state, "hunt.day_failed")) == 1
        await state.shutdown()

    run(go())


def test_an_active_run_whose_job_ended_is_cleared(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        result = await sched.tick(state, at("2026-12-16T06:00:30"))
        job = await state.jobs.get(result.submitted)
        original = state.jobs.get

        async def finished(job_id: str) -> Any:
            found = await original(job_id)
            return found.model_copy(update={"status": JobStatus.SUCCEEDED}) if job_id == job.job_id else found

        state.jobs.get = finished  # type: ignore[method-assign]
        repaired = await sched.tick(state, at("2026-12-16T07:00:00"))
        assert repaired.cleared_active
        doc = await schedule(state)
        assert doc["active_run"] is None and sched.day_record(doc, "2026-12-16")["state"] == "succeeded"
        await state.shutdown()

    run(go())


def test_the_owner_check_unknown_waits_then_records_owner_unverified(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"), owner="alice", generation="g1")

        async def unknown(*_a: Any, **_k: Any) -> sched.OwnerCheck:
            return sched.OwnerCheck("unknown", "users_unreadable")

        original = sched.owner_check
        sched.owner_check = unknown  # type: ignore[assignment]
        try:
            result = await sched.tick(state, at("2026-12-16T06:01:00"))
            assert result.waiting == "owner_unverified" and result.paused is None and result.claimed is None
            assert (await schedule(state))["state"] == "on"
            result = await sched.tick(state, at("2026-12-16T18:30:00"))
            assert ("2026-12-16", "owner_unverified") in result.missed
        finally:
            sched.owner_check = original  # type: ignore[assignment]
        await state.shutdown()

    run(go())


def test_the_owner_lost_pauses_once_and_notifies(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"), owner="alice", generation="g1", auth_off=False)

        async def lost(*_a: Any, **_k: Any) -> sched.OwnerCheck:
            return sched.OwnerCheck("lost", "inactive")

        original = sched.owner_check
        sched.owner_check = lost  # type: ignore[assignment]
        try:
            result = await sched.tick(state, at("2026-12-16T06:01:00"))
        finally:
            sched.owner_check = original  # type: ignore[assignment]
        assert result.paused == "owner_lost" and ("2026-12-16", "owner_lost") in result.missed
        doc = await schedule(state)
        assert doc["state"] == "paused"
        assert sched.pause_sentence(doc).startswith("Paused: alice owned this review")
        assert len(await audit_rows(state, "hunt.schedule_paused")) == 1
        await state.shutdown()

    run(go())


def test_backfill_is_bounded_to_seven_days(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-01T05:00:00"))
        result = await sched.tick(state, at("2026-12-16T19:00:00"))
        assert len(result.missed) == 8  # the latest and at most seven earlier dates
        assert all(reason == "backend_down" for _d, reason in result.missed)
        await state.shutdown()

    run(go())


def test_the_salt_is_never_in_the_view(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        doc, rev = await hunt_store_for(state.kv).read_doc(SCHEDULE_KEY)
        assert doc["salt"]
        view = sched.view(doc, rev, state.prefs, now=at("2026-12-16T10:00:00"), auth_enabled=False)
        assert doc["salt"] not in view.model_dump_json()
        assert view.owner_display == sched.ANYONE
        assert view.next_fire is not None and view.next_fire.fire_date == "2026-12-17"
        raw = await state.kv.get(HUNTS_NS, SCHEDULE_KEY)
        assert raw["hunt_store"] == "hunts"
        await state.shutdown()

    run(go())


# --------------------------------------------------------------------------- #
# HUNT part 2 review fixes (HUNT2-R1, R2, R5)
# --------------------------------------------------------------------------- #
def test_a_claim_without_a_job_is_ended_by_disable_and_never_submitted(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        original = state.jobs.create
        refuse = {"on": True}

        async def full(job: Any) -> Any:
            if refuse["on"]:
                from app.stores.jobs import JobCapacityError

                raise JobCapacityError("full")
            return await original(job)

        state.jobs.create = full  # type: ignore[method-assign]
        result = await sched.tick(state, at("2026-12-16T06:00:30"))
        assert result.claimed == "2026-12-16" and result.submitted is None
        refuse["on"] = False
        store = hunt_store_for(state.kv)
        found: dict[str, Any] = {}

        def off(payload: dict[str, Any], rev: int) -> dict[str, Any]:
            doc = sched.with_defaults(payload)
            doc.update({"state": "off", "changed_at": sched.iso(at("2026-12-16T06:01:00"))})
            found.update(sched.end_scheduled_claim(doc, now=at("2026-12-16T06:01:00")) or {})
            return doc

        await store.mutate(SCHEDULE_KEY, off)
        await sched.stop_ended_claim(state, store, found, now=at("2026-12-16T06:01:00"))
        doc = await schedule(state)
        assert doc["active_run"] is None
        record = sched.day_record(doc, "2026-12-16")
        assert (record["state"], record["reason"], record["audit_pending"]) == ("failed", "cancelled", False)
        assert len(await audit_rows(state, "hunt.day_failed")) == 1
        again = await sched.tick(state, at("2026-12-16T06:05:00"))
        assert again.submitted is None
        assert await state.jobs.list_for_actor("") == []
        await state.shutdown()

    run(go())


def test_the_repair_never_submits_a_claim_once_the_schedule_is_off(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        original = state.jobs.create
        refuse = {"on": True}
        created: list[Any] = []

        async def full(job: Any) -> Any:
            if refuse["on"]:
                from app.stores.jobs import JobCapacityError

                raise JobCapacityError("full")
            created.append(job)
            return await original(job)

        state.jobs.create = full  # type: ignore[method-assign]
        result = await sched.tick(state, at("2026-12-16T06:00:30"))
        assert result.claimed == "2026-12-16" and result.submitted is None
        refuse["on"] = False
        # Another process turned it off with a write that left the claim (the raw state change).
        store = hunt_store_for(state.kv)
        await store.mutate(SCHEDULE_KEY, lambda p, r: {**sched.with_defaults(p), "state": "off"})
        again = await sched.tick(state, at("2026-12-16T06:02:00"))
        assert again.submitted is None and created == []
        doc = await schedule(state)
        assert doc["active_run"] is None
        record = sched.day_record(doc, "2026-12-16")
        assert (record["state"], record["reason"]) == ("failed", "cancelled")
        await state.shutdown()

    run(go())


def test_a_claim_of_an_older_generation_is_ended_not_submitted(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        original = state.jobs.create
        refuse = {"on": True}

        async def full(job: Any) -> Any:
            if refuse["on"]:
                from app.stores.jobs import JobCapacityError

                raise JobCapacityError("full")
            return await original(job)

        state.jobs.create = full  # type: ignore[method-assign]
        result = await sched.tick(state, at("2026-12-16T06:00:30"))
        assert result.claimed == "2026-12-16"
        assert (await schedule(state))["active_run"]["generation"] == 1
        refuse["on"] = False
        # Another manager turned it on again (a new generation) with a write that left the claim.
        store = hunt_store_for(state.kv)
        await store.mutate(SCHEDULE_KEY, lambda p, r: {**sched.with_defaults(p), "generation": 2})
        again = await sched.tick(state, at("2026-12-16T06:02:00"))
        assert again.submitted is None
        record = sched.day_record(await schedule(state), "2026-12-16")
        assert (record["state"], record["reason"]) == ("failed", "cancelled")
        await state.shutdown()

    run(go())


def test_disable_cancels_the_queued_job_of_a_claim(run: Any) -> None:
    async def go() -> None:
        state = await make_state()
        await enable(state, at("2026-12-15T07:00:00"))
        result = await sched.tick(state, at("2026-12-16T06:00:30"))
        assert result.submitted
        store = hunt_store_for(state.kv)
        found: dict[str, Any] = {}

        def off(payload: dict[str, Any], rev: int) -> dict[str, Any]:
            doc = sched.with_defaults(payload)
            doc.update({"state": "off"})
            found.update(sched.end_scheduled_claim(doc, now=at("2026-12-16T06:01:00")) or {})
            return doc

        await store.mutate(SCHEDULE_KEY, off)
        assert found["job_id"] == result.submitted and not found["row_pending"]
        await sched.stop_ended_claim(state, store, found, now=at("2026-12-16T06:01:00"))
        job = await state.jobs.get(result.submitted)
        assert job.status == JobStatus.CANCELLED
        doc = await schedule(state)
        assert doc["active_run"] is None
        record = sched.day_record(doc, "2026-12-16")
        assert (record["state"], record["reason"]) == ("failed", "cancelled")
        await state.shutdown()

    run(go())


def test_catch_up_zero_claims_on_the_first_pass_after_the_fire(run: Any) -> None:
    async def go() -> None:
        state = await make_state(catch_up=0)
        await enable(state, at("2026-12-16T05:00:00"))
        result = await sched.tick(state, at("2026-12-16T06:00:30"))
        assert result.claimed == "2026-12-16" and result.missed == []
        await state.shutdown()

        late = await make_state(catch_up=0)
        await enable(late, at("2026-12-16T05:00:00"))
        result = await sched.tick(late, at("2026-12-16T06:03:00"))
        assert result.claimed is None and result.missed == [("2026-12-16", "backend_down")]
        await late.shutdown()

    run(go())


def test_catch_up_zero_keeps_a_manual_run_whose_job_is_being_created(run: Any) -> None:
    async def go() -> None:
        state = await make_state(catch_up=0)
        store = hunt_store_for(state.kv)
        await store.mutate(SCHEDULE_KEY, lambda p, r: {**sched.with_defaults(p), "active_run": {
            "run_id": "hunt-aaaaaaaaaaaa", "job_id": None, "kind": "manual", "reviewed_date": "2026-12-16",
            "started_at": "2026-12-16T09:00:00.000Z", "slot": 0, "of": 0}})
        result = await sched.tick(state, at("2026-12-16T09:00:05"))
        assert not result.cleared_active
        assert (await schedule(state))["active_run"]["run_id"] == "hunt-aaaaaaaaaaaa"
        await state.shutdown()

    run(go())


def test_after_a_zone_moves_west_next_fire_skips_a_recorded_date(run: Any) -> None:
    async def go() -> None:
        state = await make_state(zone="UTC")
        await enable(state, at("2026-12-15T05:00:00"))
        result = await sched.tick(state, at("2026-12-16T06:00:30"))
        assert result.claimed == "2026-12-16"
        store = hunt_store_for(state.kv)

        def done(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
            doc = sched.with_defaults(payload)
            doc["active_run"] = None
            for record in doc["days"]:
                record["state"] = "succeeded"
            return doc

        await store.mutate(SCHEDULE_KEY, done)
        prefs = state.prefs.model_copy(deep=True)
        prefs.hunting.schedule = prefs.hunting.schedule.model_copy(update={"timezone": "America/Los_Angeles"})
        await state.update_prefs(prefs)
        doc, rev = await store.read_doc(SCHEDULE_KEY)
        view = sched.view(doc, rev, state.prefs, now=at("2026-12-16T07:00:00"), auth_enabled=False)
        # Los Angeles' 2026-12-16 already holds the UTC run's record: it never runs again.
        assert view.next_fire is not None and view.next_fire.fire_date == "2026-12-17"
        assert view.next_fire.at == "2026-12-17T14:00:00.000Z"
        skipped = await sched.tick(state, at("2026-12-16T14:00:30"))
        assert skipped.claimed is None
        claimed = await sched.tick(state, at("2026-12-17T14:00:30"))
        assert claimed.claimed == view.next_fire.fire_date
        await state.shutdown()

    run(go())


def test_a_zone_moved_west_names_the_hours_it_leaves_unreviewed(run: Any) -> None:
    async def go() -> None:
        state = await make_state(zone="UTC")
        await enable(state, at("2026-12-15T05:00:00"))
        await sched.tick(state, at("2026-12-16T06:00:30"))
        doc = await schedule(state)
        after = state.prefs.model_copy(deep=True)
        after.hunting.schedule = after.hunting.schedule.model_copy(update={"timezone": "America/Los_Angeles"})
        gap = sched.zone_change_gap(state.prefs, after, doc, now=at("2026-12-16T07:00:00"))
        # The UTC runs reviewed up to 2026-12-16 00:00 UTC; Los Angeles' next run starts at 08:00 UTC.
        assert gap == (at("2026-12-16T00:00:00"), at("2026-12-16T08:00:00"))
        east = state.prefs.model_copy(deep=True)
        east.hunting.schedule = east.hunting.schedule.model_copy(update={"timezone": "Asia/Tokyo"})
        assert sched.zone_change_gap(state.prefs, east, doc, now=at("2026-12-16T07:00:00")) is None
        assert sched.zone_change_gap(state.prefs, state.prefs, doc, now=at("2026-12-16T07:00:00")) is None
        await state.shutdown()

    run(go())

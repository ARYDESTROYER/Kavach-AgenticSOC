"""Round 20 HUNT part 2 (SPEC 4.8 "Resets and export", 9.1 item 58): the cases reset and the
reports purge delete the review's report documents by key prefix on both backends, keep the
schedule (with its day ring) and the suppressions, and clear ``active_run``; the factory
reset removes the namespace; the Intelligence export's ``hunts`` group never carries the
owner or the seed salt."""

from __future__ import annotations

import json
from typing import Any

import pytest

from app.config import Secrets
from app.engine.reset import clear_hunt_reports, reset_service
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.state import AppState
from app.stores.hunts import hunt_store_for

RUN = "hunt-0123456789ab"
SALT = "f" * 64


def _state(**secret_overrides: Any) -> AppState:
    mock = MockProvider()
    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
                      openai_api_key=None, **secret_overrides)
    return AppState.create(secrets=secrets, es=InMemoryESClient(),
                           provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})


async def _seed(state: AppState) -> None:
    store = hunt_store_for(state.kv)
    await store.mutate("schedule", lambda _p, _r: {
        "state": "on", "owner": "alice", "owner_display": "Alice", "owner_generation": "g", "generation": 3,
        "salt": SALT, "active_run": {"run_id": RUN, "job_id": None, "kind": "manual"},
        "days": [{"fire_date": "2026-12-15", "reviewed_date": "2026-12-14", "state": "succeeded"}]})
    await store.write_report(RUN, {"run_id": RUN, "kind": "manual", "reviewed_date": "2026-12-14", "zone": "UTC",
                                   "state": "succeeded", "started_at": "2026-12-15T06:00:00Z",
                                   "window": {"from": "a", "to": "b"}, "leads": []},
                             {"run_id": RUN, "queries": [], "random_review": None, "telemetry": []})
    await store.mutate("index", lambda _p, _r: {"rows": [{"run_id": RUN, "kind": "manual",
                                                          "reviewed_date": "2026-12-14", "zone": "UTC",
                                                          "state": "succeeded", "started_at": "x"}]})
    await store.mutate("lead_index", lambda _p, _r: {"keys": {"0123456789abcdef": [1, 1, 1, 1]}})
    await store.mutate("l-2026-12-14", lambda _p, _r: {"rows": [{"lead_id": f"{RUN}.0123456789abcdef"}]})
    await store.mutate("m-2026-12", lambda _p, _r: {"methods": ["random"], "days": {"2026-12-14": {"runs": 1}}})
    await store.mutate("suppressions", lambda _p, _r: {"rows": [{"id": "sup-0123456789ab", "method": "random",
                                                                 "lead_key": "0123456789abcdef",
                                                                 "expires_at": "2099-01-01T00:00:00Z"}]})


async def _assert_cleared(state: AppState) -> None:
    store = hunt_store_for(state.kv)
    for key in (f"r-{RUN}", f"x-{RUN}", "index", "lead_index", "l-2026-12-14", "m-2026-12"):
        assert await store.read(key) == {}, key
    schedule = await store.read("schedule")
    assert schedule["active_run"] is None and schedule["days"] and schedule["salt"] == SALT
    assert (await store.read("suppressions"))["rows"]


async def _purge(state: AppState) -> None:
    await state.startup(start_poller=False)
    try:
        await _seed(state)
        removed, ok = await clear_hunt_reports(state)
        assert ok and removed == 6
        await _assert_cleared(state)
    finally:
        await state.shutdown()


async def test_the_purge_deletes_by_key_prefix_on_elasticsearch() -> None:
    await _purge(_state())


async def test_the_purge_deletes_by_key_prefix_on_sql(tmp_path) -> None:
    await _purge(_state(state_backend="sqlite", state_db_url=f"sqlite+aiosqlite:///{tmp_path / 'state.db'}"))


async def test_the_cases_reset_clears_the_reports_and_keeps_the_schedule() -> None:
    state = _state()
    await state.startup(start_poller=False)
    try:
        await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True}))
        await _seed(state)
        receipt = await reset_service(state, "cases")
        assert "kv:hunts:6" in receipt["cleared"], receipt
        await _assert_cleared(state)
    finally:
        await state.shutdown()


FIRE = "2026-12-16"
SCHEDULED_RUN = "hunt-00000000beef"


async def _scheduled_claim(state: AppState) -> Any:
    """A scheduled run claimed at 06:00 whose ``hunt_run`` job is queued (BS-4)."""
    from datetime import datetime, timezone

    from app.engine import hunt_schedule as sched
    from app.engine.hunt_jobs import submit_scheduled

    store = hunt_store_for(state.kv)
    active = {"run_id": SCHEDULED_RUN, "job_id": None, "kind": "scheduled", "reviewed_date": "2026-12-15",
              "started_at": "2026-12-16T06:00:00.000Z", "slot": 0, "of": 0, "fire_date": FIRE,
              "window_from": "2026-12-15T00:00:00.000Z", "window_to": "2026-12-16T00:00:00.000Z",
              "zone": "UTC", "generation": 1}
    await store.mutate("schedule", lambda _p, _r: {
        "state": "on", "owner": "", "owner_display": None, "owner_generation": "", "generation": 1,
        "enabled_at": "2026-12-01T00:00:00.000Z", "salt": SALT, "active_run": dict(active),
        "days": [{"fire_date": FIRE, "reviewed_date": "2026-12-15", "state": "claimed", "run_id": SCHEDULED_RUN,
                  "claimed_at": "2026-12-16T06:00:00.000Z"}]})
    doc = sched.with_defaults(await store.read("schedule"))
    job = await submit_scheduled(state, doc=doc, active=active, now=datetime(2026, 12, 16, 6, tzinfo=timezone.utc))

    def put_job(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        payload["active_run"]["job_id"] = job.job_id
        payload["days"][0]["job_id"] = job.job_id
        return payload

    await store.mutate("schedule", put_job)
    return job


async def _day_failed_rows(state: AppState) -> list[dict[str, Any]]:
    rows = await state.control_audit.records(limit=500)
    return [r for r in rows if r.get("action") == "hunt.day_failed"]


async def _assert_day_failed_cancelled(state: AppState) -> None:
    from datetime import datetime, timezone

    from app.engine import hunt_schedule as sched

    store = hunt_store_for(state.kv)
    # The next loop pass changes nothing more.
    await sched.repair(state, store, now=datetime(2026, 12, 16, 6, 5, tzinfo=timezone.utc), result=sched.TickResult())
    doc = sched.with_defaults(await store.read("schedule"))
    assert doc["active_run"] is None
    day = sched.day_record(doc, FIRE)
    assert (day["state"], day["reason"], day["audit_pending"]) == ("failed", "cancelled", False), day
    assert day["finished_at"]
    rows = await _day_failed_rows(state)
    assert len(rows) == 1 and rows[0]["tool_input"]["fire_date"] == FIRE
    assert rows[0]["tool_input"]["reason"] == "cancelled"


@pytest.mark.parametrize("scope", ["cases", "sources"])
async def test_a_reset_with_a_queued_scheduled_run_ends_its_day_failed(scope: str) -> None:
    """BS-4: the reset cancels the queued job (it ends at once, no handler runs) and clears
    ``active_run``; the same write ends the day ``failed (cancelled)`` and its
    ``hunt.day_failed`` row is written, so the day never stays claimed."""
    state = _state()
    await state.startup(start_poller=False)
    await state.job_runner.stop()
    try:
        await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True}))
        job = await _scheduled_claim(state)
        assert (await state.jobs.get(job.job_id)).status.value == "queued"
        await reset_service(state, scope)
        assert (await state.jobs.get(job.job_id)).status.value == "cancelled"
        await _assert_day_failed_cancelled(state)
    finally:
        await state.shutdown()


async def test_a_superseded_run_ends_its_own_day(monkeypatch) -> None:
    """BS-4: a running job that finds the schedule no longer names it (``active_run`` cleared
    by a writer that did not end the day) ends its own day by run id, ``failed
    (cancelled)``, with its ``hunt.day_failed`` row, and finishes ``hunt_superseded``."""
    state = _state()
    await state.startup(start_poller=False)
    await state.job_runner.stop()
    try:
        await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True}))
        job = await _scheduled_claim(state)
        claimed = await state.jobs.claim_next("worker-hunt", lease_millis=300_000)
        assert claimed is not None and claimed[0].job_id == job.job_id

        def bare_clear(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
            payload["active_run"] = None
            return payload

        await hunt_store_for(state.kv).mutate("schedule", bare_clear)
        await state.job_runner._execute(*claimed)  # noqa: SLF001
        final = await state.jobs.get(job.job_id)
        assert final.status.value == "failed"
        await _assert_day_failed_cancelled(state)
    finally:
        await state.shutdown()


async def test_the_export_group_never_carries_the_owner_or_the_salt() -> None:
    state = _state()
    await state.startup(start_poller=False)
    try:
        await _seed(state)
        rows = await hunt_store_for(state.kv).export_rows(state.prefs.hunting.model_dump(mode="json"))
        kinds = [r["kind"] for r in rows]
        assert kinds == ["plan", "schedule", "report_summary", "report", "lead_row", "suppression", "metrics_month"]
        text = json.dumps(rows)
        assert SALT not in text and "alice" not in text and "Alice" not in text
        schedule = next(r for r in rows if r["kind"] == "schedule")
        assert schedule["schedule"]["generation"] == 3 and schedule["schedule"]["days"]
    finally:
        await state.shutdown()

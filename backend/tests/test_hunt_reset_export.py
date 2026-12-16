"""Round 20 HUNT part 2 (SPEC 4.8 "Resets and export", 9.1 item 58): the cases reset and the
reports purge delete the review's report documents by key prefix on both backends, keep the
schedule (with its day ring) and the suppressions, and clear ``active_run``; the factory
reset removes the namespace; the Intelligence export's ``hunts`` group never carries the
owner or the seed salt."""

from __future__ import annotations

import json
from typing import Any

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

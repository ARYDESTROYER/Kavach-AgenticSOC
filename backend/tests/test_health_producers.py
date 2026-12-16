"""Round 20 HEALTH: the blocks built from the real producers (health SPEC 7.5, A30).

A failing source goes through the poller's ``record_tick``, ``sources_health_rows`` and
``enrich_health_rows``; a failing tuner through ``AppState._scheduler_failure``; the
providers through ``ProviderHealth.record_success`` and ``record_failure``. LOGS' read
limiter field and HUNT's ``daily_event_review`` row are not on this base: they are
fixtures in the exact shapes of ``logs/SPEC.md`` 4.4 and of health SPEC 7.5 (the agreed
shape and HUNT's first shape), so a drift breaks a test on whichever side merges second.
``test_health_producer_contracts.py`` runs the same assertions against the real LOGS and
HUNT producers once they merge."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api import routes_health
from app.config import SourceInstance
from app.constants import SourceType
from app.engine import runtime_health as rh
from app.state import AppState
from tests.test_routes_health import _app, _state

SECRET_ERROR = (
    "ConnectionError: GET https://elastic:hunter2@siem.internal.example:9200/logs-*/_search "
    "failed: connection refused"
)


@pytest.fixture(autouse=True)
def _fresh():
    rh.reset()
    routes_health.reset()
    yield
    rh.reset()
    routes_health.reset()


def _read(c: TestClient) -> dict[str, Any]:
    routes_health.reset()  # a fresh shared reading (the route caches it 5 s)
    r = c.get("/api/health/runtime", params={"history": "none"})
    assert r.status_code == 200, r.text
    return r.json()


def _ids(body: dict[str, Any]) -> set[str]:
    return {c["id"] for c in body["summary"]["checks"]}


def _configure(c: TestClient, sources: list[SourceInstance]) -> AppState:
    state = _state(c)
    prefs = state.prefs.model_copy(deep=True)
    prefs.sources = sources
    c.portal.call(state.update_prefs, prefs)
    state.rebuild_log_source()
    return state


def _siem() -> list[SourceInstance]:
    return [
        SourceInstance(id="siem", source_type=SourceType.ELASTICSEARCH, display_name="Main SIEM",
                       is_primary=True, config={"data_view_pattern": "logs-*"}),
        SourceInstance(id="edr", source_type=SourceType.ELASTICSEARCH, display_name="EDR",
                       config={"data_view_pattern": "edr-*"}),
    ]


def _poller_for(state: AppState, source_id: str) -> Any:
    for p in state.poller._all_pollers():  # noqa: SLF001
        if getattr(getattr(p, "_source", None), "connector_id", None) == source_id:
            return p
    raise AssertionError(f"no poller for {source_id}")


# --------------------------------------------------------------------------- #
# A failing source through the real producers
# --------------------------------------------------------------------------- #
def test_a_failing_source_through_the_poller_and_the_health_rows() -> None:
    with TestClient(_app()) as c:
        state = _configure(c, _siem())
        poller = _poller_for(state, "edr")
        poller.record_tick(ok=False, error=SECRET_ERROR, stats=None)
        body = _read(c)
        rows = {r["source_id"]: r for r in body["sources"]["rows"]}
        assert rows["edr"]["state"] == "failing"
        assert body["sources"]["rows"][0]["source_id"] == "edr"  # failing first
        assert rows["edr"]["poll_error_kind"] and rows["edr"]["reason"]
        assert body["sources"]["failing"] == 1
        text = json.dumps(body)
        assert "hunter2" not in text and "siem.internal.example" not in text
        # One failed pass is not yet a check; a second consecutive failure is.
        assert "sources_failing" not in _ids(body)
        poller.record_tick(ok=False, error=SECRET_ERROR, stats=None)
        body = _read(c)
        check = next(x for x in body["summary"]["checks"] if x["id"] == "sources_failing")
        assert check["args"]["count"] == 1 and check["link"] == "#/sources"
        assert "hunter2" not in json.dumps(check)
        # A success clears it.
        poller.record_tick(ok=True, error=None, stats={"polled": 3})
        assert "sources_failing" not in _ids(_read(c))


def test_the_enriched_rows_feed_the_source_rows() -> None:
    with TestClient(_app()) as c:
        state = _configure(c, _siem())
        _poller_for(state, "siem").record_tick(ok=True, error=None, stats={"polled": 4})
        row = next(r for r in _read(c)["sources"]["rows"] if r["source_id"] == "siem")
        assert row["name"] == "Main SIEM" and row["kind"] == "pull" and row["source_type"] == "elasticsearch"
        assert row["last_poll_at"] is not None


# --------------------------------------------------------------------------- #
# A failing tuner through the scheduler's own bookkeeping
# --------------------------------------------------------------------------- #
def test_a_failing_tuner_through_scheduler_failure() -> None:
    with TestClient(_app()) as c:
        state = _state(c)
        state._scheduler_attempt("threshold_tuner")  # noqa: SLF001
        state._scheduler_failure(  # noqa: SLF001
            "threshold_tuner", RuntimeError("write failed: postgresql://soc:s3cret@db.internal:5432/soc"))
        body = _read(c)
        worker = next(w for w in body["background"]["workers"] if w["id"] == "threshold_tuner")
        assert worker["state"] == "failing" and worker["last_attempt_at"]
        assert "s3cret" not in (worker.get("error") or "")
        check = next(x for x in body["summary"]["checks"] if x["id"] == "worker_failing")
        assert check["args"]["worker"] == "threshold_tuner" and check["link"] == "#/tuning"
        assert check["title"].endswith("is failing")
        # A later success clears it.
        state._scheduler_attempt("threshold_tuner")  # noqa: SLF001
        state._scheduler_success("threshold_tuner", processed=3)  # noqa: SLF001
        routes_health.reset()
        rh.hub_for(state).cache.clear()  # the 15 s workers read
        body = _read(c)
        assert "worker_failing" not in _ids(body)


# --------------------------------------------------------------------------- #
# Providers through ProviderHealth
# --------------------------------------------------------------------------- #
def test_providers_through_record_failure_and_record_success() -> None:
    with TestClient(_app()) as c:
        state = _state(c)
        tracker = state._provider_health  # noqa: SLF001
        tracker.record_success("anthropic", "claude-x", role="router")
        for _ in range(3):
            tracker.record_failure("openai", "unauthenticated", "gpt-x", role="investigator")
        for _ in range(3):
            tracker.record_failure("openai", "quota", "text-embedding-x", channel="embedding")
        body = _read(c)
        providers = {(p["provider"], p["channel"]): p for p in body["ai"]["providers"]}
        assert providers[("anthropic", "completion")]["state"] == "ok"
        assert providers[("openai", "completion")]["state"] == "unauthenticated"
        assert providers[("openai", "completion")]["consecutive_failures"] == 3
        assert providers[("openai", "embedding")]["state"] == "quota_exhausted"
        ids = _ids(body)
        assert "provider_quota" in ids
        # The default models are not ready without a key, so ai_not_ready may hold; the
        # unauthenticated provider is suppressed only for the same provider (4.8.4).
        assert "provider_unauthenticated" in ids or "ai_not_ready" in ids
        tracker.record_success("openai", "gpt-x", role="investigator")
        tracker.record_success("openai", "text-embedding-x", channel="embedding")
        ids = _ids(_read(c))
        assert not {"provider_unauthenticated", "provider_quota"} & ids


def test_the_mock_provider_is_never_tracked() -> None:
    with TestClient(_app()) as c:
        tracker = _state(c)._provider_health  # noqa: SLF001
        for _ in range(5):
            tracker.record_failure("mock", "unavailable")
        assert _read(c)["ai"]["providers"] == []


# --------------------------------------------------------------------------- #
# LOGS' read limiter: the exact row field of logs/SPEC.md 4.4 and the snapshot entry
# --------------------------------------------------------------------------- #
def _limiter_field(*, refused: int = 0, waited: int = 0) -> dict[str, Any]:
    return {
        "granted": {"chat": 12, "investigation": 30, "review": 4},
        "waited": {"chat": waited, "investigation": 0, "review": 0},
        "refused": {"chat": 0, "investigation": 0, "review": refused},
        "capacity": 40, "window_minutes": 60, "process_local": True,
    }


def _patch_rows(monkeypatch: pytest.MonkeyPatch, field_for: dict[str, dict[str, Any]]) -> None:
    from app.engine import source_insights

    real = source_insights.enrich_health_rows

    async def with_limiter(state: Any, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        out = await real(state, rows)
        for row in out:
            if row.get("source_id") in field_for:
                row["read_limiter"] = field_for[row["source_id"]]
        return out

    monkeypatch.setattr(source_insights, "enrich_health_rows", with_limiter)


def test_the_read_limiter_row_field_in_logs_exact_shape(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_rows(monkeypatch, {"siem": _limiter_field(refused=2, waited=1), "edr": _limiter_field()})
    with TestClient(_app()) as c:
        _configure(c, _siem())
        body = _read(c)
        rows = {r["source_id"]: r for r in body["sources"]["rows"]}
        assert (rows["siem"]["reads_granted_1h"], rows["siem"]["reads_waited_1h"],
                rows["siem"]["reads_refused_1h"]) == (46, 1, 2)
        assert rows["siem"]["reads_by_class"]["review"] == {"granted": 4, "waited": 0, "refused": 2}
        assert rows["edr"]["reads_refused_1h"] == 0 and "reads_by_class" not in rows["edr"]
        assert body["sources"]["reads_refused_sources_1h"] == 1
        check = next(x for x in body["summary"]["checks"] if x["id"] == "source_reads_refused")
        assert check["severity"] == "note" and check["args"] == {"count": 1}


def _rows_without_the_field(monkeypatch: pytest.MonkeyPatch) -> None:
    """The source rows as a build without LOGS' row field gives them. Once LOGS merges,
    its ``enrich_health_rows`` adds a ``read_limiter`` field to every row (zero counts
    included), which would win over the snapshot path these tests read; stripping it
    keeps them meaningful on either side of the merge."""
    from app.engine import source_insights

    real = source_insights.enrich_health_rows

    async def without(state: Any, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        out = await real(state, rows)
        for row in out:
            row.pop("read_limiter", None)
        return out

    monkeypatch.setattr(source_insights, "enrich_health_rows", without)


def _limiter_not_merged(monkeypatch: pytest.MonkeyPatch) -> None:
    """A build without LOGS' limiter: Health reads whether it merged through
    ``runtime_health._limiter_merged`` (``AppState.source_read_limiter`` exists), and
    the state's own start-up reads that property once LOGS merges, so the seam is
    patched rather than the property removed."""
    monkeypatch.setattr(rh, "_limiter_merged", lambda _state: False)


def test_without_the_limiter_the_reads_read_not_metered(monkeypatch: pytest.MonkeyPatch) -> None:
    _rows_without_the_field(monkeypatch)
    _limiter_not_merged(monkeypatch)
    with TestClient(_app()) as c:
        _configure(c, _siem())
        body = _read(c)
        assert all(r.get("reads_granted_1h") is None for r in body["sources"]["rows"])
        assert body["sources"]["reads_refused_sources_1h"] is None
        assert "source_reads_refused" not in _ids(body)
        assert not [u for u in body["summary"]["unknowns"] if u["id"] == "sources.read_limiter"]


class _FakeLimiter:
    def snapshot(self) -> list[dict[str, Any]]:
        return [{
            "source_id": "siem", "rate_per_minute": 120, "capacity": 40, "tokens": 12.5,
            "classes": {"chat": {"granted": 5, "waited": 2, "refused": 1},
                        "investigation": {"granted": 7, "waited": 0, "refused": 0},
                        "review": {"granted": 0, "waited": 0, "refused": 0}},
            "window_minutes": 60,
        }]


def test_the_limiter_snapshot_entry_when_the_rows_carry_no_field(monkeypatch: pytest.MonkeyPatch) -> None:
    _rows_without_the_field(monkeypatch)
    monkeypatch.setattr(AppState, "source_read_limiter", property(lambda self: _FakeLimiter()), raising=False)
    with TestClient(_app()) as c:
        _configure(c, _siem())
        rows = {r["source_id"]: r for r in _read(c)["sources"]["rows"]}
        assert (rows["siem"]["reads_granted_1h"], rows["siem"]["reads_refused_1h"]) == (12, 1)
        assert rows["siem"]["reads_by_class"]["chat"] == {"granted": 5, "waited": 2, "refused": 1}
        assert rows["edr"].get("reads_granted_1h") is None


def test_a_merged_limiter_with_no_counts_is_an_unknown(monkeypatch: pytest.MonkeyPatch) -> None:
    class Empty:
        def snapshot(self) -> list:
            return []

    _rows_without_the_field(monkeypatch)
    monkeypatch.setattr(AppState, "source_read_limiter", property(lambda self: Empty()), raising=False)
    with TestClient(_app()) as c:
        _configure(c, _siem())
        unknowns = {u["id"]: u for u in _read(c)["summary"]["unknowns"]}
        assert unknowns["sources.read_limiter"]["reason"]


def test_a_malformed_limiter_field_is_not_metered(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_rows(monkeypatch, {"siem": {"granted": 3, "waited": "x"}})
    with TestClient(_app()) as c:
        _configure(c, _siem())
        rows = {r["source_id"]: r for r in _read(c)["sources"]["rows"]}
        assert rows["siem"].get("reads_granted_1h") is None


# --------------------------------------------------------------------------- #
# HUNT's daily_event_review row: the agreed shape and the first shape
# --------------------------------------------------------------------------- #
def _hunt_row(**over: Any) -> dict[str, Any]:
    now = datetime.now(timezone.utc).replace(microsecond=0)
    row = {
        "enabled": True, "gated": False, "running": True, "cadence": "daily", "local_time": "06:00",
        "zone": "Europe/London", "next_run_at": (now + timedelta(hours=8)).isoformat(),
        "paused_reason": None, "last_attempt_at": (now - timedelta(hours=16)).isoformat(),
        "last_success_at": (now - timedelta(hours=16)).isoformat(), "last_error": "", "processed": 412,
    }
    row.update(over)
    return row


def _patch_workers(monkeypatch: pytest.MonkeyPatch, state: AppState, row: dict[str, Any]) -> None:
    real = state.scheduler_health

    async def with_hunt() -> dict[str, Any]:
        out = await real()
        out["workers"]["daily_event_review"] = dict(row)
        return out

    monkeypatch.setattr(state, "scheduler_health", with_hunt)


def _worker(body: dict[str, Any]) -> dict[str, Any]:
    return next(w for w in body["background"]["workers"] if w["id"] == "daily_event_review")


def test_the_daily_review_row_in_the_agreed_shape(monkeypatch: pytest.MonkeyPatch) -> None:
    with TestClient(_app()) as c:
        state = _state(c)
        row = _hunt_row()
        _patch_workers(monkeypatch, state, row)
        w = _worker(_read(c))
        assert (w["state"], w["cadence"], w["local_time"], w["zone"]) == ("running", "daily", "06:00", "Europe/London")
        assert w["next_run_at"][:19] == row["next_run_at"][:19]
        assert w["processed"] == 412


@pytest.mark.parametrize("reason", ["demo", "setup", "kill_switch", "owner_lost", "manual"])
def test_the_daily_review_paused_reasons(monkeypatch: pytest.MonkeyPatch, reason: str) -> None:
    with TestClient(_app()) as c:
        state = _state(c)
        _patch_workers(monkeypatch, state, _hunt_row(gated=True, running=False, paused_reason=reason))
        w = _worker(_read(c))
        assert (w["state"], w["paused_reason"]) == ("paused", reason)


def test_an_unknown_paused_reason_falls_back_to_the_shared_gate(monkeypatch: pytest.MonkeyPatch) -> None:
    with TestClient(_app(setup_complete=False)) as c:
        state = _state(c)
        _patch_workers(monkeypatch, state, _hunt_row(gated=True, running=False, paused_reason="hostile.example.com"))
        body = _read(c)
        w = _worker(body)
        assert (w["state"], w["paused_reason"]) == ("paused", "setup")
        assert "hostile.example.com" not in json.dumps(body)


def test_the_first_shape_reads_custom_schedule_and_never_the_raw_string(monkeypatch: pytest.MonkeyPatch) -> None:
    first = {"enabled": True, "gated": False, "running": True, "cadence": "daily 06:00 Europe/London",
             "last_attempt_at": "", "last_success_at": "", "last_error": "", "processed": 0}
    with TestClient(_app()) as c:
        state = _state(c)
        _patch_workers(monkeypatch, state, first)
        body = _read(c)
        w = _worker(body)
        assert w["cadence"] == "other"
        assert w.get("local_time") is None and w.get("zone") is None and w.get("next_run_at") is None
        assert "daily 06:00" not in json.dumps(body)
        support = c.get("/api/health/runtime/support").json()
        sw = next(x for x in support["background"]["workers"] if x["id"] == "daily_event_review")
        assert sw["cadence"] == "other" and "Europe/London" not in json.dumps(support)


def test_a_failing_daily_review_is_a_worker_check(monkeypatch: pytest.MonkeyPatch) -> None:
    now = datetime.now(timezone.utc).replace(microsecond=0)
    row = _hunt_row(last_attempt_at=now.isoformat(), last_success_at=(now - timedelta(days=1)).isoformat(),
                    last_error="hunt_job_lost at https://siem.internal.example:9200")
    with TestClient(_app()) as c:
        state = _state(c)
        _patch_workers(monkeypatch, state, row)
        body = _read(c)
        w = _worker(body)
        assert w["state"] == "failing"
        check = next(x for x in body["summary"]["checks"] if x["id"] == "worker_failing")
        assert check["args"]["worker"] == "daily_event_review"
        assert check["title"].startswith("Daily event review")
        # The Hunts page route is final only at integration: the Background anchor.
        assert check["link"] == "#/settings?s=health&a=health-background"
        support = json.dumps(c.get("/api/health/runtime/support").json())
        assert "siem.internal.example" not in support and "hunt_job_lost" not in support

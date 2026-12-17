"""Round 20 HEALTH: the producer contracts with LOGS and HUNT (health SPEC 7.5, A30).

The producers are LOGS' read limiter (``app.engine.source_read_limiter``, the
``read_limiter`` field of ``sources_health_rows`` and ``AppState.source_read_limiter``)
and HUNT's daily event review (``app.engine.hunt_schedule`` and the
``daily_event_review`` row of ``AppState.scheduler_health()``). Neither exists on the
HEALTH branch: each test skips with the reason "producer merges at integration" until
its producer is importable, then checks the real producer against what the Health page
reads. ``test_health_producers.py`` holds the same assertions over fixtures in the
exact agreed shapes. Integration: these tests must pass (not skip) on the merged tree."""

from __future__ import annotations

import importlib
import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api import routes_health
from app.config import SourceInstance
from app.constants import SourceType
from app.engine import runtime_health as rh
from tests.test_routes_health import _app, _state

SKIP_REASON = "producer merges at integration"


def _producer(module: str) -> Any:
    try:
        return importlib.import_module(module)
    except ImportError:
        pytest.skip(SKIP_REASON)


@pytest.fixture(autouse=True)
def _fresh():
    rh.reset()
    routes_health.reset()
    yield
    rh.reset()
    routes_health.reset()


def _read(c: TestClient) -> dict[str, Any]:
    routes_health.reset()
    r = c.get("/api/health/runtime", params={"history": "none"})
    assert r.status_code == 200, r.text
    return r.json()


# --------------------------------------------------------------------------- #
# LOGS: the read limiter
# --------------------------------------------------------------------------- #
def test_logs_health_row_field_has_the_agreed_shape() -> None:
    _producer("app.engine.source_read_limiter")
    with TestClient(_app()) as c:
        state = _state(c)
        prefs = state.prefs.model_copy(deep=True)
        prefs.sources = [SourceInstance(id="siem", source_type=SourceType.ELASTICSEARCH, is_primary=True,
                                        config={"data_view_pattern": "logs-*"})]
        c.portal.call(state.update_prefs, prefs)
        from app.api.routes import _sources_health_rows

        rows = c.portal.call(_sources_health_rows, state)
        field = rows[0]["read_limiter"]
        assert set(field) >= {"granted", "waited", "refused", "window_minutes", "process_local"}
        for key in ("granted", "waited", "refused"):
            assert set(field[key]) == set(rh.LIMITER_CLASSES)
        assert field["window_minutes"] == 60 and field["process_local"] is True
        assert rh.read_limiter_counts(field) is not None


def test_logs_limiter_counts_reach_the_health_rows() -> None:
    limiter_mod = _producer("app.engine.source_read_limiter")
    with TestClient(_app()) as c:
        state = _state(c)
        prefs = state.prefs.model_copy(deep=True)
        prefs.sources = [SourceInstance(id="siem", source_type=SourceType.ELASTICSEARCH, is_primary=True,
                                        config={"data_view_pattern": "logs-*"})]
        c.portal.call(state.update_prefs, prefs)
        limiter = state.source_read_limiter
        assert limiter is limiter_mod.LIMITER
        c.portal.call(lambda: limiter.acquire("siem", "chat", max_wait_s=1.0))
        snapshot = limiter.snapshot()
        entry = next(e for e in snapshot if e["source_id"] == "siem")
        assert rh.read_limiter_counts(entry)["granted"] >= 1
        row = next(r for r in _read(c)["sources"]["rows"] if r["source_id"] == "siem")
        assert row["reads_granted_1h"] >= 1 and row["reads_refused_1h"] == 0


def test_logs_refused_reads_raise_the_note() -> None:
    limiter_mod = _producer("app.engine.source_read_limiter")
    with TestClient(_app()) as c:
        state = _state(c)
        prefs = state.prefs.model_copy(deep=True)
        prefs.sources = [SourceInstance(id="siem", source_type=SourceType.ELASTICSEARCH, is_primary=True,
                                        config={"data_view_pattern": "logs-*"})]
        c.portal.call(state.update_prefs, prefs)
        limiter = state.source_read_limiter
        refused = 0
        for _ in range(500):
            try:
                c.portal.call(lambda: limiter.acquire("siem", "review", max_wait_s=0.0))
            except limiter_mod.SourceBusy:
                refused += 1
                break
        assert refused == 1
        body = _read(c)
        assert body["sources"]["reads_refused_sources_1h"] == 1
        assert "source_reads_refused" in {x["id"] for x in body["summary"]["checks"]}


# --------------------------------------------------------------------------- #
# HUNT: the daily event review row
# --------------------------------------------------------------------------- #
def test_hunt_daily_review_row_has_the_agreed_shape() -> None:
    _producer("app.engine.hunt_schedule")
    with TestClient(_app()) as c:
        state = _state(c)
        workers = c.portal.call(state.scheduler_health)["workers"]
        row = workers["daily_event_review"]
        assert row["cadence"] == "daily", "HUNT must give cadence 'daily' with local_time and zone (7.5)"
        for key in ("enabled", "gated", "running", "local_time", "zone", "next_run_at", "paused_reason",
                    "last_attempt_at", "last_success_at", "last_error", "processed"):
            assert key in row, key
        assert row["paused_reason"] in (None, "demo", "setup", "kill_switch", "owner_lost", "manual")


async def test_hunt_daily_review_channel_sends_reach_the_notification_counters() -> None:
    """BS-3: the daily event review's channel sends count on the Health page like every case
    notice's (HEALTH-D29): an attempted send is one sent, a failed one one failed, by channel
    type; a send skipped by the de-duplication window is not counted, as in ``notify()``."""
    from app.config import NotificationChannelConfig, NotificationConfig, NotificationTriggers, Preferences
    from app.notifications.dispatch import NotificationService

    _producer("app.engine.hunt_notify")
    prefs = Preferences(notifications=NotificationConfig(
        enabled=True, base_url="https://soc.example", rate_limit_per_hour=0,
        channels=[NotificationChannelConfig(id="hook", type="webhook", name="Hook", enabled=True,
                                            config={"url": "https://hooks.example/x"}),
                  NotificationChannelConfig(id="chat", type="slack", name="Chat", enabled=True,
                                            config={"url": "https://hooks.example/y"})],
        triggers=NotificationTriggers(on_daily_review=True)))

    class _Secrets:
        notification_secrets: dict[str, Any] = {}

        def notification_channel_secrets(self, _cid: str) -> dict[str, Any]:
            return {}

    service = NotificationService(get_prefs=lambda: prefs, secrets=_Secrets())

    async def send_one(ch: Any, _event: Any) -> dict[str, Any]:
        # The webhook's credentials have expired; the chat channel still works.
        return {"channel_id": ch.id, "type": ch.type, "ok": ch.type == "slack", "detail": ""}

    service._send_one = send_one  # type: ignore[method-assign]
    summary = {"run_id": "hunt-0123456789ab", "kind": "scheduled", "reviewed_date": "2026-12-14", "zone": "UTC",
               "state": "succeeded", "leads": 3, "new_leads": 2, "data_problems": 0, "line": "Daily event review."}
    sent = await service.dispatch_daily_review(summary)
    assert [(r["type"], r["ok"]) for r in sent] == [("webhook", False), ("slack", True)]
    stats = rh.NOTIFY_COUNTERS.stats(60)
    assert (stats["sent"], stats["failed"]) == (2, 1)
    assert {t["type"]: (t["sent"], t["failed"]) for t in stats["by_type"]} == {"webhook": (1, 1), "slack": (1, 0)}
    # The chat channel's send is inside its de-duplication window now: skipped, not counted.
    again = await service.dispatch_daily_review(summary)
    assert [r["channel_id"] for r in again] == ["hook"]
    assert rh.NOTIFY_COUNTERS.stats(60)["sent"] == 3


def test_hunt_daily_review_row_reads_on_the_page() -> None:
    _producer("app.engine.hunt_schedule")
    with TestClient(_app()) as c:
        body = _read(c)
        w = next(x for x in body["background"]["workers"] if x["id"] == "daily_event_review")
        assert w["cadence"] == "daily" and w["local_time"] == "06:00"
        assert w.get("zone")
        support = c.get("/api/health/runtime/support").json()
        sw = next(x for x in support["background"]["workers"] if x["id"] == "daily_event_review")
        assert sw["cadence"] == "daily"
        assert w["zone"] not in json.dumps(support)

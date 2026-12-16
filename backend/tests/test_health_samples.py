"""Round 20 HEALTH: the wire samples part 2 builds against (health SPEC 8, part 1 item 7).

``docs/research/2026-12-round20/health/samples/`` holds three bodies:

- ``runtime-health.real.json``: built here by :func:`real_sample` (in-memory store, Demo
  off, a running sampler with background work started, one failing source through the
  poller and ``sources_health_rows``, one failing tuner through ``_scheduler_failure``, one
  unauthenticated provider through ``ProviderHealth.record_failure``, LOGS' read limiter
  field and HUNT's daily review row in their exact agreed shapes);
- ``runtime-health.demo.json`` and ``support.json``: read from a running seeded Demo.

The test checks each committed sample against the models, so a model change that the
samples do not follow fails here (and the Console's sample test reads the same files).
``HEALTH_WRITE_SAMPLES=1`` rewrites the real sample."""

from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api import routes_health
from app.config import SourceInstance
from app.constants import SourceType
from app.engine import runtime_health as rh
from app.models_health import HealthSupportSummary, RuntimeHealth

SAMPLES = Path(__file__).resolve().parents[2] / "docs" / "research" / "2026-12-round20" / "health" / "samples"


@pytest.fixture(autouse=True)
def _fresh():
    rh.reset()
    routes_health.reset()
    yield
    rh.reset()
    routes_health.reset()


def _limiter(refused: int) -> dict[str, Any]:
    return {"granted": {"chat": 9, "investigation": 21, "review": 3},
            "waited": {"chat": 1, "investigation": 0, "review": 0},
            "refused": {"chat": 0, "investigation": 0, "review": refused},
            "capacity": 40, "window_minutes": 60, "process_local": True}


def real_sample(monkeypatch: pytest.MonkeyPatch) -> tuple[dict[str, Any], dict[str, Any]]:
    """The real-server sample and its support summary (health SPEC 8, part 1 item 7)."""
    from app.engine import source_insights
    from tests.test_routes_health import _app, _state

    real_enrich = source_insights.enrich_health_rows

    async def with_limiter(state: Any, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        out = await real_enrich(state, rows)
        for row in out:
            row["read_limiter"] = _limiter(2 if row.get("source_id") == "edr" else 0)
        return out

    monkeypatch.setattr(source_insights, "enrich_health_rows", with_limiter)
    with TestClient(_app()) as c:
        state = _state(c)
        prefs = state.prefs.model_copy(deep=True)
        prefs.sources = [
            SourceInstance(id="siem", source_type=SourceType.ELASTICSEARCH, display_name="Main SIEM",
                           is_primary=True, config={"data_view_pattern": "logs-*"}),
            SourceInstance(id="edr", source_type=SourceType.ELASTICSEARCH, display_name="Endpoint logs",
                           config={"data_view_pattern": "edr-*"}),
        ]
        c.portal.call(state.update_prefs, prefs)
        state.rebuild_log_source()
        real_workers = state.scheduler_health
        now = datetime.now(timezone.utc).replace(microsecond=0)
        nxt = (now + timedelta(days=1)).replace(hour=6, minute=0, second=0)

        async def with_hunt() -> dict[str, Any]:
            out = await real_workers()
            out["workers"]["daily_event_review"] = {
                "enabled": True, "gated": False, "running": True, "cadence": "daily", "local_time": "06:00",
                "zone": "Europe/London", "next_run_at": nxt.isoformat(), "paused_reason": None,
                "last_attempt_at": (nxt - timedelta(days=1)).isoformat(),
                "last_success_at": (nxt - timedelta(days=1)).isoformat(), "last_error": "", "processed": 412,
            }
            return out

        monkeypatch.setattr(state, "scheduler_health", with_hunt)
        c.portal.call(lambda: _start(state))
        pollers = {getattr(getattr(p, "_source", None), "connector_id", None): p
                   for p in state.poller._all_pollers()}  # noqa: SLF001
        pollers["siem"].record_tick(ok=True, error=None, stats={"polled": 120})
        sampler = rh.sampler_for(state)
        for _ in range(2):
            pollers["edr"].record_tick(ok=False, error="AuthenticationException(401, 'security_exception', 'unable to authenticate')",
                                       stats=None)
            c.portal.call(sampler.tick)
        state._scheduler_attempt("threshold_tuner")  # noqa: SLF001
        state._scheduler_failure("threshold_tuner", RuntimeError("tuning ledger write failed"))  # noqa: SLF001
        for _ in range(3):
            state._provider_health.record_failure("openai", "unauthenticated", "gpt-x", role="router")  # noqa: SLF001
        rh.hub_for(state).cache.clear()
        c.portal.call(sampler.tick)
        routes_health.reset()
        page = c.get("/api/health/runtime", params={"history": "hour"})
        support = c.get("/api/health/runtime/support")
        c.portal.call(rh.stop_sampler, state)
        assert page.status_code == 200 and support.status_code == 200
        return page.json(), support.json()


async def _start(state: Any) -> None:
    # The production cadence (10 s points), ticked by hand so the sample needs no wait.
    sampler = rh.start_sampler(state)
    for _ in range(3):
        await sampler.tick()


def test_the_real_sample_has_what_the_spec_lists(monkeypatch: pytest.MonkeyPatch) -> None:
    page, support = real_sample(monkeypatch)
    RuntimeHealth.model_validate(page)
    HealthSupportSummary.model_validate(support)
    ids = {c["id"] for c in page["summary"]["checks"]}
    assert {"sources_failing", "worker_failing", "store_in_memory", "source_reads_refused"} <= ids
    assert "provider_unauthenticated" in ids or "ai_not_ready" in ids
    assert any(w["id"] == "daily_event_review" and w["cadence"] == "daily" for w in page["background"]["workers"])
    assert page["history"]["window"] == "hour" and page["history"]["step_seconds"] == 10
    assert page["application"]["background_started"] is True
    if os.environ.get("HEALTH_WRITE_SAMPLES") == "1":
        SAMPLES.mkdir(parents=True, exist_ok=True)
        (SAMPLES / "runtime-health.real.json").write_text(json.dumps(page, indent=2) + "\n")


@pytest.mark.parametrize("name, model", [
    ("runtime-health.real.json", RuntimeHealth),
    ("runtime-health.demo.json", RuntimeHealth),
    ("support.json", HealthSupportSummary),
])
def test_each_committed_sample_matches_its_model(name: str, model: Any) -> None:
    path = SAMPLES / name
    if not path.exists():
        pytest.fail(f"missing sample {path}")
    body = json.loads(path.read_text())
    model.model_validate(body)
    text = path.read_text()
    assert "\u2014" not in text and "\u2013" not in text  # no em or en dash

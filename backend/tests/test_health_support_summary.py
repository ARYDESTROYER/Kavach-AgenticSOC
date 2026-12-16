"""Round 20 HEALTH: the support summary and the leak tests (health SPEC 5.7, HEALTH-D11,
HEALTH-D24; acceptance A23, A23b and A24)."""

from __future__ import annotations

import json
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api import routes_health
from app.config import SourceInstance
from app.constants import SourceType
from app.engine import health_assess as ha
from app.engine import receiver_status
from app.engine import runtime_health as rh
from app.models_health import HealthSupportSummary
from app.state import AppState
from tests.test_routes_health import ROLES, _app, _login, _state, _user

#: Values that must never reach the support summary (A23): a dotted host name, a URL
#: and an address, plus a user name and a case id.
HOST = "db7.corp-internal.example"
URL = "https://ops.corp-internal.example/hook?token=abc123"
ADDRESS = "10.42.7.19"
PERSON = "alice.wonder"
CASE_ID = "case-4242-evil.example"
HOSTILE = (HOST, URL, ADDRESS, PERSON, CASE_ID, "corp-internal", "abc123", "Europe/Kyiv")

#: What every sub-read raises in A23b.
DSN = "postgresql://soc_admin:pa55w0rd-SECRET@pg-primary.corp-internal.example:5432/soc"
REDIS = "redis://:redis-SECRET@cache.corp-internal.example:6379/0"
LEAKS = ("pa55w0rd-SECRET", "redis-SECRET", "pg-primary", "cache.corp-internal", "corp-internal.example",
         "postgresql://", "redis://")


@pytest.fixture(autouse=True)
def _fresh():
    rh.reset()
    routes_health.reset()
    yield
    rh.reset()
    routes_health.reset()


def _fresh_read(c: TestClient, path: str = "/api/health/runtime") -> Any:
    routes_health.reset()
    return c.get(path)


# --------------------------------------------------------------------------- #
# The import-time pattern rule (HEALTH-D11)
# --------------------------------------------------------------------------- #
def test_every_string_field_and_key_of_the_support_summary_declares_a_pattern() -> None:
    assert ha.unpatterned_support_fields() == []


def test_the_walk_replaces_a_value_that_does_not_match_and_drops_a_bad_key() -> None:
    from app.models_health import SupportRuntime

    def visit_libraries(libraries: dict[str, str]) -> tuple[dict[str, str], int]:
        walker = ha._Walk()  # noqa: SLF001
        out = walker.value({"libraries": libraries, "platform": "Linux x86_64", "uptime_seconds": 1,
                            "background_started": True, "threads": 1, "asyncio_tasks": 1}, SupportRuntime)
        return out["libraries"], walker.redactions

    libs, n = visit_libraries({"fastapi": "0.110.0", HOST: "1.0", "pydantic": URL})
    assert libs == {"fastapi": "0.110.0", "pydantic": "redacted"} and n == 2


# --------------------------------------------------------------------------- #
# A23: hostile values into fields that are not dropped by construction
# --------------------------------------------------------------------------- #
def _hostile_state(c: TestClient, monkeypatch: pytest.MonkeyPatch) -> AppState:
    state = _state(c)
    prefs = state.prefs.model_copy(deep=True)
    prefs.sources = [
        SourceInstance(id="siem", source_type=SourceType.ELASTICSEARCH, display_name=f"SIEM at {HOST}",
                       is_primary=True, config={"data_view_pattern": "logs-*"}),
        SourceInstance(id="hook", source_type=SourceType.WEBHOOK, display_name=f"Hook {URL}", config={}),
    ]
    c.portal.call(state.update_prefs, prefs)
    state.rebuild_log_source()
    # A receiver error with a URL and an address.
    receiver_status.mark_retrying("hook", f"bind {ADDRESS}:514 refused, see {URL}")
    # A scheduler error, a hostile worker id and a hostile cadence.
    real_workers = state.scheduler_health
    now = datetime.now(timezone.utc).replace(microsecond=0)

    async def workers() -> dict[str, Any]:
        out = await real_workers()
        out["workers"][HOST] = {"enabled": True, "gated": False, "running": True, "cadence": URL,
                                "zone": "Europe/Kyiv", "local_time": "06:00",
                                "last_attempt_at": now.isoformat(),
                                "last_success_at": (now - timedelta(days=1)).isoformat(),
                                "last_error": f"connect {DSN} for {PERSON}", "processed": 1}
        return out

    monkeypatch.setattr(state, "scheduler_health", workers)
    # A library name (a dictionary key) and an odd version.
    real_libs = rh.library_versions
    monkeypatch.setattr(rh, "library_versions", lambda: {**real_libs(), HOST: "1.0.0", "fastapi": URL})
    # A turn owner and a case id.
    state.chat_turns.acquire(PERSON, per_user=5, global_limit=10)
    state.investigation_registry.begin(run_id=f"run-{HOST}", signature=URL, case_id=CASE_ID, trigger="manual",
                                       requested_by=PERSON)
    rh.hub_for(state).cache.clear()  # the workers read is cached 15 s
    return state


def test_hostile_values_never_reach_the_support_summary(monkeypatch: pytest.MonkeyPatch) -> None:
    with TestClient(_app()) as c:
        baseline = _fresh_read(c, "/api/health/runtime/support").json()["redactions"]
        _hostile_state(c, monkeypatch)
        page = _fresh_read(c).json()
        support = _fresh_read(c, "/api/health/runtime/support")
        assert support.status_code == 200
        body = support.json()
        HealthSupportSummary.model_validate(body)
        text = json.dumps(body)
        for value in HOSTILE:
            assert value not in text, value
        assert not re.search(r"\b\d{1,3}(\.\d{1,3}){3}:\d+", text)
        # Sources are numbered, never named; workers carry no error.
        assert [r["n"] for r in body["sources"]["rows"]] == list(range(1, len(body["sources"]["rows"]) + 1))
        assert all(set(w) == {"id", "state", "paused_reason", "cadence", "failing"}
                   for w in body["background"]["workers"])
        # The hostile worker id and the odd library version were replaced and the hostile
        # library name dropped: each counted.
        assert body["redactions"] - baseline == 3
        assert HOST not in body["runtime"]["libraries"]
        assert body["runtime"]["libraries"].get("fastapi") == "redacted"
        # The page shows the worker (an operator's own view) but never the raw cadence.
        assert URL not in json.dumps(page["background"]["workers"])
        assert any(w["state"] == "failing" for w in body["background"]["workers"])


def test_a_support_summary_never_carries_a_dollar_figure_or_a_name(monkeypatch: pytest.MonkeyPatch) -> None:
    with TestClient(_app()) as c:
        state = _hostile_state(c, monkeypatch)
        prefs = state.prefs.model_copy(deep=True)
        prefs.budget.enabled = True
        prefs.budget.daily_usd = 25.0
        c.portal.call(state.update_prefs, prefs)
        text = json.dumps(_fresh_read(c, "/api/health/runtime/support").json())
        assert "$" not in text and "usd" not in text.lower() and "25.0" not in text
        assert "SIEM at" not in text and "Hook " not in text


# --------------------------------------------------------------------------- #
# A23b: every sub-read raises with a DSN, a Redis URL and a host name
# --------------------------------------------------------------------------- #
def _boom(*_a: Any, **_k: Any) -> Any:
    raise RuntimeError(f"cannot read: {DSN} and {REDIS} via proxy.corp-internal.example")


async def _aboom(*_a: Any, **_k: Any) -> Any:
    _boom()


def _break_every_sub_read(monkeypatch: pytest.MonkeyPatch, state: AppState) -> None:
    from app.api import routes, routes_models
    from app.audit import views
    from app.llm import readiness

    monkeypatch.setattr(readiness, "ai_runtime_status_for", _aboom)
    monkeypatch.setattr(routes_models, "_budget_gate", _boom)
    monkeypatch.setattr(routes, "_sources_health_rows", _aboom)
    monkeypatch.setattr(routes, "_degraded_reasons", _boom)
    monkeypatch.setattr(state, "scheduler_health", _aboom)
    monkeypatch.setattr(state.jobs, "status_counts", _aboom)
    monkeypatch.setattr(rh, "_probe_once", _aboom)
    monkeypatch.setattr(rh, "store_sizes", _aboom)
    monkeypatch.setattr(rh, "library_versions", _boom)
    monkeypatch.setattr(rh, "platform_text", _boom)
    monkeypatch.setattr(views, "dropped_total", _boom)
    monkeypatch.setattr(state.cache, "status", _boom)
    monkeypatch.setattr(state.cache, "ping", _aboom)
    monkeypatch.setattr(state.investigation_registry, "active", _boom)
    monkeypatch.setattr(state.chat_turns.refusals, "totals", _boom)
    monkeypatch.setattr(receiver_status, "get", _boom)
    for name in ("rss_bytes", "peak_rss_bytes", "cpu_sample", "cpu_percent_1m", "open_files", "disk", "limits"):
        monkeypatch.setattr(rh.ProcessProbe, name, _boom)
    monkeypatch.setattr(state, "silent_sources", _boom)
    monkeypatch.setattr(state.poller, "last_tick_by_source", _boom)


def test_every_failing_sub_read_leaks_nothing_for_any_role(monkeypatch: pytest.MonkeyPatch,
                                                           caplog: pytest.LogCaptureFixture) -> None:
    with TestClient(_app(auth=True)) as c:
        state = _state(c)
        prefs = state.prefs.model_copy(deep=True)
        prefs.sources = [SourceInstance(id="siem", source_type=SourceType.ELASTICSEARCH,
                                        config={"data_view_pattern": "logs-*"})]
        c.portal.call(state.update_prefs, prefs)
        for role in ROLES:
            if role != "super_admin":
                _user(c, f"x_{role}", role)
        _break_every_sub_read(monkeypatch, state)
        caplog.set_level(logging.DEBUG)
        for role in ROLES:
            if role == "super_admin":
                _login(c)
            else:
                _login(c, f"x_{role}", f"x_{role}-pass-12345")
            page = _fresh_read(c)
            support = _fresh_read(c, "/api/health/runtime/support")
            assert page.status_code == 200 and support.status_code == 200, (role, page.text[:200])
            for text in (page.text, support.text):
                for leak in LEAKS:
                    assert leak not in text, (role, leak)
            reasons = [u["reason"] for u in page.json()["summary"]["unknowns"]]
            assert reasons and all(r in {v for v in ha.UNKNOWN_REASONS.values()} or "{" not in r for r in reasons)
        # A 503 names its class only.
        monkeypatch.setattr(routes_health, "_assemble", _aboom)
        _login(c)
        for path in ("/api/health/runtime", "/api/health/runtime/support"):
            r = _fresh_read(c, path)
            assert r.status_code == 503 and r.json() == {"detail": {"code": "health_unavailable"}}
            for leak in LEAKS:
                assert leak not in r.text
        # The route's own log lines name the class only, with no traceback.
        route_logs = [rec for rec in caplog.records if rec.name == "tlsoc.api.health"]
        assert route_logs and all(rec.exc_info is None for rec in route_logs)
        logged = "\n".join(rec.getMessage() for rec in route_logs)
        for leak in LEAKS:
            assert leak not in logged


# --------------------------------------------------------------------------- #
# A24: the summary withholds what the page withholds, for every built-in role
# --------------------------------------------------------------------------- #
def test_the_route_summary_withholds_what_the_page_withholds_for_every_role() -> None:
    with TestClient(_app(auth=True)) as c:
        state = _state(c)
        state._scheduler_attempt("threshold_tuner")  # noqa: SLF001
        state._scheduler_failure("threshold_tuner", RuntimeError("boom"))  # noqa: SLF001
        for role in ROLES:
            if role != "super_admin":
                _user(c, f"w_{role}", role)
        for role in ROLES:
            if role == "super_admin":
                _login(c)
            else:
                _login(c, f"w_{role}", f"w_{role}-pass-12345")
            page = _fresh_read(c).json()
            support = c.get("/api/health/runtime/support").json()
            assert (support["audit"] is None) == (page["audit"] is None), role
            assert (support["ai"]["providers"] is None) == (page["ai"]["providers"] is None), role
            assert (support["ai"]["budget"] is None) == (page["ai"]["budget"] is None), role
            assert (support["background"]["workers"] is None) == (page["background"]["workers"] is None), role
            assert (support["background"]["investigations"] is None) == (
                page["background"]["investigations"] is None), role
            assert (support["sources"]["rows"] is None) == (page["sources"]["rows"] is None), role
            assert (support["runtime"]["python_version"] is None) == (
                page["application"]["python_version"] is None), role
            assert [x["id"] for x in support["verdict"]["checks"]] == [x["id"] for x in page["summary"]["checks"]]
            assert "$" not in json.dumps(support)

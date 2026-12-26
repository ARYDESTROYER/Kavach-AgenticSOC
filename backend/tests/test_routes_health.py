"""Round 20 HEALTH: ``GET /api/health/runtime`` and ``/support`` (health SPEC 4.3 to 4.5,
5.5; acceptance A1 to A3, A10, A20 to A22, A25, A26 and A31)."""

from __future__ import annotations

import asyncio
import json
import time
from contextlib import asynccontextmanager
from datetime import timedelta
from typing import Any

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.api import routes_health
from app.api.deps import require_auth
from app.audit import views
from app.config import Secrets, SourceInstance
from app.constants import SourceType, UserRole
from app.engine import health_assess as ha
from app.engine import runtime_health as rh
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.models_health import HealthSupportSummary, RuntimeHealth
from app.rbac.policy import DEFAULT_MATRIX, can_for_roles
from app.state import AppState
from tests._auth_helpers import ready_user
from tests.test_health_assess import HOLDS, run

ROLES = [r.value for r in UserRole]


@pytest.fixture(autouse=True)
def _fresh():
    rh.reset()
    routes_health.reset()
    yield
    rh.reset()
    routes_health.reset()


def _app(*, auth: bool = False, denies: dict | None = None, setup_complete: bool = True) -> FastAPI:
    from app.api.routes import router as monolith_router
    from tests.conftest import mount_moved_routers

    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
                      openai_api_key=None, **({"auth_enabled": True, "auth_jwt_secret": "health-routes",
                                               "auth_seed_admin": True} if auth else {}))
    mock = MockProvider()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state = AppState.create(secrets=secrets, es=InMemoryESClient(),
                                provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
        await state.startup(start_poller=False)
        prefs = state.prefs.model_copy(deep=True)
        prefs.setup_complete = setup_complete
        if auth:
            prefs.rbac.enabled = True
            if denies is not None:
                prefs.rbac.denies = denies
        await state.update_prefs(prefs)
        app.state.tlsoc = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    deps = [Depends(require_auth)] if auth else None
    for router in (monolith_router, routes_health.router):
        api.include_router(router, **({"dependencies": deps} if deps else {}))
    mount_moved_routers(api, dependencies=deps)
    return api


def _state(c: TestClient) -> AppState:
    return c.app.state.tlsoc


def _login(c: TestClient, user: str = "Admin", password: str = "Admin@123") -> None:
    c.cookies.clear()
    r = c.post("/api/auth/login", json={"username": user, "password": password})
    assert r.status_code == 200, r.text


def _user(c: TestClient, name: str, role: str) -> None:
    _login(c)
    r = c.post("/api/users", json={"username": name, "password": f"{name}-pass-12345", "role": role})
    assert r.status_code == 200, r.text
    ready_user(c, name, f"{name}-pass-12345")


# --------------------------------------------------------------------------- #
# A1: permission
# --------------------------------------------------------------------------- #
def test_the_routes_declare_settings_read() -> None:
    from fastapi.routing import APIRoute

    for path in ("/api/health/runtime", "/api/health/runtime/support"):
        route = next(r for r in routes_health.router.routes if isinstance(r, APIRoute) and r.path == path)
        assert route.methods == {"GET"}
        names = {getattr(d.call, "__qualname__", "") for d in route.dependant.dependencies}
        assert "require_permission.<locals>._dep" in names


def test_signed_out_is_401_without_the_grant_403_and_with_it_200() -> None:
    with TestClient(_app(auth=True, denies={"analyst_tier1": {"settings": ["read"]}})) as c:
        c.cookies.clear()
        assert c.get("/api/health/runtime").status_code == 401
        _user(c, "t1", "analyst_tier1")
        _login(c, "t1", "t1-pass-12345")
        assert c.get("/api/health/runtime").status_code == 403
        assert c.get("/api/health/runtime/support").status_code == 403
        _login(c)
        r = c.get("/api/health/runtime")
        assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
        RuntimeHealth.model_validate(r.json())


# --------------------------------------------------------------------------- #
# A2: the six built-in roles
# --------------------------------------------------------------------------- #
EXPECTED_RESTRICTED = {
    "super_admin": [],
    "soc_manager": [],
    "analyst_tier2": ["audit", "runtime_versions"],
    "analyst_tier1": ["audit", "runtime_versions"],
    "responder": ["audit", "runtime_versions"],
    "auditor": ["runtime_versions"],
}


def test_each_built_in_role_sees_what_section_4_4_says() -> None:
    assert set(EXPECTED_RESTRICTED) == set(ROLES)
    with TestClient(_app(auth=True)) as c:
        _full_sampler(_state(c))
        for role in ROLES:
            if role != "super_admin":
                _user(c, f"u_{role}", role)
        for role in ROLES:
            if role == "super_admin":
                _login(c)
            else:
                _login(c, f"u_{role}", f"u_{role}-pass-12345")
            body = c.get("/api/health/runtime").json()
            assert body["restricted"] == EXPECTED_RESTRICTED[role], role
            hidden = "audit" in body["restricted"]
            assert (body["audit"] is None) is hidden, role
            assert ({s["id"]: s["state"] for s in body["summary"]["sections"]}["audit"] == "hidden") is hidden
            versions_hidden = "runtime_versions" in body["restricted"]
            assert (body["application"]["python_version"] is None) is versions_hidden, role
            assert (body["application"]["libraries"] == {}) is versions_hidden, role
            for field in (body["sources"]["rows"], body["ai"]["providers"], body["ai"]["budget"],
                          body["background"]["investigations"], body["background"]["workers"]):
                assert field is not None, role
            assert body["ai"]["budget"]["spend"] is not None, role
            # Every built-in role reads the running investigations, so its trend too.
            series = c.get("/api/health/runtime", params={"history": "hour"}).json()["history"]["series"]
            assert set(series) == set(rh.HOUR_RESPONSE), role


# --------------------------------------------------------------------------- #
# A3: a viewer with settings:read only, and one without cost:view
# --------------------------------------------------------------------------- #
def _allows_only(*pairs: tuple[str, str]):
    granted = {("settings", "read"), *pairs}
    return lambda resource, action: (resource, action) in granted


def _unfiltered_with_problems() -> RuntimeHealth:
    secret_error = "RuntimeError: connect postgresql://admin:hunter2@db.internal:5432/soc"

    def worker(snap: Any, _i: int) -> None:
        from app.models_health import WorkerRow

        snap.background.workers = [WorkerRow(id="threshold_tuner", state="failing", cadence="nightly",
                                             last_attempt_at=snap.now.isoformat(), error=secret_error[:200])]

    def problems(snap: Any, step: int) -> None:
        for name in ("audit_failing", "budget_reached", "events_share_reached", "investigations_waiting",
                     "sources_failing", "provider_unauthenticated", "ai_not_ready"):
            HOLDS[name](snap, step)
        worker(snap, step)
        snap.inputs.source_reasons = {"s1": "The key was rejected (HTTP 401)."}
        snap.ai.runtime_provider = "openai"
        snap.background.investigations.slots_in_use = 3
        snap.ai.budget.daily_cap_usd = 12.34

    checks, _state, snap = run(problems)
    snap.unknowns = []
    return RuntimeHealth(summary=ha.build_summary(snap, checks, ha.section_states(checks, [])),
                         demo_active=False, application=snap.application, store=snap.store, sources=snap.sources,
                         ai=snap.ai, background=snap.background, realtime=snap.realtime, caches=snap.caches,
                         audit=snap.audit)


def _hour_history() -> Any:
    from app.models_health import HealthHistory

    return HealthHistory(window="hour", step_seconds=10, started_at="2026-12-16T09:00:00+00:00",
                         end_at="2026-12-16T09:00:20+00:00",
                         series={name: [1, 2, 3] for name in rh.HOUR_RESPONSE})


def test_settings_read_only_withholds_every_restricted_figure() -> None:
    shared = _unfiltered_with_problems()
    shared.history = _hour_history()
    held_ids = {c.id for c in shared.summary.checks}
    assert {"audit_failing", "worker_failing", "budget_reached", "events_share_reached",
            "investigations_waiting", "sources_failing", "provider_unauthenticated", "ai_not_ready"} <= held_ids
    allows = _allows_only()
    view = ha.filter_for_viewer(shared, allows)
    assert view.restricted == ["source_rows", "providers", "budget", "spend", "investigations", "workers", "audit",
                               "runtime_versions"]
    assert view.sources.rows is None and view.ai.providers is None and view.ai.budget is None
    assert view.ai.runtime_provider is None and view.background.investigations is None
    assert view.background.workers is None and view.audit is None
    assert view.application.libraries == {} and view.application.python_version is None
    checks = {c.id: c for c in view.summary.checks}
    assert checks["audit_failing"].title == "Audit writes need attention" and checks["audit_failing"].args == {}
    assert checks["worker_failing"].title == "A background worker needs attention"
    assert checks["budget_reached"].title == "The AI budget needs attention"
    for check_id in ("audit_failing", "worker_failing", "budget_reached", "provider_unauthenticated",
                     "ai_not_ready"):
        assert checks[check_id].withheld is True and checks[check_id].args == {}
        assert checks[check_id].detail == ""
    assert checks["sources_failing"].args == {"count": 1} and checks["sources_failing"].withheld
    for note in ("budget_warning", "events_share_reached", "investigations_waiting"):
        assert note not in checks
    # The trend follows the blocks: no running investigations without cases:read, and
    # the other series keep their equal lengths.
    assert "investigations_running" not in view.history.series
    assert set(view.history.series) == set(rh.HOUR_RESPONSE) - {"investigations_running"}
    assert {len(v) for v in view.history.series.values()} == {3}
    # A worker's failure names no worker: not in its key, its link or its detail.
    worker = checks["worker_failing"]
    assert worker.key == "worker_failing:1" and worker.link == ha.anchor("background")
    assert "threshold_tuner" not in worker.model_dump_json() and "tuning" not in worker.model_dump_json()
    # The verdict and the section states still say where the problems are.
    assert view.summary.verdict == "unhealthy"
    assert {s.id: s.state for s in view.summary.sections}["audit"] == "hidden"
    support = ha.support_summary(view, allows)
    for text in (view.model_dump_json(), support.model_dump_json(by_alias=True)):
        lowered = text.lower()
        for forbidden in ("hunter2", "db.internal", "postgresql://", "key was rejected", "12.34", "$",
                          "anthropic", "openai", "slots_in_use", "in_use", "writes_15m", "failed_15m",
                          "daily_fraction", "today_usd", "investigations_running", "threshold_tuner",
                          "#/tuning"):
            assert forbidden.lower() not in lowered, forbidden


def test_two_withheld_worker_failures_get_distinct_neutral_keys() -> None:
    from app.models_health import WorkerRow

    def two_workers(snap: Any, _step: int) -> None:
        snap.background.workers = [
            WorkerRow(id=wid, state="failing", cadence="nightly", last_attempt_at=snap.now.isoformat(),
                      error="boom") for wid in ("threshold_tuner", "batch_jobs")]

    checks, _st, snap = run(two_workers)
    snap.unknowns = []
    shared = RuntimeHealth(summary=ha.build_summary(snap, checks, ha.section_states(checks, [])),
                           demo_active=False, application=snap.application, store=snap.store, sources=snap.sources,
                           ai=snap.ai, background=snap.background, realtime=snap.realtime, caches=snap.caches,
                           audit=snap.audit)
    assert {c.key for c in shared.summary.checks if c.id == "worker_failing"} == {
        "worker_failing:threshold_tuner", "worker_failing:batch_jobs"}
    # Without automation:read, even a page the viewer may open (Jobs needs no grant)
    # does not name the worker.
    view = ha.filter_for_viewer(shared, _allows_only())
    workers = [c for c in view.summary.checks if c.id == "worker_failing"]
    assert [c.key for c in workers] == ["worker_failing:1", "worker_failing:2"]
    assert {c.link for c in workers} == {ha.anchor("background")} and {c.detail for c in workers} == {""}
    assert "batch" not in view.model_dump_json().lower()
    # With the grant, the keys and the links name each worker.
    full = ha.filter_for_viewer(shared, _allows_only(("automation", "read")))
    assert {c.link for c in full.summary.checks if c.id == "worker_failing"} == {"#/tuning", "#/batchjobs"}


def test_a_viewer_without_cases_read_gets_no_running_investigations_trend() -> None:
    with TestClient(_app(auth=True, denies={"analyst_tier1": {"cases": ["read"]}})) as c:
        _full_sampler(_state(c))
        _user(c, "t1", "analyst_tier1")
        _login(c, "t1", "t1-pass-12345")
        for window in ("hour", "day"):
            body = c.get("/api/health/runtime", params={"history": window}).json()
            assert "investigations" in body["restricted"] and body["background"]["investigations"] is None
            series = body["history"]["series"]
            assert "investigations_running" not in series, window
            assert len({len(v) for v in series.values()}) == 1, window
            assert "investigations_running" not in json.dumps(body)


def test_models_read_without_cost_view_gets_the_budget_without_spend() -> None:
    view = ha.filter_for_viewer(_unfiltered_with_problems(), _allows_only(("models", "read")))
    assert view.ai.budget is not None and view.ai.budget.spend is None
    assert "spend" in view.restricted and "budget" not in view.restricted
    checks = {c.id: c for c in view.summary.checks}
    assert checks["budget_reached"].withheld and checks["budget_reached"].title == "The AI budget needs attention"
    assert checks["events_share_reached"].withheld is False  # models:read is its grant
    assert checks["provider_unauthenticated"].args["provider"] == "anthropic"


def test_a_note_without_its_grant_is_left_out_and_a_detail_names_an_openable_page() -> None:
    warn, _s, snap = run(HOLDS["budget_warning"])
    shared = RuntimeHealth(summary=ha.build_summary(snap, warn, ha.section_states(warn, [])), demo_active=False,
                           application=snap.application, store=snap.store, sources=snap.sources, ai=snap.ai,
                           background=snap.background, realtime=snap.realtime, caches=snap.caches, audit=snap.audit)
    assert "budget_warning" not in {c.id for c in ha.filter_for_viewer(shared, _allows_only()).summary.checks}
    reached = ha.filter_for_viewer(_unfiltered_with_problems(), _allows_only(("cost", "view")))
    budget = next(c for c in reached.summary.checks if c.id == "budget_reached")
    assert budget.detail == "Open Cost for the detail."


def test_role_matrix_matches_the_grant_table() -> None:
    def allows_for(role: str):
        return lambda res, act: can_for_roles(role, [], res, act, matrix=DEFAULT_MATRIX)

    for role, expected in EXPECTED_RESTRICTED.items():
        assert ha.restrictions(allows_for(role)) == expected, role


# --------------------------------------------------------------------------- #
# A10: reading writes nothing and starts nothing
# --------------------------------------------------------------------------- #
def test_reading_health_writes_nothing_and_calls_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.api import routes_updates
    from app.engine import source_posture
    from app.engine.release_discovery import ReleaseDiscoveryService
    from app.tools.rag import RagService

    calls: list[str] = []

    def spy(name: str):
        async def _async(*_a: Any, **_k: Any) -> Any:
            calls.append(name)
            return None
        return _async

    with TestClient(_app()) as c:
        state = _state(c)
        prefs = state.prefs.model_copy(deep=True)
        prefs.sources = [SourceInstance(id="siem", source_type=SourceType.ELASTICSEARCH,
                                        config={"data_view_pattern": "logs-*"})]
        c.portal.call(state.update_prefs, prefs)  # a source change schedules its own key check
        monkeypatch.setattr(source_posture, "schedule", lambda *a, **k: calls.append("posture.schedule"))
        monkeypatch.setattr(ReleaseDiscoveryService, "discover", spy("release.discover"))
        monkeypatch.setattr(routes_updates.UpdateService, "status", spy("updates.status"))
        monkeypatch.setattr(RagService, "ensure_seeded", spy("rag.ensure_seeded"))
        rows_before = c.portal.call(lambda: state.audit.records(limit=500))
        monkeypatch.setattr(state.kv, "put", spy("kv.put"))
        monkeypatch.setattr(state.kv, "put_if", spy("kv.put_if"))
        monkeypatch.setattr(state.es, "index_doc", spy("es.index_doc"))
        monkeypatch.setattr(state.es, "write_state_probe", spy("es.write_state_probe"))
        monkeypatch.setattr(state._real_usage_store, "write", spy("usage.write"))  # noqa: SLF001
        for history in ("hour", "day", "none"):
            assert c.get("/api/health/runtime", params={"history": history}).status_code == 200
        assert calls == []
        rows_after = c.portal.call(lambda: state.audit.records(limit=500))
        assert len(rows_after) == len(rows_before)


# --------------------------------------------------------------------------- #
# A20, A21: bounded reads and the shared reading
# --------------------------------------------------------------------------- #
def test_a_hanging_dependency_is_an_unknown_within_three_and_a_half_seconds(earlier_heap_frozen) -> None:
    with TestClient(_app()) as c:
        state = _state(c)

        async def hang(*_a: Any, **_k: Any) -> Any:
            await asyncio.sleep(60)

        state.jobs.status_counts = hang  # type: ignore[method-assign]
        original_sizes = rh.store_sizes
        rh.store_sizes = hang  # type: ignore[assignment]
        state.scheduler_health = hang  # type: ignore[method-assign]
        try:
            started = time.monotonic()
            r = c.get("/api/health/runtime")
            elapsed = time.monotonic() - started
        finally:
            rh.store_sizes = original_sizes  # type: ignore[assignment]
        assert r.status_code == 200 and elapsed < 3.5, elapsed
        unknowns = {u["id"]: u["reason"] for u in r.json()["summary"]["unknowns"]}
        assert unknowns["background.jobs"] == "Did not answer within 2 seconds."
        assert unknowns["background.workers"] == "Did not answer within 2 seconds."
        assert unknowns["store.sizes"] == "Did not answer within 3 seconds."
        assert r.json()["background"]["jobs"]["readable"] is False


def test_two_reads_within_five_seconds_build_one_reading(
    earlier_heap_frozen, monkeypatch: pytest.MonkeyPatch,
) -> None:
    with TestClient(_app()) as c:
        state = _state(c)
        built: list[int] = []
        real = routes_health._assemble  # noqa: SLF001

        async def counted(st: Any) -> Any:
            built.append(1)
            await asyncio.sleep(0.05)
            return await real(st)

        monkeypatch.setattr(routes_health, "_assemble", counted)

        async def both() -> list[Any]:
            return await asyncio.gather(routes_health.shared_reading(state), routes_health.shared_reading(state))

        first, second = c.portal.call(both)
        assert first is second and built == [1]
        c.get("/api/health/runtime")
        assert built == [1]  # still inside the 5 s


async def test_a_demo_reading_is_never_served_after_demo_mode_ends() -> None:
    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
                      openai_api_key=None)
    mock = MockProvider()
    state = AppState.create(secrets=secrets, es=InMemoryESClient(),
                            provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
    await state.startup(start_poller=False)
    try:
        await state.enable_demo(mode="seeded", seed=1337, history_days=1)
        demo = await routes_health.shared_reading(state)
        assert demo.demo_active is True and "demo_on" in {c.id for c in demo.summary.checks}
        await state.disable_demo()
        real = await routes_health.shared_reading(state)
        assert real.demo_active is False and "demo_on" not in {c.id for c in real.summary.checks}
    finally:
        await state.shutdown()


# --------------------------------------------------------------------------- #
# A22: Demo mode keeps the Demo's activity and the real server apart
# --------------------------------------------------------------------------- #
async def test_demo_mode_reads_the_demo_stack_and_the_real_server() -> None:
    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
                      openai_api_key=None)
    mock = MockProvider()
    state = AppState.create(secrets=secrets, es=InMemoryESClient(),
                            provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
    await state.startup(start_poller=False)
    try:
        await state.enable_demo(mode="seeded", seed=1337, history_days=1)
        demo_before = rh.LLM_COUNTERS[True].stats(60)["calls"]
        for _ in range(3):
            rh.note_llm_call(role="investigator", outcome="ok", latency_ms=800, demo=True)
        rh.note_llm_call(role="router", outcome="error", latency_ms=100, demo=False)
        rh.note_request(status=200, seconds=0.02)
        rh.note_notification(type="slack", ok=True)
        rh.AUDIT_COUNTER.note(ok=True)
        reading = await routes_health.shared_reading(state)
        assert reading.demo_active is True
        # The Demo's calls only: never the real stack's failed router call.
        assert reading.ai.calls.calls == demo_before + 3 and reading.ai.calls.errors == 0
        assert "router" not in {r.role for r in reading.ai.calls.by_role}
        assert reading.ai.runtime_ready is True and reading.ai.runtime_provider == "mock"
        overlay = {str(r.get("source_id")) for r in state.demo_source_health_overlay()}
        assert {r.source_id for r in reading.sources.rows or []} == overlay
        assert reading.sources.collection.paused_reason == "demo"
        # A seeded Demo's simulated receivers read paused with its collection.
        assert {r.state for r in reading.sources.rows or []} == {"paused"}
        assert "collection_stopped" not in {c.id for c in reading.summary.checks}
        assert reading.application.api.requests >= 1  # the real server's requests
        assert reading.background.notifications.sent == 1
        assert reading.audit is not None and reading.audit.writes_15m >= 1
        store_note = next(c for c in reading.summary.checks if c.id == "store_in_memory")
        assert store_note.severity == "note"
    finally:
        await state.shutdown()


# --------------------------------------------------------------------------- #
# A25, A26: history and payload size
# --------------------------------------------------------------------------- #
#: Realistic points: resident memory in bytes, a processor and loop reading with
#: decimals, store milliseconds, and small counts.
HOUR_POINT = {"rss_bytes": 412_345_678, "cpu_percent": 6.25, "loop_p99_ms": 12.4, "store_ms": 3.8,
              "api_requests": 52, "api_server_errors": 1, "llm_calls_real": 4, "llm_errors_real": 0,
              "llm_p95_ms_real": 3000, "llm_calls_demo": 0, "llm_errors_demo": 0, "llm_p95_ms_demo": None,
              "sse_subscribers": 7, "investigations_running": 1, "chat_turns": 2}
DAY_POINT = {"rss_bytes": 498_123_456, "cpu_percent": 5.82, "loop_p99_ms": 18.2, "store_ms": 9.6,
             "api_requests": 1560, "api_server_errors": 3, "llm_calls_real": 120, "llm_errors_real": 2,
             "llm_calls_demo": 0, "llm_errors_demo": 0}


def _full_sampler(state: AppState) -> rh.HealthSampler:
    sampler = rh.HealthSampler(state)
    for i in range(400):
        sampler.hour.append(1_765_000_000.0 + i * 10, HOUR_POINT)
        sampler.day.append(1_765_000_000.0 + i * 300, DAY_POINT)
    rh._SAMPLER = sampler  # noqa: SLF001
    return sampler


def test_history_none_hour_day_and_a_bad_value() -> None:
    with TestClient(_app()) as c:
        _full_sampler(_state(c))
        assert c.get("/api/health/runtime", params={"history": "none"}).json()["history"] is None
        hour = c.get("/api/health/runtime", params={"history": "hour"}).json()["history"]
        assert hour["window"] == "hour" and hour["step_seconds"] == 10
        assert {len(v) for v in hour["series"].values()} == {360} and set(hour["series"]) == set(rh.HOUR_RESPONSE)
        day = c.get("/api/health/runtime", params={"history": "day"}).json()["history"]
        assert day["step_seconds"] == 300 and {len(v) for v in day["series"].values()} == {288}
        assert set(day["series"]) == set(rh.DAY_RESPONSE)
        assert c.get("/api/health/runtime", params={"history": "week"}).status_code == 422


def test_payload_with_two_hundred_sources_stays_under_budget_for_every_role() -> None:
    with TestClient(_app(auth=True)) as c:
        state = _state(c)
        prefs = state.prefs.model_copy(deep=True)
        prefs.sources = [SourceInstance(id=f"src-{i:03d}", source_type=SourceType.ELASTICSEARCH,
                                        display_name=f"Source number {i:03d}",
                                        config={"data_view_pattern": f"logs-{i}-*"}) for i in range(200)]
        c.portal.call(state.update_prefs, prefs)
        now = rh.CLOCKS.wall()

        def ticks() -> dict[str, Any]:
            return {f"src-{i:03d}": {"ts": now.isoformat(), "ok": i % 7 != 0,
                                     "error": None if i % 7 else "HTTP 401 unauthorized",
                                     "stats": {}, "events_per_min": 1.5} for i in range(200)}

        state.poller.last_tick_by_source = ticks  # type: ignore[method-assign]
        _full_sampler(state)
        for role in ROLES:
            if role != "super_admin":
                _user(c, f"p_{role}", role)
        for role in ROLES:
            if role == "super_admin":
                _login(c)
            else:
                _login(c, f"p_{role}", f"p_{role}-pass-12345")
            hour = c.get("/api/health/runtime", params={"history": "hour"})
            day = c.get("/api/health/runtime", params={"history": "day"})
            assert len(hour.content) < 40 * 1024, (role, len(hour.content))
            assert len(day.content) < 64 * 1024, (role, len(day.content))
            body = hour.json()
            assert body["sources"]["rows_total"] == 200
            rows = body["sources"]["rows"]
            assert len(rows) == 50 and rows[0]["state"] == "failing"
            failing = [r for r in rows if r["state"] == "failing"]
            assert rows[: len(failing)] == failing


# --------------------------------------------------------------------------- #
# A31: the view recorders and the support row
# --------------------------------------------------------------------------- #
def test_dropped_total_sums_every_recorder() -> None:
    import app.api.routes_case_events  # noqa: F401
    import app.api.routes_log_event  # noqa: F401
    import app.api.routes_logs_explore  # noqa: F401

    recorders = list(views._RECORDERS)  # noqa: SLF001
    assert len(recorders) >= 6 and routes_health.SUPPORT_RECORDER in recorders
    before = views.dropped_total()
    views.RECORDER.dropped += 2
    routes_health.SUPPORT_RECORDER.dropped += 1
    try:
        assert views.dropped_total() == before + 3
    finally:
        views.RECORDER.dropped -= 2
        routes_health.SUPPORT_RECORDER.dropped -= 1


def _support_rows(c: TestClient) -> list[dict[str, Any]]:
    rows = c.portal.call(lambda: _state(c).control_audit.records(limit=500))
    return [r for r in rows if r.get("action") == "health.support_copied"]


def test_support_writes_one_coalesced_row_per_viewer_before_it_answers() -> None:
    with TestClient(_app()) as c:
        r = c.get("/api/health/runtime/support")
        assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
        HealthSupportSummary.model_validate(r.json())
        assert r.json()["schema"] == 1
        c.get("/api/health/runtime/support")
        rows = _support_rows(c)
        assert len(rows) == 1
        row = rows[0]
        assert row["surface"] == "health" and row["actor_type"] == "human"
        assert row["tool_input"] == {"view": "health_support"}
        assert row["result_summary"] == "Copied the Health diagnostics summary."
        c.get("/api/health/runtime")
        assert len(_support_rows(c)) == 1  # reading the page writes nothing


def test_a_failed_support_row_is_a_dropped_view_row_and_the_read_still_answers() -> None:
    with TestClient(_app()) as c:
        state = _state(c)

        async def refuse(*_a: Any, **_k: Any) -> Any:
            raise RuntimeError("audit store down")

        state._real_audit.record_strict = refuse  # type: ignore[method-assign]  # noqa: SLF001
        before = routes_health.SUPPORT_RECORDER.dropped
        r = c.get("/api/health/runtime/support")
        assert r.status_code == 200 and routes_health.SUPPORT_RECORDER.dropped == before + 1


def test_the_support_summary_follows_the_page_for_the_same_viewer() -> None:
    shared = _unfiltered_with_problems()
    for allows in (_allows_only(), _allows_only(("models", "read")),
                   lambda *_a: True):
        view = ha.filter_for_viewer(shared, allows)
        support = ha.support_summary(view, allows).model_dump(mode="json", by_alias=True)
        assert (support["audit"] is None) == (view.audit is None)
        assert (support["ai"]["providers"] is None) == (view.ai.providers is None)
        assert (support["ai"]["budget"] is None) == (view.ai.budget is None)
        assert (support["ai"]["spend"] is None) == (view.ai.budget is None or view.ai.budget.spend is None)
        assert (support["background"]["workers"] is None) == (view.background.workers is None)
        assert (support["background"]["investigations"] is None) == (view.background.investigations is None)
        assert (support["sources"]["rows"] is None) == (view.sources.rows is None)
        assert [c["id"] for c in support["verdict"]["checks"]] == [c.id for c in view.summary.checks]
        assert "$" not in json.dumps(support)


def test_a_route_without_a_sampler_needs_two_reads_ten_seconds_apart(monkeypatch: pytest.MonkeyPatch) -> None:
    """A7: with no sampler, two route reads 10 s apart are two probes."""
    clock = {"mono": 70_000.0}
    monkeypatch.setattr(rh.CLOCKS, "mono", lambda: clock["mono"])
    with TestClient(_app()) as c:
        state = _state(c)

        async def down() -> bool:
            return False

        state.es.ping_state = down  # type: ignore[method-assign]
        first = c.get("/api/health/runtime").json()
        assert "store_unreachable" not in {x["id"] for x in first["summary"]["checks"]}
        clock["mono"] += 6  # the shared reading expires; the probe does not
        again = c.get("/api/health/runtime").json()
        assert "store_unreachable" not in {x["id"] for x in again["summary"]["checks"]}
        clock["mono"] += 5
        later = c.get("/api/health/runtime").json()
        held = {x["id"]: x for x in later["summary"]["checks"]}
        assert "store_unreachable" in held and held["store_unreachable"]["severity"] == "unhealthy"
        assert later["store"]["top_bar"] == "in_memory"
    assert timedelta(seconds=1)


def test_a_skipped_step_shows_as_a_note() -> None:
    """Round 21 (FIX-D13): a background step that failed shows as the ``steps_skipped`` note,
    with its count named, and the verdict is unchanged."""
    from app.engine import fail_open

    with TestClient(_app()) as c:
        before = c.get("/api/health/runtime").json()
        assert "steps_skipped" not in {x["id"] for x in before["summary"]["checks"]}
        routes_health.reset()
        fail_open.note("event_drain_read")
        body = c.get("/api/health/runtime").json()
        held = {x["id"]: x for x in body["summary"]["checks"]}
        note = held["steps_skipped"]
        assert note["severity"] == "note"
        assert note["title"] == "1 background step failed and was skipped in the last hour"
        assert "Reading event cases that wait for budget room: 1." in note["detail"]
        assert note["args"]["event_drain_read"] == 1 and note["args"]["count"] == 1
        assert body["summary"]["verdict"] == before["summary"]["verdict"]

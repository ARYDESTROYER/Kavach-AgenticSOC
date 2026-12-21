"""Round 19 UIX SPEC 4.1: ``GET /api/nav/counts``, the navigation rail's counts.

``approvals`` is the number of proposals waiting for a decision, the set the Approvals
page's Pending view shows (``pending`` and ``applying``); a lapsed proposal reads as
``expired`` and is not counted. A read: it never writes (no sweep) and is not audited.
A store that cannot be read answers ``{"approvals": 0}``, never a 500. ``proposals:read``
is required."""

from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

from fastapi import Depends, FastAPI
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from app.api import routes_nav
from app.api.deps import require_auth
from app.config import Secrets
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.models import Proposal
from app.state import AppState
from app.stores.proposals import PROPOSALS_KEY, PROPOSALS_NS
from tests._auth_helpers import ready_user


def _app(*, auth: bool = False, denies: dict | None = None) -> FastAPI:
    from app.api.routes import router as monolith_router
    from tests.conftest import mount_moved_routers

    secrets = Secrets(
        _env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
        openai_api_key=None,
        **({"auth_enabled": True, "auth_jwt_secret": "uix-nav", "auth_seed_admin": True}
           if auth else {}),
    )
    mock = MockProvider()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state = AppState.create(secrets=secrets, es=InMemoryESClient(),
                                provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
        await state.startup(start_poller=False)
        prefs = state.prefs.model_copy(deep=True)
        prefs.setup_complete = True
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
    for router in (monolith_router, routes_nav.router):
        api.include_router(router, **({"dependencies": deps} if deps else {}))
    mount_moved_routers(api, dependencies=deps)
    return api


def _state(c: TestClient) -> AppState:
    return c.app.state.tlsoc


def _iso(delta: timedelta) -> str:
    return (datetime.now(timezone.utc) + delta).isoformat()


def _add(c: TestClient, **fields) -> Proposal:
    proposal = Proposal(**fields)
    return c.portal.call(_state(c).proposals.add, proposal)


def test_the_route_declares_proposals_read() -> None:
    route = next(r for r in routes_nav.router.routes
                 if isinstance(r, APIRoute) and r.path == "/api/nav/counts")
    assert route.methods == {"GET"}
    names = {getattr(d.call, "__qualname__", "") for d in route.dependant.dependencies}
    assert "require_permission.<locals>._dep" in names


def test_the_count_is_the_pending_view_pending_and_applying() -> None:
    with TestClient(_app()) as c:
        assert c.get("/api/nav/counts").json() == {"approvals": 0}
        _add(c, status="pending", expires_at=_iso(timedelta(days=3)))
        _add(c, status="pending")
        _add(c, status="applying")
        _add(c, status="approved")
        _add(c, status="rejected")
        body = c.get("/api/nav/counts").json()
        assert body == {"approvals": 3}
        pending_view = c.get("/api/proposals", params={"status": "pending"}).json()
        assert body["approvals"] == pending_view["count"]


def test_an_expired_proposal_is_not_counted_and_nothing_is_written() -> None:
    with TestClient(_app()) as c:
        state = _state(c)
        # A suppression never lapses (``EXPIRY_EXEMPT_KINDS``); a tuning proposal does.
        lapsed = _add(c, kind="tuning", status="pending", expires_at=_iso(-timedelta(hours=1)))
        _add(c, kind="tuning", status="pending", expires_at=_iso(timedelta(days=1)))
        before = c.portal.call(state.kv.get, PROPOSALS_NS, PROPOSALS_KEY)
        calls: list[str] = []
        store = state.proposals
        original_sweep, original_mutate = store.sweep_expired, store._mutate

        async def spy_sweep(*a, **kw):
            calls.append("sweep_expired")
            return await original_sweep(*a, **kw)

        async def spy_mutate(*a, **kw):
            calls.append("_mutate")
            return await original_mutate(*a, **kw)

        store.sweep_expired = spy_sweep
        store._mutate = spy_mutate
        try:
            assert c.get("/api/nav/counts").json() == {"approvals": 1}
        finally:
            store.sweep_expired, store._mutate = original_sweep, original_mutate
        assert calls == []
        after = c.portal.call(state.kv.get, PROPOSALS_NS, PROPOSALS_KEY)
        assert after == before
        stored = {e["id"]: e["status"] for e in after["entries"]}
        assert stored[lapsed.id] == "pending"  # the read projected it, never swept it


def test_a_store_whose_read_raises_answers_zero() -> None:
    with TestClient(_app()) as c:
        _add(c, status="pending")
        store = _state(c).proposals

        async def boom(*_a, **_kw):
            raise RuntimeError("store down")

        store.list = boom
        try:
            r = c.get("/api/nav/counts")
        finally:
            del store.list
        assert r.status_code == 200
        assert r.json() == {"approvals": 0}


def test_a_kv_that_cannot_be_read_answers_zero() -> None:
    with TestClient(_app()) as c:
        _add(c, status="pending")
        state = _state(c)
        original = state.kv.get

        async def boom(*_a, **_kw):
            raise RuntimeError("kv down")

        state.kv.get = boom
        try:
            r = c.get("/api/nav/counts")
        finally:
            state.kv.get = original
        assert r.status_code == 200 and r.json() == {"approvals": 0}


def test_the_read_is_not_audited() -> None:
    with TestClient(_app()) as c:
        state = _state(c)
        _add(c, status="pending")
        before = len(c.portal.call(lambda: state.audit.records(limit=500)))
        c.get("/api/nav/counts")
        after = len(c.portal.call(lambda: state.audit.records(limit=500)))
        assert after == before


def test_demo_mode_counts_the_demo_queue() -> None:
    with TestClient(_app()) as c:
        state = _state(c)
        _add(c, status="pending")
        _add(c, status="pending")
        c.portal.call(state.enable_demo)
        try:
            demo_pending = c.get("/api/proposals", params={"status": "pending"}).json()["count"]
            assert c.get("/api/nav/counts").json() == {"approvals": demo_pending}
        finally:
            c.portal.call(state.disable_demo)
        assert c.get("/api/nav/counts").json() == {"approvals": 2}


def test_proposals_read_is_required() -> None:
    with TestClient(_app(auth=True, denies={"analyst_tier1": {"proposals": ["read"]}})) as c:
        c.cookies.clear()
        assert c.post("/api/auth/login",
                      json={"username": "Admin", "password": "Admin@123"}).status_code == 200
        ready_user(c, "Admin", "Admin@123")
        c.post("/api/auth/login", json={"username": "Admin", "password": "Admin@123"})
        assert c.get("/api/nav/counts").status_code == 200
        r = c.post("/api/users", json={"username": "t1", "password": "t1-pass-123456",
                                       "role": "analyst_tier1"})
        assert r.status_code == 200, r.text
        ready_user(c, "t1", "t1-pass-123456")
        c.cookies.clear()
        assert c.get("/api/nav/counts").status_code == 401
        assert c.post("/api/auth/login",
                      json={"username": "t1", "password": "t1-pass-123456"}).status_code == 200
        r = c.get("/api/nav/counts")
        assert r.status_code == 403


def test_the_production_app_mounts_the_route() -> None:
    from app.main import app

    paths = {r.path for r in app.routes if isinstance(r, APIRoute)}
    assert "/api/nav/counts" in paths

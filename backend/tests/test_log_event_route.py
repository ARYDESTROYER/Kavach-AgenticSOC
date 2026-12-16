"""Round 18 LOGQ: ``GET /api/logs/event`` (LOGQ SPEC §8), the analyst's "View event".

One raw event read again from its source on the read-only log client (#1): by index and
id together on a pull source, by id in a push source's ring, from the Demo adapters only
while Demo Mode is on; ``sources:read``; one coalesced ``logs.event_viewed`` audit row
per viewer and source per ten minutes; the document is untrusted data, returned as JSON
strings, never sent to a model."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any

import pytest
from fastapi import Depends, FastAPI
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from app.api import routes_log_event as rle
from app.api.deps import require_auth
from app.config import Secrets
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.state import AppState
from tests._auth_helpers import ready_user
from tests.conftest import make_log_event

INDEX = "all-logs-2026.12.08"
OTHER = "all-logs-2026.12.07"
HOSTILE = '<img src=x onerror="alert(1)">'


def _app(*, auth: bool = False, denies: dict | None = None) -> FastAPI:
    from app.api.routes import router as monolith_router
    from tests.conftest import mount_moved_routers

    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
                      openai_api_key=None, **({"auth_enabled": True, "auth_jwt_secret": "logq-event",
                                               "auth_seed_admin": True} if auth else {}))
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
    for router in (monolith_router, rle.router):
        api.include_router(router, **({"dependencies": deps} if deps else {}))
    mount_moved_routers(api, dependencies=deps)
    return api


@pytest.fixture(autouse=True)
def _fresh_rows():
    rle.RECORDER.reset()
    yield
    rle.RECORDER.reset()


@pytest.fixture
def client():
    with TestClient(_app()) as c:
        yield c


def _state(c: TestClient) -> AppState:
    return c.app.state.tlsoc


def _source(c: TestClient, sid: str = "ecs") -> None:
    r = c.post("/api/sources", json={"id": sid, "source_type": "elasticsearch",
                                     "config": {"data_view_pattern": "all-logs-*"}})
    assert r.status_code == 200, r.text


def _rows(c: TestClient) -> list[dict[str, Any]]:
    rows = c.portal.call(lambda: _state(c).audit.records(limit=200))
    return [r for r in rows if r.get("action") == "logs.event_viewed"]


def test_the_route_declares_sources_read() -> None:
    route = next(r for r in rle.router.routes if isinstance(r, APIRoute) and r.path == "/api/logs/event")
    assert route.methods == {"GET"}
    assert any(getattr(d.call, "__name__", "") == "_check" or "permission" in str(d.call)
               for d in route.dependant.dependencies)


def test_an_event_is_read_by_index_and_id(client) -> None:
    es = _state(client).es
    doc = make_log_event(ip="203.0.113.7")
    doc["message"] = HOSTILE
    es.add_log(INDEX, doc, doc_id="e1")
    es.add_log(OTHER, make_log_event(ip="10.0.0.1"), doc_id="e1")  # the same id in another index
    _source(client)
    body = client.get("/api/logs/event", params={"source_id": "ecs", "id": "e1", "index": INDEX}).json()
    assert body["available"] is True and body["index"] == INDEX and body["id"] == "e1"
    assert body["raw"]["source"]["ip"] == "203.0.113.7"
    assert body["raw"]["message"] == HOSTILE and body["row"]["message"] == HOSTILE  # plain data, never markup
    assert "_raw" not in body["row"] and body["row"]["source_id"] == "ecs"
    assert body["row"]["role"] == "events" and body["row"]["feed_id"] == ""  # Round 19 (EVT SPEC 4.3)
    other = client.get("/api/logs/event", params={"source_id": "ecs", "id": "e1", "index": OTHER}).json()
    assert other["raw"]["source"]["ip"] == "10.0.0.1"


def test_the_row_names_its_level_on_the_source_scale(client) -> None:
    """EVT review RC-04: a native 12 of 15 reads Critical, never Low on the 0 to 100 ladder."""
    es = _state(client).es
    doc = make_log_event(ip="203.0.113.7")
    doc["event"] = {**(doc.get("event") or {}), "severity": 12}
    es.add_log(INDEX, doc, doc_id="e1")
    r = client.post("/api/sources", json={"id": "ecs", "source_type": "elasticsearch", "severity_scale_max": 15,
                                          "config": {"data_view_pattern": "all-logs-*"}})
    assert r.status_code == 200, r.text
    body = client.get("/api/logs/event", params={"source_id": "ecs", "id": "e1", "index": INDEX}).json()
    assert body["row"]["severity"] == 12
    assert (body["row"]["level"], body["row"]["scale_max"]) == ("critical", 15.0)


def test_a_feed_row_names_its_feed_label(client) -> None:
    """The event sheet says "Event, ECS event logs feed", never the feed's id: the row carries
    the feed's label beside its id (review LOGS2-X12)."""
    es = _state(client).es
    es.add_log("logs-feed-1", make_log_event(ip="203.0.113.8"), doc_id="f1")
    r = client.post("/api/sources", json={"id": "ecs", "source_type": "elasticsearch", "config": {
        "data_view_pattern": "logs-feed-*",
        "index_patterns": [{"id": "fw", "pattern": "logs-feed-*", "role": "events", "label": "Firewall events"}]}})
    assert r.status_code == 200, r.text
    body = client.get("/api/logs/event", params={"source_id": "ecs", "id": "f1", "index": "logs-feed-1"}).json()
    assert body["available"] is True
    assert body["row"]["feed_id"] == "fw" and body["row"]["feed_label"] == "Firewall events"
    assert body["row"]["record_kind"] == "event"


def test_a_missing_event_is_not_found_and_writes_no_row(client) -> None:
    _source(client)
    body = client.get("/api/logs/event", params={"source_id": "ecs", "id": "nope", "index": INDEX}).json()
    assert body["available"] is False and body["reason"] == "not_found"
    assert _rows(client) == []


def test_reads_are_audited_once_per_viewer_and_source(client) -> None:
    es = _state(client).es
    for i in range(3):
        es.add_log(INDEX, make_log_event(), doc_id=f"e{i}")
    _source(client)
    for i in range(3):
        assert client.get("/api/logs/event", params={"source_id": "ecs", "id": f"e{i}", "index": INDEX}).status_code == 200
    rows = _rows(client)
    assert len(rows) == 1 and rows[0]["source_id"] == "ecs" and rows[0]["actor_type"] == "human"


def test_bad_input_and_unknown_sources(client) -> None:
    assert client.get("/api/logs/event", params={"source_id": "nope", "id": "x"}).status_code == 404
    assert client.get("/api/logs/event", params={"source_id": "a b", "id": "x"}).status_code == 400
    assert client.get("/api/logs/event", params={"source_id": "ecs", "id": "a\nb"}).status_code == 400
    assert client.get("/api/logs/event", params={"source_id": "ecs", "id": "x", "index": "a/b"}).status_code == 400


def test_demo_mode_reads_only_demo_sources(client) -> None:
    from app.connectors.base import StructuredQuery
    from app.engine.demo_sources import DEMO_SOURCE_SPECS

    state = _state(client)
    _source(client)
    client.portal.call(lambda: state.enable_demo(mode="live", seed=1337, history_days=1))
    try:
        source_id = next(iter(DEMO_SOURCE_SPECS.values())).source_id
        adapter = state.demo_source_connector(source_id)
        held = client.portal.call(lambda: adapter.search(state.execution_prefs, StructuredQuery(size=1))).events
        body = client.get("/api/logs/event", params={"source_id": source_id, "id": held[0].id}).json()
        assert body["available"] is True and body["id"] == held[0].id
        # Round 20 (LOGS-D20): a simulator's record reads as the kind it plays, never undeclared.
        assert body["row"]["record_kind"] in {"alert", "event"}
        # A tenant source is invisible behind the Demo.
        assert client.get("/api/logs/event", params={"source_id": "ecs", "id": "x"}).status_code == 404
        assert len(_rows(client)) == 1  # the Demo audit
    finally:
        client.portal.call(state.disable_demo)


def test_sources_read_is_required() -> None:
    with TestClient(_app(auth=True, denies={"analyst_tier1": {"sources": ["read"]}})) as c:
        c.cookies.clear()
        assert c.post("/api/auth/login", json={"username": "Admin", "password": "Admin@123"}).status_code == 200
        ready_user(c, "Admin", "Admin@123")
        c.post("/api/auth/login", json={"username": "Admin", "password": "Admin@123"})
        r = c.post("/api/users", json={"username": "t1", "password": "t1-pass-123456", "role": "analyst_tier1"})
        assert r.status_code == 200, r.text
        ready_user(c, "t1", "t1-pass-123456")
        c.cookies.clear()
        assert c.post("/api/auth/login", json={"username": "t1", "password": "t1-pass-123456"}).status_code == 200
        assert c.get("/api/logs/event", params={"source_id": "ecs", "id": "x"}).status_code == 403

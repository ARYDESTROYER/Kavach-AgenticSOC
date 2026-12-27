"""Round 19 EVT: the Logs explorer routes (EVT SPEC 4.4, 4.5, 4.9).

``sources:read`` on all seven routes; every error code; ``/context`` checks its
parameters like ``GET /api/logs/event``; a call on the same lane supersedes the one in
flight (409, its reads stop); quick refinements never trip the bound; the thirteenth
concurrent call is 429 with ``Retry-After: 2``; ``logs.searched`` on every data route,
coalesced per viewer, query and sources; none for parse, catalog, fixed values or a
superseded call; ``/context`` writes ``logs.event_viewed``; no model call; only the
read-only log methods are used; Demo isolation."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from typing import Any

import httpx
import pytest
from fastapi import Depends, FastAPI
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from app.api import routes_log_event as rle
from app.api import routes_logs_explore as rlx
from app.api.deps import require_auth
from app.config import Secrets
from app.engine import log_explore as lx
from app.llm.providers import MockProvider
from app.state import AppState
from tests._auth_helpers import ready_user
from tests.explore_support import BASE_MS, Recording, doc

INDEX = "all-logs-2026.12.08"
ROUTES = {("POST", "/api/logs/explore/parse"), ("POST", "/api/logs/explore/search"),
          ("POST", "/api/logs/explore/histogram"), ("POST", "/api/logs/explore/fields"),
          ("GET", "/api/logs/explore/catalog"), ("POST", "/api/logs/explore/values"),
          ("GET", "/api/logs/explore/context")}
MOCK = MockProvider()
FRM, TO = lx.iso_ms(BASE_MS - 3_600_000), lx.iso_ms(BASE_MS + 3_600_000)


def _secrets(auth: bool = False) -> Secrets:
    return Secrets(_env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
                   openai_api_key=None, **({"auth_enabled": True, "auth_jwt_secret": "evt-explore",
                                            "auth_seed_admin": True} if auth else {}))


def _app(*, auth: bool = False, denies: dict | None = None, client: Recording | None = None) -> FastAPI:
    from app.api.routes import router as monolith_router
    from tests.conftest import mount_moved_routers

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state = await _state(auth=auth, denies=denies, client=client)
        app.state.tlsoc = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    deps = [Depends(require_auth)] if auth else None
    for router in (monolith_router, rle.router, rlx.router):
        api.include_router(router, **({"dependencies": deps} if deps else {}))
    mount_moved_routers(api, dependencies=deps)
    return api


async def _state(*, auth: bool = False, denies: dict | None = None, client: Recording | None = None) -> AppState:
    es = client or Recording()
    state = AppState.create(secrets=_secrets(auth), es=es,
                            provider_overrides={"anthropic": MOCK, "openai": MOCK, "mock": MOCK})
    await state.startup(start_poller=False)
    prefs = state.prefs.model_copy(deep=True)
    prefs.setup_complete = True
    if auth:
        prefs.rbac.enabled = True
        if denies is not None:
            prefs.rbac.denies = denies
    await state.update_prefs(prefs)
    return state


@pytest.fixture(autouse=True)
def _fresh():
    rle.RECORDER.reset()
    rlx.RECORDER.reset()
    rlx.INFLIGHT.reset()
    MOCK.calls.clear()
    yield
    rle.RECORDER.reset()
    rlx.RECORDER.reset()
    rlx.INFLIGHT.reset()


def _seed(state: AppState) -> None:
    es = state.es
    for i in range(6):
        es.add_log(INDEX, doc(BASE_MS + i * 60_000, user={"name": "alice" if i % 2 else "bob"},
                              host={"name": "web-01"}, source={"ip": f"10.0.0.{i}"}), doc_id=f"e{i}")


@pytest.fixture
def client():
    with TestClient(_app()) as c:
        state = c.app.state.tlsoc
        _seed(state)
        r = c.post("/api/sources", json={"id": "ecs", "source_type": "elasticsearch",
                                         "config": {"data_view_pattern": "all-logs-*"}})
        assert r.status_code == 200, r.text
        yield c


def _rows(c: TestClient, action: str = "logs.searched") -> list[dict[str, Any]]:
    rows = c.portal.call(lambda: c.app.state.tlsoc.audit.records(limit=200))
    return [r for r in rows if r.get("action") == action]


def _body(**kw: Any) -> dict[str, Any]:
    return {"from": FRM, "to": TO, **kw}


# --------------------------------------------------------------------------- #
# Permission, shape and errors
# --------------------------------------------------------------------------- #
def test_every_route_declares_sources_read() -> None:
    found = set()
    for route in rlx.router.routes:
        if isinstance(route, APIRoute):
            for method in route.methods:
                found.add((method, route.path))
            assert any("permission" in str(d.call) or getattr(d.call, "__name__", "") == "_check"
                       for d in route.dependant.dependencies), route.path
    assert found == ROUTES


def test_sources_read_is_required_on_all_seven_routes() -> None:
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
        for method, path in sorted(ROUTES):
            if method == "GET":
                r = c.get(path, params={"source_id": "ecs", "id": "x"})
            else:
                r = c.post(path, json={"q": "", "field": "user.name"} if path.endswith("values") else {"q": ""})
            assert r.status_code == 403, (path, r.status_code)


def test_search_answers_rows_and_audits_once(client) -> None:
    r = client.post("/api/logs/explore/search", json=_body(q="user.name:alice"))
    assert r.status_code == 200, r.text
    body = r.json()
    assert [row["id"] for row in body["rows"]] == ["e5", "e3", "e1"]
    assert body["total"] == {"count": 3, "relation": "eq"} and body["first"] == 1 and body["last"] == 3
    assert body["query"]["normalised"] == "user.name:alice" and body["sources"][0]["kql"] == 'user.name : "alice"'
    rows = _rows(client)
    assert len(rows) == 1
    row = rows[0]
    assert row["actor_type"] == "human" and row["surface"] == "logs" and row["source_id"] == "ecs"
    assert {k: row["target"][k] for k in ("type", "id", "label")} == {"type": "logs", "id": "explorer", "label": "Logs"}
    assert row["tool_input"]["q"] == "user.name:alice" and row["tool_input"]["via"] == "search"
    assert row["result_summary"].startswith('Searched the logs: "user.name:alice" in 1 source, ')
    client.post("/api/logs/explore/search", json=_body(q="user.name:alice"))
    client.post("/api/logs/explore/search", json=_body(q="user.name:alice  "))  # the same normalised query
    assert len(_rows(client)) == 1
    client.post("/api/logs/explore/search", json=_body(q="user.name:bob"))
    assert len(_rows(client)) == 2
    assert MOCK.calls == []


@pytest.mark.parametrize("route, body", [
    ("search", {"since": None}), ("fields", {"paths": ["user.name"], "top": ["user.name"]}),
    ("histogram", {"split": "level"}), ("values", {"field": "user.name"}),
])
def test_every_data_route_writes_a_row_without_a_first_page(client, route: str, body: dict) -> None:
    if route == "search":
        body = {"since": FRM}
    r = client.post(f"/api/logs/explore/{route}", json=_body(q="host.name:web-01", **body))
    assert r.status_code == 200, r.text
    rows = _rows(client)
    assert len(rows) == 1 and rows[0]["tool_input"]["via"] == route
    # The same query read again through another route stays one row.
    client.post("/api/logs/explore/search", json=_body(q="host.name:web-01"))
    assert len(_rows(client)) == 1


def test_parse_catalog_and_fixed_values_write_nothing(client) -> None:
    parsed = client.post("/api/logs/explore/parse", json={"q": "user.name:alice AND event.outcom:x"}).json()
    assert parsed["ok"] is False and [i["code"] for i in parsed["issues"]] == ["unknown_field"]
    assert parsed["issues"][0]["suggestions"] == ["event.outcome"]
    catalog = client.get("/api/logs/explore/catalog").json()
    assert {"user.name", "host.name"} <= {f["path"] for f in catalog["fields"]}
    assert "user.name" in catalog["common"] and {v["name"] for v in catalog["virtual"]} >= {"@ip", "@level"}
    fixed = client.post("/api/logs/explore/values", json=_body(field="@level", prefix="h")).json()
    assert fixed == {"values": [{"value": "high", "count": 0}], "basis": "fixed"}
    assert _rows(client) == []
    data = client.post("/api/logs/explore/values", json=_body(field="user.name")).json()
    assert data["basis"] == "exact" and {v["value"] for v in data["values"]} == {"alice", "bob"}
    assert len(_rows(client)) == 1


def test_parse_reports_syntax_and_field_problems_together(client) -> None:
    parsed = client.post("/api/logs/explore/parse", json={"q": "event.outcom:failure AND (user.name:alice"}).json()
    assert parsed["ok"] is False
    assert [(i["code"], i["start"], i["end"]) for i in parsed["issues"]] == [
        ("unknown_field", 0, 12), ("unclosed_paren", 25, 26)]
    assert _rows(client) == []


def test_error_codes(client) -> None:
    def err(path: str, body: dict) -> dict:
        r = client.post(f"/api/logs/explore/{path}", json=body)
        assert r.status_code == 400, (path, r.status_code, r.text)
        return r.json()["detail"]

    invalid = err("search", _body(q="user.name:"))
    assert invalid["code"] == "logs_query_invalid" and invalid["message"] == "The query has a problem. See the marked part."
    assert invalid["issues"][0]["code"] == "missing_value"
    assert err("search", {"from": "garbage", "to": "now"})["code"] == "logs_window_invalid"
    assert err("search", {"from": "now", "to": "now-1h"})["message"] == "The time range is not valid."
    wide = err("search", {"from": "now-120d", "to": "now"})
    assert wide == {"code": "logs_window_too_wide",
                    "message": "Logs reads at most 90 days at a time. Narrow the time range."}
    assert err("search", _body(columns=["a b"])) == {"code": "logs_columns_invalid",
                                                    "message": "A column must be a field name."}
    split = err("histogram", _body(q="user.name:alice", split="matched_as"))
    assert split["code"] == "logs_split_unavailable"
    assert err("search", _body(cursor="nope.nope")) == {"code": "logs_cursor_invalid",
                                                        "message": "This page cannot continue. Search again.",
                                                        "reason": "mismatch"}
    assert _rows(client) == []
    long = client.post("/api/logs/explore/search", json=_body(q="x" * 2_500))
    assert long.status_code == 400 and long.json()["detail"]["issues"][0]["code"] == "too_long"
    assert client.post("/api/logs/explore/search", json=_body(q="x" * 9_000)).status_code == 422


def test_the_cursor_is_bound_to_the_viewer_query_window_and_run(client) -> None:
    state = client.app.state.tlsoc
    first = client.post("/api/logs/explore/search", json=_body(size=2)).json()
    assert first["more"] and first["cursor"]
    second = client.post("/api/logs/explore/search", json=_body(size=2, cursor=first["cursor"]))
    assert second.status_code == 200 and second.json()["first"] == 3
    assert second.json()["window"] == first["window"]
    for change in ({"q": "user.name:bob"}, {"from": lx.iso_ms(BASE_MS - 7_200_000)}, {"sort": "asc"}):
        r = client.post("/api/logs/explore/search", json={**_body(size=2, cursor=first["cursor"]), **change})
        assert r.status_code == 400 and r.json()["detail"]["reason"] == "mismatch", change
    payload = lx.decode_cursor(first["cursor"], state.export_cursor_signing_key)
    other_viewer = lx.encode_cursor({**payload, "sub": lx.sha("someone-else")}, state.export_cursor_signing_key)
    assert client.post("/api/logs/explore/search", json=_body(size=2, cursor=other_viewer)).json()[
        "detail"]["reason"] == "mismatch"
    other_run = lx.encode_cursor({**payload, "d": "demo-run-1"}, state.export_cursor_signing_key)
    assert client.post("/api/logs/explore/search", json=_body(size=2, cursor=other_run)).json()[
        "detail"]["reason"] == "mismatch"
    expired = lx.encode_cursor({**payload, "iat": payload["iat"] - lx.CURSOR_TTL_S - 5},
                               state.export_cursor_signing_key)
    detail = client.post("/api/logs/explore/search", json=_body(size=2, cursor=expired)).json()["detail"]
    assert detail == {"code": "logs_cursor_invalid", "message": "This page is older than a day. Search again.",
                      "reason": "expired"}


def test_context_checks_its_parameters_and_writes_event_viewed(earlier_heap_frozen, client) -> None:
    params = {"source_id": "ecs", "id": "e3", "index": INDEX, "before": 2, "after": 1}
    r = client.get("/api/logs/explore/context", params=params)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["available"] is True and body["anchor"]["id"] == "e3"
    assert [row["id"] for row in body["before"]] == ["e2", "e1"] and body["before_more"] is True
    assert [row["id"] for row in body["after"]] == ["e4"] and body["after_more"] is True
    host = client.get("/api/logs/explore/context", params={**params, "same": "host"}).json()
    assert host["same_value"] == "web-01" and host["same_unavailable"] is False
    assert len(_rows(client, "logs.event_viewed")) == 1 and _rows(client) == []
    for bad, code in (({"source_id": "a b"}, "log_event_bad_source"), ({"id": "a\nb"}, "log_event_bad_id"),
                      ({"index": "a/b"}, "log_event_bad_index")):
        r = client.get("/api/logs/explore/context", params={**params, **bad})
        assert r.status_code == 400 and r.json()["detail"]["code"] == code
    assert client.get("/api/logs/explore/context", params={**params, "source_id": "nope"}).status_code == 404
    missing = client.get("/api/logs/explore/context", params={**params, "id": "nope"}).json()
    assert missing["available"] is False and missing["reason"] == "not_found"


def test_a_turned_off_source_is_searched_when_the_query_names_it(
    earlier_heap_frozen, client,
) -> None:
    """EVT review RC-06: a source's Events tab keeps reading a turned-off source (Round 18
    ``GET /api/sources/{id}/logs`` did), while a plain search leaves it out."""
    sources = client.get("/api/sources").json()["sources"]
    row = next(s for s in sources if s["id"] == "ecs")
    r = client.post("/api/sources", json={**{k: row[k] for k in ("id", "source_type", "config")}, "enabled": False})
    assert r.status_code == 200, r.text
    named = client.post("/api/logs/explore/search", json=_body(q='@source:"ecs"'))
    assert named.status_code == 200, named.text
    assert [s["source_id"] for s in named.json()["sources"]] == ["ecs"] and named.json()["rows"]
    assert client.post("/api/logs/explore/parse", json={"q": '@source:"ecs"'}).json()["ok"] is True
    assert client.post("/api/logs/explore/search", json=_body()).status_code == 503
    ctx = client.get("/api/logs/explore/context", params={"source_id": "ecs", "id": "e1", "index": INDEX})
    assert ctx.status_code == 200 and ctx.json()["available"] is True
    event = client.get("/api/logs/event", params={"source_id": "ecs", "id": "e1", "index": INDEX})
    assert event.status_code == 200 and event.json()["available"] is True


def test_no_source_is_503() -> None:
    with TestClient(_app()) as c:
        r = c.post("/api/logs/explore/search", json=_body())
        assert r.status_code == 503 and r.json()["detail"] == {
            "code": "logs_no_sources", "message": "No source can be searched yet. Add a source in Sources."}


def test_only_the_read_only_log_methods_are_used(client) -> None:
    state = client.app.state.tlsoc
    used: list[str] = []

    class Spy:
        def __init__(self, inner):
            self._inner = inner

        def __getattr__(self, name):
            used.append(name)
            return getattr(self._inner, name)

    spy = Spy(state.es)
    state.es_client_for_source = lambda src: (spy, False)  # type: ignore[method-assign]
    for path, body in (("search", _body()), ("histogram", _body()), ("fields", _body(paths=["user.name"])),
                       ("values", _body(field="user.name")), ("parse", {"q": "user.name:a"})):
        assert client.post(f"/api/logs/explore/{path}", json=body).status_code == 200
    assert client.get("/api/logs/explore/catalog").status_code == 200
    assert client.get("/api/logs/explore/context", params={"source_id": "ecs", "id": "e1", "index": INDEX}).status_code == 200
    assert used and set(used) <= {"search_logs", "field_caps_logs", "log_identity", "close"}
    assert MOCK.calls == []


def test_demo_mode_hides_tenant_sources(client) -> None:
    state = client.app.state.tlsoc
    client.portal.call(lambda: state.enable_demo(mode="seeded", seed=1337, history_days=1))
    try:
        assert client.get("/api/logs/explore/context", params={"source_id": "ecs", "id": "e1"}).status_code == 404
        r = client.post("/api/logs/explore/search", json={"q": "@role:alerts", "from": "now-14d", "to": "now"})
        assert r.status_code == 200, r.text
        body = r.json()
        elastic = next(s for s in body["sources"] if s["source_id"] == "demo-elastic")
        assert elastic["total"] == {"count": 42, "relation": "eq"}
        assert all(s["source_id"] != "ecs" for s in body["sources"])
        assert len(_rows(client)) == 1  # the Demo audit
    finally:
        client.portal.call(state.disable_demo)
    assert _rows(client) == []


def test_demo_search_in_logs_on_a_push_source_case_finds_its_own_events(client) -> None:
    """Round 19 review DEMO-1: Search in Logs writes the entity keyword (``@user:"x"``);
    a push source is matched in Python, so a Splunk case's own events are found."""
    state = client.app.state.tlsoc
    client.portal.call(lambda: state.enable_demo(mode="seeded", seed=1337))
    try:
        cases, _total = client.portal.call(lambda: state.cases.list(limit=500))
        held = client.post("/api/logs/explore/search", json={"q": '@source:"demo-splunk"', "from": "now-7d",
                                                             "to": "now", "size": 200})
        assert held.status_code == 200, held.text
        in_window = {row["id"] for row in held.json()["rows"]}
        checked = 0
        for case in cases:
            if case.source_id != "demo-splunk" or case.entity.type.value != "user":
                continue
            ids = set(case.member_event_ids) & in_window
            if not ids:
                continue
            q = f'@user:"{case.entity.value}"'
            r = client.post("/api/logs/explore/search", json={"q": q, "from": "now-7d", "to": "now", "size": 200})
            assert r.status_code == 200, r.text
            body = r.json()
            splunk = next(s for s in body["sources"] if s["source_id"] == "demo-splunk")
            assert splunk["skipped"] is False and splunk["skipped_reason"] is None
            found = {row["id"] for row in body["rows"] if row["source_id"] == "demo-splunk"}
            assert ids <= found, (case.case_number, sorted(ids - found))
            # Review DEMO-8: each row's rule link opens the rule the case counts by.
            for row in body["rows"]:
                if row["id"] in ids and row.get("rule"):
                    assert row.get("rule_id", row["rule"]) in case.rule_ids, (case.case_number, row)
            checked += 1
        assert checked >= 1
    finally:
        client.portal.call(state.disable_demo)


# --------------------------------------------------------------------------- #
# Supersede and the in-flight bound
# --------------------------------------------------------------------------- #
async def test_the_registry_supersedes_and_bounds() -> None:
    registry = rlx.InFlight()
    finished: list[str] = []

    async def slow(name: str, delay: float):
        await asyncio.sleep(delay)
        finished.append(name)
        return name

    first = asyncio.ensure_future(registry.run("ann", "search", "rows", lambda: slow("first", 0.5)))
    await asyncio.sleep(0.05)
    second = await registry.run("ann", "search", "rows", lambda: slow("second", 0.01))
    assert second == "second"
    with pytest.raises(Exception) as superseded:
        await first
    assert getattr(superseded.value, "status_code", None) == 409
    assert superseded.value.detail == {"code": "logs_superseded", "message": "A newer search replaced this one."}
    await asyncio.sleep(0.6)
    assert finished == ["second"]  # the first one's work stopped

    # Five quick refinements on one lane never trip the bound.
    calls = [asyncio.ensure_future(registry.run("ann", "search", "rows", lambda i=i: slow(f"r{i}", 0.05)))
             for i in range(5)]
    results = await asyncio.gather(*calls, return_exceptions=True)
    assert [getattr(r, "status_code", None) for r in results[:4]] == [409] * 4 and results[4] == "r4"

    # Twelve lanes in flight for one viewer: the thirteenth is 429.
    held = [asyncio.ensure_future(registry.run("bob", "search", f"lane-{i}", lambda: slow("held", 0.3)))
            for i in range(12)]
    await asyncio.sleep(0.02)
    with pytest.raises(Exception) as busy:
        await registry.run("bob", "search", "lane-13", lambda: slow("x", 0.01))
    assert busy.value.status_code == 429 and busy.value.headers == {"Retry-After": "2"}
    assert busy.value.detail["code"] == "logs_busy"
    assert busy.value.detail["message"] == ("Several log searches are still running for you. Wait a moment and "
                                            "try again.")
    # Another viewer still gets through.
    assert await registry.run("cat", "search", "rows", lambda: slow("cat", 0.01)) == "cat"
    await asyncio.gather(*held)


async def test_a_superseded_http_call_answers_409_and_writes_no_row() -> None:
    client = Recording()
    state = await _state(client=client)
    try:
        for i in range(3):
            client.add_log(INDEX, doc(BASE_MS + i), doc_id=f"s{i}")
        from app.config import SourceInstance

        prefs = state.prefs.model_copy(deep=True)
        prefs.sources = [SourceInstance(id="ecs", source_type="elasticsearch",
                                        config={"data_view_pattern": "all-logs-*"})]
        await state.update_prefs(prefs)
        api = FastAPI()
        api.include_router(rlx.router)
        api.state.tlsoc = state
        client.delay_s = 0.4
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=api), base_url="http://t") as http:
            first = asyncio.ensure_future(http.post("/api/logs/explore/search", json=_body(q="message:event*")))
            await asyncio.sleep(0.1)
            client.delay_s = 0.0
            second = await http.post("/api/logs/explore/search", json=_body(q="message:event*"))
            older = await first
        assert second.status_code == 200 and older.status_code == 409
        assert older.json()["detail"]["code"] == "logs_superseded"
        rows = [r for r in await state.audit.records(limit=50) if r.get("action") == "logs.searched"]
        assert len(rows) == 1
    finally:
        await state.shutdown()

"""Round 19 SRC (sources SPEC 4.7, 4.10, 7.1): the source test routes.

The contract, every error code and its sentence, the run id, the stop rules, the
deadline, the rate limits, storage only for a clean saved run, a run unknown after a
restart storing ``complete: false``, a single-check merge with ``last_rerun``, the audit
row shape (``endpoint``, statuses, ``config_hash``, ``run_id``; no secret anywhere in the
row or the response), coalesced pattern rows, 503 on an audit failure, Demo (409 for a
real source, a report over the Demo copy), and RBAC (``sources:read`` cannot test, the
``cases`` mask on insights).
"""

from __future__ import annotations

import asyncio
import json
import re
from contextlib import asynccontextmanager
from typing import Any

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.config import Secrets
from app.engine import source_test as st
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.state import AppState
from app.utils import now_utc
from tests._auth_helpers import ready_user
from tests.conftest import mount_moved_routers

SECRET = "SAVED-KEY-VALUE-123"


def _build_app(secrets: Secrets, *, auth: bool = False, denies: dict[str, Any] | None = None) -> FastAPI:
    from app.api.deps import require_auth
    from app.api.routes import router
    from app.api.routes_source_insights import router as insights_router
    from app.api.routes_source_test import router as test_router

    mock = MockProvider()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        es = InMemoryESClient()
        es.log_date_fields = {"@timestamp"}
        state = AppState.create(secrets=secrets, es=es,
                                provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
        await state.startup(start_poller=False)
        prefs = state.prefs.model_copy(update={"setup_complete": True})
        if denies is not None:
            prefs = prefs.model_copy(update={"rbac": prefs.rbac.model_copy(update={
                "enabled": True, "denies": denies})})
        await state.update_prefs(prefs)
        app.state.tlsoc = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    deps = [Depends(require_auth)] if auth else None
    kwargs = {"dependencies": deps} if deps else {}
    api.include_router(router, **kwargs)
    api.include_router(test_router, **kwargs)
    api.include_router(insights_router, **kwargs)
    mount_moved_routers(api, dependencies=deps)
    return api


@pytest.fixture
def client(monkeypatch):
    async def resolve(host: str, port: int) -> list[str]:
        return ["10.1.1.1"]

    class _Writer:
        def get_extra_info(self, key: str) -> Any:
            return None

        def close(self) -> None:
            return None

    async def open_conn(host, port, *, ssl_context, server_hostname):  # noqa: ANN001
        return None, _Writer()

    monkeypatch.setattr(st, "RESOLVE", resolve)
    monkeypatch.setattr(st, "OPEN_CONNECTION", open_conn)
    st.REGISTRY.clear()
    from app.api import routes_source_test

    routes_source_test.LIMITER.reset()
    routes_source_test._PATTERN_ROWS.clear()
    secrets = Secrets(anthropic_api_key=None, openai_api_key=None, es_url="https://elasticsearch:9200",
                      es_api_key="DEPLOY-KEY")
    with TestClient(_build_app(secrets)) as c:
        state = c.app.state.tlsoc
        monkeypatch.setattr(st, "CLIENT_FACTORY", lambda _s: state.es)
        yield c


def _seed(state: AppState, n: int = 10) -> None:
    for i in range(n):
        state.es.add_log("logs-app-2026.12.13", {
            "@timestamp": now_utc().isoformat(), "event": {"kind": "alert", "severity": 40, "module": "m"},
            "user": {"name": "u"}, "host": {"name": f"h{i % 3}"}, "source": {"ip": "10.0.0.1"},
            "rule": {"name": "r"}, "message": "m"}, doc_id=f"d{i}")


def _save(client: TestClient, sid: str = "corp", **config: Any) -> None:
    cfg = {"es_url": "https://es.corp:9200", "data_view_pattern": "logs-app-*", **config}
    r = client.post("/api/sources", json={"id": sid, "source_type": "elasticsearch", "config": cfg,
                                          "secrets": {"es_api_key": SECRET}})
    assert r.status_code == 200, r.text


def _rows(client: TestClient, action: str = "source.tested") -> list[dict[str, Any]]:
    state = client.app.state.tlsoc

    async def read() -> list[dict[str, Any]]:
        return await state.audit.records(limit=500)

    rows = client.portal.call(read)
    return [r for r in rows if r.get("action") == action]


def test_contract_and_audit_row(client) -> None:
    state = client.app.state.tlsoc
    _seed(state)
    _save(client)
    r = client.post("/api/sources/test", json={"group": "connection", "source_id": "corp"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert re.fullmatch(r"[0-9a-f]{32}", body["run_id"])
    assert body["group"] == "connection" and body["source_id"] == "corp" and body["draft"] is False
    assert body["endpoint"] == "https://es.corp:9200"
    assert [c["id"] for c in body["checks"]] == ["C1", "C2"]
    for check in body["checks"]:
        assert {"status", "summary", "evidence", "calls", "duration_ms", "title"} <= set(check)
    rows = _rows(client)
    assert len(rows) == 1
    row = rows[0]
    assert row["run_id"] == body["run_id"] and row["source_id"] == "corp"
    assert row["tool_input"]["endpoint"] == "https://es.corp:9200"
    assert row["tool_input"]["statuses"] == {"C1": "pass", "C2": "pass"}
    assert re.fullmatch(r"[0-9a-f]{16}", row["tool_input"]["config_hash"])
    assert row["result_summary"].startswith("Tested the connection of 'Elasticsearch / ELK' at")
    # SRC-X14: the counts read as words ("0 warnings", "1 warning").
    assert row["result_summary"].endswith(": 2 passed, 0 warnings, 0 failed.")
    from app.api.routes_source_test import _result_summary

    assert _result_summary("connection", "x", None, {"pass": 1, "warn": 1}).endswith(
        "1 passed, 1 warning, 0 failed.")
    assert SECRET not in json.dumps(row) and SECRET not in r.text


def test_full_clean_run_is_stored_and_draft_is_not(client) -> None:
    state = client.app.state.tlsoc
    _seed(state)
    _save(client)
    run_id = "a" * 32
    for group in st.GROUP_ORDER:
        r = client.post("/api/sources/test", json={"group": group, "source_id": "corp", "run_id": run_id})
        assert r.status_code == 200, r.text
        assert r.json()["run_id"] == run_id
    assert r.json()["stored"] is True
    report = client.get("/api/sources/corp/test")
    assert report.status_code == 200
    rep = report.json()
    assert rep["complete"] is True and rep["run_id"] == run_id
    assert {c["id"] for c in rep["checks"]} >= {"C1", "C3", "C6", "C8", "C16", "C21"}
    for check in rep["checks"]:
        assert set(check) == {"id", "group", "title", "status", "summary", "remediation", "duration_ms", "metrics"}
    assert SECRET not in report.text and "raw_json" not in report.text
    # No reporting host or dataset name is stored (SPEC 4.9).
    assert "'h0'" not in report.text and "the largest is" not in report.text
    # A draft run is never stored.
    st.REGISTRY.clear()
    draft = client.post("/api/sources/test", json={"group": "preview", "source_id": "corp",
                                                   "config": {"data_view_pattern": "other-*"}})
    assert draft.json()["stored"] is False and draft.json()["draft"] is True


def test_a_run_stopped_by_the_person_is_not_stored(client, monkeypatch) -> None:
    """SRC-C11 (SPEC 5.3): Stop aborts the last group's request; the server finishes it
    and writes its row, but a run the person left is not stored."""
    from starlette.requests import Request as StarletteRequest

    state = client.app.state.tlsoc
    _seed(state)
    _save(client)
    run_id = "e" * 32
    for group in st.GROUP_ORDER[:-1]:
        assert client.post("/api/sources/test", json={"group": group, "source_id": "corp",
                                                      "run_id": run_id}).status_code == 200

    async def gone(self) -> bool:
        return True

    monkeypatch.setattr(StarletteRequest, "is_disconnected", gone)
    rows_before = len(_rows(client))
    r = client.post("/api/sources/test", json={"group": "preview", "source_id": "corp", "run_id": run_id})
    assert r.status_code == 200 and r.json()["stored"] is False
    assert len(_rows(client)) == rows_before + 1
    assert client.get("/api/sources/corp/test").status_code == 404


def test_restart_gives_incomplete_and_single_check_merges(client) -> None:
    state = client.app.state.tlsoc
    _seed(state)
    _save(client)
    r = client.post("/api/sources/test", json={"group": "preview", "source_id": "corp", "run_id": "b" * 32})
    assert r.json()["stored"] is True
    c21 = next(c for c in r.json()["checks"] if c["id"] == "C21")
    assert c21["evidence"]["partial_run"] is True
    rep = client.get("/api/sources/corp/test").json()
    assert rep["complete"] is False and rep["overall"] in ("incomplete", "problems")
    one = client.post("/api/sources/test", json={"group": "preview", "check": "C17", "source_id": "corp"})
    assert one.status_code == 200 and [c["id"] for c in one.json()["checks"]] == ["C17"]
    merged = client.get("/api/sources/corp/test").json()
    assert merged["last_rerun"]["check"] == "C17"


def test_stop_rule_for_a_draft_without_url(client) -> None:
    r = client.post("/api/sources/test", json={"group": "connection", "source_type": "elasticsearch",
                                               "config": {"data_view_pattern": "x-*"}})
    body = r.json()
    assert body["stop"] is True and body["stop_reason"] == "Fix the connection, then test again."
    assert body["source_id"] is None and body["endpoint"] is None
    row = _rows(client)[-1]
    assert row["source_id"] is None and row["target"]["id"] == "draft-elasticsearch"


@pytest.mark.parametrize("payload, status, code, message", [
    ({"group": "connection", "source_type": "nope"}, 400, "source_type_unknown", "This connector type is not known."),
    ({"group": "connection", "source_id": "missing"}, 404, "source_not_found",
     "This source does not exist or was removed."),
    ({"group": "receiver", "source_type": "elasticsearch"}, 422, "source_test_group_mismatch",
     "That group does not apply to this kind of source."),
    ({"group": "connection", "check": "C6", "source_type": "elasticsearch"}, 422, "source_test_check_unknown",
     "This check is not part of that group."),
])
def test_error_codes(client, payload, status, code, message) -> None:
    r = client.post("/api/sources/test", json=payload)
    assert r.status_code == status, r.text
    assert r.json()["detail"] == {"code": code, "message": message}


def test_check_pattern_accepts_c24(client) -> None:
    """Round 21 (FIX-D8): ``check`` accepts C24 (and still refuses C19, C20 and C25)."""
    from app.models_sources import SourceTestRequest

    assert SourceTestRequest(group="data", check="C24", source_type="elasticsearch").check == "C24"
    for bad in ("C19", "C20", "C25"):
        with pytest.raises(ValueError):
            SourceTestRequest(group="data", check=bad, source_type="elasticsearch")
    _save(client)
    r = client.post("/api/sources/test", json={"group": "data", "check": "C24", "source_id": "corp"})
    assert r.status_code == 200, r.text
    assert [c["id"] for c in r.json()["checks"]] == ["C24"]


def test_too_large_unknown_feed_and_validation(client) -> None:
    big = client.post("/api/sources/test", json={"group": "connection", "source_type": "elasticsearch",
                                                 "config": {"x": "y" * 70_000}})
    assert big.status_code == 413 and big.json()["detail"]["code"] == "source_test_too_large"
    _save(client)
    feed = client.post("/api/sources/test", json={"group": "indices", "source_id": "corp",
                                                  "options": {"feed_id": "nope"}})
    assert feed.status_code == 422 and feed.json()["detail"] == {
        "code": "source_test_feed_unknown", "message": "This source has no feed with that id."}
    bad_run = client.post("/api/sources/test", json={"group": "connection", "source_id": "corp", "run_id": "XYZ"})
    assert bad_run.status_code == 422


def test_rate_limit(client) -> None:
    from app.api import routes_source_test

    routes_source_test.LIMITER.active["anonymous"] = 2
    routes_source_test.LIMITER.active[""] = 2
    r = client.post("/api/sources/test", json={"group": "connection", "source_type": "elasticsearch",
                                               "config": {"es_url": "https://x:9200"}})
    routes_source_test.LIMITER.reset()
    assert r.status_code == 429 and r.headers.get("Retry-After")
    assert r.json()["detail"] == {"code": "source_test_busy", "message": "Too many tests at once. Try again shortly."}


def test_audit_failure_answers_503(client, monkeypatch) -> None:
    state = client.app.state.tlsoc
    _save(client)

    async def boom(**_kwargs: Any) -> None:
        raise RuntimeError("audit store down")

    monkeypatch.setattr(state.audit, "record_strict", boom)
    r = client.post("/api/sources/test", json={"group": "connection", "source_id": "corp"})
    assert r.status_code == 503
    assert r.json()["detail"] == {"code": "audit_unavailable",
                                  "message": "The test ran but could not be recorded, so its result is not shown."}


def test_pattern_checks_are_coalesced(client) -> None:
    _save(client)
    for _ in range(3):
        r = client.post("/api/sources/test", json={"group": "indices", "check": "C6", "source_id": "corp",
                                                   "options": {"patterns": ["logs-*"]}})
        assert r.status_code == 200, r.text
    rows = _rows(client)
    assert len(rows) == 1 and rows[0]["tool_input"]["coalesced"] is True


def test_pattern_checks_against_other_addresses_each_write_a_row(client) -> None:
    """SRC-C4: a Check pattern against another address is a read of another cluster,
    so it writes its own row naming that endpoint (coalesced per person, source,
    endpoint and configuration only)."""
    for host in ("cluster-a", "cluster-b", "cluster-a"):
        r = client.post("/api/sources/test", json={
            "group": "indices", "check": "C6", "source_type": "elasticsearch",
            "config": {"es_url": f"https://{host}.example:9200", "data_view_pattern": "logs-*"},
            "secrets": {"es_api_key": "k"}, "options": {"patterns": ["logs-*"]}})
        assert r.status_code == 200, r.text
    endpoints = [row["tool_input"]["endpoint"] for row in _rows(client)]
    assert sorted(endpoints) == ["https://cluster-a.example:9200", "https://cluster-b.example:9200"]


def test_deadline_ends_with_skipped_checks(client, monkeypatch) -> None:
    state = client.app.state.tlsoc
    _seed(state)
    _save(client)
    monkeypatch.setitem(st.GROUP_DEADLINE_S, "data", 0.2)
    monkeypatch.setattr(st, "CALL_TIMEOUT_S", 0.1)
    original = state.es.search_logs

    async def stall(index: str, body: dict[str, Any]) -> dict[str, Any]:
        await asyncio.sleep(2)
        return await original(index, body)

    monkeypatch.setattr(state.es, "search_logs", stall)
    r = client.post("/api/sources/test", json={"group": "data", "source_id": "corp"})
    assert r.status_code == 200
    statuses = {c["status"] for c in r.json()["checks"]}
    assert statuses & {"skipped", "fail"}
    assert _rows(client)[-1]["outcome"] in ("partial", "success")


def test_demo_refuses_a_real_source_and_tests_the_demo_copy(client) -> None:
    _save(client)
    assert client.post("/api/demo/enable", json={"mode": "seeded"}).status_code in (200, 202)
    try:
        r = client.post("/api/sources/test", json={"group": "connection", "source_id": "corp"})
        assert r.status_code == 409 and r.json()["detail"]["code"] == "source_demo_active"
        # SRC-C3: the legacy one-shot test refuses the same way, before any read, for
        # the primary source and for a draft address alike.
        for body in ({}, {"source_type": "elasticsearch", "config": {"es_url": "http://127.0.0.1:9"}}):
            legacy = client.post("/api/connectors/test", json=body)
            assert legacy.status_code == 409 and legacy.json()["detail"]["code"] == "source_demo_active"
        assert not _rows(client)
        demo = client.post("/api/sources/test", json={"group": "identity", "source_id": "demo-elastic"})
        assert demo.status_code == 200, demo.text
        checks = {c["id"]: c for c in demo.json()["checks"]}
        assert checks["C3"]["summary"] == "An API key named 'agentic-soc-read', created by 'agentic-soc-reader'."
        assert checks["C4"]["status"] == "pass" and checks["C5"]["status"] == "not_permitted"
        assert demo.json()["demo"] is True
    finally:
        client.post("/api/demo/disable")


# Sources SPEC section 6: the seeded Demo's pins. The Demo client knows its date fields (D34,
# R-EVT-1: ``DemoElasticSource`` sets them), so C7 passes and the data group runs. Exact where
# the result does not follow the clock: C8 warns because the newest detection is a storyline
# alert about 20 hours old (the corpus's own detections are two days old or more), and C10 may
# warn that the same quiet Detections feed holds few of its usual alerts today, naming that feed
# (review DEMO-13); both are expected Demo warnings; C11, C12, C14
# and C15 read the mappings, the feeds and the settings. Two more expected warnings are exact
# (Round 19 leftover L9, so the documented list cannot drift): C6, because the ECS event logs
# feed's pattern (logs-demo-ecs-*) always covers the alerts indices the more specific Detections
# feed reads, and C13, because user.name is set on about two thirds of the ECS event logs (63 to
# 66% of the last 24 hours at any hour of the week, under the 80% bar; source.ip, checked
# before it, stays near 84%). Set membership where EVT's feeds or the corpus's day and business
# hours may move it: C18 samples the newest events, which carry a user, a source address and a
# host or not by the hour.
DEMO_EXACT = {"C1": "info", "C2": "info", "C3": "pass", "C4": "pass", "C5": "not_permitted",
              "C6": "warn", "C7": "pass", "C8": "warn", "C24": "pass", "C9": "info", "C11": "pass", "C12": "pass",
              "C13": "warn", "C14": "info", "C15": "info", "C16": "info", "C17": "pass", "C21": "pass"}
DEMO_SETS = {
    "C18": {"pass", "warn"},
    **{k: {"pass", "warn", "info"} for k in ("C10", "C22", "C23")},
}


def test_demo_elastic_pinned_statuses_and_receivers(client) -> None:
    assert client.post("/api/demo/enable", json={"mode": "seeded"}).status_code in (200, 202)
    try:
        state = client.app.state.tlsoc
        assert state._demo.elastic.client.log_date_fields == {"@timestamp", "event.created", "event.ingested"}
        run = "d" * 32
        seen: dict[str, str] = {}
        said: dict[str, str] = {}
        for group in st.GROUP_ORDER:
            r = client.post("/api/sources/test", json={"group": group, "source_id": "demo-elastic", "run_id": run})
            assert r.status_code == 200, r.text
            assert r.json()["demo"] is True and r.json()["stop_reason"] is None
            seen.update({c["id"]: c["status"] for c in r.json()["checks"]})
            said.update({c["id"]: c["summary"] for c in r.json()["checks"]})
        assert {k: seen.get(k) for k in DEMO_EXACT} == DEMO_EXACT
        assert {k: seen.get(k) for k in DEMO_SETS if seen.get(k) not in DEMO_SETS[k]} == {}
        # Review DEMO-13: the expected Demo warnings name the feed they are about, the quiet
        # Detections feed, never the whole source (its event logs feed is busy).
        assert said["C8"].startswith("The newest event in 'logs-demo-ecs-alerts-*' is "), said["C8"]
        # Leftover L9: the two structural warnings, word for word but the dated index and the share.
        assert re.fullmatch(r"Feeds 'Detections' and 'ECS event logs' both match 'logs-demo-ecs-alerts-"
                            r"\d{4}\.\d{2}\.\d{2}'\. The more specific feed reads it\.", said["C6"]), said["C6"]
        assert re.fullmatch(r"'user\.name' is set on \d+% of events in 'ECS event logs'\.", said["C13"]), said["C13"]
        if seen["C10"] == "warn":
            assert said["C10"].startswith("The 'Detections' feed's "), said["C10"]
        preview = client.post("/api/sources/test", json={"group": "preview", "source_id": "demo-elastic"})
        c16 = {c["id"]: c for c in preview.json()["checks"]}["C16"]
        assert c16["summary"] == "Demo mode never polls this source into cases."
        # The Demo's push sources answer the receiver group without binding anything.
        for sid in ("demo-splunk", "demo-syslog"):
            r = client.post("/api/sources/test", json={"group": "receiver", "source_id": sid})
            assert r.status_code == 200, r.text
            checks = {c["id"]: c for c in r.json()["checks"]}
            assert re.match(r"^\d+ events? received in the last 24 hours(; the last .+ ago)?\.$",
                            checks["R6"]["summary"]), checks["R6"]["summary"]
            first = checks.get("R1") or checks.get("R4")
            assert first is not None and first["status"] == "info"
            assert first["summary"] == "Demo mode simulates this sender; no listener is bound."
    finally:
        client.post("/api/demo/disable")


def test_rbac_read_only_cannot_test_and_cases_mask(monkeypatch) -> None:
    secrets = Secrets(anthropic_api_key=None, openai_api_key=None, auth_enabled=True,
                      auth_jwt_secret="src-rbac-secret", auth_seed_admin=True)
    with TestClient(_build_app(secrets, auth=True, denies={"analyst_tier1": {"cases": ["read"]}})) as client:
        assert client.post("/api/auth/login", json={"username": "Admin", "password": "Admin@123"}).status_code == 200
        assert client.post("/api/sources", json={"id": "corp", "source_type": "elasticsearch",
                                                 "config": {"data_view_pattern": "x-*"}}).status_code == 200
        created = client.post("/api/users", json={"username": "tier1", "password": "tier1-pass-1234",
                                                   "role": "analyst_tier1"})
        assert created.status_code == 200, created.text
        ready_user(client, "tier1", "tier1-pass-1234")
        client.post("/api/auth/logout")
        assert client.post("/api/auth/login", json={"username": "tier1", "password": "tier1-pass-1234"}).status_code == 200
        denied = client.post("/api/sources/test", json={"group": "connection", "source_id": "corp"})
        assert denied.status_code == 403
        insights = client.get("/api/sources/corp/insights")
        assert insights.status_code == 200, insights.text
        assert insights.json()["cases"] == {"available": False, "reason": "no_permission"}
        assert client.get("/api/sources/corp/test").status_code == 404

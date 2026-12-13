"""Round 19 EVT: log rows carry the feed's role and id (EVT SPEC 4.3).

``log_row`` adds ``role`` and ``feed_id``; ``GET /api/logs`` and ``GET
/api/sources/{id}/logs`` rows carry them from a source with feeds; chat's
``browse_row`` copies named keys only, so nothing new reaches a model."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.agents.chat_tools.logs import browse_row
from app.config import Preferences, Secrets
from app.engine.log_rows import log_row
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.models import RawEvent
from app.state import AppState
from tests.explore_support import BASE_MS, doc, iso


def test_log_row_carries_role_and_feed_id() -> None:
    ev = RawEvent(id="a", index="i", source={"message": "m"}, index_role="alerts", feed_id="det")
    row = log_row(ev)
    assert row["role"] == "alerts" and row["feed_id"] == "det"
    plain = log_row(RawEvent(id="b", source={}))
    assert plain["role"] == "events" and plain["feed_id"] == ""
    assert list(row)[-1] == "_raw"


def test_log_row_names_the_level_only_with_a_ceiling() -> None:
    """EVT review RC-04: a caller that knows the source's ceiling gets the named level."""
    ev = RawEvent(id="a", index="i", source={}, severity=12.0)
    assert "level" not in log_row(ev)
    row = log_row(ev, scale_max=15)
    assert (row["level"], row["scale_max"]) == ("critical", 15.0)
    assert log_row(ev, scale_max=100)["level"] == "low"


def test_browse_row_keys_are_unchanged() -> None:
    row = {**log_row(RawEvent(id="a", index="i", source={"message": "m"}, index_role="alerts", feed_id="det")),
           "source_id": "s", "source_name": "S"}
    out = browse_row(row)
    assert "role" not in out and "feed_id" not in out
    assert set(out) == set(browse_row({k: v for k, v in row.items() if k not in ("role", "feed_id")}))


def _app() -> FastAPI:
    from app.api.routes import router as monolith_router

    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
                      openai_api_key=None)
    mock = MockProvider()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state = AppState.create(secrets=secrets, es=InMemoryESClient(),
                                provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
        await state.startup(start_poller=False)
        prefs: Preferences = state.prefs.model_copy(deep=True)
        prefs.setup_complete = True
        await state.update_prefs(prefs)
        app.state.tlsoc = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    api.include_router(monolith_router)
    return api


def test_the_logs_routes_carry_role_and_feed_from_feeds() -> None:
    with TestClient(_app()) as c:
        es = c.app.state.tlsoc.es
        es.add_log("logs-alerts-1", doc(BASE_MS, rule={"name": "Port scan"}), doc_id="a1")
        es.add_log("logs-events-1", doc(BASE_MS + 1_000), doc_id="e1")
        r = c.post("/api/sources", json={"id": "ecs", "source_type": "elasticsearch", "config": {
            "data_view_pattern": "logs-*", "index_patterns": [
                {"id": "det", "pattern": "logs-alerts-*", "role": "alerts"},
                {"id": "all", "pattern": "logs-*", "role": "events"}]}})
        assert r.status_code == 200, r.text
        params = {"from": iso(BASE_MS - 60_000), "to": iso(BASE_MS + 60_000)}
        rows = {row["id"]: row for row in c.get("/api/logs", params=params).json()["logs"]}
        assert (rows["a1"]["role"], rows["a1"]["feed_id"]) == ("alerts", "det")
        assert (rows["e1"]["role"], rows["e1"]["feed_id"]) == ("events", "all")
        single = c.get("/api/sources/ecs/logs", params=params).json()
        by_id = {row["id"]: row for row in single["logs"]}
        assert by_id["a1"]["role"] == "alerts" and by_id["e1"]["feed_id"] == "all"

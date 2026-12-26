"""Round 21 (FIX-D10, A4): a rule filter also matches each feed's own rule fields.

A feed that maps its own rule field (a raw Windows feed reading ``event.action``) records the
rule its events are cased under from that field, but every rule filter read the source's rule
field only, so "Open in Logs" on such a case found nothing. A rule filter now adds, beside the
source-level clauses, each overriding feed's own rule field (and rule name field) matched on
that feed's concrete indices only; the KQL names the feed by its pattern. Offline: the
in-memory client."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace
from typing import Any

import pytest

from app.config import Preferences
from app.connectors import filter_grammar as fg
from app.connectors.base import StructuredQuery
from app.connectors.elastic import (
    ElasticConnector,
    FeedRuleScope,
    LogFilterQuery,
    _scope_index_kql,
    rule_identity_clause,
)
from app.constants import EntityType
from app.engine import fail_open, log_explore
from app.es.fake import InMemoryESClient
from app.utils import now_utc, to_millis

RULE = "logon-failed"
FEEDS = [
    {"pattern": "logs-*", "role": "events"},
    {"pattern": "raw-*", "role": "events", "field_mapping": {"rule_field": "event.action"}},
]


@pytest.fixture(autouse=True)
def _fresh_index_lists():
    log_explore.clear_index_lists()
    yield
    log_explore.clear_index_lists()


def _doc(*, action: str = "other", module: str = "winlog", ts: int | None = None, ip: str = "192.0.2.5") -> dict:
    from datetime import datetime, timezone

    ms = ts if ts is not None else to_millis(now_utc()) - 60_000
    return {"@timestamp": datetime.fromtimestamp(ms / 1000, tz=timezone.utc).isoformat(),
            "event": {"action": action, "module": module}, "source": {"ip": ip},
            "host": {"name": "dc01"}, "user": {"name": "alice"}, "message": f"{action} {module}"}


class _Spy(InMemoryESClient):
    def __init__(self) -> None:
        super().__init__()
        self.bodies: list[dict[str, Any]] = []
        self.caps_calls: list[tuple[str, Any]] = []
        #: The concrete indices a real cluster lists for the data view (a data stream's
        #: backing indices, which the in-memory client cannot resolve from a pattern).
        self.listed: list[str] | None = None

    async def search_logs(self, index: str, body: dict[str, Any]) -> dict[str, Any]:
        self.bodies.append(body)
        return await super().search_logs(index, body)

    async def field_caps_logs(self, index: str, fields: list[str] | None = None,
                              include_unmapped: bool = False) -> dict[str, Any] | None:
        self.caps_calls.append((index, fields))
        if self.listed is not None and fields == ["@timestamp"]:
            return {"indices": list(self.listed), "fields": {}}
        return await super().field_caps_logs(index, fields, include_unmapped)

    def list_reads(self) -> int:
        return sum(1 for _i, fields in self.caps_calls if fields == ["@timestamp"])


def _es() -> _Spy:
    es = _Spy()
    es.add_log("raw-win-1", _doc(action=RULE, module="winlog"), doc_id="raw-match")
    es.add_log("logs-ecs-1", _doc(action="other", module=RULE), doc_id="ecs-match")
    # The feed's own field on another feed's index never matches.
    es.add_log("logs-ecs-1", _doc(action=RULE, module="auth"), doc_id="ecs-action-only")
    return es


def _conn(es: InMemoryESClient, feeds: list[dict] | None = None, sid: str = "s1") -> ElasticConnector:
    return ElasticConnector(es, config={"index_patterns": feeds or FEEDS}, connector_id=sid)


def _prefs() -> Preferences:
    return Preferences(rule_catalog=[])


def _run(coro: Any) -> Any:
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


def _ids(result: Any) -> set[str]:
    return {e.id for e in result.events}


# --------------------------------------------------------------------------- #
# Matching
# --------------------------------------------------------------------------- #
def test_a_raw_feed_rule_matches_on_the_union_read() -> None:
    es = _es()
    conn = _conn(es)
    for query in (LogFilterQuery(rule_any=RULE, time_from="now-1h"), StructuredQuery(rule=RULE, time_from="now-1h")):
        result = _run(conn.search(_prefs(), query))
        assert _ids(result) == {"raw-match", "ecs-match"}, query


def test_a_feed_field_is_matched_only_on_that_feeds_indices() -> None:
    es = _es()
    result = _run(_conn(es).search(_prefs(), LogFilterQuery(rule_any=RULE, time_from="now-1h")))
    assert "ecs-action-only" not in _ids(result)
    scoped = [c for c in es.bodies[-1]["query"]["bool"]["filter"] if "bool" in c and "should" in c["bool"]]
    terms = [s["bool"]["filter"][0] for s in scoped[0]["bool"]["should"]
             if isinstance(s, dict) and "bool" in s and "filter" in s["bool"]]
    assert terms == [{"terms": {"_index": ["raw-win-1"]}}]


def test_a_data_stream_backing_index_is_scoped_by_its_stream_feed() -> None:
    es = _Spy()
    es.listed = [".ds-raw-win-2026.12.01-000001", "logs-ecs-1"]
    conn = _conn(es)
    scopes = _run(conn.feed_rule_scopes(_prefs()))
    assert [s.indices for s in scopes] == [(".ds-raw-win-2026.12.01-000001",)]
    assert scopes[0].backing is True
    assert _scope_index_kql(scopes[0]) == "(_index : raw-* or _index : .ds-raw-*-*)"


def test_values_and_index_names_are_escaped_in_the_rendering() -> None:
    value = 'a"b\\c'
    scope = FeedRuleScope(feed_id="raw", pattern="raw-[ab]*", winners=(), indices=('raw-"x',),
                          rule_field="event.action", rule_name_field=None)
    clause, kql = rule_identity_clause(_prefs(), value, feed_scopes=[scope])
    assert 'event.action : "a\\"b\\\\c"' in kql
    assert '_index : ("raw-\\"x")' in kql
    # The value is a bound term value in the body, never query text (#9).
    assert {"terms": {"_index": ['raw-"x']}} in clause["bool"]["should"][-1]["bool"]["filter"]
    assert "query_string" not in str(clause)


def test_the_audited_query_text_names_the_scope() -> None:
    result = _run(_conn(_es()).search(_prefs(), LogFilterQuery(rule_any=RULE, time_from="now-1h")))
    assert result.rendering.query == (
        f'(event.module : "{RULE}" or rule.name : "{RULE}" or '
        f'(_index : raw-* and (event.action : "{RULE}")))')
    plain = _run(_conn(_es()).search(_prefs(), StructuredQuery(rule=RULE, time_from="now-1h")))
    assert plain.rendering.query == f'(event.module : "{RULE}" or (_index : raw-* and event.action : "{RULE}"))'


def test_the_scope_kql_names_the_feed_pattern_and_its_winners() -> None:
    conn = _conn(InMemoryESClient(), [
        {"pattern": "raw-*", "role": "events", "field_mapping": {"rule_field": "event.action"}},
        {"pattern": "raw-noisy-*", "role": "ignore"},
        {"pattern": "raw-alerts-*", "role": "alerts"},
    ])
    raw = conn.feeds()[0]
    scopes = conn.rule_scopes_from(_prefs(), {raw.id: ["raw-a"]})
    assert len(scopes) == 1
    assert _scope_index_kql(scopes[0]) == "_index : raw-* and not (_index : raw-noisy-* or _index : raw-alerts-*)"


def test_a_data_stream_scope_renders_its_backing_form() -> None:
    scope = FeedRuleScope(feed_id="raw", pattern="raw-*", winners=("raw-noisy-*",),
                          indices=(".ds-raw-win-2026.12.01-000001",), rule_field="event.action",
                          rule_name_field=None)
    assert _scope_index_kql(scope) == (
        "(_index : raw-* or _index : .ds-raw-*-*) and not ((_index : raw-noisy-* or _index : .ds-raw-noisy-*-*))")


def test_a_scope_with_many_indices_keeps_the_audited_text_whole() -> None:
    es = _Spy()
    for i in range(500):
        es.add_log(f"raw-win-{i:03d}", _doc(action=RULE), doc_id=f"r{i}")
    conn = _conn(es, [*FEEDS, {"pattern": "logs-noisy-*", "role": "ignore"}])
    result = _run(conn.search(_prefs(), LogFilterQuery(rule_any=RULE, time_from="now-1h", ip="192.0.2.5")))
    text = result.rendering.query
    assert len(text) < 4000
    assert f'event.action : "{RULE}"' in text and "not _index : logs-noisy-*" in text
    assert 'source.ip : "192.0.2.5"' in text
    body = es.bodies[-1]
    flat = str(body)
    assert flat.count("raw-win-") == 500


def test_no_feed_override_leaves_every_body_unchanged() -> None:
    es = _es()
    conn = _conn(es, [{"pattern": "logs-*", "role": "events"}, {"pattern": "raw-*", "role": "events"}])
    _run(conn.search(_prefs(), LogFilterQuery(rule_any=RULE, time_from="now-1h")))
    _run(conn.search(_prefs(), StructuredQuery(rule=RULE, time_from="now-1h")))
    assert es.caps_calls == []
    clause, _kql = rule_identity_clause(_prefs(), RULE)
    assert clause in es.bodies[0]["query"]["bool"]["filter"]
    assert es.bodies[1]["query"]["bool"]["filter"][0] == {"term": {"event.module": RULE}}


def test_a_feed_overriding_only_the_rule_name_field_leaves_the_plain_term_unchanged() -> None:
    es = _es()
    conn = _conn(es, [{"pattern": "logs-*", "role": "events"},
                      {"pattern": "raw-*", "role": "events", "field_mapping": {"rule_name_field": "winlog.task"}}])
    _run(conn.search(_prefs(), StructuredQuery(rule=RULE, time_from="now-1h")))
    assert es.caps_calls == []
    assert es.bodies[-1]["query"]["bool"]["filter"][0] == {"term": {"event.module": RULE}}
    scopes = _run(conn.feed_rule_scopes(_prefs()))
    assert [(s.rule_field, s.rule_name_field) for s in scopes] == [("event.module", "winlog.task")]


@pytest.mark.parametrize("mapping", [
    {"rule_name_field": "event.module"},            # the source's rule field
    {"rule_name_field": "rule.name"},               # the source's rule name field
    {"rule_field": "event.module", "rule_name_field": "event.module"},
])
def test_a_feed_whose_name_field_the_source_already_matches_gets_no_scope(mapping) -> None:
    """Review FIX-R3: a feed whose rule fields add no field the source does not already match
    on every index is not an override: no index list read, the rule body byte-identical."""
    es = _es()
    conn = _conn(es, [{"pattern": "logs-*", "role": "events"},
                      {"pattern": "raw-*", "role": "events", "field_mapping": mapping}])
    assert conn._rule_override_feeds(_prefs()) == []
    _run(conn.search(_prefs(), LogFilterQuery(rule_any=RULE, time_from="now-1h")))
    assert es.list_reads() == 0
    clause, kql = rule_identity_clause(_prefs(), RULE)
    assert clause in es.bodies[-1]["query"]["bool"]["filter"]
    raw = conn.feeds()[1]
    assert conn.rule_scopes_from(_prefs(), {raw.id: ["raw-win-1"]}) == ()


def test_an_index_created_after_the_list_was_read_is_scoped() -> None:
    es = _es()
    conn = _conn(es)
    first = _run(conn.search(_prefs(), LogFilterQuery(rule_any=RULE, time_from="now-1h")))
    assert _ids(first) == {"raw-match", "ecs-match"}
    es.add_log("raw-win-2", _doc(action=RULE), doc_id="rolled-over")
    second = _run(conn.search(_prefs(), LogFilterQuery(rule_any=RULE, time_from="now-1h")))
    assert "rolled-over" in _ids(second)


def _one_millisecond(monkeypatch: pytest.MonkeyPatch) -> int:
    """Hold the index list's wall clock and every read's window end on one millisecond, as
    a fast in-memory read can: returns that millisecond."""
    import time as real_time
    from datetime import datetime, timezone

    import app.utils

    held = datetime.now(timezone.utc)
    monkeypatch.setattr(log_explore, "time", SimpleNamespace(time=held.timestamp,
                                                             monotonic=real_time.monotonic))
    monkeypatch.setattr(app.utils, "now_utc", lambda: held)
    return int(held.timestamp() * 1000)


def test_an_index_created_in_the_same_millisecond_as_the_list_read_is_scoped(monkeypatch) -> None:
    """Round 21 (I24): the deterministic twin of the case above. The second read's window
    ends in the millisecond the cached list was fetched in, so the cache cannot tell which
    came first: the list is read again rather than missing the new index."""
    _one_millisecond(monkeypatch)
    es = _es()
    conn = _conn(es)
    first = _run(conn.search(_prefs(), LogFilterQuery(rule_any=RULE, time_from="now-1h")))
    assert _ids(first) == {"raw-match", "ecs-match"}
    es.add_log("raw-win-2", _doc(action=RULE), doc_id="rolled-over")
    second = _run(conn.search(_prefs(), LogFilterQuery(rule_any=RULE, time_from="now-1h")))
    assert "rolled-over" in _ids(second)
    assert es.list_reads() == 2


def test_a_list_read_in_the_window_ends_millisecond_is_read_once_and_then_again(monkeypatch) -> None:
    """Round 21 (I24): a list the call has just read answers at once, even in the window end's
    millisecond (the caller took the end, capped at now, before the call); a cached list
    answers only when it was fetched in a later millisecond than the window's end."""
    end_ms = _one_millisecond(monkeypatch)
    es = _es()
    conn = _conn(es)
    prefs = conn._effective_prefs(_prefs())
    listed, fetched = _run(log_explore.index_list_with_time(conn, prefs, "s1", fresh_after_ms=end_ms))
    assert fetched == end_ms and sorted(listed) == ["logs-ecs-1", "raw-win-1"]
    assert es.list_reads() == 1
    es.add_log("raw-win-2", _doc(action=RULE), doc_id="rolled-over")
    listed, _fetched = _run(log_explore.index_list_with_time(conn, prefs, "s1", fresh_after_ms=end_ms))
    assert "raw-win-2" in listed and es.list_reads() == 2
    listed, _fetched = _run(log_explore.index_list_with_time(conn, prefs, "s1", fresh_after_ms=end_ms - 1))
    assert "raw-win-2" in listed and es.list_reads() == 2
    listed, _fetched = _run(log_explore.index_list_with_time(conn, prefs, "s1"))
    assert es.list_reads() == 2


def test_an_unreadable_index_list_keeps_todays_clauses_and_counts_a_skipped_step() -> None:
    es = _es()
    es.field_caps_error = RuntimeError("cluster_block_exception")
    result = _run(_conn(es).search(_prefs(), LogFilterQuery(rule_any=RULE, time_from="now-1h")))
    assert _ids(result) == {"ecs-match"}
    clause, kql = rule_identity_clause(_prefs(), RULE)
    assert clause in es.bodies[-1]["query"]["bool"]["filter"]
    assert result.rendering.query == kql
    assert fail_open.totals()["rule_scope_read"] == 1


def test_ignore_and_disabled_feeds_get_no_scope() -> None:
    conn = _conn(InMemoryESClient(), [
        {"pattern": "logs-*", "role": "events"},
        {"pattern": "raw-*", "role": "ignore", "field_mapping": {"rule_field": "event.action"}},
        {"pattern": "old-*", "role": "events", "enabled": False, "field_mapping": {"rule_field": "event.action"}},
    ])
    assert conn._rule_override_feeds(_prefs()) == []
    assert _run(conn.feed_rule_scopes(_prefs())) == ()


def test_scopes_read_the_index_list_on_the_log_client() -> None:
    es = _es()
    _run(_conn(es).search(_prefs(), LogFilterQuery(rule_any=RULE, time_from="now-1h")))
    assert es.list_reads() == 1
    assert all(index == "logs-*,raw-*" for index, _fields in es.caps_calls)


@pytest.mark.parametrize("value", [RULE, "a b", 'q"x'])
def test_rule_identity_clause_without_scopes_is_unchanged(value: str) -> None:
    """Golden: with no scope the clause is the source's rule field and rule name field, as before."""
    from app.connectors.entity_fields import exact_value_clause

    prefs = _prefs()
    clause, kql = rule_identity_clause(prefs, value)
    assert clause == {"bool": {"should": [exact_value_clause("event.module", value),
                                          exact_value_clause("rule.name", value)],
                               "minimum_should_match": 1}}
    escaped = value.replace("\\", "\\\\").replace('"', '\\"')
    assert kql == f'(event.module : "{escaped}" or rule.name : "{escaped}")'
    assert (clause, kql) == rule_identity_clause(prefs, value, feed_scopes=())


# --------------------------------------------------------------------------- #
# The three context builders
# --------------------------------------------------------------------------- #
def _window() -> log_explore.Window:
    now = to_millis(now_utc())
    return log_explore.Window(from_ms=now - 3_600_000, to_ms=now, now_ms=now)


def _prepared(conn: ElasticConnector) -> log_explore.Prepared:
    return log_explore.Prepared(target=log_explore.ExploreTarget(source_id="s1", source_name="S1", mode="native"),
                                conn=conn)


def test_the_logs_explorer_rule_keyword_uses_the_feed_scopes() -> None:
    es = _es()
    p = _prepared(_conn(es))
    parsed = fg.parse(f'@rule:"{RULE}"')
    _run(log_explore._prepare_native(p, _prefs(), parsed, _window(), need_indices=False))
    assert [s.feed_id for s in p.ctx.rule_scopes] == ["raw"]
    compiled = fg.compile_dsl(parsed.ast, p.ctx)
    assert "_index : raw-*" in compiled.kql
    # A query without @rule reads no index list for it.
    es.caps_calls.clear()
    log_explore.clear_index_lists()
    q = _prepared(_conn(es))
    _run(log_explore._prepare_native(q, _prefs(), fg.parse("dc01"), _window(), need_indices=False))
    assert q.ctx.rule_scopes == () and es.list_reads() == 0


def test_the_logs_explorer_builds_scopes_from_its_feed_indices() -> None:
    es = _es()
    p = _prepared(_conn(es))
    parsed = fg.parse(f'@rule:"{RULE}" AND @role:events')
    _run(log_explore._prepare_native(p, _prefs(), parsed, _window(), need_indices=True))
    assert es.list_reads() == 1
    assert [s.indices for s in p.ctx.rule_scopes] == [("raw-win-1",)]


def test_the_hunt_compile_context_carries_the_scopes() -> None:
    from app.engine.hunt_targets import HuntSource, compile_context, prepare_native

    es = _es()
    source = HuntSource(source_id="s1", name="S1", mode="native", conn=_conn(es))
    _run(prepare_native(source, _prefs(), window_end_ms=to_millis(now_utc())))
    assert [s.feed_id for s in source.rule_scopes] == ["raw"]
    ctx = compile_context(source, {}, to_millis(now_utc()))
    assert ctx.rule_scopes == source.rule_scopes


def test_the_chat_where_rule_keyword_uses_the_feed_scopes() -> None:
    from app.agents.chat_tools.logs import compile_where

    es = _es()
    conn = _conn(es)
    ctx = SimpleNamespace(prefs=_prefs())
    args = SimpleNamespace(where=f'@rule:"{RULE}"')
    plan = SimpleNamespace(mode="single", connector=conn, source_id="s1", name="S1")
    window = SimpleNamespace(time_from="now-1h", time_to="now")
    out = _run(compile_where(ctx, args, plan, window))
    assert isinstance(out, tuple), out
    clause, kql = out
    assert "_index : raw-*" in kql and "raw-win-1" in str(clause)


def test_aggregations_and_counts_use_the_same_scopes_as_search() -> None:
    es = _es()
    conn = _conn(es)
    query = LogFilterQuery(rule_any=RULE, time_from="now-1h")
    searched = _run(conn.search(_prefs(), query))
    agg = _run(conn.aggregate(_prefs(), query, ["ip"]))
    composite = _run(conn.aggregate_composite(_prefs(), query, ["ip"]))
    assert agg is not None and agg.total == searched.total == 2
    assert composite is not None and composite.total == 2
    presence = _run(conn.field_presence(_prefs(), query, ["source.ip"]))
    assert presence is not None and presence[0] == 2


def test_a_raw_feed_rule_case_rebuilt_through_the_fallback_reads_its_events() -> None:
    """A case with no member ids rebuilt by ``cluster_for_case`` falls back to a plain search
    by its rule, which now reads the raw feed's events (#3: more correct evidence, the same
    decision code)."""
    from app.constants import CaseStatus, SourceSurface
    from app.engine.case_cluster import cluster_for_case
    from app.models import Case, Entity

    es = _es()
    conn = _conn(es)
    prefs = _prefs()
    case = Case(case_id="case-1", cluster_signature="sig", source_surface=SourceSurface.AUTOMATED_SCAN,
                entity=Entity(type=EntityType.RULE, value=RULE), status=CaseStatus.OPEN,
                created_at=now_utc().isoformat())
    cluster = _run(cluster_for_case(case, es=es, log_source=conn, prefs=prefs, query_source=conn))
    assert cluster is not None
    assert {e.id for e in cluster.member_events} >= {"raw-match", "ecs-match"}


# --------------------------------------------------------------------------- #
# Review FIX-R1: every Python re-check of a native rule read reads the feed's fields
# --------------------------------------------------------------------------- #
def test_the_python_identity_reads_a_feeds_own_rule_field_on_its_own_indices() -> None:
    """A native read returns the raw feed's event through its scope; the Python identity the
    readers re-check it with carries the feed's own rule field for that feed's index only."""
    from app.engine.log_rows import LogFilter, event_rule_identities, feed_rule_fields

    es = _es()
    conn = _conn(es)
    prefs = _prefs()
    eff = conn._effective_prefs(prefs)
    result = _run(conn.search(prefs, LogFilterQuery(rule_any=RULE, time_from="now-1h", size=50)))
    by_id = {e.id: e for e in result.events}
    fields = feed_rule_fields(conn, prefs)
    assert fields is not None
    assert RULE in event_rule_identities(by_id["raw-match"], eff, feed_fields=fields)
    assert RULE not in event_rule_identities(by_id["raw-match"], eff)
    assert all(LogFilter(rule=RULE).matches_event(ev, scale_max=100.0, prefs=eff, feed_fields=fields)
               for ev in result.events)
    # The feed's field on another feed's index is never an identity.
    other = _run(conn.search(prefs, LogFilterQuery(time_from="now-1h", size=50)))
    stray = next(e for e in other.events if e.id == "ecs-action-only")
    assert RULE not in event_rule_identities(stray, eff, feed_fields=fields)
    # A source without an overriding feed needs no resolver.
    plain = _conn(es, [{"pattern": "logs-*", "role": "events"}, {"pattern": "raw-*", "role": "events"}])
    assert feed_rule_fields(plain, prefs) is None


@pytest.fixture
def api_client(secrets, mock_provider):
    from contextlib import asynccontextmanager

    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.api.routes import router
    from app.api.routes_rule_summary import router as summary_router
    from app.state import AppState

    overrides = {"anthropic": mock_provider, "openai": mock_provider, "mock": mock_provider}

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state = AppState.create(secrets=secrets, es=_es(), provider_overrides=overrides)
        await state.startup(start_poller=False)
        await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True, "rule_catalog": []}))
        app.state.tlsoc = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    api.include_router(router)
    api.include_router(summary_router)
    with TestClient(api) as c:
        r = c.post("/api/sources", json={"id": "s1", "source_type": "elasticsearch",
                                         "config": {"index_patterns": FEEDS}})
        assert r.status_code == 200, r.text
        yield c


def test_the_logs_route_reads_a_raw_feed_rule_exactly(api_client) -> None:
    r = api_client.get("/api/logs", params={"rule": RULE, "limit": 200, "from": "now-1h"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert {row["id"] for row in body["logs"]} == {"raw-match", "ecs-match"}
    (status,) = body["sources"]
    assert status["exact"] is True and status["total"] == 2 and status["total_relation"] == "eq"
    assert body["matched"] == {"count": 2, "relation": "eq"}


def test_the_rule_sheet_counts_a_raw_feed_rule_exactly(api_client) -> None:
    r = api_client.get("/api/rules/summary", params={"rule": RULE, "window": "now-1h"})
    assert r.status_code == 200, r.text
    alerts = r.json()["alerts"]
    assert alerts["count"] == 2 and alerts["count_relation"] == "eq"
    assert alerts["sources"][0]["exact"] is True


async def test_chat_search_logs_and_log_stats_agree_on_a_raw_feed_rule() -> None:
    from app.agents.chat_tools.registry import build_toolbox
    from app.agents.chat_tools.taint import TaintLedger

    from tests.test_chat_tools_support import make_ctx

    ctx = make_ctx(prefs=_prefs(), log_source=_conn(_es()))
    box = build_toolbox(ctx)
    searched = await box.execute("search_logs", {"rule": RULE, "time_from": "now-1h"}, turn_id="t1", step=1,
                                 ordinal=1, taint=TaintLedger(max_log_reads=40))
    stats = await box.execute("log_stats", {"rule": RULE, "time_from": "now-1h", "group_by": "ip"},
                              turn_id="t1", step=2, ordinal=2, taint=TaintLedger(max_log_reads=40))
    assert searched.status == "ok" and stats.status == "ok", (searched, stats)
    assert searched.observation["total"] == 2 and not searched.observation["total_is_lower_bound"]
    assert stats.observation["total"] == 2

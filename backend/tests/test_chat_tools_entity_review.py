"""Round 18 LOGQ review fixes: what the chat log tools audit and how honestly they count.

* every source a call SENT a read to is one ``ES_QUERY`` row with its ``source_id``, the
  query it sent and the window it read: a fan-out source that timed out, a single source
  that failed, a lookup whose own time ran out, both windows of a widened
  ``investigate_entity``, ``log_fields`` (its ``_field_caps`` request), and every source
  of a wide fan-out (no 16-row cut);
* a network (CIDR) on a source whose address fields are text or keyword is "not
  searched" with the reason, never an exact zero that widens;
* a busy address answers "at least" inside the lookup's time instead of timing out;
* first seen comes only from a read that counted every matching event;
* a group field the source records but no matching event holds says so;
* a domain or a hash matches without case natively, as it does in Python;
* an aggregate's server deadline leaves room for the table search after it.
"""

from __future__ import annotations

import asyncio
import json
from datetime import timedelta
from typing import Any

import pytest

from app.agents.chat_tools.log_entity import InvestigateEntityTool
from app.agents.chat_tools.logs import (
    RECOUNT_UNFINISHED,
    LogStatsTool,
    SearchLogsTool,
    _aggregate_source_timeout,
    _per_source_timeout,
    aggregate_timeout_ms,
)
from app.agents.chat_tools.registry import MAX_READ_AUDIT_ROWS, build_toolbox
from app.agents.chat_tools.taint import TaintLedger
from app.config import ChatAgentConfig, Preferences, SourceInstance
from app.connectors.base import QueryRendering, SearchResult
from app.connectors.elastic import ElasticConnector, LogFilterQuery, clear_field_caps_cache
from app.connectors.entity_fields import EntityField, FieldCap, entity_clause, validate_entity
from app.constants import ActionType
from app.engine.log_rows import BrowseTarget, pull_filtered_reader, pull_reader
from app.es.fake import InMemoryESClient
from app.models import RawEvent
from app.utils import now_utc

from tests.test_chat_tools_entity import IP, _doc, _es
from tests.test_chat_tools_support import RecordingAudit, make_ctx

_IP_FIELDS = ("source.ip", "destination.ip", "client.ip", "server.ip", "host.ip", "related.ip")


@pytest.fixture(autouse=True)
def _fresh_caps_cache():
    clear_field_caps_cache()
    yield
    clear_field_caps_cache()


def _ledger() -> TaintLedger:
    return TaintLedger(max_log_reads=40)


def _rows(audit: RecordingAudit) -> list[dict[str, Any]]:
    # Round 20 (LOGS-D7): the end-of-call rows; each read's pre-send row (``tool_input.status``
    # "sent") is asserted in ``test_announce_send.py``.
    return [c for c in audit.calls if c["action_type"] == ActionType.ES_QUERY
            and (c.get("tool_input") or {}).get("status") != "sent"]


def _prefs(tool_timeout_s: float | None = None) -> Preferences:
    prefs = Preferences()
    if tool_timeout_s is not None:
        prefs.chat_agent.tool_timeout_s = tool_timeout_s
    return prefs


def _fanout(es: InMemoryESClient, ids: list[str], *, prefs: Preferences | None = None,
            audit: RecordingAudit | None = None):
    prefs = prefs or Preferences()
    targets = []
    for sid in ids:
        src = SourceInstance(id=sid, source_type="elasticsearch", display_name=sid.title(),
                             config={"data_view_pattern": f"{sid}-*"})
        targets.append(BrowseTarget(
            sid, sid.title(), "search", pull_reader(src, prefs=prefs, es_client_for_source=lambda s: (es, False)),
            filtered=pull_filtered_reader(src, prefs=prefs, es_client_for_source=lambda s: (es, False),
                                          scale_max=100.0),
        ))

    def resolver(source_id: str):
        cfg = {"data_view_pattern": f"{source_id}-*", "display_name": source_id.title()}
        return ElasticConnector(es, config=cfg, connector_id=source_id), source_id.title()

    return make_ctx(browse_sources=lambda: targets, source_resolver=resolver, prefs=prefs, audit=audit)


def _slow_for(es: InMemoryESClient, prefix: str, seconds: float, *, only_counts: bool = False) -> None:
    original = es.search_logs

    async def search_logs(index: str, body: dict[str, Any]) -> dict[str, Any]:
        if index.startswith(prefix) and (not only_counts or body.get("size", 0) == 0):
            await asyncio.sleep(seconds)
        return await original(index, body)

    es.search_logs = search_logs  # type: ignore[method-assign]


# --------------------------------------------------------------------------- #
# Audit: one row per source read, answered or not (LOGQ-SAFE-1 to 5, R2-2)
# --------------------------------------------------------------------------- #
async def test_a_fan_out_source_that_times_out_is_still_audited_with_its_query(
    earlier_heap_frozen,
) -> None:
    es = InMemoryESClient()
    es.add_log("alpha-1", _doc(5, source={"ip": IP}), doc_id="a1")
    es.add_log("beta-1", _doc(7, destination={"ip": IP}, source={"ip": "10.0.0.2"}), doc_id="b1")
    _slow_for(es, "beta", 3.0)
    audit = RecordingAudit()
    ctx = _fanout(es, ["alpha", "beta"], prefs=_prefs(tool_timeout_s=3), audit=audit)
    out = await build_toolbox(ctx).execute("search_logs", {"entity": IP}, turn_id="t", step=1, ordinal=1,
                                           taint=_ledger())
    assert out.ok and [s["status"] for s in out.observation["sources"]] == ["ok", "timeout"]
    rows = {r["source_id"]: r for r in _rows(audit)}
    assert set(rows) == {"alpha", "beta"}
    beta = rows["beta"]
    # The query the connector sent before the source went quiet.
    assert beta["query_text"] and "destination.ip" in beta["query_text"] and IP in beta["query_text"]
    assert beta["outcome"] == "failure" and beta["result_summary"].endswith("Beta, last 7 days: timed out]")
    assert rows["alpha"]["outcome"] == "success"


async def test_a_failed_single_source_names_its_source_and_query() -> None:
    es = _es()

    async def broken(index: str, body: dict[str, Any]) -> dict[str, Any]:
        raise ConnectionError("refused")

    es.search_logs = broken  # type: ignore[method-assign]
    audit = RecordingAudit()
    ctx = make_ctx(log_source=ElasticConnector(es, connector_id="es-main"), audit=audit)
    out = await build_toolbox(ctx).execute("search_logs", {"entity": IP}, turn_id="t", step=1, ordinal=1,
                                           taint=_ledger())
    assert not out.ok and out.error == "The log source did not answer the search"
    rows = _rows(audit)
    assert len(rows) == 1 and rows[0]["source_id"] == "es-main"
    assert rows[0]["query_text"] and "related.ip" in rows[0]["query_text"]
    assert rows[0]["result_summary"].endswith("es-main, last 7 days: failed]")


async def test_a_lookup_that_runs_out_of_time_audits_what_it_sent() -> None:
    es = _es()
    _slow_for(es, "all-logs", 3.0)
    audit = RecordingAudit()
    ctx = make_ctx(log_source=ElasticConnector(es, connector_id="es-main"), audit=audit)
    out = await build_toolbox(ctx).execute("search_logs", {"entity": IP}, turn_id="t", step=1, ordinal=1,
                                           taint=_ledger(), timeout_s=0.5)
    assert out.status == "timeout"
    rows = _rows(audit)
    assert len(rows) == 1 and rows[0]["source_id"] == "es-main" and "source.ip" in rows[0]["query_text"]
    assert rows[0]["outcome"] == "failure"
    assert rows[0]["result_summary"].endswith("last 7 days: sent, timed out before it answered]")


async def test_a_widened_investigation_audits_both_windows() -> None:
    audit = RecordingAudit()
    ctx = make_ctx(log_source=ElasticConnector(_es(age_minutes=12 * 24 * 60), connector_id="es-main"), audit=audit)
    out = await build_toolbox(ctx).execute("investigate_entity", {"value": IP}, turn_id="t", step=1, ordinal=1,
                                           taint=_ledger())
    assert out.ok and "widened" in out.observation
    rows = _rows(audit)
    assert [r["source_id"] for r in rows] == ["es-main", "es-main"]
    assert rows[0]["result_summary"].endswith("[read 1 of 2: es-main, last 7 days: 0 events]")
    assert rows[1]["result_summary"].endswith("[read 2 of 2: es-main, last 30 days (widened): 4 events]")
    assert [r["tool_input"]["read_from"] for r in rows] == ["now-7d", "now-30d"]
    assert all(r["query_text"] and "related.ip" in r["query_text"] for r in rows)
    # search_logs audits the same two windows the same way.
    audit2 = RecordingAudit()
    ctx2 = make_ctx(log_source=ElasticConnector(_es(age_minutes=12 * 24 * 60), connector_id="es-main"), audit=audit2)
    await build_toolbox(ctx2).execute("search_logs", {"entity": IP}, turn_id="t", step=1, ordinal=1, taint=_ledger())
    assert [r["tool_input"]["read_window"] for r in _rows(audit2)] == ["last 7 days", "last 30 days"]


async def test_log_fields_audits_the_field_capabilities_and_the_counted_fields() -> None:
    audit = RecordingAudit()
    ctx = make_ctx(log_source=ElasticConnector(_es(), connector_id="es-main"), audit=audit)
    out = await build_toolbox(ctx).execute("log_fields", {"contains": "ip", "exists": True}, turn_id="t", step=1,
                                           ordinal=1, taint=_ledger())
    assert out.ok
    rows = _rows(audit)
    assert len(rows) == 1 and rows[0]["source_id"] == "es-main"
    text = rows[0]["query_text"]
    assert text.startswith("GET all-logs-*/_field_caps") and "last 7 days" in text and "source.ip" in text


async def test_a_wide_fan_out_writes_one_row_per_source(earlier_heap_frozen) -> None:
    es = InMemoryESClient()
    ids = [f"s{n:02d}" for n in range(20)]
    for sid in ids:
        es.add_log(f"{sid}-1", _doc(5, source={"ip": IP}), doc_id=f"{sid}-e")
    audit = RecordingAudit()
    ctx = _fanout(es, ids, audit=audit)
    out = await build_toolbox(ctx).execute("search_logs", {"entity": IP}, turn_id="t", step=1, ordinal=1,
                                           taint=_ledger())
    assert out.ok and out.observation["total"] == 20
    rows = _rows(audit)
    assert sorted(r["source_id"] for r in rows) == ids
    assert all(r["query_text"] for r in rows)
    # The bound never cuts what one question may read.
    most = ChatAgentConfig.model_validate({"max_log_reads_per_turn": 10_000}).max_log_reads_per_turn
    assert MAX_READ_AUDIT_ROWS >= most


# --------------------------------------------------------------------------- #
# A network on text or keyword address fields (LOGQ-R2-1)
# --------------------------------------------------------------------------- #
def _keyword_ips(index: str = "all-logs-a") -> InMemoryESClient:
    es = _es(index=index)
    es.set_log_field_types(index, {p: "keyword" for p in _IP_FIELDS})
    return es


async def test_a_network_on_keyword_address_fields_is_not_searched_never_a_zero() -> None:
    audit = RecordingAudit()
    ctx = make_ctx(log_source=ElasticConnector(_keyword_ips(), connector_id="es-main"), audit=audit)
    out = await build_toolbox(ctx).execute("search_logs", {"entity": "203.0.113.0/24"}, turn_id="t", step=1,
                                           ordinal=1, taint=_ledger())
    assert not out.ok and out.error.startswith("Not searched: a network (CIDR) matches ip-typed fields only")
    rows = _rows(audit)
    assert len(rows) == 1, "never widened"
    assert rows[0]["result_summary"].endswith("last 7 days: not searchable for this value]")
    for tool, inp in (("investigate_entity", {"value": "203.0.113.0/24"}),
                      ("log_stats", {"entity": "203.0.113.0/24", "group_by": ["dest_ip"]})):
        clear_field_caps_cache()
        res = await build_toolbox(make_ctx(log_source=ElasticConnector(_keyword_ips(), connector_id="es-main"))) \
            .execute(tool, inp, turn_id="t", step=1, ordinal=1, taint=_ledger())
        assert not res.ok and res.error.startswith("Not searched: a network (CIDR)"), tool
    # The exact address on the same keyword fields is found (a keyword term).
    clear_field_caps_cache()
    exact = await SearchLogsTool().run(make_ctx(log_source=ElasticConnector(_keyword_ips(), connector_id="es-main")),
                                       entity=IP)
    assert exact.ok and exact.observation["total"] == 4


async def test_a_fan_out_counts_the_sources_that_can_hold_a_network_and_names_the_other() -> None:
    es = InMemoryESClient()
    es.add_log("alpha-1", _doc(5, source={"ip": IP}), doc_id="a1")
    es.add_log("beta-1", _doc(7, destination={"ip": IP}, source={"ip": "10.0.0.2"}), doc_id="b1")
    es.set_log_field_types("alpha-1", {p: "keyword" for p in _IP_FIELDS})
    out = await SearchLogsTool().run(_fanout(es, ["alpha", "beta"]), entity="203.0.113.0/24")
    assert out.ok and out.observation["total"] == 1
    statuses = {s["name"]: s for s in out.observation["sources"]}
    assert statuses["Alpha"]["status"] == "not_searchable" and "CIDR" in statuses["Alpha"]["reason"]
    alpha = next(e for e in out.observation["entity_sources"] if e["name"] == "Alpha")
    assert alpha["searchable"] is False and alpha["fields_searched"] == []
    assert {f["reason"] for f in alpha["fields_not_searched"]} == {"a network matches ip fields only"}
    assert {r["status"] for r in out.reads} == {"ok", "not_searchable"}


# --------------------------------------------------------------------------- #
# A busy address inside the lookup's time (LOGQ-R2-3)
# --------------------------------------------------------------------------- #
class _BusyConnector(ElasticConnector):
    """The bounded table search reports 10,000 or more; the exact count is slow."""

    async def search(self, prefs, query):
        result = await super().search(prefs, query)
        if isinstance(result.raw, dict):
            result.raw.setdefault("hits", {})["total"] = {"value": 10_000, "relation": "gte"}
        result.total = 10_000
        return result

    async def aggregate(self, *args, **kwargs):
        await asyncio.sleep(5)
        return await super().aggregate(*args, **kwargs)


async def test_a_busy_address_answers_a_lower_bound_inside_the_lookup_time() -> None:
    ctx = make_ctx(log_source=_BusyConnector(_es(), connector_id="es-main"), prefs=_prefs(tool_timeout_s=4))
    out = await build_toolbox(ctx).execute("search_logs", {"entity": IP}, turn_id="t", step=1, ordinal=1,
                                           taint=_ledger())
    assert out.ok and out.status == "ok"
    assert out.observation["total"] == 10_000 and out.observation["total_is_lower_bound"] is True
    assert RECOUNT_UNFINISHED in out.observation["notes"]


async def test_a_busy_address_in_a_fan_out_keeps_every_source(earlier_heap_frozen) -> None:
    es = InMemoryESClient()
    es.add_log("alpha-1", _doc(5, source={"ip": IP}), doc_id="a1")
    es.add_log("beta-1", _doc(7, destination={"ip": IP}, source={"ip": "10.0.0.2"}), doc_id="b1")
    original = es.search_logs

    async def busy(index: str, body: dict[str, Any]) -> dict[str, Any]:
        resp = await original(index, body)
        if body.get("size", 0) == 0:
            await asyncio.sleep(6)  # the exact count is slow
        else:
            resp.setdefault("hits", {})["total"] = {"value": 10_000, "relation": "gte"}
        return resp

    es.search_logs = busy  # type: ignore[method-assign]
    ctx = _fanout(es, ["alpha", "beta"], prefs=_prefs(tool_timeout_s=4))
    out = await build_toolbox(ctx).execute("search_logs", {"entity": IP}, turn_id="t", step=1, ordinal=1,
                                           taint=_ledger())
    assert out.ok and out.observation["total"] == 20_000 and out.observation["total_is_lower_bound"] is True
    assert [s["status"] for s in out.observation["sources"]] == ["ok", "ok"]


# --------------------------------------------------------------------------- #
# First seen only from an exact read (LOGQ-R2-4)
# --------------------------------------------------------------------------- #
class _Plain:
    """A connector that cannot compile the entity: 1,000 events hold the address, one
    every 10 minutes; a read returns the newest ``size``."""

    config = {"display_name": "Plain"}
    connector_id = "plain"

    def __init__(self) -> None:
        self.now = now_utc()

    async def search(self, prefs, query):
        n = min(int(query.size or 50), 1000)
        events = [RawEvent(id=f"p{i}", source={"dest_ip": IP}, ip="10.1.1.1",
                           timestamp_millis=int((self.now - timedelta(minutes=10 * i + 1)).timestamp() * 1000))
                  for i in range(n)]
        return SearchResult(events=events, total=1000, rendering=QueryRendering(query="{}", language="native-demo"))


async def test_first_seen_is_never_taken_from_the_newest_events_read() -> None:
    plain = _Plain()
    out = await InvestigateEntityTool().run(make_ctx(log_source=plain), value=IP)
    obs = out.observation
    assert obs["basis"] == "newest_n" and obs["first_seen"] is None and obs["last_seen"]
    assert obs["first_seen_note"].startswith("not known: a source was read from its newest events only")
    entity = out.artifacts[0]
    assert entity.data["first_seen"] is None and entity.data["last_seen"]
    assert any(f["label"] == "First seen" and f["value"].startswith("not known") for f in entity.data["facts"])
    stats = await LogStatsTool().run(make_ctx(log_source=_Plain()), entity=IP, group_by=["dest_ip"])
    assert stats.observation["first_seen"] is None and "first_seen_note" in stats.observation


async def test_an_exact_read_keeps_first_seen() -> None:
    out = await InvestigateEntityTool().run(make_ctx(log_source=ElasticConnector(_es(), connector_id="es-main")),
                                            value=IP)
    assert out.observation["first_seen"] and "first_seen_note" not in out.observation


# --------------------------------------------------------------------------- #
# "Not in this source" versus "no value in the matching events" (LOGQ-R2-6)
# --------------------------------------------------------------------------- #
async def test_a_field_the_source_records_but_no_match_holds_says_so() -> None:
    es = _es()
    es.add_log("all-logs-a", _doc(40, source={"ip": "10.9.9.9"}, url={"path": "/login"}), doc_id="u1")
    out = await LogStatsTool().run(make_ctx(log_source=ElasticConnector(es, connector_id="es-main")), entity=IP,
                                   group_by=["url_path", "process"])
    assert out.observation["not_available"] == {
        "url_path": "no value in the matching events, although the field exists",
        "process": "not available in this source",
    }
    clear_field_caps_cache()
    inv = await InvestigateEntityTool().run(make_ctx(log_source=ElasticConnector(es, connector_id="es-main")),
                                            value=IP)
    assert inv.observation["not_available"]["url_path"] == "no value in the matching events, although the field exists"
    assert inv.observation["not_available"]["process"] == "not available in this source"


# --------------------------------------------------------------------------- #
# Domains and hashes without case (LOGQ-R2-7)
# --------------------------------------------------------------------------- #
SHA = "a" * 63 + "b"


def test_a_hash_or_domain_term_ignores_case_on_keyword_fields() -> None:
    match = validate_entity("hash", SHA.upper())
    assert match.value == SHA
    fields = [EntityField("file", "file.hash.sha256", None), EntityField("file", "file.hash.md5", None)]
    caps = {"file.hash.sha256": FieldCap(frozenset({"keyword"}), True, True),
            "file.hash.md5": FieldCap(frozenset({"text"}), True, False),
            "file.hash.md5.keyword": FieldCap(frozenset({"keyword"}), True, True)}
    clause = entity_clause(fields, match, caps)
    assert clause.clause == {"bool": {"should": [
        {"term": {"file.hash.sha256": {"value": SHA, "case_insensitive": True}}},
        {"term": {"file.hash.md5.keyword": {"value": SHA, "case_insensitive": True}}},
    ], "minimum_should_match": 1}}
    unknown = entity_clause(fields[:1], match, None)
    assert unknown.clause["bool"]["should"][0]["bool"]["should"][0] == {
        "term": {"file.hash.sha256.keyword": {"value": SHA, "case_insensitive": True}}}
    # An address and a user keep the plain term (a user name is compared exactly).
    user = entity_clause([EntityField("user", "user.name", "source")], validate_entity("user", "Alice"),
                         {"user.name": FieldCap(frozenset({"keyword"}), True, True)})
    assert user.clause["bool"]["should"] == [{"term": {"user.name": "Alice"}}]


async def test_an_upper_case_stored_hash_matches_natively() -> None:
    es = InMemoryESClient()
    es.add_log("all-logs-a", _doc(5, file={"hash": {"sha256": SHA.upper()}}), doc_id="h1")
    es.add_log("all-logs-a", _doc(6, file={"hash": {"sha256": "c" * 64}}), doc_id="h2")
    out = await SearchLogsTool().run(make_ctx(log_source=ElasticConnector(es, connector_id="es-main")), entity=SHA)
    assert out.ok and out.observation["total"] == 1 and out.observation["entity"]["kind"] == "hash"


# --------------------------------------------------------------------------- #
# The aggregate's server deadline (LOGQ-R2-8)
# --------------------------------------------------------------------------- #
def test_the_aggregate_deadline_leaves_room_for_the_table_search() -> None:
    ctx = make_ctx(prefs=Preferences())
    wait_ms = _aggregate_source_timeout(ctx) * 1000
    assert aggregate_timeout_ms(ctx) <= wait_ms - _per_source_timeout(ctx) * 1000
    assert aggregate_timeout_ms(ctx) >= 1_000


async def test_the_aggregate_body_carries_the_shorter_deadline() -> None:
    es = _es()
    conn = ElasticConnector(es, connector_id="es-main")
    ctx = make_ctx(log_source=conn)
    seen: list[dict[str, Any]] = []
    original = es.search_logs

    async def spy(index: str, body: dict[str, Any]) -> dict[str, Any]:
        seen.append(body)
        return await original(index, body)

    es.search_logs = spy  # type: ignore[method-assign]
    await InvestigateEntityTool().run(ctx, value=IP)
    aggregate = next(b for b in seen if b.get("size") == 0)
    assert aggregate["timeout"] == f"{aggregate_timeout_ms(ctx)}ms"
    assert LogFilterQuery  # the entity query type the aggregate compiled


# --------------------------------------------------------------------------- #
# The operator probe shows the network gap (LOGQ-R2-1)
# --------------------------------------------------------------------------- #
def test_the_probe_shows_a_network_matches_nothing_on_keyword_address_fields(monkeypatch, capsys) -> None:
    import importlib.util
    from pathlib import Path

    path = Path(__file__).resolve().parents[2] / "scripts" / "probe_entity_fields.py"
    spec = importlib.util.spec_from_file_location("probe_entity_fields", path)
    probe = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(probe)
    caps = {"fields": {p: {"keyword": {"type": "keyword", "searchable": True, "aggregatable": True}}
                       for p in _IP_FIELDS}}
    monkeypatch.setattr(probe, "_field_caps", lambda *a, **k: caps)
    monkeypatch.setenv("ES_URL", "https://es.invalid:9200")
    monkeypatch.setenv("ES_API_KEY", "read-only")
    assert probe.main(["--index", "all-logs-*", "--json"]) == 0
    report = json.loads(capsys.readouterr().out)
    assert report["ip"]["searched"] and report["ip network"]["searched"] == []
    assert set(report["ip network"]["skipped"].values()) == {"a network matches ip fields only"}
    assert probe.main(["--index", "all-logs-*"]) == 0
    assert "a network (CIDR) question is answered 'Not searched'" in capsys.readouterr().out

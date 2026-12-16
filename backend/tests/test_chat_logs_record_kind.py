"""Round 20 (LOGS SPEC 4.8, A3 to A5, A11): chat tells alerts from event logs.

* ``search_logs``, ``log_stats`` and ``investigate_entity`` take ``record_kind`` (``alert``,
  ``event``, ``undeclared``, ``any``): on a source whose feeds declare roles the filter is native
  (an ``_index`` terms clause in the body and the KQL); a declared source without that kind is an
  exact zero with the reason and is never sent or audited as a read; a source whose feeds declare no
  role is ``not_searchable``; a push ring and a Demo simulator filter in Python;
* ``log_stats`` groups by ``record_kind`` exactly through one aggregate request, and the entity
  profile carries per-kind counts with no extra request;
* sample rows hold ten keys including ``record_kind``; tables stay at most 12 columns;
* a kind-filtered call has no Logs link (the Logs page cannot express it) and keeps Copy query;
  ``any`` keeps the link.
"""

from __future__ import annotations

import json
from typing import Any

import pytest
import pytest_asyncio

from app.agents.chat_tools.logs import _ENTITY_SAMPLE_KEYS, _SAMPLE_KEYS, event_columns
from app.agents.chat_tools.registry import build_toolbox
from app.agents.chat_tools.taint import TaintLedger
from app.config import Preferences, SourceInstance
from app.connectors.elastic import ElasticConnector, clear_field_caps_cache
from app.constants import ActionType, IngestMode, SourceType
from app.engine import log_explore
from app.engine.log_rows import BrowseTarget, pull_filtered_reader, pull_reader, push_filtered_reader, push_reader
from app.es.fake import InMemoryESClient
from app.models import RawEvent

from tests.test_chat_tools_entity import IP, _doc
from tests.test_chat_tools_support import RecordingAudit, build_demo_state, demo_context, make_ctx

MIXED = {"data_view_pattern": "mix-*", "index_patterns": [
    {"pattern": "mix-alerts-*", "role": "alerts", "id": "al"},
    {"pattern": "mix-events-*", "role": "events", "id": "ev"},
    {"pattern": "mix-other-*", "id": "ot"},
]}
ALERTS_ONLY = {"data_view_pattern": "mix-alerts-*",
               "index_patterns": [{"pattern": "mix-alerts-*", "role": "alerts", "id": "al"}]}
NO_ROLES = {"data_view_pattern": "mix-*"}


@pytest.fixture(autouse=True)
def _fresh():
    clear_field_caps_cache()
    log_explore.clear_index_lists()
    yield
    clear_field_caps_cache()
    log_explore.clear_index_lists()


def _mixed() -> InMemoryESClient:
    es = InMemoryESClient()
    es.add_log("mix-alerts-1", _doc(30, source={"ip": IP}), doc_id="a1")
    es.add_log("mix-events-1", _doc(31, source={"ip": IP}), doc_id="e1")
    es.add_log("mix-events-1", _doc(32, destination={"ip": IP}), doc_id="e2")
    es.add_log("mix-other-1", _doc(33, client={"ip": IP}), doc_id="u1")
    return es


def _sends(es: InMemoryESClient) -> list[dict[str, Any]]:
    sent: list[dict[str, Any]] = []
    original = es.search_logs

    async def search_logs(index: str, body: dict[str, Any]) -> dict[str, Any]:
        sent.append(body)
        return await original(index, body)

    es.search_logs = search_logs  # type: ignore[method-assign]
    return sent


async def _run(name: str, inp: dict[str, Any], *, config: dict[str, Any] = MIXED,
               es: InMemoryESClient | None = None, audit: RecordingAudit | None = None):
    es = es or _mixed()
    sent = _sends(es)
    audit = audit or RecordingAudit()
    ctx = make_ctx(log_source=ElasticConnector(es, config=config, connector_id="mix"), audit=audit)
    out = await build_toolbox(ctx).execute(name, inp, turn_id="t1", step=1, ordinal=1,
                                           taint=TaintLedger(max_log_reads=40))
    return out, sent, audit


def _index_terms(body: dict[str, Any]) -> list[list[str]]:
    text = json.dumps(body)
    found = []
    for clause in body.get("query", {}).get("bool", {}).get("filter", []):
        if isinstance(clause, dict) and "_index" in (clause.get("terms") or {}):
            found.append(clause["terms"]["_index"])
    assert ("_index" in text) == bool(found)
    return found


def _query_block(out) -> Any:
    return next(a for a in out.artifacts if a.kind == "query")


def _kind_column(table) -> list[str]:
    keys = [c["key"] for c in table.data["columns"]]
    return [row[keys.index("record_kind")] for row in table.data["rows"]]


# --------------------------------------------------------------------------- #
# A3: the filter on a mixed native source
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("kind,index,total", [
    ("alert", "mix-alerts-1", 1), ("event", "mix-events-1", 2), ("undeclared", "mix-other-1", 1),
])
async def test_a_kind_filter_is_native_on_a_mixed_source(kind: str, index: str, total: int) -> None:
    out, sent, _ = await _run("search_logs", {"entity": IP, "record_kind": kind})
    assert out.status == "ok"
    obs = out.observation
    assert obs["total"] == total and not obs["total_is_lower_bound"]
    assert obs["record_kind"] == kind and obs["record_kinds"] == {kind: total}
    assert len(sent) == 1 and _index_terms(sent[0]) == [[index]]
    block = _query_block(out)
    assert f'_index : ("{index}")' in block.data["query"] and block.data["record_kind"] == kind


async def test_no_filter_and_any_read_every_kind() -> None:
    for inp in ({"entity": IP}, {"entity": IP, "record_kind": "any"}):
        out, sent, _ = await _run("search_logs", inp)
        assert out.observation["total"] == 4 and out.observation.get("record_kind") is None
        assert out.observation["record_kinds"] == {"alert": 1, "event": 2, "undeclared": 1}
        assert _index_terms(sent[0]) == []
        assert "_index" not in _query_block(out).data["query"]


async def test_investigate_entity_and_log_stats_take_the_filter() -> None:
    out, sent, _ = await _run("investigate_entity", {"value": IP, "record_kind": "event"})
    assert out.status == "ok" and out.observation["total"] == 2
    assert out.observation["record_kinds"] == {"event": 2}
    assert sent and all(_index_terms(body) == [["mix-events-1"]] for body in sent)
    out, sent, _ = await _run("log_stats", {"group_by": ["host"], "record_kind": "alert"})
    assert out.status == "ok" and out.observation["total"] == 1
    assert sent and all(_index_terms(body) == [["mix-alerts-1"]] for body in sent)


async def test_a_declared_source_without_the_kind_is_an_exact_zero_never_sent() -> None:
    out, sent, audit = await _run("search_logs", {"record_kind": "event"}, config=ALERTS_ONLY)
    assert out.status == "ok" and sent == []
    obs = out.observation
    assert obs["total"] == 0 and obs["basis"] == "exact" and obs["record_kinds"] == {"event": 0}
    assert obs["sources"][0]["reason"] == "this source has no event feed"
    # Never audited as a read: no row names the source, no pre-send row.
    reads = [c for c in audit.calls if c["action_type"] == ActionType.ES_QUERY and c.get("source_id")]
    assert reads == []
    assert all((c.get("tool_input") or {}).get("status") != "sent" for c in audit.calls)


async def test_a_source_whose_feeds_declare_no_role_is_not_searchable() -> None:
    out, sent, audit = await _run("search_logs", {"record_kind": "alert"}, config=NO_ROLES)
    assert sent == []
    entry = out.observation["sources"][0]
    assert entry["status"] == "not_searchable" and entry["total"] is None
    assert "declare no role" in entry["reason"]
    # An undeclared filter there reads every record (all of them are undeclared).
    out, _sent, _ = await _run("search_logs", {"entity": IP}, config=NO_ROLES)
    assert out.observation["record_kinds"] == {"undeclared": 4}


async def test_an_unknown_kind_is_refused_with_the_accepted_words() -> None:
    out, sent, _ = await _run("search_logs", {"record_kind": "incident"})
    assert out.status == "error" and sent == []
    assert "record_kind" in (out.error or "")


# --------------------------------------------------------------------------- #
# A3: a push ring and a Demo simulator filter in Python
# --------------------------------------------------------------------------- #
class _Ring:
    def __init__(self, events: list[RawEvent]) -> None:
        self.events = events

    def recent_events_for_source(self, source_id: str, n: int) -> list[RawEvent]:
        return list(self.events)[:n]


async def test_a_push_ring_filters_the_kind_in_python() -> None:
    from app.utils import now_utc

    now_ms = int(now_utc().timestamp() * 1000)
    ring = _Ring([
        RawEvent(id="p1", index="hook", source={"message": "a"}, index_role="alerts", role_declared=True,
                 timestamp_millis=now_ms - 60_000, source_id="hook"),
        RawEvent(id="p2", index="hook", source={"message": "e"}, index_role="events", role_declared=True,
                 timestamp_millis=now_ms - 120_000, source_id="hook"),
    ])
    src = SourceInstance(id="hook", source_type=SourceType.WEBHOOK, ingest_mode=IngestMode.PUSH_HTTP,
                         display_name="Hook", config={"role": "alerts"})
    target = BrowseTarget("hook", "Hook", "buffer", push_reader(src, ingest_service=ring),
                          filtered=push_filtered_reader(src, ingest_service=ring), announces=True)
    es = _mixed()
    pull = SourceInstance(id="mix", source_type="elasticsearch", display_name="Mix", config=MIXED)
    prefs = Preferences()
    pull_target = BrowseTarget(
        "mix", "Mix", "search", pull_reader(pull, prefs=prefs, es_client_for_source=lambda s: (es, False)),
        filtered=pull_filtered_reader(pull, prefs=prefs, es_client_for_source=lambda s: (es, False),
                                      scale_max=100.0), announces=True)

    def resolver(source_id: str):
        return ElasticConnector(es, config=MIXED, connector_id=source_id), "Mix"

    ctx = make_ctx(browse_sources=lambda: [pull_target, target], source_resolver=resolver, prefs=prefs)
    out = await build_toolbox(ctx).execute("search_logs", {"record_kind": "alert", "all_sources": True},
                                           turn_id="t1", step=1, ordinal=1, taint=TaintLedger(max_log_reads=40))
    assert out.status == "ok"
    by_name = {s["name"]: s for s in out.observation["sources"]}
    hook = by_name["Hook"]
    # A ring is never exact: one returned row, a lower bound, its kinds from the rows.
    assert hook["returned"] == 1 and hook["total_is_lower_bound"]
    assert hook["record_kinds"] == {"alert": 1} and hook["record_kinds_basis"] == "rows"
    table = next(a for a in out.artifacts if a.kind == "table")
    assert set(_kind_column(table)) == {"Alert"}


@pytest_asyncio.fixture
async def demo_state():
    state = await build_demo_state()
    try:
        yield state
    finally:
        await state.disable_demo()
        await state.shutdown()


async def test_a_demo_simulator_reads_event_or_alert_never_undeclared(demo_state) -> None:
    box = build_toolbox(demo_context(demo_state))

    async def call(inp: dict[str, Any]):
        return await box.execute("search_logs", inp, turn_id="t1", step=1, ordinal=1,
                                 taint=TaintLedger(max_log_reads=40))

    everything = await call({"source_id": "demo-wazuh", "size": 50})
    events = await call({"source_id": "demo-wazuh", "record_kind": "event", "size": 50})
    alerts = await call({"source_id": "demo-wazuh", "record_kind": "alert", "size": 50})
    assert events.observation["total"] + alerts.observation["total"] == everything.observation["total"]
    assert set(everything.observation["record_kinds"]) <= {"alert", "event"}
    for out, word in ((events, "Event"), (alerts, "Alert")):
        table = next(a for a in out.artifacts if a.kind == "table")
        assert set(_kind_column(table)) == {word}
    undeclared = await call({"record_kind": "undeclared"})
    assert undeclared.observation["total"] == 0


# --------------------------------------------------------------------------- #
# A4: exact counts by kind
# --------------------------------------------------------------------------- #
async def test_log_stats_groups_by_record_kind_through_one_aggregate_request() -> None:
    out, sent, _ = await _run("log_stats", {"group_by": ["record_kind"]})
    assert out.status == "ok" and len(sent) == 1
    assert out.observation["basis"] == "exact"
    assert out.observation["record_kinds"] == {"alert": 1, "event": 2, "undeclared": 1}


async def test_the_entity_profile_counts_kinds_with_no_extra_request() -> None:
    out, sent, _ = await _run("investigate_entity", {"value": IP})
    entry = out.observation["sources"][0]
    assert entry["record_kinds"] == {"alert": 1, "event": 2, "undeclared": 1}
    assert entry["record_kinds_basis"] == "exact"
    _plain, plain_sent, _ = await _run("investigate_entity", {"value": IP}, config=NO_ROLES)
    assert len(sent) == len(plain_sent)


# --------------------------------------------------------------------------- #
# A5: sample keys and table width
# --------------------------------------------------------------------------- #
def test_sample_rows_hold_ten_keys_with_the_kind() -> None:
    assert len(_SAMPLE_KEYS) == 10 and "record_kind" in _SAMPLE_KEYS
    assert len(_ENTITY_SAMPLE_KEYS) == 10 and "record_kind" in _ENTITY_SAMPLE_KEYS


@pytest.mark.parametrize("multi", [False, True])
@pytest.mark.parametrize("entity", [False, True])
def test_tables_stay_at_most_twelve_columns(multi: bool, entity: bool) -> None:
    keys = [c["key"] for c in event_columns(multi=multi, entity=entity)]
    assert len(keys) <= 12
    assert keys[:2] == ["ts", "record_kind"]


# --------------------------------------------------------------------------- #
# A11: the Logs link
# --------------------------------------------------------------------------- #
async def test_a_kind_filtered_call_has_no_logs_link_and_keeps_copy_query() -> None:
    out, _sent, _ = await _run("investigate_entity", {"value": IP, "record_kind": "alert"})
    assert out.artifacts and all("open_in" not in (a.data or {}) for a in out.artifacts)
    assert _query_block(out).data["query"]
    for inp in ({"value": IP}, {"value": IP, "record_kind": "any"}):
        out, _sent, _ = await _run("investigate_entity", inp)
        assert any("open_in" in (a.data or {}) for a in out.artifacts)

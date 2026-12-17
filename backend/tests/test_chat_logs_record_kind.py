"""Round 20 (LOGS SPEC 4.8, A3 to A5, A11): chat tells alerts from event logs.

* ``search_logs``, ``log_stats`` and ``investigate_entity`` take ``record_kind`` (``alert``,
  ``event``, ``undeclared``, ``any``): on a source whose feeds declare roles the filter is native
  (an ``_index`` terms clause in the body and the KQL); a declared source without that kind is an
  exact zero with the reason and is never sent or audited as a read; a source whose feeds declare no
  role is ``not_searchable``; a push ring and a Demo simulator filter in Python;
* ``log_stats`` groups by ``record_kind`` exactly through one aggregate request, and the entity
  profile carries per-kind counts with no extra request;
* sample rows hold ten keys including ``record_kind``; tables stay at most 12 columns;
* the Logs link (LOGS-D28, relaxed for alerts by the integration ruling INT-R11): an alerts call
  opens Logs on ``@role:"alerts"`` (``logRole``), and the explorer shows exactly the records the
  answer counted; an event or undeclared call keeps Copy query (``@role:"events"`` also holds
  undeclared records); an alerts call that read a live-tail ring keeps Copy query (the explorer
  reads a ring's role from the push source's current role too); ``any`` keeps the plain link.
"""

from __future__ import annotations

import json
from datetime import datetime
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

from tests.explore_support import native_target, page_all, ring_event, ring_target
from tests.explore_support import run as explore_run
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
               es: InMemoryESClient | None = None, audit: RecordingAudit | None = None, **ctx_overrides: Any):
    es = es or _mixed()
    sent = _sends(es)
    audit = audit or RecordingAudit()
    ctx = make_ctx(log_source=ElasticConnector(es, config=config, connector_id="mix"), audit=audit,
                   **ctx_overrides)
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
# A11: the Logs link (LOGS-D28, relaxed for alerts by the integration ruling INT-R11)
# --------------------------------------------------------------------------- #
def _links(out) -> list[dict[str, Any]]:
    return [a.data["open_in"] for a in out.artifacts if "open_in" in (a.data or {})]


def _explorer_query(opts: dict[str, Any]) -> str:
    """The Logs explorer query a link opens: the Console's ``legacyQuery``
    (``legacy-link.ts``) through the value serialiser both stacks share
    (``query-text.contract.json``)."""
    from app.connectors.filter_grammar import condition_text

    parts: list[str | None] = []
    if opts.get("sourceId"):
        parts.append(condition_text("@source", opts["sourceId"]))
    if opts.get("logEntity"):
        role = opts.get("logEntityRole")
        directed = f".{role}" if role and opts["logEntityKind"] in ("ip", "user", "domain") else ""
        parts.append(condition_text(f"@{opts['logEntityKind']}{directed}", opts["logEntity"]))
    if opts.get("logRole"):
        parts.append(condition_text("@role", opts["logRole"]))
    if opts.get("rule") is not None:
        parts.append(condition_text("@rule", opts["rule"]))
    assert not {"logQuery", "severity", "severity_gte"} & set(opts), opts
    assert parts and all(p is not None for p in parts), opts
    return " AND ".join(p for p in parts if p)


def _ms(instant: str) -> int:
    return int(datetime.fromisoformat(instant.replace("Z", "+00:00")).timestamp() * 1000)


async def _explorer_ids(targets: list[Any], opts: dict[str, Any], q: str | None = None) -> set[str]:
    """Every record the Logs explorer shows for a link (all pages)."""
    pages = await page_all(targets, q if q is not None else _explorer_query(opts),
                           frm=_ms(opts["from"]), to=_ms(opts["to"]), size=100)
    return {row["id"] for page in pages for row in page["rows"]}


def _row_ids(out) -> set[str]:
    table = next(a for a in out.artifacts if a.kind == "table")
    return {ref["id"] for ref in table.data.get("event_refs") or [] if ref}


@pytest.mark.parametrize("inp", [
    {"entity": IP, "record_kind": "alert"},
    {"entity": IP, "entity_role": "source", "record_kind": "alert"},
    {"record_kind": "alert"},
    {"rule": "fw", "record_kind": "alert"},
])
async def test_an_alerts_search_opens_logs_on_exactly_the_alerts_it_counted(inp: dict[str, Any]) -> None:
    """INT-R11: ``@role:"alerts"`` matches only the records whose feed declares the alerts role
    (the alerts feed's indices), so the link opens the population the answer counted, the entity
    and the rule combined with the role included."""
    es = _mixed()
    out, _sent, _ = await _run("search_logs", inp, es=es, source_id="mix")
    assert out.status == "ok" and out.observation["total"] == 1
    links = _links(out)
    assert links and all(link["page"] == "logs" and link["opts"]["logRole"] == "alerts" for link in links)
    opts = links[0]["opts"]
    assert opts["sourceId"] == "mix"
    shown = await _explorer_ids([native_target("mix", es, config=MIXED)], opts)
    assert shown == _row_ids(out) == {"a1"}
    # Copy query stays beside the link.
    assert '_index : ("mix-alerts-1")' in _query_block(out).data["query"]


@pytest.mark.parametrize("tool,inp", [
    ("log_stats", {"entity": IP, "record_kind": "alert"}),
    ("log_stats", {"group_by": ["severity"], "record_kind": "alert"}),
    ("investigate_entity", {"value": IP, "record_kind": "alert"}),
])
async def test_an_alerts_count_and_profile_open_logs_on_their_alerts(tool: str, inp: dict[str, Any]) -> None:
    es = _mixed()
    out, _sent, _ = await _run(tool, inp, es=es, source_id="mix")
    assert out.status == "ok" and out.observation["total"] == 1
    links = _links(out)
    assert links and all(link["opts"]["logRole"] == "alerts" for link in links)
    shown = await _explorer_ids([native_target("mix", es, config=MIXED)], links[0]["opts"])
    assert len(shown) == out.observation["total"]


@pytest.mark.parametrize("tool", ["search_logs", "log_stats", "investigate_entity"])
@pytest.mark.parametrize("kind", ["event", "undeclared"])
async def test_an_event_or_undeclared_call_keeps_copy_query(tool: str, kind: str) -> None:
    inp = {"value": IP} if tool == "investigate_entity" else {"entity": IP}
    out, _sent, _ = await _run(tool, {**inp, "record_kind": kind}, source_id="mix")
    assert out.status == "ok" and out.artifacts
    assert _links(out) == []
    assert _query_block(out).data["query"]


async def test_role_events_also_holds_undeclared_records_so_an_events_link_would_be_wider() -> None:
    """Why ``event`` stays Copy query: the explorer's ``@role:"events"`` matches the events feed
    AND the index no feed covers, where chat counts the event logs alone."""
    es = _mixed()
    out, _sent, _ = await _run("search_logs", {"entity": IP, "record_kind": "event"}, es=es, source_id="mix")
    counted = _row_ids(out)
    assert counted == {"e1", "e2"}
    opts = {"from": "2026-01-01T00:00:00Z", "to": "2099-01-01T00:00:00Z"}
    shown = await _explorer_ids([native_target("mix", es, config=MIXED)], opts,
                                q=f'@source:"mix" AND @ip:"{IP}" AND @role:"events"')
    assert shown == {"e1", "e2", "u1"} and shown > counted


@pytest.mark.parametrize("tool", ["search_logs", "log_stats", "investigate_entity"])
async def test_every_kind_keeps_its_plain_link(tool: str) -> None:
    inp = {"value": IP} if tool == "investigate_entity" else {"entity": IP}
    for extra in ({}, {"record_kind": "any"}):
        out, _sent, _ = await _run(tool, {**inp, **extra}, source_id="mix")
        links = _links(out)
        assert links and all("logRole" not in link["opts"] for link in links)


def _pull(sid: str, config: dict[str, Any], es: InMemoryESClient, prefs: Preferences) -> BrowseTarget:
    src = SourceInstance(id=sid, source_type="elasticsearch", display_name=sid.upper(), config=config)
    return BrowseTarget(
        sid, sid.upper(), "search", pull_reader(src, prefs=prefs, es_client_for_source=lambda s: (es, False)),
        filtered=pull_filtered_reader(src, prefs=prefs, es_client_for_source=lambda s: (es, False),
                                      scale_max=100.0), announces=True)


async def test_an_alerts_fanout_keeps_its_link_past_sources_its_feeds_answered() -> None:
    """A source whose feeds declare no alerts (an exact zero) or no role at all (not
    searchable) is answered without a read; the explorer's ``@role:"alerts"`` shows nothing
    there either, so the fan-out keeps its link and the explorer shows what it counted."""
    es = _mixed()
    es.add_log("evs-events-1", _doc(34, source={"ip": IP}), doc_id="v1")
    es.add_log("raw-1", _doc(35, source={"ip": IP}), doc_id="r1")
    configs = {
        "mix": MIXED,
        "evs": {"data_view_pattern": "evs-*", "index_patterns": [{"pattern": "evs-events-*", "role": "events",
                                                                   "id": "ev"}]},
        "raw": {"data_view_pattern": "raw-*"},
    }
    prefs = Preferences()
    targets = [_pull(sid, cfg, es, prefs) for sid, cfg in configs.items()]

    def resolver(source_id: str):
        return ElasticConnector(es, config=configs[source_id], connector_id=source_id), source_id.upper()

    ctx = make_ctx(browse_sources=lambda: targets, source_resolver=resolver, prefs=prefs)
    out = await build_toolbox(ctx).execute("search_logs", {"entity": IP, "record_kind": "alert", "all_sources": True},
                                           turn_id="t1", step=1, ordinal=1, taint=TaintLedger(max_log_reads=40))
    assert out.status == "ok" and out.observation["total"] == 1
    status = {s["name"]: s["status"] for s in out.observation["sources"]}
    assert status == {"MIX": "ok", "EVS": "ok", "RAW": "not_searchable"}
    links = _links(out)
    assert links and all(link["opts"]["logRole"] == "alerts" for link in links)
    opts = next(link["opts"] for link in links if "sourceId" not in link["opts"])
    shown = await _explorer_ids([native_target(sid, es, config=cfg, order=i)
                                 for i, (sid, cfg) in enumerate(configs.items())], opts)
    assert shown == _row_ids(out) == {"a1"}
    # The same fan-out over every kind reads all three sources and keeps its plain link.
    plain = await build_toolbox(ctx).execute("search_logs", {"entity": IP, "all_sources": True},
                                             turn_id="t1", step=1, ordinal=2, taint=TaintLedger(max_log_reads=40))
    assert plain.observation["total"] == 6 and all("logRole" not in link["opts"] for link in _links(plain))


async def test_an_alerts_fanout_drops_its_link_when_a_source_index_list_could_not_be_listed(monkeypatch) -> None:
    """A source whose index list could not be listed when the answer ran is ``not_searchable``
    without a read, but its feeds may still declare alerts: the explorer lists its alerts when
    the link is opened, which the answer did not count. The fan-out therefore keeps no link,
    while a source whose feeds declare no role (also ``not_searchable``) is still passed over."""
    from app.engine.log_rows import KIND_FEEDS_UNDECLARED, KIND_INDICES_UNLISTED

    es = _mixed()
    es.add_log("fl-alerts-1", _doc(34, source={"ip": IP}), doc_id="f1")
    configs = {"mix": MIXED, "fl": {"data_view_pattern": "fl-*", "index_patterns": [
        {"pattern": "fl-alerts-*", "role": "alerts", "id": "al"}]}}
    prefs = Preferences()
    targets = [_pull(sid, cfg, es, prefs) for sid, cfg in configs.items()]

    def resolver(source_id: str):
        return ElasticConnector(es, config=configs[source_id], connector_id=source_id), source_id.upper()

    original = log_explore.index_list_with_time

    async def unlisted_for_fl(conn, prefs_, source_id, **kwargs):
        if source_id == "fl":
            return None, 0
        return await original(conn, prefs_, source_id, **kwargs)

    monkeypatch.setattr(log_explore, "index_list_with_time", unlisted_for_fl)
    ctx = make_ctx(browse_sources=lambda: targets, source_resolver=resolver, prefs=prefs)
    out = await build_toolbox(ctx).execute("search_logs", {"entity": IP, "record_kind": "alert", "all_sources": True},
                                           turn_id="t1", step=1, ordinal=1, taint=TaintLedger(max_log_reads=40))
    assert out.status == "ok" and out.observation["total"] == 1
    entries = {s["name"]: s for s in out.observation["sources"]}
    assert entries["FL"]["status"] == "not_searchable" and entries["FL"]["reason"] == KIND_INDICES_UNLISTED
    assert _row_ids(out) == {"a1"}
    assert _links(out) == []
    # Why: once the list can be read again, the explorer shows the alerts of that source too.
    monkeypatch.setattr(log_explore, "index_list_with_time", original)
    opts = {"logEntity": IP, "logEntityKind": "ip", "logRole": "alerts",
            "from": "2026-01-01T00:00:00Z", "to": "2099-01-01T00:00:00Z"}
    shown = await _explorer_ids([native_target(sid, es, config=cfg, order=i)
                                 for i, (sid, cfg) in enumerate(configs.items())], opts)
    assert shown == {"a1", "f1"} and shown > _row_ids(out)

    # The same rule, entry by entry: only the declared-no-role reason is passed over.
    from app.agents.chat_tools.common import logs_console_view
    from app.agents.chat_tools.logs import SearchLogsInput

    searched = [{"name": "Mix", "status": "ok", "mode": "search"}]
    for reason, kept in ((KIND_FEEDS_UNDECLARED, True), (KIND_INDICES_UNLISTED, False), ("", False), (None, False)):
        entry = {"name": "Fl", "source_id": "fl", "status": "not_searchable", "total": None, "basis": None,
                 "reason": reason}
        view = logs_console_view(make_ctx(), SearchLogsInput(record_kind="alert"), {"sources": searched + [entry]})
        assert (view is not None) is kept, reason


async def test_an_alert_count_past_an_unlisted_source_opens_each_answering_source_alone(monkeypatch) -> None:
    """The severity breakdown's level views follow the same rule: past a source whose index list
    could not be listed, a level opens no view over every source, while each answering source's
    own view of that level stays (it names that source, so it is exact)."""
    es = _mixed()
    es.add_log("al2-alerts-1", _doc(34, source={"ip": IP}), doc_id="b1")
    es.add_log("fl-alerts-1", _doc(35, source={"ip": IP}), doc_id="f1")
    configs = {"mix": MIXED, "al2": {"data_view_pattern": "al2-*", "index_patterns": [
        {"pattern": "al2-alerts-*", "role": "alerts", "id": "al"}]},
        "fl": {"data_view_pattern": "fl-*", "index_patterns": [
            {"pattern": "fl-alerts-*", "role": "alerts", "id": "al"}]}}
    prefs = Preferences()
    targets = [_pull(sid, cfg, es, prefs) for sid, cfg in configs.items()]

    def resolver(source_id: str):
        return ElasticConnector(es, config=configs[source_id], connector_id=source_id), source_id.upper()

    async def levels(unlisted: set[str]) -> list[dict[str, Any]]:
        original = log_explore.index_list_with_time

        async def listing(conn, prefs_, source_id, **kwargs):
            if source_id in unlisted:
                return None, 0
            return await original(conn, prefs_, source_id, **kwargs)

        monkeypatch.setattr(log_explore, "index_list_with_time", listing)
        try:
            ctx = make_ctx(browse_sources=lambda: targets, source_resolver=resolver, prefs=prefs)
            out = await build_toolbox(ctx).execute(
                "log_stats", {"group_by": ["severity"], "record_kind": "alert", "all_sources": True},
                turn_id="t1", step=1, ordinal=1, taint=TaintLedger(max_log_reads=40))
        finally:
            monkeypatch.setattr(log_explore, "index_list_with_time", original)
        assert out.status == "ok", out.error
        block = next(a for a in out.artifacts if a.kind == "categories" and (a.data or {}).get("levels"))
        rows = [level for level in block.data["levels"] if level["count"]]
        assert rows
        for level in rows:
            split = block.data["splits"]["source"][level["level"]]["top"]
            answering = set(configs) - unlisted
            assert {item["key"] for item in split} == {sid.upper() for sid in answering}
            assert all(item["drill"]["opts"]["sourceId"] in answering
                       and item["drill"]["opts"]["logRole"] == "alerts" for item in split)
        return rows

    listed = await levels(set())
    assert all(level["drill"]["opts"]["logRole"] == "alerts" and "sourceId" not in level["drill"]["opts"]
               for level in listed)
    log_explore.clear_index_lists()
    past_unlisted = await levels({"fl"})
    assert all(level.get("drill") is None for level in past_unlisted)


async def test_a_ring_read_of_alerts_keeps_copy_query() -> None:
    """INT-R11: on a push source's live-tail ring the explorer reads ``@role`` from the source's
    role as it is set now as well as from each record's own, so a record ingested before the
    source was declared an alerts source shows as an alert there while the chat count (each
    record's own role) leaves it out. An alerts call that read a ring therefore has no Logs view,
    a rule-only one included, while the Round 14 rule-only ring view of every kind stays."""
    from app.agents.chat_tools.common import logs_console_view
    from app.agents.chat_tools.logs import SearchLogsInput
    from app.engine.log_rows import LogFilter

    earlier = ring_event("p0", 1_797_000_000_000, message="before the role was set")
    assert not LogFilter(record_kind="alert").kind_ok_event(earlier)
    pages = await explore_run([ring_target("hook", [earlier], push_role="alerts")], '@role:"alerts"',
                              frm=1_796_999_000_000, to=1_797_001_000_000, call=lambda req: log_explore.search(
                                  req, sort="desc", size=10, columns=[], cursor=None, since_ms=None,
                                  cursor_base={"v": 1}, signing_key=b"k"))
    assert [row["id"] for row in pages["rows"]] == ["p0"]

    ring = {"sources": [{"name": "Mix", "status": "ok", "mode": "search"},
                        {"name": "Hook", "status": "ok", "mode": "buffer"}]}
    ctx = make_ctx()
    assert logs_console_view(ctx, SearchLogsInput(rule="r1"), ring) is not None
    assert logs_console_view(ctx, SearchLogsInput(rule="r1", record_kind="alert"), ring) is None
    assert logs_console_view(ctx, SearchLogsInput(record_kind="alert"), ring) is None
    searched = {"sources": [{"name": "Mix", "status": "ok", "mode": "search"}]}
    view = logs_console_view(ctx, SearchLogsInput(record_kind="alert"), searched)
    assert view is not None and view["opts"]["logRole"] == "alerts"
    for kind in ("event", "undeclared"):
        assert logs_console_view(ctx, SearchLogsInput(record_kind=kind), searched) is None
    # Only a source the kind filter answered (``logs._skipped_entry``: no mode, its id, an exact
    # zero or not searchable) is passed over, and never on a call of every kind.
    answered = {"sources": searched["sources"] + [
        {"name": "Evs", "source_id": "evs", "status": "ok", "total": 0, "basis": "exact", "reason": "r"}]}
    assert logs_console_view(ctx, SearchLogsInput(record_kind="alert"), answered) is not None
    assert logs_console_view(ctx, SearchLogsInput(), answered) is None
    for odd in ({"name": "Evs", "source_id": "evs", "status": "ok", "total": 3},
                {"name": "Evs", "status": "ok", "total": 0},
                {"name": "Evs", "source_id": "evs", "status": "error", "total": None}):
        assert logs_console_view(ctx, SearchLogsInput(record_kind="alert"),
                                 {"sources": searched["sources"] + [odd]}) is None, odd
    only_answered = {"sources": answered["sources"][1:]}
    assert logs_console_view(ctx, SearchLogsInput(record_kind="alert"), only_answered) is None


async def test_an_alert_count_that_read_a_ring_opens_no_level_in_logs() -> None:
    """The severity breakdown's level views follow the same rule as the answer's link."""
    from app.utils import now_utc

    now_ms = int(now_utc().timestamp() * 1000)
    ring = _Ring([RawEvent(id="p1", index="hook", source={"message": "a"}, index_role="alerts", role_declared=True,
                           timestamp_millis=now_ms - 60_000, source_id="hook", severity=80.0)])
    src = SourceInstance(id="hook", source_type=SourceType.WEBHOOK, ingest_mode=IngestMode.PUSH_HTTP,
                         display_name="Hook", config={"role": "alerts"})
    es = _mixed()
    prefs = Preferences()
    hook = BrowseTarget("hook", "Hook", "buffer", push_reader(src, ingest_service=ring),
                        filtered=push_filtered_reader(src, ingest_service=ring), announces=True)

    def resolver(source_id: str):
        return ElasticConnector(es, config=MIXED, connector_id=source_id), "Mix"

    async def levels(targets: list[BrowseTarget], inp: dict[str, Any]) -> list[dict[str, Any]]:
        ctx = make_ctx(browse_sources=lambda: targets, source_resolver=resolver, prefs=prefs)
        out = await build_toolbox(ctx).execute("log_stats", {**inp, "group_by": ["severity"], "all_sources": True},
                                               turn_id="t1", step=1, ordinal=1, taint=TaintLedger(max_log_reads=40))
        assert out.status == "ok", out.error
        block = next(a for a in out.artifacts if a.kind == "categories" and (a.data or {}).get("levels"))
        return [level for level in block.data["levels"] if level["count"]]

    native = await levels([_pull("mix", MIXED, es, prefs)], {"record_kind": "alert"})
    assert native and all(level["drill"]["opts"]["logRole"] == "alerts" for level in native)
    with_ring = await levels([_pull("mix", MIXED, es, prefs), hook], {"record_kind": "alert"})
    assert with_ring and all(level.get("drill") is None for level in with_ring)
    every_kind = await levels([_pull("mix", MIXED, es, prefs), hook], {})
    assert every_kind and all(level["drill"] is not None and "logRole" not in level["drill"]["opts"]
                              for level in every_kind)


async def test_a_demo_alerts_answer_opens_the_alerts_the_explorer_counts(demo_state) -> None:
    """The seeded Demo: an alerts count over every source, and over one native source and one
    simulator, opens Logs on ``@role:"alerts"`` and the explorer counts the same records."""
    import contextlib

    async def explorer_total(opts: dict[str, Any]) -> dict[str, Any]:
        window = log_explore.Window(_ms(opts["from"]), _ms(opts["to"]), log_explore.server_now_ms())
        async with contextlib.AsyncExitStack() as stack:
            request = await log_explore.prepare(demo_state, stack, q=_explorer_query(opts), window=window,
                                                timeout_s=10)
            shown = await log_explore.search(request, sort="desc", size=200, columns=[], cursor=None,
                                             since_ms=None, cursor_base={"v": 1}, signing_key=b"k")
        return shown["total"]

    box = build_toolbox(demo_context(demo_state))
    for inp in ({"time_from": "now-7d"}, {"source_id": "demo-wazuh", "time_from": "now-7d"},
                {"source_id": "demo-elastic", "time_from": "now-7d"}):
        out = await box.execute("log_stats", {**inp, "record_kind": "alert"}, turn_id="t1", step=1, ordinal=1,
                                taint=TaintLedger(max_log_reads=40))
        assert out.status == "ok" and out.observation["basis"] == "exact", out.observation
        assert out.observation["total"] > 0
        links = [link["opts"] for link in _links(out)]
        assert links and all(opts["logRole"] == "alerts" for opts in links)
        whole = next(opts for opts in links if opts.get("sourceId") == inp.get("source_id"))
        assert await explorer_total(whole) == {"count": out.observation["total"], "relation": "eq"}, inp
        # A fan-out's per-source query blocks open that source's alerts, as counted there.
        totals = {s["name"]: s["total"] for s in out.observation.get("sources") or []}
        names = {sid: row.get("display_name") for row in demo_state.demo_sources_overlay()
                 for sid in [str(row.get("id"))]}
        per_source = [opts for opts in links if "sourceId" in opts and inp.get("source_id") is None]
        assert bool(per_source) == (inp.get("source_id") is None)
        for opts in per_source:
            expected = totals[names[opts["sourceId"]]]
            assert await explorer_total(opts) == {"count": expected, "relation": "eq"}, opts

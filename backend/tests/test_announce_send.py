"""Round 20 (LOGS-D5, LOGS-D7, SPEC 4.5 and 5.14): every agent log read is audited BEFORE
its request leaves.

* a chat tool read writes one durable ``ES_QUERY`` row (``tool_input.status`` "sent",
  ``read_id`` ``c-`` and 12 hex characters, outcome ``unknown``) before the fake receives
  its first request: a single source, a fan-out, an aggregate, an entity profile;
* the connector's id reads, its field presence read, a push ring and a Demo simulator
  announce themselves too (the two memory reads unmetered);
* a metered read under a read class outside ``read_scope`` is refused (nothing sent);
* a failed audit write sends nothing and answers "Not read: the audit log could not be
  written."; a busy source sends nothing and writes no pre-send row;
* the end-of-call rows keep their fields and name the read id;
* the compatibility mode reads under the same scopes and its end row names the read id.
"""

from __future__ import annotations

import json
import re
from typing import Any

import pytest

from app.agents.chat import compat_read_scope
from app.agents.chat_tools.registry import build_toolbox
from app.agents.chat_tools.taint import TaintLedger
from app.config import Preferences, SourceInstance
from app.connectors.base import (
    AuditWriteFailed,
    PullConnector,
    ReadNotScoped,
    SearchResult,
    StructuredQuery,
    announce_send,
    before_send_scope,
)
from app.connectors.elastic import ElasticConnector, clear_field_caps_cache
from app.constants import CHAT_READ_ID_PATTERN, PRE_SEND_STATUS, ActionType
from app.engine import source_read_limiter as srl
from app.engine.demo_sources import NativeDemoSource
from app.engine.log_rows import BrowseTarget, LogFilter, pull_filtered_reader, pull_reader, push_filtered_reader
from app.engine.source_read_limiter import SourceBusy, read_class_scope, read_scope
from app.es.fake import InMemoryESClient
from app.tools.es_query import EsQueryTool

from tests.test_chat_tools_entity import IP, _doc, _es
from tests.test_chat_tools_support import RecordingAudit, make_ctx

_READ_ID = re.compile(CHAT_READ_ID_PATTERN)


@pytest.fixture(autouse=True)
def _fresh_state():
    clear_field_caps_cache()
    srl.LIMITER.reset()
    yield
    clear_field_caps_cache()
    srl.LIMITER.reset()


class StrictAudit(RecordingAudit):
    """``RecordingAudit`` with the strict write the pre-send rows use; ``fail`` makes it raise."""

    def __init__(self) -> None:
        super().__init__()
        self.fail = False
        self.strict: list[dict[str, Any]] = []

    async def record_strict(self, **kwargs: Any) -> None:
        if self.fail:
            raise RuntimeError("audit store unavailable")
        self.strict.append(kwargs)
        self.calls.append(kwargs)


def _pre(row: dict[str, Any]) -> bool:
    return row.get("action_type") == ActionType.ES_QUERY and (row.get("tool_input") or {}).get("status") == PRE_SEND_STATUS


def _end_rows(audit: RecordingAudit) -> list[dict[str, Any]]:
    return [c for c in audit.calls if c.get("action_type") == ActionType.ES_QUERY and not _pre(c)]


def _watch(es: InMemoryESClient, audit: RecordingAudit) -> list[dict[str, Any]]:
    """Every request the fake receives, with the pre-send rows written before it."""
    sends: list[dict[str, Any]] = []
    original = es.search_logs

    async def search_logs(index: str, body: dict[str, Any]) -> dict[str, Any]:
        sends.append({"index": index, "pre": [dict(c) for c in audit.calls if _pre(c)]})
        return await original(index, body)

    es.search_logs = search_logs  # type: ignore[method-assign]
    return sends


def _ledger() -> TaintLedger:
    return TaintLedger(max_log_reads=40)


async def _run(ctx, name: str, inp: dict[str, Any]):
    box = build_toolbox(ctx)
    return await box.execute(name, inp, turn_id="t1", step=1, ordinal=1, taint=_ledger())


def _assert_pre_rows(audit: StrictAudit, sends: list[dict[str, Any]], source_of) -> None:
    assert sends, "the tool sent no request"
    for send in sends:
        sid = source_of(send["index"])
        assert any(r.get("source_id") == sid for r in send["pre"]), (sid, send["index"])
    pre = [c for c in audit.calls if _pre(c)]
    assert pre and all(c in audit.strict for c in pre)
    for row in pre:
        assert row["surface"] == "chat" and row["outcome"] == "unknown" and row["actor_type"] == "agent"
        assert row["tool_input"]["read_class"] == "chat"
        assert _READ_ID.fullmatch(row["tool_input"]["read_id"])
        assert "chat read sent to" in row["result_summary"]
    ids = [r["tool_input"]["read_id"] for r in pre]
    assert len(ids) == len(set(ids)), "one pre-send row per read"
    ended = {(r.get("tool_input") or {}).get("read_id"): r for r in _end_rows(audit)}
    for row in pre:
        end = ended.get(row["tool_input"]["read_id"])
        assert end is not None, "the end-of-call row names the read id"
        assert end.get("source_id") == row.get("source_id")
        assert end["tool_input"].get("status") != PRE_SEND_STATUS


# --------------------------------------------------------------------------- #
# Chat tools: the pre-send row exists before the first request
# --------------------------------------------------------------------------- #
async def test_single_source_search_writes_its_row_before_the_first_request() -> None:
    es = _es()
    audit = StrictAudit()
    sends = _watch(es, audit)
    ctx = make_ctx(log_source=ElasticConnector(es, connector_id="es-main"), audit=audit)
    out = await _run(ctx, "search_logs", {"entity": IP})
    assert out.status == "ok"
    _assert_pre_rows(audit, sends, lambda _index: "es-main")
    end = _end_rows(audit)[0]
    # The Round 18 end row keeps its fields.
    assert end["query_text"] and end["tool_name"] == "search_logs" and end["outcome"] == "success"
    assert end["tool_input"]["read_window"]


async def test_fan_out_writes_each_sources_row_before_its_first_request() -> None:
    es = InMemoryESClient()
    for sid in ("alpha", "beta"):
        es.add_log(f"{sid}-logs", _doc(30, source={"ip": IP}), doc_id=f"{sid}-1")
        es.add_log(f"{sid}-logs", _doc(40, destination={"ip": IP}), doc_id=f"{sid}-2")
    audit = StrictAudit()
    sends = _watch(es, audit)
    prefs = Preferences()
    targets = []
    for sid in ("alpha", "beta"):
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

    ctx = make_ctx(browse_sources=lambda: targets, source_resolver=resolver, prefs=prefs, audit=audit)
    out = await _run(ctx, "search_logs", {"entity": IP, "all_sources": True})
    assert out.status == "ok"
    _assert_pre_rows(audit, sends, lambda index: index.split("-", 1)[0])
    assert {r["source_id"] for r in audit.strict} == {"alpha", "beta"}


async def test_an_aggregate_writes_its_row_before_the_first_request() -> None:
    es = _es()
    audit = StrictAudit()
    sends = _watch(es, audit)
    ctx = make_ctx(log_source=ElasticConnector(es, connector_id="es-main"), audit=audit)
    out = await _run(ctx, "log_stats", {"group_by": "host"})
    assert out.status == "ok"
    _assert_pre_rows(audit, sends, lambda _index: "es-main")


async def test_an_entity_profile_writes_its_rows_before_the_first_request() -> None:
    es = _es()
    audit = StrictAudit()
    sends = _watch(es, audit)
    ctx = make_ctx(log_source=ElasticConnector(es, connector_id="es-main"), audit=audit)
    out = await _run(ctx, "investigate_entity", {"value": IP})
    assert out.status == "ok"
    _assert_pre_rows(audit, sends, lambda _index: "es-main")


async def test_paging_and_retries_ride_on_the_reads_one_row() -> None:
    """Every request of one read (pages, the aggregate retry, composite pages, an exact
    recount) is announced, but the callback runs once for the read record."""
    calls: list[str | None] = []

    async def callback(source_id, record, query, language) -> None:
        calls.append(source_id)

    with read_class_scope("chat"), before_send_scope(callback):
        async with read_scope("es-main"):
            for _ in range(3):
                await announce_send("x : 1", source_id="es-main")
    assert calls == ["es-main"]


# --------------------------------------------------------------------------- #
# Connector reads, memory reads and the fail-closed seam
# --------------------------------------------------------------------------- #
async def test_id_reads_and_field_presence_announce_before_they_send() -> None:
    es = _es()
    audit = StrictAudit()
    sends = _watch(es, audit)
    conn = ElasticConnector(es, connector_id="es-main")
    seen: list[str] = []

    async def callback(source_id, record, query, language) -> None:
        seen.append(f"{source_id}:{len(sends)}")

    prefs = Preferences()
    with read_class_scope("chat"), before_send_scope(callback):
        async with read_scope("es-main"):
            await conn.fetch_by_ids(prefs, ["s1"], 5)
        async with read_scope("es-main"):
            await conn.fetch_by_keys(prefs, ["all-logs-a|s1"], 5)
        async with read_scope("es-main"):
            await conn.field_presence(prefs, StructuredQuery(time_from="now-7d", time_to="now"),
                                      ["source.ip", "user.name"])
    # Each callback ran while the fake had received only the earlier reads' requests.
    assert seen == ["es-main:0", "es-main:1", "es-main:2"]
    assert len(sends) == 3


async def test_a_metered_read_outside_read_scope_is_refused_and_nothing_is_sent() -> None:
    es = _es()
    sends = _watch(es, StrictAudit())
    conn = ElasticConnector(es, connector_id="es-main")
    with read_class_scope("chat"):
        with pytest.raises(ReadNotScoped):
            await conn.search(Preferences(), StructuredQuery(ip=IP, time_from="now-7d", time_to="now"))
    assert sends == []


async def test_people_and_the_poller_read_with_no_class_and_no_callback() -> None:
    es = _es()
    sends = _watch(es, StrictAudit())
    conn = ElasticConnector(es, connector_id="es-main")
    result = await conn.search(Preferences(), StructuredQuery(ip=IP, time_from="now-7d", time_to="now"))
    assert result.events and len(sends) == 1


async def test_a_push_ring_read_is_announced_unmetered() -> None:
    from app.models import RawEvent

    class _Ring:
        def recent_events_for_source(self, source_id: str, n: int) -> list[RawEvent]:
            return []

    src = SourceInstance(id="hook", source_type="webhook", display_name="Hook")
    reader = push_filtered_reader(src, ingest_service=_Ring())
    seen: list[tuple[str | None, str]] = []

    async def callback(source_id, record, query, language) -> None:
        seen.append((source_id, language))

    with read_class_scope("chat"), before_send_scope(callback):
        # No read_scope: a memory read takes no permit and is never refused as unscoped.
        await reader(StructuredQuery(size=5), LogFilter())
    assert seen == [("hook", "ring")]


async def test_a_demo_simulator_read_is_announced_unmetered() -> None:
    source = NativeDemoSource("splunk")
    seen: list[str | None] = []

    async def callback(source_id, record, query, language) -> None:
        seen.append(source_id)

    with read_class_scope("chat"), before_send_scope(callback):
        await source.search(Preferences(), StructuredQuery(time_from="now-1d", time_to="now"))
    assert seen == [source.connector_id]


class _DemoStack:
    """The parts of a ``DemoStack`` the Demo investigation's tool context reads: one simulator."""

    def __init__(self, sim: NativeDemoSource) -> None:
        self.sim = sim
        self.cases = None

    def overlay_rows(self) -> list[dict[str, Any]]:
        return [{"id": self.sim.connector_id, "display_name": "Demo QRadar"}]

    def source_connector(self, source_id: str) -> Any:
        return self.sim if source_id == self.sim.connector_id else None


async def test_a_demo_simulator_entity_read_never_records_a_bare_json_window() -> None:
    """Review DEMO-8: an investigator read of user dsingh over a Demo simulator records the ring
    text as its query (a memory read, as a real push source's), never the structured query's JSON
    window, which leaves out the entity matched in Python; the row names the entity itself."""
    from app.agents.investigator_logs import (
        RING_QUERY_TEXT,
        LogAccessOptions,
        build_log_access_run,
        demo_log_tool_context_factory,
    )
    from app.constants import EntityType
    from app.utils import now_utc, to_millis
    from tests.investigator_logs_support import Audit, budget, cluster, member, prefs_for

    sim = NativeDemoSource("qradar")
    sim.prime(Preferences(), now_millis=to_millis(now_utc()), count=12)
    assert any(ev.user == "dsingh" for ev in sim._recent)
    prefs = prefs_for([], cap=12)
    audit = Audit()
    opts = LogAccessOptions(cap=12, max_window=prefs.investigator_logs.max_window, opening="off",
                            sources=prefs.investigator_logs.sources, surface="investigate",
                            read_class="investigation")
    the = cluster([member("m1", user="dsingh", source_id=sim.connector_id, index="qradar")],
                  entity=(EntityType.USER, "dsingh"), source_id=sim.connector_id, group_by=EntityType.USER)
    run = await build_log_access_run(demo_log_tool_context_factory(_DemoStack(sim)), the, prefs,
                                     case_id="case-1", audit=audit, options=opts, budget=budget())
    out = await run.run_log_tool("search_logs", {"entity": "dsingh", "entity_kind": "user", "size": 5})
    assert out.ok
    rows = audit.pre_send()
    assert rows, "the read wrote no pre-send row"
    for row in rows:
        text = str(row.get("query_text") or "")
        assert not text.lstrip().startswith("{"), text
        assert text == RING_QUERY_TEXT or "dsingh" in text
        assert (row.get("tool_input") or {}).get("entity", {}).get("value") == "dsingh"


async def test_a_cited_demo_simulator_read_stores_a_ring_evidence_query() -> None:
    """Review DEMO-8 (leftover N1): a finding that cites a Demo simulator read stores the ring
    text as its query (language ``ring``), as the read's pre-send row and the read list say,
    never the structured query's JSON window, which leaves out the entity matched in Python."""
    from app.agents.investigator_logs import (
        RING_QUERY_TEXT,
        LogAccessOptions,
        build_log_access_run,
        demo_log_tool_context_factory,
    )
    from app.constants import EntityType, Verdict
    from app.models import EvidenceItem, VerdictResult
    from app.utils import now_utc, to_millis
    from tests.investigator_logs_support import Audit, budget, cluster, member, prefs_for

    sim = NativeDemoSource("splunk")
    sim.prime(Preferences(), now_millis=to_millis(now_utc()), count=12)
    user = next(ev.user for ev in sim._recent if ev.user)
    prefs = prefs_for([], cap=12)
    opts = LogAccessOptions(cap=12, max_window=prefs.investigator_logs.max_window, opening="off",
                            sources=prefs.investigator_logs.sources, surface="investigate",
                            read_class="investigation")
    the = cluster([member("m1", user=user, source_id=sim.connector_id, index="splunk")],
                  entity=(EntityType.USER, user), source_id=sim.connector_id, group_by=EntityType.USER)
    run = await build_log_access_run(demo_log_tool_context_factory(_DemoStack(sim)), the, prefs,
                                     case_id="case-1", audit=Audit(), options=opts, budget=budget())
    out = await run.run_log_tool("search_logs", {"entity": user, "entity_kind": "user", "size": 5})
    assert out.ok
    ref = out.data["read"]
    assert run.read_refs[ref].samples, "the read showed the model no sample"
    verdict = VerdictResult(verdict=Verdict.TRUE_POSITIVE, confidence=0.8,
                            evidence=[EvidenceItem(summary="seen", event_ids=[f"{ref}.1"]),
                                      EvidenceItem(summary="read", event_ids=[ref])])
    grounded = run.ground(verdict, the)
    queries = [q for item in grounded.evidence for q in item.queries]
    assert queries, "the cited simulator read stored no query"
    for query in queries:
        assert not query.query.lstrip().startswith("{"), query.query
        assert (query.language, query.query) == ("ring", RING_QUERY_TEXT)
        assert query.source_id == sim.connector_id
    assert all(item.query is None for item in grounded.evidence)
    assert out.query == RING_QUERY_TEXT


async def test_a_demo_simulator_announces_a_ring_read_with_no_query() -> None:
    """Review DEMO-8: every Demo simulator read (a search, an entity match, an id read) is a
    memory read announced as ``ring``, so no caller records the structured query's JSON."""
    source = NativeDemoSource("splunk")
    seen: list[tuple[str | None, str | None, str]] = []

    async def callback(source_id, record, query, language) -> None:
        seen.append((source_id, query, language))

    with read_class_scope("chat"), before_send_scope(callback):
        await source.search(Preferences(), StructuredQuery(user="dsingh", time_from="now-1d", time_to="now"))
        await source.search_matching(Preferences(), StructuredQuery(time_from="now-1d", time_to="now"),
                                     lambda ev: ev.user == "dsingh")
        await source.fetch_by_ids(Preferences(), ["x1"], 5)
    assert seen == [(source.connector_id, None, "ring")] * 3


# --------------------------------------------------------------------------- #
# Refusals: the audit write failed, the source is busy
# --------------------------------------------------------------------------- #
async def test_a_failed_audit_write_sends_nothing_and_says_so() -> None:
    es = _es()
    audit = StrictAudit()
    audit.fail = True
    sends = _watch(es, audit)
    ctx = make_ctx(log_source=ElasticConnector(es, connector_id="es-main"), audit=audit)
    out = await _run(ctx, "search_logs", {"entity": IP})
    assert sends == []
    assert out.status == "skipped"
    assert AuditWriteFailed.sentence in (out.error or "")
    assert AuditWriteFailed.sentence == "Not read: the audit log could not be written."
    # Its end row says it was not read; it names no read id (no pre-send row exists).
    end = _end_rows(audit)
    assert end and all("read_id" not in (r.get("tool_input") or {}) for r in end)


async def test_a_busy_source_sends_nothing_and_writes_no_pre_send_row(monkeypatch) -> None:
    es = _es()
    audit = StrictAudit()
    sends = _watch(es, audit)

    async def refuse(source_id, cls, *, max_wait_s):
        raise SourceBusy(source_id)

    monkeypatch.setattr(srl.LIMITER, "acquire", refuse)
    ctx = make_ctx(log_source=ElasticConnector(es, connector_id="es-main"), audit=audit)
    out = await _run(ctx, "search_logs", {"entity": IP})
    assert sends == [] and audit.strict == []
    assert out.status == "skipped" and "busy" in (out.error or "")


class _Quiet(PullConnector):
    """A third-party pull connector that does not announce its sends (no ``announces_sends``)."""

    def __init__(self, connector_id: str, order: list[str]) -> None:
        self.connector_id = connector_id
        self.config = {"display_name": connector_id.title()}
        self.order = order

    @classmethod
    def manifest(cls):  # pragma: no cover - never read here
        return None

    async def ping(self) -> bool:  # pragma: no cover
        return True

    async def poll(self, prefs, cursor, from_millis):  # pragma: no cover
        return []

    async def search(self, prefs, query) -> SearchResult:
        self.order.append(f"send:{self.connector_id}")
        return SearchResult(events=[], total=0)

    async def fetch_by_ids(self, prefs, ids, size) -> SearchResult:  # pragma: no cover
        self.order.append(f"send:{self.connector_id}")
        return SearchResult(events=[], total=0)


class _OrderedAudit(StrictAudit):
    def __init__(self, order: list[str]) -> None:
        super().__init__()
        self.order = order

    async def record_strict(self, **kwargs: Any) -> None:
        await super().record_strict(**kwargs)
        self.order.append(f"row:{kwargs.get('source_id')}")


async def test_a_connector_that_cannot_announce_still_gets_its_row_before_the_send() -> None:
    """R20-D5 and LOGS-D7: a chat read of a pull connector without ``announces_sends`` (a
    third-party ``tlsoc.connectors`` one) is announced for before the read, once."""
    order: list[str] = []
    audit = _OrderedAudit(order)
    ctx = make_ctx(log_source=_Quiet("third", order), audit=audit)
    out = await _run(ctx, "search_logs", {"ip": "10.0.0.5"})
    assert out.status == "ok"
    assert order == ["row:third", "send:third"]
    (row,) = [c for c in audit.calls if _pre(c)]
    assert row["query_text"] is None and _READ_ID.fullmatch(row["tool_input"]["read_id"])
    end = _end_rows(audit)
    assert [r["tool_input"].get("read_id") for r in end] == [row["tool_input"]["read_id"]]
    # The other tools' single-source reads too.
    order.clear()
    await _run(ctx, "log_stats", {"group_by": "host"})
    assert order[:2] == ["row:third", "send:third"]


async def test_a_fan_out_target_that_cannot_announce_gets_its_row_before_the_send() -> None:
    order: list[str] = []
    audit = _OrderedAudit(order)
    quiet = {sid: _Quiet(sid, order) for sid in ("alpha", "beta")}

    def reader(sid: str):
        async def read(sq: StructuredQuery):
            result = await quiet[sid].search(Preferences(), sq)
            return [], result.total
        return read

    targets = [BrowseTarget(sid, sid.title(), "search", reader(sid)) for sid in ("alpha", "beta")]
    assert not any(t.announces for t in targets)
    ctx = make_ctx(browse_sources=lambda: targets, source_resolver=lambda sid: (quiet[sid], sid.title()),
                   audit=audit)
    out = await _run(ctx, "search_logs", {"ip": "10.0.0.5", "all_sources": True})
    assert out.status == "ok"
    for sid in ("alpha", "beta"):
        assert order.index(f"row:{sid}") < order.index(f"send:{sid}")
        assert order.count(f"row:{sid}") == 1


async def test_a_busy_connector_that_cannot_announce_writes_no_row(monkeypatch) -> None:
    order: list[str] = []
    audit = _OrderedAudit(order)

    async def refuse(source_id, cls, *, max_wait_s):
        raise SourceBusy(source_id)

    monkeypatch.setattr(srl.LIMITER, "acquire", refuse)
    out = await _run(make_ctx(log_source=_Quiet("third", order), audit=audit), "search_logs", {"ip": "10.0.0.5"})
    assert order == [] and audit.strict == []
    assert out.status == "skipped" and "busy" in (out.error or "")


# --------------------------------------------------------------------------- #
# The compatibility mode
# --------------------------------------------------------------------------- #
async def test_compat_mode_writes_its_row_before_the_send_and_names_the_read() -> None:
    es = _es()
    audit = StrictAudit()
    sends = _watch(es, audit)
    conn = ElasticConnector(es, connector_id="es-main")
    async with compat_read_scope(conn, audit, actor="alice", case_id=None, prefix="turn=t1 step=1") as read:
        tr = await EsQueryTool(conn, Preferences()).run(ip=IP, time_from="now-7d", time_to="now")
    assert tr.ok and sends
    assert sends[0]["pre"] and sends[0]["pre"][0]["source_id"] == "es-main"
    row = audit.strict[0]
    assert row["tool_input"]["status"] == PRE_SEND_STATUS and row["tool_name"] == "es_query"
    assert read.get("read_id") == row["tool_input"]["read_id"]
    assert _READ_ID.fullmatch(read["read_id"])


async def test_compat_mode_sends_nothing_when_the_audit_write_fails() -> None:
    es = _es()
    audit = StrictAudit()
    audit.fail = True
    sends = _watch(es, audit)
    conn = ElasticConnector(es, connector_id="es-main")
    async with compat_read_scope(conn, audit, actor="alice", case_id=None, prefix=""):
        tr = await EsQueryTool(conn, Preferences()).run(ip=IP, time_from="now-7d", time_to="now")
    assert not tr.ok and sends == []
    assert AuditWriteFailed.sentence in (tr.error or tr.summary or "")


# =========================================================================== #
# Part 1 step B: the investigator's reads (B1, B2, B3, B5 for v1 and v2)
# =========================================================================== #
from app.agents.investigator_logs import run_v1_es_query  # noqa: E402
from app.tools.es_query import EsQueryTool  # noqa: E402

from tests.investigator_logs_support import (  # noqa: E402
    IP as _IP,
    Audit as _Audit,
    Sent as _Sent,
    cluster as _cluster,
    member as _member,
    prefs_for as _prefs_for,
    tenant_run as _tenant_run,
    two_source_state as _two_source_state,
)


async def test_v2_pre_send_rows_exist_before_each_first_request_and_carry_their_fields() -> None:
    state, sources, clients = _two_source_state()
    audit = _Audit()
    seen_rows_at_send: list[int] = []
    for es in clients.values():
        _Sent(es, hook=lambda _i, _b: seen_rows_at_send.append(len(audit.pre_send())))
    run, _ = await _tenant_run(state, _cluster([_member("a0")]), _prefs_for(sources), audit=audit, opening="off")
    out = await run.run_log_tool("search_logs", {"entity": _IP, "widen": "7d", "widen_reason": "need_baseline",
                                                 "widen_note": "baseline"})
    assert out.ok and seen_rows_at_send and min(seen_rows_at_send) >= 1
    rows = audit.pre_send()
    assert sorted(r["source_id"] for r in rows) == ["s1", "s2"]
    for row in rows:
        assert row["actor"] == "investigator" and row["actor_type"] == "agent" and row["outcome"] == "unknown"
        ti = row["tool_input"]
        assert ti["read_id"] == "R1" and ti["status"] == "sent" and ti["read_class"] == "investigation"
        assert ti["widen"] == "7d" and ti["widen_reason"] == "need_baseline" and ti["widen_note"] == "baseline"
        assert ti["window_from"] and ti["window_to"] and row["query_text"]
        assert row["result_summary"].startswith("investigator read R1 sent to ")
    assert [(e["read_id"], e["status"]) for e in out.meta["log_reads"]] == [("R1", "ok"), ("R1", "ok")]


async def test_v2_a_failed_pre_send_write_sends_nothing() -> None:
    state, sources, clients = _two_source_state()
    sent = [_Sent(es) for es in clients.values()]
    audit = _Audit(fail_strict=True)
    run, _ = await _tenant_run(state, _cluster([_member("a0")]), _prefs_for(sources), audit=audit, opening="off")
    out = await run.run_log_tool("search_logs", {"entity": _IP, "source_id": "s1"})
    assert all(not s.bodies for s in sent)
    assert [e["status"] for e in out.meta["log_reads"]] == ["audit_failed"]
    assert out.meta["log_reads"][0]["reason"] == "Not read: the audit log could not be written."
    assert not [r for r in audit.rows if str(getattr(r.get("action_type"), "value", r.get("action_type"))) == "error"]


async def test_v2_paging_and_the_aggregate_ride_on_one_pre_send_row_per_source() -> None:
    state, sources, _clients = _two_source_state()
    run, audit = await _tenant_run(state, _cluster([_member("a0")]), _prefs_for(sources), opening="off")
    await run.run_log_tool("investigate_entity", {"value": _IP, "kind": "ip", "source_id": "s1"})
    await run.run_log_tool("log_stats", {"entity": _IP, "group_by": ["host"], "source_id": "s1"})
    keys = [(r["tool_input"]["read_id"], r["source_id"]) for r in audit.pre_send()]
    assert keys == [("R1", "s1"), ("R2", "s1")]


class _QuietSource:
    """A v1 query source whose connector cannot announce (a third-party primary)."""

    connector_id = "third"
    config: dict = {}

    def __init__(self) -> None:
        self.calls = 0

    async def search(self, prefs, query):
        from app.connectors.base import SearchResult

        self.calls += 1
        return SearchResult(events=[], total=0)


async def test_v1_a_source_that_cannot_announce_gets_the_investigators_own_row() -> None:
    from app.config import Preferences

    audit = _Audit()
    quiet = _QuietSource()
    tool = EsQueryTool(quiet, Preferences())
    order: list[str] = []
    audit.on_strict = lambda fields: order.append("row")
    original = quiet.search

    async def search(prefs, query):
        order.append("send")
        return await original(prefs, query)

    quiet.search = search  # type: ignore[method-assign]
    out = await run_v1_es_query(tool, {"ip": _IP}, audit=audit, surface="investigate", case_id="c1", read_id="R1")
    assert order == ["row", "send"]
    row = audit.pre_send()[0]
    assert row["source_id"] == "third" and row["query_text"] is None
    assert row["tool_input"]["model_input"] == {"ip": _IP} and row["tool_input"]["read_id"] == "R1"
    assert out.meta["log_reads"][0]["status"] == "ok"


async def test_v1_es_query_is_audited_before_the_send_and_the_outcome_rides_on_tool_call(app_state,
                                                                                         mock_provider) -> None:
    from app.constants import ActionType, SourceSurface

    from tests.investigator_logs_support import doc, final, formatter_echo, tool

    app_state.es.add_log("all-logs-2026.06.16", doc(3), doc_id="v1a")
    mock_provider.push("router", json.dumps({"bucket": "needs_strong_model", "confidence": 0.9, "reason": "x"}))
    mock_provider.push("investigator", tool("es_query", ip=_IP))
    mock_provider.push("investigator", tool("es_query", ip=_IP, time_from="now-2h"))
    mock_provider.push("investigator", final("NEEDS_HUMAN", 0.4, []))
    mock_provider.push("formatter", formatter_echo("NEEDS_HUMAN", 0.4, []))
    the = _cluster([_member("v1a", source_id=None, index="all-logs-2026.06.16")], source_id=None)
    case = await app_state.pipeline.investigate_cluster(the, SourceSurface.INVESTIGATE, app_state.prefs, force=True)
    rows = await app_state.audit.records_for_case(case.case_id)
    pre = [r for r in rows if r.get("action_type") == ActionType.ES_QUERY.value
           and (r.get("tool_input") or {}).get("status") == "sent"]
    assert [r["tool_input"]["read_id"] for r in pre] == ["R1", "R2"]
    assert pre[0]["tool_input"]["window_label"] == "last 24 hours"
    assert pre[1]["tool_input"]["window_from"] == "now-2h"
    assert all(r["actor"] == "investigator" and r.get("run_id") for r in pre)
    calls = [r for r in rows if r.get("action_type") == ActionType.TOOL_CALL.value and r.get("tool_name") == "es_query"]
    assert [c["tool_input"]["log_reads"][0]["read_id"] for c in calls] == ["R1", "R2"]
    assert calls[0]["tool_input"]["log_reads"][0]["status"] == "ok"
    assert calls[0]["run_id"] == pre[0]["run_id"]

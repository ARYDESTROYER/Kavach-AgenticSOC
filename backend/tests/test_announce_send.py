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

import re
from typing import Any

import pytest

from app.agents.chat import compat_read_scope
from app.agents.chat_tools.registry import build_toolbox
from app.agents.chat_tools.taint import TaintLedger
from app.config import Preferences, SourceInstance
from app.connectors.base import (
    AuditWriteFailed,
    ReadNotScoped,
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

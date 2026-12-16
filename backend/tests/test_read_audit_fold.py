"""Round 20 (LOGS SPEC 4.16, LOGS-D25): the readers that list tool steps fold the pre-send rows.

A read writes one ``ES_QUERY`` row before it is sent (``tool_input.status`` "sent"). Its outcome
is either an investigator ``TOOL_CALL`` row of the same run naming the read in
``tool_input.log_reads`` or a chat end-of-call ``ES_QUERY`` row with the same ``read_id``. The
rationale, the Timeline's Investigate stage, the trace spans and the case trace route show each
read once; a pre-send row with no outcome reads "Read sent; no outcome recorded"; the Audit log
keeps every row. The runbook trial counts the v2 log tools as ``es_query``.
"""

from __future__ import annotations

from typing import Any

from app.api.routes import case_trace
from app.api.routes_triage import case_stages, case_timeline
from app.constants import ActionType, CaseStatus, EntityType, SourceSurface, Verdict
from app.engine.case_rationale import build_rationale
from app.engine.read_audit import (
    ORPHAN_LABEL,
    fold_for_display,
    fold_pre_send_rows,
    is_orphan,
    is_pre_send_row,
    outcome_keys,
)
from app.engine.runbook_trial import tool_kind
from app.models import AuditDoc, Case, Entity, EvidenceItem, RiskBreakdown


def _pre(read_id: str, *, run_id: str | None = None, source_id: str = "es-main",
         query: str = 'source.ip : "203.0.113.7"') -> dict[str, Any]:
    return {"action_type": "es_query", "run_id": run_id, "source_id": source_id, "query_text": query,
            "tool_name": "investigate_entity", "outcome": "unknown",
            "tool_input": {"read_id": read_id, "status": "sent", "read_class": "investigation"}}


def _tool_call(reads: list[tuple[str, str]], *, run_id: str | None = "run-1") -> dict[str, Any]:
    return {"action_type": "tool_call", "run_id": run_id, "tool_name": "investigate_entity",
            "tool_output_summary": "41 events, exact",
            "tool_input": {"log_reads": [{"read_id": rid, "source_id": sid, "status": "ok"}
                                         for rid, sid in reads]}}


def _chat_end(read_id: str, *, source_id: str = "es-main") -> dict[str, Any]:
    return {"action_type": "es_query", "source_id": source_id, "tool_name": "search_logs",
            "outcome": "success", "tool_output_summary": "4 events",
            "tool_input": {"read_id": read_id, "read_window": "last 7 days"}}


# --------------------------------------------------------------------------- #
# The pure fold
# --------------------------------------------------------------------------- #
def test_an_investigator_pre_send_row_folds_into_its_tool_call() -> None:
    rows = [_pre("R1", run_id="run-1"), _pre("R1.2", run_id="run-1", source_id="es-b"),
            _tool_call([("R1", "es-main"), ("R1.2", "es-b")])]
    assert outcome_keys(rows) == {("run-1", "R1", "es-main"), ("run-1", "R1.2", "es-b")}
    folded = fold_pre_send_rows(rows)
    assert folded == [rows[2]]


def test_a_chat_pre_send_row_folds_into_its_end_row() -> None:
    rows = [_pre("c-0123456789ab"), _chat_end("c-0123456789ab")]
    assert fold_pre_send_rows(rows) == [rows[1]]
    # A chat read id is unique on its own: a source id spelled differently still folds.
    rows = [_pre("c-0123456789ab", source_id="es-main"), _chat_end("c-0123456789ab", source_id="")]
    assert fold_pre_send_rows(rows) == [rows[1]]


def test_another_runs_outcome_never_folds_a_pre_send_row() -> None:
    rows = [_pre("R1", run_id="run-2"), _tool_call([("R1", "es-main")], run_id="run-1")]
    folded = fold_pre_send_rows(rows)
    assert folded == rows
    assert is_orphan(rows[0], rows)


def test_an_orphan_is_kept_and_labelled() -> None:
    orphan = _pre("R3", run_id="run-1")
    rows = [orphan, _tool_call([("R1", "es-main")])]
    shown = fold_for_display(rows)
    assert len(shown) == 2
    assert shown[0]["tool_output_summary"] == ORPHAN_LABEL
    assert orphan.get("tool_output_summary") is None, "the stored row is never changed"
    assert is_orphan(orphan) and is_orphan(orphan, rows)
    assert not is_orphan(rows[1], rows)


def test_audit_documents_fold_like_dicts() -> None:
    pre = AuditDoc(ts="2026-12-16T10:00:00+00:00", case_id="case-1", action_type=ActionType.ES_QUERY,
                   source_id="es-main", run_id="run-1",
                   tool_input={"read_id": "R1", "status": "sent"})
    orphan = AuditDoc(ts="2026-12-16T10:00:01+00:00", case_id="case-1", action_type=ActionType.ES_QUERY,
                      source_id="es-main", run_id="run-1",
                      tool_input={"read_id": "R2", "status": "sent"})
    call = AuditDoc(ts="2026-12-16T10:00:02+00:00", case_id="case-1", action_type=ActionType.TOOL_CALL,
                    run_id="run-1", tool_name="investigate_entity",
                    tool_input={"log_reads": [{"read_id": "R1", "source_id": "es-main"}]})
    assert is_pre_send_row(pre) and not is_pre_send_row(call)
    shown = fold_for_display([pre, orphan, call])
    assert len(shown) == 2
    assert shown[0]["tool_output_summary"] == ORPHAN_LABEL and shown[1] is call


def test_rows_with_no_pre_send_rows_are_unchanged() -> None:
    rows = [{"action_type": "es_query", "query_text": "x"}, {"action_type": "verdict"}]
    assert fold_for_display(rows) == rows


# --------------------------------------------------------------------------- #
# The readers
# --------------------------------------------------------------------------- #
def test_the_rationale_lists_each_read_once() -> None:
    rows = [
        {"action_type": "decision", "actor": "runbook_selector", "result_summary": "runbook=none"},
        _pre("R1", run_id="run-1"), _pre("R1.2", run_id="run-1", source_id="es-b"),
        _tool_call([("R1", "es-main"), ("R1.2", "es-b")]),
        _pre("R2", run_id="run-1"),
    ]
    out = build_rationale("case-1", None, rows)
    summaries = [t["summary"] for t in out["tools"]]
    assert summaries == ["41 events, exact", ORPHAN_LABEL]


def _case(case_id: str) -> Case:
    return Case(
        case_id=case_id, cluster_signature=f"brute_force:user=jdoe:{case_id}",
        source_surface=SourceSurface.AUTOMATED_SCAN, source_name="Lab Elastic",
        entity=Entity(type=EntityType.IP, value="203.0.113.50"), member_event_ids=["e1"],
        evidence=[EvidenceItem(summary="failed password for jdoe")], risk_score=60.0,
        risk_breakdown=RiskBreakdown(volume=20.0, velocity=15.0, reputation=10.0, total=60.0),
        verdict=Verdict.TRUE_POSITIVE, confidence=0.8, status=CaseStatus.OPEN,
    )


async def _seed(state, case_id: str) -> None:
    await state.cases.save(_case(case_id))
    stamps = iter(f"2026-12-16T10:00:{n:02d}+00:00" for n in range(60))
    for doc in (
        dict(actor="investigator", action_type=ActionType.ES_QUERY, run_id="run-1", source_id="es-main",
             query_text='source.ip : "203.0.113.50"', outcome="unknown",
             tool_input={"read_id": "R1", "status": "sent"}),
        dict(actor="investigator", action_type=ActionType.TOOL_CALL, run_id="run-1",
             tool_name="investigate_entity", tool_output_summary="41 events, exact",
             tool_input={"log_reads": [{"read_id": "R1", "source_id": "es-main", "status": "ok"}]}),
        dict(actor="investigator", action_type=ActionType.ES_QUERY, run_id="run-1", source_id="es-main",
             query_text="event.action : *", outcome="unknown",
             tool_input={"read_id": "R2", "status": "sent"}),
        dict(actor="investigator", action_type=ActionType.VERDICT, run_id="run-1",
             result_summary="verdict=TRUE_POSITIVE reasoning=seen"),
    ):
        await state.audit.write(AuditDoc(ts=next(stamps), case_id=case_id, **doc))


async def test_the_case_trace_route_folds_and_labels_the_orphan(app_state) -> None:
    await _seed(app_state, "case-fold-trace")
    res = await case_trace("case-fold-trace", app_state)
    reads = [s for s in res["steps"] if s["action_type"] in ("es_query", "tool_call")]
    assert len(reads) == 2
    summaries = [s.get("tool_output_summary") or s.get("result_summary") for s in reads]
    assert ORPHAN_LABEL in summaries
    # The Audit log keeps every row as stored.
    rows = await app_state.audit.records_for_case("case-fold-trace")
    assert sum(1 for r in rows if is_pre_send_row(r)) == 2


async def test_the_investigate_stage_lists_each_read_once(app_state) -> None:
    await _seed(app_state, "case-fold-stage")
    res = await case_stages("case-fold-stage", app_state)
    stage = next(s for s in res["stages"] if s["kind"] == "investigate")
    tools = [(s["label"], s["body"]) for s in stage["steps"] if s["kind"] == "tool"]
    # The read with an outcome is its tool call's one step; the orphan says so.
    assert tools == [("investigate_entity", ""), (ORPHAN_LABEL, "event.action : *")]
    assert res["returned"] == 4


async def test_the_trace_spans_fold_the_pre_send_rows(app_state) -> None:
    from fastapi import FastAPI
    from starlette.requests import Request

    await _seed(app_state, "case-fold-spans")
    app = FastAPI()
    app.state.tlsoc = app_state
    request = Request({"type": "http", "method": "GET", "path": "/api/cases/x/timeline", "headers": [],
                       "query_string": b"", "app": app, "client": ("127.0.0.1", 9)})
    res = await case_timeline("case-fold-spans", request, app_state)
    tool_spans = [s for s in res["spans"] if s.get("kind") == "execute_tool"]
    assert [s["summary"] for s in tool_spans] == ["tool=investigate_entity", "query=event.action : *"]


def test_the_trial_counts_the_v2_log_tools_as_es_query() -> None:
    for name in ("opening_read", "investigate_entity", "log_stats", "search_logs", "log_fields",
                 "surrounding_events"):
        assert tool_kind(name) == "es_query"
    assert tool_kind("es_query") == "es_query"


# --------------------------------------------------------------------------- #
# B7 with real runs (part 1 step B): the four readers over a v2 and a v1 run
# --------------------------------------------------------------------------- #
async def _readers_tool_steps(state, case_id: str) -> dict[str, int]:
    """How many tool steps each reader shows for one case."""
    from fastapi import FastAPI
    from starlette.requests import Request

    case = await state.cases.get(case_id)
    rows = await state.audit.records_for_case(case_id)
    rationale = build_rationale(case_id, case, rows)
    stage = next(s for s in (await case_stages(case_id, state))["stages"] if s["kind"] == "investigate")
    app = FastAPI()
    app.state.tlsoc = state
    request = Request({"type": "http", "method": "GET", "path": f"/api/cases/{case_id}/timeline", "headers": [],
                       "query_string": b"", "app": app, "client": ("127.0.0.1", 9)})
    spans = (await case_timeline(case_id, request, state))["spans"]
    trace = (await case_trace(case_id, state))["steps"]
    return {
        "rationale": len(rationale["tools"]),
        "stage": sum(1 for s in stage["steps"] if s["kind"] == "tool"),
        "spans": sum(1 for s in spans if s.get("kind") == "execute_tool"),
        "trace": sum(1 for s in trace if s["action_type"] in ("es_query", "tool_call")),
    }


async def test_a_v2_run_of_three_tool_calls_over_four_sources_shows_three_steps(app_state, mock_provider) -> None:
    import json

    from app.agents.investigator_logs import tenant_log_tool_context_factory
    from app.es.fake import InMemoryESClient
    from tests.investigator_logs_support import (
        IP,
        FakeState,
        cluster,
        doc,
        final,
        formatter_echo,
        member,
        prefs_for,
        source,
        tool,
    )

    clients = {}
    for n in range(1, 5):
        es = InMemoryESClient()
        for i in range(2):
            es.add_log(f"s{n}-logs", doc(2 + i + n), doc_id=f"s{n}e{i}")
        clients[f"s{n}"] = es
    sources = [source(f"s{n}", f"Source {n}") for n in range(1, 5)]
    app_state.pipeline.log_tool_context = tenant_log_tool_context_factory(
        FakeState(clients, cases=app_state.cases))
    prefs = prefs_for(sources, opening_read=False)
    prefs = app_state.prefs.model_copy(update={"sources": prefs.sources, "investigator_logs": prefs.investigator_logs,
                                               "caps": prefs.caps})
    mock_provider.push("router", json.dumps({"bucket": "needs_strong_model", "confidence": 0.9, "reason": "x"}))
    mock_provider.push("investigator", tool("investigate_entity", value=IP, kind="ip"))
    mock_provider.push("investigator", tool("log_stats", entity=IP, group_by=["host"], source_id="s1"))
    mock_provider.push("investigator", tool("search_logs", entity=IP, source_id="s2", size=3))
    mock_provider.push("investigator", final("NEEDS_HUMAN", 0.4, ["s1e0"]))
    mock_provider.push("formatter", formatter_echo("NEEDS_HUMAN", 0.4, ["s1e0"]))
    the = cluster([member("s1e0")])
    case = await app_state.pipeline.investigate_cluster(the, SourceSurface.INVESTIGATE, prefs, force=True)
    rows = await app_state.audit.records_for_case(case.case_id)
    assert sum(1 for r in rows if is_pre_send_row(r)) == 6  # four for the fan-out, one each after
    assert await _readers_tool_steps(app_state, case.case_id) == {"rationale": 3, "stage": 3, "spans": 3,
                                                                  "trace": 3}


async def test_a_v1_run_of_two_reads_shows_two_steps(app_state, mock_provider) -> None:
    import json

    from tests.investigator_logs_support import IP, cluster, doc, final, formatter_echo, member, tool

    app_state.es.add_log("all-logs-2026.06.16", doc(3), doc_id="v1f")
    mock_provider.push("router", json.dumps({"bucket": "needs_strong_model", "confidence": 0.9, "reason": "x"}))
    mock_provider.push("investigator", tool("es_query", ip=IP))
    mock_provider.push("investigator", tool("es_query", ip=IP, time_from="now-2h"))
    mock_provider.push("investigator", final("NEEDS_HUMAN", 0.4, []))
    mock_provider.push("formatter", formatter_echo("NEEDS_HUMAN", 0.4, []))
    the = cluster([member("v1f", source_id=None, index="all-logs-2026.06.16")], source_id=None)
    case = await app_state.pipeline.investigate_cluster(the, SourceSurface.INVESTIGATE, app_state.prefs, force=True)
    rows = await app_state.audit.records_for_case(case.case_id)
    assert sum(1 for r in rows if is_pre_send_row(r)) == 2
    assert await _readers_tool_steps(app_state, case.case_id) == {"rationale": 2, "stage": 2, "spans": 2,
                                                                  "trace": 2}

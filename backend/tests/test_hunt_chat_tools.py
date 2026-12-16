"""Round 20 HUNT-05, HUNT-06 (HUNT SPEC 4.10.1, 9.1 items 20, 21, 24, 26 and 27): the chat hunt tools
over the evaluation corpus on strict fakes.

Record kinds: ``event`` reads only the indices of feeds declared as events, ``alert`` only alerts,
``undeclared`` only sources whose feeds declare no role, ``any`` all with per-kind counts;
``run_hunt`` with ``auto`` and no declared event source reads the undeclared records with the
fallback sentence, and with an explicit ``event`` ends ``failed_no_data`` with the gap. A source
without a needed field is a data gap naming it; an OpenSearch or Wazuh source is not searchable with
the HUNT-D37 sentence. Every read writes one pre-send ``ES_QUERY`` row and one end row with the
same ``read_id``; the reads count against the per-question cap; the tools need ``sources:read``; at
most five sample rows reach the model; candidate values never become evidence a third-party lookup
may send. No HUNT module calls ``search_logs`` or ``aggregate_composite`` directly.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from app.agents.chat_tools.hunt import run_hunt_outcome
from app.agents.chat_tools.registry import build_toolbox, catalogue_grant_pairs
from app.agents.chat_tools.taint import TaintLedger
from app.connectors.registry import get_registry
from app.constants import ActionType
from app.engine import hunt_targets as ht
from app.engine.hunt_eval.corpus import SOURCE_RING, SOURCE_SIEM, build_corpus, load_corpus
from app.engine.log_rows import tenant_browse_targets
from tests.test_chat_tools_support import RecordingAudit, make_ctx

NOW = 1_797_333_600_000
WINDOW = {"from": datetime.fromtimestamp((NOW - 7 * 86_400_000) / 1000, tz=timezone.utc).isoformat(),
          "to": datetime.fromtimestamp(NOW / 1000, tz=timezone.utc).isoformat()}
SPRAY = {"primitive": "distinct", "by": ["source.ip"], "target": "user.name", "window": WINDOW}


@pytest.fixture(scope="module")
def stack():
    return load_corpus(build_corpus(0, NOW, profile="review"))


@pytest.fixture()
def sent(stack, monkeypatch) -> list[tuple[str, str, dict[str, Any]]]:
    """Every search a source's strict fake received: ``(source id, index, body)``."""
    out: list[tuple[str, str, dict[str, Any]]] = []
    for sid, client in stack.clients.items():
        client.refusals.clear()
        original = client.search_logs

        async def spy(index: str, body: dict[str, Any], _sid: str = sid, _orig: Any = original) -> Any:
            out.append((_sid, index, body))
            return await _orig(index, body)

        monkeypatch.setattr(client, "search_logs", spy)
    yield out
    for client in stack.clients.values():
        assert client.refusals == [], client.refusals


def _ctx(stack: Any, audit: RecordingAudit, **overrides: Any) -> Any:
    ring = list(stack.ring)
    ingest = SimpleNamespace(recent_events_for_source=lambda sid, n=100: list(reversed(ring))[:n]
                             if sid == SOURCE_RING else [])
    return make_ctx(prefs=stack.prefs, audit=audit, source_resolver=lambda sid: stack.connectors.get(sid),
                    browse_sources=lambda: tenant_browse_targets(
                        stack.prefs.sources, prefs=stack.prefs, registry=get_registry(),
                        es_client_for_source=stack.es_client_for_source, ingest_service=ingest), **overrides)


async def _call(stack: Any, tool: str, inp: dict[str, Any], *, ledger: TaintLedger | None = None,
                **overrides: Any) -> tuple[Any, RecordingAudit]:
    audit = RecordingAudit()
    toolbox = build_toolbox(_ctx(stack, audit, **overrides))
    out = await toolbox.execute(tool, inp, turn_id="t1", step=1, ordinal=1,
                                taint=ledger or TaintLedger(max_log_reads=40))
    return out, audit


def _index_terms(body: dict[str, Any]) -> list[str]:
    found: list[str] = []

    def walk(node: Any) -> None:
        if isinstance(node, dict):
            terms = node.get("terms")
            if isinstance(terms, dict) and isinstance(terms.get("_index"), list):
                found.extend(terms["_index"])
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    walk(body.get("query"))
    return found


# --------------------------------------------------------------------------- #
# Record kinds (9.1 item 20)
# --------------------------------------------------------------------------- #
async def test_event_reads_only_the_declared_event_indices(stack, sent) -> None:
    out, _audit = await _call(stack, "hunt_analyze", {**SPRAY, "record_kind": "event", "source_id": SOURCE_SIEM})
    assert out.status == "ok", out.error
    assert out.observation["record_kinds"] == {"event": out.observation["record_kinds"]["event"]}
    assert out.observation["record_kinds_sentence"] == "This hunt read event logs only."
    indices = [i for _s, _i, body in sent for i in _index_terms(body)]
    assert indices and all("-events-" in i for i in indices), indices


async def test_alert_reads_only_the_declared_alert_indices(stack, sent) -> None:
    out, _audit = await _call(stack, "hunt_analyze", {**SPRAY, "record_kind": "alert", "source_id": SOURCE_SIEM,
                                                      "min_distinct": 2})
    assert out.status == "ok", out.error
    indices = [i for _s, _i, body in sent for i in _index_terms(body)]
    assert indices and all("-alerts-" in i for i in indices), indices
    assert set(out.observation["record_kinds"]) <= {"alert"}


async def test_undeclared_reads_only_sources_whose_feeds_declare_no_role(stack, sent) -> None:
    out, _audit = await _call(stack, "hunt_analyze", {**SPRAY, "record_kind": "undeclared", "all_sources": True})
    assert out.status == "ok", out.error
    assert {sid for sid, _i, _b in sent} == {"corpus-undeclared"}
    assert set(out.observation["record_kinds"]) <= {"undeclared"}


async def test_any_reads_every_kind_and_counts_each(stack, sent) -> None:
    out, _audit = await _call(stack, "hunt_analyze", {**SPRAY, "all_sources": True})
    assert out.status == "ok", out.error
    kinds = out.observation["record_kinds"]
    assert {"event", "alert", "undeclared"} <= set(kinds) and all(v > 0 for v in kinds.values())
    assert out.observation["record_kinds_sentence"].startswith("This hunt read ")


async def test_auto_falls_back_to_undeclared_records_and_explicit_event_is_a_gap(stack, sent) -> None:
    out, _audit = await _call(stack, "run_hunt", {"id": "hunt-auth-spray", "window": WINDOW,
                                                  "source_id": "corpus-undeclared"})
    assert out.observation["record_kinds_sentence"] == ht.FALLBACK_SENTENCE
    assert out.observation["outcome"] in ("validated", "invalidated")
    out, _audit = await _call(stack, "run_hunt", {"id": "hunt-auth-spray", "window": WINDOW,
                                                  "source_id": "corpus-undeclared", "record_kind": "event"})
    assert out.observation["outcome"] == "failed_no_data"
    assert out.observation["data_gaps"] == [{"source": "all sources", "fields": [], "gap": ht.NO_EVENT_SOURCE_GAP}]
    assert run_hunt_outcome(out.observation) == {"hunt_id": "hunt-auth-spray", "state": "failed_no_data"}


def test_the_review_leaves_alert_kinds_out_of_an_events_index() -> None:
    source = ht.HuntSource("s1", "Source one", "native", exclude_alert_kinds=True)
    assert source.must_not() == [{"terms": {"event.kind": ["alert", "signal"]}}]
    assert ht.HuntSource("s1", "Source one", "native").must_not() == []


# --------------------------------------------------------------------------- #
# Data gaps and not searchable sources (9.1 item 21)
# --------------------------------------------------------------------------- #
async def test_a_source_without_a_needed_field_is_a_gap_naming_it(stack, sent) -> None:
    out, _audit = await _call(stack, "run_hunt", {"id": "hunt-new-signin-source", "window": WINDOW,
                                                  "source_id": "corpus-edr"})
    assert out.observation["outcome"] == "failed_no_data"
    assert out.observation["data_gaps"] == [{"source": "Corpus EDR", "fields": ["source.ip"]}]
    assert sent == []


def _hour(hours_back: int) -> dict[str, str]:
    start = NOW - hours_back * 3_600_000
    return {"from": datetime.fromtimestamp(start / 1000, tz=timezone.utc).isoformat(),
            "to": datetime.fromtimestamp((start + 3_600_000) / 1000, tz=timezone.utc).isoformat()}


@pytest.mark.parametrize("hours_back", [30, 60, 100])
async def test_a_ring_that_cannot_answer_a_history_is_not_a_failed_read(stack, sent, hours_back: int) -> None:
    """Review HUNT1-R1: a push ring cannot answer ``first_seen``'s history. With the
    Elasticsearch source looking and finding no new pair, the hunt is invalidated (it was
    inconclusive); the ring is named as a gap and is not read."""
    from app.engine.hunt_primitives import RING_HISTORY_SENTENCE

    ask = {"id": "hunt-new-signin-source", "window": _hour(hours_back)}
    siem, _ = await _call(stack, "run_hunt", {**ask, "source_id": SOURCE_SIEM})
    assert siem.observation["outcome"] == "invalidated"
    every, _ = await _call(stack, "run_hunt", {**ask, "all_sources": True})
    obs = every.observation
    assert obs["outcome"] == "invalidated"
    assert [(q["candidates_total"], q["basis"]) for q in obs["queries"]] == [(0, "exact")]
    ring = next(s for s in obs["sources"] if s["mode"] == "ring")
    assert (ring["status"], ring["reason"]) == ("not_searchable", RING_HISTORY_SENTENCE)
    assert {"source": "Corpus cloud proxy", "fields": []} in obs["data_gaps"]
    assert all(sid != SOURCE_RING for sid, _i, _b in sent)


async def test_a_hunt_whose_only_source_is_a_ring_without_history_failed_for_no_data(stack, sent) -> None:
    """Review HUNT1-R1: on the ring alone the history hunt could not look at all."""
    from app.agents import chat_hunt as ch
    from app.models_hunts import HuntOutcome

    out, _ = await _call(stack, "run_hunt", {"id": "hunt-new-signin-source", "window": WINDOW,
                                             "source_id": SOURCE_RING})
    obs = out.observation
    assert obs["outcome"] == "failed_no_data"
    assert obs["data_gaps"] == [{"source": "Corpus cloud proxy", "fields": []}]
    assert run_hunt_outcome(obs) == {"hunt_id": "hunt-new-signin-source", "state": "failed_no_data"}
    # The callout names the ring, never "No source declares event logs."
    stated = HuntOutcome(state="failed_no_data", data_gaps=obs["data_gaps"])
    assert ch.state_sentence(stated) == "Could not look: Corpus cloud proxy holds none of the records the hunt reads."
    assert sent == []


async def test_a_source_that_did_not_answer_makes_hunt_analyze_at_least(stack, sent, monkeypatch) -> None:
    """Review HUNT1-R4: a target that failed is never an exact reading (as in run_hunt)."""
    async def reset(_index: str, _body: dict[str, Any]) -> Any:
        raise RuntimeError("connection reset")

    monkeypatch.setattr(stack.clients["corpus-undeclared"], "search_logs", reset)
    out, _ = await _call(stack, "hunt_analyze", {**SPRAY, "all_sources": True})
    obs = out.observation
    assert ("Corpus legacy store", "error") in [(s["name"], s["status"]) for s in obs["sources"]]
    assert obs["basis"] == "at_least" and out.basis is None
    assert out.summary.endswith("; at least (part of the data did not answer)")
    # A source that cannot answer a primitive did not look, so it leaves the basis exact.
    rare, _ = await _call(stack, "hunt_analyze", {"primitive": "rare", "field": "process.name", "window": WINDOW,
                                                  "source_id": SOURCE_RING})
    assert rare.ok is False or rare.observation.get("basis") != "at_least"


async def test_run_hunt_shows_the_native_query_of_every_query_findings_first(stack, sent) -> None:
    """Review HUNT1-R5: the query an outcome rests on always has its block. In
    hunt-web-tier-scan the finding is ``access``, its second query."""
    out, _ = await _call(stack, "run_hunt", {"id": "hunt-web-tier-scan", "window": WINDOW,
                                             "source_id": SOURCE_SIEM})
    queries = [a for a in out.artifacts if a.kind == "query"]
    assert [a.title for a in queries] == ["Query: access", "Query: ports", "ES|QL"]
    assert all(a.data.get("source_id") == SOURCE_SIEM for a in queries)
    access, ports = queries[0].data, queries[1].data
    assert 'event.outcome : "success"' in access["query"] and '"success"' not in ports["query"]
    # Ids stay unique and in order after the tables.
    ids = [a.id for a in out.artifacts]
    assert ids == [f"a{n}" for n in range(1, len(ids) + 1)]


def test_first_seen_is_built_with_the_sources_mapping_types() -> None:
    """Review HUNT1-R8: both tools build ``first_seen`` with the source's field types, so an
    address folds to its range only on a field mapped as ``ip``."""
    from app.agents.chat_tools import hunt as tool
    from app.connectors.entity_fields import FieldCap
    from app.hunts.library import hunt_by_id

    query = next(q for q in hunt_by_id("hunt-new-signin-source").queries if q.primitive == "first_seen")
    keyword = ht.HuntSource("s1", "S1", "native", caps={"source.ip": FieldCap(frozenset({"keyword"})),
                                                         "user.name": FieldCap(frozenset({"keyword"}))})
    typed = ht.HuntSource("s2", "S2", "native", caps={"source.ip": FieldCap(frozenset({"ip"}))})
    assert not tool._query_primitive(query, tool._Prepared(keyword)).folds("source.ip")
    assert tool._query_primitive(query, tool._Prepared(typed)).folds("source.ip")
    args = tool.HuntAnalyzeInput(primitive="first_seen", pair=["user.name", "source.ip"], pair_range="network")
    assert not tool._make_primitive(args, tool._Prepared(keyword)).folds("source.ip")
    assert tool._field_families(ht.HuntSource("r", "R", "ring"), ["source.ip"]) == {"source.ip": None}


async def test_run_hunt_counts_each_record_once_across_its_queries(stack, sent) -> None:
    """Review HUNT1-R6: the queries of one hunt read overlapping populations of one window,
    so the kinds are each source's widest population, never a sum over queries."""
    out, _ = await _call(stack, "run_hunt", {"id": "hunt-auth-spray", "window": WINDOW, "source_id": SOURCE_SIEM})
    obs = out.observation
    siem = next(s for s in obs["sources"] if s["name"] == "Corpus SIEM")
    assert obs["record_kinds"] == siem["record_kinds"]
    assert siem["events_in_window"] == sum(siem["record_kinds"].values())
    where = "event.category:authentication AND (event.outcome:failure OR event.outcome:success)"
    union, _ = await _call(stack, "hunt_analyze", {**SPRAY, "source_id": SOURCE_SIEM, "record_kind": "event",
                                                   "where": where})
    assert obs["record_kinds"] == union.observation["record_kinds"]


def test_opensearch_and_wazuh_are_not_hunted_with_the_d37_sentence(stack) -> None:
    from app.connectors.opensearch import OpenSearchConnector
    from app.connectors.wazuh import WazuhConnector

    client = stack.clients[SOURCE_SIEM]
    assert ht.is_elasticsearch(stack.connectors[SOURCE_SIEM])
    assert not ht.is_elasticsearch(OpenSearchConnector(client, connector_id="os"))
    assert not ht.is_elasticsearch(WazuhConnector(client, connector_id="wz"))
    assert ht.NOT_ELASTICSEARCH_CHAT == "Hunting reads Elasticsearch sources and push sources only in this version."


# --------------------------------------------------------------------------- #
# Audit, caps, grants, samples and taint (9.1 items 26 and 27)
# --------------------------------------------------------------------------- #
async def test_each_read_writes_a_pre_send_row_and_an_end_row_with_one_read_id(stack, sent) -> None:
    out, audit = await _call(stack, "hunt_analyze", {**SPRAY, "all_sources": True})
    assert out.status == "ok"
    rows = [c for c in audit.calls if c.get("action_type") == ActionType.ES_QUERY]
    pre = [r for r in rows if (r.get("tool_input") or {}).get("status") == "sent"]
    end = [r for r in rows if (r.get("tool_input") or {}).get("status") != "sent"]
    read_ids = [r["tool_input"]["read_id"] for r in pre]
    # Three sources hold source.ip and user.name (the EDR has no source.ip): three reads, the ring's too.
    assert len(pre) == len(end) == 3 and len(set(read_ids)) == 3
    assert {r["source_id"] for r in pre} == {"corpus-siem", "corpus-undeclared", "corpus-ring"}
    assert sorted(r["tool_input"]["read_id"] for r in end) == sorted(read_ids)
    assert all(re.fullmatch(r"c-[0-9a-f]{12}", rid) for rid in read_ids)
    assert all(r["tool_input"]["read_class"] == "chat" for r in pre)


async def test_a_failed_pre_send_write_sends_nothing(stack, sent) -> None:
    class FailingAudit(RecordingAudit):
        async def record(self, **kwargs: Any) -> None:
            if kwargs.get("action_type") == ActionType.ES_QUERY and (kwargs.get("tool_input") or {}).get(
                    "status") == "sent":
                raise RuntimeError("audit store down")
            await super().record(**kwargs)

    toolbox = build_toolbox(_ctx(stack, FailingAudit()))
    out = await toolbox.execute("hunt_analyze", {**SPRAY, "source_id": SOURCE_SIEM}, turn_id="t1", step=1,
                                ordinal=1, taint=TaintLedger(max_log_reads=40))
    assert sent == []
    assert out.observation is None or not out.observation.get("candidates")


async def test_the_reads_count_against_the_per_question_cap(stack, sent) -> None:
    out, audit = await _call(stack, "hunt_analyze", {**SPRAY, "all_sources": True},
                             ledger=TaintLedger(max_log_reads=1))
    assert out.status != "ok" and "limit of 1 log source reads" in (out.error or out.summary)
    assert sent == []
    assert not [c for c in audit.calls if (c.get("tool_input") or {}).get("status") == "sent"]


async def test_the_hunt_tools_need_sources_read(stack, sent) -> None:
    grants = frozenset(p for p in catalogue_grant_pairs() if p != ("sources", "read"))
    for tool, inp in (("hunt_analyze", SPRAY), ("run_hunt", {"id": "hunt-auth-spray"}), ("hunt_library", {})):
        out, _audit = await _call(stack, tool, inp, grants=grants)
        assert out.status != "ok", tool
    assert sent == []


async def test_at_most_five_sample_rows_reach_the_model(stack, sent) -> None:
    out, _audit = await _call(stack, "hunt_analyze", {"primitive": "sample", "window": WINDOW, "all_sources": True})
    assert out.status == "ok"
    assert 0 < len(out.observation.get("samples") or []) <= 5
    table = next(a for a in out.artifacts if a.kind == "table")
    assert table.provenance == "source" and len(table.data["rows"]) > 5


async def test_candidate_values_never_become_evidence_for_a_lookup(stack, sent) -> None:
    ledger = TaintLedger(max_log_reads=40)
    out, _audit = await _call(stack, "hunt_analyze", {**SPRAY, "source_id": SOURCE_SIEM}, ledger=ledger)
    values = [c.get("source.ip") for c in out.observation["candidates"] if c.get("source.ip")]
    assert values
    ledger.observe(out.artifacts)
    for artifact in out.artifacts:
        if artifact.kind in ("table", "categories"):
            assert artifact.provenance == "source"
    assert not any(ledger.permits(v) for v in values)


# --------------------------------------------------------------------------- #
# Source scan (9.1 item 24)
# --------------------------------------------------------------------------- #
def test_no_hunt_module_calls_the_client_directly() -> None:
    root = Path(__file__).resolve().parents[1] / "app"
    files = [*root.glob("engine/hunt_*.py"), root / "agents" / "chat_tools" / "hunt.py", *root.glob("hunts/*.py")]
    assert len(files) >= 7
    for path in files:
        text = path.read_text("utf-8")
        assert not re.search(r"\.search_logs\(|aggregate_composite\(", text), path.name
    reader = (root / "engine" / "hunt_reader.py").read_text("utf-8")
    assert "_send_logs(" in reader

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

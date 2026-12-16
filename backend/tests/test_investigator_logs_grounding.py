"""Round 20 (LOGS-D1, LOGS-D10, SPEC 4.6 and 4.12): evidence references on a finding.

Part 1 step A holds the model and storage halves (G2 and G4): ``event_refs`` (at most 20),
``queries`` (at most 4) and ``read_refs`` (at most 10) keep their first valid entries and never
reject, so a stored case always loads; the cases mapping extension adds the three fields to an
upgraded template and index, and ``queries`` is left out of a stored case when the extension was
not proven, while the references stay. The grounding itself (G1, G3, G6, G7) is step B.
"""

from __future__ import annotations

import json

from app.constants import EntityType, SourceSurface
from app.es import indices as indices_mod
from app.es.fake import InMemoryESClient
from app.es.indices import CASES_INDEX, CASES_MAPPING, bootstrap_indices, index_template_body
from app.models import (
    EVIDENCE_EVENT_REFS_MAX,
    EVIDENCE_QUERIES_MAX,
    EVIDENCE_READ_REFS_MAX,
    Case,
    Entity,
    EvidenceItem,
)
from app.stores.cases import CaseStore


def _ref(i: int, **extra) -> dict:
    return {"source_id": "es-main", "index": "logs-1", "id": f"e{i}", **extra}


# --------------------------------------------------------------------------- #
# G2: bounded, truncating, never rejecting
# --------------------------------------------------------------------------- #
def test_the_three_lists_keep_their_first_valid_entries() -> None:
    item = EvidenceItem(
        summary="seen",
        event_refs=[_ref(i) for i in range(30)],
        queries=[{"source_id": "s", "query": f"q{i}"} for i in range(9)],
        read_refs=[f"R{i}" for i in range(1, 30)],
    )
    assert len(item.event_refs) == EVIDENCE_EVENT_REFS_MAX == 20
    assert [r.id for r in item.event_refs[:2]] == ["e0", "e1"]
    assert len(item.queries) == EVIDENCE_QUERIES_MAX == 4
    assert item.read_refs == [f"R{i}" for i in range(1, 11)] and EVIDENCE_READ_REFS_MAX == 10


def test_malformed_entries_are_dropped_never_rejected() -> None:
    item = EvidenceItem.model_validate({
        "summary": "seen",
        "event_refs": [{"id": ""}, "junk", _ref(1, cited="read", read_ref="R2"), {"source_id": "x"}],
        "queries": [{"language": "sql"}, {"query": "a : 1"}],
        "read_refs": ["R0", "R1", "R1", "R100", "r2", 3, "R2.1", "R99"],
    })
    assert [(r.id, r.cited, r.read_ref) for r in item.event_refs] == [("e1", "read", "R2")]
    assert [q.query for q in item.queries] == ["a : 1"]
    assert item.read_refs == ["R1", "R99"]


def test_a_legacy_and_an_oversize_stored_finding_load() -> None:
    legacy = EvidenceItem.model_validate({"summary": "old", "event_ids": ["a"], "query": "x"})
    assert legacy.event_refs == [] and legacy.queries == [] and legacy.read_refs == []
    oversize = EvidenceItem.model_validate({"summary": "big", "event_refs": "not a list",
                                            "queries": None, "read_refs": {"R1": 1}})
    assert oversize.event_refs == [] and oversize.queries == [] and oversize.read_refs == []
    dumped = EvidenceItem(summary="s", event_refs=[_ref(1)]).model_dump(mode="json")
    assert dumped["event_refs"][0] == {"source_id": "es-main", "index": "logs-1", "id": "e1",
                                       "cited": "member", "read_ref": None}


# --------------------------------------------------------------------------- #
# G4: the cases mapping extension
# --------------------------------------------------------------------------- #
def _evidence_props(mapping: dict) -> dict:
    return mapping["properties"]["evidence"]["properties"]


def test_the_cases_mapping_holds_the_three_fields() -> None:
    props = _evidence_props(CASES_MAPPING)
    assert props["event_refs"]["properties"]["id"] == {"type": "keyword"}
    assert props["read_refs"] == {"type": "keyword"}
    assert props["queries"] == {"type": "object", "enabled": False}


def test_the_mapping_golden_holds_the_three_fields() -> None:
    from pathlib import Path

    golden = Path(__file__).resolve().parents[2] / "deploy" / "mappings" / "tlsoc-agent-cases.template.json"
    body = json.loads(golden.read_text())
    mappings = body.get("template", body).get("mappings", body.get("mappings", {}))
    props = _evidence_props(mappings)
    assert set(("event_refs", "read_refs", "queries")) <= set(props)


def _case_with_refs(case_id: str) -> Case:
    return Case(case_id=case_id, cluster_signature=f"sig-{case_id}", source_surface=SourceSurface.INVESTIGATE,
                entity=Entity(type=EntityType.IP, value="203.0.113.7"), evidence=[EvidenceItem(
        summary="seen", event_ids=["e1"], event_refs=[_ref(1)], read_refs=["R1"],
        queries=[{"source_id": "es-main", "query": 'source.ip : "203.0.113.7"'}],
    )])


async def test_an_upgraded_template_and_index_gain_the_fields() -> None:
    es = InMemoryESClient()
    old = json.loads(json.dumps(CASES_MAPPING))
    evidence = _evidence_props(old)
    for key in ("event_refs", "read_refs", "queries"):
        evidence.pop(key)
    await es.put_index_template(f"{CASES_INDEX}-template", index_template_body(CASES_INDEX, old))
    await es.create_index(f"{CASES_INDEX}-000001", {"aliases": {CASES_INDEX: {"is_write_index": True}},
                                                    "mappings": old})
    await bootstrap_indices(es)
    template = await es.get_index_template(f"{CASES_INDEX}-template")
    props = _evidence_props(template["template"]["mappings"])
    assert props["queries"] == {"type": "object", "enabled": False}
    assert "event_refs" in props and "read_refs" in props
    assert indices_mod.cases_evidence_queries_storable(es) is True
    store = CaseStore(es)
    await store.save(_case_with_refs("case-refs"))
    back = await store.get("case-refs")
    assert back.evidence[0].queries[0].query.startswith("source.ip")
    assert back.evidence[0].event_refs[0].id == "e1" and back.evidence[0].read_refs == ["R1"]


async def test_queries_are_left_out_when_the_extension_was_not_proven() -> None:
    class _NoMappingES(InMemoryESClient):
        async def get_index_mapping(self, index):
            raise NotImplementedError("no mapping API")

    es = _NoMappingES()
    await es.put_index_template(f"{CASES_INDEX}-template", index_template_body(CASES_INDEX, CASES_MAPPING))
    await es.create_index(f"{CASES_INDEX}-000001", {"aliases": {CASES_INDEX: {"is_write_index": True}}})
    await bootstrap_indices(es)
    assert indices_mod.cases_evidence_queries_storable(es) is False
    store = CaseStore(es)
    await store.save(_case_with_refs("case-no-queries"))
    back = await store.get("case-no-queries")
    assert back.evidence[0].queries == []
    # The references are keywords and always stay.
    assert back.evidence[0].event_refs[0].id == "e1" and back.evidence[0].read_refs == ["R1"]

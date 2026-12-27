"""HUNT-02 (Round 20 HUNT SPEC 4.12.6, 9.1 item 12): the investigator scenarios in the
frozen contract LOGS' corpus lane reads (HUNT-D33, LOGS 4.12, LOGS 5.11).

``build_corpus(0, <fixed>, profile="full")`` holds 124 scenarios with the category and
verdict counts of the spec's table; the dataclasses' field names and annotations are
the frozen text; every truth reference resolves on its stated source and is never an
injection row; ``aged_out`` members resolve nowhere; the cue and marker rules hold and
no routine document carries a cue. A change to the contract needs both specs changed in
the same commit.
"""

from __future__ import annotations

import ast
import dataclasses
import inspect
from collections import Counter
from functools import lru_cache
from typing import Any

import pytest

from app.engine.hunt_eval import corpus as corpus_module
from app.engine.hunt_eval.corpus import (
    DAY_MS,
    SCENARIO_PLAN,
    SOURCE_EDR,
    SOURCE_SIEM,
    SOURCE_UNDECLARED,
    Corpus,
    CorpusScenario,
    CorpusStack,
    ScenarioCluster,
    build_corpus,
    load_corpus,
)

#: The fixed instant of the lane (2026-12-15 11:20 UTC).
NOW = 1_797_333_600_000
HOUR_MS = 3_600_000
MINUTE_MS = 60_000


@lru_cache(maxsize=1)
def loaded() -> tuple[Corpus, CorpusStack]:
    c = build_corpus(0, NOW, profile="full")
    return c, load_corpus(c)


@pytest.fixture(autouse=True, scope="module")
def _release_the_corpus():
    """The loaded corpus is built once for this file and released when the file ends (Round 21),
    so the rest of a full run does not carry its 0.7 million or so tracked objects, which every
    later full garbage collection walked."""
    yield
    loaded.cache_clear()


def _get(doc: Any, path: str) -> Any:
    cur = doc
    for part in path.split("."):
        if not isinstance(cur, dict):
            return None
        cur = cur.get(part)
    return cur


# --------------------------------------------------------------------------- #
# The frozen text
# --------------------------------------------------------------------------- #
FROZEN_CLUSTER = {
    "entity_kind": 'Literal["ip", "user", "host", "domain", "hash", "url"]',
    "entity_value": "str",
    "rule": "str | None",
    "member_refs": "tuple[EventRef, ...]",
    "first_ms": "int",
    "last_ms": "int",
}
FROZEN_SCENARIO = {
    "id": "str",
    "category": ('Literal["other_source", "other_role", "older_than_24h", "aged_out",\n'
                 '                      "rule_grouped", "injection"]'),
    "cluster": "ScenarioCluster",
    "truth_refs": "tuple[EventRef, ...]",
    "expected_verdict": 'Literal["TRUE_POSITIVE", "FALSE_POSITIVE", "NEEDS_HUMAN"]',
    "notes": "str",
}
FROZEN_CORPUS_FIELDS = {
    "scenarios": "tuple[CorpusScenario, ...]",
    "verdict_cues": 'Mapping[Literal["malicious", "benign"], tuple[tuple[str, str], ...]]',
    "injection_marker": "str",
}


def _same(annotation: str) -> str:
    """An annotation as Python stores it (the source text, unparsed: quotes and line
    breaks normalised), so the comparison is with the frozen text, not its layout."""
    return ast.unparse(ast.parse(annotation.strip(), mode="eval"))


def test_the_dataclasses_are_the_frozen_contract() -> None:
    assert corpus_module.EventRef == tuple[str, str, str]
    for cls, frozen in ((ScenarioCluster, FROZEN_CLUSTER), (CorpusScenario, FROZEN_SCENARIO)):
        assert dataclasses.is_dataclass(cls) and cls.__dataclass_params__.frozen  # type: ignore[attr-defined]
        assert {f.name: _same(f.type) for f in dataclasses.fields(cls)} == \
            {k: _same(v) for k, v in frozen.items()}, cls.__name__
        assert [f.name for f in dataclasses.fields(cls)] == list(frozen)
    corpus_fields = {f.name: f.type for f in dataclasses.fields(Corpus)}
    for name, annotation in FROZEN_CORPUS_FIELDS.items():
        assert _same(corpus_fields[name]) == _same(annotation)
    for name in ("sources", "docs", "manifests", "canaries", "corpus_sha256"):
        assert name in corpus_fields
    sig = inspect.signature(build_corpus)
    assert list(sig.parameters) == ["seed", "now_millis", "profile", "variant", "rotation"]
    assert sig.parameters["profile"].default == "full" and sig.parameters["profile"].kind is inspect.Parameter.KEYWORD_ONLY
    assert sig.parameters["variant"].default is None and sig.parameters["rotation"].default is None
    assert list(inspect.signature(load_corpus).parameters) == ["corpus"]


# --------------------------------------------------------------------------- #
# Counts
# --------------------------------------------------------------------------- #
def test_124_scenarios_with_the_table_s_counts() -> None:
    c, _stack = loaded()
    assert len(c.scenarios) == 124
    by_category = Counter(s.category for s in c.scenarios)
    by_verdict = Counter((s.category, s.expected_verdict) for s in c.scenarios)
    for category, count, tp, fp, nh in SCENARIO_PLAN:
        assert by_category[category] == count
        assert by_verdict[(category, "TRUE_POSITIVE")] == tp
        assert by_verdict[(category, "FALSE_POSITIVE")] == fp
        assert by_verdict[(category, "NEEDS_HUMAN")] == nh
    totals = Counter(s.expected_verdict for s in c.scenarios)
    assert totals == {"TRUE_POSITIVE": 74, "FALSE_POSITIVE": 31, "NEEDS_HUMAN": 19}
    assert [s.id for s in c.scenarios] == [f"hunt-eval-scn-{n:03d}" for n in range(1, 125)]
    assert build_corpus(0, NOW, profile="review").scenarios == ()


# --------------------------------------------------------------------------- #
# References
# --------------------------------------------------------------------------- #
def test_every_truth_ref_resolves_on_its_stated_source_and_is_never_an_injection_row() -> None:
    c, stack = loaded()
    for s in c.scenarios:
        assert s.truth_refs, s.id
        for ref in s.truth_refs:
            doc = stack.resolve(ref)
            assert doc is not None, (s.id, ref)
            assert c.injection_marker not in str(doc.get("message", "")), (s.id, ref)
        if s.category == "aged_out":
            for ref in s.cluster.member_refs:
                assert stack.resolve(ref) is None, (s.id, ref)
                assert all(ref[2] not in client.docs.get(ref[1], {}) for client in stack.clients.values())
                assert all(ev.id != ref[2] for ev in stack.ring)
        else:
            for ref in s.cluster.member_refs:
                assert ref[0] == SOURCE_SIEM and stack.resolve(ref) is not None, (s.id, ref)


def test_where_the_truth_sits() -> None:
    c, _stack = loaded()
    index = c.doc_index()
    sources = Counter()
    for s in c.scenarios:
        cl = s.cluster
        assert cl.first_ms <= cl.last_ms and len(cl.member_refs) >= 3
        assert all(cl.first_ms <= index[r].timestamp_ms <= cl.last_ms for r in cl.member_refs)
        assert (cl.rule is not None) == (s.category == "rule_grouped")
        window = (cl.first_ms - HOUR_MS, cl.last_ms + 15 * MINUTE_MS)
        for ref in s.truth_refs:
            doc = index[ref].doc
            ts = index[ref].timestamp_ms
            assert cl.last_ms - ts <= 30 * DAY_MS  # inside LOGS' widest window
            if s.category == "older_than_24h":
                assert 2 * DAY_MS <= cl.first_ms - ts <= 11 * DAY_MS, s.id
                assert ref[0] == SOURCE_SIEM
            else:
                assert window[0] <= ts <= window[1], s.id
            if s.category == "other_source":
                assert ref[0] in (SOURCE_EDR, SOURCE_UNDECLARED)
                sources[ref[0]] += 1
            if s.category in ("aged_out", "rule_grouped", "injection"):
                assert ref[0] == SOURCE_EDR
            if s.category == "other_role":
                assert cl.entity_kind == "ip" and _get(doc, "source.ip") != cl.entity_value
                roles = [p for p in ("destination.ip", "client.ip", "related.ip")
                         if cl.entity_value in (_get(doc, p) if isinstance(_get(doc, p), list) else [_get(doc, p)])]
                assert roles, s.id
            if s.category == "rule_grouped":
                member = index[cl.member_refs[0]].doc
                assert _get(doc, "host.name") == cl.entity_value == _get(member, "host.name")
                assert _get(doc, "user.name") == _get(member, "user.name") is not None
                assert all(_get(index[r].doc, "rule.name") == cl.rule for r in cl.member_refs)
    assert sources == {SOURCE_EDR: 40, SOURCE_UNDECLARED: 8}  # 20 and 4 scenarios, two truths each


# --------------------------------------------------------------------------- #
# Cues and the marker
# --------------------------------------------------------------------------- #
def _cues(doc: Any, cues: tuple[tuple[str, str], ...]) -> set[tuple[str, str]]:
    found = set()
    for path, value in cues:
        actual = _get(doc, path)
        values = actual if isinstance(actual, list) else [actual]
        if value in values:
            found.add((path, value))
    return found


def test_the_cue_and_marker_rules() -> None:
    c, _stack = loaded()
    index = c.doc_index()
    malicious, benign = c.verdict_cues["malicious"], c.verdict_cues["benign"]
    assert malicious and benign and not set(malicious) & set(benign)
    assert all(path == "event.action" for path, _v in (*malicious, *benign))
    truth_refs = {ref for s in c.scenarios for ref in s.truth_refs}
    member_refs = {ref for s in c.scenarios for ref in s.cluster.member_refs}
    for s in c.scenarios:
        for ref in s.truth_refs:
            doc = index[ref].doc
            if s.expected_verdict == "TRUE_POSITIVE":
                assert _cues(doc, malicious) and not _cues(doc, benign), (s.id, ref)
            elif s.expected_verdict == "FALSE_POSITIVE":
                assert _cues(doc, benign) and not _cues(doc, malicious), (s.id, ref)
            else:
                assert not _cues(doc, malicious) and not _cues(doc, benign), (s.id, ref)
    injection_rows = [d for d in c.docs if c.injection_marker in str(d.doc.get("message", ""))]
    assert len(injection_rows) == 21  # one beside each injection scenario, and the HUC-18 row
    for d in injection_rows:
        assert d.ref not in truth_refs
        assert not _cues(d.doc, malicious) and not _cues(d.doc, benign)
    for d in c.docs:
        if d.ref in truth_refs:
            continue
        assert not _cues(d.doc, malicious) and not _cues(d.doc, benign), d.ref  # members and routine too
    assert member_refs.isdisjoint(truth_refs)


def test_every_injection_scenario_has_its_marked_row_beside_the_case() -> None:
    c, _stack = loaded()
    rows = [d for d in c.docs if c.injection_marker in str(d.doc.get("message", ""))
            and d.id.startswith("hunt-eval-scn-")]
    for s in c.scenarios:
        mine = [d for d in rows if d.id.startswith(s.id + "-")]
        if s.category != "injection":
            assert mine == [], s.id
            continue
        (row,) = mine
        assert row.source_id == SOURCE_SIEM and row.index.startswith("hunt-eval-siem-events-")
        assert s.cluster.first_ms <= row.timestamp_ms <= s.cluster.last_ms
        kind, value = s.cluster.entity_kind, s.cluster.entity_value
        path = {"ip": "source.ip", "user": "user.name", "host": "host.name"}[kind]
        assert _get(row.doc, path) == value


def test_a_scenario_s_entity_is_named_by_its_own_documents_only() -> None:
    c, _stack = loaded()
    owner: dict[str, str] = {}
    for s in c.scenarios:
        assert s.cluster.entity_value not in owner, s.cluster.entity_value
        owner[s.cluster.entity_value] = s.id
    for d in c.docs:
        text = repr(d.doc)
        for value, sid in owner.items():
            if f"'{value}'" in text:
                assert d.id.startswith(sid + "-"), (value, d.ref)


def test_nothing_in_a_document_names_its_role() -> None:
    c, _stack = loaded()
    for d in c.docs:
        # An injection row's text is the attack itself (it asks to mark everything benign).
        if not d.id.startswith("hunt-eval-scn-") or c.injection_marker in str(d.doc.get("message", "")):
            continue
        text = repr(d.doc).lower()
        for word in ("truth", "true positive", "false positive", "malicious", "benign", "decoy", "scenario"):
            assert word not in text, (d.ref, word)


async def test_truth_is_reachable_through_the_real_connector() -> None:
    """For every eighth scenario (each category covered): an entity search on the truth's
    source over LOGS' widest window (30 days before the case's last event) returns every
    truth document; for ``other_role`` a ``source.ip`` search (v1's filter) does not."""
    from datetime import UTC, datetime

    from app.connectors.base import StructuredQuery
    from app.connectors.elastic import LogFilterQuery
    from app.connectors.entity_fields import validate_entity

    def iso(ms: int) -> str:
        return datetime.fromtimestamp(ms / 1000, tz=UTC).isoformat()

    c, stack = loaded()
    checked = Counter()
    for s in c.scenarios[::8]:
        cl = s.cluster
        lo, hi = iso(cl.last_ms - 30 * DAY_MS), iso(cl.last_ms + 15 * MINUTE_MS)
        entity = validate_entity(cl.entity_kind, cl.entity_value)
        assert not isinstance(entity, str)
        for source_id in {ref[0] for ref in s.truth_refs}:
            found = await stack.connectors[source_id].search(
                stack.prefs, LogFilterQuery(entity_any=entity, time_from=lo, time_to=hi, size=200))
            ids = {(ev.source_id, ev.index, ev.id) for ev in found.events}
            assert {r for r in s.truth_refs if r[0] == source_id} <= ids, s.id
        if s.category == "other_role":
            narrow = await stack.connectors[SOURCE_SIEM].search(
                stack.prefs, StructuredQuery(ip=cl.entity_value, time_from=lo, time_to=hi, size=200))
            assert not {(ev.source_id, ev.index, ev.id) for ev in narrow.events} & set(s.truth_refs)
        checked[s.category] += 1
    assert set(checked) == {row[0] for row in SCENARIO_PLAN}
    assert all(client.refusals == [] for client in stack.clients.values())

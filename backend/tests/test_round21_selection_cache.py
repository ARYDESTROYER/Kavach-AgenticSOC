"""SIGNOFF I13 (RBS D-20): what the selection code computes once per runbook, and how it stays
right.

The work that depends only on a runbook (its compiled Applies when, its rule ids, techniques,
priority factor and document) is built once per definition object in a bounded cache keyed by
the object, re-built when a value it read changes (a field assigned, or a list edited in place:
the cache compares by value), shared with a later definition that holds the same values (a
catalogue decoded again), and dropped with its definition. Rules decides each runbook from the
compiled form and evaluates in full only the runbooks that match.
``tests/test_round21_selection_identity.py`` holds every output to the code at ``08248fa4``;
these tests hold the mechanisms.
"""

from __future__ import annotations

import gc
import importlib.util
import sys
import threading
from pathlib import Path
from typing import Any

import pytest
from pydantic import BaseModel

sys.path.insert(0, str(Path(__file__).resolve().parent))

import runbook_selection_digest as digest  # noqa: E402
import test_round21_selection_perf as perf  # noqa: E402

from app.config import RunbookSelectionConfig  # noqa: E402
from app.engine import runbook_match as RM  # noqa: E402
from app.engine import runbook_select as RS  # noqa: E402
from app.engine.runbook_match import CaseFacts, MatchableRunbook  # noqa: E402
from app.models import AppliesWhen, RunbookDefinition, RunbookStep  # noqa: E402

REPO = Path(__file__).resolve().parents[2]


def _definition(rid: str = "acme-x", **applies: Any) -> RunbookDefinition:
    return RunbookDefinition(
        id=rid, title="Acme VPN spray", summary="Password spray against the VPN.",
        applies_when=AppliesWhen(**applies), priority=50, phases=["triage"],
        steps=[RunbookStep(id="s1", phase="triage", title="Look", kind="check")],
    )


def _item(definition: RunbookDefinition) -> MatchableRunbook:
    return MatchableRunbook(id=definition.id, version=1, definition=definition, origin="operator",
                            published_at="2026-12-01T00:00:00Z")


def test_rules_evaluates_in_full_only_the_runbooks_that_match(
        monkeypatch: pytest.MonkeyPatch) -> None:
    """Rules builds an explanation (``evaluate``) only for the runbooks that match; every other
    runbook is decided on its compiled criteria. Before I13 it evaluated all 212 runbooks of the
    CI catalogue in full on every case, matching or not."""
    entries = perf._catalogue()  # noqa: SLF001
    calls: list[str] = []
    real = RM.evaluate

    def counting(facts: Any, definition: Any) -> Any:
        calls.append(definition.id)
        return real(facts, definition)

    monkeypatch.setattr(RM, "evaluate", counting)
    for item in perf._inputs(30):  # noqa: SLF001
        calls.clear()
        result = RM.match(item.facts, entries)
        assert len(calls) == len(result.candidates)
        assert len(calls) < len(entries)


def test_compiled_criteria_built_once_per_definition() -> None:
    definition = _definition(rule_ids=["acme_vpn_fail"], entity_types=["ip"])
    RM._CRITERIA_CACHE.clear()  # noqa: SLF001 - from cold, so the one build is this definition's
    before = RM._CRITERIA_CACHE.builds  # noqa: SLF001
    first = RM.compiled_criteria(definition)
    facts = CaseFacts(rule_values=("acme_vpn_fail",), entity_types=frozenset({"ip"}))
    for _ in range(5):
        assert RM.match(facts, [_item(definition)]).winner is not None
    assert RM.compiled_criteria(definition) is first
    assert RM._CRITERIA_CACHE.builds == before + 1  # noqa: SLF001
    assert first.names == ("rule_ids", "entity_types")


def test_a_reassigned_field_is_read_again() -> None:
    """A definition whose field is assigned a new value is compiled again, so the match and the
    scores read the new value, exactly as a fresh copy of the definition does."""
    definition = _definition(rule_ids=["acme_vpn_fail"])
    facts = CaseFacts(rule_values=("other_rule",))
    assert RM.match(facts, [_item(definition)]).winner is None
    definition.applies_when = AppliesWhen(rule_ids=["other_rule"])
    assert RM.match(facts, [_item(definition)]).winner is not None
    definition.applies_when.rule_ids = ["third_rule"]
    assert RM.match(facts, [_item(definition)]).winner is None
    inputs = RS.SelectionInput(facts=CaseFacts(rule_values=("third_rule",)))
    context = RS.SelectionContext(config=RunbookSelectionConfig(), method="scored")
    before = RS.select(inputs, [_item(definition)], context).record.score
    definition.priority = 90
    after = RS.select(inputs, [_item(definition)], context).record.score
    fresh = RS.select(inputs, [_item(definition.model_copy(deep=True))], context).record.score
    assert after == fresh and after != before


#: The case the in-place edits are read against: each edit below turns a miss into a match, or
#: moves a score, on it.
_EDIT_INPUT = RS.SelectionInput(
    facts=CaseFacts(rule_values=("acme_vpn_lock",), entity_types=frozenset({"ip", "user"}),
                    severity="high", source_ids=("src-a",), source_types=("splunk",),
                    verdict="FALSE_POSITIVE", status="needs_human", tags=("VPN",),
                    event_count=10, mitre=("T1110.003",)),
    source_techniques=("T1110.003",), operator_descriptions=("password spray lockout",))

#: ``(name, Applies when of the runbook, the edit made in place)`` (PERF-V2).
_IN_PLACE_EDITS: tuple[tuple[str, dict[str, Any], Any], ...] = (
    ("rule ids, appended", {"rule_ids": ["acme_vpn_fail"]},
     lambda d: d.applies_when.rule_ids.append("acme_vpn_lock")),
    ("rule ids, one item replaced", {"rule_ids": ["acme_vpn_fail"]},
     lambda d: d.applies_when.rule_ids.__setitem__(0, "acme_vpn_lock")),
    ("rule ids, emptied", {"rule_ids": ["acme_vpn_lock"], "entity_types": ["ip"]},
     lambda d: d.applies_when.rule_ids.clear()),
    ("techniques", {"mitre": ["T1059"]}, lambda d: d.applies_when.mitre.append("T1110")),
    ("entity types", {"entity_types": ["host"]},
     lambda d: d.applies_when.entity_types.append("user")),
    ("sources", {"entity_types": ["ip"], "sources": ["src-b"]},
     lambda d: d.applies_when.sources.append("type:splunk")),
    ("verdicts", {"entity_types": ["ip"], "verdicts": ["TRUE_POSITIVE"]},
     lambda d: d.applies_when.verdicts.append("FALSE_POSITIVE")),
    ("statuses", {"entity_types": ["ip"], "statuses": ["closed"]},
     lambda d: d.applies_when.statuses.append("needs_human")),
    ("tags", {"entity_types": ["ip"], "any_tags": ["noise"]},
     lambda d: d.applies_when.any_tags.append("vpn")),
    ("header techniques", {"entity_types": ["ip"]}, lambda d: d.mitre.append("T1110.003")),
    ("retrieval queries", {"entity_types": ["ip"]},
     lambda d: d.retrieval_queries.append("password spray lockout")),
)


def _outputs(engine: Any, definition: RunbookDefinition) -> Any:
    """Every output of Rules' match and of every method on ``_EDIT_INPUT`` over a catalogue of
    ``definition`` and one other runbook, encoded as the pinned digest encodes them."""
    other = _definition("acme-y", rule_ids=["acme_other"], entity_types=["ip"])
    catalogue = [_item(definition), _item(other)]
    context = RS.SelectionContext(config=RunbookSelectionConfig())
    return (digest._match_result(RM.match(_EDIT_INPUT.facts, catalogue)),  # noqa: SLF001
            {method: digest._selection(engine, selection)  # noqa: SLF001
             for method, selection in RS.select_all(_EDIT_INPUT, catalogue, context).items()})


@pytest.mark.parametrize("name, applies, edit", _IN_PLACE_EDITS,
                         ids=[name for name, _a, _e in _IN_PLACE_EDITS])
def test_a_list_edited_in_place_is_read_again(name: str, applies: dict[str, Any],
                                             edit: Any) -> None:
    """PERF-V2. A list a compiled form was read from, edited in place after it was compiled
    (appended to, an item replaced, emptied), is read again: the match and every method read the
    edited definition exactly as a fresh copy of it, as they did before I13. The cache keeps a
    copy of every list it read and compares the live list with it by value, not by identity."""
    engine = digest.current_engine()
    definition = _definition(**applies)
    before = _outputs(engine, definition)  # compiles and caches the definition as it stands
    edit(definition)
    fresh = _outputs(engine, definition.model_copy(deep=True))
    assert fresh != before, f"the edit to {name} must change an output"
    assert _outputs(engine, definition) == fresh


@pytest.mark.parametrize("name, applies, edit", _IN_PLACE_EDITS,
                         ids=[name for name, _a, _e in _IN_PLACE_EDITS])
def test_rules_alone_reads_an_edit_made_after_selection_compiled(name: str, applies: dict[str, Any],
                                                                 edit: Any) -> None:
    """SIGNOFF I22. The selection cache takes a runbook's compiled Applies when by its content,
    with no entry of its own for the definition, so Rules alone, asked only after an edit made
    in place, reads the edit as a fresh copy of the definition does (every list of Applies when,
    the header techniques and the retrieval queries)."""
    definition = _definition(**applies)
    other = _definition("acme-y", rule_ids=["acme_other"], entity_types=["ip"])
    catalogue = [_item(definition), _item(other)]
    RS.select_all(_EDIT_INPUT, catalogue, RS.SelectionContext(config=RunbookSelectionConfig()))
    edit(definition)
    copy = [_item(definition.model_copy(deep=True)), _item(other)]
    rules = RS.SelectionContext(config=RunbookSelectionConfig(), method="rules")
    engine = digest.current_engine()
    assert digest._match_result(RM.match(_EDIT_INPUT.facts, catalogue)) == \
        digest._match_result(RM.match(_EDIT_INPUT.facts, copy))  # noqa: SLF001
    assert digest._selection(engine, RS.select(_EDIT_INPUT, catalogue, rules)) == \
        digest._selection(engine, RS.select(_EDIT_INPUT, copy, rules))  # noqa: SLF001


def _reloaded(entries: Any) -> tuple[MatchableRunbook, ...]:
    """``entries`` decoded again: new definition objects with the same content."""
    return tuple(MatchableRunbook(id=e.id, version=e.version,
                                  definition=e.definition.model_copy(deep=True),
                                  origin=e.origin, published_at=e.published_at) for e in entries)


def test_a_reloaded_catalogue_is_not_compiled_again() -> None:
    """PERF-V1. A catalogue decoded again (new definition objects with the same content: the
    first read after a library write, the Demo overlay's copies of the built-ins, a replay cell)
    is served the compiled forms its content already has, as the content-keyed document cache
    served the documents before I13: nothing is compiled again and every output is the same. A
    runbook whose content changed is compiled again, and only the part that reads the change.
    It starts from empty caches, as its sibling tests do (PERF2-V1, SIGNOFF I21): a content
    table that earlier tests left nearly full would be emptied while the catalogue is first
    compiled, and the copy would then be compiled again."""
    RM._CRITERIA_CACHE.clear()  # noqa: SLF001 - both tables: the entries and the contents
    RS._SELECTION_CACHE.clear()  # noqa: SLF001
    engine = digest.current_engine()
    entries = perf._catalogue()  # noqa: SLF001
    items = perf._inputs(6)  # noqa: SLF001
    context = RS.SelectionContext(config=RunbookSelectionConfig())

    def run(catalogue: Any) -> list[Any]:
        return [{m: digest._selection(engine, s)  # noqa: SLF001
                 for m, s in RS.select_all(item, catalogue, context).items()} for item in items]

    first = run(entries)
    builds = (RM._CRITERIA_CACHE.builds, RS._SELECTION_CACHE.builds)  # noqa: SLF001
    assert run(_reloaded(entries)) == first
    assert (RM._CRITERIA_CACHE.builds, RS._SELECTION_CACHE.builds) == builds  # noqa: SLF001
    edited = list(_reloaded(entries))
    edited[20].definition.title = "Acme mailbox forwarding rule"
    run(edited)
    assert RM._CRITERIA_CACHE.builds == builds[0]  # noqa: SLF001 - Applies when is unchanged
    assert RS._SELECTION_CACHE.builds == builds[1] + 1  # noqa: SLF001


def _new_content(entries: Any, marker: str) -> tuple[MatchableRunbook, ...]:
    """``entries`` decoded again with content no runbook has had: a rule id that names no case
    added to every Applies when and ``marker`` to every summary."""
    out = []
    for e in entries:
        definition = e.definition.model_copy(deep=True)
        definition.applies_when.rule_ids.append(f"never_{marker}")
        definition.summary = f"{definition.summary} {marker}"
        out.append(MatchableRunbook(id=e.id, version=e.version, definition=definition,
                                    origin=e.origin, published_at=e.published_at))
    return tuple(out)


def _summaries(tag: str, n: int) -> list[RunbookDefinition]:
    """``n`` definitions alike but for their summaries, each new to the process."""
    base = _definition("acme-ring", rule_ids=["acme_ring"])
    out = []
    for i in range(n):
        definition = base.model_copy(deep=True)
        definition.summary = f"Password spray, {tag} {i}."
        out.append(definition)
    return out


def test_a_full_selection_content_table_drops_only_its_oldest_content() -> None:
    """SIGNOFF I22 (PERF3-V1). A full selection content table drops the content it filed longest
    ago for each new one, so the newest contents stay: a catalogue decoded again from any of the
    last thousand compiles nothing. Emptied whole when full (as at ``fcefb16b``), the table kept
    only what came after the last emptying."""
    bound = RM.DEFINITION_CONTENT_MAX
    RM._CRITERIA_CACHE.clear()  # noqa: SLF001
    RS._SELECTION_CACHE.clear()  # noqa: SLF001
    for definition in _summaries("filed", bound + 100):
        RS._selection_runbook(definition)  # noqa: SLF001
    assert len(RS._SELECTION_CACHE._content) == bound  # noqa: SLF001
    builds = RS._SELECTION_CACHE.builds  # noqa: SLF001
    for definition in _summaries("filed", bound + 100)[100:]:  # the newest, decoded again
        RS._selection_runbook(definition)  # noqa: SLF001
    assert RS._SELECTION_CACHE.builds == builds  # noqa: SLF001
    oldest = _summaries("filed", 1)[0]
    RS._selection_runbook(oldest)  # noqa: SLF001 - dropped, so built again
    assert RS._SELECTION_CACHE.builds == builds + 1  # noqa: SLF001


def test_filing_into_a_full_selection_content_table_keeps_the_young_count() -> None:
    """SIGNOFF I22 (PERF3-V1). The cyclic collector runs a young collection each time it has
    counted 700 more objects than it saw freed, and each young collection is a chance of a full
    one. While definitions churn the selection content table is full; emptied whole, it freed a
    thousand compiled runbooks at once, which the count, already at zero, could not set against
    the new ones it then counted (about six per runbook), so those collections landed in the
    selection calls. Dropping the oldest content for each new one frees about as much as it
    files, which leaves the count at about two per runbook (its entry and the new text)."""
    bound = RM.DEFINITION_CONTENT_MAX
    RM._CRITERIA_CACHE.clear()  # noqa: SLF001
    RS._SELECTION_CACHE.clear()  # noqa: SLF001
    for definition in _summaries("full", bound):
        RS._selection_runbook(definition)  # noqa: SLF001
    fresh = _summaries("fresh", 200)
    gc.collect()
    gc.disable()
    try:
        start = gc.get_count()[0]
        for definition in fresh:
            RS._selection_runbook(definition)  # noqa: SLF001
        grown = gc.get_count()[0] - start
    finally:
        gc.enable()
    assert grown <= 4 * len(fresh), f"{grown / len(fresh):.2f} counted per runbook"
    assert len(RS._SELECTION_CACHE._content) == bound  # noqa: SLF001


def test_a_compiled_runbook_leaves_few_objects_for_the_collector() -> None:
    """SIGNOFF I22 (PERF2-V2). Under definition churn every compiled runbook stays alive in the
    caches, so every object it holds that the cyclic collector tracks is one more for each full
    collection to visit and one more towards the next. Compiling a runbook new to the process
    for selection leaves at most six such objects per runbook (now about four: its entry,
    the two compiled forms and the document's term set; the I13 caches left 44: each entry's
    copied lists, its tuple, its own callback closure and cell, a second entry for the compiled
    Applies when, the compiled forms' frozensets and a read-only proxy): a snapshot is a tuple of
    atomic values, the entries of a cache share one callback, the compiled Applies when inside a
    selection form needs no entry of its own, and a compiled form holds dictionaries of keys and
    shared small values."""
    entries = perf._catalogue()  # noqa: SLF001
    for item in _new_content(entries, "warm"):  # the shared sets and factors exist already
        RS._selection_runbook(item.definition)  # noqa: SLF001
    fresh = _new_content(entries, "fresh")
    RM._CRITERIA_CACHE.clear()  # noqa: SLF001
    RS._SELECTION_CACHE.clear()  # noqa: SLF001
    gc.collect()
    gc.collect()
    before = len(gc.get_objects())
    for item in fresh:
        RS._selection_runbook(item.definition)  # noqa: SLF001
    gc.collect()
    gc.collect()
    added = len(gc.get_objects()) - before
    assert RS._SELECTION_CACHE.builds and len(RS._SELECTION_CACHE) == len(fresh)  # noqa: SLF001
    assert added <= 6 * len(fresh), f"{added / len(fresh):.2f} tracked objects per runbook"


def test_the_token_table_holds_a_bounded_amount_of_text() -> None:
    """SIGNOFF I22 (PERF3-V3). The table that keeps each text's document tokens is bounded by
    size, not only by count: texts as long as a Use when may be (5,000 characters) are tokenised
    and not kept, and the most a full table can hold, 4,096 kept texts each as dense with tokens
    as a kept text can be (a ligature that case folds to three letters, then a space), stays
    under 24 MB, the keys included (17 MB here). Kept by count alone, 1,024 long texts held
    82 MB."""
    import itertools
    import tracemalloc

    words = ("".join(w) for w in itertools.product("bcdfghjklmnpqrtvwxz", repeat=3))
    body = " ".join(itertools.islice(words, 1_250))  # 1,250 three-letter words, 4,999 characters

    def long_text(i: int) -> str:  # as long as a Use when may be, each text new
        return f"{i:06d} {body}"[:5_000]

    def dense_text(i: int) -> str:  # 128 characters holding 62 tokens, each text new
        return f"{i:05d} " + "\ufb03 " * 61

    RS._kept_text_tokens.cache_clear()  # noqa: SLF001
    gc.collect()
    tracemalloc.start()
    try:
        start = tracemalloc.get_traced_memory()[0]
        for i in range(1_024):
            assert len(RS._document_words("", long_text(i), "", (), (), ())) > 1_000  # noqa: SLF001
        gc.collect()
        after_long = tracemalloc.get_traced_memory()[0] - start
        for i in range(4_096):
            assert len(RS._document_words("", dense_text(i), "", (), (), ())) == 62  # noqa: SLF001
        gc.collect()
        after_dense = tracemalloc.get_traced_memory()[0] - start
    finally:
        tracemalloc.stop()
        RS._kept_text_tokens.cache_clear()  # noqa: SLF001
    assert after_long < 2_000_000, f"{after_long / 1e6:.1f} MB held for long texts"
    assert len(dense_text(0)) == RS._TEXT_TOKENS_MAX_CHARS  # noqa: SLF001 - the densest kept
    assert 8_000_000 < after_dense < 24_000_000, f"{after_dense / 1e6:.1f} MB held at most"


class _Reads:
    """A definition, or a model inside it, that records the path of every attribute read through
    it (``applies_when.rule_ids``)."""

    def __init__(self, target: Any, reads: set[str], prefix: str = "") -> None:
        self._target, self._reads, self._prefix = target, reads, prefix

    def __getattr__(self, name: str) -> Any:
        value = getattr(self._target, name)
        path = self._prefix + name
        self._reads.add(path)
        if isinstance(value, BaseModel):
            return _Reads(value, self._reads, path + ".")
        return value


@pytest.mark.parametrize("snapshot, build", [
    (RM._criteria_snapshot, RM._compile_criteria),  # noqa: SLF001
    (RS._selection_snapshot, RS._compile_selection),  # noqa: SLF001
], ids=["criteria", "selection"])
def test_a_compiled_form_reads_only_what_its_snapshot_names(snapshot: Any, build: Any) -> None:
    """A guard for the content layer (PERF-V1): two definitions whose snapshots are equal share
    one compiled form, which is right only while the build reads nothing the snapshot leaves
    out. Over the CI catalogue, every attribute a build reads is one its snapshot reads."""
    for entry in perf._catalogue():  # noqa: SLF001
        named: set[str] = set()
        snapshot(_Reads(entry.definition, named))
        read: set[str] = set()
        build(_Reads(entry.definition, read))
        assert read and read <= named, (entry.id, read - named)


def test_a_compiled_applies_when_shares_what_it_can() -> None:
    """SIGNOFF I22. Rules keeps a compiled form for every runbook it has read, so the fewer new
    objects one holds, the fewer the collector counts towards its next pass while definitions
    churn: the form holds the snapshot's own tuple of the rule ids when they are plain literals,
    looks a few of them up in that same tuple, and shares one technique set with every runbook
    that names the same techniques (in any order)."""
    one = _definition("acme-1", rule_ids=["acme_a", "acme_b"], mitre=["T1110", "T1078"])
    two = _definition("acme-2", rule_ids=["acme_c"], mitre=["T1078", "T1110"])
    RM._CRITERIA_CACHE.clear()  # noqa: SLF001
    first, second = RM.compiled_criteria(one), RM.compiled_criteria(two)
    entry = RM._CRITERIA_CACHE._entries[id(one)]  # noqa: SLF001
    assert first.rule_literal_list is entry.kept[0]
    assert first.rule_literals is first.rule_literal_list
    assert first.mitre_ids is second.mitre_ids
    many = _definition("acme-3", rule_ids=[f"acme_{i}" for i in range(9)])
    assert isinstance(RM.compiled_criteria(many).rule_literals, dict)  # many: one lookup each


def test_the_selection_snapshot_begins_with_the_criteria_snapshot() -> None:
    """The selection cache files the compiled Applies when under the first values of its own
    snapshot (SIGNOFF I22), so those must be the criteria snapshot, value for value, for every
    runbook of the CI catalogue and for a copy of each with every Applies when field edited.
    Each field of the copy is given a value no other field holds (PERF3-V2: the CI catalogue's
    sources, verdicts, statuses and tags are all empty, so the same value in every list would
    let two of them trade places in one snapshot unseen, and that does change a selection)."""
    names = ("rule_ids", "mitre", "entity_types", "sources", "verdicts", "statuses", "any_tags")
    for entry in perf._catalogue():  # noqa: SLF001
        edited = entry.definition.model_copy(deep=True)
        aw = edited.applies_when
        for name in names:
            getattr(aw, name).append(f"x-{name}")
        aw.min_event_count, aw.severity_at_least, aw.always = 3, "high", not aw.always
        for definition in (entry.definition, edited):
            selection = RS._selection_snapshot(definition)  # noqa: SLF001
            criteria = RM._criteria_snapshot(definition)  # noqa: SLF001
            assert selection[:RS._CRITERIA_FIELDS] == criteria  # noqa: SLF001
            assert len(criteria) == RS._CRITERIA_FIELDS  # noqa: SLF001


def _same(one: Any, two: Any) -> bool:
    """Two compiled forms hold equal values in every field (their classes compare by identity)."""
    import dataclasses

    if dataclasses.is_dataclass(one):
        return type(one) is type(two) and all(
            _same(getattr(one, f.name), getattr(two, f.name)) for f in dataclasses.fields(one))
    return bool(type(one) is type(two) and one == two)


def test_a_shared_compiled_form_is_the_one_its_content_builds() -> None:
    """Whatever the content layer serves a definition equals what building it alone gives, for
    every runbook of the CI catalogue and for a copy of each that differs in one field the
    compiled forms read."""
    edits = (
        lambda d: d.applies_when.rule_ids.append("acme_extra_rule"),
        lambda d: d.applies_when.mitre.append("T1078"),
        lambda d: d.applies_when.entity_types.append("url"),
        lambda d: d.applies_when.sources.append("type:wazuh"),
        lambda d: d.applies_when.statuses.append("closed"),
        lambda d: d.applies_when.any_tags.append("extra"),
        lambda d: setattr(d.applies_when, "severity_at_least", "critical"),
        lambda d: setattr(d.applies_when, "min_event_count", 7),
        lambda d: d.mitre.append("T1566"),
        lambda d: setattr(d, "priority", 3),
        lambda d: setattr(d, "title", "Another title"),
        lambda d: setattr(d, "summary", "Another summary"),
        lambda d: setattr(d, "use_when", "Another use"),
        lambda d: d.retrieval_queries.append("another query"),
    )
    for index, entry in enumerate(perf._catalogue()[::7]):  # noqa: SLF001
        copy = entry.definition.model_copy(deep=True)
        changed = entry.definition.model_copy(deep=True)
        edits[index % len(edits)](changed)
        for definition in (copy, changed):
            assert _same(RM.compiled_criteria(definition),
                         RM._compile_criteria(definition))  # noqa: SLF001
            assert _same(RS._selection_runbook(definition),  # noqa: SLF001
                         RS._compile_selection(definition))  # noqa: SLF001


def test_two_definitions_never_share_a_compiled_form() -> None:
    """Two runbooks with the same id and version but different Applies when (a catalogue may
    hold both) are each decided by their own criteria."""
    one = _definition(rule_ids=["rule_a"])
    two = _definition(rule_ids=["rule_b"])
    pair = [_item(one), _item(two)]
    result = RM.match(CaseFacts(rule_values=("rule_b",)), pair)
    assert [c.runbook.definition for c in result.candidates] == [two]
    assert RM.compiled_criteria(one) is not RM.compiled_criteria(two)


def test_an_entry_goes_with_its_definition() -> None:
    cache = RM.DefinitionCache(lambda d: d.id, lambda d: (d.applies_when,))
    definition = _definition()
    assert cache.get(definition) == "acme-x" and len(cache) == 1
    del definition
    gc.collect()
    assert len(cache) == 0


def test_the_cache_is_bounded() -> None:
    cache = RM.DefinitionCache(lambda d: d.id, lambda d: (d.applies_when,), max_entries=3)
    kept = [_definition(f"acme-{i}") for i in range(10)]
    for definition in kept:
        assert cache.get(definition) == definition.id
        assert len(cache) <= 3
    assert cache.builds == 10


def test_selection_is_the_same_from_many_threads() -> None:
    """The compiled caches are read and filled from the event loop and the selection worker
    threads at once; four threads selecting over the CI catalogue at the same time, from cold
    caches, read exactly as one thread does."""
    entries = perf._catalogue()  # noqa: SLF001
    items = perf._inputs(40)  # noqa: SLF001
    context = RS.SelectionContext(config=RunbookSelectionConfig())
    engine = digest.current_engine()

    def run() -> list[Any]:
        return [{m: digest._selection(engine, s)  # noqa: SLF001
                 for m, s in RS.select_all(item, entries, context).items()} for item in items]

    RM._CRITERIA_CACHE.clear()  # noqa: SLF001
    RS._SELECTION_CACHE.clear()  # noqa: SLF001
    results: list[list[Any]] = []
    errors: list[BaseException] = []

    def worker() -> None:
        try:
            results.append(run())
        except BaseException as exc:  # noqa: BLE001 - reported below
            errors.append(exc)

    threads = [threading.Thread(target=worker) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert not errors
    alone = run()
    assert len(results) == 4 and all(result == alone for result in results)


def test_an_unscored_member_reads_as_its_whole_form() -> None:
    """A pool member that cannot be gated is left unscored; when one is asked for
    (``_Prepared.member``) it is built whole, and it is not gated and not an exact match, as its
    placeholder says."""
    entries = perf._catalogue()  # noqa: SLF001
    context = RS.SelectionContext(config=RunbookSelectionConfig(), method="scored")
    unscored = 0
    for item in perf._inputs(20):  # noqa: SLF001
        prep = RS.selection_prepared(RS.select(item, entries, context))
        assert prep is not None
        for member in prep.members:
            if isinstance(member, RS._Ungated):  # noqa: SLF001
                unscored += 1
                whole = member.full()
                assert isinstance(whole, RS._Member)  # noqa: SLF001
                assert whole.gated is False and whole.exact is False
                looked_up = prep.member(member.runbook.id)
                assert isinstance(looked_up, RS._Member)  # noqa: SLF001
                assert looked_up.score == whole.score and looked_up.structural == whole.structural
    assert unscored > 0


def test_compiled_bm25_reads_as_the_reference() -> None:
    """Similar description's scores from the compiled documents equal ``_bm25``'s, the reference
    form, for a query of distinct tokens, a query that repeats a token, an empty query and a
    query no document holds; with ``scored`` only those ids are scored, with the same values."""
    entries = perf._catalogue()  # noqa: SLF001
    docs = [(item.id, RS._selection_runbook(item.definition)) for item in entries]  # noqa: SLF001
    for query in (["login", "password", "spray", "brute", "force"],
                  ["login", "login", "dns", "spray", "dns"], [], ["nothing"]):
        reference = RS._bm25(entries, query)  # noqa: SLF001
        compiled = RS._bm25_compiled(docs, query)  # noqa: SLF001
        assert dict(compiled.scores) == dict(reference.scores)
        assert dict(compiled.contributions) == dict(reference.contributions)
        some = frozenset(item.id for item in entries[::3])
        part = RS._bm25_compiled(docs, query, scored=some)  # noqa: SLF001
        if query:
            assert set(part.scores) == some
        assert all(part.scores[i] == reference.scores[i] for i in part.scores)


def _technique_factor_by_search(case_techniques: Any, runbook_techniques: Any) -> Any:
    """The technique factor as SPEC 4.4 describes it, by searching every pair: the oracle the
    compiled form is held to."""
    weights = RS._technique_weights()  # noqa: SLF001
    best = None
    for stage in ("technique", "technique_family", "tactic"):
        for technique, origin in case_techniques:
            equal, parent, family, tactic = weights[origin]
            for wanted in runbook_techniques:
                if stage == "technique":
                    if technique == wanted:
                        offer = RS._Factor("technique", equal, technique, origin)  # noqa: SLF001
                    elif RM.technique_matches(wanted, technique):
                        offer = RS._Factor("technique", parent, technique, origin)  # noqa: SLF001
                    else:
                        continue
                elif stage == "technique_family":
                    if wanted.split(".")[0] != technique.split(".")[0]:
                        continue
                    offer = RS._Factor(  # noqa: SLF001
                        "technique_family", family, technique, origin)
                else:
                    theirs = RS._tactics_of(wanted)  # noqa: SLF001
                    shared = [t for t in RS._tactics_of(technique) if t in theirs]  # noqa: SLF001
                    if not shared:
                        continue
                    offer = RS._Factor("tactic", tactic, shared[0], origin)  # noqa: SLF001
                if best is None or offer.weight > best.weight:
                    best = offer
        if best is not None:
            return best
    return None


def test_technique_factor_reads_as_the_pairwise_search() -> None:
    techniques = ("T1110", "T1110.003", "T1110.001", "T1078", "T1078.004", "T1021.001", "T1071",
                  "T1566", "T1595", "T1046")
    origins = ("operator", "source", "model")
    import itertools

    checked = 0
    for case_pair in itertools.permutations(techniques, 2):
        for origin_pair in itertools.product(origins, repeat=2):
            case = tuple(zip(case_pair, origin_pair))
            for size in (1, 2):
                for wanted in itertools.combinations(techniques, size):
                    found = RS._technique_factor(case, wanted)  # noqa: SLF001
                    assert found == _technique_factor_by_search(case, wanted)
                    checked += 1
    assert checked > 10_000


def _measuring_script() -> Any:
    spec = importlib.util.spec_from_file_location("measure_runbook_selection",
                                                  REPO / "scripts" / "measure_runbook_selection.py")
    assert spec is not None and spec.loader is not None
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    return script


def test_measuring_script_builds_the_ci_inputs() -> None:
    """``scripts/measure_runbook_selection.py`` measures on the catalogue, inputs and cases the
    CI performance test builds; its own copy of them (it runs without the test suite) must not
    drift from them."""
    script = _measuring_script()
    ours, theirs = script.catalogue(), perf._catalogue()  # noqa: SLF001
    def rows(entries: Any) -> list[Any]:
        return [(e.id, e.version, e.origin, e.published_at, e.definition.model_dump())
                for e in entries]

    assert rows(ours) == rows(theirs)
    assert script.inputs() == perf._inputs(120)  # noqa: SLF001
    assert [c.model_dump(exclude={"updated_at"}) for c in script.cases()] == \
        [c.model_dump(exclude={"updated_at"}) for c in perf._cases(500)]  # noqa: SLF001


def test_measuring_script_makes_every_runbook_new_and_times_it_with_the_collector() -> None:
    """SIGNOFF I22 (PERF2-V2). The script's "every runbook new" copies change Applies when as well
    as the summary, so no copy shares either compiled form with the catalogue or with another
    copy, and those rows are timed with the cyclic garbage collector running, as in service,
    counting the full collections that land in the timed calls; the paused reading is beside
    them."""
    script = _measuring_script()
    entries = perf._catalogue()[::10]  # noqa: SLF001
    one, two = script.decoded_again(entries, "m1"), script.decoded_again(entries, "m2")
    for original, a, b in zip(entries, one, two):
        mine = RM._criteria_snapshot(a.definition)  # noqa: SLF001
        assert mine != RM._criteria_snapshot(original.definition)  # noqa: SLF001
        assert mine != RM._criteria_snapshot(b.definition)  # noqa: SLF001
        assert RS._selection_snapshot(a.definition) != RS._selection_snapshot(  # noqa: SLF001
            b.definition)
        assert a.definition.applies_when.rule_ids == [
            *original.definition.applies_when.rule_ids, "never_m1"]
    assert gc.isenabled()
    seen: list[bool] = []

    def timed(_item: Any, _catalogue: Any) -> None:
        seen.append(gc.isenabled())
        gc.collect()

    running = script.per_case_on(timed, [1, 2, 3], 1, lambda _n: ())
    paused = script.per_case_on(timed, [1, 2], 1, lambda _n: (), collector=False)
    assert seen == [True, True, True, False, False] and gc.isenabled()
    assert running[0]["full"] == 3 and set(running[0]) >= {"cpu_p50", "cpu_p95", "wall_p95"}
    assert paused[0]["full"] == 2  # an explicit collection still runs while paused


def test_measuring_script_releases_each_catalogue_with_its_case() -> None:
    """SIGNOFF I22 (PERF3-V1). Where the full collections land depends on whether a case's
    catalogue is still alive while the next one is built; the script releases each right after
    its call, as a request drops the catalogue it loaded, so no copy outlives its case."""
    import weakref

    script = _measuring_script()

    class _Catalogue:
        pass

    refs: list[Any] = []
    alive_when_made: list[list[bool]] = []

    def make(_n: int) -> _Catalogue:
        alive_when_made.append([ref() is not None for ref in refs])
        made = _Catalogue()
        refs.append(weakref.ref(made))
        return made

    for collector in (True, False):
        refs.clear()
        alive_when_made.clear()
        script.per_case_on(lambda _item, _catalogue: None, [1, 2, 3], 1, make,
                           collector=collector)
        assert alive_when_made == [[], [False], [False, False]]
        assert all(ref() is None for ref in refs)

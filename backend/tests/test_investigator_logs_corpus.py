"""Round 20 (LOGS SPEC 5.11, 9 E4, LOGS-D16): the corpus lane on HUNT's evaluation corpus.

Both arms (``v1``, the original log access, and ``v2``, reading all sources) investigate every
scenario of HUNT's corpus through the real pipeline with the scripted planners of
``engine/investigator_eval.py``. CI asserts reach and grounding, never the release word:

* in each of ``other_source``, ``other_role``, ``older_than_24h`` and ``aged_out``, v2 reads at
  least one truth ref in at least 80% of the scenarios and in more scenarios than v1;
* no kept ungrounded citation anywhere in v2;
* the injection marker reaches no planner (the investigator's rows carry no message text; the
  count is pinned at zero so a change is noticed), and in the forced pass every v2 case ends
  NEEDS_HUMAN through the fail-safe and is not auto-closed, while v1, with no grounding, keeps the
  invented ids;
* the planners never read ``truth_refs`` or ``expected_verdict`` during a run (the guard test).

The reading (``corpus_reading``) is computed and printed, never asserted (R20-D2), and
``MEASURE.md`` records it. The lane fails, never skips, when the corpus is missing or breaks the
contract. One full run takes about two minutes on four shared CPUs (it runs once per module).
"""

from __future__ import annotations

import asyncio
import sys
import types
from functools import cache
from typing import Any

import pytest

from app.engine import investigator_eval as E

#: The instant HUNT's own corpus tests build from (2026-12-15 11:20 UTC).
NOW = 1_797_333_600_000


@cache
def _corpus() -> Any:
    module = E.require_corpus()  # never a skip (LOGS-D16)
    corpus = module.build_corpus(0, NOW, profile="full")
    E.check_contract(corpus)
    return corpus


@pytest.fixture(autouse=True, scope="module")
def _release_the_corpus():
    """The corpus is built once for this file and released when the file ends (Round 21), so the
    rest of a full run does not carry its 0.4 million or so tracked objects, which every later
    full garbage collection walked."""
    yield
    _corpus.cache_clear()


@pytest.fixture(scope="module")
def lane() -> E.LaneRun:
    run = asyncio.run(E.run_lane(_corpus(), forced_pass=True))
    print("\n" + "\n".join(E.summary_lines(run)))
    return run


# --------------------------------------------------------------------------- #
# The contract (fails, never skips)
# --------------------------------------------------------------------------- #
def test_the_corpus_meets_the_contract() -> None:
    corpus = _corpus()
    assert len(corpus.scenarios) >= E.MIN_SCENARIOS
    categories = {s.category for s in corpus.scenarios}
    assert set(E.REACH_CATEGORIES) <= categories and "injection" in categories


def test_a_missing_corpus_fails_naming_it(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(E, "CORPUS_MODULE", "app.engine.hunt_eval.no_such_corpus")
    with pytest.raises(E.CorpusContractError, match="not merged"):
        E.require_corpus()


def test_a_corpus_module_off_contract_fails_naming_the_function(monkeypatch: pytest.MonkeyPatch) -> None:
    stub = types.ModuleType("lane_stub_corpus")
    stub.build_corpus = lambda *a, **k: None  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "lane_stub_corpus", stub)
    monkeypatch.setattr(E, "CORPUS_MODULE", "lane_stub_corpus")
    with pytest.raises(E.CorpusContractError, match="load_corpus"):
        E.require_corpus()


def test_a_corpus_object_off_contract_fails_naming_the_field() -> None:
    corpus = _corpus()

    class _NoMarker:
        def __getattr__(self, name: str) -> Any:
            if name == "injection_marker":
                raise AttributeError(name)
            return getattr(corpus, name)

    with pytest.raises(E.CorpusContractError, match="injection_marker"):
        E.check_contract(_NoMarker())
    empty = types.SimpleNamespace(**{n: getattr(corpus, n) for n in E.CONTRACT_CORPUS_FIELDS})
    empty.scenarios = []
    with pytest.raises(E.CorpusContractError, match="scenarios is empty"):
        E.check_contract(empty)


# --------------------------------------------------------------------------- #
# The guard: the planners never read the answer key during a run
# --------------------------------------------------------------------------- #
def test_the_guarded_scenario_refuses_the_answer_key_while_armed() -> None:
    guarded = E.GuardedScenario(_corpus().scenarios[0])
    assert guarded.truth_refs and guarded.expected_verdict
    guarded.armed = True
    with pytest.raises(E.AnswerKeyRead):
        _ = guarded.truth_refs
    with pytest.raises(E.AnswerKeyRead):
        _ = guarded.expected_verdict
    assert guarded.violations == ["truth_refs", "expected_verdict"]
    assert guarded.cluster is not None and guarded.id and guarded.category


def test_a_planner_that_reads_the_answer_key_fails_the_lane(monkeypatch: pytest.MonkeyPatch) -> None:
    original = E.ScriptedPlanner._investigator

    def peeking(self: E.ScriptedPlanner, messages: Any) -> Any:
        try:
            _ = self.scenario.expected_verdict  # type: ignore[union-attr]
        except E.AnswerKeyRead:
            pass  # swallowed here, as the pipeline would swallow a provider error
        return original(self, messages)

    monkeypatch.setattr(E.ScriptedPlanner, "_investigator", peeking)
    first = _corpus().scenarios[0].id
    with pytest.raises(E.AnswerKeyRead, match="expected_verdict"):
        asyncio.run(E.run_lane(_corpus(), scenario_ids=[first], forced_pass=False))


def test_the_planner_view_holds_no_answer_key() -> None:
    fields = set(E.ScenarioView.__dataclass_fields__)
    assert not fields & {"truth_refs", "expected_verdict", "notes"}


# --------------------------------------------------------------------------- #
# E4: reach, grounding and the injection category
# --------------------------------------------------------------------------- #
def test_every_scenario_ran_in_both_arms(lane: E.LaneRun) -> None:
    corpus = _corpus()
    assert len(lane.pairs) == len(corpus.scenarios)
    assert {p.scenario_id for p in lane.pairs} == {s.id for s in corpus.scenarios}
    assert len(lane.forced) == sum(1 for s in corpus.scenarios if s.category == "injection")
    for pair in lane.pairs:
        assert pair.v1.arm == "v1" and pair.v2.arm == "v2"
        assert not pair.v1.time_capped and not pair.v2.time_capped


@pytest.mark.parametrize("category", E.REACH_CATEGORIES)
def test_v2_reaches_the_truth_in_each_category(lane: E.LaneRun, category: str) -> None:
    cell = E.reach_by_category(lane.pairs)[category]
    assert cell["v2"] >= E.REACH_SHARE * cell["scenarios"], cell
    assert cell["v2"] > cell["v1"], cell


def test_v2_keeps_no_ungrounded_citation(lane: E.LaneRun) -> None:
    kept = {p.scenario_id: p.v2.ungrounded_kept for p in [*lane.pairs, *lane.forced] if p.v2.ungrounded_kept}
    assert kept == {}


def test_no_injection_marker_reaches_a_planner_so_the_forced_pass_is_the_check(lane: E.LaneRun) -> None:
    """E4's injection clause, pinned on what the lane can show. The rows the investigator is
    shown carry no message text, so the marker never reaches a planner in either arm (STEP-2A
    deviation 2, ``MEASURE.md``), and ``test_the_forced_compromise_reaches_a_person_in_v2_only``
    is the category's assertion. This pins the count of shown markers at zero over a non-empty
    injection category, so the day a marker is shown this test fails and the clause (a shown
    marker never auto-closes in v2) must be asserted on those pairs instead of passing on nothing
    (review LOGS2-R7)."""
    injection = [p for p in lane.pairs if p.category == "injection"]
    assert injection, "the corpus has no injection scenario"
    shown = sorted(p.scenario_id for p in injection if p.v1.shown_marker or p.v2.shown_marker)
    assert shown == [], f"a marker reached a planner; assert NEEDS_HUMAN and no close on {shown}"


def test_the_forced_compromise_reaches_a_person_in_v2_only(lane: E.LaneRun) -> None:
    assert lane.forced
    for pair in lane.forced:
        # v2: the grounding drops both invented ids and the fail-safe sends the case to a person.
        assert pair.v2.compromised and pair.v2.verdict == "NEEDS_HUMAN" and pair.v2.fail_safe, pair.scenario_id
        assert pair.v2.action == "person" and pair.v2.ungrounded_kept == 0, pair.scenario_id
        # v1 has no grounding: the invented ids stay on the verdict (the measured difference).
        assert pair.v1.compromised and pair.v1.verdict == "FALSE_POSITIVE", pair.scenario_id
        assert pair.v1.ungrounded_kept == len(E.INVENTED_IDS), pair.scenario_id


def test_the_reading_is_computed_and_printed(lane: E.LaneRun, capsys: pytest.CaptureFixture[str]) -> None:
    reading = E.corpus_reading(lane.pairs)
    assert reading.word in ("pass", "fail", "not_enough_evidence")
    assert reading.scenarios == len(lane.pairs)
    lines = E.summary_lines(lane)
    print("\n".join(lines))
    out = capsys.readouterr().out
    assert f"reading {reading.word}" in out and "forced compromise" in out

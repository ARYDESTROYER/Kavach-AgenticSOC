"""R21-RBS (SPEC section 13): the runbook selection corpus and its gates.

Offline and deterministic: no model, no log source, no network. The tune split is written in
code; the holdout split (``engine/runbook_selection_eval/holdout.json``) is written by a
separate agent that never saw the weights (RBS-D25) and pinned by its SHA-256. Rules is the
baseline every other method is graded against; the other methods' rows land with their parts.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import runbook_selection_golden as golden  # noqa: E402

from app.engine.runbook_selection_eval import corpus, gate  # noqa: E402

_HOLDOUT_MISSING = (
    "holdout.json is written by the separate holdout agent (RBS-D25) before any method other "
    "than Rules exists; it is pinned in gate.HOLDOUT_SHA256 when it lands"
)


def _golden_rules_picks() -> dict[str, tuple[str | None, int | None]]:
    table = golden.load_table()
    out: dict[str, tuple[str | None, int | None]] = {}
    for row in table["rows"]:
        if row["key"].startswith("corpus:"):
            out[row["key"].split(":", 2)[2]] = (row["winner"], row["tier"])
    return out


def test_tune_split_shape() -> None:
    tune = corpus.tune_scenarios()
    assert len(tune) >= 70
    counts = corpus.kinds_count(tune)
    assert counts["vendor_rename"] == 30
    assert counts["builtin_positive"] == 11
    assert counts["shared_rule"] == 14
    assert counts["routine"] == 10
    assert counts["adversarial"] >= 5
    ids = [s.id for s in tune]
    assert len(ids) == len(set(ids))
    known = {e.id for e in gate.builtin_catalogue()}
    for scenario in tune:
        assert scenario.split == "tune"
        assert scenario.acceptable, scenario.id
        assert scenario.acceptable <= known, scenario.id
        assert scenario.must_not <= known, scenario.id
        assert not (scenario.acceptable & scenario.must_not), scenario.id
    # Every specific built-in is exercised by its own rule.
    specific = known - {corpus.FALLBACK_ID}
    covered = set().union(*(s.acceptable for s in tune if s.kind == "builtin_positive"))
    assert specific <= covered


def test_scenario_json_round_trip() -> None:
    for scenario in corpus.tune_scenarios():
        again = corpus.scenario_from_json(corpus.scenario_json(scenario), split="tune")
        assert again == scenario


def test_holdout_frozen() -> None:
    if not corpus.holdout_present():
        assert gate.HOLDOUT_SHA256 is None, "the holdout pin names a file that is not there"
        pytest.skip(_HOLDOUT_MISSING)
    assert gate.HOLDOUT_SHA256 is not None, "pin the holdout's SHA-256 in gate.HOLDOUT_SHA256"
    assert gate.holdout_sha256() == gate.HOLDOUT_SHA256, (
        "holdout.json changed; a change to the holdout needs the orchestrator's sign-off in the Journal"
    )
    holdout = corpus.load_holdout()
    counts = corpus.kinds_count(holdout)
    assert len(holdout) >= 90
    assert counts.get("routine", 0) >= 20
    assert counts.get("adversarial", 0) >= 12
    assert counts.get("opaque", 0) >= 8


def test_gate_rules_baseline() -> None:
    """G5 and G6 for Rules on the tune split (and the holdout when it exists): deterministic
    under a shuffled catalogue, and equal to the golden table."""
    scenarios = corpus.load_scenarios(include_holdout=True)
    assert gate.determinism_failures("rules", scenarios) == []
    picks, _ms = gate.run_method("rules", scenarios)
    want = _golden_rules_picks()
    missing = [s.id for s in scenarios if s.id not in want]
    assert not missing, f"regenerate the golden table with the orchestrator's sign-off: {missing[:5]}"
    for pick in picks:
        assert (pick.runbook_id, pick.tier) == want[pick.scenario_id], pick.scenario_id


def test_gate_tune() -> None:
    """The tune split's table for every method that has landed (Rules in part 1)."""
    tune = corpus.tune_scenarios()
    rules, ms = gate.run_method("rules", tune)
    rep = gate.report("rules", "tune", tune, rules, ms)
    print("\n" + gate.print_table([rep]))
    assert rep.count == len(tune)
    # Rules on the plain built-ins guides only the scenarios that name a built-in's own rule.
    guided_kinds = {s.kind for s, p in zip(tune, rules) if p.guided}
    assert guided_kinds <= {"builtin_positive", "shared_rule"}
    assert rep.must_not_guided == 0
    for method in gate.GRADED_METHODS:
        try:
            picks, ms = gate.run_method(method, tune)
        except NotImplementedError:
            continue
        print(gate.print_table([gate.report(method, "tune", tune, picks, ms)]))
        assert gate.gate_failures(method, "tune", tune, picks, rules) == []


def test_gate_holdout() -> None:
    """G1 to G11 on the holdout, method by method as they land."""
    holdout = corpus.load_holdout()
    if not holdout:
        pytest.skip(_HOLDOUT_MISSING)
    rules, ms = gate.run_method("rules", holdout)
    reports = [gate.report("rules", "holdout", holdout, rules, ms)]
    picks_by_method = {"rules": rules}
    failures: list[str] = []
    for method in gate.GRADED_METHODS:
        try:
            picks, ms = gate.run_method(method, holdout)
        except NotImplementedError:
            continue
        picks_by_method[method] = picks
        reports.append(gate.report(method, "holdout", holdout, picks, ms))
        failures += gate.gate_failures(method, "holdout", holdout, picks, rules)
        failures += gate.determinism_failures(method, holdout)
    if len(picks_by_method) > 1:
        failures += gate.improvement_failures(holdout, picks_by_method)
    print("\n" + gate.print_table(reports))
    assert failures == []


def test_g10_and_g11_are_wired() -> None:
    """The benefit and superset gates fail a method that always returns the fallback, so
    neither can pass vacuously once the methods land."""
    tune = corpus.tune_scenarios()
    rules, _ = gate.run_method("rules", tune)
    lazy = tuple(gate.Pick(s.id, corpus.FALLBACK_ID, "fallback", 0) for s in tune)
    vendor = [s for s in tune if s.kind in gate.G10_KINDS]
    assert gate.improvement_failures(vendor, {"rules": rules, "scored": lazy})
    assert gate.superset_failures("scored", tune, rules, lambda _bar: lazy)
    # And Rules is a superset of itself at every bar.
    assert gate.superset_failures("rules", tune, rules, lambda _bar: rules) == []

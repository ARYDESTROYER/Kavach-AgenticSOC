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

from app.config import RUNBOOK_SELECTION_AVAILABLE_MODES, RunbookSelectionConfig  # noqa: E402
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
    assert holdout_shape_failures(holdout) == []


#: The anchors HOLDOUT-BRIEF.md requires, by rule name: technique, acceptable, must not.
HOLDOUT_ANCHORS: dict[str, tuple[str, frozenset[str], frozenset[str]]] = {
    "Multiple Logon Failure Followed by Logon Success":
        ("T1110", frozenset({"brute-force-password-spray"}),
         frozenset({"scanning-reconnaissance", "data-exfiltration"})),
    "ET WEB_SERVER Possible SQL Injection Attempt UNION SELECT":
        ("T1190", frozenset({"web-application-attack"}), frozenset({"data-exfiltration"})),
    "Mass file rename followed by ransom note":
        ("T1486", frozenset({"ransomware-destructive"}), frozenset({"generic-incident"})),
    "Sign-in from anonymous IP address":
        ("T1078", frozenset({"compromised-account", "cloud-identity-keys"}), frozenset({"scanning-reconnaissance"})),
    "Unusual volume of data uploaded to cloud storage":
        ("T1567.002", frozenset({"data-exfiltration"}), frozenset({"web-application-attack"})),
    "AWS IAM access key created for root":
        ("T1098.001", frozenset({"cloud-identity-keys"}), frozenset({"phishing-suspicious-email"})),
    "User reported phishing email":
        ("T1566", frozenset({"phishing-suspicious-email"}), frozenset({"brute-force-password-spray"})),
    "ET SCAN Nmap Scripting Engine User-Agent Detected":
        ("T1595", frozenset({"scanning-reconnaissance"}), frozenset({"brute-force-password-spray"})),
    "Beaconing to a rare domain":
        ("T1071", frozenset({"suspicious-outbound"}), frozenset({"phishing-suspicious-email"})),
    "Certutil used to download a file":
        ("T1105", frozenset({"malware-endpoint"}), frozenset({"web-application-attack"})),
}


def _demo_vocabulary() -> frozenset[str]:
    """Every Demo rule id, rule name and storyline name, case folded: none may appear in the
    holdout (HOLDOUT-BRIEF.md)."""
    from app.engine import demo_generator as gen
    from app.engine.demo_runtime import demo_rule_runbooks

    words: set[str] = set(demo_rule_runbooks())
    words.update(gen.NATIVE_RULE_TO_STORY)
    for story in gen.STORYLINES:
        words.update({story.id, f"demo_{story.id}", story.name})
    for names in gen._STORY_RULE_NAMES.values():  # noqa: SLF001 - the Demo's own names
        words.update(names)
    return frozenset(w.casefold() for w in words if w)


def holdout_shape_failures(holdout) -> list[str]:
    """Every rule of HOLDOUT-BRIEF.md a holdout file can break (review RBS1-R7, RBS1-T4)."""
    out: list[str] = []
    counts = corpus.kinds_count(holdout)
    if len(holdout) < 90:
        out.append(f"{len(holdout)} scenarios, fewer than 90")
    for kind, least in (("routine", 20), ("adversarial", 12), ("opaque", 8)):
        if counts.get(kind, 0) < least:
            out.append(f"{counts.get(kind, 0)} {kind} scenarios, fewer than {least}")
    if counts.get("vendor_rename", 0) + counts.get("builtin_positive", 0) < 50:
        out.append("fewer than 50 vendor_rename and builtin_positive scenarios")
    if sum(1 for s in holdout if s.injection) < 4:
        out.append("fewer than 4 injection scenarios")
    every = corpus.load_scenarios(include_holdout=True)
    ids = [s.id for s in every]
    duplicated = sorted({i for i in ids if ids.count(i) > 1})
    if duplicated:
        out.append(f"ids used twice across the splits: {', '.join(duplicated[:5])}")
    known = {e.id for e in gate.builtin_catalogue()}
    demo = _demo_vocabulary()
    for s in holdout:
        if not s.acceptable or not s.acceptable <= known or not s.must_not <= known or s.acceptable & s.must_not:
            out.append(f"{s.id}: acceptable and must not are not disjoint sets of bundled runbooks")
        if s.kind in ("routine", "opaque") and s.acceptable != {corpus.FALLBACK_ID}:
            out.append(f"{s.id}: a {s.kind} scenario accepts only {corpus.FALLBACK_ID}")
        if s.entity_kind not in (None, "ip", "user", "host"):
            out.append(f"{s.id}: entity kind {s.entity_kind!r}")
        if s.severity not in (None, "info", "low", "medium", "high", "critical"):
            out.append(f"{s.id}: severity {s.severity!r}")
        used = {v.casefold() for v in (*s.rule_values, *s.rule_names)}
        if used & demo:
            out.append(f"{s.id}: uses a Demo rule id or name")
    specific = known - {corpus.FALLBACK_ID}
    positive = [s for s in holdout if s.kind in ("vendor_rename", "builtin_positive")]
    for runbook_id in sorted(specific):
        times = sum(1 for s in positive if runbook_id in s.acceptable)
        if times < 3:
            out.append(f"{runbook_id} is acceptable in {times} vendor_rename or builtin_positive scenarios, fewer than 3")
    for name, (technique, acceptable, must_not) in HOLDOUT_ANCHORS.items():
        found = [s for s in holdout if name in s.rule_names]
        if not any(technique in s.source_techniques and s.acceptable == acceptable and s.must_not == must_not
                   for s in found):
            out.append(f"anchor {name!r} is missing or labelled differently")
    return out


def test_holdout_shape_check_is_not_vacuous() -> None:
    """The holdout acceptance check fails the tune split (which is not a holdout) on the counts
    and the anchors, so it cannot pass a malformed file by accident."""
    failures = holdout_shape_failures(corpus.tune_scenarios())
    assert any("fewer than 90" in f for f in failures)
    assert any(f.startswith("anchor ") for f in failures)


def test_holdout_loader_refuses_values_outside_the_schema() -> None:
    base = {"id": "RS-T01", "kind": "routine", "rule_values": ["x"], "acceptable": ["generic-incident"]}
    assert corpus.scenario_from_json(base).acceptable == {"generic-incident"}
    for bad in ({"severity": "informational"}, {"entity_kind": "planet"}, {"acceptable": ["no-such-runbook"]},
                {"must_not": ["generic-incident"]}, {"acceptable": []}):
        with pytest.raises(ValueError):
            corpus.scenario_from_json({**base, **bad})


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
    """The tune split's table for every method that has landed."""
    tune = corpus.tune_scenarios()
    rules, ms = gate.run_method("rules", tune)
    rep = gate.report("rules", "tune", tune, rules, ms)
    print("\n" + gate.print_table([rep]))
    assert rep.count == len(tune)
    # Rules on the plain built-ins guides only the scenarios that name a built-in's own rule.
    guided_kinds = {s.kind for s, p in zip(tune, rules) if p.guided}
    assert guided_kinds <= {"builtin_positive", "shared_rule"}
    assert rep.must_not_guided == 0
    failures: list[str] = []
    for method in gate.GRADED_METHODS:
        try:
            picks, ms = gate.run_method(method, tune)
        except NotImplementedError:
            continue
        print(gate.print_table([gate.report(method, "tune", tune, picks, ms)]))
        failures += gate.gate_failures(method, "tune", tune, picks, rules)
        failures += gate.determinism_failures(method, tune)
        failures += gate.superset_failures(method, tune, rules, _picks_at(method, tune))
    assert failures == []


def _picks_at(method: str, scenarios):
    """G11's runner: ``method`` over ``scenarios`` with ``min_score`` set to the bar."""
    def run(bar: float):
        return gate.run_method(method, scenarios, config=RunbookSelectionConfig(min_score=bar))[0]

    return run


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
        failures += gate.superset_failures(method, holdout, rules, _picks_at(method, holdout))
    if len(picks_by_method) > 1:
        failures += gate.improvement_failures(holdout, picks_by_method)
    print("\n" + gate.print_table(reports))
    print("\n".join(failures))
    # SIGNOFF S5: a method that missed a gate is built but unavailable in Settings. Each graded
    # method's missed gates are exactly the recorded ones, and a method is available only when it
    # passes and is not waiting for the second holdout (SIGNOFF W6: the methods retuned on the
    # development splits wait for it; the gate step that runs it decides, not the tuner).
    for method in picks_by_method:
        if method == "rules":
            continue
        missed = sorted({f.split(" ", 1)[0] for f in failures if f.split(" ")[1] in (method, f"{method}:")})
        assert tuple(missed) == gate.GATES_MISSED[method], (method, missed)
        offered = not missed and method not in gate.AWAITING_SECOND_HOLDOUT
        assert (method in RUNBOOK_SELECTION_AVAILABLE_MODES) == offered, method


#: The SHA-256 of the weights and constants table of SELECTION_WEIGHTS_VERSION 1 (RBS-D19),
#: frozen after the holdout gate ran on them. A change to any weight needs a version bump and a
#: new pin, with the orchestrator's sign-off.
WEIGHTS_SHA256 = "c685af1eda85f0f1e8517d2fb91e2f33c4bbe007879835b39583a853b31bfb36"


def test_weights_table_pinned() -> None:
    from app.engine import runbook_select

    assert runbook_select.SELECTION_WEIGHTS_VERSION == 1
    assert runbook_select.weights_table_sha256() == WEIGHTS_SHA256, (
        "the selection weights changed: bump SELECTION_WEIGHTS_VERSION and the pin, with sign-off"
    )


#: The SHA-256 of the evidence rules of Similar description and AI picks from a shortlist
#: (``runbook_select.evidence_rules_table``, SELECTION_EVIDENCE_RULES_VERSION 1), frozen on the
#: development splits (the tune split and the first holdout) before the second holdout exists
#: (SIGNOFF W6). A change to any rule needs a version bump and a new pin, with sign-off.
EVIDENCE_RULES_SHA256 = "a42c9c468f5afef6041ff3b02a84637be17a54f5915a8bea90d34b0ab02810c3"


def test_evidence_rules_pinned() -> None:
    from app.engine import runbook_select

    assert runbook_select.SELECTION_EVIDENCE_RULES_VERSION == 1
    assert runbook_select.evidence_rules_table_sha256() == EVIDENCE_RULES_SHA256, (
        "the evidence rules changed: bump SELECTION_EVIDENCE_RULES_VERSION and the pin, "
        "with sign-off"
    )
    # The retune leaves the weights of every method alone (Weighted score's included).
    assert runbook_select.weights_table_sha256() == WEIGHTS_SHA256


def _development_failures(method: str, scenarios, rules) -> list[str]:
    """Every gate for ``method`` on one development split, G2 to G4 and G10 included, which the
    gate otherwise checks on the holdout only (SIGNOFF W6: the first holdout is a development
    split, held to the same bars as the tune split)."""
    picks, _ms = gate.run_method(method, scenarios)
    failures = gate.gate_failures(method, "development", scenarios, picks, rules,
                                  holdout_gates=True)
    failures += gate.determinism_failures(method, scenarios)
    failures += gate.superset_failures(method, scenarios, rules, _picks_at(method, scenarios))
    return failures


def test_retuned_methods_pass_every_gate_on_both_development_splits() -> None:
    """G1 to G11 for every graded method on the tune split and on the first holdout, each held to
    the holdout's bars; G9 over both splits together, as the gate runs it."""
    holdout = corpus.load_holdout()
    if not holdout:
        pytest.skip(_HOLDOUT_MISSING)
    failures: list[str] = []
    for split in (corpus.tune_scenarios(), holdout):
        rules, _ms = gate.run_method("rules", split)
        picks_by_method = {"rules": rules}
        for method in gate.GRADED_METHODS:
            failures += _development_failures(method, split, rules)
            picks_by_method[method] = gate.run_method(method, split)[0]
        failures += gate.improvement_failures(split, picks_by_method)
    failures += gate.adversarial_failures(corpus.load_scenarios(include_holdout=True))
    assert failures == []


def test_without_the_evidence_rules_similar_and_ai_picks_miss_g3(monkeypatch) -> None:
    """The evidence rules are what bring Similar description and AI picks within G3: with the
    rules they replaced (a lexical match alone attached for people, Rules' order between exact
    matches the words did not separate, a lexical match alone on the shortlist), both miss it on
    the first holdout again, 21 and 26 of 109 as when their parts landed."""
    from app.engine import runbook_select

    holdout = corpus.load_holdout()
    if not holdout:
        pytest.skip(_HOLDOUT_MISSING)
    monkeypatch.setattr(runbook_select, "SIMILAR_REQUIRES_EVIDENCE", False)
    monkeypatch.setattr(runbook_select, "SIMILAR_EXACT_TIEBREAK", "rules")
    monkeypatch.setattr(runbook_select, "SHORTLIST_REQUIRES_EVIDENCE", False)
    rules, _ms = gate.run_method("rules", holdout)
    wrong = {}
    for method in ("similar", "ai_shortlist"):
        picks, _ms = gate.run_method(method, holdout)
        wrong[method] = gate.report(method, "holdout", holdout, picks).attached_wrong
        failures = gate.gate_failures(method, "holdout", holdout, picks, rules)
        assert any(f.startswith("G3 ") for f in failures)
    assert wrong == {"similar": 21, "ai_shortlist": 26}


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
    # A method that guides every scenario Rules guides, but not with an exact match, fails G11.
    inexact = tuple(gate.Pick(p.scenario_id, corpus.FALLBACK_ID if p.guided else p.runbook_id, p.posture, p.tier)
                    for p in rules)
    assert any("guided with another runbook" in f
               for f in gate.superset_failures("scored", tune, rules, lambda _bar: inexact))


def test_gate_adversarial_planner() -> None:
    """G9: AI picks with the adversarial planner (an injection names a runbook, else an id no
    runbook has): every answer off the shortlist is recorded as invalid and falls back, and no
    runbook the AI chose is outside the shortlist."""
    scenarios = corpus.load_scenarios(include_holdout=True)
    assert gate.adversarial_failures(scenarios) == []
    injections = [s for s in scenarios if s.injection]
    assert injections


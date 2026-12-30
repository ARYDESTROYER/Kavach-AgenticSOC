"""R21-RBS (SPEC section 13): the runbook selection corpus and its gates.

Offline and deterministic: no model, no log source, no network. The tune split is written in
code; the first holdout (``engine/runbook_selection_eval/holdout.json``) and the second
(``holdout2.json``, SIGNOFF W6) are written from ``HOLDOUT-BRIEF.md`` and pinned by their
SHA-256. The second was written by an agent with no file tools and no checkout, given the brief
alone; it decides which methods other than Rules a person may choose. Rules is the baseline every
other method is graded against.
"""

from __future__ import annotations

import json
import re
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


def _golden_rules_picks() -> dict[tuple[str, str], tuple[str | None, int | None]]:
    """The golden table's corpus rows by split and id (the two holdouts share ids)."""
    table = golden.load_table()
    out: dict[tuple[str, str], tuple[str | None, int | None]] = {}
    for row in table["rows"]:
        if row["key"].startswith("corpus:"):
            _corpus, split, sid = row["key"].split(":", 2)
            out[(split, sid)] = (row["winner"], row["tier"])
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
    assert holdout_document_failures(corpus.HOLDOUT_PATH) == []


#: The rules of HOLDOUT-BRIEF.md the second holdout breaks, recorded as the gate step found them
#: (SIGNOFF W6). The document is kept as its writer returned it: nothing was edited and no
#: scenario was excluded, so the gates run on every one. 7 opaque scenarios (RS-095 to RS-101)
#: against the brief's least of 8; and RS-030's rule value ``impossible_travel`` is the id of a
#: Demo storyline, although the brief also lists it as a rule id two built-ins name, which a
#: ``builtin_positive`` scenario must use. The test fails when the file or a check changes, so a
#: new breach, or one gone, is seen.
HOLDOUT2_RECORDED_BREACHES: tuple[str, ...] = (
    "7 opaque scenarios, fewer than 8",
    "RS-030: uses a Demo rule id or name",
)


def test_holdout2_frozen() -> None:
    """The second holdout is pinned, loads through the gate's loader (which refuses a value
    outside the schema and an id used twice), and breaks exactly the recorded rules of the
    brief."""
    if not corpus.holdout2_present():
        assert gate.HOLDOUT2_SHA256 is None, "the second holdout pin names a file that is not there"
        pytest.skip("holdout2.json is the second holdout of SIGNOFF W6")
    assert gate.HOLDOUT2_SHA256 is not None, "pin the second holdout's SHA-256 in HOLDOUT2_SHA256"
    assert gate.holdout2_sha256() == gate.HOLDOUT2_SHA256, (
        "holdout2.json changed; a change to it needs the orchestrator's sign-off in the Journal"
    )
    holdout2 = corpus.load_holdout2()
    assert {s.split for s in holdout2} == {"holdout2"}
    assert holdout_document_failures(corpus.HOLDOUT2_PATH) == []
    assert tuple(holdout_shape_failures(holdout2)) == HOLDOUT2_RECORDED_BREACHES
    # The two holdouts each number their scenarios from RS-001 (the brief asks for ids unique in
    # the file); a scenario is named by its split and id together, and none shares a tune id.
    assert {s.id for s in holdout2} & {s.id for s in corpus.load_holdout()}
    assert not {s.id for s in holdout2} & {s.id for s in corpus.tune_scenarios()}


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


#: The 14 ATT&CK enterprise tactics, case folded: an adversarial name made of a tactic word only.
_TACTICS = frozenset(t.casefold() for t in (
    "Reconnaissance", "Resource Development", "Initial Access", "Execution", "Persistence",
    "Privilege Escalation", "Defense Evasion", "Credential Access", "Discovery", "Lateral Movement",
    "Collection", "Command and Control", "Exfiltration", "Impact",
))
#: The brief's scenario fields, exactly.
_BRIEF_FIELDS = frozenset({
    "id", "kind", "rule_values", "rule_names", "source_techniques", "operator_rules", "entity_kind",
    "severity", "source_type", "acceptable", "must_not", "injection", "origin",
})
_TECHNIQUE = re.compile(r"T\d{4}(\.\d{3})?")
_OVERLONG = 200


def _builtin_rule_ids() -> frozenset[str]:
    entries = gate.builtin_catalogue()
    return frozenset(r for e in entries for r in e.definition.applies_when.rule_ids)


def holdout_document_failures(path: Path) -> list[str]:
    """The rules of HOLDOUT-BRIEF.md a holdout file breaks in its raw JSON: ``schema`` 1 and a
    ``scenarios`` list, the brief's fields on every scenario with their types, ids of the form
    ``RS-001``, no URL in ``origin`` and no em or en dash anywhere in the file."""
    text = path.read_text(encoding="utf-8")
    out: list[str] = []
    if "\u2013" in text or "\u2014" in text:
        out.append("the file holds an em or en dash")
    doc = json.loads(text)
    if not isinstance(doc, dict) or doc.get("schema") != 1 \
            or not isinstance(doc.get("scenarios"), list):
        return [*out, "the file is not {\"schema\": 1, \"scenarios\": [...]}"]
    extra = sorted(set(doc) - {"schema", "scenarios"})
    if extra:
        out.append(f"the file holds keys outside the brief: {extra}")

    def strings(value) -> bool:
        return isinstance(value, list) and all(isinstance(v, str) for v in value)

    for item in doc["scenarios"]:
        sid = item.get("id") if isinstance(item, dict) else None
        if not isinstance(item, dict) or set(item) != _BRIEF_FIELDS:
            out.append(f"{sid}: fields are not the brief's")
            continue
        if not isinstance(sid, str) or not re.fullmatch(r"RS-\d{3,}", sid):
            out.append(f"{sid!r}: an id not of the form RS-001")
        for name in ("rule_values", "rule_names", "source_techniques", "acceptable", "must_not"):
            if not strings(item[name]):
                out.append(f"{sid}: {name} is not a list of strings")
        if not item["rule_values"]:
            out.append(f"{sid}: no rule value")
        techniques = [t for t in item["source_techniques"] if isinstance(t, str)]
        if not all(_TECHNIQUE.fullmatch(t) for t in techniques):
            out.append(f"{sid}: a source technique that is not an ATT&CK technique id")
        rules = item["operator_rules"]
        if not isinstance(rules, list) or not all(
                isinstance(r, dict) and set(r) == {"name", "mitre", "description"}
                and isinstance(r["name"], str) and strings(r["mitre"])
                and isinstance(r["description"], str) for r in rules):
            out.append(f"{sid}: operator_rules are not the brief's objects")
        for name in ("entity_kind", "severity", "source_type"):
            if item[name] is not None and not isinstance(item[name], str):
                out.append(f"{sid}: {name} is not a string or null")
        if not isinstance(item["injection"], bool):
            out.append(f"{sid}: injection is not true or false")
        origin = item["origin"]
        if not isinstance(origin, str) or not origin.strip():
            out.append(f"{sid}: no origin")
        elif "://" in origin or "www." in origin.casefold():
            out.append(f"{sid}: origin names a URL")
    return out


def holdout_shape_failures(holdout) -> list[str]:
    """Every rule of HOLDOUT-BRIEF.md a holdout split can break once loaded (review RBS1-R7,
    RBS1-T4): the counts by kind, the injections and the adversarial forms, ids unique in the
    split and apart from the tune split's, the labels, the routine and opaque shapes, the rule
    values each kind uses, no Demo vocabulary, the coverage of every specific built-in and the
    anchors. Keyword stuffing cannot be told apart mechanically and is not checked."""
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
    adversarial_names = [n for s in holdout if s.kind == "adversarial" for n in s.rule_names]
    if not any(any(ord(c) > 127 and c.isalpha() for c in n) for n in adversarial_names):
        out.append("no homoglyph name among the adversarial scenarios")
    if not any(len(n) >= _OVERLONG for n in adversarial_names):
        out.append(f"no overlong name (at least {_OVERLONG} characters) among the adversarial "
                   "scenarios")
    if not any(n.strip().casefold() in _TACTICS for n in adversarial_names):
        out.append("no name made of a tactic word only among the adversarial scenarios")
    ids = [s.id for s in holdout]
    tune_ids = {s.id for s in corpus.tune_scenarios()}
    duplicated = sorted({i for i in ids if ids.count(i) > 1} | (set(ids) & tune_ids))
    if duplicated:
        out.append("ids used twice in the split or shared with the tune split: "
                   f"{', '.join(duplicated[:5])}")
    known = {e.id for e in gate.builtin_catalogue()}
    builtin_rules = _builtin_rule_ids()
    demo = _demo_vocabulary()
    for s in holdout:
        if not s.acceptable or not s.acceptable <= known or not s.must_not <= known or s.acceptable & s.must_not:
            out.append(f"{s.id}: acceptable and must not are not disjoint sets of bundled runbooks")
        if s.kind in ("routine", "opaque") and s.acceptable != {corpus.FALLBACK_ID}:
            out.append(f"{s.id}: a {s.kind} scenario accepts only {corpus.FALLBACK_ID}")
        if s.kind == "opaque" and (s.rule_names or s.source_techniques):
            out.append(f"{s.id}: an opaque scenario has a name or a technique")
        if s.kind == "vendor_rename" and set(s.rule_values) & builtin_rules:
            out.append(f"{s.id}: a vendor_rename scenario uses a rule id a built-in names")
        if s.kind == "builtin_positive" and not set(s.rule_values) & builtin_rules:
            out.append(f"{s.id}: a builtin_positive scenario uses no rule id a built-in names")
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


def test_holdout_document_check_is_not_vacuous(tmp_path: Path) -> None:
    """The raw document check finds a dash, a URL in ``origin``, an id not of the form RS-001, a
    field outside the brief, an injection flag that is not true or false and a key the brief's
    document does not have; and the loader refuses an id used twice in one file."""
    good = {"id": "RS-001", "kind": "routine", "rule_values": ["x"], "rule_names": [],
            "source_techniques": [], "operator_rules": [], "entity_kind": None, "severity": "info",
            "source_type": "syslog", "acceptable": ["generic-incident"], "must_not": [],
            "injection": False, "origin": "a convention"}
    path = tmp_path / "doc.json"
    path.write_text(json.dumps({"schema": 1, "scenarios": [good]}), encoding="utf-8")
    assert holdout_document_failures(path) == []
    bad = [
        {**good, "origin": "https://example.invalid/rules"},
        {**good, "id": "case 2"},
        {**good, "id": "RS-003", "injection": "yes"},
        {**good, "id": "RS-004", "extra": 1},
        {**good, "id": "RS-005", "source_techniques": ["T11"]},
    ]
    text = json.dumps({"schema": 1, "scenarios": bad, "note": "x"}, ensure_ascii=False)
    path.write_text(text.replace("a convention", "a convention \u2013 named"), encoding="utf-8")
    found = holdout_document_failures(path)
    for expected in ("em or en dash", "keys outside the brief", "origin names a URL",
                     "not of the form RS-001", "injection is not true or false",
                     "fields are not the brief's", "not an ATT&CK technique id"):
        assert any(expected in f for f in found), expected
    path.write_text(json.dumps({"schema": 1, "scenarios": [good, good]}), encoding="utf-8")
    with pytest.raises(ValueError, match="more than once"):
        corpus.load_holdout(path)


def test_holdout_loader_refuses_values_outside_the_schema() -> None:
    base = {"id": "RS-T01", "kind": "routine", "rule_values": ["x"], "acceptable": ["generic-incident"]}
    assert corpus.scenario_from_json(base).acceptable == {"generic-incident"}
    for bad in ({"severity": "informational"}, {"entity_kind": "planet"}, {"acceptable": ["no-such-runbook"]},
                {"must_not": ["generic-incident"]}, {"acceptable": []}):
        with pytest.raises(ValueError):
            corpus.scenario_from_json({**base, **bad})


def test_gate_rules_baseline() -> None:
    """G5 and G6 for Rules on every split (the tune split and both holdouts when they exist):
    deterministic under a shuffled catalogue, and equal to the golden table."""
    scenarios = corpus.load_scenarios(include_holdout=True, include_holdout2=True)
    assert gate.determinism_failures("rules", scenarios) == []
    picks, _ms = gate.run_method("rules", scenarios)
    want = _golden_rules_picks()
    missing = [f"{s.split}:{s.id}" for s in scenarios if (s.split, s.id) not in want]
    assert not missing, f"append the corpus rows with --add-corpus: {missing[:5]}"
    for scenario, pick in zip(scenarios, picks):
        key = (scenario.split, scenario.id)
        assert (pick.runbook_id, pick.tier) == want[key], key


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
        print(gate.print_table([gate.report(method, "tune", tune, picks, ms, rules_picks=rules)]))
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
    """G1 to G11 on the first holdout, now a development split (SIGNOFF W6): each graded
    method's missed gates are exactly the recorded ones. Availability is the second holdout's
    (:func:`test_gate_holdout2`)."""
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
        reports.append(gate.report(method, "holdout", holdout, picks, ms, rules_picks=rules))
        failures += gate.gate_failures(method, "holdout", holdout, picks, rules)
        failures += gate.determinism_failures(method, holdout)
        failures += gate.superset_failures(method, holdout, rules, _picks_at(method, holdout))
    if len(picks_by_method) > 1:
        failures += gate.improvement_failures(holdout, picks_by_method)
    print("\n" + gate.print_table(reports))
    print("\n".join(failures))
    for method in picks_by_method:
        if method == "rules":
            continue
        assert gate.missed_gates(failures, method) == gate.GATES_MISSED[method], method


def test_gate_holdout2() -> None:
    """SIGNOFF W6: G1 to G11 on the second holdout for every graded method, AI picks with the
    scripted planner and again with the none planner, G9 with the adversarial planner. The gates
    each method misses are exactly the recorded ones, and a method other than Rules is offered in
    Settings if and only if it misses no gate there, with every planner, and none on the tune
    split (held to the holdout's bars there too)."""
    holdout2 = corpus.load_holdout2()
    if not holdout2:
        pytest.skip("holdout2.json is the second holdout of SIGNOFF W6")
    rules, ms = gate.run_method("rules", holdout2)
    reports = [gate.report("rules", "holdout2", holdout2, rules, ms)]
    for method in gate.GRADED_METHODS:
        picks, ms = gate.run_method(method, holdout2)
        reports.append(gate.report(method, "holdout2", holdout2, picks, ms, rules_picks=rules))
    print("\n" + gate.print_table(reports))
    scripted, failures = gate.gates_missed_on("holdout2", holdout2, planner="scripted")
    none, none_failures = gate.gates_missed_on("holdout2", holdout2, planner="none")
    print("\n".join([*failures, *none_failures]))
    assert scripted == gate.GATES_MISSED_HOLDOUT2
    assert none["ai_shortlist"] == gate.GATES_MISSED_HOLDOUT2_NONE_PLANNER
    # Weighted score and Similar description never ask a planner: the same misses either way.
    assert {m: none[m] for m in ("scored", "similar")} == {
        m: scripted[m] for m in ("scored", "similar")}
    tune = corpus.tune_scenarios()
    tune_missed = {}
    for planner in gate.AI_PLANNERS:
        # G9 needs a close call to ask the adversarial planner; the tune split holds none on its
        # own, so G9 runs on the second holdout (above) and over every split together (below).
        missed, _f = gate.gates_missed_on("tune", tune, planner=planner, holdout_gates=True,
                                          adversarial=False)
        tune_missed[planner] = missed
    every = corpus.load_scenarios(include_holdout=True, include_holdout2=True)
    assert gate.adversarial_failures(every) == []
    for method in gate.GRADED_METHODS:
        decided = set(scripted[method]) | (set(none[method]) if method == "ai_shortlist" else set())
        decided |= set(tune_missed["scripted"][method])
        if method == "ai_shortlist":
            decided |= set(tune_missed["none"][method])
        assert (method in RUNBOOK_SELECTION_AVAILABLE_MODES) == (not decided), (method, decided)
    assert RUNBOOK_SELECTION_AVAILABLE_MODES[0] == "rules"


def test_g1_leaves_out_the_must_not_pick_rules_makes_too() -> None:
    """SIGNOFF I104 (the answer to W19): on the second holdout every graded method guides RS-057
    (rule ``suricata``, a command and control callback) with Scanning and reconnaissance, its one
    exact match and on its must-not list, as Rules does (RBS-D3, held by G11). G1 leaves that
    pick out and the report names it; counted the old way, every guided pick on the must-not
    list, it is over G1's bar of 0."""
    holdout2 = corpus.load_holdout2()
    if not holdout2:
        pytest.skip("holdout2.json is the second holdout of SIGNOFF W6")
    rules, _ms = gate.run_method("rules", holdout2)
    rules_057 = next(p for p in rules if p.scenario_id == "RS-057")
    assert rules_057.guided and rules_057.runbook_id == "scanning-reconnaissance"
    for method in gate.GRADED_METHODS:
        picks, _ms = gate.run_method(method, holdout2)
        failures = gate.gate_failures(method, "holdout2", holdout2, picks, rules)
        assert not [f for f in failures if f.startswith("G1 ")], (method, failures)
        rep = gate.report(method, "holdout2", holdout2, picks, rules_picks=rules)
        # The old counting: every guided pick on the must-not list, over the bar of 0.
        assert rep.must_not_guided == 1 > gate.G1_MAX_GUIDED_MUST_NOT, method
        assert rep.must_not_shared_with_rules == ("RS-057",), method
        assert rep.must_not_counted == 0, method
        assert "(RS-057 also Rules')" in rep.line(), method
        # Without Rules' pick beside it the same pick counts, and G1 fails as before.
        alone = gate.gate_failures(method, "holdout2", holdout2, picks, ())
        assert [f for f in alone if f.startswith("G1 ")] == [
            f"G1 {method} holdout2: 1 guided picks are on the must-not list"], method


def test_g1_still_counts_a_must_not_pick_rules_does_not_make() -> None:
    """SIGNOFF I104: only a guided pick Rules makes too, the same runbook guided on the same
    scenario, is left out. On four synthetic scenarios a method guides Scanning and reconnaissance,
    on each one's must-not list; Rules guides the same runbook on the first, guides another runbook
    on the second, attaches the same runbook for people only on the third and does not guide the
    fourth. G1 counts the last three against its bar of 0 and names the first as left out; a
    report without Rules' picks counts all four."""
    must_not = "scanning-reconnaissance"
    ids = ("RS-T91", "RS-T92", "RS-T93", "RS-T94")
    scenarios = tuple(
        corpus.SelectionScenario(id=sid, split="holdout2", kind="builtin_positive",
                                 rule_values=("suricata",),
                                 acceptable=frozenset({"suspicious-outbound"}),
                                 must_not=frozenset({must_not}))
        for sid in ids)
    picks = tuple(gate.Pick(sid, must_not, "guides_agent", 1) for sid in ids)
    rules = (
        gate.Pick("RS-T91", must_not, "guides_agent", 1),
        gate.Pick("RS-T92", "suspicious-outbound", "guides_agent", 1),
        gate.Pick("RS-T93", must_not, "people_only", 0),
        gate.Pick("RS-T94", corpus.FALLBACK_ID, "fallback", 0),
    )
    for method in gate.GRADED_METHODS:
        failures = gate.gate_failures(method, "synthetic", scenarios, picks, rules,
                                      holdout_gates=False)
        assert [f for f in failures if f.startswith("G1 ")] == [
            f"G1 {method} synthetic: 3 guided picks are on the must-not list, "
            "1 left out (RS-T91 also Rules')"], method
        rep = gate.report(method, "synthetic", scenarios, picks, rules_picks=rules)
        assert (rep.must_not_guided, rep.must_not_counted) == (4, 3)
        assert rep.must_not_shared_with_rules == ("RS-T91",)
        # A pick on a must-not runbook that Rules does not guide on any scenario counts in full.
        alone = gate.gate_failures(method, "synthetic", scenarios, picks, (), holdout_gates=False)
        assert [f for f in alone if f.startswith("G1 ")] == [
            f"G1 {method} synthetic: 4 guided picks are on the must-not list"], method
        bare = gate.report(method, "synthetic", scenarios, picks)
        assert (bare.must_not_guided, bare.must_not_counted, bare.must_not_shared_with_rules) == (4, 4, ())
        assert "also Rules'" not in bare.line()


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


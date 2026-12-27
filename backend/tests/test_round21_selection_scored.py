"""R21-RBS part 2: Weighted score (SPEC 4.4), three stages with exact matches first.

Pure: the selector over the bundled built-ins (and a few hand-made runbooks), no store, no
model, no log source.
"""

from __future__ import annotations

import pytest

from app.config import RunbookSelectionConfig
from app.engine import runbook_select as rs
from app.engine.runbook_match import CaseFacts, MatchableRunbook
from app.engine.runbook_select import BASIS_AFTER, SelectionContext, SelectionInput, select
from app.engine.runbook_selection_eval import corpus, gate
from app.models import AppliesWhen, RunbookDefinition, RunbookStep


def _catalog() -> tuple[MatchableRunbook, ...]:
    return gate.builtin_catalogue()


def _rb(rid: str, *, priority: int = 50, mitre=(), header=(), **applies) -> MatchableRunbook:
    definition = RunbookDefinition(
        id=rid, title=rid.replace("-", " ").title(), summary="Synthetic runbook.", use_when="",
        applies_when=AppliesWhen(**applies), priority=priority, mitre=list(header),
        phases=["triage"], steps=[RunbookStep(id="s1", phase="triage", title="Look", kind="check")],
    )
    if mitre:
        definition = definition.model_copy(update={"applies_when": definition.applies_when.model_copy(
            update={"mitre": list(mitre)})})
    return MatchableRunbook(id=rid, version=1, definition=definition, origin="operator")


def _scored(facts: CaseFacts, catalog=None, *, source=(), operator=(), model=(), basis="before_verdict",
            **config) -> rs.Selection:
    inputs = SelectionInput(facts=facts, basis=basis, source_techniques=tuple(source),
                            operator_techniques=tuple(operator), model_techniques=tuple(model))
    return select(inputs, catalog if catalog is not None else _catalog(),
                  SelectionContext(config=RunbookSelectionConfig(**config), method="scored"))


def _factor(selection: rs.Selection, name: str):
    return next((f for f in selection.record.factors if f.name == name), None)


def test_factor_table_values() -> None:
    assert (rs.WEIGHT_RULE, rs.WEIGHT_APPLIES_WHEN, rs.WEIGHT_TECHNIQUE, rs.WEIGHT_TECHNIQUE_PARENT,
            rs.WEIGHT_TECHNIQUE_FAMILY, rs.WEIGHT_TACTIC, rs.WEIGHT_ENTITY_TYPE, rs.WEIGHT_SOURCE,
            rs.WEIGHT_SEVERITY, rs.PRIORITY_DIVISOR) == (0.60, 0.40, 0.50, 0.45, 0.35, 0.15, 0.08, 0.08,
                                                          0.04, 2000)
    assert rs.ORIGIN_MULTIPLIERS == {"operator": 1.0, "source": 0.8, "model": 0.8}
    cat = (_rb("acme-ssh", priority=60, rule_ids=["SSH-Fail"], entity_types=["ip"], severity_at_least="medium",
               sources=["src-1"]),)
    facts = CaseFacts(rule_values=("ssh fail",), entity_types=frozenset({"ip"}), severity="high",
                      source_ids=("src-1",), event_count=1)
    picked = _scored(facts, cat)
    names = [(f.name, f.weight) for f in picked.record.factors]
    # The rule matches under normalisation (not an exact match: the literal differs).
    assert names == [("rule", 0.6), ("entity_type", 0.08), ("severity", 0.04), ("source", 0.08),
                     ("priority", 0.03)]
    assert picked.record.score == 0.83 and picked.posture == "guides_agent" and picked.tier == 3


def test_exact_technique_beats_parent() -> None:
    cat = (_rb("parent", priority=50, mitre=["T1078"]), _rb("exact", priority=50, mitre=["T1078.004"]))
    picked = _scored(CaseFacts(rule_values=("x",)), cat, source=["T1078.004"])
    assert picked.winner.id == "exact"
    assert _factor(picked, "technique").weight == 0.4
    alt = {a.id: a.score for a in picked.record.alternatives}
    assert alt["parent"] == pytest.approx(0.36 + 0.025)


def test_best_technique_counts_once() -> None:
    many = _rb("many", mitre=[f"T1{n:03d}" for n in range(100, 140)] + ["T1110"])
    two = _rb("two", mitre=["T1110", "T1021"])
    picked = _scored(CaseFacts(rule_values=("x",)), (many, two), source=["T1110", "T1021"])
    scores = {picked.winner.id: picked.record.score, **{a.id: a.score for a in picked.record.alternatives}}
    assert scores["many"] == scores["two"]
    assert sum(1 for f in picked.record.factors if f.name.startswith("technique")) == 1


def test_origin_multipliers() -> None:
    cat = (_rb("brute", mitre=["T1110"]),)
    op = _scored(CaseFacts(rule_values=("x",)), cat, operator=["T1110"])
    src = _scored(CaseFacts(rule_values=("x",)), cat, source=["T1110"])
    off = _scored(CaseFacts(rule_values=("x",)), cat, source=["T1110"], use_source_techniques=False)
    assert _factor(op, "technique").weight == 0.5 and _factor(op, "technique").origin == "operator"
    assert _factor(src, "technique").weight == 0.4 and _factor(src, "technique").origin == "source"
    assert off.winner is None or off.winner.id != "brute"
    model = _scored(CaseFacts(rule_values=("x",), verdict="TRUE_POSITIVE"), cat, model=["T1110"], basis=BASIS_AFTER)
    assert _factor(model, "technique").origin == "model"
    # A model technique is read only after the verdict.
    before = _scored(CaseFacts(rule_values=("x",)), cat, model=["T1110"])
    assert before.winner is None or before.winner.id != "brute"


def test_tactic_is_not_structural() -> None:
    # T1110 and T1003 share the Credential Access tactic and no base id.
    cat = (_rb("dumper", priority=100, mitre=["T1003"], entity_types=["ip"]),)
    picked = _scored(CaseFacts(rule_values=("x",), entity_types=frozenset({"ip"})), cat, source=["T1110"],
                     min_score=0.2)
    assert _factor(picked, "tactic") is not None
    assert picked.posture != "guides_agent"


def test_model_technique_not_structural() -> None:
    cat = (_rb("brute", priority=100, mitre=["T1110"], entity_types=["ip"]),)
    picked = _scored(CaseFacts(rule_values=("x",), entity_types=frozenset({"ip"}), verdict="TRUE_POSITIVE"), cat,
                     model=["T1110"], basis=BASIS_AFTER, min_score=0.2)
    assert picked.winner.id == "brute" and picked.posture == "people_only"


def test_exact_match_always_confident() -> None:
    facts = CaseFacts(rule_values=("sshd",), entity_types=frozenset({"ip"}))
    for bar in (0.2, 0.5, 0.9):
        picked = _scored(facts, min_score=bar)
        assert (picked.winner.id, picked.posture) == ("brute-force-password-spray", "guides_agent")


def test_exact_match_wins_over_higher_non_exact() -> None:
    # The tie band: an exact match at 0.40 against a non-exact 0.395 of higher priority.
    exact = _rb("exact", priority=0, entity_types=["ip"])  # exact on entity type alone
    higher = _rb("higher", priority=100, mitre=["T1110"])  # 0.36 + 0.05 = 0.41 non-exact
    facts = CaseFacts(rule_values=("x",), entity_types=frozenset({"ip"}))
    picked = _scored(facts, (exact, higher), source=["T1110.001"])
    assert picked.winner.id == "exact" and picked.posture == "guides_agent"
    # A raised bar: an exact match below it against a non-exact above it.
    exact2 = _rb("exact2", priority=40, rule_ids=["acme-1"], entity_types=["ip"])
    other = _rb("other", priority=100, mitre=["T1110"], header=["T1110.001"])
    picked = _scored(CaseFacts(rule_values=("acme-1",), entity_types=frozenset({"ip"})), (exact2, other),
                     operator=["T1110.001"], min_score=0.70)
    assert picked.winner.id == "exact2" and picked.posture == "guides_agent"


def _every_input() -> list[SelectionInput]:
    import sys
    from pathlib import Path

    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import runbook_selection_golden as golden

    out = [corpus.scenario_selection_input(s) for s in corpus.load_scenarios(include_holdout=True)]
    for row in golden.load_table()["rows"]:
        facts = golden.facts_from_json(row["facts"])
        basis = "after_verdict" if row["moment"] == golden.MOMENT_AFTER else "before_verdict"
        out.append(SelectionInput(facts=facts, basis=basis))
    return out


@pytest.mark.parametrize("method", ["scored", "similar", "ai_shortlist"])
def test_guided_superset_of_rules(method: str) -> None:
    """RBS-D3: every case Rules guides is guided by B, C and D's code path, with an exact match,
    for every ``min_score`` from 0.20 to 0.90, before and after the verdict."""
    catalog = _catalog()
    inputs = _every_input()
    rules = [select(i, catalog, SelectionContext(method="rules")) for i in inputs]
    for bar in gate.G11_MIN_SCORES:
        ctx = SelectionContext(config=RunbookSelectionConfig(min_score=bar), method=method)
        for given, base in zip(inputs, rules):
            if base.posture != "guides_agent":
                continue
            picked = select(given, catalog, ctx)
            exact = {c.runbook.id for c in base.match_result.candidates if c.tier >= 1}
            assert picked.posture == "guides_agent", (method, bar, given.facts.rule_values)
            assert picked.winner.id in exact, (method, bar, given.facts.rule_values)


def test_post_verdict_model_technique_never_displaces_structural() -> None:
    structural = _rb("structural", priority=50, mitre=["T1566"])
    lifted = _rb("lifted", priority=100, mitre=["T1110"], entity_types=["user"])
    facts = CaseFacts(rule_values=("x",), entity_types=frozenset({"user"}), verdict="TRUE_POSITIVE")
    picked = _scored(facts, (structural, lifted), source=["T1566"], model=["T1110"], basis=BASIS_AFTER)
    # lifted scores 0.40 + 0.08 + 0.05 = 0.53 on a model technique; structural 0.40 + 0.025.
    assert picked.winner.id == "structural" and picked.posture == "guides_agent"


def test_people_only_floor() -> None:
    cat = (_rb("weak", priority=0, mitre=["T1003"]),)  # a tactic only: 0.12 from the source
    low = _scored(CaseFacts(rule_values=("x",)), cat, source=["T1110"], min_score=0.2)
    assert low.posture == "people_only" and low.record.score == 0.12
    high = _scored(CaseFacts(rule_values=("x",)), cat, source=["T1110"], min_score=0.4)
    assert high.posture == "fallback" and high.winner.id == "generic-incident" if high.winner else True


def test_ties_by_priority_then_id_flagged() -> None:
    a = _rb("bbb", priority=50, mitre=["T1110"])
    b = _rb("aaa", priority=50, mitre=["T1110"])
    c = _rb("ccc", priority=51, mitre=["T1110"])  # 0.0005 more: inside the band, higher priority
    picked = _scored(CaseFacts(rule_values=("x",)), (a, b, c), source=["T1110"])
    assert picked.winner.id == "ccc" and picked.tied == 0
    picked = _scored(CaseFacts(rule_values=("x",)), (a, b), source=["T1110"])
    assert picked.winner.id == "aaa" and picked.tied == 2 and picked.explanation.tie


def test_rounding_half_up_4_decimals() -> None:
    assert rs.round4(0.00005) == 0.0001
    assert rs.round4(0.12345) == 0.1235
    assert rs.round4(0.36) == 0.36
    assert rs.round4(51 / 2000) == 0.0255


def test_gates_exclude_contradicted_criteria() -> None:
    cat = (_rb("hosts", priority=100, mitre=["T1110"], entity_types=["host"]),)
    picked = _scored(CaseFacts(rule_values=("x",), entity_types=frozenset({"ip"})), cat, source=["T1110"])
    assert picked.winner is None or picked.winner.id != "hosts"
    cat = (_rb("verdicts", priority=100, mitre=["T1110"], verdicts=["TRUE_POSITIVE"]),)
    picked = _scored(CaseFacts(rule_values=("x",)), cat, source=["T1110"])
    assert picked.winner is None or picked.winner.id != "verdicts"


def test_pending_tolerated_only_behind_evidence() -> None:
    cat = (_rb("tagged", priority=100, entity_types=["ip"], any_tags=["vip"], mitre=["T1110"]),)
    with_evidence = _scored(CaseFacts(rule_values=("x",), entity_types=frozenset({"ip"})), cat, source=["T1110"])
    assert with_evidence.winner.id == "tagged"
    without = _scored(CaseFacts(rule_values=("x",), entity_types=frozenset({"ip"})), cat, min_score=0.2)
    assert without.winner is None or without.winner.id != "tagged"


def test_people_only_never_reaches_the_prompt() -> None:
    from app.agents.investigator import GUIDANCE_PEOPLE_ONLY, guidance_from_selection
    from app.config import Preferences

    cat = (_rb("weak", priority=0, mitre=["T1003"]),)
    picked = _scored(CaseFacts(rule_values=("x",)), cat, source=["T1110"], min_score=0.2)
    guidance = guidance_from_selection(picked, Preferences())
    assert guidance.status == GUIDANCE_PEOPLE_ONLY and guidance.text is None and not guidance.selected
    assert not guidance.retrieval_queries


def test_worked_example_case_000041() -> None:
    """SPEC 4.4: rule LP-ES-RISK-1002 (no built-in names it), entity ip, source techniques T1110
    and T1021.001: Brute force scores 0.505 and guides, tier 2."""
    picked = _scored(CaseFacts(rule_values=("LP-ES-RISK-1002",), entity_types=frozenset({"ip"})),
                     source=["T1110", "T1021.001"])
    assert (picked.winner.id, picked.posture, picked.tier, picked.record.score) == (
        "brute-force-password-spray", "guides_agent", 2, 0.505)
    assert rs.describe_selection(picked) == (
        "Chosen by Weighted score: 0.505 against a bar of 0.4, from technique T1110, entity type ip and "
        "priority 50.")


def test_shared_rule_example_identity_signin() -> None:
    facts = CaseFacts(rule_values=("identity_signin",), entity_types=frozenset({"user"}))
    rules = select(SelectionInput(facts=facts, source_techniques=("T1078.004",)), _catalog(),
                   SelectionContext(method="rules"))
    assert rules.winner.id == "compromised-account"
    picked = _scored(facts, source=["T1078.004"])
    assert (picked.winner.id, picked.record.score, picked.record.runner_up, picked.record.runner_up_score) == (
        "cloud-identity-keys", 1.441, "compromised-account", 1.402)
    assert picked.posture == "guides_agent"


def test_record_shape() -> None:
    picked = _scored(CaseFacts(rule_values=("sshd",), entity_types=frozenset({"ip"})))
    rec = picked.record
    assert rec.method == "scored" and rec.weights_version == 1 and rec.bar == 0.4
    assert rec.exact_matches == 1 and rec.basis == "before_verdict"
    assert len(rec.alternatives) <= 3 and len(rec.factors) <= 10
    assert rec.model_dump(mode="json")["factors"][0]["name"] == "rule"

"""R21-RBS part 2: attachment, the picker and the ledger through the selector (SPEC 4.8, 5.5).

The pure plan over the bundled built-ins and a few operator runbooks, and the attachment path
on the in-memory app state.
"""

from __future__ import annotations

from typing import Any

import pytest

from app.config import RunbookSelectionConfig
from app.constants import CaseStatus, EntityType, SourceSurface
from app.engine import runbook_runs as R
from app.engine.runbook_match import CaseFacts, MatchableRunbook
from app.engine.runbook_select import SelectionContext, SelectionInput
from app.engine.runbook_selection_eval import gate
from app.models import (
    AppliesWhen,
    Case,
    CaseSelectionFacts,
    Entity,
    LookupResult,
    RecordedGuidance,
    RunbookDefinition,
    RunbookStep,
)
from app.state import AppState

from tests.test_round21_selection_contract import scored_available  # noqa: F401 (fixture)

BRUTE = "brute-force-password-spray"
GENERIC = "generic-incident"


@pytest.fixture(autouse=True)
def _no_lookups(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_execute(state, case, template, *, ran_by, now=None, events=None, load_events=True):
        return LookupResult(tool=template.tool, status="empty", count=0, ran_at="2026-12-23T10:00:00Z",
                            ran_by=ran_by, facts=[{"label": "Events", "value": "0"}])

    monkeypatch.setattr(R, "execute_lookup", fake_execute)


def _rb(rid: str, *, priority: int = 50, mitre=(), **applies) -> MatchableRunbook:
    definition = RunbookDefinition(
        id=rid, title=rid.replace("-", " ").title(), summary="Synthetic runbook.",
        applies_when=AppliesWhen(mitre=list(mitre), **applies), priority=priority, phases=["triage"],
        steps=[RunbookStep(id="s1", phase="triage", title="Look", kind="check")],
    )
    return MatchableRunbook(id=rid, version=1, definition=definition, origin="operator")


def _catalog(*extra: MatchableRunbook) -> R.RunbookCatalog:
    builtins = gate.builtin_catalogue()
    return R.RunbookCatalog(builtins=builtins, operator=tuple(extra), replaced=frozenset(),
                            matchable=tuple([*builtins, *extra]))


def _case(case_id: str = "case-1", *, rule: str = "sshd", status: CaseStatus = CaseStatus.NEEDS_HUMAN,
          **kw: Any) -> Case:
    base: dict[str, Any] = dict(
        case_id=case_id, cluster_signature=f"sig-{case_id}", source_surface=SourceSurface.INVESTIGATE,
        rule_ids=[rule], entity=Entity(type=EntityType.IP, value="203.0.113.7"), status=status,
        case_number=f"CASE-{case_id[-3:]}",
    )
    base.update(kw)
    return Case(**base)


async def _with_method(state: AppState, mode: str) -> None:
    prefs = state.prefs
    await state.update_prefs(prefs.model_copy(update={"runbooks": prefs.runbooks.model_copy(update={
        "selection": RunbookSelectionConfig(mode=mode)})}))


def _ctx(method: str, **config) -> SelectionContext:
    return SelectionContext(config=RunbookSelectionConfig(**config), method=method)


# --------------------------------------------------------------------------- #
# The pure plan
# --------------------------------------------------------------------------- #
def test_rules_plan_unchanged() -> None:
    catalog = _catalog()
    facts = CaseFacts(rule_values=("sshd",), entity_types=frozenset({"ip"}))
    plain = R.plan_attachment(facts, catalog, (), fallback=True)
    ruled = R.plan_attachment(facts, catalog, (), fallback=True, context=_ctx("rules"),
                              inputs=SelectionInput(facts=facts, basis="after_verdict"))
    assert plain.entry.id == ruled.entry.id == BRUTE and plain.explanation == ruled.explanation
    assert plain.selection is None and ruled.selection.record.method == "rules"


def test_people_only_takes_the_fallback_place() -> None:
    weak = _rb("weak", priority=100, mitre=["T1003"])
    catalog = _catalog(weak)
    facts = CaseFacts(rule_values=("x",), verdict="TRUE_POSITIVE")
    inputs = SelectionInput(facts=facts, basis="after_verdict", source_techniques=("T1110",))
    plan = R.plan_attachment(facts, catalog, (), fallback=True, context=_ctx("scored", min_score=0.2), inputs=inputs)
    assert plan.entry.id == "weak" and plan.posture == "people_only"
    # On a case that already has a run, a people-only pick never stacks.
    existing = (_run("generic-incident", attached_by="fallback", tier=0),)
    assert R.plan_attachment(facts, catalog, existing, fallback=True, context=_ctx("scored", min_score=0.2),
                             inputs=inputs) is None


def _run(runbook_id: str, *, attached_by: str = "rule", tier: int = 3, posture: str | None = None) -> Any:
    from app.models import RunbookRun

    reason: dict[str, Any] = {"tier": tier, "matched": [], "missed": [], "tie": False}
    if posture is not None:
        reason["selection"] = {"method": "scored", "posture": posture, "basis": "after_verdict"}
    item = next(e for e in gate.builtin_catalogue() if e.id == GENERIC)
    return RunbookRun(run_id=f"run-{runbook_id}", case_id="case-1", runbook_id=runbook_id, version=1,
                      snapshot=item.definition, attached_by=attached_by, attached_reason=reason,
                      attached_at="2026-12-23T00:00:00Z", attached_actor="runbook_selector")


def test_people_only_existing_tier_zero() -> None:
    assert R._existing_tier(_run("x", tier=2, posture="people_only")) == 0  # noqa: SLF001
    assert R._existing_tier(_run("x", tier=2, posture="guides_agent")) == 2  # noqa: SLF001
    assert R._existing_tier(_run("x", attached_by="person", tier=0)) == 3  # noqa: SLF001


def test_method_change_then_trigger_follows_stacking_rule() -> None:
    """A later trigger under another method stacks only a confident pick of a higher tier, never
    a people-only one (RBS-D5)."""
    strong = _rb("strong", priority=60, mitre=["T1110"])
    catalog = _catalog(strong)
    facts = CaseFacts(rule_values=("unknown-rule",), verdict="TRUE_POSITIVE")
    inputs = SelectionInput(facts=facts, basis="after_verdict", source_techniques=("T1110",))
    fallback_run = (_run(GENERIC, attached_by="fallback", tier=0),)
    plan = R.plan_attachment(facts, catalog, fallback_run, fallback=True, context=_ctx("scored"), inputs=inputs)
    assert plan is not None and plan.posture == "guides_agent" and plan.tier >= 1
    # A tier 3 run already there: a tier 2 confident pick does not stack.
    ruled = (_run(BRUTE, tier=3),)
    assert R.plan_attachment(facts, catalog, ruled, fallback=True, context=_ctx("scored"), inputs=inputs) is None


def _guided(runbook_id: str | None, *, posture: str = "guides_agent") -> Case:
    return _case(selection_facts=CaseSelectionFacts(recorded_at="x", guidance=RecordedGuidance(
        runbook_id=runbook_id, version=1 if runbook_id else None, method="scored", posture=posture)))


def _scored_plan(facts: CaseFacts, catalog: R.RunbookCatalog, **config: Any) -> R.AttachmentPlan:
    plan = R.plan_attachment(facts, catalog, (), fallback=True, context=_ctx("scored", **config),
                             inputs=SelectionInput(facts=facts, basis="after_verdict"))
    assert plan is not None
    return plan


def test_guided_investigation_true_when_same_runbook() -> None:
    facts = CaseFacts(rule_values=("sshd",), entity_types=frozenset({"ip"}))
    plan = _scored_plan(facts, _catalog())
    record = R.attachment_record(plan, _guided(BRUTE))
    assert record["guided_investigation"] is True and record["guided_by"] == BRUTE


def test_guided_investigation_false_when_verdicts_criterion_attaches_after() -> None:
    """A runbook its ``verdicts`` criterion keeps out before the verdict attaches after it: the
    record says the investigation was not guided by it and names the runbook that was (or null)."""
    after = _rb("after-verdict", priority=100, rule_ids=["acme_rule"], verdicts=["TRUE_POSITIVE"])
    before = CaseFacts(rule_values=("acme_rule",), entity_types=frozenset({"ip"}))
    assert R.plan_attachment(before, _catalog(after), (), fallback=False, context=_ctx("scored"),
                             inputs=SelectionInput(facts=before, basis="before_verdict")) is None
    facts = CaseFacts(rule_values=("acme_rule",), entity_types=frozenset({"ip"}), verdict="TRUE_POSITIVE")
    plan = _scored_plan(facts, _catalog(after))
    assert plan.entry.id == "after-verdict"
    record = R.attachment_record(plan, _guided(BRUTE))
    assert record["guided_investigation"] is False and record["guided_by"] == BRUTE
    record = R.attachment_record(plan, _guided(None))
    assert record["guided_investigation"] is False and record["guided_by"] is None


def test_guided_runbook_attached_people_only_records_true() -> None:
    """The reverse direction: the runbook that guided attaches after the verdict for people only."""
    weak = _rb("weak", priority=100, mitre=["T1003"])
    facts = CaseFacts(rule_values=("x",), verdict="TRUE_POSITIVE")
    plan = R.plan_attachment(facts, _catalog(weak), (), fallback=True, context=_ctx("scored", min_score=0.2),
                             inputs=SelectionInput(facts=facts, basis="after_verdict", source_techniques=("T1110",)))
    assert plan is not None and plan.posture == "people_only"
    record = R.attachment_record(plan, _guided("weak"))
    assert record["posture"] == "people_only" and record["guided_investigation"] is True


def test_guided_investigation_null_without_recorded_guidance() -> None:
    facts = CaseFacts(rule_values=("sshd",), entity_types=frozenset({"ip"}))
    record = R.attachment_record(_scored_plan(facts, _catalog()), _case())
    assert record["guided_investigation"] is None and record["guided_by"] is None


# --------------------------------------------------------------------------- #
# The attachment path
# --------------------------------------------------------------------------- #
async def _scored_run(state: AppState, case_id: str) -> tuple[Case, Any]:
    await _with_method(state, "scored")
    case = _case(case_id, selection_facts=CaseSelectionFacts(recorded_at="2026-12-23T00:00:00Z",
                                                             guidance=RecordedGuidance(
                                                                 runbook_id=BRUTE, version=1, method="scored",
                                                                 posture="guides_agent")))
    await state.cases.save(case)
    run = await R.reevaluate_case(state, case, trigger="test")
    assert run is not None and run.runbook_id == BRUTE and run.attached_by == "rule"
    return case, run


@pytest.mark.asyncio
@pytest.mark.usefixtures("scored_available")
async def test_attached_reason_has_selection(app_state: AppState) -> None:
    _case_, run = await _scored_run(app_state, "case-a1")
    selection = run.attached_reason["selection"]
    assert selection["method"] == "scored" and selection["posture"] == "guides_agent"
    assert selection["basis"] == "after_verdict" and selection["weights_version"] == 1
    assert selection["guided_investigation"] is True and selection["guided_by"] == BRUTE
    # The match explanation keeps its place beside it.
    assert run.attached_reason["tier"] == 3 and "matched" in run.attached_reason


@pytest.mark.asyncio
@pytest.mark.usefixtures("scored_available")
async def test_attachment_row_carries_method_and_posture(app_state: AppState) -> None:
    case, _run = await _scored_run(app_state, "case-a2")
    rows = [r for r in await app_state.audit.records_for_case(case.case_id) if r.get("action") == "run.attached"]
    tool_input = rows[-1]["tool_input"]
    assert tool_input["selection_method"] == "scored" and tool_input["posture"] == "guides_agent"
    assert tool_input["guided_investigation"] is True and tool_input["guided_by"] == BRUTE
    assert tool_input["trigger"] == "test" and tool_input["tier"] == 3
    assert "Chosen by Weighted score" in rows[-1]["result_summary"]


@pytest.mark.asyncio
async def test_rules_attachment_records_a_rules_record(app_state: AppState) -> None:
    case = _case("case-2")
    await app_state.cases.save(case)
    run = await R.reevaluate_case(app_state, case, trigger="test")
    assert run.attached_reason["selection"]["method"] == "rules"
    assert run.attached_reason["selection"]["guided_investigation"] is None
    rows = [r for r in await app_state.audit.records_for_case(case.case_id) if r.get("action") == "run.attached"]
    assert "Matched rule sshd" in rows[-1]["result_summary"]


@pytest.mark.asyncio
@pytest.mark.usefixtures("scored_available")
async def test_ledger_row_selection_fields(app_state: AppState) -> None:
    await _with_method(app_state, "scored")
    case = _case("case-3")
    await app_state.cases.save(case)
    run = await R.reevaluate_case(app_state, case, trigger="test")
    row = R._ledger_row(run)  # noqa: SLF001
    assert row.selection_method == "scored" and row.selection_posture == "guides_agent"
    assert row.weights_version == 1 and isinstance(row.alternatives, list)
    assert all(set(a) == {"id", "tier"} for a in row.alternatives)
    person = run.model_copy(update={"attached_by": "person"})
    blank = R._ledger_row(person)  # noqa: SLF001
    assert blank.selection_method is None and blank.alternatives == []


@pytest.mark.asyncio
@pytest.mark.parametrize("mode", ["rules", "scored"])
async def test_reevaluate_is_idempotent_under_every_method(app_state: AppState, mode: str) -> None:
    await _with_method(app_state, mode)
    case = _case(f"case-i{mode}")
    await app_state.cases.save(case)
    assert await R.reevaluate_case(app_state, case, trigger="t") is not None
    for _ in range(3):
        assert await R.reevaluate_case(app_state, case, trigger="again") is None
    assert len((await app_state.runbook_runs.get(case.case_id)).runs) == 1


@pytest.mark.asyncio
@pytest.mark.usefixtures("scored_available")
async def test_candidates_best_by_method(app_state: AppState) -> None:
    await _with_method(app_state, "scored")
    case = _case("case-5", rule="identity_signin", entity=Entity(type=EntityType.USER, value="amy"),
                 selection_facts=CaseSelectionFacts(recorded_at="2026-12-23T00:00:00Z",
                                                    source_techniques=["T1078.004"]))
    await app_state.cases.save(case)
    cands = await R.candidates_for_case(app_state, case)
    best = next(c for c in cands if c.group == "best")
    assert best.id == "cloud-identity-keys"
    assert best.selection is not None and best.selection.method == "scored"
    assert all(c.selection is None for c in cands if c.group != "best")


@pytest.mark.asyncio
async def test_candidates_rules_unchanged_with_rbt_fix(app_state: AppState) -> None:
    case = _case("case-6", rule="identity_signin", entity=Entity(type=EntityType.USER, value="amy"),
                 selection_facts=CaseSelectionFacts(recorded_at="x", source_techniques=["T1078.004"]))
    await app_state.cases.save(case)
    cands = await R.candidates_for_case(app_state, case)
    best = next(c for c in cands if c.group == "best")
    assert best.id == "compromised-account" and best.selection.method == "rules"
    assert [c.id for c in cands if c.group == "other"][:1] == ["cloud-identity-keys"]


def test_demo_seeded_runs_stay_rules() -> None:
    """Seeding plans with no context: Rules, and no selection record."""
    facts = CaseFacts(rule_values=("sshd",), entity_types=frozenset({"ip"}))
    plan = R.plan_attachment(facts, _catalog(), (), fallback=True)
    assert plan.selection is None and plan.entry.id == BRUTE


def test_performance_counts_people_only_apart() -> None:
    from types import SimpleNamespace

    from app.engine import runbook_performance as perf
    from app.models import RunbookMetricsCohort

    rows = [SimpleNamespace(runbook_id="x", version=1, attached_by="rule", status="active",
                            started_at="2026-12-20T00:00:00Z", completed_at=None, selection_posture=posture,
                            skipped_step_ids=[], step_durations={})
            for posture in ("people_only", "guides_agent", None)]
    out = perf.fold(runbook_id="x", rows=rows, definitions={}, cases=[], completed_case_ids=set(),
                    mttr=lambda _cases: RunbookMetricsCohort(), in_window=lambda _r: True)
    assert out.attached_by.get("rule") == 3 and out.attached_people_only == 1

"""R21-RBS part 3: "Suggest a runbook" offers the AI the code's shortlist (SPEC 4.6.2, RBS-D15).

The pool is the top 8 of the code ranking (Weighted score and Similar description fused), filled
up to 8 by title, so a large library still offers the runbook that fits instead of the first 40
by title. The call itself (one gateway call on the ``runbook`` surface, the prompt, the parse,
never an attachment) is unchanged, and the Demo answer says how it chose.
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from app.agents.prompts import RUNBOOK_SUGGEST_SYSTEM_MARKER, build_runbook_suggest_messages
from app.config import Preferences
from app.constants import CaseStatus, EntityType, SourceSurface
from app.engine import runbook_runs as R
from app.engine import runbook_select as RS
from app.engine.runbook_match import CaseFacts, MatchableRunbook
from app.engine.runbook_runs import RunbookCatalog
from app.engine.runbook_select import SelectionContext, SelectionInput
from app.llm.providers import CompletionResult
from app.models import AppliesWhen, Case, Entity, RunbookDefinition, RunbookStep


def _rb(rid: str, title: str, *, summary: str = "Unrelated procedure.", use_when: str = "Never.",
        mitre: list[str] | None = None, always: bool = False) -> MatchableRunbook:
    definition = RunbookDefinition(
        id=rid, title=title, summary=summary, use_when=use_when,
        applies_when=AppliesWhen(mitre=mitre or [], always=always), priority=50, phases=["triage"],
        steps=[RunbookStep(id="s1", phase="triage", title="t", kind="check")])
    return MatchableRunbook(id=rid, version=1, definition=definition, origin="operator")


#: The runbook that fits: titled late in the alphabet, so a pool cut by title would leave it out.
FIT = _rb("zz-kerberos", "Zulu Kerberos ticket forging", summary="Forged Kerberos golden tickets.",
          use_when="Use when a golden ticket or forged Kerberos ticket appears.", mitre=["T1558"])
CLOSE = _rb("zy-cert", "Zulu certificate theft", summary="Stolen signing certificates.",
            use_when="Use when a certificate is exported.", mitre=["T1649"])


def _noise(count: int) -> list[MatchableRunbook]:
    return [_rb(f"noise-{i:03d}", f"Alpha noise {i:03d}", summary=f"Routine housekeeping {i:03d}.",
                mitre=["T1003"]) for i in range(count)]


def _inputs(**kw: Any) -> SelectionInput:
    base: dict[str, Any] = dict(facts=CaseFacts(rule_values=("kerberos_golden_ticket",)), basis="after_verdict",
                                rule_names=("Kerberos golden ticket forged on a domain controller",),
                                model_techniques=("T1558",))
    base.update(kw)
    return SelectionInput(**base)


def _ctx() -> SelectionContext:
    return RS.context_from_prefs(Preferences())


def test_pool_is_code_ranked_top_8() -> None:
    catalog = [*_noise(20), CLOSE, FIT]
    pool = RS.suggestion_pool(_inputs(), catalog, _ctx())
    assert len(pool) == RS.SUGGESTION_POOL_SIZE == 8
    assert pool[0].id == FIT.id
    # The rest fill by title: the noise runbooks in title order, never the ranking's tail first.
    filled = [item.id for item in pool[1:] if item.id.startswith("noise-")]
    assert filled == sorted(filled)


def test_pool_fills_by_title() -> None:
    catalog = list(reversed(_noise(12)))
    unmatched = _inputs(facts=CaseFacts(rule_values=("nothing_matches_this",)), rule_names=(), model_techniques=())
    pool = RS.suggestion_pool(unmatched, catalog, _ctx())
    assert [item.id for item in pool] == [f"noise-{i:03d}" for i in range(8)]
    # Fewer than 8 runbooks: every one is offered.
    assert len(RS.suggestion_pool(unmatched, _noise(3), _ctx())) == 3


def test_pool_never_offers_the_fallback() -> None:
    fallback = _rb("aaa-generic", "Aaa generic incident", always=True)
    pool = RS.suggestion_pool(_inputs(), [fallback, *_noise(4)], _ctx())
    assert fallback.id not in {item.id for item in pool}
    assert RS.suggestion_pool(_inputs(), [fallback], _ctx()) == ()


def test_library_of_200_offers_relevant_runbook() -> None:
    catalog = [*_noise(198), CLOSE, FIT]
    by_title = sorted(catalog, key=lambda e: (e.definition.title.casefold(), e.id))
    # The old pool, the first 40 by title, would not have held the runbook that fits.
    assert FIT.id not in {item.id for item in by_title[:R.SUGGEST_MAX_CANDIDATES]}
    pool = RS.suggestion_pool(_inputs(), catalog, _ctx())
    assert pool[0].id == FIT.id and len(pool) == 8


# --------------------------------------------------------------------------- #
# The call, end to end on the app state
# --------------------------------------------------------------------------- #
class FakeGateway:
    def __init__(self, text: str) -> None:
        self.text = text
        self.calls: list[dict[str, Any]] = []

    async def complete(self, role, messages, model_cfg, **kw):
        self.calls.append({"role": role, "messages": messages, "model": model_cfg, **kw})
        return CompletionResult(text=self.text, prompt_tokens=10, completion_tokens=5, model="gpt-test")


def _case(case_id: str = "case-sugg-rbs") -> Case:
    return Case(case_id=case_id, cluster_signature=f"sig-{case_id}", source_surface=SourceSurface.INVESTIGATE,
                rule_ids=["kerberos_golden_ticket"], mitre=["T1558.001"],
                entity=Entity(type=EntityType.HOST, value="dc-01"), status=CaseStatus.NEEDS_HUMAN,
                title="Kerberos golden ticket forged on a domain controller")


def _library(monkeypatch: pytest.MonkeyPatch, entries: list[MatchableRunbook]) -> None:
    catalog = RunbookCatalog(builtins=(), operator=tuple(entries), replaced=frozenset(), matchable=tuple(entries))

    async def fake_load(_state: Any) -> RunbookCatalog:
        return catalog

    monkeypatch.setattr(R, "load_catalog", fake_load)


@pytest.mark.asyncio
async def test_call_contract_unchanged(app_state, monkeypatch) -> None:
    _library(monkeypatch, [*_noise(198), CLOSE, FIT])
    gateway = FakeGateway('{"runbook_id": "zz-kerberos", "reason": "Forged ticket on a domain controller."}')
    monkeypatch.setattr(R, "_gateway", lambda _state: gateway)
    case = _case()
    await app_state.cases.save(case)
    suggestion = await R.suggest_runbook(app_state, case, actor="asha", dry_run=False, can_see_cost=True)
    # One gateway call on the runbook surface with the suggestion prompt, as before.
    assert len(gateway.calls) == 1
    call = gateway.calls[0]
    assert call["surface"] == "runbook"
    assert call["messages"][0]["content"].startswith(RUNBOOK_SUGGEST_SYSTEM_MARKER)
    offered = R._suggest_candidate_ids(call["messages"][-1]["content"])
    assert len(offered) == 8 and offered[0] == FIT.id
    # The answer is parsed as before and never attached.
    assert suggestion.candidate is not None and suggestion.candidate.id == FIT.id
    assert suggestion.candidate.group == "suggested"
    assert (await app_state.runbook_runs.get(case.case_id)).runs == ()
    # An answer outside the pool is no suggestion.
    off = FakeGateway('{"runbook_id": "noise-150", "reason": "x"}')
    monkeypatch.setattr(R, "_gateway", lambda _state: off)
    assert (await R.suggest_runbook(app_state, case, actor="asha", dry_run=False, can_see_cost=True)).candidate is None


@pytest.mark.asyncio
async def test_dry_run_estimates_without_a_call(app_state, monkeypatch) -> None:
    _library(monkeypatch, [*_noise(10), FIT])
    gateway = FakeGateway("{}")
    monkeypatch.setattr(R, "_gateway", lambda _state: gateway)
    case = _case("case-sugg-dry")
    await app_state.cases.save(case)
    estimate = await R.suggest_runbook(app_state, case, actor="asha", dry_run=True, can_see_cost=True)
    assert estimate.estimate is not None and gateway.calls == []


def test_demo_suggestion_reason() -> None:
    pool = RS.suggestion_pool(_inputs(), [*_noise(20), CLOSE, FIT], _ctx())
    payload = [{"id": e.id, "title": e.definition.title, "summary": e.definition.summary,
                "use_when": e.definition.use_when} for e in pool]
    messages = build_runbook_suggest_messages(candidates=payload, case_context={"rule_ids": ["kerberos_golden_ticket"]})
    answer = json.loads(R.demo_runbook_ai_answer(messages))
    assert answer["runbook_id"] == pool[0].id == FIT.id
    assert answer["reason"] == R.DEMO_SUGGESTION_REASON
    assert "shortlist code ranked" in R.DEMO_SUGGESTION_REASON

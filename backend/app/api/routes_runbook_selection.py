"""Runbook selection: what each method would choose (Round 21, R21-RBS SPEC 5.3).

Three read routes, none of which calls a model, writes anything or is audited:

* ``GET /api/cases/{case_id}/runbooks/selection`` (``runbooks:read``, ``cases:read``): each
  method's pick on the case now, after the verdict, over the active stack's catalogue (the
  Demo catalogue the case was attached from while Demo Mode is on). A case created before
  selection facts were recorded carries the honesty line.
* ``POST /api/runbook-selection/compare`` (``runbooks:read``, ``cases:read``; the AI estimate's
  dollars need ``cost:view``): every method over the last 500 cases of 30 days (Event activity
  left out), before the verdict, in a worker thread under the process limiter of 2 it shares
  with the non-Rules previews (``429 runbook_compare_busy``), with a 30 s cache per viewer and
  body. In Demo Mode it compares the built-ins as they ship (without the Demo rule mapping) plus
  the Demo's published runbooks, and says so.
* ``GET /api/runbook-selection/trials-affected`` (``settings:read``; titles also need
  ``runbooks:read``): the running runbook trials of the real store a change of method would end
  (the investigator log access comparison never counts), listing those the viewer may open and
  counting the rest in ``hidden``. While Demo Mode is on: ``demo`` true and nothing listed (a
  change of method made in the Demo is held there and ends no trial).

``decide()`` is never imported (#3); no model call (#6); no log read (#1).
"""

from __future__ import annotations

import logging
import time
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request

from ..config import RUNBOOK_SELECTION_AVAILABLE_MODES, Preferences
from ..constants import Role
from ..engine import runbook_catalog as catalog
from ..engine import runbook_runs as runs_engine
from ..engine import runbook_trial as RT
from ..engine.runbook_match import MatchableRunbook, matchable_catalog
from ..engine.runbook_select import (
    METHOD_LABELS,
    SELECTION_METHODS,
    SelectionBusy,
    SelectionContext,
    select_all,
    selection_input_from_case,
    selection_work_slot,
)
from ..models import (
    CaseSelectionComparison,
    MethodPick,
    MethodPickBrief,
    SelectionCompareBody,
    SelectionComparison,
    SelectionDifference,
    SelectionMethodSummary,
    SelectionTrialRef,
    SelectionTrialsAffected,
)
from ..state import AppState
from .deps import current_username, get_state, require_permission, resolve_grants

logger = logging.getLogger("tlsoc.api.runbook_selection")

router = APIRouter(prefix="/api")

COMPARE_WINDOW_DAYS = 30
COMPARE_MAX_CASES = 500
COMPARE_DIFFERENCES_MAX = 50
COMPARE_CACHE_SECONDS = 30.0
_COMPARE_CACHE_MAX = 64
#: The expected size of AI picks' call (SPEC 5.3): about 1,800 prompt tokens and 120 out.
AI_ESTIMATE_PROMPT_TOKENS = 1_800
AI_ESTIMATE_COMPLETION_TOKENS = 120
_COMPARE_CACHE: dict[tuple[Any, ...], tuple[float, SelectionComparison]] = {}

CASE_HONESTY_LINE = (
    "This case was created before rule names and techniques were recorded, so Weighted score, "
    "Similar description and AI picks from a shortlist see only its rule values here."
)
DEMO_NOTE = (
    "Demo mode: compared on the built-in runbooks as they ship, without the Demo's own rule "
    "mapping, so Rules shows what a new deployment would get."
)


def _honesty_line(missing: int, total: int) -> str:
    return (f"{missing:,} of {total:,} cases were created before rule names and techniques were recorded. "
            "On those, Weighted score, Similar description and AI picks from a shortlist see only rule "
            "values, so they choose less often than they will on new cases.")


def _http(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def _require_runbooks_on(prefs: Any) -> None:
    if not bool(getattr(getattr(prefs, "runbooks", None), "enabled", True)):
        raise _http(409, "runbook_state", "Runbooks are turned off in Settings.")


def _context(prefs: Any) -> SelectionContext:
    runbooks = getattr(prefs, "runbooks", None)
    return SelectionContext(config=getattr(runbooks, "selection", None),
                            fallback=bool(getattr(runbooks, "fallback", True)))


def _in_force(prefs: Any) -> str:
    return _context(prefs).effective_method


def _pick(method: str, selection: Any) -> MethodPick:
    winner = selection.winner
    return MethodPick(
        method=method,  # type: ignore[arg-type]
        runbook_id=winner.id if winner is not None else None,
        title=winner.title if winner is not None else "",
        version=winner.version if winner is not None else None,
        posture=selection.posture,
        needs_ai=bool(selection.needs_model),
        available=method in RUNBOOK_SELECTION_AVAILABLE_MODES,
        record=selection.record,
    )


# --------------------------------------------------------------------------- #
# One case
# --------------------------------------------------------------------------- #
@router.get("/cases/{case_id}/runbooks/selection", response_model=CaseSelectionComparison)
async def get_case_selection(
    case_id: str,
    state: AppState = Depends(get_state),
    _=Depends(require_permission("runbooks", "read")),
    __=Depends(require_permission("cases", "read")),
) -> CaseSelectionComparison:
    """What each method would choose on the case now, after its verdict, at $0. AI picks'
    close call says the AI would be asked (``needs_ai``); it is never asked here."""
    prefs = state.execution_prefs
    _require_runbooks_on(prefs)
    case = await state.cases.get(case_id)
    if case is None:
        raise _http(404, "case_not_found", "Case not found.")
    try:
        loaded = await runs_engine.load_catalog(state)
    except Exception as exc:  # noqa: BLE001
        raise runs_engine.map_store_error(exc) from exc
    inputs = selection_input_from_case(case, prefs, pre_verdict=False,
                                       source_types=runs_engine._source_types(prefs))  # noqa: SLF001
    picks = select_all(inputs, loaded.matchable, _context(prefs))
    return CaseSelectionComparison(
        case_id=str(case.case_id), in_force=_in_force(prefs),  # type: ignore[arg-type]
        facts_recorded=inputs.facts_recorded,
        picks=[_pick(m, picks[m]) for m in SELECTION_METHODS],
        note=None if inputs.facts_recorded else CASE_HONESTY_LINE,
        available_methods=list(RUNBOOK_SELECTION_AVAILABLE_MODES),  # type: ignore[arg-type]
    )


# --------------------------------------------------------------------------- #
# Settings Compare
# --------------------------------------------------------------------------- #
def _draft_prefs(prefs: Preferences, settings: dict[str, Any] | None) -> Preferences:
    """``prefs`` with an unsaved ``runbooks.selection`` draft, checked as a settings write is
    (the 422 sentences of SPEC 5.1)."""
    if settings is None:
        return prefs
    from .runbook_selection_settings import reject_out_of_range_runbook_selection

    block = settings.get("runbooks", {}).get("selection") if isinstance(settings.get("runbooks"), dict) \
        else settings.get("selection", settings)
    reject_out_of_range_runbook_selection(block)
    if not isinstance(block, dict):
        return prefs
    selection = prefs.runbooks.selection.model_validate({**prefs.runbooks.selection.model_dump(), **block})
    return prefs.model_copy(update={"runbooks": prefs.runbooks.model_copy(update={"selection": selection})})


def _demo_catalogue(loaded: Any) -> tuple[MatchableRunbook, ...]:
    """The bundled built-ins as they ship (no Demo rule mapping) and the Demo view's published
    runbooks (SPEC 5.10)."""
    from ..engine.runbook_model import load_builtin_runbooks

    builtins = tuple(MatchableRunbook(id=b.id, version=b.version, definition=b.definition, origin="builtin")
                     for b in load_builtin_runbooks())
    return matchable_catalog(builtins, loaded.operator, replaced_builtin_ids=loaded.replaced)


def compare_cases(cases: list[Any], entries: tuple[MatchableRunbook, ...], prefs: Any,
                  ) -> tuple[SelectionComparison, list[str | None]]:
    """The pure Compare fold (run in a worker thread): every method's code path pick on each
    case before its verdict. Returns the comparison and, per AI close call, the primary rule
    (the estimate is priced on the loop, where the gateway's price overlay is read)."""
    from ..engine.events_routing import closed_as_event_activity, is_event_activity

    context = _context(prefs)
    in_force = context.effective_method
    mapping = catalog.source_types_of(prefs)
    summaries = {m: SelectionMethodSummary(method=m, available=m in RUNBOOK_SELECTION_AVAILABLE_MODES)  # type: ignore[arg-type]
                 for m in SELECTION_METHODS}
    summaries["ai_shortlist"].close_calls = 0
    differences: list[SelectionDifference] = []
    close_rules: list[str | None] = []
    considered = missing = 0
    truncated = False
    for case in cases:
        if is_event_activity(case) or closed_as_event_activity(case):
            continue
        considered += 1
        inputs = selection_input_from_case(case, prefs, pre_verdict=True, source_types=mapping)
        if not inputs.facts_recorded:
            missing += 1
        picks = select_all(inputs, entries, context)
        chosen = picks[in_force]
        winner_ids = {m: (p.winner.id if p.winner is not None else None) for m, p in picks.items()}
        for method, selection in picks.items():
            row = summaries[method]
            if selection.posture == "guides_agent":
                row.guides += 1
            elif selection.posture == "people_only":
                row.people_only += 1
            else:
                row.fallback_or_none += 1
            if winner_ids[method] == (chosen.winner.id if chosen.winner is not None else None) \
                    and selection.posture == chosen.posture:
                row.same_as_in_force += 1
        if picks["ai_shortlist"].needs_model:
            summaries["ai_shortlist"].close_calls = int(summaries["ai_shortlist"].close_calls or 0) + 1
            close_rules.append(inputs.primary_rule)
        if len({(winner_ids[m], picks[m].posture) for m in SELECTION_METHODS}) > 1:
            if len(differences) < COMPARE_DIFFERENCES_MAX:
                differences.append(SelectionDifference(
                    case_id=str(getattr(case, "case_id", "")),
                    case_number=str(getattr(case, "case_number", "") or ""),
                    title=str(getattr(case, "title", "") or "")[:200],
                    rule=str(inputs.primary_rule or "")[:200],
                    picks={m: MethodPickBrief(runbook_id=winner_ids[m],
                                              title=picks[m].winner.title if picks[m].winner is not None else "",
                                              posture=picks[m].posture, needs_ai=bool(picks[m].needs_model))
                           for m in SELECTION_METHODS},
                ))
            else:
                truncated = True
    label = (f"The last {len(cases):,} cases of the last {COMPARE_WINDOW_DAYS} days"
             if len(cases) >= COMPARE_MAX_CASES else f"Last {COMPARE_WINDOW_DAYS} days")
    out = SelectionComparison(
        considered=considered, window_label=label, in_force=in_force,  # type: ignore[arg-type]
        methods=[summaries[m] for m in SELECTION_METHODS], differences=differences, truncated=truncated,
        facts_missing=missing,
        note=_honesty_line(missing, considered) if missing else None,
        available_methods=list(RUNBOOK_SELECTION_AVAILABLE_MODES),  # type: ignore[arg-type]
    )
    return out, close_rules


async def _ai_estimate(state: AppState, prefs: Any, rules: list[str | None], *, demo: bool) -> float | None:
    """The cost of asking the AI on every close call (SPEC 5.3): the model each case's rule
    routing resolves, priced at about 1,800 prompt and 120 completion tokens."""
    total = 0.0
    gateway = runs_engine._gateway(state)  # noqa: SLF001 - the active (Demo switchable) gateway
    for rule in rules:
        model = prefs.model_for_rule(Role.ROUTER, rule)
        cost = await runs_engine._estimate_cost(  # noqa: SLF001 - the one estimate helper
            gateway, str(getattr(model, "model", "") or ""), AI_ESTIMATE_PROMPT_TOKENS,
            AI_ESTIMATE_COMPLETION_TOKENS, demo=demo)
        if cost is None:
            return None
        total += cost
    return round(total, 6)


@router.post("/runbook-selection/compare", response_model=SelectionComparison)
async def compare_methods(
    request: Request,
    body: SelectionCompareBody = Body(default_factory=SelectionCompareBody),
    state: AppState = Depends(get_state),
    _=Depends(require_permission("runbooks", "read")),
    __=Depends(require_permission("cases", "read")),
) -> SelectionComparison:
    """What each method would choose on the recent cases, before their verdict. Changes
    nothing and calls no model."""
    from .routes_runbooks import _object_scoped

    if _object_scoped(state, request):
        raise _http(409, "runbook_scope_unsupported", "Comparing methods is hidden while row-level data scope is on.")
    prefs = _draft_prefs(state.execution_prefs, body.settings)
    _require_runbooks_on(prefs)
    cost_visible = ("cost", "view") in await resolve_grants(request, [("cost", "view")])
    demo = bool(getattr(state, "demo_active", False))
    key = (current_username(request) or "", repr(sorted((body.settings or {}).items())), cost_visible,
           getattr(state, "demo_run_id", None) or "", prefs.runbooks.selection.model_dump_json())
    cached = _COMPARE_CACHE.get(key)
    if cached is not None and time.monotonic() - cached[0] < COMPARE_CACHE_SECONDS:
        return cached[1]
    try:
        loaded = await runs_engine.load_catalog(state)
        cases = await catalog.recent_cases(state.cases, days=COMPARE_WINDOW_DAYS, limit=COMPARE_MAX_CASES,
                                           activity="exclude")
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        raise runs_engine.map_store_error(exc) from exc
    entries = _demo_catalogue(loaded) if demo else loaded.matchable
    try:
        async with selection_work_slot() as slot:
            out, close_rules = await slot.run(compare_cases, cases, entries, prefs)
    except SelectionBusy as exc:
        raise _http(429, "runbook_compare_busy", "Comparing methods is busy. Try again in a moment.") from exc
    ai = next(m for m in out.methods if m.method == "ai_shortlist")
    if cost_visible:
        ai.estimated_cost_usd = await _ai_estimate(state, prefs, close_rules, demo=demo)
        ai.estimate_simulated = demo
    if demo:
        out.note = f"{DEMO_NOTE} {out.note}" if out.note else DEMO_NOTE
    if len(_COMPARE_CACHE) >= _COMPARE_CACHE_MAX:
        _COMPARE_CACHE.clear()
    _COMPARE_CACHE[key] = (time.monotonic(), out)
    return out


# --------------------------------------------------------------------------- #
# The trials a change of method would end
# --------------------------------------------------------------------------- #
@router.get("/runbook-selection/trials-affected", response_model=SelectionTrialsAffected)
async def trials_affected(
    request: Request,
    state: AppState = Depends(get_state),
    _=Depends(require_permission("settings", "read")),
    to: str | None = Query(default=None, max_length=32),
) -> SelectionTrialsAffected:
    """The running runbook trials a change of selection method would end (the confirm lists
    them). ``to`` is the method chosen: a trial recorded under it keeps running, as the save
    ends only the trials recorded under another method (review RBS-A7). Read only, not
    audited."""
    available = list(RUNBOOK_SELECTION_AVAILABLE_MODES)
    if to is not None and to not in available:
        raise _http(422, "runbook_selection_method_unavailable",
                    "Choose one of the methods available in this release: "
                    + " or ".join(METHOD_LABELS.get(m, m) for m in available) + ".")
    if bool(getattr(state, "demo_active", False)):
        return SelectionTrialsAffected(demo=True, available_methods=available)  # type: ignore[arg-type]
    try:
        running = await state.real_runbook_trials.runbook_trials_running()
    except Exception as exc:  # noqa: BLE001
        raise _http(503, "runbook_store_unavailable", "Running runbook trials could not be read.") from exc
    metas = [m for m in running if m.subject == "runbook" and m.phase != "ended"
             and (to is None or m.selection_method != to)]
    granted = await resolve_grants(request, [("runbooks", "read"), ("runbooks", "manage"), ("runbooks", "publish")])
    readable = ("runbooks", "read") in granted
    unpublished = ("runbooks", "manage") in granted or ("runbooks", "publish") in granted
    refs: list[SelectionTrialRef] = []
    if readable:
        library = getattr(state, "runbook_library", None)
        for meta in sorted(metas, key=lambda m: m.runbook_id):
            try:
                record = await library.get(meta.runbook_id) if library is not None else None
            except Exception:  # noqa: BLE001 - an unreadable runbook is counted, not listed
                record = None
            doc = getattr(record, "runbook", None) if record is not None else None
            if doc is None or not RT.trial_routes_visible(can_see_unpublished=unpublished,
                                                          has_public_version=getattr(doc, "live", None) is not None):
                continue
            version = getattr(doc, "in_review", None) or getattr(doc, "live", None)
            title = str(getattr(getattr(version, "definition", None), "title", "") or meta.runbook_id)
            if len(refs) < 50:
                refs.append(SelectionTrialRef(runbook_id=meta.runbook_id, title=title, version=meta.version))
    return SelectionTrialsAffected(total=len(metas), trials=refs, hidden=len(metas) - len(refs),
                                   available_methods=available)  # type: ignore[arg-type]


def clear_compare_cache() -> None:
    _COMPARE_CACHE.clear()


__all__ = ["METHOD_LABELS", "clear_compare_cache", "compare_cases", "router"]

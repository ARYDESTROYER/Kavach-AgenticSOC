"""Round 20 (LOGS SPEC 4.7): investigator log access, read by people.

Routes (auto-discovered by ``main.discover_feature_routers``):

* ``GET /api/cases/{case_id}/investigation-reads`` (``cases:read``): what one investigation
  run of a case read, built from the case's audit rows (the pre-send ``ES_QUERY`` rows and
  the ``TOOL_CALL`` rows' ``log_reads`` outcomes, keyed by read id and source). Queries,
  Logs links and event references need ``sources:read``. Never sends anything to a model;
  not audited (it reads audit rows the case permission already covers, like the case trace).
* ``GET /api/investigator-logs/comparison`` (``settings:read`` and ``cases:read``; costs need
  ``cost:view``): whether the investigator log access comparison can run and its trial view
  (``engine/investigator_mode_trial.py``), cached per viewer for 60 seconds like the runbook
  trial view.
* ``POST /api/investigator-logs/comparison/start`` and ``/stop`` (``settings:manage``):
  start the comparison (audit first, then the strict compare-and-set trial write) or end it
  (audit first, then the end).

The comparison never runs in Demo Mode (it measures live cases), never under row-level data
scope (its figures come from cases the caller may not read row by row), and nothing here
changes a case or reaches ``decide()`` (#3).
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request

from ..audit.context import audit_context
from ..audit.write import audited_write
from ..constants import ActionType
from ..engine import investigator_mode_trial as MT
from ..engine import runbook_trial as RT
from ..models import (
    InvestigatorLogsComparison,
    InvestigatorLogsComparisonStartBody,
    InvestigatorLogsComparisonStopBody,
    RunbookTrialView,
)
from ..state import AppState
from ..utils import iso_now
from .deps import current_username, get_state, require_permission, resolve_grants

logger = logging.getLogger("tlsoc.api.investigator_logs")

router = APIRouter(prefix="/api")

_SETTINGS_READ = require_permission("settings", "read")
_SETTINGS_MANAGE = require_permission("settings", "manage")
_CASES_READ = require_permission("cases", "read")

_SURFACE = "settings"

#: The comparison's error codes and their sentences (SPEC 4.7 routes 2 to 4).
RUNNING = ("investigator_logs_comparison_running",
           "A comparison is already running. Stop it before starting another.")
MODE_IS_V2 = ("investigator_logs_mode_is_v2",
              "Investigations already read all sources, so there is nothing to compare against. "
              "Switch back to the original log access to compare.")
TRIALS_OFF = ("investigator_logs_trials_off",
              "Trials are turned off in Settings, Runbooks, Trials. Turn them on to compare.")
DEMO_READONLY = ("investigator_logs_demo_readonly",
                 "Demo Mode is on. The comparison runs on your live cases.")
SCOPE_UNSUPPORTED = ("investigator_logs_scope_unsupported",
                     "The comparison is not available while row-level data scope applies to you.")
UNAVAILABLE = ("investigator_logs_comparison_unavailable",
               "The comparison could not be read right now. Try again.")
NOT_RUNNING = ("investigator_logs_comparison_not_running", "No comparison is running.")


def _http(status: int, pair: tuple[str, str]) -> HTTPException:
    code, message = pair
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def _scoped(state: AppState, request: Request) -> bool:
    """Row-level data scope applies to this caller's case reads (failing closed), the rule the
    runbook trial view refuses on (``routes_runbooks._object_scoped``)."""
    from .routes_runbooks import _object_scoped

    try:
        return bool(_object_scoped(state, request))
    except Exception:  # noqa: BLE001 - fail closed
        return True


async def _cost_visible(request: Request) -> bool:
    try:
        return ("cost", "view") in await resolve_grants(request, [("cost", "view")])
    except HTTPException:
        raise
    except Exception:  # noqa: BLE001
        return False


def _trials_on(prefs: Any) -> bool:
    trial = getattr(getattr(prefs, "runbooks", None), "trial", None)
    return bool(trial is not None and getattr(trial, "enabled", True))


def _note_changed(state: AppState) -> None:
    try:
        state.real_trial_shadows.note_trials_changed()
    except Exception:  # noqa: BLE001
        pass


def _env(state: AppState) -> Any:
    service = getattr(state, "real_trial_shadows", None)
    return getattr(service, "env", None)


async def build_comparison_view(state: AppState, *, include_cost: bool) -> RunbookTrialView:
    """The comparison's trial view (SPEC 4.7 route 2): the runbook trial view's figures,
    blinding and cost withholding, read by the reserved id from the real trial store; never a
    library read (the comparison has no runbook)."""
    from .routes_runbook_trials import build_view

    return await build_view(state, MT.MODE_TRIAL_ID, include_cost=include_cost)


async def _heal(state: AppState) -> Any:
    """The comparison's trial document after the self-healing end (``mode_changed`` once the
    live settings read ``v2``). Raises when the store cannot be read."""
    from .routes_runbook_trials import invalidate_trial_views

    store = state.real_runbook_trials
    doc = await store.load_trial_doc(MT.MODE_TRIAL_ID)
    if MT.should_end(doc.current, state.prefs):
        ended = await MT.end_if_mode_changed(store, doc.current, state.prefs, at=iso_now(), env=_env(state))
        if ended is not None:
            invalidate_trial_views()
            _note_changed(state)
            doc = await store.load_trial_doc(MT.MODE_TRIAL_ID)
    return doc


@router.get("/investigator-logs/comparison", response_model=InvestigatorLogsComparison)
async def get_comparison(
    request: Request,
    state: AppState = Depends(get_state),
    _settings=Depends(_SETTINGS_READ),
    _cases=Depends(_CASES_READ),
) -> InvestigatorLogsComparison:
    """Whether the investigator log access comparison can run, and its view. ``available`` is
    false in Demo Mode (``demo``), with trials turned off (``trials_off``) and once
    investigations read all sources when no comparison ever ran (``mode_is_v2``). ``409
    investigator_logs_scope_unsupported`` under row-level data scope; ``503
    investigator_logs_comparison_unavailable`` when the trial store, its cases or the review
    ledger cannot be read."""
    if bool(getattr(state, "demo_active", False)):
        return InvestigatorLogsComparison(available=False, reason="demo", view=None)
    if _scoped(state, request):
        raise _http(409, SCOPE_UNSUPPORTED)
    from .routes_runbook_trials import _GENERATION, _cache_read, _cache_write

    include_cost = await _cost_visible(request)
    # The view (the expensive part) is cached per viewer; whether the comparison is available
    # follows the settings at once.
    key = ("investigator_logs_comparison", current_username(request) or "", include_cost)
    try:
        doc = await _heal(state)
        ever = doc.current is not None or bool(doc.history)
        view = None
        if ever:
            cached = _cache_read(key)
            if cached is not None:
                view = cached
            else:
                generation = _GENERATION["n"]
                view = await build_comparison_view(state, include_cost=include_cost)
                _cache_write(key, generation, view)
    except Exception as exc:  # noqa: BLE001 - an outage is reported, never guessed
        logger.warning("investigator log comparison not read: %s", exc)
        raise _http(503, UNAVAILABLE) from exc
    reason = None
    if not _trials_on(state.prefs):
        reason = "trials_off"
    elif MT.live_mode(state.prefs) == "v2" and not ever:
        reason = "mode_is_v2"
    return InvestigatorLogsComparison(available=reason is None, reason=reason, view=view)


@router.post("/investigator-logs/comparison/start", response_model=InvestigatorLogsComparison)
async def start_comparison(
    body: InvestigatorLogsComparisonStartBody,
    request: Request,
    state: AppState = Depends(get_state),
    _manage=Depends(_SETTINGS_MANAGE),
) -> InvestigatorLogsComparison:
    """Start the comparison: audit first (``investigator_logs.comparison_started``), then the
    strict compare-and-set write of the trial (``subject`` ``investigator_mode``, outside the
    ``max_active_trials`` count). Refusals write no row: ``409`` for Demo Mode, row-level data
    scope, trials off, investigations already reading all sources and a comparison already
    running; ``503`` when the trial store cannot be read; ``422`` (the field named) for a
    number out of range."""
    from ..stores.runbook_trials import RunbookTrialsUnavailable, TrialStateError
    from .routes_runbook_trials import invalidate_trial_views

    if bool(getattr(state, "demo_active", False)):
        raise _http(409, DEMO_READONLY)
    if _scoped(state, request):
        raise _http(409, SCOPE_UNSUPPORTED)
    prefs = state.prefs
    if not _trials_on(prefs):
        raise _http(409, TRIALS_OFF)
    if MT.live_mode(prefs) == "v2":
        raise _http(409, MODE_IS_V2)
    store = state.real_runbook_trials
    try:
        doc = await _heal(state)
    except Exception as exc:  # noqa: BLE001
        raise _http(503, UNAVAILABLE) from exc
    if doc.current is not None and doc.current.phase != "ended":
        raise _http(409, RUNNING)
    actor = current_username(request) or ""
    settings = MT.settings_for(prefs.runbooks.trial, target_pairs=body.target_pairs, min_days=body.min_days,
                               max_cases_per_day=body.max_cases_per_day)
    meta = MT.new_meta(trial_id=RT.new_trial_id(), actor=actor, settings=settings, now=iso_now())

    async def write() -> Any:
        try:
            return await store.start(meta, max_active=int(prefs.runbooks.trial.max_active_trials))
        except TrialStateError as exc:
            raise _http(409, RUNNING) from exc
        except RunbookTrialsUnavailable as exc:
            raise _http(503, UNAVAILABLE) from exc

    await audited_write(
        state, sink="control", action="investigator_logs.comparison_started", target=MT.target(),
        expected_revision=None, changes=None, write=write, action_type=ActionType.STATUS, actor=actor,
        actor_type="human", surface=_SURFACE, context=audit_context(request),
        result_summary="Started the investigator log access comparison.",
        tool_input={"trial_id": meta.trial_id, "settings": settings.model_dump(mode="json")},
    )
    invalidate_trial_views()
    _note_changed(state)
    include_cost = await _cost_visible(request)
    try:
        view = await build_comparison_view(state, include_cost=include_cost)
    except Exception as exc:  # noqa: BLE001 - started; the view is read again later
        logger.info("investigator log comparison view not built after start: %s", exc)
        view = None
    return InvestigatorLogsComparison(available=True, reason=None, view=view)


@router.post("/investigator-logs/comparison/stop", response_model=InvestigatorLogsComparison)
async def stop_comparison(
    body: InvestigatorLogsComparisonStopBody,
    request: Request,
    state: AppState = Depends(get_state),
    _manage=Depends(_SETTINGS_MANAGE),
) -> InvestigatorLogsComparison:
    """Stop the comparison with an optional note: audit first
    (``investigator_logs.comparison_stopped``, the final figures on the row when they can be
    read), then the end (``stopped``). ``409 investigator_logs_comparison_not_running`` when none
    runs; ``503`` when the trial store cannot be read."""
    from .routes_runbook_trials import invalidate_trial_views, trial_evidence

    if bool(getattr(state, "demo_active", False)):
        raise _http(409, DEMO_READONLY)
    if _scoped(state, request):
        raise _http(409, SCOPE_UNSUPPORTED)
    store = state.real_runbook_trials
    try:
        doc = await store.load_trial_doc(MT.MODE_TRIAL_ID)
    except Exception as exc:  # noqa: BLE001
        raise _http(503, UNAVAILABLE) from exc
    meta = doc.current
    if meta is None or meta.phase == "ended":
        raise _http(409, NOT_RUNNING)
    try:
        evidence = await trial_evidence(state, meta)
    except Exception as exc:  # noqa: BLE001 - the stop still records what it can
        logger.warning("investigator log comparison evidence not read: %s", exc)
        evidence = {"trial_id": meta.trial_id, "version": meta.version}
    actor = current_username(request) or ""
    note = (body.note or "").strip() or None
    ended = RT.ended(meta, reason="stopped", by=actor or None, at=iso_now(), note=note)
    if evidence.get("reading"):
        ended = ended.model_copy(update={"last_reading": evidence["reading"],
                                         "last_paired": int(evidence.get("paired", 0) or 0),
                                         "reading_at": ended.ended_at})

    async def write() -> Any:
        from ..stores.runbook_trials import RunbookTrialsUnavailable

        try:
            saved = await store.end(MT.MODE_TRIAL_ID, ended)
        except RunbookTrialsUnavailable as exc:
            raise _http(503, UNAVAILABLE) from exc
        if saved is None:
            raise _http(409, NOT_RUNNING)
        return saved

    await audited_write(
        state, sink="control", action="investigator_logs.comparison_stopped", target=MT.target(),
        expected_revision=None, changes=None, write=write, action_type=ActionType.STATUS, actor=actor,
        actor_type="human", surface=_SURFACE, context=audit_context(request),
        result_summary="Stopped the investigator log access comparison.",
        tool_input={"note": note, "trial": evidence},
    )
    invalidate_trial_views()
    _note_changed(state)
    include_cost = await _cost_visible(request)
    try:
        view = await build_comparison_view(state, include_cost=include_cost)
    except Exception as exc:  # noqa: BLE001
        logger.info("investigator log comparison view not built after stop: %s", exc)
        view = None
    reason = None if _trials_on(state.prefs) else "trials_off"
    return InvestigatorLogsComparison(available=reason is None, reason=reason, view=view)


__all__ = ["build_comparison_view", "router"]

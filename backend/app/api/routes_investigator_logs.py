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
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable, Mapping

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from ..audit.context import audit_context
from ..audit.write import audited_write
from ..constants import ActionType
from ..engine import investigator_mode_trial as MT
from ..engine import runbook_trial as RT
from ..constants import INVESTIGATOR_OPENING_TOOL, PRE_SEND_STATUS
from ..models import (
    EvidenceEventRef,
    InvestigationRead,
    InvestigationReadsView,
    InvestigationRunRef,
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


#: Route 1's errors (SPEC 4.7).
RUN_NOT_FOUND = ("investigation_run_not_found",
                 "That investigation run is not among the case's recent audit rows.")
READS_UNAVAILABLE = ("investigation_reads_unavailable", "The reads could not be loaded right now. Try again.")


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


def _unavailable_reason(prefs: Any) -> str | None:
    """Why a comparison cannot start now: trials turned off, or investigations already reading
    all sources (then there is nothing to compare against, whether or not one ever ran, so the
    Console never offers a Start the start route would refuse). Demo Mode and row-level scope
    are answered before this."""
    if not _trials_on(prefs):
        return "trials_off"
    if MT.live_mode(prefs) == "v2":
        return "mode_is_v2"
    return None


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
    """Whether the investigator log access comparison can start, and its view. ``available`` is
    false in Demo Mode (``demo``), with trials turned off (``trials_off``) and once
    investigations read all sources (``mode_is_v2``; the last comparison's view, if one ran,
    stays readable). ``409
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
    reason = _unavailable_reason(state.prefs)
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
    reason = _unavailable_reason(state.prefs)
    return InvestigatorLogsComparison(available=reason is None, reason=reason, view=view)


# --------------------------------------------------------------------------- #
# Route 1: what an investigation read (SPEC 4.7, LOGS-D21)
# --------------------------------------------------------------------------- #
#: The audit rows ``records_for_case`` returns at most (its own bound).
AUDIT_ROWS_MAX = 500
RUNS_MAX = 20
READS_MAX = 120
READ_REFS_MAX = 20
#: The actors whose ``ES_QUERY`` and ``TOOL_CALL`` rows are investigation reads (the
#: investigator, and the daily review's lead triage, HUNT's lead mode).
INVESTIGATION_ACTORS = frozenset({"investigator", "daily_event_review"})
NO_OUTCOME_REASON = "No outcome recorded: the run did not finish."
V1_WINDOW_LABEL = "last 24 hours"
#: Filters the Logs page cannot express exactly (LOGS-D28; the chat tools' rule, plus the
#: ids of ``es_query``, the host of ``surrounding_events`` and HUNT's ``where``).
UNEXPRESSIBLE_KEYS = ("ip", "user", "host", "severity_gte", "ids", "where", "ref")
#: "7 event(s) matched; returning 7." (``tools/es_query.py`` and the Demo seed), and the plain
#: "1 event matched" or "42 events matched" forms.
_HITS_RE = re.compile(r"(\d[\d,]*) event(?:\(s\)|s)? matched")
_SENT_TO_RE = re.compile(r" sent to (.+)$")
_REF_RE = re.compile(r"^R(\d{1,2})$")
_KINDS = ("alert", "event", "undeclared")


class RunNotFound(LookupError):
    """``run_id`` names no run among the case's audit rows read."""


def _value(raw: Any) -> str:
    return str(getattr(raw, "value", raw) or "")


def _dict(raw: Any) -> dict[str, Any]:
    return raw if isinstance(raw, dict) else {}


def _is_investigator_read_row(row: Mapping[str, Any]) -> bool:
    return (_value(row.get("action_type")) in ("es_query", "tool_call")
            and str(row.get("actor") or "") in INVESTIGATION_ACTORS
            and str(row.get("surface") or "") != "chat")


def _is_context(row: Mapping[str, Any]) -> bool:
    return _value(row.get("action_type")) == "context" and str(row.get("actor") or "") == "context"


def _is_router_decision(row: Mapping[str, Any]) -> bool:
    return _value(row.get("action_type")) == "decision" and str(row.get("actor") or "") == "router"


def _is_kill_switch(row: Mapping[str, Any]) -> bool:
    return (str(row.get("actor") or "") == "procedure_provenance"
            and _dict(row.get("tool_input")).get("consultation_path") == "kill_switch")


def _run_rows(rows: Iterable[Mapping[str, Any]]) -> dict[str, list[Mapping[str, Any]]]:
    """The audit rows of each investigation run (by ``run_id``, oldest first), for runs with
    an investigator ``CONTEXT`` row, a router ``DECISION`` row, an investigator read row or the
    kill switch's provenance row. Rows without a run id are not a run's."""
    grouped: dict[str, list[Mapping[str, Any]]] = {}
    for row in rows:
        if not isinstance(row, Mapping):
            continue
        run_id = str(row.get("run_id") or "")
        if run_id:
            grouped.setdefault(run_id, []).append(row)
    return {rid: rs for rid, rs in grouped.items()
            if any(_is_context(r) or _is_router_decision(r) or _is_investigator_read_row(r) or _is_kill_switch(r)
                   for r in rs)}


def _log_access(run: list[Mapping[str, Any]]) -> dict[str, Any]:
    for row in run:
        if _is_context(row):
            block = _dict(row.get("tool_input")).get("log_access")
            if isinstance(block, dict):
                return block
    return {}


def _mode(run: list[Mapping[str, Any]]) -> str:
    return "v2" if _log_access(run).get("mode") == "v2" else "v1"


def _read_nothing(run: list[Mapping[str, Any]], access: Mapping[str, Any]) -> str | None:
    """``killed``, ``router`` or ``no_source`` (SPEC 4.7), else None."""
    if any(_is_kill_switch(r) for r in run) and not any(_is_investigator_read_row(r) for r in run):
        return "killed"
    has_context = any(_is_context(r) for r in run)
    if not has_context and any(_is_router_decision(r) for r in run):
        return "router"
    if access and not access.get("sources") and access.get("not_read"):
        return "no_source"
    return None


def _ts(row: Mapping[str, Any] | None) -> str:
    return str((row or {}).get("ts") or "")


def run_refs(runs: Mapping[str, list[Mapping[str, Any]]]) -> list[InvestigationRunRef]:
    """Every run, newest first (by its newest row), at most :data:`RUNS_MAX`."""
    ordered = sorted(runs.items(), key=lambda item: (max(_ts(r) for r in item[1]), item[0]), reverse=True)
    out: list[InvestigationRunRef] = []
    for run_id, run in ordered[:RUNS_MAX]:
        access = _log_access(run)
        out.append(InvestigationRunRef(run_id=run_id, ts=min(_ts(r) for r in run), mode=_mode(run),  # type: ignore[arg-type]
                                       read_nothing=_read_nothing(run, access)))  # type: ignore[arg-type]
    return out


def _kind(raw: Any) -> str:
    text = str(raw or "").strip().lower()
    return text if text in _KINDS else "any"


def _language(query: str | None) -> str | None:
    from ..agents.investigator_logs import RING_QUERY_TEXT

    if query is None:
        return None
    if query == RING_QUERY_TEXT:
        return "ring"
    return "other" if query.lstrip().startswith("{") else "kql"


def _entity(pre: Mapping[str, Any], model: Mapping[str, Any]) -> dict[str, str] | None:
    entity = pre.get("entity")
    if isinstance(entity, dict) and entity.get("value"):
        return {"kind": str(entity.get("kind") or "")[:32], "value": str(entity.get("value"))[:2048]}
    value = model.get("value") if "value" in model else model.get("entity")
    if isinstance(value, str) and value:
        kind = model.get("kind") if "value" in model else model.get("entity_kind")
        return {"kind": str(kind or "")[:32], "value": value[:2048]}
    return None


def _instant(text: Any, ts: str) -> datetime | None:
    from ..models import resolve_time_expr

    if not isinstance(text, str) or not text:
        return None
    try:
        reference = datetime.fromisoformat(ts.replace("Z", "+00:00")) if ts else None
    except ValueError:
        reference = None
    if reference is not None and reference.tzinfo is None:
        reference = reference.replace(tzinfo=timezone.utc)
    return resolve_time_expr(text, reference)


def _absolute_bound(text: Any, ts: str) -> str | None:
    """A read's window bound as the Console can show it: an absolute instant is kept as
    written; a relative one (v1's ``now-24h`` and ``now``) is resolved against the pre-send
    row's time, or left out when the row has none (the label still says the window)."""
    if not isinstance(text, str) or not text:
        return None
    if not text.strip().lower().startswith("now"):
        return text[:40]
    if not ts:
        return None
    instant = _instant(text, ts)
    return instant.astimezone(timezone.utc).isoformat()[:40] if instant is not None else None


def logs_link(read: InvestigationRead, model_input: Mapping[str, Any]) -> dict[str, Any] | None:
    """The Logs page view of one read when the page can express it exactly (LOGS-D28 as relaxed
    by the integration ruling INT-R11, the chat tools' rule): one named source, no record kind
    filter or the alerts one (``logRole`` alerts, ``@role:"alerts"``, only on a read the source
    ran as a native search, never a ring's), no other filter the page cannot carry, an absolute
    window of at most 90 days, and an entity, free text or rule the page filters by; else None
    (the Console offers the query instead). An event or undeclared filter has no view:
    ``@role:"events"`` also matches records whose feed declares no role."""
    from ..agents.blocks import is_safe_log_query
    from ..agents.chat_tools.common import (
        LOGS_PAGE_MAX_DAYS,
        _NAV_ID_RE,
        _NAV_TIME_RE,
        logs_kind_opts,
        nav_instant,
        valid_rule_ref,
    )

    kind_opts = logs_kind_opts(read.record_kind)
    if read.status not in ("ok",) or kind_opts is None or not read.source_id:
        return None
    if read.language not in (None, "kql") or read.tool in ("log_fields", "surrounding_events", "es_query"):
        return None
    if kind_opts and read.language != "kql":
        # Positive evidence that the source ran the kind as its alerts indices (a KQL query with
        # the ``_index`` clause): a ring or a read with no stored query keeps Copy query.
        return None
    if any(model_input.get(key) not in (None, "", [], ()) for key in UNEXPRESSIBLE_KEYS):
        return None
    if not _NAV_ID_RE.fullmatch(read.source_id):
        return None
    start, end = _instant(read.window_from, read.ts), _instant(read.window_to, read.ts)
    if start is None or end is None or end <= start or end - start > timedelta(days=LOGS_PAGE_MAX_DAYS):
        return None
    opts: dict[str, Any] = {}
    contains = model_input.get("contains")
    if contains is not None:
        if not isinstance(contains, str) or contains != contains.strip() or not is_safe_log_query(contains):
            return None
        opts["logQuery"] = contains
    rule = model_input.get("rule")
    if rule is not None:
        if not valid_rule_ref(rule):
            return None
        opts["rule"] = rule
    if read.entity:
        from ..connectors.entity_fields import validate_entity

        role = model_input.get("role") if "value" in model_input else model_input.get("entity_role")
        match = validate_entity(read.entity.get("kind") or None, read.entity.get("value", ""), role or "any")
        if isinstance(match, str) or not is_safe_log_query(match.value):
            return None
        opts["logEntity"], opts["logEntityKind"] = match.value, match.kind
        if match.role != "any":
            opts["logEntityRole"] = match.role
    if not opts:
        return None
    opts.update(kind_opts)
    start_text, end_text = nav_instant(start, round_up=True), nav_instant(end, round_up=False)
    if not (_NAV_TIME_RE.fullmatch(start_text) and _NAV_TIME_RE.fullmatch(end_text)):
        return None
    opts.update({"from": start_text, "to": end_text, "sourceId": read.source_id})
    return {"page": "logs", "opts": opts}


def _read_number(read_id: str) -> int:
    match = _REF_RE.match(read_id or "")
    return int(match.group(1)) if match else 999


def _legacy_reads(run: list[Mapping[str, Any]], case: Any,
                  names: Mapping[str, str] | None = None) -> list[tuple[InvestigationRead, dict[str, Any]]]:
    """A run recorded before 0.2.1: one read per v1 ``es_query`` ``TOOL_CALL`` row, on the case's
    own source (named from ``names`` when the source is known)."""
    sid = getattr(case, "source_id", None) or None
    source_name = ((names or {}).get(str(sid), str(sid)) if sid else "")[:120]
    out: list[tuple[InvestigationRead, dict[str, Any]]] = []
    n = 0
    for row in run:
        if _value(row.get("action_type")) != "tool_call" or str(row.get("tool_name") or "") != "es_query":
            continue
        if str(row.get("actor") or "") not in INVESTIGATION_ACTORS:
            continue
        n += 1
        summary = str(row.get("tool_output_summary") or "")
        match = _HITS_RE.search(summary)
        query = row.get("query_text") if isinstance(row.get("query_text"), str) else None
        model = _dict(row.get("tool_input"))
        out.append((InvestigationRead(
            read_id=f"R{n}", tool="es_query", source_id=sid, source_name=source_name,
            window_label=V1_WINDOW_LABEL, record_kind="any",  # type: ignore[arg-type]
            entity=_entity({}, model),
            status="ok" if str(row.get("outcome") or "success") == "success" else "error",  # type: ignore[arg-type]
            reason="" if str(row.get("outcome") or "success") == "success" else summary[:300],
            hits=int(match.group(1).replace(",", "")) if match else None,
            query=query, language=_language(query), ts=_ts(row),
        ), model))
    return out


def _mark_cited(reads: list[InvestigationRead], cited_reads: set[str],
                refs_by_read: Mapping[str, list[EvidenceEventRef]]) -> None:
    """Mark the rows of the reads the case's evidence cites. A read on one source is cited as a
    whole. A read on several sources (a fan-out) marks the sources the evidence holds an event
    of, else the sources where it found events, so a source that returned nothing is not shown
    as evidence; a fan-out cited with nothing found anywhere marks every source it read."""
    by_read: dict[str, list[InvestigationRead]] = {}
    for read in reads:
        read.cited = False
        if read.read_id in cited_reads:
            by_read.setdefault(read.read_id, []).append(read)
    for read_id, rows in by_read.items():
        if len(rows) == 1:
            rows[0].cited = True
            continue
        ref_sources = {str(ref.source_id) for ref in refs_by_read.get(read_id, [])}
        chosen = [r for r in rows if r.source_id and r.source_id in ref_sources]
        if not chosen:
            chosen = [r for r in rows if (r.hits or 0) > 0]
        for read in chosen or rows:
            read.cited = True


def build_reads_view(rows: list[Mapping[str, Any]], *, case: Any, run_id: str | None, sources_visible: bool,
                     source_names: Mapping[str, str] | None = None) -> InvestigationReadsView:
    """``GET /api/cases/{case_id}/investigation-reads`` from the case's audit rows (pure). The
    reads are the union, keyed by (``read_id``, ``source_id``), of the run's pre-send
    ``ES_QUERY`` rows and its ``TOOL_CALL`` rows' ``log_reads`` outcomes, so a read refused before
    any send is listed too. Raises :class:`RunNotFound` for a ``run_id`` not among the runs."""
    case_id = str(getattr(case, "case_id", "") or "")
    runs = _run_rows(rows)
    refs = run_refs(runs)
    view = InvestigationReadsView(case_id=case_id, runs=refs, sources_visible=sources_visible)
    if not refs:
        if run_id:
            raise RunNotFound(run_id)
        return view
    if run_id and run_id not in {r.run_id for r in refs}:
        raise RunNotFound(run_id)
    selected = run_id or refs[0].run_id
    newest = selected == refs[0].run_id
    run = runs[selected]
    access = _log_access(run)
    names: dict[str, str] = {}
    for src in access.get("sources") or []:
        if isinstance(src, dict) and src.get("id"):
            names[str(src["id"])] = str(src.get("name") or src["id"])
    for sid, name in (source_names or {}).items():
        names.setdefault(str(sid), str(name))
    view.run_id = selected
    view.mode = _mode(run)  # type: ignore[assignment]
    view.read_nothing = _read_nothing(run, access)  # type: ignore[assignment]
    view.partial = len(rows) >= AUDIT_ROWS_MAX and not any(_is_context(r) for r in run)
    if access:
        view.cap = int(access["cap"]) if isinstance(access.get("cap"), int) else None
        window = access.get("window")
        view.window = ({k: str(window.get(k) or "") for k in ("from", "to", "label")}
                       if isinstance(window, dict) else None)
        view.not_read = [{"source_id": str(n.get("source_id") or "") or None, "source": str(n.get("source") or "")
                          or None, "reason": str(n.get("reason") or "")[:300]}
                         for n in (access.get("not_read") or []) if isinstance(n, dict)][:50]
    verdict_input: dict[str, Any] = {}
    for row in run:
        if _value(row.get("action_type")) == "verdict" and str(row.get("actor") or "") == "investigator":
            verdict_input = _dict(row.get("tool_input"))
    view.ungrounded = int(verdict_input.get("ungrounded") or 0)
    view.fail_safe = bool(verdict_input.get("grounding_fail_safe"))

    # The case's evidence (the newest run's): cited reads and their event references.
    cited_reads: set[str] = set()
    refs_by_read: dict[str, list[EvidenceEventRef]] = {}
    if newest:
        for item in getattr(case, "evidence", None) or []:
            cited_reads.update(str(r) for r in (getattr(item, "read_refs", None) or []))
            for ref in getattr(item, "event_refs", None) or []:
                read_ref = str(getattr(ref, "read_ref", "") or "")
                if read_ref:
                    base = read_ref.split(".", 1)[0]
                    cited_reads.add(base)
                    refs_by_read.setdefault(base, []).append(ref)

    pre: dict[tuple[str, str | None], Mapping[str, Any]] = {}
    outcomes: dict[tuple[str, str | None], tuple[Mapping[str, Any], Mapping[str, Any]]] = {}
    order: list[tuple[str, str | None]] = []
    for row in run:
        if not _is_investigator_read_row(row):
            continue
        tool_input = _dict(row.get("tool_input"))
        if _value(row.get("action_type")) == "es_query" and tool_input.get("status") == PRE_SEND_STATUS:
            key = (str(tool_input.get("read_id") or ""), str(row.get("source_id") or "") or None)
            if key not in pre:
                pre[key] = row
                if key not in order:
                    order.append(key)
            sid = key[1]
            summary_name = _SENT_TO_RE.search(str(row.get("result_summary") or ""))
            if sid and summary_name:
                names.setdefault(sid, summary_name.group(1)[:120])
        elif _value(row.get("action_type")) == "tool_call":
            for entry in tool_input.get("log_reads") or []:
                if not isinstance(entry, dict):
                    continue
                key = (str(entry.get("read_id") or ""), str(entry.get("source_id") or "") or None)
                outcomes.setdefault(key, (entry, row))
                if key not in order:
                    order.append(key)

    built: list[tuple[InvestigationRead, dict[str, Any]]] = []
    if not order:
        built = _legacy_reads(run, case, names)
    for key in order:
        read_id, sid = key
        pre_row = pre.get(key)
        pre_input = _dict(pre_row.get("tool_input")) if pre_row is not None else {}
        entry, call_row = outcomes.get(key, ({}, {}))
        model = {k: v for k, v in _dict(call_row.get("tool_input")).items() if k != "log_reads"} if call_row else {}
        tool = str((call_row or {}).get("tool_name") or (pre_row or {}).get("tool_name") or "log_read")[:48]
        query = pre_row.get("query_text") if pre_row is not None and isinstance(pre_row.get("query_text"), str) \
            else None
        status = str(entry.get("status") or "") if entry else "no_outcome"
        if status not in ("ok", "timeout", "error", "busy", "not_searchable", "refused", "audit_failed",
                          "no_outcome"):
            status = "error"
        widen = pre_input.get("widen", model.get("widen"))
        window_from = pre_input.get("window_from")
        window_to = pre_input.get("window_to")
        label = str(pre_input.get("window_label") or "")
        if not window_from and view.window and not widen:
            window_from, window_to, label = view.window.get("from"), view.window.get("to"), view.window.get("label", "")
        if not label and view.mode == "v1":
            label = V1_WINDOW_LABEL
        hits = entry.get("hits") if isinstance(entry.get("hits"), int) else None
        kinds = entry.get("record_kinds") if isinstance(entry.get("record_kinds"), dict) else None
        read = InvestigationRead(
            read_id=read_id, tool=INVESTIGATOR_OPENING_TOOL if tool == INVESTIGATOR_OPENING_TOOL else tool,
            source_id=sid, source_name=(names.get(sid, sid) if sid else "")[:120],
            window_from=_absolute_bound(window_from, _ts(pre_row) or _ts(call_row)),
            window_to=_absolute_bound(window_to, _ts(pre_row) or _ts(call_row)), window_label=label[:120],
            widen=widen if widen in ("24h", "7d", "30d") else None,
            widen_reason=(pre_input.get("widen_reason", model.get("widen_reason"))
                          if pre_input.get("widen_reason", model.get("widen_reason")) in (
                              "no_activity_in_window", "need_baseline", "need_first_seen_history", "other") else None),
            widen_note=(str(pre_input.get("widen_note") or model.get("widen_note") or "")[:200] or None),
            record_kind=_kind(pre_input.get("record_kind", model.get("record_kind"))),  # type: ignore[arg-type]
            entity=_entity(pre_input, model),
            status=status,  # type: ignore[arg-type]
            reason=(str(entry.get("reason") or "")[:300] if entry else NO_OUTCOME_REASON),
            hits=hits, exact=bool(entry.get("exact")) if entry else False,
            record_kinds={str(k): int(v) for k, v in kinds.items() if isinstance(v, int)} if kinds else None,
            query=query, language=_language(query) if query is not None else (
                "kql" if pre_input.get("query_too_long") else None),
            ts=_ts(pre_row) or _ts(call_row),
        )
        built.append((read, model))

    built.sort(key=lambda pair: (_read_number(pair[0].read_id), pair[0].ts))
    _mark_cited([read for read, _model in built], cited_reads, refs_by_read)
    reads: list[InvestigationRead] = []
    for read, model in built[:READS_MAX]:
        if sources_visible:
            read.logs_link = logs_link(read, model)
            if read.read_id in refs_by_read:
                read.event_refs = [r for r in refs_by_read[read.read_id]
                                   if not read.source_id or r.source_id == read.source_id][:READ_REFS_MAX]
        else:
            read.query = None
            read.language = None
        reads.append(read)
    view.reads = reads
    used_raw = verdict_input.get("reads_used")
    # The run's own count (v2's read cap counts one tool call reading one source once), else
    # the reads sent (each with its pre-send row), else a legacy run's reads.
    view.used = int(used_raw) if isinstance(used_raw, int) else (len(pre) if order else len(built))
    return view


async def _audit_rows(state: AppState, case_id: str) -> list[dict[str, Any]]:
    """The case's newest audit rows (oldest first), read strictly where the store allows it, so
    a failed read answers ``503`` rather than "nothing read"."""
    from ..llm.gateway import _accepts_keyword

    reader = state.audit.records_for_case
    if _accepts_keyword(reader, "strict"):
        return list(await reader(case_id, AUDIT_ROWS_MAX, strict=True))
    return list(await reader(case_id, AUDIT_ROWS_MAX))


def _source_names(state: AppState) -> dict[str, str]:
    prefs = getattr(state, "execution_prefs", None) or state.prefs
    out: dict[str, str] = {}
    for source in getattr(prefs, "sources", None) or []:
        sid = str(getattr(source, "id", "") or "")
        if sid:
            out[sid] = str(getattr(source, "display_name", "") or sid)
    if getattr(state, "demo_active", False):
        from ..engine.demo_elastic import DEMO_ELASTIC_NAME, DEMO_ELASTIC_SOURCE_ID
        from ..engine.demo_generator import DEMO_SOURCE_NAMES

        for sid, name in {**DEMO_SOURCE_NAMES, DEMO_ELASTIC_SOURCE_ID: DEMO_ELASTIC_NAME}.items():
            out.setdefault(sid, name)
    return out


@router.get("/cases/{case_id}/investigation-reads", response_model=InvestigationReadsView)
async def investigation_reads(
    case_id: str,
    request: Request,
    run_id: str | None = Query(default=None, max_length=128,
                               description="An investigation run of the case; the newest when absent."),
    state: AppState = Depends(get_state),
    _cases=Depends(_CASES_READ),
) -> InvestigationReadsView:
    """What one investigation run of a case read (SPEC 4.7 route 1, LOGS-D21), built from the
    case's audit rows. Queries, Logs links and event references need ``sources:read``. ``404``
    for an unknown case or a run not among the rows read; ``503
    investigation_reads_unavailable`` when the audit rows cannot be read. Never sent to a model;
    not audited (it reads audit rows the case permission already covers)."""
    try:
        case = await state.cases.get(case_id)
    except Exception as exc:  # noqa: BLE001 - an outage is reported, never guessed
        logger.warning("investigation reads: case %s not read: %s", case_id[:80], exc)
        raise _http(503, READS_UNAVAILABLE) from exc
    if not case:
        raise HTTPException(status_code=404, detail="Case not found")
    try:
        granted = await resolve_grants(request, [("sources", "read")])
    except HTTPException:
        raise
    except Exception:  # noqa: BLE001 - fail closed: no queries without the grant read
        granted = set()
    sources_visible = ("sources", "read") in granted
    try:
        rows = await _audit_rows(state, case_id)
    except Exception as exc:  # noqa: BLE001
        logger.warning("investigation reads: audit rows of %s not read: %s", case_id[:80], exc)
        raise _http(503, READS_UNAVAILABLE) from exc
    try:
        return build_reads_view(rows, case=case, run_id=run_id, sources_visible=sources_visible,
                                source_names=_source_names(state))
    except RunNotFound as exc:
        raise _http(404, RUN_NOT_FOUND) from exc


__all__ = ["RunNotFound", "build_comparison_view", "build_reads_view", "logs_link", "router", "run_refs"]

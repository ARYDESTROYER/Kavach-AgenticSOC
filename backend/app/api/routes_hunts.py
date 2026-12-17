"""The daily event review's routes (Round 20 HUNT part 2, HUNT SPEC 4.5, 4.6).

``/api/hunts``: the schedule (read, the one-write plan save, enable and disable), the plan
preview, Run now and the active run, the reports (list, one report, purge) and the hunt
library. Every route declares its permission; while role-based access is off the role floors
of HUNT-D23 apply (``403 hunts_role_required`` with an Access denied row). Every write is
audited before it is visible and answers ``409 hunt_demo_readonly`` in Demo Mode. A caller
without ``cost:view`` gets no cost figure (HUNT-D45). The seed salt is never served.

Nothing here reads a log, calls a model or touches a case (#1, #3, #6): the review itself is
a ``hunt_run`` job (``engine/hunt_run.py``).
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Path, Query, Request
from pydantic import BaseModel, ConfigDict, Field

from ..audit.context import audit_context
from ..audit.prefs_write import audited_prefs_write
from ..audit.write import audited_write
from ..config import HuntingConfig, hunting_write_problems
from ..constants import ActionType
from ..engine import hunt_plan
from ..engine import hunt_schedule as sched
from ..models_hunts import (
    HUNT_GRADES,
    HUNT_LEAD_ID_PATTERN,
    HUNT_LEAD_KEY_PATTERN,
    HUNT_RUN_ID_PATTERN,
    HuntActiveRun,
    HuntActiveRunView,
    HuntInvestigateStarted,
    HuntLeadRow,
    HuntLeadsPage,
    HuntLibraryEntry,
    HuntMetrics,
    HuntPlanPreview,
    HuntPromoted,
    HuntReport,
    HuntReportRow,
    HuntReportRows,
    HuntReportsPage,
    HuntReportSummary,
    HuntRunStarted,
    HuntScheduleState,
    HuntSuppression,
    HuntSuppressionsPage,
)
from ..state import AppState
from ..stores.hunts import SCHEDULE_KEY, HuntStoreUnavailable, RevisionConflict
from .deps import (
    _rbac_enabled,
    current_user,
    current_username,
    get_state,
    has_permission,
    record_access_denied,
    require_fresh_auth,
    require_permission,
)

logger = logging.getLogger("tlsoc.api.hunts")

router = APIRouter(prefix="/api/hunts", tags=["hunts"])

_READ = require_permission("hunts", "read")
_RUN = require_permission("hunts", "run")
_MANAGE = require_permission("hunts", "manage")
_SOURCES = require_permission("sources", "read")

FLOOR_MESSAGES: dict[str, str] = {
    "manage": ("Role-based access is off. Only Super admins and SOC managers can change the daily event review "
               "until it is on."),
    "run": ("Role-based access is off. Only Super admins, SOC managers, analysts and responders can run the daily "
            "event review until it is on."),
    "investigate": ("Role-based access is off. Only Super admins, SOC managers and tier 2 analysts can start an "
                    "investigation from a lead until it is on."),
    "read": ("Role-based access is off. Only Super admins, SOC managers, analysts, responders and Auditors can "
             "read the daily event review until it is on."),
}
FLOORS: dict[str, frozenset[str]] = {
    "manage": sched.MANAGE_FLOOR, "run": sched.RUN_FLOOR, "investigate": sched.INVESTIGATE_FLOOR,
    "read": sched.READ_FLOOR,
}
DEMO_READONLY = "Demo Mode is on. These reports are computed from the Demo events and cannot be changed."
RUNNING = "A daily event review is running. Wait for it to finish."
REVISION = "Someone changed the daily event review a moment ago. Reload to see the change."
NO_SOURCES = "Choose at least one source that holds event logs."
STORE_DOWN = "The daily event review's store cannot be read right now. Try again in a minute."
TRIAGE_UNAVAILABLE = "Lead triage by the investigator is not available in this version."
REPORT_GONE = "This report is no longer kept (reports are kept for 90 days)."
CONFIRM = "DELETE HUNT REPORTS"


def _report_views() -> Any:
    from ..audit.views import ViewRecorder

    return ViewRecorder(window=600.0, action="hunt.report_viewed", surface="hunts")


#: One ``hunt.report_viewed`` row per viewer and report each 10 minutes (HUNT SPEC 4.7).
REPORT_VIEWS = _report_views()


def _http(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def _auth_on(state: AppState) -> bool:
    auth = getattr(state, "auth", None)
    return bool(auth is not None and getattr(auth, "is_enabled", False))


async def _floor(request: Request, state: AppState, level: str, grants: list[tuple[str, str]]) -> None:
    """The role floor while role-based access is off (HUNT-D23); a refusal is ``403
    hunts_role_required`` with an Access denied row."""
    user = current_user(request)
    if not _auth_on(state) or user is None or _rbac_enabled(state):
        return
    raw = getattr(user, "role", "")
    role = str(getattr(raw, "value", raw) or "")
    if role in FLOORS[level]:
        return
    await record_access_denied(request, grants)
    raise _http(403, "hunts_role_required", FLOOR_MESSAGES[level])


def _no_demo(state: AppState) -> None:
    if state.demo_active:
        raise _http(409, "hunt_demo_readonly", DEMO_READONLY)


def _now() -> Any:
    return sched.now_utc()


async def _store(state: AppState) -> Any:
    """The store the reads use: the real ``hunts`` store, or the Demo's seven computed
    reports while Demo Mode is on (``engine/demo_hunts.py``, computed once on first read)."""
    if state.demo_active:
        from ..engine import demo_hunts

        try:
            return await demo_hunts.demo_store(state)
        except Exception as exc:  # noqa: BLE001 - a Demo that cannot compute reads as down
            logger.warning("Demo daily event review reports not computed: %s", type(exc).__name__)
            raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
    return state.hunt_store


async def _read_schedule(state: AppState) -> tuple[dict[str, Any], int]:
    store = await _store(state)
    try:
        payload, rev = await store.read_doc(SCHEDULE_KEY)
    except HuntStoreUnavailable as exc:
        raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
    return sched.with_defaults(payload), rev


def _source_ids(state: AppState) -> list[str]:
    return [s.id for s in state.prefs.sources]


async def _plan_reads(state: AppState, plan: HuntingConfig) -> Any:
    ready = [s for s in await hunt_plan.readiness(state, state.prefs, plan.sources, now=_now()) if s.readable]
    return hunt_plan.compute(plan, len(ready)), ready


async def _schedule_view(request: Request, state: AppState, doc: dict[str, Any], rev: int) -> HuntScheduleState:
    cost = await has_permission(request, "cost", "view")
    if state.demo_active:
        from ..engine import demo_hunts

        return demo_hunts.schedule_view(state, doc, rev, now=_now(), cost_view=cost)
    plan = state.prefs.hunting
    reads, _ready = await _plan_reads(state, plan)
    sources_read = await has_permission(request, "sources", "read")
    rows = await hunt_plan.readiness(state, state.prefs, plan.sources, now=_now())
    readiness = [r.view(with_names=sources_read) for r in rows]
    return sched.view(doc, rev, state.prefs, now=_now(), auth_enabled=_auth_on(state), plan_reads=reads,
                      readiness=readiness, cost_view=cost)


# --------------------------------------------------------------------------- #
# The schedule
# --------------------------------------------------------------------------- #
@router.get("/schedule", response_model=HuntScheduleState)
async def get_schedule(request: Request, state: AppState = Depends(get_state), _=Depends(_READ)
                       ) -> HuntScheduleState:
    await _floor(request, state, "read", [("hunts", "read")])
    doc, rev = await _read_schedule(state)
    return await _schedule_view(request, state, doc, rev)


class SchedulePut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    plan: dict[str, Any] = Field(default_factory=dict)
    expected_plan_revision: int = Field(ge=0)


def _merged_plan(current: HuntingConfig, partial: dict[str, Any]) -> HuntingConfig:
    base = current.model_dump(mode="json")
    for key, value in partial.items():
        if isinstance(value, dict) and isinstance(base.get(key), dict):
            base[key] = {**base[key], **value}
        else:
            base[key] = value
    return HuntingConfig.model_validate(base)


def _invalid(problems: list[tuple[str, str]]) -> HTTPException:
    field, reason = problems[0]
    return _http(422, "hunt_schedule_invalid", f"{field}: {reason}")


def triage_available() -> bool:
    """Lead triage needs LOGS' lead mode and HUNT's triage stack (``engine/hunt_triage.py``,
    HUNT part 3, REV-08); without both, turning it on is refused."""
    try:
        from ..engine.hunt_triage import available
    except Exception:  # noqa: BLE001 - the triage module is absent
        return False
    return bool(available())


@router.put("/schedule", response_model=HuntScheduleState)
async def put_schedule(request: Request, body: SchedulePut, state: AppState = Depends(get_state),
                       _=Depends(_MANAGE)) -> HuntScheduleState:
    await _floor(request, state, "manage", [("hunts", "manage")])
    _no_demo(state)
    current = state.prefs.hunting
    problems = hunting_write_problems(body.plan, source_ids=_source_ids(state))
    if problems:
        raise _invalid(problems)
    try:
        merged = _merged_plan(current, body.plan)
    except Exception as exc:  # noqa: BLE001 - a value the strict check let through
        raise _http(422, "hunt_schedule_invalid", f"plan: {type(exc).__name__}") from exc
    problems = hunting_write_problems(body.plan, source_ids=_source_ids(state), merged=merged)
    if problems:
        raise _invalid(problems)
    if body.expected_plan_revision != current.plan_revision:
        raise _http(409, "hunt_revision_conflict", REVISION)
    if merged.slots.lead_triage and not current.slots.lead_triage and not triage_available():
        raise _http(409, "hunt_triage_unavailable", TRIAGE_UNAVAILABLE)
    doc, _rev = await _read_schedule(state)
    if doc["state"] == "on":
        reads, _ready = await _plan_reads(state, merged)
        if not reads.fits:
            raise _http(422, "hunt_plan_over_cap", hunt_plan.over_cap_sentence(reads))
        added = [sid for sid in merged.sources if sid not in current.sources]
        if added:
            for row in await hunt_plan.readiness(state, state.prefs, added, now=_now()):
                if not row.ready:
                    raise _http(409, "hunt_source_not_ready", hunt_plan.NOT_READY_SENTENCE.format(source=row.name))
    expected = body.expected_plan_revision
    # A zone change while the review is on can leave hours that no run reads (a zone moved
    # west): the plan change's audit row names them.
    gap = sched.zone_change_gap(state.prefs, state.prefs.model_copy(update={"hunting": merged}), doc, now=_now())
    summary = "changed the daily event review's plan"
    tool_input = None
    if gap is not None:
        summary += (f"; the zone change leaves {sched.iso(gap[0])} to {sched.iso(gap[1])} (UTC) "
                    "unreviewed")
        tool_input = {"unreviewed_from": sched.iso(gap[0]), "unreviewed_to": sched.iso(gap[1])}

    def transform(prefs: Any) -> Any:
        if prefs.hunting.plan_revision != expected:
            raise _http(409, "hunt_revision_conflict", REVISION)
        plan = _merged_plan(prefs.hunting, body.plan).model_copy(update={"plan_revision": expected + 1})
        return prefs.model_copy(update={"hunting": plan})

    await audited_prefs_write(
        state, transform=transform, actor=current_username(request) or "", context=audit_context(request),
        summary=summary, action="hunt.schedule_changed", tool_input=tool_input,
        action_type=ActionType.STATUS, surface="hunts", target={"type": "hunt", "id": "schedule"},
    )
    doc, rev = await _read_schedule(state)
    return await _schedule_view(request, state, doc, rev)


class PlanPreviewBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    plan: dict[str, Any] = Field(default_factory=dict)


@router.post("/plan/preview", response_model=HuntPlanPreview)
async def plan_preview(request: Request, body: PlanPreviewBody, state: AppState = Depends(get_state),
                       _=Depends(_READ)) -> HuntPlanPreview:
    await _floor(request, state, "read", [("hunts", "read")])
    problems = hunting_write_problems(body.plan, source_ids=_source_ids(state))
    if problems:
        raise _invalid(problems)
    merged = _merged_plan(state.prefs.hunting, body.plan)
    problems = hunting_write_problems(body.plan, source_ids=_source_ids(state), merged=merged)
    if problems:
        raise _invalid(problems)
    reads, _ready = await _plan_reads(state, merged)
    sources_read = await has_permission(request, "sources", "read")
    rows = await hunt_plan.readiness(state, state.prefs, merged.sources, now=_now())
    return HuntPlanPreview(plan_reads=reads, readiness=[r.view(with_names=sources_read) for r in rows])


class EnableBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_state_revision: int = Field(ge=0)
    expected_plan_revision: int = Field(ge=0)


async def _generation(request: Request, state: AppState) -> str:
    from .routes_jobs import _request_generation

    return await _request_generation(request, state)


@router.post("/schedule/enable", response_model=HuntScheduleState)
async def enable_schedule(request: Request, body: EnableBody, state: AppState = Depends(get_state),
                          _m=Depends(_MANAGE), _s=Depends(_SOURCES), _f=Depends(require_fresh_auth())
                          ) -> HuntScheduleState:
    await _floor(request, state, "manage", [("hunts", "manage")])
    _no_demo(state)
    plan = state.prefs.hunting
    if body.expected_plan_revision != plan.plan_revision:
        raise _http(409, "hunt_revision_conflict", REVISION)
    if not plan.sources:
        raise _http(422, "hunt_no_sources", NO_SOURCES)
    reads, _ready = await _plan_reads(state, plan)
    if not reads.fits:
        raise _http(422, "hunt_plan_over_cap", hunt_plan.over_cap_sentence(reads))
    for row in await hunt_plan.readiness(state, state.prefs, plan.sources, now=_now()):
        if not row.ready:
            raise _http(409, "hunt_source_not_ready", hunt_plan.NOT_READY_SENTENCE.format(source=row.name))
    actor = current_username(request) or ""
    user = current_user(request)
    display = str(getattr(user, "display_name", "") or actor) if user is not None else actor
    generation = await _generation(request, state) if _auth_on(state) else ""
    now = _now()
    store = state.hunt_store
    doc, rev = await _read_schedule(state)
    if rev != body.expected_state_revision:
        raise _http(409, "hunt_revision_conflict", REVISION)

    ended: dict[str, Any] = {}

    def change(payload: dict[str, Any], _r: int) -> dict[str, Any]:
        doc2 = sched.with_defaults(payload)
        # A scheduled run of the old generation stops before the new one starts (HUNT-D4).
        ended.clear()
        ended.update(sched.end_scheduled_claim(doc2, now=now) or {})
        doc2.update({
            "state": "on", "paused_reason": None, "owner": actor, "owner_display": display,
            "owner_generation": generation, "owner_auth_off": not _auth_on(state),
            "generation": int(doc2.get("generation") or 0) + 1, "enabled_at": sched.iso(now),
            "changed_at": sched.iso(now), "waiting": None,
        })
        if not doc2.get("salt"):
            doc2["salt"] = sched.new_salt()
        return doc2

    async def write() -> Any:
        try:
            return await store.mutate(SCHEDULE_KEY, change, expected_rev=body.expected_state_revision)
        except RevisionConflict as exc:
            raise _http(409, "hunt_revision_conflict", REVISION) from exc

    await audited_write(
        state, sink="control", action="hunt.schedule_enabled", target={"type": "hunt", "id": "schedule"},
        expected_revision=rev, changes=[{"field": "state", "before": doc["state"], "after": "on"}], write=write,
        action_type=ActionType.STATUS, actor=actor, surface="hunts", context=audit_context(request),
        result_summary="turned the daily event review on",
        tool_input={"generation": int(doc.get("generation") or 0) + 1, "sources": len(plan.sources)},
    )
    await sched.stop_ended_claim(state, store, ended, now=now)
    doc, rev = await _read_schedule(state)
    sched.publish_schedule(state, doc, now=now)
    return await _schedule_view(request, state, doc, rev)


class DisableBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_state_revision: int = Field(ge=0)


@router.post("/schedule/disable", response_model=HuntScheduleState)
async def disable_schedule(request: Request, body: DisableBody, state: AppState = Depends(get_state),
                           _=Depends(_MANAGE)) -> HuntScheduleState:
    await _floor(request, state, "manage", [("hunts", "manage")])
    _no_demo(state)
    actor = current_username(request) or ""
    now = _now()
    store = state.hunt_store
    doc, rev = await _read_schedule(state)
    if rev != body.expected_state_revision:
        raise _http(409, "hunt_revision_conflict", REVISION)

    ended: dict[str, Any] = {}

    def change(payload: dict[str, Any], _r: int) -> dict[str, Any]:
        doc2 = sched.with_defaults(payload)
        doc2.update({"state": "off", "paused_reason": None, "changed_at": sched.iso(now), "waiting": None})
        # A claimed scheduled run reads nothing once the review is off (HUNT-D4, 5.1 step 2).
        ended.clear()
        ended.update(sched.end_scheduled_claim(doc2, now=now) or {})
        return doc2

    async def write() -> Any:
        try:
            return await store.mutate(SCHEDULE_KEY, change, expected_rev=body.expected_state_revision)
        except RevisionConflict as exc:
            raise _http(409, "hunt_revision_conflict", REVISION) from exc

    await audited_write(
        state, sink="control", action="hunt.schedule_disabled", target={"type": "hunt", "id": "schedule"},
        expected_revision=rev, changes=[{"field": "state", "before": doc["state"], "after": "off"}], write=write,
        action_type=ActionType.STATUS, actor=actor, surface="hunts", context=audit_context(request),
        result_summary="turned the daily event review off",
    )
    await sched.stop_ended_claim(state, store, ended, now=now)
    doc, rev = await _read_schedule(state)
    sched.publish_schedule(state, doc, now=now)
    return await _schedule_view(request, state, doc, rev)


# --------------------------------------------------------------------------- #
# Run now and the active run
# --------------------------------------------------------------------------- #
@router.post("/runs", status_code=202, response_model=HuntRunStarted)
async def run_now(request: Request, body: dict[str, Any] = Body(default_factory=dict),
                  state: AppState = Depends(get_state), _r=Depends(_RUN), _s=Depends(_SOURCES)) -> HuntRunStarted:
    await _floor(request, state, "run", [("hunts", "run")])
    _no_demo(state)
    from ..engine import hunt_run

    try:
        started = await hunt_run.start_manual(
            state, actor=current_username(request) or "",
            generation=await _generation(request, state) if _auth_on(state) else "",
            context=audit_context(request), now=_now(),
        )
    except hunt_run.ManualRunRefused as exc:
        raise _http(exc.status, exc.code, exc.message) from exc
    return HuntRunStarted(run_id=started[0], job_id=started[1])


@router.get("/runs/active", response_model=HuntActiveRunView)
async def active_run(request: Request, state: AppState = Depends(get_state), _=Depends(_READ)) -> HuntActiveRunView:
    await _floor(request, state, "read", [("hunts", "read")])
    doc, _rev = await _read_schedule(state)
    active = doc.get("active_run")
    return HuntActiveRunView(active_run=HuntActiveRun.model_validate(active) if isinstance(active, dict) else None)


# --------------------------------------------------------------------------- #
# Reports
# --------------------------------------------------------------------------- #
@router.get("/reports", response_model=HuntReportsPage)
async def list_reports(request: Request, kind: str | None = Query(default=None),
                       limit: int = Query(default=30, ge=1, le=100), before: str | None = Query(default=None),
                       state: AppState = Depends(get_state), _=Depends(_READ)) -> HuntReportsPage:
    await _floor(request, state, "read", [("hunts", "read")])
    if kind not in (None, "scheduled", "manual"):
        raise _http(422, "hunt_query_invalid", "kind: choose scheduled or manual")
    if before is not None and not _is_date(before):
        raise _http(422, "hunt_query_invalid", f"before: {before} is not a date")
    store = await _store(state)
    try:
        index = await store.read("index")
    except HuntStoreUnavailable as exc:
        raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
    rows = [r for r in index.get("rows") or [] if isinstance(r, dict)]
    if kind is not None:
        rows = [r for r in rows if r.get("kind") == kind]
    if before is not None:
        rows = [r for r in rows if str(r.get("reviewed_date")) < before]
    page, more = rows[:limit], rows[limit:]
    return HuntReportsPage(items=[HuntReportSummary.model_validate(r) for r in page],
                           next=str(page[-1].get("reviewed_date")) if more and page else None)


def _is_date(text: str) -> bool:
    from datetime import date

    try:
        date.fromisoformat(text)
    except ValueError:
        return False
    return len(text) == 10


@router.get("/reports/{run_id}", response_model=HuntReport, response_model_by_alias=True)
async def get_report(request: Request, run_id: str = Path(pattern=HUNT_RUN_ID_PATTERN),
                     state: AppState = Depends(get_state), _=Depends(_READ)) -> Any:
    await _floor(request, state, "read", [("hunts", "read")])
    from ..engine.hunt_leads import overlay_states
    from ..stores.hunts import report_payload

    store = await _store(state)
    try:
        found = await store.read_report(run_id)
    except HuntStoreUnavailable as exc:
        raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
    if found is None:
        raise _http(404, "hunt_report_not_found", REPORT_GONE)
    payload = await overlay_states(store, report_payload(*found))
    if not await has_permission(request, "sources", "read"):
        payload["queries"] = []
        for lead in payload.get("leads") or []:
            lead["event_refs"] = []
            # SEC-1: lead triage's note cites events too (source, index and id).
            note = lead.get("ai_note")
            if isinstance(note, dict):
                lead["ai_note"] = {**note, "event_refs": []}
        review = payload.get("random_review")
        if isinstance(review, dict):
            review["candidates"] = [{**c, "ref": {"source_id": "", "index": "", "id": "", "at": None}}
                                    for c in review.get("candidates") or []]
    if not await has_permission(request, "cost", "view"):
        payload = withhold_cost(payload)
    await _note_view(state, request, run_id)
    return HuntReport.model_validate(payload).model_dump(mode="json", by_alias=True)


def withhold_cost(payload: dict[str, Any]) -> dict[str, Any]:
    """Every cost figure removed for a caller without ``cost:view`` (HUNT-D45)."""
    out = dict(payload)
    out["cost_usd"] = None
    out["cost_withheld"] = True
    for lead in out.get("leads") or []:
        note = lead.get("ai_note")
        if isinstance(note, dict):
            note["cost_usd"] = None
    return out


async def _note_view(state: AppState, request: Request, run_id: str) -> None:
    """One coalesced ``hunt.report_viewed`` row per viewer and report each 10 minutes, in
    every sign-in mode (``analyst`` with sign-in off; the Demo audit while Demo Mode is on: a
    Demo read writes no row to the real audit log)."""
    audit = state.execution_audit if state.demo_active else state.control_audit
    try:
        await REPORT_VIEWS.note(audit, actor=current_username(request) or "analyst",
                            view={"run_id": run_id}, summary=f"viewed the daily event review report {run_id}",
                            context=audit_context(request))
    except Exception as exc:  # noqa: BLE001 - a view row never fails the read
        logger.debug("hunt report view row not written: %s", exc)


# --------------------------------------------------------------------------- #
# A report's events, re-read, and its download
# --------------------------------------------------------------------------- #
ROW_LIMIT = 50
DOWNLOAD_ROWS = 1_000


async def _report_or_404(state: AppState, run_id: str) -> tuple[Any, dict[str, Any]]:
    from ..stores.hunts import report_payload

    store = await _store(state)
    try:
        found = await store.read_report(run_id)
    except HuntStoreUnavailable as exc:
        raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
    if found is None:
        raise _http(404, "hunt_report_not_found", REPORT_GONE)
    return store, report_payload(*found)


def _lead_refs(report: dict[str, Any], lead_key: str) -> list[dict[str, Any]]:
    lead = next((x for x in report.get("leads") or [] if isinstance(x, dict) and x.get("lead_key") == lead_key), None)
    if lead is None:
        from ..engine.hunt_leads import LEAD_GONE

        raise _http(404, "hunt_lead_not_found", LEAD_GONE)
    return [dict(r) for r in lead.get("event_refs") or [] if isinstance(r, dict)]


def _candidate_refs(report: dict[str, Any]) -> list[dict[str, Any]]:
    review = report.get("random_review") if isinstance(report.get("random_review"), dict) else {}
    return [dict(c["ref"]) for c in review.get("candidates") or [] if isinstance(c, dict) and isinstance(c.get("ref"), dict)]


async def reread_rows(state: AppState, refs: list[dict[str, Any]], *, actor: str, run_id: str,
                      lead_id: str = "", purpose: str = "view") -> list[dict[str, Any]]:
    """Each reference re-read as the Logs explorer's compact row: a native source in one
    ``fetch_by_keys`` read on its read-only client (#1), a push source's ring by id, each read
    with its ``ES_QUERY`` row (the person as actor) written before it is sent, in every sign-in
    mode (#2). A row the source no longer holds reads ``aged_out`` (``not_in_ring`` for a ring),
    a source that is gone or does not answer, or whose row cannot be written,
    ``source_unavailable``. Nothing here reaches a model (#7)."""
    import contextlib

    from ..connectors.base import before_send_scope
    from ..engine.hunt_leads import open_source, person_callback, read_refs
    from ..engine.log_explore import compact_row

    out: list[dict[str, Any]] = []
    prefs = state.execution_prefs if state.demo_active else state.prefs
    callback = person_callback(state, actor=actor, lead_id=lead_id, purpose=purpose, run_id=run_id)
    async with contextlib.AsyncExitStack() as stack:
        found: dict[tuple[str, str, str], tuple[Any, Any]] = {}
        failed: set[str] = set()
        modes: dict[str, str] = {}
        for sid in dict.fromkeys(str(r.get("source_id")) for r in refs):
            mine = [r for r in refs if str(r.get("source_id")) == sid]
            try:
                opened = await open_source(state, stack, sid)
            except Exception:  # noqa: BLE001
                opened = None
            if opened is None:
                failed.add(sid)
                continue
            modes[sid] = opened.mode
            try:
                with before_send_scope(callback):
                    events = await read_refs(opened, mine, prefs)
            except Exception as exc:  # noqa: BLE001 - one source degrades alone
                logger.info("hunt report rows of %s not read: %s", sid, type(exc).__name__)
                failed.add(sid)
                continue
            for (index, event_id), ev in events.items():
                found[(sid, index, event_id)] = (ev, opened)
        for ref in refs:
            sid, index, event_id = str(ref.get("source_id")), str(ref.get("index") or ""), str(ref.get("id"))
            entry: dict[str, Any] = {"ref": ref, "status": "ok", "row": None}
            hit = found.get((sid, index, event_id))
            if sid in failed:
                entry["status"] = "source_unavailable"
            elif hit is None:
                entry["status"] = "not_in_ring" if modes.get(sid) == "ring" else "aged_out"
            else:
                ev, opened = hit
                entry["row"] = compact_row(ev, source_id=sid, source_name=opened.name, scale_max=opened.scale_max,
                                           native=opened.mode == "native", rule_field=opened.rule_field,
                                           simulated=state.demo_active)
            out.append(entry)
    return out


@router.get("/reports/{run_id}/rows", response_model=HuntReportRows)
async def report_rows(request: Request, run_id: str = Path(pattern=HUNT_RUN_ID_PATTERN),
                      lead: str | None = Query(default=None, pattern=HUNT_LEAD_KEY_PATTERN),
                      candidates: int | None = Query(default=None, ge=1, le=1),
                      limit: int = Query(default=20, ge=1, le=ROW_LIMIT), offset: int = Query(default=0, ge=0),
                      state: AppState = Depends(get_state), _r=Depends(_READ), _s=Depends(_SOURCES)) -> Any:
    """The events a lead (``?lead=<lead key>``) or the random review's candidates
    (``?candidates=1``) rest on, re-read (HUNT SPEC 4.5)."""
    await _floor(request, state, "read", [("hunts", "read")])
    if (lead is None) == (candidates is None):
        raise _http(422, "hunt_query_invalid", "lead: choose a lead or candidates=1")
    _store_, report = await _report_or_404(state, run_id)
    refs = _lead_refs(report, lead) if lead is not None else _candidate_refs(report)
    page = refs[offset:offset + limit]
    lead_id = next((str(x.get("lead_id") or "") for x in report.get("leads") or []
                    if isinstance(x, dict) and lead is not None and x.get("lead_key") == lead), "")
    await _note_view(state, request, run_id)
    rows = await reread_rows(state, page, actor=current_username(request) or "analyst", run_id=run_id,
                             lead_id=lead_id, purpose="show its events" if lead is not None else
                             "show the random review's candidates")
    return HuntReportRows(rows=[HuntReportRow.model_validate(r) for r in rows], total=len(refs))


#: The download's CSV columns, in order (``cost_usd`` only for a caller with ``cost:view``).
DOWNLOAD_COLUMNS: tuple[str, ...] = (
    "kind", "run_id", "reviewed_date", "zone", "state", "slot", "method", "outcome", "not_run_reason", "reads",
    "leads", "lead_id", "entity_kind", "entity", "pair_kind", "pair", "score", "methods", "new", "review_sample",
    "event_total", "event_total_basis", "source_id", "index", "event_id", "at", "status", "rule", "user", "host",
    "source_ip", "action", "outcome_field", "message",
)


def _download_lines(report: dict[str, Any], rows: list[dict[str, Any]], *, cost: bool) -> list[dict[str, Any]]:
    head = {"kind": "report", "run_id": report.get("run_id"), "reviewed_date": report.get("reviewed_date"),
            "zone": report.get("zone"), "state": report.get("state"), "leads": len(report.get("leads") or []),
            "reads": (report.get("reads") or {}).get("used")}
    if cost:
        head["cost_usd"] = report.get("cost_usd")
    lines = [head]
    for slot in report.get("slots") or []:
        lines.append({"kind": "slot", "run_id": report.get("run_id"), "slot": slot.get("slot"),
                      "method": slot.get("hunt_id") or slot.get("method"), "outcome": slot.get("outcome"),
                      "not_run_reason": slot.get("not_run_reason"), "reads": slot.get("reads"),
                      "leads": slot.get("leads")})
    for lead in report.get("leads") or []:
        entity, pair = lead.get("entity") or {}, lead.get("pair") or {}
        lines.append({"kind": "lead", "run_id": report.get("run_id"), "lead_id": lead.get("lead_id"),
                      "entity_kind": entity.get("kind"), "entity": entity.get("value"),
                      "pair_kind": pair.get("kind"), "pair": pair.get("value"),
                      "score": (lead.get("score") or {}).get("total"), "methods": " ".join(lead.get("methods") or []),
                      "new": lead.get("new"), "review_sample": lead.get("review_sample"),
                      "event_total": lead.get("event_total"), "event_total_basis": lead.get("event_total_basis"),
                      "state": lead.get("state")})
    for entry in rows:
        ref, row = entry.get("ref") or {}, entry.get("row") or {}
        lines.append({"kind": "event", "run_id": report.get("run_id"), "lead_id": entry.get("lead_id"),
                      "source_id": ref.get("source_id"), "index": ref.get("index"), "event_id": ref.get("id"),
                      "at": ref.get("at"), "status": entry.get("status"), "rule": row.get("rule"),
                      "user": row.get("user"), "host": row.get("host"), "source_ip": row.get("source_ip"),
                      "action": row.get("action"), "outcome_field": row.get("outcome"), "message": row.get("message")})
    return lines


def _csv(lines: list[dict[str, Any]], *, cost: bool) -> str:
    from ..engine.audit_export import defuse_formula

    columns = [*DOWNLOAD_COLUMNS, *(("cost_usd",) if cost else ())]

    def cell(value: Any) -> str:
        if value is None:
            return ""
        text = defuse_formula("true" if value is True else "false" if value is False else str(value))
        return '"' + text.replace('"', '""') + '"' if any(c in text for c in ',"\n\r') else text

    out = [",".join(columns)]
    for line in lines:
        out.append(",".join(cell(line.get(c)) for c in columns))
    return "\r\n".join(out) + "\r\n"


@router.get("/reports/{run_id}/download")
async def download_report(request: Request, run_id: str = Path(pattern=HUNT_RUN_ID_PATTERN),
                          format: str = Query(default="ndjson"),  # noqa: A002 - the wire name
                          state: AppState = Depends(get_state), _=Depends(_READ)) -> Any:
    """The report as a file built on request: its slots and leads, plus up to 1,000 re-read
    rows for a caller with ``sources:read``; every CSV cell through ``defuse_formula``; no cost
    column without ``cost:view``. One ``hunt.report_downloaded`` row per download."""
    import json

    from fastapi.responses import Response

    await _floor(request, state, "read", [("hunts", "read")])
    if format not in ("ndjson", "csv"):
        raise _http(422, "hunt_query_invalid", "format: choose ndjson or csv")
    store, report = await _report_or_404(state, run_id)
    from ..engine.hunt_leads import overlay_states

    report = await overlay_states(store, report)
    cost = await has_permission(request, "cost", "view")
    sources = await has_permission(request, "sources", "read")

    async def build() -> str:
        rows: list[dict[str, Any]] = []
        if sources:
            refs: list[dict[str, Any]] = []
            for lead in report.get("leads") or []:
                for ref in lead.get("event_refs") or []:
                    refs.append({**ref, "_lead": lead.get("lead_id")})
            refs += [{**r, "_lead": None} for r in _candidate_refs(report)]
            refs = refs[:DOWNLOAD_ROWS]
            plain = [{k: v for k, v in r.items() if k != "_lead"} for r in refs]
            read = await reread_rows(state, plain, actor=current_username(request) or "analyst", run_id=run_id,
                                     purpose="download the report")
            for ref, entry in zip(refs, read):
                entry["lead_id"] = ref.get("_lead")
                rows.append(entry)
        lines = _download_lines(report, rows, cost=cost)
        if format == "csv":
            return _csv(lines, cost=cost)
        return "".join(json.dumps(line, sort_keys=True, ensure_ascii=False) + "\n" for line in lines)

    sink = "execution" if state.demo_active else "control"
    body = await audited_write(
        state, sink=sink, action="hunt.report_downloaded", target={"type": "hunt", "id": run_id},
        expected_revision=None, changes=None, write=build, action_type=ActionType.AUDIT_VIEW,
        actor=current_username(request) or "", surface="hunts", context=audit_context(request),
        result_summary=f"downloaded the daily event review report {run_id} as {format}",
        tool_input={"format": format, "rows": bool(sources)},
    )
    media = "text/csv; charset=utf-8" if format == "csv" else "application/x-ndjson"
    filename = f"daily-event-review-{report.get('reviewed_date')}-{run_id}.{'csv' if format == 'csv' else 'ndjson'}"
    return Response(content=body, media_type=media,
                    headers={"Content-Disposition": f'attachment; filename="{filename}"',
                             "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"})


class PurgeBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    confirm: str = ""


@router.delete("/reports", response_model=dict)
async def purge_reports(request: Request, body: PurgeBody, state: AppState = Depends(get_state),
                        _m=Depends(_MANAGE), _f=Depends(require_fresh_auth())) -> dict[str, Any]:
    await _floor(request, state, "manage", [("hunts", "manage")])
    _no_demo(state)
    if body.confirm != CONFIRM:
        raise _http(400, "hunt_confirm_required", "Type DELETE HUNT REPORTS to confirm.")
    doc, _rev = await _read_schedule(state)
    if doc.get("active_run"):
        raise _http(409, "hunt_running", RUNNING)
    from ..engine.reset import clear_hunt_reports

    async def write() -> int:
        removed, ok = await clear_hunt_reports(state, cancel_active=False)
        if not ok:
            raise _http(503, "hunt_store_unavailable", STORE_DOWN)
        return removed

    removed = await audited_write(
        state, sink="control", action="hunt.reports_purged", target={"type": "hunt", "id": "reports"},
        expected_revision=None, changes=None, write=write, action_type=ActionType.RESET,
        actor=current_username(request) or "", surface="hunts", context=audit_context(request),
        result_summary="deleted the daily event review's reports",
    )
    return {"deleted": int(removed)}


# --------------------------------------------------------------------------- #
# Leads (REV-05, HUNT SPEC 5.4)
# --------------------------------------------------------------------------- #
def _lead_error(exc: Any) -> HTTPException:
    return _http(exc.status, exc.code, exc.message)


async def _find(store: Any, lead_id: str) -> Any:
    from ..engine import hunt_leads

    try:
        return await hunt_leads.find_lead(store, lead_id)
    except hunt_leads.LeadError as exc:
        raise _lead_error(exc) from exc
    except HuntStoreUnavailable as exc:
        raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc


@router.get("/leads", response_model=HuntLeadsPage)
async def list_leads(request: Request, method: str | None = Query(default=None, max_length=80),
                     lead_state: str | None = Query(default=None, alias="state"),
                     grade: str | None = Query(default=None), new: bool | None = Query(default=None),
                     date_from: str | None = Query(default=None, alias="from"),
                     date_to: str | None = Query(default=None, alias="to"),
                     limit: int = Query(default=50, ge=1, le=200), cursor: str | None = Query(default=None, max_length=40),
                     state: AppState = Depends(get_state), _=Depends(_READ)) -> HuntLeadsPage:
    """Lead rows from the lead day documents only: the last 14 reviewed dates by default and
    at most 31 a request; ``more_in_reports`` counts the leads kept in their reports only."""
    from ..engine import hunt_leads

    await _floor(request, state, "read", [("hunts", "read")])
    if lead_state not in (None, "open", "graded", "promoted", "suppressed"):
        raise _http(422, "hunt_query_invalid", "state: choose open, graded, promoted or suppressed")
    if grade not in (None, *HUNT_GRADES):
        raise _http(422, "hunt_query_invalid", "grade: choose useful, benign or not_enough_information")
    store = await _store(state)
    today = await _today(state)
    try:
        page = await hunt_leads.list_leads(store, date_from=date_from, date_to=date_to, method=method,
                                           state=lead_state, grade=grade, new=new, limit=limit, cursor=cursor,
                                           today=today)
    except hunt_leads.LeadError as exc:
        raise _lead_error(exc) from exc
    except HuntStoreUnavailable as exc:
        raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
    return HuntLeadsPage.model_validate(page)


async def _today(state: AppState) -> Any:
    """Today in the schedule's zone (the Demo's start date while Demo Mode is on)."""
    if state.demo_active:
        from ..engine import demo_hunts

        return demo_hunts.demo_today(state)
    tz, _name = sched.schedule_zone(state.prefs)
    return _now().astimezone(tz).date()


class GradeBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    grade: str


@router.post("/leads/{lead_id}/grade", response_model=HuntLeadRow)
async def grade_lead(request: Request, body: GradeBody, lead_id: str = Path(pattern=HUNT_LEAD_ID_PATTERN),
                     state: AppState = Depends(get_state), _=Depends(_RUN)) -> HuntLeadRow:
    """One grade (a later grade replaces the earlier one; both rows stay in the audit log)."""
    from ..engine import hunt_leads

    await _floor(request, state, "run", [("hunts", "run")])
    _no_demo(state)
    if body.grade not in HUNT_GRADES:
        raise _http(422, "hunt_query_invalid", "grade: choose useful, benign or not_enough_information")
    store = state.hunt_store
    ref = await _find(store, lead_id)
    actor = current_username(request) or ""
    before = ref.current.get("grade")

    async def write() -> dict[str, Any]:
        return await hunt_leads.grade_lead(store, ref, body.grade, actor=actor, now=_now())

    try:
        row = await audited_write(
            state, sink="control", action="hunt.lead_graded", target={"type": "hunt", "id": lead_id},
            expected_revision=None, changes=[{"field": "grade", "before": before, "after": body.grade}], write=write,
            action_type=ActionType.COLLAB, actor=actor, surface="hunts", context=audit_context(request),
            result_summary=f"graded a daily event review lead {body.grade.replace('_', ' ')}",
            tool_input={"lead_id": lead_id, "review_sample": bool(ref.lead.get("review_sample"))},
        )
    except HuntStoreUnavailable as exc:
        raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
    return HuntLeadRow.model_validate(row)


class PromoteBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    assignee: str | None = Field(default=None, max_length=128)


async def _promote_checks(request: Request, state: AppState, ref: Any, body: PromoteBody) -> tuple[str, str]:
    """The pre-checks of Promote and Investigate (no row): not already an open case, the
    assignee can hold it, ``cases:assign`` for another assignee. Returns ``(actor, assignee)``."""
    from ..engine import hunt_leads

    actor = current_username(request) or ""
    assignee = (body.assignee or "").strip() or actor or "analyst"
    case = await hunt_leads.promoted_case(state, ref)
    if case is not None:
        number = str(case.case_number or case.case_id)
        raise _http(409, "hunt_lead_already_promoted", hunt_leads.ALREADY_PROMOTED.format(number=number))
    if _auth_on(state) and assignee.lower() != actor.lower():
        if not await has_permission(request, "cases", "assign"):
            await record_access_denied(request, [("cases", "assign")])
            raise HTTPException(status_code=403, detail="permission denied: cases:assign")
    ok = await hunt_leads.assignee_can_hold(state, assignee)
    if ok is None:
        raise _http(503, "hunt_store_unavailable", STORE_DOWN)
    if not ok:
        raise _http(422, "hunt_assignee_invalid", hunt_leads.ASSIGNEE_INVALID.format(name=assignee[:80]))
    return actor, assignee


@router.post("/leads/{lead_id}/promote", response_model=HuntPromoted)
async def promote_lead(request: Request, body: PromoteBody | None = None,
                       lead_id: str = Path(pattern=HUNT_LEAD_ID_PATTERN), state: AppState = Depends(get_state),
                       _r=Depends(_RUN), _c=Depends(require_permission("cases", "write"))) -> HuntPromoted:
    """Make the lead a case (HUNT SPEC 5.4, HUNT-D17): audited before the case write; the
    lead's events re-read on the read-only client; a held candidate taken by the assignee."""
    from ..engine import hunt_leads

    await _floor(request, state, "run", [("hunts", "run")])
    _no_demo(state)
    body = body or PromoteBody()
    store = state.hunt_store
    # BS-6: one Promote or Investigate of a lead at a time; the second reads the first's case
    # (its lead row is read inside the lock) and answers 409 hunt_lead_already_promoted.
    async with hunt_leads.lead_lock(lead_id):
        ref = await _find(store, lead_id)
        actor, assignee = await _promote_checks(request, state, ref, body)
        done = await _promote(request, state, ref, actor=actor, assignee=assignee)
    return HuntPromoted(case_id=done.case.case_id, case_number=str(done.case.case_number or "") or None,
                        attached=done.attached, policy_matched=done.policy_matched,
                        assignee=str(done.case.assignee or "") or None, assignee_kept=done.assignee_kept)


async def _promote(request: Request, state: AppState, ref: Any, *, actor: str, assignee: str) -> Any:
    from ..engine import hunt_leads

    async def write() -> Any:
        return await hunt_leads.promote(state, ref, actor=actor, assignee=assignee, now=_now())

    try:
        return await audited_write(
            state, sink="control", action="hunt.lead_promoted", target={"type": "hunt", "id": ref.lead_id},
            expected_revision=None, changes=[{"field": "state", "before": ref.current.get("state"), "after": "promoted"}],
            write=write, action_type=ActionType.COLLAB, actor=actor, surface="hunts", context=audit_context(request),
            # Written before the case write, so it names the assignee asked for, never as the
            # case's owner: an open case someone already owns keeps its owner (BS-5, NP-4), which
            # the case's hunt_promoted history entry records.
            result_summary=(f"made a case from a daily event review lead (assignee asked for: {assignee}; "
                            "an open case that already has an owner keeps them)")[:300],
            tool_input={"lead_id": ref.lead_id, "assignee": assignee, "methods": ref.methods[:6]},
        )
    except hunt_leads.LeadError as exc:
        raise _lead_error(exc) from exc
    except HuntStoreUnavailable as exc:
        raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc


@router.post("/leads/{lead_id}/investigate", status_code=202, response_model=HuntInvestigateStarted)
async def investigate_lead(request: Request, body: PromoteBody | None = None,
                           lead_id: str = Path(pattern=HUNT_LEAD_ID_PATTERN), state: AppState = Depends(get_state),
                           _r=Depends(_RUN), _c=Depends(require_permission("cases", "write")),
                           _i=Depends(require_permission("cases", "reinvestigate"))) -> HuntInvestigateStarted:
    """Promote (or use the open case the lead already is), then start a forced manual AI
    investigation and answer at once (HUNT SPEC 5.4). The auto-close policy applies, as for any
    investigation a person starts."""
    from ..agents.pipeline import INVESTIGATION_RUN_PREFIX
    from ..constants import SourceSurface
    from ..engine import hunt_leads
    from ..utils import new_id
    from .routes import _run_manual_investigation
    from .routes_investigations import reserve_manual_run

    await _floor(request, state, "investigate", [("hunts", "run"), ("cases", "reinvestigate")])
    _no_demo(state)
    body = body or PromoteBody()
    store = state.hunt_store
    actor = current_username(request) or ""
    # BS-6: the promotion half is serialised per lead with Promote (see promote_lead).
    async with hunt_leads.lead_lock(lead_id):
        ref = await _find(store, lead_id)
        case = await hunt_leads.promoted_case(state, ref)
        done = None
        if case is None:
            actor, assignee = await _promote_checks(request, state, ref, body)
            done = await _promote(request, state, ref, actor=actor, assignee=assignee)
    if done is not None:
        case, cluster = done.case, done.cluster
    else:
        try:
            events, gone = await hunt_leads.reread_members(state, ref, actor=actor, purpose="investigate")
        except HuntStoreUnavailable as exc:
            raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
        if not events:
            raise _http(409, "hunt_lead_events_gone", hunt_leads.EVENTS_GONE.format(source=gone))
        cluster = hunt_leads.cluster_for_lead(ref.lead, events, state.prefs)
        cluster = cluster.model_copy(update={"signature": case.cluster_signature})
    run_id = new_id(INVESTIGATION_RUN_PREFIX)
    reservation = await reserve_manual_run(request, state.investigations, case, run_id=run_id,
                                           requested_by=actor or None)
    spawned = False
    try:
        async def write() -> None:
            await hunt_leads.apply_counters(store, ref.reviewed_date, ref.methods, {hunt_leads.C_INVESTIGATED: 1})

        await audited_write(
            state, sink="control", action="hunt.lead_investigated", target={"type": "hunt", "id": lead_id},
            expected_revision=None, changes=None, write=write, action_type=ActionType.DECISION, actor=actor,
            surface="hunts", context=audit_context(request), case_id=case.case_id,
            result_summary="started an AI investigation from a daily event review lead",
            tool_input={"lead_id": lead_id, "run_id": run_id},
        )
        task = state.spawn_mutation_task(
            _run_manual_investigation(
                state.pipeline, cluster, SourceSurface.INVESTIGATE, state.execution_prefs,
                query_source=state.active_source_for_id(case.source_id), reservation=reservation,
                trigger="manual", requested_by=actor or None, known_case_id=case.case_id,
                target_case_id=case.case_id, run_id=run_id,
            ),
            name=f"hunt-lead-investigate:{case.case_id}",
        )
        spawned = True
        task.add_done_callback(lambda _task: reservation.release())
    finally:
        if not spawned:
            reservation.release()
    return HuntInvestigateStarted(case_id=case.case_id, run_id=run_id)


# --------------------------------------------------------------------------- #
# Suppressions
# --------------------------------------------------------------------------- #
@router.get("/suppressions", response_model=HuntSuppressionsPage)
async def list_suppressions(request: Request, state: AppState = Depends(get_state), _=Depends(_READ)
                            ) -> HuntSuppressionsPage:
    from ..engine import hunt_leads

    await _floor(request, state, "read", [("hunts", "read")])
    store = await _store(state)
    try:
        page = await hunt_leads.list_suppressions(store, now=_now())
    except HuntStoreUnavailable as exc:
        raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
    return HuntSuppressionsPage.model_validate(page)


class SuppressionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lead_id: str = Field(pattern=HUNT_LEAD_ID_PATTERN)
    method: str = Field(max_length=80)
    days: int | None = Field(default=None, ge=1, le=180)
    reason: str | None = Field(default=None, max_length=120)


@router.post("/suppressions", response_model=HuntSuppression)
async def add_suppression(request: Request, body: SuppressionBody, state: AppState = Depends(get_state),
                          _=Depends(_MANAGE)) -> HuntSuppression:
    """Mark benign: suppress the lead's method family for its lead key (HUNT-D44); later
    reports drop that method's finding of the key and count it."""
    from ..engine import hunt_leads

    await _floor(request, state, "manage", [("hunts", "manage")])
    _no_demo(state)
    if body.reason and "<" in body.reason:
        raise _http(422, "hunt_query_invalid", "reason: plain text only")
    store = state.hunt_store
    ref = await _find(store, body.lead_id)
    days = int(body.days or state.prefs.hunting.suppression_default_days)
    actor = current_username(request) or ""

    async def precheck() -> None:
        fam = hunt_leads.method_family(ref, body.method)
        if fam is None:
            raise _http(422, "hunt_query_invalid", hunt_leads.METHOD_NOT_OF_LEAD.format(method=body.method[:80]))
        try:
            held = await hunt_leads.list_suppressions(store, now=_now())
        except HuntStoreUnavailable as exc:
            raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
        exists = any(r.get("method") == fam and r.get("lead_key") == ref.lead_key for r in held["items"])
        if held["active"] >= hunt_leads.MAX_SUPPRESSIONS and not exists:
            raise _http(409, "hunt_suppressions_full", hunt_leads.SUPPRESSIONS_FULL)

    async def write() -> dict[str, Any]:
        return await hunt_leads.add_suppression(store, ref, method=body.method, days=days, reason=body.reason or "",
                                                actor=actor, now=_now())

    try:
        row = await audited_write(
            state, sink="control", action="hunt.suppression_added", target={"type": "hunt", "id": body.lead_id},
            expected_revision=None, changes=None, write=write, precheck=precheck, action_type=ActionType.STATUS,
            actor=actor, surface="hunts", context=audit_context(request),
            result_summary=f"suppressed a daily event review lead's {body.method} finding for {days} days"[:300],
            tool_input={"lead_id": body.lead_id, "method": body.method, "days": days},
        )
    except hunt_leads.LeadError as exc:
        raise _lead_error(exc) from exc
    except HuntStoreUnavailable as exc:
        raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
    return HuntSuppression.model_validate(row)


@router.delete("/suppressions/{sup_id}", response_model=dict)
async def remove_suppression(request: Request, sup_id: str = Path(pattern=r"^sup-[0-9a-f]{12}$"),
                             state: AppState = Depends(get_state), _=Depends(_MANAGE)) -> dict[str, Any]:
    from ..engine import hunt_leads

    await _floor(request, state, "manage", [("hunts", "manage")])
    _no_demo(state)
    store = state.hunt_store
    actor = current_username(request) or ""

    async def precheck() -> None:
        try:
            held = await hunt_leads.list_suppressions(store, now=_now())
        except HuntStoreUnavailable as exc:
            raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
        if not any(r.get("id") == sup_id for r in held["items"]):
            raise _http(404, "hunt_suppression_not_found", hunt_leads.SUPPRESSION_GONE)

    async def write() -> dict[str, Any]:
        return await hunt_leads.remove_suppression(store, sup_id, now=_now())

    try:
        await audited_write(
            state, sink="control", action="hunt.suppression_removed", target={"type": "hunt", "id": sup_id},
            expected_revision=None, changes=None, write=write, precheck=precheck, action_type=ActionType.STATUS,
            actor=actor, surface="hunts", context=audit_context(request),
            result_summary="removed a daily event review suppression",
        )
    except hunt_leads.LeadError as exc:
        raise _lead_error(exc) from exc
    except HuntStoreUnavailable as exc:
        raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
    return {"removed": True}


# --------------------------------------------------------------------------- #
# Metrics
# --------------------------------------------------------------------------- #
@router.get("/metrics", response_model=HuntMetrics)
async def metrics(request: Request, state: AppState = Depends(get_state), _=Depends(_READ)) -> HuntMetrics:
    """90 days from at most four month documents; precision only from 30 graded sample leads."""
    from ..engine import hunt_leads

    await _floor(request, state, "read", [("hunts", "read")])
    store = await _store(state)
    try:
        out = await hunt_leads.read_metrics(store, today=await _today(state))
    except HuntStoreUnavailable as exc:
        raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
    out["demo"] = bool(state.demo_active)
    if not await has_permission(request, "cost", "view"):
        out = hunt_leads.withhold_metrics_cost(out)
    return HuntMetrics.model_validate(out)


# --------------------------------------------------------------------------- #
# The library
# --------------------------------------------------------------------------- #
#: The most sources the library's readiness opens (the plan's bound).
LIBRARY_SOURCES = 8


async def _library_targets(state: AppState, stack: Any) -> list[Any]:
    """The sources the library's readiness reads: the plan's selected sources (every
    configured source, at most eight, while none is selected), as the review would open them
    (the Demo Elasticsearch source while Demo Mode is on). Metadata reads on the read-only
    client only (field capabilities and index listings, cached ten minutes), never a log read."""
    from ..engine.hunt_targets import review_sources

    if state.demo_active:
        from ..engine import demo_hunts

        prefs = demo_hunts.demo_prefs(state.execution_prefs)
        client = state._demo.elastic.client  # noqa: SLF001 - the Demo source's in-memory client

        def es_for(_src: Any) -> tuple[Any, bool]:
            return client, False

        ingest = None
    else:
        prefs = state.prefs
        es_for = state.es_client_for_source
        ingest = getattr(state, "real_ingest_service", None) or getattr(state, "ingest_service", None)
    ids = list(prefs.hunting.sources) or [s.id for s in prefs.sources]
    return await review_sources(prefs, ids[:LIBRARY_SOURCES], stack=stack, es_client_for_source=es_for,
                                ingest_service=ingest)


def _library_readiness(hunt: Any, targets: list[Any]) -> tuple[list[dict[str, Any]], dict[str, str]]:
    """Per source, whether the review would run ``hunt`` there (the run's rule: a readable
    source that holds every field the hunt needs; a push source's fields are matched when
    read) and the hunt's ES|QL over each Elasticsearch source's event indices, for copy."""
    from ..agents.chat_tools.hunt import _kind_pattern
    from ..hunts.library import esql_text

    readiness: list[dict[str, Any]] = []
    esql: dict[str, str] = {}
    for src in targets:
        missing = src.missing(hunt.fields) if src.ready else []
        readiness.append({"source_id": src.source_id, "ready": bool(src.ready and not missing),
                          "missing_fields": missing[:16]})
        if src.mode == "native" and src.prefs is not None:
            pattern = _kind_pattern(src, hunt.record_kind) or str(src.prefs.data_view_pattern or "")
            if pattern:
                esql[src.source_id] = esql_text(hunt, index_pattern=pattern)
    return readiness, esql


@router.get("/library", response_model=dict)
async def library(request: Request, state: AppState = Depends(get_state), _=Depends(_READ)) -> dict[str, Any]:
    """The six built-in hunts; with ``sources:read`` also each hunt's readiness per source and
    its ES|QL text per Elasticsearch source (HUNT SPEC 4.4, 4.5)."""
    import contextlib

    await _floor(request, state, "read", [("hunts", "read")])
    from ..hunts.library import load_library

    sources = await has_permission(request, "sources", "read")
    items: list[dict[str, Any]] = []
    async with contextlib.AsyncExitStack() as stack:
        targets: list[Any] = []
        if sources:
            try:
                targets = await _library_targets(state, stack)
            except Exception as exc:  # noqa: BLE001 - the library reads without readiness then
                logger.info("hunt library readiness not read: %s", type(exc).__name__)
                targets = []
        for hunt in load_library():
            readiness, esql = _library_readiness(hunt, targets) if sources else (None, None)
            items.append(_library_entry(hunt, readiness, esql))
    return {"items": items}


def _library_entry(hunt: Any, readiness: list[dict[str, Any]] | None, esql: dict[str, str] | None) -> dict[str, Any]:
    from ..hunts.library import grammar_texts

    entry = HuntLibraryEntry(
        id=hunt.id, version=hunt.version, name=hunt.name, peak_type=hunt.peak_type, mitre=list(hunt.mitre),
        description=hunt.description, hypothesis={"actor": hunt.hypothesis.actor,
                                                  "behavior": hunt.hypothesis.behavior,
                                                  "location": hunt.hypothesis.location,
                                                  "evidence": hunt.hypothesis.evidence},
        fields=list(hunt.fields), reads_per_source=hunt.reads_per_source, record_kind=hunt.record_kind,
        queries=[{"id": q["id"], "role": q["role"], "primitive": q["primitive"], "grammar": q.get("grammar") or ""}
                 for q in grammar_texts(hunt)],
        readiness=readiness, esql=esql,
    )
    return entry.model_dump(mode="json")


__all__ = ["CONFIRM", "FLOORS", "FLOOR_MESSAGES", "router", "triage_available", "withhold_cost"]


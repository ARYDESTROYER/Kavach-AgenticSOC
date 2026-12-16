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
    HUNT_RUN_ID_PATTERN,
    HuntActiveRun,
    HuntActiveRunView,
    HuntLibraryEntry,
    HuntPlanPreview,
    HuntReport,
    HuntReportsPage,
    HuntReportSummary,
    HuntRunStarted,
    HuntScheduleState,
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


async def _read_schedule(state: AppState) -> tuple[dict[str, Any], int]:
    try:
        payload, rev = await state.hunt_store.read_doc(SCHEDULE_KEY)
    except HuntStoreUnavailable as exc:
        raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
    return sched.with_defaults(payload), rev


def _source_ids(state: AppState) -> list[str]:
    return [s.id for s in state.prefs.sources]


async def _plan_reads(state: AppState, plan: HuntingConfig) -> Any:
    ready = [s for s in await hunt_plan.readiness(state, state.prefs, plan.sources, now=_now()) if s.readable]
    return hunt_plan.compute(plan, len(ready)), ready


async def _schedule_view(request: Request, state: AppState, doc: dict[str, Any], rev: int) -> HuntScheduleState:
    plan = state.prefs.hunting
    reads, _ready = await _plan_reads(state, plan)
    sources_read = await has_permission(request, "sources", "read")
    rows = await hunt_plan.readiness(state, state.prefs, plan.sources, now=_now())
    readiness = [r.view(with_names=sources_read) for r in rows]
    cost = await has_permission(request, "cost", "view")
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
    HUNT part 3); until both exist, turning it on is refused."""
    try:
        from ..agents.investigator_logs import LogAccessOptions  # noqa: F401
        import importlib.util

        return importlib.util.find_spec("app.engine.hunt_triage") is not None
    except Exception:  # noqa: BLE001
        return False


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

    def transform(prefs: Any) -> Any:
        if prefs.hunting.plan_revision != expected:
            raise _http(409, "hunt_revision_conflict", REVISION)
        plan = _merged_plan(prefs.hunting, body.plan).model_copy(update={"plan_revision": expected + 1})
        return prefs.model_copy(update={"hunting": plan})

    await audited_prefs_write(
        state, transform=transform, actor=current_username(request) or "", context=audit_context(request),
        summary="changed the daily event review's plan", action="hunt.schedule_changed",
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

    def change(payload: dict[str, Any], _r: int) -> dict[str, Any]:
        doc2 = sched.with_defaults(payload)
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

    def change(payload: dict[str, Any], _r: int) -> dict[str, Any]:
        doc2 = sched.with_defaults(payload)
        doc2.update({"state": "off", "paused_reason": None, "changed_at": sched.iso(now), "waiting": None})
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
    try:
        index = await state.hunt_store.read("index")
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
    from ..stores.hunts import report_payload

    try:
        found = await state.hunt_store.read_report(run_id)
    except HuntStoreUnavailable as exc:
        raise _http(503, "hunt_store_unavailable", STORE_DOWN) from exc
    if found is None:
        raise _http(404, "hunt_report_not_found", REPORT_GONE)
    payload = report_payload(*found)
    if not await has_permission(request, "sources", "read"):
        payload["queries"] = []
        for lead in payload.get("leads") or []:
            lead["event_refs"] = []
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
    """One coalesced ``hunt.report_viewed`` row per viewer and report each 10 minutes."""
    if not _auth_on(state):
        return
    try:
        await REPORT_VIEWS.note(state.control_audit, actor=current_username(request) or "default",
                            view={"run_id": run_id}, summary=f"viewed the daily event review report {run_id}",
                            context=audit_context(request))
    except Exception as exc:  # noqa: BLE001 - a view row never fails the read
        logger.debug("hunt report view row not written: %s", exc)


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
# The library
# --------------------------------------------------------------------------- #
@router.get("/library", response_model=dict)
async def library(request: Request, state: AppState = Depends(get_state), _=Depends(_READ)) -> dict[str, Any]:
    await _floor(request, state, "read", [("hunts", "read")])
    from ..hunts.library import grammar_texts, load_library

    items: list[dict[str, Any]] = []
    for hunt in load_library():
        entry = HuntLibraryEntry(
            id=hunt.id, version=hunt.version, name=hunt.name, peak_type=hunt.peak_type, mitre=list(hunt.mitre),
            description=hunt.description, hypothesis={"actor": hunt.hypothesis.actor,
                                                      "behavior": hunt.hypothesis.behavior,
                                                      "location": hunt.hypothesis.location,
                                                      "evidence": hunt.hypothesis.evidence},
            fields=list(hunt.fields), reads_per_source=hunt.reads_per_source, record_kind=hunt.record_kind,
            queries=[{"id": q["id"], "role": q["role"], "primitive": q["primitive"], "grammar": q.get("grammar") or ""}
                     for q in grammar_texts(hunt)],
        )
        items.append(entry.model_dump(mode="json"))
    return {"items": items}


__all__ = ["CONFIRM", "FLOORS", "FLOOR_MESSAGES", "router", "triage_available", "withhold_cost"]


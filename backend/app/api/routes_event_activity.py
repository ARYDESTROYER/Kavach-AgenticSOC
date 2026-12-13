"""Event routing and the Event activity actions (Round 19 EVR, SPEC 4.14).

* ``GET /api/events-routing`` (``cases:read``): the routing mode, whether the upgrade
  chose it, the sources whose records still route on the routing score because a feed
  declares no role, and the count of open Event activity cases. A source's name needs
  ``sources:read``; without it the rows carry ids only.
* ``POST /api/cases/{case_id}/event-activity/suppression`` (``cases:write``): drafts a
  PENDING suppression proposal from an Event activity case with exactly one rule. The
  proposer's guards all hold (single rule, a literal and prevalent field and value, the
  allow and deny lists); only the verdict requirement is waived, because Event activity
  has no verdict. Audit first: the ``proposal`` row is written before the proposal is
  stored. Approval stays in Approvals (``proposals:approve``). A value read from the
  default rule field (``event.module``) is named in the rationale as a module, never as a
  rule (the integration review BE-SEAM-1).
* ``POST /api/cases/{case_id}/event-activity/allowlist`` (``settings:manage``): puts the
  case's single rule on ``auto_forward_allowlist`` through the audited settings write
  (``settings.updated`` before the save is visible); a rule already there answers with
  ``added: false`` and writes nothing. A value read from the default rule field
  (``event.module``) of an Elasticsearch-family source names the module that logged the
  events, not a detection rule (the Logs explorer's ``rule_kind: module``), and allowlisting
  it from one case would send every event cluster of that module, from every source, to an
  investigation: the route refuses it with ``409 rule_is_module`` (the integration review
  BE-SEAM-1, DEMO-2). Settings still takes a module deliberately. The triage read carries the
  same decision as ``rule_kind`` so the Console does not offer the action for a module.

Nothing here imports ``engine.case_manager`` or makes a model call (#3, #6), and no
case is changed. Every sentence is fixed text; case values are never interpolated into
an error (#9).
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request

from ..audit.settings_write import audited_settings_write
from ..constants import ActionType
from ..engine.events_routing import is_event_activity, undeclared_role_sources
from ..models import AuditTarget, Case
from ..state import AppState
from .deps import current_username, get_state, has_permission, require_permission

logger = logging.getLogger("tlsoc.api.event_activity")

router = APIRouter(prefix="/api", tags=["events-routing"])

#: The bounded fallback scan for a case store that cannot filter Event activity itself.
_FALLBACK_SCAN_LIMIT = 5_000
_FALLBACK_PAGE = 500

EVENT_ACTIVITY_REQUIRED = "This action needs an open Event activity case."
SINGLE_RULE_REQUIRED = "This action needs a case whose events come from exactly one rule."
SUPPRESSION_NOT_DERIVABLE = "No safe field and value covers most of these events."
RULE_IS_MODULE = (
    "These events carry no detection rule: their rule value is the module that logged them, so "
    "allowlisting it here would send every event cluster of that module, from every source, to an "
    "investigation. Add it in Settings if that is what you want."
)
EVENTS_NOT_READABLE = (
    "The events of this case cannot be read back from their source, so no proposal can be drafted."
)


def _error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def _actor(request: Request) -> str:
    try:
        return current_username(request) or ""
    except Exception:  # noqa: BLE001 - no resolvable principal: the row is anonymous
        return ""


async def _event_activity_open(state: AppState) -> int:
    """The open Event activity cases: pushed down where the store filters ``activity``,
    else counted over a bounded scan (a third-party store)."""
    from .routes import _store_lists_activity

    store = state.cases
    if _store_lists_activity(store):
        _rows, total = await store.list(limit=1, activity="only")
        return int(total or 0)
    count = 0
    offset = 0
    while offset < _FALLBACK_SCAN_LIMIT:
        rows, total = await store.list(limit=_FALLBACK_PAGE, offset=offset)
        count += sum(1 for case in rows if is_event_activity(case))
        offset += len(rows)
        if not rows or offset >= int(total or 0):
            break
    return count


@router.get("/events-routing")
async def get_events_routing(
    request: Request,
    state: AppState = Depends(get_state),
    _=Depends(require_permission("cases", "read")),
) -> dict[str, Any]:
    """The routing summary the Settings group, the Event activity intro and the Sources
    page read. Never a 500 for the count: a store failure reads ``null``. In Demo Mode no
    source is listed as undeclared: the Demo sources are fixed simulators the viewer cannot
    edit, and the Demo settings hold no ``sources`` (which would otherwise read as the
    implicit deployment connection the Demo does not show)."""
    prefs = state.execution_prefs
    cfg = prefs.events_routing
    names = await has_permission(request, "sources", "read")
    undeclared = []
    for src in ([] if state.demo_active else undeclared_role_sources(prefs)):
        row = src.to_dict()
        if not names:
            row["name"] = ""
        undeclared.append(row)
    try:
        open_count: int | None = await _event_activity_open(state)
    except Exception as exc:  # noqa: BLE001 - the count is advisory
        logger.warning("Event activity count failed: %s", exc)
        open_count = None
    return {
        "mode": cfg.mode,
        "changed_on_upgrade": bool(cfg.changed_on_upgrade),
        "undeclared": undeclared,
        "counts": {"event_activity_open": open_count},
    }


async def _event_activity_case(state: AppState, case_id: str) -> tuple[Case, str]:
    """The case and its single rule, or the route's refusal."""
    case = await state.cases.get(case_id)
    if case is None:
        raise _error(404, "case_not_found", "Case not found.")
    if not is_event_activity(case):
        raise _error(409, "event_activity_required", EVENT_ACTIVITY_REQUIRED)
    rules = sorted({str(r).strip() for r in (case.rule_ids or []) if str(r).strip()})
    if len(rules) != 1:
        raise _error(409, "single_rule_required", SINGLE_RULE_REQUIRED)
    return case, rules[0]


def _rule_is_module(state: AppState, case: Case) -> bool:
    """Whether the case's rule value was read from the default rule field (``event.module``) of an
    Elasticsearch-family source (the Demo's included), as the Logs explorer's ``rule_kind: module``
    decides it. A source whose rule field cannot be told (a push receiver) is not refused."""
    from ..engine.log_explore import DEFAULT_RULE_FIELD
    from .routes_case_events import _resolve_source

    try:
        source, _reason = _resolve_source(state, case)
    except Exception:  # noqa: BLE001 - an unresolvable source is not refused on this ground
        return False
    effective = getattr(source, "_effective_prefs", None)
    if source is None or not callable(effective):
        return False
    try:
        prefs = effective(state.execution_prefs)
    except Exception:  # noqa: BLE001
        return False
    return getattr(prefs, "rule_field", None) == DEFAULT_RULE_FIELD


class _ReadCounter:
    """Wraps the sample source and counts the events its ``fetch_by_ids`` returned, so a refusal can
    tell "nothing could be read" from "nothing safe to suppress on"."""

    def __init__(self, inner: Any) -> None:
        self._inner = inner
        self.returned = 0

    async def fetch_by_ids(self, prefs: Any, ids: list[str], size: int) -> Any:
        result = await self._inner.fetch_by_ids(prefs, ids, size)
        self.returned += len(getattr(result, "events", None) or [])
        return result


class _PushRingSample:
    """A push source's in-memory live-tail ring read by id (the newest events it still holds)."""

    def __init__(self, events: list[Any]) -> None:
        self._events = events

    async def fetch_by_ids(self, prefs: Any, ids: list[str], size: int) -> Any:
        from ..connectors.base import SearchResult

        wanted = set(ids)
        found = [ev for ev in self._events if getattr(ev, "id", None) in wanted][: max(0, int(size))]
        return SearchResult(events=found, total=len(found))


def _suppression_source(state: AppState, case: Case) -> Any | None:
    """The case's OWN source for the member sample (never the deployment's primary source): the Demo
    adapter in Demo Mode, else the configured pull connector (``_resolve_source``, the case events
    route's resolution), else a push source's live-tail ring. None when nothing can read them."""
    from ..engine.log_rows import BUFFER_FILTER_SCAN
    from .routes_case_events import _resolve_source

    if state.demo_active:
        return (state.demo_source_connector(case.source_id or "")
                or state.demo_source_connector("demo-splunk"))
    source, reason = _resolve_source(state, case)
    if source is not None:
        return source
    if reason == "push_source_not_retrievable" and case.source_id:
        try:
            ring = state.ingest_service.recent_events_for_source(case.source_id, BUFFER_FILTER_SCAN)
        except Exception:  # noqa: BLE001 - no ring reads as nothing to read
            ring = []
        if ring:
            return _PushRingSample(list(ring))
    return None


@router.post("/cases/{case_id}/event-activity/suppression")
async def draft_event_activity_suppression(
    case_id: str,
    request: Request,
    state: AppState = Depends(get_state),
    _=Depends(require_permission("cases", "write")),
) -> dict[str, Any]:
    """Draft a pending suppression proposal from an Event activity case (module doc)."""
    from ..agents.proposer import draft_suppression_proposal
    from .routes import _case_audit_fields, _request_audit_context

    case, _rule = await _event_activity_case(state, case_id)
    actor = _actor(request)
    resolved = _suppression_source(state, case)
    if resolved is None:
        raise _error(422, "events_not_readable", EVENTS_NOT_READABLE)
    source = _ReadCounter(resolved)
    proposal = await draft_suppression_proposal(
        case, source=source, prefs=state.execution_prefs, event_activity=True,
        created_by=actor or "analyst", rule_is_module=_rule_is_module(state, case),
    )
    if proposal is None:
        if source.returned == 0:
            raise _error(422, "events_not_readable", EVENTS_NOT_READABLE)
        raise _error(422, "suppression_not_derivable", SUPPRESSION_NOT_DERIVABLE)
    context = _request_audit_context(request)
    summary = (f"drafted suppression proposal {proposal.id} from event activity "
               f"({proposal.payload.get('field')}=={proposal.payload.get('value')}) "
               f"confidence={proposal.confidence}")
    # Audit first (#2): the proposal is stored only once its row is written.
    try:
        await state.audit.record_strict(
            action_type=ActionType.PROPOSAL, surface="case", actor=actor,
            actor_type="human", outcome="success", case_id=case_id,
            **_case_audit_fields(case, context),
            tool_input={"proposal_id": proposal.id, "kind": "suppression", "event_activity": True},
            result_summary=summary,
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("Event activity suppression audit row failed for %s: %s", case_id[:80], exc)
        raise _error(503, "audit_unavailable",
                     "The audit log could not record the proposal, so nothing was drafted. Try again.") from exc
    try:
        await state.proposals.add(proposal)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Event activity suppression proposal save failed for %s: %s", case_id[:80], exc)
        try:
            await state.audit.record(
                action_type=ActionType.PROPOSAL, surface="case", actor=actor,
                actor_type="human", outcome="failure", case_id=case_id,
                **_case_audit_fields(case, context),
                tool_input={"proposal_id": proposal.id, "kind": "suppression", "event_activity": True},
                result_summary=f"suppression proposal {proposal.id} from event activity was not stored",
            )
        except Exception:  # noqa: BLE001
            pass
        raise _error(503, "proposal_store_unavailable",
                     "The proposal could not be saved. Try again.") from exc
    return {"ok": True, "proposal": proposal.model_dump(mode="json")}


@router.post("/cases/{case_id}/event-activity/allowlist")
async def allowlist_event_activity_rule(
    case_id: str,
    request: Request,
    state: AppState = Depends(get_state),
    _=Depends(require_permission("settings", "manage")),
) -> dict[str, Any]:
    """Put the case's single rule on the auto-forward allowlist (module doc). Idempotent."""
    from ..audit.context import audit_context

    case, rule = await _event_activity_case(state, case_id)
    if rule in set(state.execution_prefs.auto_forward_allowlist or []):
        return {"ok": True, "rule": rule, "added": False,
                "auto_forward_allowlist": list(state.execution_prefs.auto_forward_allowlist)}
    if _rule_is_module(state, case):
        raise _error(409, "rule_is_module", RULE_IS_MODULE)
    saved: dict[str, Any] = {"added": False}

    def _apply(current):
        allow = list(getattr(current, "auto_forward_allowlist", None) or [])
        if rule in allow:
            saved["list"] = allow
            return current
        allow.append(rule)
        saved["added"] = True
        saved["list"] = allow
        return current.model_copy(update={"auto_forward_allowlist": allow})

    def _summary(_changes, _total) -> str:
        return f"auto_forward_allowlist: added the rule of event activity case {case_id}"[:500]

    await audited_settings_write(
        state, transform=_apply, scope="execution", actor=_actor(request),
        context=audit_context(request), summary=_summary,
        action_type=ActionType.USER_MGMT, surface="events_routing",
        target=AuditTarget(type="setting", id="auto_forward_allowlist", label="Auto-forward allowlist"),
        tool_input={"case_id": case_id},
    )
    return {"ok": True, "rule": rule, "added": bool(saved.get("added")),
            "auto_forward_allowlist": list(saved.get("list") or [])}

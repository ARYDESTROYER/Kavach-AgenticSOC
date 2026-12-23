"""Settings write checks for how a runbook is chosen (Round 21, R21-RBS SPEC 5.1). Not a router.

``RunbookSelectionConfig._repair`` repairs a stored value so one bad entry never resets the
document; a live edit asking for an impossible value answers 422 instead of being silently
repaired. :func:`reject_out_of_range_runbook_selection` reads the REQUEST BODY (never the merged
document), like ``routes._reject_out_of_range_runbook_trial``.

Two more rules of ``PUT /api/settings`` live here:

* ``runbooks.selection: null`` in a body means no change (RBS-D27): the stored block is put
  back after the merge (:func:`keep_selection_when_null`). A reset to the defaults would be a
  change of method, which ends running runbook trials.
* While Demo Mode is on, a change of method is held in the Demo run (SIGNOFF S6, which
  overrides the SPEC's ``409 runbook_selection_demo``): :func:`hold_selection_mode_in_demo`
  keeps the stored method in the real save and returns the method asked for, which
  :func:`apply_demo_selection_mode` then holds on the Demo stack, audited in the Demo audit log
  first. The stored settings never change for it, so no real runbook trial ends; a person
  evaluating in the seeded Demo can switch methods and see the result, and the choice ends with
  the Demo run. :func:`overlay_demo_selection_mode` shows the Demo's method in the settings
  reads while Demo Mode is on. Every other ``selection`` key saves in Demo Mode as other runbook
  settings do.
"""

from __future__ import annotations

import math
from typing import Any

from fastapi import HTTPException

from ..config import RUNBOOK_SELECTION_AVAILABLE_MODES, RUNBOOK_SELECTION_BOUNDS, RUNBOOK_SELECTION_MODES
from ..constants import ActionType

_PREFIX = "Invalid settings: runbooks.selection"
_BOOL_KEYS: tuple[str, ...] = ("ai_close_calls_only", "use_source_techniques")
_MODE_FIELD = "runbooks.selection.mode"


def _fail(detail: str) -> None:
    raise HTTPException(status_code=422, detail=detail)


def _choices() -> str:
    """The methods a person may choose, as words ("rules, scored or ai_shortlist")."""
    modes = list(RUNBOOK_SELECTION_AVAILABLE_MODES)
    return modes[0] if len(modes) == 1 else ", ".join(modes[:-1]) + " or " + modes[-1]


def reject_out_of_range_runbook_selection(block: Any) -> None:
    """422 on a malformed ``runbooks.selection`` block in a settings request body. ``None``
    passes: it means no change (:func:`keep_selection_when_null`)."""
    if block is None:
        return
    if not isinstance(block, dict):
        _fail(f"{_PREFIX} must be an object")
    if "mode" in block and block["mode"] not in RUNBOOK_SELECTION_AVAILABLE_MODES:
        if block["mode"] in RUNBOOK_SELECTION_MODES:
            _fail(f"{_PREFIX}.mode {block['mode']} is not available in this release: it missed its "
                  f"selection quality gate (choose {_choices()})")
        _fail(f"{_PREFIX}.mode must be {_choices()} (received {block['mode']!r})")
    for name in _BOOL_KEYS:
        if name in block and not isinstance(block[name], bool):
            _fail(f"{_PREFIX}.{name} must be true or false (received {block[name]!r})")
    for name, (lo, hi, integer) in RUNBOOK_SELECTION_BOUNDS.items():
        if name not in block:
            continue
        raw = block[name]
        numeric = not isinstance(raw, bool) and isinstance(raw, (int, float))
        finite = numeric and math.isfinite(float(raw))
        whole = finite and (isinstance(raw, int) or float(raw).is_integer())
        if finite and (whole or not integer) and lo <= float(raw) <= hi:
            continue
        expected = f"a whole number from {lo:g} to {hi:g}" if integer else f"a number from {lo:g} to {hi:g}"
        _fail(f"{_PREFIX}.{name} must be {expected} (received {raw!r})")


def keep_selection_when_null(body: Any, merged: dict[str, Any], current: Any) -> None:
    """Put the stored ``runbooks.selection`` back into ``merged`` when the body sent
    ``runbooks.selection: null`` (RBS-D27: no change, unlike ``runbooks.trial: null``)."""
    if not isinstance(body, dict):
        return
    runbooks = body.get("runbooks")
    if not isinstance(runbooks, dict) or "selection" not in runbooks or runbooks["selection"] is not None:
        return
    stored = getattr(getattr(current, "runbooks", None), "selection", None)
    block = merged.get("runbooks")
    if stored is not None and isinstance(block, dict):
        block["selection"] = stored.model_dump(mode="json")


def _requested_mode(body: Any) -> str | None:
    """The method a settings body asks for (``runbooks.selection.mode``), or ``None``."""
    if not isinstance(body, dict):
        return None
    runbooks = body.get("runbooks")
    block = runbooks.get("selection") if isinstance(runbooks, dict) else None
    mode = block.get("mode") if isinstance(block, dict) else None
    return mode if mode in RUNBOOK_SELECTION_AVAILABLE_MODES else None


def hold_selection_mode_in_demo(state: Any, body: Any, current: Any, validated: Any) -> tuple[Any, str | None]:
    """While Demo Mode is on: ``validated`` with the stored method put back, so the real save
    never changes it (and no real runbook trial ends), and the method the body asked for, which
    the caller holds in the Demo run (:func:`apply_demo_selection_mode`). Off Demo Mode:
    ``(validated, None)``. Pure: it changes nothing itself."""
    if not bool(getattr(state, "demo_active", False)):
        return validated, None
    stored = getattr(getattr(getattr(current, "runbooks", None), "selection", None), "mode", "rules")
    runbooks = validated.runbooks
    if runbooks.selection.mode != stored:
        validated = validated.model_copy(update={"runbooks": runbooks.model_copy(update={
            "selection": runbooks.selection.model_copy(update={"mode": stored}),
        })})
    return validated, _requested_mode(body)


async def apply_demo_selection_mode(state: Any, request: Any, *, run_id: str | None, mode: str | None) -> None:
    """Hold ``mode`` as the selection method of the Demo run ``run_id``, audited first in the
    Demo audit log (the change is to Demo-swapped state, as an enrichment edit in the Demo is).
    Nothing happens when no method was asked for, when it is already the Demo's method, or when
    that Demo run ended during the save (the stored method was never changed)."""
    if mode is None or run_id is None or getattr(state, "demo_run_id", None) != run_id:
        return
    from ..audit.context import audit_context
    from ..audit.write import audited_write
    from .deps import current_username
    from ..models import AuditChange, AuditTarget

    before = state.execution_prefs.runbooks.selection.mode
    if before == mode:
        return

    async def hold() -> bool:
        return bool(state.hold_demo_selection_mode(mode, run_id=run_id))

    await audited_write(
        state,
        sink="execution",
        action="settings.updated",
        target=AuditTarget(type="setting", id="runbooks", label="Runbooks"),
        expected_revision=None,
        changes=[AuditChange(field=_MODE_FIELD, before=before, after=mode)],
        write=hold,
        action_type=ActionType.STATUS,
        actor=current_username(request) or "",
        surface="settings",
        context=audit_context(request),
        result_summary=f"changed how runbooks are chosen in this Demo run: {before} to {mode}",
    )


def overlay_demo_selection_mode(state: Any, dumped: Any) -> Any:
    """``dumped`` (a settings document as a read returns it) with the Demo run's selection
    method while Demo Mode is on and a person chose one there; unchanged otherwise."""
    held = getattr(state, "demo_selection_mode", None)
    if not held or not isinstance(dumped, dict):
        return dumped
    runbooks = dumped.get("runbooks")
    block = runbooks.get("selection") if isinstance(runbooks, dict) else None
    if isinstance(block, dict):
        block["mode"] = held
    return dumped


__all__ = [
    "apply_demo_selection_mode",
    "hold_selection_mode_in_demo",
    "keep_selection_when_null",
    "overlay_demo_selection_mode",
    "reject_out_of_range_runbook_selection",
]

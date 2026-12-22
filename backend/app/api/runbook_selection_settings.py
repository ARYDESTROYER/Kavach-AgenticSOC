"""Settings write checks for how a runbook is chosen (Round 21, R21-RBS SPEC 5.1). Not a router.

``RunbookSelectionConfig._repair`` repairs a stored value so one bad entry never resets the
document; a live edit asking for an impossible value answers 422 instead of being silently
repaired. :func:`reject_out_of_range_runbook_selection` reads the REQUEST BODY (never the merged
document), like ``routes._reject_out_of_range_runbook_trial``.

Two more rules of ``PUT /api/settings`` live here:

* ``runbooks.selection: null`` in a body means no change (RBS-D27): the stored block is put
  back after the merge (:func:`keep_selection_when_null`). A reset to the defaults would be a
  change of method, which ends running runbook trials.
* While Demo Mode is on the method cannot change (:func:`guard_selection_mode_in_demo`, ``409
  runbook_selection_demo``): runbook settings are real settings, and the real runbook trials a
  change of method ends are never written while Demo Mode is on. Every other ``selection`` key
  saves in Demo Mode as other runbook settings do.
"""

from __future__ import annotations

import math
from typing import Any

from fastapi import HTTPException

from ..config import RUNBOOK_SELECTION_BOUNDS, RUNBOOK_SELECTION_MODES

_PREFIX = "Invalid settings: runbooks.selection"
_BOOL_KEYS: tuple[str, ...] = ("ai_close_calls_only", "use_source_techniques")
#: The sentence of ``409 runbook_selection_demo`` (SPEC 9.1).
DEMO_REFUSAL_MESSAGE = "Change how runbooks are chosen after you leave Demo mode."


def _fail(detail: str) -> None:
    raise HTTPException(status_code=422, detail=detail)


def reject_out_of_range_runbook_selection(block: Any) -> None:
    """422 on a malformed ``runbooks.selection`` block in a settings request body. ``None``
    passes: it means no change (:func:`keep_selection_when_null`)."""
    if block is None:
        return
    if not isinstance(block, dict):
        _fail(f"{_PREFIX} must be an object")
    if "mode" in block and block["mode"] not in RUNBOOK_SELECTION_MODES:
        _fail(f"{_PREFIX}.mode must be rules, scored, similar or ai_shortlist (received {block['mode']!r})")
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


def guard_selection_mode_in_demo(state: Any, current: Any, validated: Any) -> None:
    """``409 runbook_selection_demo`` when Demo Mode is on and the save would change the
    selection method. The other ``selection`` keys end no trial and save as usual."""
    if not bool(getattr(state, "demo_active", False)):
        return
    before = getattr(getattr(getattr(current, "runbooks", None), "selection", None), "mode", "rules")
    after = getattr(getattr(getattr(validated, "runbooks", None), "selection", None), "mode", "rules")
    if before != after:
        raise HTTPException(
            status_code=409,
            detail={"code": "runbook_selection_demo", "message": DEMO_REFUSAL_MESSAGE},
        )


__all__ = [
    "DEMO_REFUSAL_MESSAGE",
    "guard_selection_mode_in_demo",
    "keep_selection_when_null",
    "reject_out_of_range_runbook_selection",
]

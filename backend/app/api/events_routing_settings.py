"""Settings write checks for events routing (Round 19 EVR, 4.2). Not a router.

``Preferences._events_routing_on_load`` repairs a stored value so one bad number never resets the
document; a live edit asking for an impossible value must answer 422 instead of being silently
repaired. :func:`reject_out_of_range_events_routing` reads the REQUEST BODY (never the merged
document), like ``_reject_out_of_range_runbooks``. :func:`keep_changed_on_upgrade` applies the one
rule for ``events_routing.changed_on_upgrade``: it clears when an admin changes ``mode`` or keeps it
explicitly, and a body can never set it.
"""

from __future__ import annotations

import math
from typing import Any

from fastapi import HTTPException

from ..config import EVENTS_ROUTING_INT_BOUNDS
from ..constants import EVENTS_ROUTING_MODES, EVENTS_SEVERITY_SIGNALS

_PREFIX = "Invalid settings: "


def _fail(message: str) -> None:
    raise HTTPException(status_code=422, detail=_PREFIX + message)


def _quoted(values: tuple[str, ...]) -> str:
    quoted = [f'"{v}"' for v in values]
    if len(quoted) == 1:
        return quoted[0]
    return ", ".join(quoted[:-1]) + " or " + quoted[-1]


def reject_out_of_range_events_routing(body: Any) -> None:
    """422 on a malformed ``events_routing`` block or ``budget.events_share`` in a request body."""
    if not isinstance(body, dict):
        return
    if "events_routing" in body:
        block = body["events_routing"]
        if not isinstance(block, dict):
            _fail("events_routing must be an object")
        if "mode" in block and block["mode"] not in EVENTS_ROUTING_MODES:
            _fail(f"events_routing.mode must be {_quoted(EVENTS_ROUTING_MODES)} (received {block['mode']!r})")
        if "severity_signal" in block and block["severity_signal"] not in EVENTS_SEVERITY_SIGNALS:
            _fail(
                "events_routing.severity_signal must be "
                f"{_quoted(EVENTS_SEVERITY_SIGNALS)} (received {block['severity_signal']!r})"
            )
        if "mitre_rule_signal" in block and not isinstance(block["mitre_rule_signal"], bool):
            _fail(f"events_routing.mitre_rule_signal must be true or false (received {block['mitre_rule_signal']!r})")
        for key, (lo, hi, _default) in EVENTS_ROUTING_INT_BOUNDS.items():
            if key not in block:
                continue
            raw = block[key]
            whole = isinstance(raw, int) and not isinstance(raw, bool)
            if not whole or not lo <= raw <= hi:
                _fail(f"events_routing.{key} must be a whole number from {lo} to {hi:,} (received {raw!r})")
    budget = body.get("budget")
    if isinstance(budget, dict) and "events_share" in budget:
        raw = budget["events_share"]
        number = isinstance(raw, (int, float)) and not isinstance(raw, bool)
        if not number or math.isnan(float(raw)) or not 0.0 <= float(raw) <= 1.0:
            _fail(f"budget.events_share must be a number from 0 to 1 (received {raw!r})")


def keep_changed_on_upgrade(body: Any, merged: dict[str, Any], current: Any) -> None:
    """Set ``merged["events_routing"]["changed_on_upgrade"]`` by the one rule (C34): it clears when an
    admin chooses the mode, that is when the body's ``events_routing.mode`` differs from the stored
    mode, or when the body carries ``events_routing.changed_on_upgrade: false`` (the admin keeps the
    mode the upgrade chose); ``settings.updated`` audits either. Otherwise the stored value. A body
    can never set it to true, and saving another routing field (the Console sends the whole block,
    mode included) never clears it."""
    block = merged.get("events_routing")
    if not isinstance(block, dict):
        return
    stored_block = getattr(current, "events_routing", None)
    stored = bool(getattr(stored_block, "changed_on_upgrade", False))
    stored_mode = getattr(stored_block, "mode", None)
    body_block = body.get("events_routing") if isinstance(body, dict) else None
    cleared = False
    if isinstance(body_block, dict):
        if "mode" in body_block and body_block["mode"] != stored_mode:
            cleared = True
        elif body_block.get("changed_on_upgrade") is False:
            cleared = True
    block["changed_on_upgrade"] = stored and not cleared

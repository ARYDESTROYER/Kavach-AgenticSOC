"""Settings write checks for events routing (Round 19 EVR, 4.2). Not a router.

``Preferences._events_routing_on_load`` repairs a stored value so one bad number never resets the
document; a live edit asking for an impossible value must answer 422 instead of being silently
repaired. :func:`reject_out_of_range_events_routing` reads the REQUEST BODY (never the merged
document), like ``_reject_out_of_range_runbooks``. :func:`keep_changed_on_upgrade` applies the one
rule for ``events_routing.changed_on_upgrade``: it clears when an admin saves ``mode`` explicitly,
and a body can never set it.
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
    """Set ``merged["events_routing"]["changed_on_upgrade"]`` by the one rule (C34): ``False`` when the
    body carries ``events_routing.mode`` (the admin chose; ``settings.updated`` audits it), otherwise
    the stored value (the body can never set it)."""
    block = merged.get("events_routing")
    if not isinstance(block, dict):
        return
    body_block = body.get("events_routing") if isinstance(body, dict) else None
    if isinstance(body_block, dict) and "mode" in body_block:
        block["changed_on_upgrade"] = False
    else:
        stored = getattr(getattr(current, "events_routing", None), "changed_on_upgrade", False)
        block["changed_on_upgrade"] = bool(stored)

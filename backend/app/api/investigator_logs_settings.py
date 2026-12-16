"""Settings write checks for investigator log access (Round 20 LOGS SPEC 4.1). Not a router.

``InvestigatorLogsConfig._repair`` repairs a stored value so one bad entry never resets the
document; a live edit asking for an impossible value must answer 422 instead of being silently
repaired. :func:`reject_out_of_range_investigator_logs` reads the REQUEST BODY (never the merged
document), like ``_reject_out_of_range_caps``. ``mode_version`` in a body is ignored: the stored
marker is kept (``preferences_roundtrip.MIGRATION_STAMP_KEYS``).
"""

from __future__ import annotations

from typing import Any

from fastapi import HTTPException

from ..config import INVESTIGATOR_LOGS_INT_BOUNDS

_PREFIX = "Invalid settings: investigator_logs."

#: The enum keys, their accepted values and the reason a wrong value reads.
_ENUM_REASONS: dict[str, tuple[tuple[str, ...], str]] = {
    "mode": (("v1", "v2"), "must be v1 or v2"),
    "sources": (("all", "origin"), "must be all or origin"),
    "max_window": (("24h", "7d", "30d"), "must be 24h, 7d or 30d"),
}
_BOOL_KEYS: tuple[str, ...] = ("opening_read", "enrich_counterparts")


def _fail(key: str, reason: str, raw: Any) -> None:
    raise HTTPException(status_code=422, detail=f"{_PREFIX}{key} {reason} (received {raw!r})")


def _int_reason(lo: int, hi: int | None) -> str:
    if hi is None:
        return f"must be at least {lo}"
    return f"must be between {lo} and {hi}"


def reject_out_of_range_investigator_logs(body: Any) -> None:
    """422 on a malformed ``investigator_logs`` block in a settings request body."""
    if not isinstance(body, dict) or "investigator_logs" not in body:
        return
    block = body["investigator_logs"]
    if not isinstance(block, dict):
        raise HTTPException(
            status_code=422, detail="Invalid settings: investigator_logs must be an object",
        )
    for key, (allowed, reason) in _ENUM_REASONS.items():
        if key in block and block[key] not in allowed:
            _fail(key, reason, block[key])
    for key in _BOOL_KEYS:
        if key in block and not isinstance(block[key], bool):
            _fail(key, "must be true or false", block[key])
    for key, (lo, hi) in INVESTIGATOR_LOGS_INT_BOUNDS.items():
        if key not in block:
            continue
        raw = block[key]
        whole = isinstance(raw, int) and not isinstance(raw, bool)
        if not whole or raw < lo or (hi is not None and raw > hi):
            _fail(key, _int_reason(lo, hi), raw)


def keep_mode_version(merged: dict[str, Any], current: Any) -> None:
    """Keep the stored ``investigator_logs.mode_version`` whatever the body sent (it is a
    migration marker, never an edit)."""
    block = merged.get("investigator_logs")
    stored = getattr(getattr(current, "investigator_logs", None), "mode_version", None)
    if isinstance(block, dict) and isinstance(stored, int):
        block["mode_version"] = stored

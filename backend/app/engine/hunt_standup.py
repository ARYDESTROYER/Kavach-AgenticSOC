"""The Standup's daily event review line (Round 20, HUNT SPEC 4.5, 5.3).

``GET /api/standup/report`` adds ``daily_review`` for a caller who may read the review: the
newest scheduled report finished in the last 36 hours, from the ``index`` document through a
60-second process cache shared by every caller (no SIEM read, no model call, #7). The
permission check is the route's, per request, after this cache.
"""

from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone
from typing import Any

#: How long one read of the index serves every caller.
CACHE_SECONDS = 60.0
#: How recent the newest scheduled report must be.
RECENT = timedelta(hours=36)

_CACHE: dict[str, Any] = {"at": 0.0, "rows": None}


def drop_cache() -> None:
    """Forget the cached index (a run's end calls it)."""
    _CACHE["at"], _CACHE["rows"] = 0.0, None


async def _rows(state: Any) -> list[dict[str, Any]]:
    now = time.monotonic()
    if _CACHE["rows"] is not None and now - float(_CACHE["at"]) < CACHE_SECONDS:
        return list(_CACHE["rows"])
    try:
        index = await state.hunt_store.read("index")
    except Exception:  # noqa: BLE001 - the Standup never fails on the review
        return []
    rows = [r for r in index.get("rows") or [] if isinstance(r, dict)]
    _CACHE["at"], _CACHE["rows"] = now, rows
    return list(rows)


def _parse(text: Any) -> datetime | None:
    if not text:
        return None
    try:
        dt = datetime.fromisoformat(str(text).replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


async def daily_review(state: Any, *, now: datetime | None = None) -> dict[str, Any] | None:
    """``{reviewed_date, zone, state, leads, new_leads, data_problems, run_id}`` of the newest
    scheduled report finished in the last 36 hours, or ``None``."""
    now = now or datetime.now(timezone.utc)
    if bool(getattr(state, "demo_active", False)):
        return None
    for row in await _rows(state):
        if row.get("kind") != "scheduled" or row.get("state") == "running":
            continue
        finished = _parse(row.get("finished_at"))
        if finished is None or now - finished > RECENT:
            continue
        return {k: row.get(k) for k in ("reviewed_date", "zone", "state", "leads", "new_leads", "data_problems",
                                        "run_id")}
    return None


__all__ = ["CACHE_SECONDS", "RECENT", "daily_review", "drop_cache"]

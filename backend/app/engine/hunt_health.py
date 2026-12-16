"""The daily event review's scheduler health row (Round 20, HUNT SPEC 4.9.3, HEALTH-D25).

``GET /api/schedulers/health`` and the Settings Health page read one row per worker. The
review's row has the agreed shape: ``enabled`` (the schedule is turned on, ``on`` or
``paused``), ``gated`` (the shared gate, or paused), ``running``, ``cadence: "daily"``,
``local_time`` (``"06:00"``), ``zone`` (an IANA name), ``next_run_at`` (ISO UTC, null when
off, paused or gated), ``paused_reason`` from the closed set ``demo``, ``setup``,
``kill_switch``, ``owner_lost``, ``manual`` (``no_sources`` has no word in that set and
reads ``null``), ``last_attempt_at`` and ``last_success_at`` (from the day ring, so a new
process recovers them), ``last_error`` (the loop's error, else the newest failed day's
sentence) and ``processed`` (the leads of the newest finished run). While Demo Mode is on the
row is ``enabled`` and gated with ``demo`` (the Demo's review is on), and the loop's tick counts as
an attempt only while the review is on.
"""

from __future__ import annotations

from typing import Any

from .hunt_schedule import (
    HEALTH_PAUSED_REASONS,
    failure_sentence,
    next_fire,
    now_utc,
    parse_iso,
    recorded_dates,
    schedule_zone,
    with_defaults,
)


def _gate_reason(state: Any) -> str | None:
    prefs = state.prefs
    if bool(getattr(getattr(prefs, "demo", None), "active", False)) or bool(getattr(state, "demo_active", False)):
        return "demo"
    if bool(getattr(getattr(prefs, "caps", None), "kill_switch", False)):
        return "kill_switch"
    if not bool(getattr(prefs, "setup_complete", False)):
        return "setup"
    return None


async def health_row(state: Any, loop: dict[str, Any], *, gated: bool) -> dict[str, Any]:
    """The ``daily_event_review`` worker row. Reads the schedule document (a read failure
    leaves the schedule fields empty and reports the error)."""
    prefs = state.prefs
    _tz, zone = schedule_zone(prefs)
    doc: dict[str, Any] = {}
    error = str(loop.get("last_error") or "")
    try:
        doc = with_defaults(await state.hunt_store.read("schedule"))
    except Exception as exc:  # noqa: BLE001 - reported, never raised
        error = error or f"the schedule could not be read ({type(exc).__name__})"
        doc = with_defaults({})
    schedule_state = str(doc.get("state") or "off")
    gate = _gate_reason(state)
    paused = schedule_state == "paused"
    reason: str | None = gate
    if reason is None and paused:
        reason = str(doc.get("paused_reason") or "")
    if reason not in HEALTH_PAUSED_REASONS:
        reason = None
    days = [d for d in doc.get("days") or [] if isinstance(d, dict)]
    attempts = [d for d in days if d.get("state") != "missed"]
    successes = [d for d in days if d.get("state") in ("succeeded", "partial")]
    failures = [d for d in days if d.get("state") == "failed"]
    last_attempt = attempts[-1] if attempts else None
    last_success = successes[-1] if successes else None
    if not error and failures and (last_success is None or str(failures[-1].get("fire_date")) >
                                   str(last_success.get("fire_date"))):
        error = failure_sentence(str(failures[-1].get("reason") or ""))
    fire = None
    if schedule_state == "on" and gate is None:
        fire = next_fire(prefs, now=now_utc(), enabled_at=parse_iso(doc.get("enabled_at")),
                         recorded=recorded_dates(doc))
    running = bool(getattr(state, "_scheduler_running", False))
    # While Demo Mode is on the Hunts page and Settings show the Demo's review as on, so the row
    # reads paused for the Demo as the other workers do, never "Off" beside "On" in Settings.
    demo = gate == "demo"
    # The loop's tick is an attempt only while the review is on: an off review attempts nothing.
    loop_attempt = loop.get("last_attempt_at") if schedule_state == "on" and gate is None else ""
    return {
        "enabled": schedule_state in ("on", "paused") or demo,
        "gated": bool(gated or paused or gate is not None),
        "running": bool(running and schedule_state == "on" and gate is None),
        "cadence": "daily",
        "local_time": str(prefs.hunting.schedule.local_time),
        "zone": zone,
        "next_run_at": fire.at if fire is not None else None,
        "paused_reason": reason if (paused or gate is not None) else None,
        "last_attempt_at": str((last_attempt or {}).get("claimed_at") or loop_attempt or ""),
        "last_success_at": str((last_success or {}).get("finished_at") or ""),
        "last_error": error[:500],
        "processed": int((last_success or {}).get("leads") or 0),
    }


__all__ = ["health_row"]

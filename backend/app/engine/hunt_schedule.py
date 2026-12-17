"""The daily event review's schedule (Round 20, HUNT SPEC 4.8.1, 5.1, HUNT-D34 to HUNT-D36).

The review fires once a day at ``hunting.schedule.local_time`` in its zone, on the fire
dates ``schedule.days`` names, and reviews the local day before (the **reviewed date**,
HUNT-D34). Whether it is on, who owns it, its generation, the seed salt, the active run, the
manual-run counter and the 120-day ring of day records live only in the ``hunts`` schedule
document (``stores/hunts.py``), never in ``Preferences`` (HUNT-D4).

:func:`tick` is one pass of the scheduler loop (``AppState._hunt_scheduler_loop``, every 60
seconds and once at startup): it reads the schedule strictly, repairs what a crash or a
pruned job left (``active_run``, unsubmitted claims, unwritten day rows), records missed
days, checks the owner and claims the fire date with one compare-and-set write, so exactly
one process anywhere claims a date; only that process submits the job and writes a day's
audit row (4.7). Enabling never looks back (HUNT-D35): a fire instant before ``enabled_at``
is never claimed, missed or back-filled. Every time is UTC on the wire; the zone is the
plan's or the SLA policy's.

It never reads a log, calls a model or touches a case (#1, #3, #6).
"""

from __future__ import annotations

import logging
import secrets as _secrets
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone, tzinfo
from typing import Any

from ..config import configured_hunting_sources
from ..constants import HUNT_ACTOR, ActionType
from ..models_hunts import HuntActiveRun, HuntDayRecord, HuntNextFire, HuntScheduleState
from ..stores.hunts import SCHEDULE_KEY, HuntStoreUnavailable, RevisionConflict, hunt_store_for

logger = logging.getLogger("tlsoc.engine.hunt_schedule")

#: The scheduler health row's name (HEALTH reads it, HEALTH-D25).
WORKER = "daily_event_review"
TICK_SECONDS = 60
#: The most missed fire dates one pass back-fills (4.8.1).
BACKFILL_DAYS = 7
WEEKDAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
#: The run floors while role-based access is off (HUNT-D23).
MANAGE_FLOOR = frozenset({"super_admin", "soc_manager"})
RUN_FLOOR = frozenset({*MANAGE_FLOOR, "analyst_tier2", "analyst_tier1", "responder"})
READ_FLOOR = frozenset({*RUN_FLOOR, "auditor"})
INVESTIGATE_FLOOR = frozenset({*MANAGE_FLOOR, "analyst_tier2"})
#: A scheduled run's owner needs these in both access modes (HUNT-D4, HUNT-D36).
SCHEDULED_GRANTS: tuple[tuple[str, str], ...] = (("sources", "read"), ("hunts", "run"), ("hunts", "manage"))
MANUAL_GRANTS: tuple[tuple[str, str], ...] = (("sources", "read"), ("hunts", "run"))

# --------------------------------------------------------------------------- #
# Sentences (HUNT SPEC 4.6): built in code, filled with counts, dates and names only
# --------------------------------------------------------------------------- #
MISSED_SENTENCES: dict[str, str] = {
    "backend_down": "The backend was not running at {time}.",
    "gated_setup": "Setup was not finished at {time}.",
    "gated_kill_switch": "The emergency stop was on at {time}.",
    "demo": "Demo Mode was on at {time}.",
    "owner_lost": "The review was paused (no owner).",
    "owner_unverified": "Its owner could not be checked until {time}.",
    "busy": "A manual run was still running until {time}.",
    "no_sources": "None of its sources remain.",
}
FAILURE_SENTENCES: dict[str, str] = {
    "hunt_owner_lost": "The review's owner can no longer run it.",
    "hunt_owner_unverified": "The review could not check that its owner can still run it.",
    "hunt_time_limit": "The run reached its {n} minute limit.",
    "hunt_no_readable_source": "No selected source could be read.",
    "hunt_plan_over_cap": "The plan needs more reads than the read limit allows.",
    "hunt_store_unavailable": "The report could not be saved.",
    "hunt_job_lost": "The run's background job is no longer in the jobs list.",
    "hunt_superseded": "A newer run replaced this one.",
    "cancelled": "The run was cancelled.",
}
PAUSE_OWNER_LOST = "Paused: {name} owned this review and can no longer run it. Turn it on again to become its owner."
PAUSE_AUTH_OFF = "Paused: the review was turned on while sign-in was off. Turn it on again to become its owner."
PAUSE_NO_SOURCES = "Paused: none of its sources remain. Choose a source and turn it on again."
ANYONE = "Anyone (sign-in is off)"
#: The closed ``paused_reason`` set of the health row (HEALTH-D25, DECISIONS).
HEALTH_PAUSED_REASONS = ("demo", "setup", "kill_switch", "owner_lost", "manual")


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def parse_iso(text: Any) -> datetime | None:
    if not isinstance(text, str) or not text:
        return None
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


# --------------------------------------------------------------------------- #
# Zone, fire instants and windows (DST-safe)
# --------------------------------------------------------------------------- #
def schedule_zone(prefs: Any) -> tuple[tzinfo, str]:
    """The schedule's zone: ``hunting.schedule.timezone``, else the SLA policy's, through
    ``zone_for`` (UTC when unknown)."""
    from .time_windows import zone_for

    plan = getattr(prefs, "hunting", None)
    name = str(getattr(getattr(plan, "schedule", None), "timezone", "") or "").strip()
    if not name:
        name = str(getattr(getattr(prefs, "sla", None), "timezone", "") or "UTC")
    return zone_for(name)


def local_instant(day: date, at: time, tz: tzinfo) -> datetime:
    """``day`` at ``at`` in ``tz`` as a UTC instant. An ambiguous local time is its first
    occurrence (``fold=0``); a local time in a spring gap is the first valid instant after
    it (the end of the gap)."""
    naive = datetime.combine(day, at)
    first = naive.replace(tzinfo=tz, fold=0).astimezone(timezone.utc)
    if first.astimezone(tz).replace(tzinfo=None) == naive:
        return first
    # In a gap: the gap ends at the transition, between the two readings of the local time.
    lo = naive.replace(tzinfo=tz, fold=1).astimezone(timezone.utc)
    hi = first
    if lo > hi:
        lo, hi = hi, lo
    step = timedelta(minutes=1)
    probe = lo
    while probe <= hi:
        if probe.astimezone(tz).replace(tzinfo=None) >= naive:
            return probe
        probe += step
    return hi


def _local_time(text: str) -> time:
    hour, _, minute = str(text or "06:00").partition(":")
    try:
        return time(int(hour), int(minute))
    except ValueError:
        return time(6, 0)


def fire_instant(fire_date: date, prefs: Any) -> datetime:
    tz, _name = schedule_zone(prefs)
    return local_instant(fire_date, _local_time(prefs.hunting.schedule.local_time), tz)


def local_date(instant: datetime, tz: tzinfo) -> date:
    return instant.astimezone(tz).date()


def review_window(reviewed: date, tz: tzinfo, *, now: datetime, delay_minutes: int) -> tuple[datetime, datetime]:
    """``[reviewed 00:00, reviewed + 1 day 00:00)`` local (23 or 25 hours across a change),
    ending no later than ``now - delay``."""
    start = local_instant(reviewed, time(0, 0), tz)
    end = local_instant(reviewed + timedelta(days=1), time(0, 0), tz)
    latest = now - timedelta(minutes=int(delay_minutes))
    return start, min(end, latest)


def manual_window(prefs: Any, now: datetime) -> tuple[datetime, datetime, date]:
    """A Run now window: the last 24 hours ending ``now - ingestion_delay``; the reviewed
    date is the window end's local date (HUNT-D30, HUNT-D34)."""
    tz, _ = schedule_zone(prefs)
    end = now - timedelta(minutes=int(prefs.hunting.schedule.ingestion_delay_minutes))
    return end - timedelta(hours=24), end, local_date(end, tz)


def _weekday(day: date) -> str:
    return WEEKDAYS[day.weekday()]


def catch_up_window(prefs: Any) -> timedelta:
    """How late a fire date may still be claimed: ``schedule.catch_up_hours``, but never less
    than two loop passes, so a fire the loop meets on its first pass after the fire instant is
    on time even with ``catch_up_hours`` 0 (the loop ticks every 60 seconds)."""
    hours = timedelta(hours=int(prefs.hunting.schedule.catch_up_hours))
    return max(hours, timedelta(seconds=2 * TICK_SECONDS))


def due_fire_dates(prefs: Any, *, now: datetime, enabled_at: datetime | None, limit: int = BACKFILL_DAYS + 1
                   ) -> list[date]:
    """Fire dates whose fire instant is at or before ``now`` and at or after ``enabled_at``
    (HUNT-D35), newest first, at most ``limit``, within the last ``limit`` local days."""
    tz, _ = schedule_zone(prefs)
    days = set(prefs.hunting.schedule.days)
    today = local_date(now, tz)
    out: list[date] = []
    for back in range(0, limit + 1):
        day = today - timedelta(days=back)
        if _weekday(day) not in days:
            continue
        fire = fire_instant(day, prefs)
        if fire > now or (enabled_at is not None and fire < enabled_at):
            continue
        out.append(day)
        if len(out) >= limit:
            break
    return out


def recorded_dates(doc: Mapping[str, Any] | None) -> frozenset[str]:
    """The fire dates the schedule document already holds a day record for."""
    return frozenset(str(d.get("fire_date")) for d in (doc or {}).get("days") or [] if isinstance(d, dict))


def next_fire(prefs: Any, *, now: datetime, enabled_at: datetime | None,
              recorded: frozenset[str] | set[str] = frozenset()) -> HuntNextFire | None:
    """The first fire instant after ``now`` (and at or after ``enabled_at``) whose fire date
    holds no day record yet: a date already recorded never runs again (a zone moved west can
    put the next local fire date on one), so it is never advertised."""
    tz, name = schedule_zone(prefs)
    days = set(prefs.hunting.schedule.days)
    if not days:
        return None
    today = local_date(now, tz)
    floor = max(now, enabled_at) if enabled_at is not None else now
    for ahead in range(0, 9):
        day = today + timedelta(days=ahead)
        if _weekday(day) not in days or day.isoformat() in recorded:
            continue
        fire = fire_instant(day, prefs)
        if fire <= floor and not (enabled_at is not None and fire == enabled_at):
            continue
        local = fire.astimezone(tz)
        return HuntNextFire(at=iso(fire), fire_date=day.isoformat(), reviewed_date=(day - timedelta(days=1)).isoformat(),
                            local=local.strftime("%Y-%m-%d %H:%M"), zone=name)
    return None


def zone_change_gap(before: Any, after: Any, doc: Mapping[str, Any] | None, *, now: datetime
                    ) -> tuple[datetime, datetime] | None:
    """The span a change of the schedule's zone leaves unreviewed while the review is on:
    the next run under the old zone would start its window at ``A``, under the new one at
    ``B``; when ``B`` is later, ``[A, B)`` is never read (a zone moved west, whose next local
    fire date may already hold the old zone's record). ``None`` when nothing is left out."""
    doc = with_defaults(doc)
    if doc.get("state") != "on":
        return None
    old_tz, old_name = schedule_zone(before)
    new_tz, new_name = schedule_zone(after)
    if old_name == new_name:
        return None
    # The old zone over the new plan otherwise, so only the zone differs.
    old_plan = after.hunting.model_copy(update={"schedule": after.hunting.schedule.model_copy(
        update={"timezone": old_name})})
    old_prefs = after.model_copy(update={"hunting": old_plan})
    enabled_at = parse_iso(doc.get("enabled_at"))
    recorded = recorded_dates(doc)
    old = next_fire(old_prefs, now=now, enabled_at=enabled_at, recorded=recorded)
    new = next_fire(after, now=now, enabled_at=enabled_at, recorded=recorded)
    if old is None or new is None:
        return None
    start = local_instant(date.fromisoformat(old.reviewed_date), time(0, 0), old_tz)
    end = local_instant(date.fromisoformat(new.reviewed_date), time(0, 0), new_tz)
    return (start, end) if end > start else None


# --------------------------------------------------------------------------- #
# The schedule document
# --------------------------------------------------------------------------- #
def blank_schedule() -> dict[str, Any]:
    return {"state": "off", "paused_reason": None, "owner": None, "owner_display": None, "owner_generation": None,
            "owner_auth_off": False, "generation": 0, "enabled_at": None, "changed_at": None, "salt": None,
            "active_run": None, "manual_runs": {"day": None, "count": 0}, "days": [], "waiting": None}


def with_defaults(doc: Mapping[str, Any] | None) -> dict[str, Any]:
    out = blank_schedule()
    out.update({k: v for k, v in (doc or {}).items() if k in out})
    if not isinstance(out.get("days"), list):
        out["days"] = []
    if not isinstance(out.get("manual_runs"), dict):
        out["manual_runs"] = {"day": None, "count": 0}
    return out


def day_record(doc: Mapping[str, Any], fire_date: str) -> dict[str, Any] | None:
    return next((d for d in doc.get("days") or [] if d.get("fire_date") == fire_date), None)


def put_day(doc: dict[str, Any], record: Mapping[str, Any]) -> None:
    days = [d for d in doc.get("days") or [] if d.get("fire_date") != record.get("fire_date")]
    days.append(dict(record))
    days.sort(key=lambda d: str(d.get("fire_date")))
    doc["days"] = days


def manual_runs_today(doc: Mapping[str, Any], now: datetime) -> int:
    runs = doc.get("manual_runs") or {}
    return int(runs.get("count") or 0) if runs.get("day") == now.astimezone(timezone.utc).date().isoformat() else 0


def new_run_id() -> str:
    return "hunt-" + _secrets.token_hex(6)


def new_salt() -> str:
    return _secrets.token_hex(32)


def pause_sentence(doc: Mapping[str, Any]) -> str | None:
    if doc.get("state") != "paused":
        return None
    if doc.get("paused_reason") == "no_sources":
        return PAUSE_NO_SOURCES
    if doc.get("owner_auth_off") or not doc.get("owner"):
        return PAUSE_AUTH_OFF
    return PAUSE_OWNER_LOST.format(name=str(doc.get("owner_display") or doc.get("owner") or "Its owner"))


def view(doc: Mapping[str, Any], rev: int, prefs: Any, *, now: datetime, auth_enabled: bool,
         plan_reads: Any = None, readiness: list[Any] | None = None, cost_view: bool = True) -> HuntScheduleState:
    """The schedule as ``GET /api/hunts/schedule`` serves it (the salt is never part of it)."""
    from ..models_hunts import HuntPlanReads

    doc = with_defaults(doc)
    enabled_at = parse_iso(doc.get("enabled_at"))
    days = [HuntDayRecord.model_validate(d) for d in doc["days"]][-120:]
    attempts = [d for d in days if d.state != "missed"]
    successes = [d for d in days if d.state in ("succeeded", "partial")]
    owner = doc.get("owner")
    display = doc.get("owner_display")
    if doc.get("generation") and (doc.get("owner_auth_off") or (owner == "" and not auth_enabled)):
        display = ANYONE
    active = doc.get("active_run")
    plan = prefs.hunting
    if not cost_view:
        plan = plan.model_copy(update={"spend": plan.spend.model_copy(update={"per_run_usd": 0.0, "daily_usd": 0.0})})
    return HuntScheduleState(
        state_revision=int(rev), plan_revision=int(prefs.hunting.plan_revision), state=doc["state"],
        paused_reason=doc.get("paused_reason") if doc["state"] == "paused" else None,
        paused_sentence=pause_sentence(doc), owner=owner, owner_display=display,
        owner_generation=doc.get("owner_generation"), generation=int(doc.get("generation") or 0),
        enabled_at=doc.get("enabled_at"), changed_at=doc.get("changed_at"),
        zone=schedule_zone(prefs)[1],
        next_fire=next_fire(prefs, now=now, enabled_at=enabled_at, recorded=recorded_dates(doc))
        if doc["state"] == "on" else None,
        last_attempt=attempts[-1] if attempts else None, last_success=successes[-1] if successes else None,
        days=days, active_run=HuntActiveRun.model_validate(active) if isinstance(active, dict) else None,
        manual_runs_today=manual_runs_today(doc, now), plan=plan,
        plan_reads=plan_reads if plan_reads is not None else HuntPlanReads(),
        readiness=list(readiness or []), cost_withheld=not cost_view, triage_available=_triage_available(),
    )


def _triage_available() -> bool:
    """Whether lead triage can be turned on (``engine/hunt_triage.available``)."""
    try:
        from .hunt_triage import available
    except Exception:  # noqa: BLE001 - the triage module is absent
        return False
    return bool(available())


# --------------------------------------------------------------------------- #
# The owner check (HUNT-D36): alive, lost or unknown, from one strict read
# --------------------------------------------------------------------------- #
@dataclass
class OwnerCheck:
    status: str  # alive | lost | unknown
    reason: str = ""


async def owner_check(state: Any, owner: str | None, generation: str | None, *, scheduled: bool,
                      recorded_auth_off: bool = False) -> OwnerCheck:
    """Whether ``owner`` can still run the review: ``alive``; ``lost`` (read successfully:
    inactive, a new account generation, a grant or floor role gone, or recorded while sign-in
    was off and sign-in is now on); ``unknown`` (a read failed). Only ``lost`` pauses."""
    auth = getattr(state, "auth", None)
    if auth is None or not getattr(auth, "is_enabled", False):
        return OwnerCheck("alive")
    if recorded_auth_off or not owner:
        return OwnerCheck("lost", "auth_off_owner")
    from ..constants import CUSTOM_ROLES_KEY, CUSTOM_ROLES_NS, USERS_KEY, USERS_NS
    from ..models import CustomRole, User
    from .jobs import account_generation

    getter = getattr(state.kv, "get_strict", None) or state.kv.get
    try:
        users_doc = await getter(USERS_NS, USERS_KEY)
        roles_doc = await getter(CUSTOM_ROLES_NS, CUSTOM_ROLES_KEY)
        if users_doc is not None and not isinstance(users_doc, dict):
            return OwnerCheck("unknown", "users_unreadable")
        raw_users = (users_doc or {}).get("entries", [])
        raw_roles = (((roles_doc or {}) if isinstance(roles_doc, dict) else {}).get("roles", {}) or {}).get(
            "default", [])
        users = [User.model_validate(row) for row in raw_users]
        stored_roles = [CustomRole.model_validate(row) for row in raw_roles or []]
    except Exception:  # noqa: BLE001 - a failed read never pauses (HUNT-D36)
        return OwnerCheck("unknown", "users_unreadable")
    user = next((u for u in users if u.username.strip().lower() == str(owner).strip().lower()), None)
    assigned: list[str] = []
    if user is None:
        admin = str(getattr(getattr(state, "secrets", None), "auth_admin_username", "") or "").lower()
        if str(owner).lower() != admin or generation != "env-admin":
            return OwnerCheck("lost", "account_gone")
        role = "super_admin"
    else:
        if not user.active:
            return OwnerCheck("lost", "inactive")
        if account_generation(user.username, user.created_at) != generation:
            return OwnerCheck("lost", "generation_changed")
        role = str(getattr(user.role, "value", user.role))
        assigned = [str(v).strip() for v in ((user.prefs or {}).get("custom_roles") or []) if str(v).strip()]
    rbac = getattr(getattr(state, "prefs", None), "rbac", None)
    if not bool(getattr(rbac, "enabled", False)):
        floor = MANAGE_FLOOR if scheduled else RUN_FLOOR
        return OwnerCheck("alive") if role in floor else OwnerCheck("lost", "role_floor")
    from ..rbac.policy import can_for_roles, resolve_matrix

    existing = list(getattr(rbac, "custom_roles", []) or [])
    seen = {str((r.get("name") if isinstance(r, dict) else "") or "").lower() for r in existing}
    merged = list(existing) + [r.model_dump(mode="json") for r in stored_roles if r.name.lower() not in seen]
    matrix = resolve_matrix(rbac.model_copy(update={"custom_roles": merged}))
    grants = SCHEDULED_GRANTS if scheduled else MANUAL_GRANTS
    if all(can_for_roles(role, assigned, res, act, matrix=matrix) for res, act in grants):
        return OwnerCheck("alive")
    return OwnerCheck("lost", "grant_gone")


# --------------------------------------------------------------------------- #
# Audit rows the loop writes (4.7): service rows, written by the CAS winner only
# --------------------------------------------------------------------------- #
async def _service_row(state: Any, *, action: str, summary: str, outcome: str, event_id: str | None = None,
                       request_id: str | None = None, tool_input: Any = None, target_id: str = "schedule") -> None:
    await state.control_audit.record_strict(
        action_type=ActionType.SCAN, event_id=event_id, surface="hunts", actor=HUNT_ACTOR, actor_type="service",
        action=action, outcome=outcome, result_summary=summary[:500], tool_input=tool_input,
        target={"type": "hunt", "id": target_id}, request_id=request_id,
    )


def _day_ids(generation: int, fire_date: str) -> tuple[str, str]:
    return f"hunt-day:{generation}:{fire_date}", f"hunt-day.{generation}.{fire_date}"


def missed_sentence(reason: str, *, at: str) -> str:
    return MISSED_SENTENCES.get(reason, "The review did not run.").format(time=at)


def failure_sentence(code: str, *, minutes: int = 0) -> str:
    return FAILURE_SENTENCES.get(code, "The run did not finish.").format(n=minutes)


async def write_day_row(state: Any, generation: int, record: Mapping[str, Any]) -> None:
    """The one audit row of a missed or failed day (raises when it cannot be written)."""
    fire = str(record.get("fire_date"))
    event_id, request_id = _day_ids(generation, fire)
    if record.get("state") == "missed":
        action = "hunt.day_missed"
        summary = f"Daily event review of {record.get('reviewed_date')} missed: " + missed_sentence(
            str(record.get("reason") or ""), at=str(record.get("claimed_at") or fire))
    else:
        action = "hunt.day_failed"
        summary = f"Daily event review of {record.get('reviewed_date')} failed: " + failure_sentence(
            str(record.get("reason") or ""))
    await _service_row(state, action=action, summary=summary, outcome="failure", event_id=event_id,
                       request_id=request_id,
                       tool_input={"fire_date": fire, "reviewed_date": record.get("reviewed_date"),
                                   "reason": record.get("reason"), "generation": generation})


# --------------------------------------------------------------------------- #
# The tick
# --------------------------------------------------------------------------- #
@dataclass
class TickResult:
    """What one pass did (tests and the health row read it)."""

    state: str = "off"
    claimed: str | None = None
    submitted: str | None = None
    missed: list[tuple[str, str]] = field(default_factory=list)
    failed: list[tuple[str, str]] = field(default_factory=list)
    paused: str | None = None
    waiting: str | None = None
    cleared_active: bool = False
    error: str | None = None


def _gate(state: Any) -> str | None:
    """The shared scheduler gate (``AppState._schedulers_gated_off``), named."""
    prefs = state.prefs
    if bool(getattr(getattr(prefs, "demo", None), "active", False)) or bool(getattr(state, "demo_active", False)):
        return "demo"
    if bool(getattr(getattr(prefs, "caps", None), "kill_switch", False)):
        return "gated_kill_switch"
    if not bool(getattr(prefs, "setup_complete", False)):
        return "gated_setup"
    return None


async def _record_missed(state: Any, store: Any, *, fire: date, reason: str, now: datetime,
                         result: TickResult) -> None:
    """Record ``fire`` missed (CAS, ``audit_pending``), then its row, then clear the flag.
    A process that loses the CAS (the record exists) writes nothing."""
    fire_text = fire.isoformat()
    won = {"value": False, "generation": 0}

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc = with_defaults(payload)
        won["value"] = False
        if day_record(doc, fire_text) is not None:
            return doc
        won["value"], won["generation"] = True, int(doc.get("generation") or 0)
        put_day(doc, HuntDayRecord(fire_date=fire_text, reviewed_date=(fire - timedelta(days=1)).isoformat(),
                                   state="missed", reason=reason, claimed_at=iso(now),
                                   audit_pending=True).model_dump(mode="json"))
        return doc

    written, _ = await store.mutate(SCHEDULE_KEY, change)
    if not won["value"]:
        return
    result.missed.append((fire_text, reason))
    await _flush_day_row(state, store, won["generation"], fire_text)


async def _flush_day_row(state: Any, store: Any, generation: int, fire_text: str) -> bool:
    """Write the pending row of ``fire_text`` and clear ``audit_pending``; False when the
    row could not be written (the next tick of any replica writes it)."""
    doc = with_defaults(await store.read(SCHEDULE_KEY))
    record = day_record(doc, fire_text)
    if record is None or not record.get("audit_pending"):
        return True
    try:
        await write_day_row(state, generation, record)
    except Exception as exc:  # noqa: BLE001 - retried on the next tick
        logger.warning("daily event review day row for %s not written yet: %s", fire_text, type(exc).__name__)
        return False

    def clear(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc = with_defaults(payload)
        rec = day_record(doc, fire_text)
        if rec is not None:
            rec["audit_pending"] = False
        return doc

    await store.mutate(SCHEDULE_KEY, clear)
    return True


async def pause(state: Any, store: Any, *, reason: str, now: datetime, result: TickResult | None = None,
                expect_generation: int | None = None) -> bool:
    """Pause an ``on`` schedule (``owner_lost`` or ``no_sources``), audit it and notify the
    managers. Only the process whose write paused it writes the row."""
    won = {"value": False, "doc": {}}

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc = with_defaults(payload)
        won["value"] = False
        if doc["state"] != "on":
            return doc
        if expect_generation is not None and int(doc.get("generation") or 0) != int(expect_generation):
            return doc
        doc["state"], doc["paused_reason"], doc["changed_at"] = "paused", reason, iso(now)
        won["value"], won["doc"] = True, dict(doc)
        return doc

    await store.mutate(SCHEDULE_KEY, change)
    if not won["value"]:
        return False
    sentence = pause_sentence(won["doc"]) or ""
    if result is not None:
        result.paused = reason
    try:
        await _service_row(state, action="hunt.schedule_paused", summary=sentence, outcome="success",
                           event_id=f"hunt-pause:{won['doc'].get('generation')}:{reason}",
                           tool_input={"reason": reason, "generation": won["doc"].get("generation")})
    except Exception as exc:  # noqa: BLE001 - the pause stands; the row is best effort here
        logger.warning("daily event review pause row not written: %s", type(exc).__name__)
    try:
        from .hunt_notify import notify_paused

        await notify_paused(state, sentence)
    except Exception as exc:  # noqa: BLE001
        logger.warning("daily event review pause notice not sent: %s", type(exc).__name__)
    publish_schedule(state, won["doc"], now=now)
    return True


def publish_schedule(state: Any, doc: Mapping[str, Any], *, now: datetime) -> None:
    """The ``hunt.schedule`` frame (ids, enums and counts only, 4.9.1)."""
    try:
        from ..realtime import HUNT_SCHEDULE_EVENT, HUNTS_TOPIC, get_event_bus

        fire = next_fire(state.prefs, now=now, enabled_at=parse_iso(doc.get("enabled_at")),
                         recorded=recorded_dates(doc)) if doc.get("state") == "on" else None
        get_event_bus().publish(HUNTS_TOPIC, HUNT_SCHEDULE_EVENT, {
            "state": doc.get("state"), "generation": int(doc.get("generation") or 0),
            "next_fire_at": fire.at if fire is not None else None,
        })
    except Exception:  # noqa: BLE001 - a frame is never required
        pass


async def _job_of(state: Any, job_id: str | None) -> Any:
    if not job_id:
        return None
    jobs = getattr(state, "jobs", None)
    if jobs is None:
        return None
    return await jobs.get(job_id)


def _day_state_of_job(job: Any) -> tuple[str, str | None]:
    """A day record's end from its job's terminal status (a crash before ``finalize``
    cleared ``active_run``)."""
    from ..constants import JobStatus

    status = getattr(job, "status", None)
    error = ""
    failures = list(getattr(job, "failures", None) or [])
    if failures:
        error = str(getattr(failures[-1], "reason", "") or "")
    code = error.split(":", 1)[0].strip() if error else ""
    if code == "job_demo_mode" or "Demo Mode" in error:
        return "missed", "demo"
    if status == JobStatus.SUCCEEDED:
        return "succeeded", None
    if status == JobStatus.PARTIAL:
        return "partial", None
    if status == JobStatus.CANCELLED:
        return "failed", "cancelled"
    return "failed", code if code in FAILURE_SENTENCES else "hunt_store_unavailable"


def claim_current(doc: Mapping[str, Any], active: Mapping[str, Any]) -> bool:
    """Whether a scheduled ``active_run`` may still read: the schedule is ``on`` and in the
    generation that claimed it (a claim from before this fix carries no generation)."""
    if doc.get("state") != "on":
        return False
    generation = active.get("generation")
    return generation is None or int(generation) == int(doc.get("generation") or 0)


def end_scheduled_claim(doc: dict[str, Any], *, now: datetime) -> dict[str, Any] | None:
    """Inside the compare-and-set write that turns the schedule off or starts a new
    generation (HUNT-D4): an unfinished scheduled run of the old state must not read on. A
    claim with no job yet is ended here (``active_run`` cleared, its day ``failed
    (cancelled)`` with its row pending); a claim with a job keeps ``active_run`` so the job's
    end keeps what it read, and :func:`stop_ended_claim` asks that job to stop after the
    write. Returns what it found (``None`` when no scheduled run is active)."""
    active = doc.get("active_run") if isinstance(doc.get("active_run"), dict) else None
    if active is None or active.get("kind") != "scheduled":
        return None
    run_id = str(active.get("run_id") or "")
    fire = str(active.get("fire_date") or "")
    found: dict[str, Any] = {"run_id": run_id, "job_id": active.get("job_id") or None, "fire_date": fire or None,
                             "generation": int(doc.get("generation") or 0), "row_pending": False}
    if found["job_id"]:
        return found
    doc["active_run"] = None
    record = day_record(doc, fire) if fire else None
    if record is not None and record.get("run_id") == run_id and record.get("state") in ("claimed", "running"):
        record.update({"state": "failed", "reason": "cancelled", "finished_at": iso(now), "audit_pending": True})
        found["row_pending"] = True
    return found


def end_run_day(doc: dict[str, Any], *, run_id: str, fire_date: str | None, now: datetime) -> bool:
    """Inside a compare-and-set write: end the day record of ``fire_date`` when it still names
    ``run_id`` and is unfinished (``claimed`` or ``running``): ``failed (cancelled)`` with its
    ``hunt.day_failed`` row pending, as :func:`end_scheduled_claim` does. True when it ended
    one (BS-4: a reset that clears ``active_run``, and a run that finds itself superseded)."""
    if not run_id or not fire_date:
        return False
    record = day_record(doc, str(fire_date))
    if record is None or record.get("run_id") != run_id or record.get("state") not in ("claimed", "running"):
        return False
    record.update({"state": "failed", "reason": "cancelled", "finished_at": iso(now), "audit_pending": True})
    return True


def clear_active_for_reset(doc: dict[str, Any], *, now: datetime) -> str | None:
    """Inside the compare-and-set write a cases or sources reset makes (BS-4): clear
    ``active_run`` and, for a scheduled run, end its day (:func:`end_run_day`) whether its job
    was queued (cancelled at once, so no handler ends it) or running (it finds itself
    superseded). Returns the fire date whose ``hunt.day_failed`` row is pending, or None."""
    active = doc.get("active_run") if isinstance(doc.get("active_run"), dict) else None
    doc["active_run"] = None
    if active is None or active.get("kind") != "scheduled":
        return None
    fire = str(active.get("fire_date") or "") or None
    if end_run_day(doc, run_id=str(active.get("run_id") or ""), fire_date=fire, now=now):
        return fire
    return None


async def stop_ended_claim(state: Any, store: Any, found: Mapping[str, Any] | None, *, now: datetime) -> None:
    """After :func:`end_scheduled_claim`'s write: the ``hunt.day_failed`` row of a claim it
    ended, or the cancellation of the job of a claim it kept (a queued job ends at once and its
    day is ended here; a running one stops at its next slot boundary, where it also finds the
    schedule off). Best effort: the loop's repair and the run's own checks cover a miss."""
    if not found:
        return
    if found.get("row_pending") and found.get("fire_date"):
        try:
            await _flush_day_row(state, store, int(found.get("generation") or 0), str(found["fire_date"]))
        except Exception as exc:  # noqa: BLE001 - the loop's repair writes a pending row
            logger.warning("daily event review day row not written yet: %s", type(exc).__name__)
    job_id = found.get("job_id")
    jobs = getattr(state, "jobs", None)
    if not job_id or jobs is None:
        return
    from ..stores.jobs import TERMINAL_STATUSES

    try:
        job = await jobs.get(str(job_id))
        if job is None:
            return
        job = await jobs.request_cancel(job.job_id, job.actor, job.actor_generation) or job
        runner = getattr(state, "job_runner", None)
        if runner is not None:
            runner.notify()
        if getattr(job, "status", None) in TERMINAL_STATUSES:
            end_state, reason = _day_state_of_job(job)
            await _end_active(state, store, run_id=str(found.get("run_id")), job_id=str(job_id),
                              state_name=end_state, reason=reason, now=now, result=TickResult())
    except Exception as exc:  # noqa: BLE001 - the run's own checks stop it at its next boundary
        logger.warning("daily event review run not asked to stop: %s", type(exc).__name__)


async def repair(state: Any, store: Any, *, now: datetime, result: TickResult) -> None:
    """Step 2 of 5.1: clear a stale ``active_run``, resubmit or fail an unsubmitted claim,
    write pending day rows."""
    from ..stores.jobs import TERMINAL_STATUSES

    doc = with_defaults(await store.read(SCHEDULE_KEY))
    active = doc.get("active_run") if isinstance(doc.get("active_run"), dict) else None
    catch_up = catch_up_window(state.prefs)
    if active is not None:
        job_id = active.get("job_id")
        if job_id:
            job = await _job_of(state, job_id)
            if job is None or getattr(job, "status", None) in TERMINAL_STATUSES:
                end_state, reason = ("failed", "hunt_job_lost") if job is None else _day_state_of_job(job)
                await _end_active(state, store, run_id=str(active.get("run_id")), job_id=str(job_id),
                                  state_name=end_state, reason=reason, now=now, result=result)
        else:
            started = parse_iso(active.get("started_at")) or now
            fire_text = active.get("fire_date")
            if active.get("kind") == "scheduled" and fire_text:
                if not claim_current(doc, active):
                    # Turned off, paused or re-enabled since the claim: the claim never
                    # gets its job (HUNT-D4), so the review reads nothing for it.
                    await _end_active(state, store, run_id=str(active.get("run_id")), job_id=None,
                                      state_name="failed", reason="cancelled", now=now, result=result)
                elif now - started > catch_up:
                    await _end_active(state, store, run_id=str(active.get("run_id")), job_id=None,
                                      state_name="failed", reason="hunt_store_unavailable", now=now, result=result)
                else:
                    await _submit_claimed(state, store, active=active, now=now, result=result)
            elif now - started > catch_up:
                # A manual run whose job was never created (a crash between its writes).
                await _end_active(state, store, run_id=str(active.get("run_id")), job_id=None, state_name=None,
                                  reason=None, now=now, result=result)
    doc = with_defaults(await store.read(SCHEDULE_KEY))
    generation = int(doc.get("generation") or 0)
    for record in list(doc["days"]):
        if record.get("audit_pending"):
            await _flush_day_row(state, store, generation, str(record.get("fire_date")))


async def _end_active(state: Any, store: Any, *, run_id: str, job_id: str | None, state_name: str | None,
                      reason: str | None, now: datetime, result: TickResult) -> None:
    """Clear ``active_run`` (when it still names ``run_id``) and end its day record."""
    pending = {"fire": None, "generation": 0}

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc = with_defaults(payload)
        active = doc.get("active_run")
        if not isinstance(active, dict) or active.get("run_id") != run_id:
            return doc
        doc["active_run"] = None
        fire = active.get("fire_date")
        if fire and state_name is not None:
            record = day_record(doc, str(fire))
            if record is not None and record.get("state") in ("claimed", "running"):
                record["state"], record["reason"] = state_name, reason
                record["finished_at"] = iso(now)
                if state_name in ("missed", "failed"):
                    record["audit_pending"] = True
                    pending["fire"], pending["generation"] = str(fire), int(doc.get("generation") or 0)
        return doc

    await store.mutate(SCHEDULE_KEY, change)
    result.cleared_active = True
    if pending["fire"]:
        result.failed.append((str(pending["fire"]), str(reason)))
        await _flush_day_row(state, store, int(pending["generation"]), str(pending["fire"]))


async def _submit_claimed(state: Any, store: Any, *, active: Mapping[str, Any], now: datetime,
                          result: TickResult) -> None:
    """Create the job of a claimed fire date (the same idempotency key on a retry) and write
    its id into the day record and ``active_run``."""
    from .hunt_jobs import JobNotCreated, submit_scheduled

    doc = with_defaults(await store.read(SCHEDULE_KEY))
    fire_text = str(active.get("fire_date"))
    current = doc.get("active_run") if isinstance(doc.get("active_run"), dict) else None
    if current is None or current.get("run_id") != active.get("run_id") or not claim_current(doc, current):
        # The schedule moved on between the claim and this submission (turned off, paused,
        # re-enabled or the claim ended): no job; the repair ends a claim left behind.
        return
    try:
        job = await submit_scheduled(state, doc=doc, active=active, now=now)
    except JobNotCreated as exc:
        logger.warning("daily event review job for %s not created yet: %s", fire_text, exc)
        result.waiting = "job_registry"
        return
    job_id = job.job_id

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc2 = with_defaults(payload)
        current = doc2.get("active_run")
        if isinstance(current, dict) and current.get("run_id") == active.get("run_id"):
            current["job_id"] = job_id
        record = day_record(doc2, fire_text)
        if record is not None and record.get("run_id") == active.get("run_id"):
            record["job_id"] = job_id
        return doc2

    await store.mutate(SCHEDULE_KEY, change)
    result.submitted = job_id


async def tick(state: Any, now: datetime | None = None) -> TickResult:
    """One pass of the schedule loop (HUNT SPEC 5.1). Never raises: a store that cannot be
    read is a health error and the pass is retried next tick (a claim is never assumed)."""
    now = now or now_utc()
    result = TickResult()
    store = hunt_store_for(state.kv)
    prefs = state.prefs
    try:
        await repair(state, store, now=now, result=result)
        doc = with_defaults(await store.read(SCHEDULE_KEY))
        result.state = doc["state"]
        if doc["state"] == "on" and not configured_hunting_sources(prefs):
            # None of the plan's sources is still a configured source (OPS-1).
            await pause(state, store, reason="no_sources", now=now, result=result)
            doc = with_defaults(await store.read(SCHEDULE_KEY))
            result.state = doc["state"]
        if doc["state"] == "off" or not doc.get("generation"):
            return result
        enabled_at = parse_iso(doc.get("enabled_at"))
        due = due_fire_dates(prefs, now=now, enabled_at=enabled_at)
        if not due:
            return result
        latest, older = due[0], due[1:]
        catch_up = catch_up_window(prefs)
        gate = _gate(state)
        # Back-fill: older fire dates with no record were missed (at most 7, HUNT SPEC 4.8.1).
        for fire in older[:BACKFILL_DAYS]:
            if day_record(doc, fire.isoformat()) is None:
                await _record_missed(state, store, fire=fire, reason=_offline_reason(doc, gate), now=now,
                                     result=result)
        if day_record(with_defaults(await store.read(SCHEDULE_KEY)), latest.isoformat()) is not None:
            return result
        fire_at = fire_instant(latest, prefs)
        late = now - fire_at > catch_up
        if doc["state"] == "paused":
            await _record_missed(state, store, fire=latest, reason=str(doc.get("paused_reason") or "owner_lost"),
                                 now=now, result=result)
            return result
        if gate in ("gated_kill_switch", "demo"):
            await _record_missed(state, store, fire=latest, reason=gate, now=now, result=result)
            return result
        if gate == "gated_setup":
            if late:
                await _record_missed(state, store, fire=latest, reason="gated_setup", now=now, result=result)
            else:
                await _note_waiting(store, latest, "gated_setup", result)
            return result
        if late:
            # Late: the reason the loop was waiting for this date (busy or owner_unverified),
            # else the loop was not running at the fire time.
            waiting = doc.get("waiting") if isinstance(doc.get("waiting"), dict) else {}
            reason = str(waiting.get("reason")) if waiting.get("fire_date") == latest.isoformat() \
                and waiting.get("reason") in ("busy", "owner_unverified") else "backend_down"
            await _record_missed(state, store, fire=latest, reason=reason, now=now, result=result)
            return result
        active = doc.get("active_run") if isinstance(doc.get("active_run"), dict) else None
        if active is not None:
            # A manual run (or a run still finishing) is active: wait, then record busy.
            await _note_waiting(store, latest, "busy", result)
            return result
        check = await owner_check(state, doc.get("owner"), doc.get("owner_generation"), scheduled=True,
                                  recorded_auth_off=bool(doc.get("owner_auth_off")))
        if check.status == "lost":
            await pause(state, store, reason="owner_lost", now=now, result=result,
                        expect_generation=int(doc.get("generation") or 0))
            await _record_missed(state, store, fire=latest, reason="owner_lost", now=now, result=result)
            return result
        if check.status == "unknown":
            result.error = "the owner could not be checked"
            await _note_waiting(store, latest, "owner_unverified", result)
            return result
        claimed = await _claim(state, store, fire=latest, now=now, result=result,
                               generation=int(doc.get("generation") or 0))
        if claimed is not None:
            await _submit_claimed(state, store, active=claimed, now=now, result=result)
    except HuntStoreUnavailable as exc:
        result.error = str(exc)
    except Exception as exc:  # noqa: BLE001 - the loop must never die
        logger.warning("daily event review tick failed: %s", type(exc).__name__)
        result.error = f"tick failed: {type(exc).__name__}"
    return result


async def _note_waiting(store: Any, fire: date, reason: str, result: TickResult) -> None:
    """Remember why the loop waits for ``fire`` (``busy``, ``owner_unverified``,
    ``gated_setup``), so a fire date still unclaimed past ``catch_up_hours`` is recorded
    with that reason rather than ``backend_down``."""
    result.waiting = reason

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc = with_defaults(payload)
        doc["waiting"] = {"fire_date": fire.isoformat(), "reason": reason}
        return doc

    current = with_defaults(await store.read(SCHEDULE_KEY))
    if current.get("waiting") != {"fire_date": fire.isoformat(), "reason": reason}:
        await store.mutate(SCHEDULE_KEY, change)


def _offline_reason(doc: Mapping[str, Any], gate: str | None) -> str:
    if doc.get("state") == "paused":
        return str(doc.get("paused_reason") or "owner_lost")
    if gate == "gated_setup":
        return "gated_setup"
    return "backend_down"


async def _claim(state: Any, store: Any, *, fire: date, now: datetime, result: TickResult,
                 generation: int) -> dict[str, Any] | None:
    """Claim ``fire`` with one compare-and-set write: the day record and ``active_run``. The
    loser of a race finds the record and does nothing; a schedule turned off or re-enabled
    since the pass read it (another ``generation``, another ``enabled_at``) is not claimed."""
    tz, zone_name = schedule_zone(state.prefs)
    run_id = new_run_id()
    reviewed = fire - timedelta(days=1)
    start, end = review_window(reviewed, tz, now=now, delay_minutes=state.prefs.hunting.schedule.ingestion_delay_minutes)
    active = HuntActiveRun(run_id=run_id, job_id=None, kind="scheduled", reviewed_date=reviewed.isoformat(),
                           started_at=iso(now), slot=0, of=0).model_dump(mode="json")
    active.update({"fire_date": fire.isoformat(), "window_from": iso(start), "window_to": iso(end), "zone": zone_name})
    won = {"value": False}

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc = with_defaults(payload)
        won["value"] = False
        if day_record(doc, fire.isoformat()) is not None or doc.get("active_run") or doc["state"] != "on" \
                or int(doc.get("generation") or 0) != int(generation):
            return doc
        put_day(doc, HuntDayRecord(fire_date=fire.isoformat(), reviewed_date=reviewed.isoformat(), state="claimed",
                                   run_id=run_id, claimed_at=iso(now)).model_dump(mode="json"))
        # The generation that claimed it: a run of an older generation never reads (HUNT-D4).
        active["generation"] = int(doc.get("generation") or 0)
        doc["active_run"] = dict(active)
        won["value"] = True
        return doc

    await store.mutate(SCHEDULE_KEY, change)
    if not won["value"]:
        return None
    result.claimed = fire.isoformat()
    return active


__all__ = [
    "ANYONE", "BACKFILL_DAYS", "FAILURE_SENTENCES", "HEALTH_PAUSED_REASONS", "INVESTIGATE_FLOOR", "MANAGE_FLOOR",
    "MANUAL_GRANTS", "MISSED_SENTENCES", "OwnerCheck", "PAUSE_AUTH_OFF", "PAUSE_NO_SOURCES", "PAUSE_OWNER_LOST",
    "READ_FLOOR", "RUN_FLOOR", "RevisionConflict", "SCHEDULED_GRANTS", "TICK_SECONDS", "TickResult", "WORKER",
    "blank_schedule", "catch_up_window", "claim_current", "day_record", "due_fire_dates", "end_scheduled_claim",
    "failure_sentence", "fire_instant", "iso", "local_instant",
    "manual_runs_today", "manual_window", "missed_sentence", "new_run_id", "new_salt", "next_fire", "owner_check",
    "parse_iso", "pause", "pause_sentence", "publish_schedule", "put_day", "recorded_dates", "repair",
    "review_window", "schedule_zone", "stop_ended_claim", "tick", "view", "with_defaults", "write_day_row",
    "zone_change_gap",
]

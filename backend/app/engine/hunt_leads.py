"""The daily event review's leads (Round 20 HUNT part 2, REV-05, HUNT SPEC 4.5, 4.8, 5.4,
HUNT-D17, HUNT-D44, HUNT-D45).

What a person does with a lead, and what is kept of it:

* **The lead day document** (``l-<reviewed date>``) holds each lead's compact row with its
  grade, promotion and suppression state; ``GET /api/hunts/leads`` reads only these
  documents (at most 31 a request, never the reports). A lead id splits on its first dot
  into the run id and the lead key; the report core (``r-<run_id>``) names its reviewed date.
* **Grade** (:func:`grade_lead`): the row's grade and state and the month's counters. A grade
  on a review-sample lead counts toward precision; any other grade is "graded by choice". A
  later grade replaces the earlier one: the counters move by the difference.
* **Promote** (:func:`promote`): the lead's events are re-read on the source's read-only
  client (one read per source, its ``ES_QUERY`` row written before the send with the person
  as actor, #1, #2), or from a push source's ring by id; an aggregate-only lead (first seen,
  rare, a distinct count) re-reads its members by its entity and pair in the report's window.
  The cluster goes to ``pipeline.register_held_candidate`` (HUNT-D17): a held candidate taken
  by the assignee, never closed by a declared-benign policy, never a second case (#4), never
  ``decide()`` (#3).
* **Suppressions** (:func:`add_suppression`): per method family and lead key (HUNT-D44), at
  most 500 active, each with an expiry.
* **Metrics** (:func:`read_metrics`): 90 days from at most four month documents; precision
  and its 95% Wilson interval only from 30 graded review-sample leads.

Nothing here calls a model (#6); a lead's existence, score and order never depend on model
text. Every value read from a log is data (#9): sentences are built in code.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import re
import secrets
import statistics
import weakref
from collections import Counter
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Any

from ..models_hunts import HUNT_GRADES, HUNT_LEAD_ID_PATTERN, HUNT_METHOD_FAMILIES
from ..stores.hunts import (  # noqa: F401 - MAX_SUPPRESSIONS is read by the routes
    LEADS_PER_DAY,
    MAX_SUPPRESSIONS,
    METRICS_MONTHS,
    SCHEDULE_KEY,
    SUPPRESSIONS_KEY,
    HuntStoreUnavailable,
    leads_key,
    metrics_key,
    report_key,
)
from . import hunt_scoring as sc

logger = logging.getLogger("tlsoc.engine.hunt_leads")

LEAD_ID_RE = re.compile(HUNT_LEAD_ID_PATTERN)
CURSOR_RE = re.compile(r"^([0-9]{4}-[0-9]{2}-[0-9]{2}):([0-9]{1,4})$")

#: The month document's counters per method (HUNT SPEC 4.8), in this order.
COUNTERS = 9
C_LEADS, C_NEW, C_USEFUL, C_BENIGN, C_NEI, C_SAMPLE, C_CHOICE, C_PROMOTED, C_INVESTIGATED = range(COUNTERS)
GRADE_COUNTER: dict[str, int] = {"useful": C_USEFUL, "benign": C_BENIGN, "not_enough_information": C_NEI}
#: A month day entry's overall counters (each lead once, whatever its methods).
ALL_KEY = "all"
#: Precision is shown only from this many graded review-sample leads (HUNT SPEC 5.4).
PRECISION_MIN = 30
LEADS_DEFAULT_DAYS = 14
LEADS_MAX_DAYS = 31
LEADS_DEFAULT_LIMIT = 50
METRICS_DAYS = 90
#: The most events a promotion re-reads per source for an aggregate-only lead.
MEMBER_READ_SIZE = 50
#: A person's re-read is answered in this long, or the source reads as unavailable.
READ_TIMEOUT_S = 10.0

LEAD_GONE = "This lead is no longer kept (leads are kept with their report for 90 days)."
ALREADY_PROMOTED = "This lead is already case {number}."
EVENTS_GONE = "This lead's events are no longer in {source}, so it cannot become a case."
ASSIGNEE_INVALID = "{name} cannot hold this case: they cannot read cases or their account is off."
SUPPRESSIONS_FULL = "There are 500 suppressions. Remove one before adding another."
SUPPRESSION_GONE = "This suppression was already removed."
POLICY_SENTENCE = ("A declared-benign policy matches these events. The case stays open because you "
                   "opened it.")
INVESTIGATE_SENTENCE = ("This runs an AI investigation now. The auto-close policy applies, as for any "
                        "investigation a person starts.")
METHOD_NOT_OF_LEAD = "method: {method} did not find this lead"


class LeadError(Exception):
    """A refused lead action: the route answers ``status`` ``{code, message}``."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def lead_gone() -> LeadError:
    return LeadError(404, "hunt_lead_not_found", LEAD_GONE)


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


# --------------------------------------------------------------------------- #
# Lead identity and lookup
# --------------------------------------------------------------------------- #
def split_lead_id(lead_id: str) -> tuple[str, str]:
    """``(run_id, lead_key)`` of ``<run_id>.<lead_key>`` (it splits on the first dot)."""
    if not LEAD_ID_RE.fullmatch(str(lead_id or "")):
        raise lead_gone()
    run_id, _, key = str(lead_id).partition(".")
    return run_id, key


def families(methods: Sequence[str]) -> list[str]:
    """The distinct method families of a lead's methods (a library hunt's is ``library``)."""
    out: list[str] = []
    for method in methods or []:
        fam = sc.family_of(str(method))
        if fam in HUNT_METHOD_FAMILIES and fam not in out:
            out.append(fam)
    return out


def row_from_lead(lead: Mapping[str, Any], run_id: str, reviewed_date: str) -> dict[str, Any]:
    """A report lead as its compact row (``HuntLeadRow``), state open."""
    return {
        "lead_id": str(lead.get("lead_id")), "run_id": run_id, "reviewed_date": reviewed_date,
        "entity": lead.get("entity"), "pair": lead.get("pair"), "methods": list(lead.get("methods") or [])[:6],
        "score_total": int((lead.get("score") or {}).get("total") or 0), "new": bool(lead.get("new", True)),
        "review_sample": bool(lead.get("review_sample")), "event_total": int(lead.get("event_total") or 0),
        "state": "open",
    }


@dataclass
class LeadRef:
    """A lead found by its id: the report's copy (``lead``), its row in the reviewed date's
    lead document (``row``, ``None`` when the lead stayed in its report only) and the
    report core it came from."""

    lead_id: str
    run_id: str
    lead_key: str
    reviewed_date: str
    lead: dict[str, Any]
    row: dict[str, Any] | None
    core: dict[str, Any]

    @property
    def current(self) -> dict[str, Any]:
        """The row as it stands (the report's copy, open, when it has none)."""
        return dict(self.row) if self.row is not None else row_from_lead(self.lead, self.run_id, self.reviewed_date)

    @property
    def methods(self) -> list[str]:
        return list(self.lead.get("methods") or [])


async def find_lead(store: Any, lead_id: str) -> LeadRef:
    """The lead ``lead_id`` from its report and its day document; ``404 hunt_lead_not_found``
    when the report or the lead is no longer kept. Store failures raise
    :class:`HuntStoreUnavailable`."""
    run_id, key = split_lead_id(lead_id)
    core = await store.read(report_key(run_id))
    if not core:
        raise lead_gone()
    lead = next((dict(x) for x in core.get("leads") or [] if isinstance(x, dict) and x.get("lead_key") == key), None)
    reviewed = str(core.get("reviewed_date") or "")
    if lead is None or not reviewed:
        raise lead_gone()
    day = await store.read(leads_key(reviewed))
    row = next((dict(r) for r in day.get("rows") or [] if isinstance(r, dict) and r.get("lead_id") == lead_id), None)
    return LeadRef(lead_id=lead_id, run_id=run_id, lead_key=key, reviewed_date=reviewed, lead=lead, row=row,
                   core=core)


async def update_row(store: Any, ref: LeadRef, change: Callable[[dict[str, Any]], None]) -> dict[str, Any]:
    """Apply ``change`` to the lead's row in its day document (strict CAS). A lead that stayed
    in its report only gets its row back at the front (a graded or promoted lead is kept; the
    bound then moves the lowest open row to ``more_in_reports``)."""
    out: dict[str, Any] = {}

    def apply(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        rows = [dict(r) for r in payload.get("rows") or [] if isinstance(r, dict)]
        more = int(payload.get("more_in_reports") or 0)
        found = next((r for r in rows if r.get("lead_id") == ref.lead_id), None)
        if found is None:
            found = row_from_lead(ref.lead, ref.run_id, ref.reviewed_date)
            rows.insert(0, found)
            more = max(0, more - 1)
            if len(rows) > LEADS_PER_DAY:
                drop = next((r for r in reversed(rows) if r.get("state") == "open" and r is not found), None)
                if drop is not None:
                    rows.remove(drop)
                    more += 1
        change(found)
        out.clear()
        out.update(found)
        # The document's other keys (``applied_runs``, the runs whose rows it holds) stay.
        return {**payload, "reviewed_date": ref.reviewed_date, "rows": rows, "more_in_reports": more}

    await store.mutate(leads_key(ref.reviewed_date), apply)
    ref.row = dict(out)
    return dict(out)


def publish_lead(row: Mapping[str, Any]) -> None:
    """A ``hunt.lead`` frame on the ``hunts`` topic (ids and enums only, 4.9.1)."""
    try:
        from ..realtime import HUNT_LEAD_EVENT, HUNTS_TOPIC, get_event_bus

        get_event_bus().publish(HUNTS_TOPIC, HUNT_LEAD_EVENT, {
            "lead_id": row.get("lead_id"), "state": row.get("state"), "grade": row.get("grade"),
            "case_id": row.get("case_id")})
    except Exception:  # noqa: BLE001 - a frame is never required
        pass


def served_row(row: Mapping[str, Any], stamp: str) -> dict[str, Any]:
    """A lead row as it is served: a suppression that has expired (``suppressed_until`` passed)
    reads open, or graded when the lead has a grade (the stored row is not rewritten)."""
    out = dict(row)
    until = out.get("suppressed_until")
    if out.get("state") == "suppressed" and isinstance(until, str) and until and until <= stamp:
        out["state"] = "graded" if out.get("grade") else "open"
        out["suppressed_until"] = None
    return out


async def overlay_states(store: Any, report: dict[str, Any]) -> dict[str, Any]:
    """The report's leads with their state, grade and case from the reviewed date's lead
    document (served only, so the report and the Leads tab agree)."""
    leads = report.get("leads") or []
    reviewed = str(report.get("reviewed_date") or "")
    if not leads or not reviewed:
        return report
    try:
        day = await store.read(leads_key(reviewed))
    except HuntStoreUnavailable:
        return report
    stamp = iso(now_utc())
    rows = {str(r.get("lead_id")): served_row(r, stamp) for r in day.get("rows") or [] if isinstance(r, dict)}
    for lead in leads:
        row = rows.get(str(lead.get("lead_id")))
        if row is None:
            continue
        lead["state"] = row.get("state") or "open"
        lead["grade"] = row.get("grade")
        lead["case_id"] = row.get("case_id")
        lead["case_number"] = row.get("case_number")
        lead["suppressed_until"] = row.get("suppressed_until") if lead["state"] == "suppressed" else None
    return report


# --------------------------------------------------------------------------- #
# The month documents' counters
# --------------------------------------------------------------------------- #
def _counters(raw: Any) -> list[int]:
    row = [int(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else 0 for v in (raw or [])][:COUNTERS]
    return row + [0] * (COUNTERS - len(row))


async def apply_counters(store: Any, reviewed_date: str, methods: Sequence[str], deltas: Mapping[int, int], *,
                         choice: Mapping[str, int] | None = None) -> None:
    """Add ``deltas`` (counter index to change) to each of ``methods`` and to the day's overall
    counters, and ``choice`` to the day's graded-by-choice counts (never below zero)."""
    if not deltas and not choice:
        return
    day = str(reviewed_date)

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        names = [str(m) for m in payload.get("methods") or []]
        days = dict(payload.get("days") or {}) if isinstance(payload.get("days"), dict) else {}
        entry = dict(days.get(day) or {})
        per = dict(entry.get("m") or {})
        for method in dict.fromkeys(str(m) for m in methods):
            row = _counters(per.get(method))
            for idx, step in deltas.items():
                row[idx] = max(0, row[idx] + int(step))
            per[method] = row
            if method not in names and len(names) < 16:
                names.append(method)
        overall = _counters(entry.get(ALL_KEY))
        for idx, step in deltas.items():
            overall[idx] = max(0, overall[idx] + int(step))
        entry["m"], entry[ALL_KEY] = per, overall
        if choice:
            held = {g: int((entry.get("choice") or {}).get(g) or 0) for g in HUNT_GRADES}
            for grade, step in choice.items():
                if grade in held:
                    held[grade] = max(0, held[grade] + int(step))
            entry["choice"] = held
        days[day] = entry
        return {**payload, "methods": names, "days": days}

    with contextlib.suppress(HuntStoreUnavailable):
        await store.mutate(metrics_key(day[:7]), change)


def grade_deltas(before: str | None, after: str | None, *, sample: bool) -> tuple[dict[int, int], dict[str, int]]:
    """The counter changes of a grade going from ``before`` to ``after``: a review-sample lead
    moves its grade's counter and ``sample_graded``; any other lead ``choice_graded`` and the
    graded-by-choice breakdown."""
    deltas: dict[int, int] = {}
    choice: dict[str, int] = {}

    def bump(grade: str | None, step: int) -> None:
        if grade not in GRADE_COUNTER:
            return
        if sample:
            deltas[GRADE_COUNTER[grade]] = deltas.get(GRADE_COUNTER[grade], 0) + step
            deltas[C_SAMPLE] = deltas.get(C_SAMPLE, 0) + step
        else:
            deltas[C_CHOICE] = deltas.get(C_CHOICE, 0) + step
            choice[grade] = choice.get(grade, 0) + step

    bump(before, -1)
    bump(after, +1)
    return {k: v for k, v in deltas.items() if v}, {k: v for k, v in choice.items() if v}


# --------------------------------------------------------------------------- #
# Grade
# --------------------------------------------------------------------------- #
async def grade_lead(store: Any, ref: LeadRef, grade: str, *, actor: str, now: datetime | None = None
                     ) -> dict[str, Any]:
    """Set the lead's grade (a later grade replaces the earlier one) and move the month's
    counters by the difference. Returns the row."""
    if grade not in HUNT_GRADES:
        raise LeadError(422, "hunt_query_invalid", f"grade: {grade} is not a grade")
    stamp = iso(now or now_utc())
    before = ref.current.get("grade")

    def change(row: dict[str, Any]) -> None:
        row["grade"], row["graded_by"], row["graded_at"] = grade, actor or None, stamp
        if row.get("state") in (None, "open", "graded"):
            row["state"] = "graded"

    row = await update_row(store, ref, change)
    deltas, choice = grade_deltas(before, grade, sample=bool(ref.lead.get("review_sample")))
    await apply_counters(store, ref.reviewed_date, ref.methods, deltas, choice=choice)
    publish_lead(row)
    return row


# --------------------------------------------------------------------------- #
# Listing leads (the lead day documents only)
# --------------------------------------------------------------------------- #
def _date(text: str, name: str) -> date:
    try:
        return date.fromisoformat(str(text))
    except ValueError as exc:
        raise LeadError(422, "hunt_query_invalid", f"{name}: {text} is not a date") from exc


def lead_range(date_from: str | None, date_to: str | None, today: date) -> tuple[date, date]:
    """The reviewed dates a ``GET /leads`` reads: the last 14 by default, at most 31."""
    end = _date(date_to, "to") if date_to else today
    start = _date(date_from, "from") if date_from else end - timedelta(days=LEADS_DEFAULT_DAYS - 1)
    if start > end:
        raise LeadError(422, "hunt_query_invalid", "from: the first date is after the last")
    if (end - start).days + 1 > LEADS_MAX_DAYS:
        raise LeadError(422, "hunt_query_invalid",
                        f"from: the range covers {(end - start).days + 1} days; the most is {LEADS_MAX_DAYS}")
    return start, end


def _matches(row: Mapping[str, Any], *, method: str | None, state: str | None, grade: str | None,
             new: bool | None) -> bool:
    if method:
        methods = [str(m) for m in row.get("methods") or []]
        if method not in methods and method not in families(methods):
            return False
    if state and row.get("state") != state:
        return False
    if grade and row.get("grade") != grade:
        return False
    if new is not None and bool(row.get("new")) != new:
        return False
    return True


async def list_leads(store: Any, *, date_from: str | None = None, date_to: str | None = None,
                     method: str | None = None, state: str | None = None, grade: str | None = None,
                     new: bool | None = None, limit: int = LEADS_DEFAULT_LIMIT, cursor: str | None = None,
                     today: date | None = None) -> dict[str, Any]:
    """``GET /api/hunts/leads``: rows newest reviewed date first, within a date by score; the
    cursor is ``<date>:<offset>``. Reads at most 31 day documents and never a report."""
    start, end = lead_range(date_from, date_to, today or now_utc().date())
    begin_date, begin_offset = end, 0
    if cursor:
        found = CURSOR_RE.fullmatch(cursor)
        if not found:
            raise LeadError(422, "hunt_query_invalid", "cursor: not a cursor of this list")
        begin_date, begin_offset = date.fromisoformat(found.group(1)), int(found.group(2))
        if not start <= begin_date <= end:
            raise LeadError(422, "hunt_query_invalid", "cursor: outside the dates asked")
    items: list[dict[str, Any]] = []
    more = 0
    nxt: str | None = None
    stamp = iso(now_utc())
    day = end
    while day >= start:
        doc = await store.read(leads_key(day.isoformat()))
        more += int(doc.get("more_in_reports") or 0)
        if day <= begin_date and nxt is None:
            rows = [served_row(r, stamp) for r in doc.get("rows") or [] if isinstance(r, dict)]
            rows.sort(key=lambda r: (-int(r.get("score_total") or 0), str(r.get("lead_id"))))
            kept = [r for r in rows if _matches(r, method=method, state=state, grade=grade, new=new)]
            offset = begin_offset if day == begin_date else 0
            for idx in range(offset, len(kept)):
                if len(items) >= limit:
                    nxt = f"{day.isoformat()}:{idx}"
                    break
                items.append(dict(kept[idx]))
        day -= timedelta(days=1)
    return {"items": items, "next": nxt, "more_in_reports": more}


# --------------------------------------------------------------------------- #
# Suppressions (per method family and lead key, HUNT-D44)
# --------------------------------------------------------------------------- #
def new_suppression_id() -> str:
    return "sup-" + secrets.token_hex(6)


def _active(rows: Sequence[Mapping[str, Any]], stamp: str) -> list[dict[str, Any]]:
    return [dict(r) for r in rows if isinstance(r, Mapping) and str(r.get("expires_at") or "") > stamp]


async def list_suppressions(store: Any, *, now: datetime | None = None) -> dict[str, Any]:
    stamp = iso(now or now_utc())
    rows = _active((await store.read(SUPPRESSIONS_KEY)).get("rows") or [], stamp)
    rows.sort(key=lambda r: str(r.get("expires_at") or ""))
    return {"items": rows, "active": len(rows), "limit": MAX_SUPPRESSIONS}


def method_family(ref: LeadRef, method: str) -> str | None:
    """The suppression family of ``method`` when the lead was found by it (one of its methods or
    the family of one), else ``None``."""
    name = str(method or "")
    if name in ref.methods:
        return sc.family_of(name)
    return name if name in families(ref.methods) else None


async def add_suppression(store: Any, ref: LeadRef, *, method: str, days: int, reason: str, actor: str,
                          now: datetime | None = None) -> dict[str, Any]:
    """Suppress ``(method family, lead key)`` for ``days``: one row (an active one for the same
    pair gets the new expiry), at most 500 active (``409 hunt_suppressions_full``). The lead's
    row reads suppressed unless it is a case."""
    fam = method_family(ref, method)
    if fam is None:
        raise LeadError(422, "hunt_query_invalid", METHOD_NOT_OF_LEAD.format(method=str(method)[:80]))
    when = now or now_utc()
    stamp = iso(when)
    expires = iso(when + timedelta(days=int(days)))
    entity = ref.lead.get("entity") or {}
    label = f"{entity.get('kind', '')} {entity.get('value', '')}".strip()[:120]
    pair = ref.lead.get("pair") or {}
    if pair:
        label = f"{label} with {pair.get('kind', '')} {pair.get('value', '')}".strip()[:120]
    out: dict[str, Any] = {}

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        rows = _active(payload.get("rows") or [], stamp)
        held = next((r for r in rows if r.get("method") == fam and r.get("lead_key") == ref.lead_key), None)
        if held is None:
            if len(rows) >= MAX_SUPPRESSIONS:
                raise LeadError(409, "hunt_suppressions_full", SUPPRESSIONS_FULL)
            held = {"id": new_suppression_id(), "method": fam, "lead_key": ref.lead_key}
            rows.append(held)
        held.update({"label": label, "reason": str(reason or "")[:120], "created_by": actor or "",
                     "created_at": stamp, "expires_at": expires, "lead_id": ref.lead_id})
        out.clear()
        out.update(held)
        return {"rows": rows}

    await store.mutate(SUPPRESSIONS_KEY, change)

    def mark(row: dict[str, Any]) -> None:
        if row.get("state") != "promoted":
            row["state"] = "suppressed"
            # The latest expiry of the lead's suppressions, so the Leads tab says until when.
            row["suppressed_until"] = max(str(row.get("suppressed_until") or ""), expires)

    with contextlib.suppress(HuntStoreUnavailable):
        publish_lead(await update_row(store, ref, mark))
    return dict(out)


async def remove_suppression(store: Any, sup_id: str, *, now: datetime | None = None) -> dict[str, Any]:
    """Remove one suppression (``404 hunt_suppression_not_found`` when it is gone); the lead it
    came from reads open (or graded) again."""
    stamp = iso(now or now_utc())
    removed: dict[str, Any] = {}

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        rows = _active(payload.get("rows") or [], stamp)
        held = next((r for r in rows if r.get("id") == sup_id), None)
        if held is None:
            raise LeadError(404, "hunt_suppression_not_found", SUPPRESSION_GONE)
        removed.update(held)
        return {"rows": [r for r in rows if r is not held]}

    await store.mutate(SUPPRESSIONS_KEY, change)
    lead_id = str(removed.get("lead_id") or "")
    if lead_id:
        with contextlib.suppress(LeadError, HuntStoreUnavailable):
            ref = await find_lead(store, lead_id)

            def unmark(row: dict[str, Any]) -> None:
                if row.get("state") == "suppressed":
                    row["state"] = "graded" if row.get("grade") else "open"
                row.pop("suppressed_until", None)

            publish_lead(await update_row(store, ref, unmark))
    return removed


# --------------------------------------------------------------------------- #
# Metrics (90 days, at most four month documents)
# --------------------------------------------------------------------------- #
def _percentiles(values: Sequence[float]) -> dict[str, float | None]:
    vals = sorted(float(v) for v in values)
    if not vals:
        return {"median": None, "p95": None}
    idx = max(0, min(len(vals) - 1, int(round(0.95 * (len(vals) - 1)))))
    return {"median": round(float(statistics.median(vals)), 4), "p95": round(vals[idx], 4)}


def _precision(useful: int, benign: int, sample: int) -> tuple[float | None, list[float] | None]:
    from .stats import wilson_interval

    if sample < PRECISION_MIN or useful + benign <= 0:
        return None, None
    interval = wilson_interval(useful, useful + benign)
    value = round(useful / (useful + benign), 4)
    return value, ([round(interval[0], 4), round(interval[1], 4)] if interval else None)


def _method_metrics(name: str, row: Sequence[int], runs: int) -> dict[str, Any]:
    precision, interval = _precision(row[C_USEFUL], row[C_BENIGN], row[C_SAMPLE])
    return {"method": name[:80], "runs": runs, "leads": row[C_LEADS], "new_leads": row[C_NEW],
            "graded_sample": row[C_SAMPLE], "useful": row[C_USEFUL], "benign": row[C_BENIGN],
            "not_enough_information": row[C_NEI], "precision": precision, "precision_interval": interval,
            "promoted": row[C_PROMOTED], "investigated": row[C_INVESTIGATED]}


def months_back(today: date, n: int = METRICS_MONTHS) -> list[str]:
    out: list[str] = []
    year, month = today.year, today.month
    for _ in range(n):
        out.append(f"{year:04d}-{month:02d}")
        month -= 1
        if month == 0:
            year, month = year - 1, 12
    return out


def fold_metrics(months: Mapping[str, Mapping[str, Any]], *, today: date, window_days: int = METRICS_DAYS,
                 technique_of: Mapping[str, Sequence[str]] | None = None) -> dict[str, Any]:
    """The ``HuntMetrics`` figures from month documents (pure). ``technique_of`` maps a library
    hunt id to its ATT&CK ids."""
    first = today - timedelta(days=window_days - 1)
    runs = problems = 0
    outcomes: dict[str, dict[str, int]] = {}
    reads: list[float] = []
    costs: list[float] = []
    seconds: list[float] = []
    per_method: dict[str, list[int]] = {}
    method_runs: Counter[str] = Counter()
    overall = [0] * COUNTERS
    choice = {g: 0 for g in HUNT_GRADES}
    techniques: list[str] = []
    for _month, doc in sorted(months.items()):
        for day_text_, entry in sorted((doc.get("days") or {}).items()):
            try:
                day = date.fromisoformat(str(day_text_))
            except ValueError:
                continue
            if not first <= day <= today or not isinstance(entry, Mapping):
                continue
            n = int(entry.get("runs") or 0)
            runs += n
            problems += int(entry.get("data_problems") or 0)
            raw_outcomes = entry.get("outcomes") or {}
            for key, value in raw_outcomes.items():
                if isinstance(value, Mapping):
                    slot = outcomes.setdefault(str(key), {})
                    for name, count in value.items():
                        slot[str(name)] = slot.get(str(name), 0) + int(count or 0)
            per_run = [r for r in entry.get("per_run") or [] if isinstance(r, (list, tuple)) and len(r) >= 3]
            if per_run:
                for r in per_run:
                    reads.append(float(r[0] or 0))
                    costs.append(float(r[1] or 0))
                    seconds.append(float(r[2] or 0))
            elif n:
                for _ in range(n):
                    reads.append(float(entry.get("reads") or 0) / n)
                    costs.append(float(entry.get("cost") or 0) / n)
                    seconds.append(float(entry.get("seconds") or 0) / n)
            for name, raw in (entry.get("m") or {}).items():
                row = per_method.setdefault(str(name), [0] * COUNTERS)
                for idx, value in enumerate(_counters(raw)):
                    row[idx] += value
            for name, count in (entry.get("mr") or {}).items():
                method_runs[str(name)] += int(count or 0)
            for idx, value in enumerate(_counters(entry.get(ALL_KEY))):
                overall[idx] += value
            for grade in HUNT_GRADES:
                choice[grade] += int((entry.get("choice") or {}).get(grade) or 0)
    for name in per_method:
        for tech in (technique_of or {}).get(name, ()):
            if tech not in techniques:
                techniques.append(tech)
    by_method = [_method_metrics(name, row, int(method_runs.get(name, 0))) for name, row in sorted(per_method.items())]
    return {
        "window_days": window_days, "runs": runs, "outcomes": outcomes, "data_problems": problems,
        "reads_per_run": _percentiles(reads), "cost_per_run": _percentiles(costs),
        "seconds_per_run": _percentiles(seconds), "techniques_covered": techniques,
        "precision": _method_metrics("all", overall, runs), "by_method": by_method, "graded_by_choice": choice,
    }


def library_techniques() -> dict[str, list[str]]:
    """Each built-in hunt's ATT&CK ids (for ``techniques_covered``)."""
    try:
        from ..hunts.library import load_library

        return {h.id: list(h.mitre) for h in load_library()}
    except Exception:  # noqa: BLE001 - the figure is then empty
        return {}


async def read_metrics(store: Any, *, today: date | None = None) -> dict[str, Any]:
    """``GET /api/hunts/metrics`` (before the caller's cost view and the Demo flag)."""
    day = today or now_utc().date()
    months: dict[str, Mapping[str, Any]] = {}
    for month in months_back(day):
        doc = await store.read(metrics_key(month))
        if doc:
            months[month] = doc
    out = fold_metrics(months, today=day, technique_of=library_techniques())
    schedule = await store.read(SCHEDULE_KEY)
    first = (day - timedelta(days=METRICS_DAYS - 1)).isoformat()
    out["missed_days"] = sum(1 for d in schedule.get("days") or [] if isinstance(d, Mapping)
                             and d.get("state") == "missed" and first <= str(d.get("fire_date") or "") <= day.isoformat())
    out["suppressions_active"] = (await list_suppressions(store))["active"]
    return out


def withhold_metrics_cost(payload: dict[str, Any]) -> dict[str, Any]:
    out = dict(payload)
    out["cost_per_run"] = None
    out["cost_withheld"] = True
    return out


# --------------------------------------------------------------------------- #
# Re-reading a lead's events (Promote, Investigate, the report's rows)
# --------------------------------------------------------------------------- #
@dataclass
class Opened:
    """One source opened for a person's re-read: ``native`` (a connector on the source's
    read-only client) or ``ring`` (a push source's held events)."""

    source_id: str
    name: str
    mode: str
    conn: Any = None
    prefs: Any = None
    ring: list[Any] = field(default_factory=list)
    scale_max: float = 100.0
    rule_field: str | None = None


async def open_source(state: Any, stack: contextlib.AsyncExitStack, source_id: str) -> Opened | None:
    """The source ``source_id`` as the active view holds it (the Demo source while Demo Mode is
    on), or ``None`` when it is gone or cannot be read."""
    from ..connectors.registry import get_registry
    from .log_rows import BUFFER_FILTER_SCAN, open_pull_connector, source_can_browse
    from .severity_levels import scale_max_for_source

    if state.demo_active:
        rows = {str(r.get("id")): r for r in state.demo_sources_overlay()}
        if source_id not in rows:
            return None
        conn = state.demo_source_connector(source_id)
        if conn is None or not callable(getattr(conn, "fetch_by_keys", None)):
            return None
        return Opened(source_id, str(rows[source_id].get("display_name") or source_id), "native", conn=conn,
                      prefs=state.execution_prefs, rule_field=getattr(state.execution_prefs, "rule_field", None))
    src = state.prefs.source_by_id(source_id) if hasattr(state.prefs, "source_by_id") else None
    if src is None:
        return None
    registry = get_registry()
    if not source_can_browse(registry, src) or registry.get(src.source_type) is None:
        return None
    name = src.display_name or src.id
    scale = scale_max_for_source(src)
    if registry.is_receiver(src.source_type):
        service = getattr(state, "real_ingest_service", None) or getattr(state, "ingest_service", None)
        held = list(service.recent_events_for_source(src.id, BUFFER_FILTER_SCAN)) if service is not None else []
        return Opened(src.id, name, "ring", ring=held, scale_max=scale)
    conn = await stack.enter_async_context(open_pull_connector(src, state.es_client_for_source))
    eff = conn._effective_prefs(state.prefs) if hasattr(conn, "_effective_prefs") else state.prefs
    return Opened(src.id, name, "native", conn=conn, prefs=state.prefs, scale_max=scale,
                  rule_field=getattr(eff, "rule_field", None))


def person_callback(state: Any, *, actor: str, lead_id: str, purpose: str, run_id: str | None = None) -> Any:
    """A ``before_send`` callback that writes one ``ES_QUERY`` row, the person as actor, before
    a re-read is sent (#2); a read whose row cannot be written is not sent. ``run_id`` names
    the report a re-read of its rows belongs to."""
    from ..connectors.base import AuditWriteFailed
    from ..constants import ActionType

    audit = state.control_audit if not state.demo_active else (getattr(state, "execution_audit", None)
                                                                 or state.audit)

    async def before_send(source_id: str | None, _record: dict[str, Any], query: str | None,
                          language: str) -> None:
        try:
            await audit.record_strict(
                action_type=ActionType.ES_QUERY, surface="hunts", actor=actor or "analyst", actor_type="human",
                source_id=str(source_id) if source_id else None,
                query_text=(str(query)[:4_000] if query else None), tool_name="daily_event_review_lead",
                tool_input={"lead_id": lead_id, "purpose": purpose, "language": language,
                            **({"run_id": run_id} if run_id else {})},
                outcome="unknown", target={"type": "hunt", "id": lead_id or run_id or "report"},
                result_summary=(f"re-read the events of a daily event review lead to {purpose}" if lead_id else
                                f"re-read the events of the daily event review report {run_id} to {purpose}")[:300],
            )
        except Exception as exc:  # noqa: BLE001 - nothing is sent without its row
            raise AuditWriteFailed(AuditWriteFailed.sentence) from exc

    return before_send


def _pick(events: Sequence[Any], event_id: str, index: str | None) -> Any:
    for ev in events:
        if str(getattr(ev, "id", "")) != str(event_id):
            continue
        if not index or not getattr(ev, "index", "") or getattr(ev, "index", "") == index:
            return ev
    return None


async def read_refs(opened: Opened, refs: Sequence[Mapping[str, Any]], prefs: Any) -> dict[tuple[str, str], Any]:
    """The events of ``refs`` (all on ``opened``), keyed ``(index, id)``: a native source in one
    ``fetch_by_keys`` read, a ring by id. Raises when the source does not answer."""
    from ..connectors.base import announce_send
    from ..models import make_cursor_event_key

    out: dict[tuple[str, str], Any] = {}
    if opened.mode == "ring":
        await announce_send(None, "ring", source_id=opened.source_id, metered=False)
        for ref in refs:
            ev = _pick(opened.ring, str(ref.get("id")), None)
            if ev is not None:
                out[(str(ref.get("index") or ""), str(ref.get("id")))] = ev
        return out
    keys = [make_cursor_event_key(str(r.get("index") or ""), str(r.get("id"))) if r.get("index") else str(r.get("id"))
            for r in refs]
    result = await asyncio.wait_for(opened.conn.fetch_by_keys(prefs, keys, size=len(keys) + 2),
                                    timeout=READ_TIMEOUT_S)
    events = list(getattr(result, "events", None) or [])
    for ref in refs:
        ev = _pick(events, str(ref.get("id")), str(ref.get("index") or "") or None)
        if ev is not None:
            out[(str(ref.get("index") or ""), str(ref.get("id")))] = ev
    return out


def _condition_texts(lead: Mapping[str, Any]) -> list[str]:
    """The grammar conditions of a lead's entity and pair: ``field:"value"`` when the field is
    known, else the entity keyword (``@user:"value"``)."""
    from ..connectors import filter_grammar as fg

    out: list[str] = []
    for item in (lead.get("entity"), lead.get("pair")):
        if not isinstance(item, Mapping) or item.get("value_truncated"):
            continue
        value = str(item.get("value") or "")
        kind = str(item.get("kind") or "")
        name = item.get("field")
        text = None
        if kind == "network" and "/" in value:
            text = f"{name or '@ip'}:{value}"
        elif isinstance(name, str) and name:
            text = fg.condition_text(name, value)
        elif kind in ("ip", "user", "host", "domain", "hash", "url"):
            text = fg.condition_text(f"@{kind}", value)
        if text:
            out.append(text)
    return out


async def read_members_native(opened: Opened, lead: Mapping[str, Any], window: Mapping[str, Any],
                              state: Any) -> list[Any]:
    """An aggregate-only lead's members on a native source: one read of its entity and pair in
    the report's window, declared event records only, newest first (at most 50)."""
    from ..connectors import filter_grammar as fg
    from .hunt_primitives import as_ms
    from .hunt_targets import HuntSource, apply_kind, compile_context, entity_clauses, prepare_native

    texts = _condition_texts(lead)
    if not texts:
        return []
    parsed = fg.parse(" AND ".join(texts))
    if not parsed.ok:
        return []
    src = HuntSource(opened.source_id, opened.name, "native", conn=opened.conn, exclude_alert_kinds=True)
    await prepare_native(src, opened.prefs)
    apply_kind(src, "event")
    if not src.ready:
        return []
    from_ms, to_ms = as_ms(window.get("from")), as_ms(window.get("to"))
    if from_ms is None or to_ms is None:
        return []
    matches = fg.entity_matches(parsed.ast)
    ctx = compile_context(src, await entity_clauses(src, matches), to_ms)
    compiled = fg.compile_dsl(parsed.ast, ctx)
    if compiled.matches_nothing:
        return []
    time_field = getattr(src.prefs, "time_field", None) or "@timestamp"
    filters: list[dict[str, Any]] = [{"range": {time_field: {"gte": from_ms, "lt": to_ms, "format": "epoch_millis"}}},
                                     *src.base_filters()]
    if compiled.clause is not None:
        filters.append(compiled.clause)
    body: dict[str, Any] = {"size": MEMBER_READ_SIZE, "sort": [{time_field: {"order": "desc"}}],
                            "query": {"bool": {"filter": filters, "must_not": src.must_not()}}}
    kql = " and ".join([*src.kql_filters(), *([compiled.kql] if compiled.kql and compiled.kql != "*" else [])]) or "*"
    resp = await asyncio.wait_for(src.conn._send_logs(src.prefs.data_view_pattern, body, kql),  # noqa: SLF001
                                  timeout=READ_TIMEOUT_S)
    return list(src.conn._to_result(resp, src.prefs, kql, None, None).events)  # noqa: SLF001


def read_members_ring(opened: Opened, lead: Mapping[str, Any], window: Mapping[str, Any]) -> list[Any]:
    """An aggregate-only lead's members in a push source's ring (matched in Python)."""
    from ..connectors import filter_grammar as fg
    from .hunt_primitives import as_ms

    texts = _condition_texts(lead)
    if not texts:
        return []
    parsed = fg.parse(" AND ".join(texts))
    if not parsed.ok:
        return []
    from_ms, to_ms = as_ms(window.get("from")), as_ms(window.get("to"))
    ctx = fg.CompileContext(source_id=opened.source_id, source_name=opened.name, python_eval=True,
                            push_role="events", now_ms=int(to_ms or 0))
    out = []
    for ev in opened.ring:
        ts = int(getattr(ev, "timestamp_millis", 0) or 0)
        if from_ms is not None and to_ms is not None and not from_ms <= ts < to_ms:
            continue
        with contextlib.suppress(Exception):
            if fg.evaluate(parsed.ast, ctx, ev):
                out.append(ev)
    return out[:MEMBER_READ_SIZE]


async def reread_members(state: Any, ref: LeadRef, *, actor: str, purpose: str) -> tuple[list[Any], str]:
    """The lead's events, re-read: its references (one read per source), or, for an
    aggregate-only lead, its members by entity and pair in the report's window (one read per
    source the report read). Returns ``(events, the source named when none could be read)``."""
    from ..connectors.base import before_send_scope

    refs = [r for r in ref.lead.get("event_refs") or [] if isinstance(r, Mapping) and r.get("id")]
    scope = [s for s in ref.core.get("sources") or [] if isinstance(s, Mapping)]
    names = {str(s.get("source_id")): str(s.get("name") or s.get("source_id")) for s in scope}
    if refs:
        source_ids = list(dict.fromkeys(str(r.get("source_id")) for r in refs))
    else:
        source_ids = [str(s.get("source_id")) for s in scope if s.get("read")]
    events: list[Any] = []
    async with contextlib.AsyncExitStack() as stack:
        with before_send_scope(person_callback(state, actor=actor, lead_id=ref.lead_id, purpose=purpose)):
            for sid in source_ids:
                try:
                    opened = await open_source(state, stack, sid)
                except Exception:  # noqa: BLE001 - a source that cannot be opened is unavailable
                    opened = None
                if opened is None:
                    continue
                names[sid] = opened.name
                try:
                    if refs:
                        mine = [r for r in refs if str(r.get("source_id")) == sid]
                        found = await read_refs(opened, mine, state.execution_prefs if state.demo_active
                                                else state.prefs)
                        events.extend(found.values())
                    elif opened.mode == "ring":
                        events.extend(read_members_ring(opened, ref.lead, ref.core.get("window") or {}))
                    else:
                        events.extend(await read_members_native(opened, ref.lead, ref.core.get("window") or {},
                                                                state))
                except Exception as exc:  # noqa: BLE001 - one source degrades alone (#11)
                    logger.info("daily event review lead re-read of %s failed: %s", sid, type(exc).__name__)
    gone = ", ".join(names.get(s, s) for s in source_ids)[:200] or "its source"
    return events, gone


_ENTITY_TYPES = {"user": "user", "host": "host", "ip": "ip", "network": "ip", "domain": "domain", "hash": "file_hash"}


def case_entity(lead: Mapping[str, Any], events: Sequence[Any]) -> tuple[str, str]:
    """The case's entity: the lead's entity (a pair's user or host), else, for a rare value,
    the host most of its events name, then the user, then the address."""
    for item in (lead.get("entity"), lead.get("pair")):
        if isinstance(item, Mapping) and item.get("kind") in _ENTITY_TYPES and not item.get("value_truncated"):
            value = str(item.get("value") or "")
            if value:
                return _ENTITY_TYPES[str(item["kind"])], value
    for attr, kind in (("host", "host"), ("user", "user"), ("ip", "ip")):
        counts = Counter(str(getattr(ev, attr)) for ev in events if getattr(ev, attr, None))
        if counts:
            return kind, counts.most_common(1)[0][0]
    entity = lead.get("entity") or {}
    return "rule", str(entity.get("value") or lead.get("lead_key") or "hunt lead")[:200]


def cluster_for_lead(lead: Mapping[str, Any], events: Sequence[Any], prefs: Any) -> Any:
    """The cluster Promote registers: the case entity's cluster of ``events`` with Round 19's
    trigger reason, its signature on the source holding most of the events."""
    from ..constants import EntityType
    from ..engine.signatures import cluster_signature
    from .correlation import cluster_for_entity

    kind, value = case_entity(lead, events)
    etype = EntityType(kind)
    members = sorted({(getattr(ev, "index", ""), getattr(ev, "id", "")): ev for ev in events}.values(),
                     key=lambda ev: int(getattr(ev, "timestamp_millis", 0) or 0))
    cluster = cluster_for_entity(etype, value, list(members), prefs)
    counts = Counter(str(ev.source_id) for ev in members if getattr(ev, "source_id", None))
    if counts:
        major = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[0][0]
        if major != cluster.source_id:
            name = next((ev.source_name for ev in members if ev.source_id == major and ev.source_name), None)
            cluster = cluster.model_copy(update={
                "signature": cluster_signature(etype, value, source_id=major),
                "legacy_signature": cluster_signature(etype, value), "source_id": major,
                "source_name": name or cluster.source_name})
    return cluster


@dataclass
class Promotion:
    case: Any
    cluster: Any
    attached: bool
    policy_matched: bool
    #: The open case already had an owner other than the assignee asked for, who keeps it (BS-5).
    assignee_kept: bool = False


#: Process-local per-lead locks (BS-6): Promote and Investigate hold the lead's lock from the
#: lead row read and the already-promoted check to the row's update, so a second concurrent
#: call reads the first's case and answers ``409 hunt_lead_already_promoted``. Bounded like
#: the pipeline's case locks (a lock lives only while someone holds it).
_LEAD_LOCKS: weakref.WeakValueDictionary[str, asyncio.Lock] = weakref.WeakValueDictionary()


def lead_lock(lead_id: str) -> asyncio.Lock:
    """The shared lock of ``lead_id`` (created lazily; no ``await`` between the lookup and
    the insert, so one event loop never makes two)."""
    key = str(lead_id or "")
    lock = _LEAD_LOCKS.get(key)
    if lock is None:
        lock = asyncio.Lock()
        _LEAD_LOCKS[key] = lock
    return lock


def _holds_promotion(case: Any, lead_id: str) -> bool:
    return any(isinstance(e, dict) and e.get("event") == "hunt_promoted" and e.get("lead_id") == lead_id
               for e in getattr(case, "history", None) or [])


async def promote(state: Any, ref: LeadRef, *, actor: str, assignee: str, now: datetime | None = None) -> Promotion:
    """Make the lead a case (HUNT SPEC 5.4 steps 1 to 4). ``409 hunt_lead_events_gone`` only
    when none of its events can be read; ``409 hunt_lead_already_promoted`` when the open case
    for its events already records this lead's promotion (its row was not marked: the row is
    marked now and nothing is counted twice, BS-6). The caller holds :func:`lead_lock`."""
    from ..constants import SourceSurface
    from .signatures import find_open_case_for_cluster

    events, gone = await reread_members(state, ref, actor=actor, purpose="make a case")
    if not events:
        raise LeadError(409, "hunt_lead_events_gone", EVENTS_GONE.format(source=gone))
    prefs = state.prefs
    cluster = cluster_for_lead(ref.lead, events, prefs)
    stamp = iso(now or now_utc())
    holder = await find_open_case_for_cluster(state.cases, cluster)
    if holder is not None and _holds_promotion(holder, ref.lead_id):
        def remark(row: dict[str, Any]) -> None:
            row.update({"state": "promoted", "case_id": holder.case_id,
                        "case_number": str(holder.case_number or "") or None})

        with contextlib.suppress(HuntStoreUnavailable):
            publish_lead(await update_row(state.hunt_store, ref, remark))
        raise LeadError(409, "hunt_lead_already_promoted",
                        ALREADY_PROMOTED.format(number=str(holder.case_number or holder.case_id)))
    entries = [
        {"ts": stamp, "event": "assigned", "assignee": assignee, "analyst": actor, "by": actor, "to": assignee},
        {"ts": stamp, "event": "hunt_promoted", "run_id": ref.run_id, "lead_key": ref.lead_key,
         "lead_id": ref.lead_id, "methods": ref.methods[:6], "reviewed_date": ref.reviewed_date, "by": actor},
    ]
    case, attached, policy = await state.pipeline.register_held_candidate(
        cluster, SourceSurface.INVESTIGATE, prefs, assignee=assignee, actor=actor, history_entries=entries)

    def mark(row: dict[str, Any]) -> None:
        row.update({"state": "promoted", "case_id": case.case_id, "case_number": str(case.case_number or "") or None,
                    "promoted_by": actor or None, "promoted_at": stamp})

    with contextlib.suppress(HuntStoreUnavailable):
        publish_lead(await update_row(state.hunt_store, ref, mark))
    await apply_counters(state.hunt_store, ref.reviewed_date, ref.methods, {C_PROMOTED: 1})
    owner = str(getattr(case, "assignee", "") or "").strip()
    kept = bool(owner) and owner.lower() != str(assignee or "").strip().lower()
    return Promotion(case=case, cluster=cluster, attached=attached, policy_matched=policy, assignee_kept=kept)


async def promoted_case(state: Any, ref: LeadRef) -> Any:
    """The open case the lead was promoted to, or ``None``."""
    from ..constants import OPEN_CASE_STATUSES

    case_id = ref.current.get("case_id")
    if not case_id:
        return None
    try:
        case = await state.cases.get(str(case_id))
    except Exception:  # noqa: BLE001 - an unreadable case reads as not promoted
        return None
    status = str(getattr(getattr(case, "status", None), "value", getattr(case, "status", "")) or "")
    return case if case is not None and status in OPEN_CASE_STATUSES else None


# --------------------------------------------------------------------------- #
# Assignees
# --------------------------------------------------------------------------- #
async def assignee_can_hold(state: Any, username: str) -> bool | None:
    """Whether ``username`` is an active account that can read cases: ``True``, ``False``, or
    ``None`` when the users could not be read. Always ``True`` with sign-in off."""
    auth = getattr(state, "auth", None)
    if auth is None or not getattr(auth, "is_enabled", False):
        return True
    name = str(username or "").strip().lower()
    if not name:
        return False
    from ..constants import CUSTOM_ROLES_KEY, CUSTOM_ROLES_NS, USERS_KEY, USERS_NS
    from ..models import CustomRole, User

    getter = getattr(state.kv, "get_strict", None) or state.kv.get
    try:
        users_doc = await getter(USERS_NS, USERS_KEY)
        roles_doc = await getter(CUSTOM_ROLES_NS, CUSTOM_ROLES_KEY)
        users = [User.model_validate(row) for row in (users_doc or {}).get("entries", [])]
        raw_roles = (((roles_doc or {}) if isinstance(roles_doc, dict) else {}).get("roles", {}) or {}).get(
            "default", [])
        stored = [CustomRole.model_validate(row) for row in raw_roles or []]
    except Exception:  # noqa: BLE001
        return None
    user = next((u for u in users if u.username.strip().lower() == name), None)
    if user is None:
        admin = str(getattr(getattr(state, "secrets", None), "auth_admin_username", "") or "").lower()
        return name == admin and bool(admin)
    if not user.active:
        return False
    rbac = getattr(getattr(state, "prefs", None), "rbac", None)
    if not bool(getattr(rbac, "enabled", False)):
        return True
    from ..rbac.policy import can_for_roles, resolve_matrix

    existing = list(getattr(rbac, "custom_roles", []) or [])
    seen = {str((r.get("name") if isinstance(r, dict) else "") or "").lower() for r in existing}
    merged = existing + [r.model_dump(mode="json") for r in stored if r.name.lower() not in seen]
    matrix = resolve_matrix(rbac.model_copy(update={"custom_roles": merged}))
    role = str(getattr(user.role, "value", user.role))
    assigned = [str(v).strip() for v in ((user.prefs or {}).get("custom_roles") or []) if str(v).strip()]
    return bool(can_for_roles(role, assigned, "cases", "read", matrix=matrix))


__all__ = [
    "ALREADY_PROMOTED", "ASSIGNEE_INVALID", "C_INVESTIGATED", "C_PROMOTED", "EVENTS_GONE", "INVESTIGATE_SENTENCE",
    "LeadError", "LeadRef", "Opened", "POLICY_SENTENCE", "Promotion", "add_suppression", "apply_counters",
    "assignee_can_hold", "case_entity", "cluster_for_lead", "families", "find_lead", "fold_metrics", "grade_deltas",
    "grade_lead", "lead_lock", "lead_range", "method_family", "list_leads", "list_suppressions", "open_source", "overlay_states", "promote",
    "promoted_case", "read_metrics", "read_refs", "remove_suppression", "reread_members", "row_from_lead",
    "served_row", "split_lead_id", "update_row", "withhold_metrics_cost",
]

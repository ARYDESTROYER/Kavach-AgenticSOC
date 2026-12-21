"""One run of the daily event review (Round 20, HUNT SPEC 5.2, REV-02, HUNT-D7, HUNT-D25,
HUNT-D30, HUNT-D36, HUNT-D43).

:func:`start_manual` is Run now (``POST /api/hunts/runs``): audit first, then one strict-CAS
write of the schedule document that takes a manual run from today's allowance and sets
``active_run``, then the ``hunt_run`` job; when the job cannot be created both are undone.

:func:`run_job` is the job's handler (``engine/jobs.py`` ``_hunt_run``). It keeps the item
journal (one item per method and ``finalize``, so a restart resumes the remaining methods
and fails closed the one that was running) and finishes the job itself with the report's
state (HUNT-D43). The report is two documents written as the run goes (HUNT-D25, HUNT-D41).
Once finalize has saved the finished report (marked by its private ``_final`` key) a resumed
job never computes it again: it finishes the steps after the save, each applied once
(:func:`_finish_steps`), and ends the job with the report's own state. A run that stopped
(``_end``) saves its failed report the same way, marked ``ended``: a job resumed after a
restart runs no more methods and ends with the status and code the stop recorded.

Reads (HUNT-D7, HUNT-D15): one primitive call against one source is one read, made through
``engine/hunt_reader.py`` inside LOGS' ``read_scope`` under the ``review`` class, with a
deadline of ``read_deadline_seconds``. The review's ``before_send`` callback writes one
``ES_QUERY`` row strictly before each read's first request (#2); a read whose row cannot be
written is not sent. ``max_reads_per_run`` is never passed: a method whose reads do not fit
what is left reads "Not run: read limit". Three consecutive failed reads on a source open its
breaker.

Nothing here calls a model or writes a case (#3, #6): lead triage (slot 7, off by default) is
``engine/hunt_triage.py``, which calls the investigator through its own gateway on the ``hunt``
ledger surface and writes only a lead's ``ai_note``. Every value read from a log is data (#9):
sentences are built in code.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import secrets
import time
from collections.abc import Callable, Mapping, Sequence
from contextvars import ContextVar
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

from ..config import configured_hunting_sources
from ..connectors.base import AuditWriteFailed
from ..constants import HUNT_ACTOR, HUNT_LEDGER_SURFACE, READ_CLASS_REVIEW, ActionType, JobStatus
from ..stores.hunts import (
    APPLIED_RUNS,
    INDEX_KEY,
    LEAD_INDEX_KEY,
    SCHEDULE_KEY,
    SUPPRESSIONS_KEY,
    HuntStoreUnavailable,
    applied_runs,
    day_number,
    day_text,
    leads_key,
    metrics_key,
)
from . import hunt_plan
from . import hunt_primitives as hp
from . import hunt_review as rv
from . import hunt_scoring as sc
from .hunt_jobs import FINALIZE, SLOT_ITEMS, HuntRunParams, JobNotCreated
from .hunt_reader import ReadOptions, ReadResult, read_native, read_ring

logger = logging.getLogger("tlsoc.engine.hunt_run")

#: The slot number and method name of each item (HUNT SPEC 4.8.2).
SLOT_NUMBER: dict[str, int] = {"indicators": 1, "first_seen": 2, "rare": 3, "random": 4, "library_1": 5,
                               "library_2": 6, "lead_triage": 7}
SLOT_METHOD: dict[str, str] = {"indicators": "Indicator sweep", "first_seen": "First-seen pairs",
                               "rare": "Rare values", "random": "Random review", "library_1": "Library hunt",
                               "library_2": "Library hunt", "lead_triage": "Lead triage"}
#: The ABLE hypothesis of each fixed slot (HUNT SPEC 4.12.5b).
HYPOTHESES: dict[str, dict[str, str]] = {
    "indicators": {"actor": "A known adversary or a confirmed incident.",
                   "behavior": "Activity of a known indicator.", "location": "Every reviewed source.",
                   "evidence": "An indicator in any role field."},
    "first_seen": {"actor": "An account doing something new.",
                   "behavior": "A pair absent from the last {n} days.", "location": "Sign-ins and hosts.",
                   "evidence": "Authentication and host events."},
    "rare": {"actor": "A single host or user.", "behavior": "A value almost no other host has.",
             "location": "The rotating field.", "evidence": "The field's values in the window and the history."},
    "random": {"actor": "Anyone.", "behavior": "A sampled event that scores as unusual.",
               "location": "Every stratum.", "evidence": "The seeded sample and its scores."},
}
#: Slot 3's rotating field, one per reviewed date (HUNT SPEC 4.12.5b).
RARE_FIELDS: tuple[str, ...] = ("process.name", "dns.question.name", "url.domain", "user_agent.original",
                                "event.action")
#: Slot 2's two pair kinds (HUNT-D10): ``(kind, pair, pair_range, where)``.
FIRST_SEEN_KINDS: tuple[tuple[str, tuple[str, str], str, str], ...] = (
    ("signin", ("user.name", "source.ip"), "network",
     "event.category:authentication AND event.outcome:success"),
    ("host", ("user.name", "host.name"), "exact", "NOT event.outcome:failure"),
)
RING_QUERY_TEXT = "(in-memory ring: the newest events of the window)"
QUERY_TEXT_CHARS = 4_000
REPORT_QUERY_CHARS = 2_048
BREAKER_FAILURES = 3
AUDIT_FAILURES = 3
CASE_LOOKBACK_DAYS = 30
MAX_CASE_INDICATORS = 100
CASE_SCAN = 500
HOUR_MS = 3_600_000
RUNNING = "A daily event review is running. Wait for it to finish."
EXHAUSTED = "You have used today's {n} manual runs."
#: The same refusal when the plan allows one manual run a day (DOC-6).
EXHAUSTED_ONE = "You have used today's manual run."
#: Manual runs a day set to 0: nobody has used anything, Run now is simply off (DOC-6).
MANUAL_OFF = "Run now is off: Manual runs a day is set to 0."
#: Added to a refusal while the schedule is on.
SCHEDULED_STILL = "The scheduled run still runs at {time} ({zone})."
EXHAUSTED_ON = EXHAUSTED + " " + SCHEDULED_STILL
NO_SOURCES = "Choose at least one source that holds event logs."
STORE_DOWN = "The daily event review's store cannot be read right now. Try again in a minute."


#: Set while the Demo computes its reports (``engine/demo_hunts.py``): no ``hunt.run`` frame,
#: no notice and no Standup cache drop reaches the real Console, Inbox or channels.
QUIET: ContextVar[bool] = ContextVar("hunt_run_quiet", default=False)

#: The canary harness's fixed rotation (``engine/hunt_eval/canaries.RotationOverride``: slot
#: 3's field and slots 5 and 6's hunts). Production never sets it (HUNT SPEC 4.12.2).
ROTATION_OVERRIDE: ContextVar[Any] = ContextVar("hunt_rotation_override", default=None)


@contextlib.contextmanager
def rotation_override(rotation: Any) -> Any:
    """Run the review inside the block with a fixed rotation (the canary harness and the
    Demo's seven reports only)."""
    token = ROTATION_OVERRIDE.set(rotation)
    try:
        yield rotation
    finally:
        # A run the loop dropped at shutdown is closed in another context.
        with contextlib.suppress(ValueError):
            ROTATION_OVERRIDE.reset(token)


class ManualRunRefused(Exception):
    """A Run now refusal: ``status``, ``code`` and the sentence (HUNT SPEC 4.6)."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


class _Superseded(Exception):
    """The schedule no longer names this run (a newer run, or a factory reset)."""


class _TurnedOff(Exception):
    """A scheduled run whose schedule was turned off, paused or re-enabled (a new generation)
    after its claim: it reads nothing more and ends ``failed (cancelled)`` (HUNT-D4)."""


class _TimeLimit(Exception):
    """The run reached ``max_minutes_per_run``."""


class _StoreDown(Exception):
    """The report or the audit log could not be written."""


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _ms(text: str) -> int:
    return int(datetime.fromisoformat(str(text).replace("Z", "+00:00")).timestamp() * 1000)


# --------------------------------------------------------------------------- #
# Run now (HUNT-D30)
# --------------------------------------------------------------------------- #
def exhausted_sentence(limit: int, fire: Any = None) -> str:
    """The ``429 hunt_runs_exhausted`` sentence for a plan allowing ``limit`` manual runs a
    day: no count when the limit is 0 (Run now is off) or 1, and the scheduled run's time
    when the schedule is on (``fire``, a ``HuntNextFire``)."""
    if limit <= 0:
        head = MANUAL_OFF
    elif limit == 1:
        head = EXHAUSTED_ONE
    else:
        head = EXHAUSTED.format(n=limit)
    if fire is None:
        return head
    return head + " " + SCHEDULED_STILL.format(time=fire.local[-5:], zone=fire.zone)


async def start_manual(state: Any, *, actor: str, generation: str, context: Any, now: datetime) -> tuple[str, str]:
    """Run now: ``(run_id, job_id)``. Raises :class:`ManualRunRefused`."""
    from ..audit.write import audited_write
    from . import hunt_schedule as sched
    from .hunt_jobs import submit_manual

    prefs = state.prefs
    plan = prefs.hunting
    store = state.hunt_store
    if not configured_hunting_sources(prefs):
        # No source, or none of its sources is still configured (OPS-1).
        raise ManualRunRefused(422, "hunt_no_sources", NO_SOURCES)
    readable = [sid for sid in plan.sources if hunt_plan.static_readiness(prefs, sid)[0]]
    reads = hunt_plan.compute(plan, max(1, len(readable)))
    if not reads.fits:
        raise ManualRunRefused(422, "hunt_plan_over_cap", hunt_plan.over_cap_sentence(reads))
    start, end, reviewed = sched.manual_window(prefs, now)
    _tz, zone_name = sched.schedule_zone(prefs)
    run_id = sched.new_run_id()
    limit = int(plan.max_manual_runs_per_day)

    def refusal(doc: Mapping[str, Any]) -> ManualRunRefused | None:
        if doc.get("active_run"):
            return ManualRunRefused(409, "hunt_running", RUNNING)
        if sched.manual_runs_today(doc, now) >= limit:
            fire = sched.next_fire(prefs, now=now, enabled_at=sched.parse_iso(doc.get("enabled_at")),
                                   recorded=sched.recorded_dates(doc)) if doc.get("state") == "on" else None
            return ManualRunRefused(429, "hunt_runs_exhausted", exhausted_sentence(limit, fire))
        return None

    async def precheck() -> None:
        try:
            doc = sched.with_defaults(await store.read(SCHEDULE_KEY))
        except HuntStoreUnavailable as exc:
            raise ManualRunRefused(503, "hunt_store_unavailable", STORE_DOWN) from exc
        refused = refusal(doc)
        if refused is not None:
            raise refused

    active = {"run_id": run_id, "job_id": None, "kind": "manual", "reviewed_date": reviewed.isoformat(),
              "started_at": sched.iso(now), "slot": 0, "of": 0, "fire_date": None, "window_from": sched.iso(start),
              "window_to": sched.iso(end), "zone": zone_name, "actor": actor}

    async def write() -> str:
        raised: dict[str, ManualRunRefused] = {}
        held = {"generation": 0}

        def take(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
            doc = sched.with_defaults(payload)
            refused = refusal(doc)
            if refused is not None:
                raised["value"] = refused
                return doc
            raised.pop("value", None)
            day = now.astimezone(timezone.utc).date().isoformat()
            counter = doc.get("manual_runs") if isinstance(doc.get("manual_runs"), dict) else {}
            count = int(counter.get("count") or 0) if counter.get("day") == day else 0
            doc["manual_runs"] = {"day": day, "count": count + 1}
            doc["active_run"] = dict(active)
            if not doc.get("salt"):
                doc["salt"] = sched.new_salt()
            held["generation"] = int(doc.get("generation") or 0)
            return doc

        try:
            await store.mutate(SCHEDULE_KEY, take)
        except HuntStoreUnavailable as exc:
            raise ManualRunRefused(503, "hunt_store_unavailable", STORE_DOWN) from exc
        if "value" in raised:
            raise raised["value"]
        try:
            job = await submit_manual(state, actor=actor, generation=generation, run_id=run_id,
                                      reviewed_date=reviewed.isoformat(), window_from=sched.iso(start),
                                      window_to=sched.iso(end), zone=zone_name,
                                      schedule_generation=held["generation"])
        except JobNotCreated as exc:
            await _refund(store, run_id, now)
            raise ManualRunRefused(503, "hunt_store_unavailable", STORE_DOWN) from exc

        def note(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
            doc = sched.with_defaults(payload)
            current = doc.get("active_run")
            if isinstance(current, dict) and current.get("run_id") == run_id:
                current["job_id"] = job.job_id
            return doc

        try:
            await store.mutate(SCHEDULE_KEY, note)
        except HuntStoreUnavailable:
            # The job exists; the loop's repair finds it by its run id next tick.
            logger.warning("daily event review manual run %s: job id not noted yet", run_id)
        return str(job.job_id)

    job_id = await audited_write(
        state, sink="control", action="hunt.run_requested", target={"type": "hunt", "id": run_id},
        expected_revision=None, changes=None, write=write, action_type=ActionType.SCAN, actor=actor or "",
        surface="hunts", context=context, precheck=precheck,
        result_summary=f"asked for a daily event review of the last 24 hours ({reviewed.isoformat()})",
        tool_input={"run_id": run_id, "window_from": sched.iso(start), "window_to": sched.iso(end),
                    "zone": zone_name},
    )
    _publish_run(state, {"run_id": run_id, "state": "running", "kind": "manual", "slot": 0})
    return run_id, job_id


async def _refund(store: Any, run_id: str, now: datetime) -> None:
    """Undo a manual run whose job could not be created (HUNT-D30, HUNT-D35)."""
    from . import hunt_schedule as sched

    def undo(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc = sched.with_defaults(payload)
        current = doc.get("active_run")
        if isinstance(current, dict) and current.get("run_id") == run_id:
            doc["active_run"] = None
            counter = doc.get("manual_runs") if isinstance(doc.get("manual_runs"), dict) else {}
            day = now.astimezone(timezone.utc).date().isoformat()
            if counter.get("day") == day and int(counter.get("count") or 0) > 0:
                doc["manual_runs"] = {"day": day, "count": int(counter["count"]) - 1}
        return doc

    with contextlib.suppress(HuntStoreUnavailable):
        await store.mutate(SCHEDULE_KEY, undo)


def _publish_run(state: Any, payload: Mapping[str, Any]) -> None:
    """A ``hunt.run`` frame on the ``hunts`` topic (ids, enums and counts only, 4.9.1)."""
    if QUIET.get():
        return
    try:
        from ..realtime import HUNT_RUN_EVENT, HUNTS_TOPIC, get_event_bus

        get_event_bus().publish(HUNTS_TOPIC, HUNT_RUN_EVENT, dict(payload))
    except Exception:  # noqa: BLE001 - a frame is never required
        pass


# --------------------------------------------------------------------------- #
# The run's state
# --------------------------------------------------------------------------- #
@dataclass
class SlotState:
    """What one slot did, for its report entry and its ``hunt.slot_finished`` row."""

    item: str
    slot: int
    method: str
    hunt_id: str | None = None
    hypothesis: dict[str, str] = field(default_factory=dict)
    outcome: str = "not_run"
    not_run_reason: str | None = None
    reserved: int = 0
    reads: int = 0
    cut_reads: int = 0
    window_cut: bool = False
    history_cut: bool = False
    failures: dict[str, str] = field(default_factory=dict)
    sources_read: list[str] = field(default_factory=list)
    missing: dict[str, list[str]] = field(default_factory=dict)
    findings: list[sc.Finding] = field(default_factory=list)
    queries: list[dict[str, Any]] = field(default_factory=list)
    read_log: list[dict[str, Any]] = field(default_factory=list)
    started: float = field(default_factory=time.monotonic)
    seconds: float = 0.0

    @property
    def basis(self) -> str:
        return "at_least" if (self.window_cut or self.history_cut or self.cut_reads) else "exact"

    def entry(self) -> dict[str, Any]:
        return {
            "slot": self.slot, "method": self.method[:80], "hunt_id": self.hunt_id,
            "hypothesis": dict(self.hypothesis), "outcome": self.outcome, "not_run_reason": self.not_run_reason,
            "missing_fields": [{"source_id": sid, "fields": fields[:8]} for sid, fields in self.missing.items()][:8],
            "reads": self.reads, "reads_reserved": self.reserved, "leads": len(self.findings), "basis": self.basis,
            "cut_reads": self.cut_reads, "seconds": round(self.seconds, 2), "sources_read": self.sources_read[:8],
            "sources_failed": [{"source_id": sid, "code": code[:64]} for sid, code in self.failures.items()][:8],
        }


@dataclass
class Run:
    """One run: its job, plan, sources, budget and what it found so far."""

    state: Any
    runner: Any
    job: Any
    token: str
    params: HuntRunParams
    plan: Any
    store: Any
    principal: str
    salt: str
    started_at: datetime
    window_from_ms: int
    window_to_ms: int
    zone: Any
    zone_name: str
    sources: list[Any] = field(default_factory=list)
    reads_cap: int = 60
    reads_used: int = 0
    by_slot: dict[str, int] = field(default_factory=dict)
    by_source: dict[str, int] = field(default_factory=dict)
    breaker: dict[str, int] = field(default_factory=dict)
    open_breakers: set[str] = field(default_factory=set)
    audit_failures: int = 0
    indicators: list[tuple[str, str, str]] = field(default_factory=list)
    case_labels: dict[tuple[str, str], str] = field(default_factory=dict)
    top_technique: str | None = None
    window_totals: dict[str, int] = field(default_factory=dict)
    core: dict[str, Any] = field(default_factory=dict)
    detail: dict[str, Any] = field(default_factory=dict)
    flags: list[str] = field(default_factory=list)
    #: The stored report is the finished one finalize saved (its core holds ``_final``).
    finalized: bool = False

    @property
    def run_id(self) -> str:
        return self.params.run_id

    @property
    def readable(self) -> list[Any]:
        return [s for s in self.sources if s.ready]

    @property
    def seed(self) -> str:
        if self.params.kind == "manual":
            return rv.run_seed(self.salt, run_id=self.run_id)
        return rv.run_seed(self.salt, generation=self.params.generation, reviewed_date=self.params.reviewed_date)

    def source_seed(self, source_id: str) -> int:
        if self.params.kind == "manual":
            return rv.review_seed(self.salt, source_id=source_id, run_id=self.run_id)
        return rv.review_seed(self.salt, source_id=source_id, generation=self.params.generation,
                              reviewed_date=self.params.reviewed_date)

    def flag(self, name: str) -> None:
        if name not in self.flags:
            self.flags.append(name)

    def check_time(self) -> None:
        limit = timedelta(minutes=int(self.plan.max_minutes_per_run))
        if datetime.now(timezone.utc) - self.started_at > limit:
            raise _TimeLimit()

    def left(self) -> int:
        return max(0, self.reads_cap - self.reads_used)

    def scope(self, src: Any, *, extra: Sequence[dict[str, Any]] = (), lookback_ms: int = 0) -> hp.Scope:
        time_field = getattr(src.prefs, "time_field", None) or "@timestamp"
        return hp.Scope(from_ms=self.window_from_ms - lookback_ms, to_ms=self.window_to_ms, time_field=time_field,
                        filters=tuple([*src.base_filters(), *extra]), must_not=tuple(src.must_not()),
                        kind_split=src.kind_split(), feed_of=src.feed_of, source_id=src.source_id)

    def ring_scope(self, src: Any, *, where: Any = None, first: Any = None, then: Any = None) -> hp.RingScope:
        def keep(ev: hp.HeldEvent) -> bool:
            # Declared event records only, alert documents left out (HUNT-D3).
            if str(sc.text_of(sc.dotted(ev.source, "event.kind")) or "").lower() in ("alert", "signal"):
                return False
            return where is None or bool(where(ev))

        return hp.RingScope(from_ms=self.window_from_ms, to_ms=self.window_to_ms, where=keep, first=first,
                            then=then, source_id=src.source_id)

    # -- the review's pre-send callback (HUNT SPEC 4.7 "Review reads") ------- #
    def callback(self, extra: Mapping[str, Any] | None = None) -> Any:
        """``extra`` joins each row's ``tool_input`` (lead triage's member re-read names its
        lead, ``engine/hunt_triage.py``)."""
        audit = self.state.control_audit
        run_id = self.run_id
        principal = self.principal
        added = dict(extra or {})

        async def before_send(source_id: str | None, record: dict[str, Any], query: str | None,
                              language: str) -> None:
            read_id = f"h-{secrets.token_hex(6)}"
            ring = str(language) == "ring"
            text = RING_QUERY_TEXT if ring else (record.get("first_body") or query or "")
            tool_input = {
                "read_id": read_id, "slot": record.get("slot"), "method": record.get("method"),
                "primitive": record.get("primitive"), "window": record.get("window"),
                "phases": record.get("phases"), "request_budget": record.get("request_budget"),
                "kql": (str(record.get("kql"))[:2_000] if record.get("kql") else None), "record_kind": "event",
                "on_behalf_of": principal, "status": "sent", "read_class": READ_CLASS_REVIEW, **added,
            }
            name = str(record.get("source_name") or source_id or "a source")[:120]
            try:
                await audit.record_strict(
                    action_type=ActionType.ES_QUERY, surface=HUNT_LEDGER_SURFACE, actor=HUNT_ACTOR,
                    actor_type="service", source_id=str(source_id) if source_id else None,
                    query_text=str(text)[:QUERY_TEXT_CHARS] if text else None, tool_name="daily_event_review",
                    tool_input=tool_input, outcome="unknown", run_id=run_id,
                    target={"type": "hunt", "id": run_id},
                    result_summary=f"daily event review read sent to {name}"[:300],
                )
            except Exception as exc:  # noqa: BLE001 - nothing is sent without its row
                logger.error("daily event review pre-send audit write failed: %s", type(exc).__name__)
                record["status"] = "audit_failed"
                raise AuditWriteFailed(AuditWriteFailed.sentence) from exc
            record["read_id"] = read_id

        return before_send

    async def read(self, slot: SlotState, src: Any, primitive: hp.Primitive, *, scope: Any = None,
                   kql: str | None = None, lookback_ms: int = 0, ring_fields: Sequence[str] = (),
                   grammar: str | None = None) -> ReadResult | None:
        """One read of ``primitive`` on ``src``: ``None`` when it was not sent (the read
        limit, an open breaker). Counts it, keeps its log and its source's breaker."""
        self.check_time()
        if src.source_id in self.open_breakers:
            slot.failures.setdefault(src.source_id, "breaker")
            return None
        if self.reads_used >= self.reads_cap:
            slot.cut_reads += 1
            self.flag("read_limit")
            return None
        self.reads_used += 1
        slot.reads += 1
        self.by_slot[str(slot.slot)] = self.by_slot.get(str(slot.slot), 0) + 1
        self.by_source[src.source_id] = self.by_source.get(src.source_id, 0) + 1
        deadline_s = float(self.plan.read_deadline_seconds)
        record = {"slot": slot.slot, "method": slot.hunt_id or slot.item, "source_name": src.name,
                  "window": f"{hp.iso_ms(self.window_from_ms)}/{hp.iso_ms(self.window_to_ms)}"}
        opts = ReadOptions(read_class=READ_CLASS_REVIEW, deadline=time.monotonic() + deadline_s,
                           reserve_s=deadline_s / 2 + 1.0, before_send=self.callback(), record=record, kql=kql)
        try:
            if src.mode == "native":
                result = await read_native(src.conn, src.prefs.data_view_pattern, primitive,
                                           scope if scope is not None else self.scope(src),
                                           source_id=src.source_id, source_name=src.name, opts=opts)
            elif src.ring_reader is None:
                result = ReadResult(src.source_id, src.name, "ring", status="not_searchable",
                                    reason="Not read: this push source holds no events here.")
            else:
                result = await read_ring(src.ring_reader, primitive,
                                         scope if scope is not None else self.ring_scope(src),
                                         source_id=src.source_id, source_name=src.name, opts=opts,
                                         lookback_ms=lookback_ms, fields=ring_fields)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001 - one source degrades alone (#11)
            logger.warning("daily event review read of %s failed: %s", src.source_id, type(exc).__name__)
            result = ReadResult(src.source_id, src.name, src.mode, status="error",
                                reason="Not read: the source did not answer.")
        self._account(slot, src, primitive, result, grammar=grammar)
        return result

    def _account(self, slot: SlotState, src: Any, primitive: hp.Primitive, result: ReadResult, *,
                 grammar: str | None) -> None:
        status = result.status
        if status == "audit_failed":
            self.audit_failures += 1
            slot.failures[src.source_id] = "audit_failed"
            if self.audit_failures >= AUDIT_FAILURES:
                raise _StoreDown("the audit log could not be written")
        else:
            self.audit_failures = 0
        if status in ("error", "timeout", "busy"):
            self.breaker[src.source_id] = self.breaker.get(src.source_id, 0) + 1
            slot.failures[src.source_id] = {"busy": "busy", "timeout": "timeout"}.get(status, "error")
            if self.breaker[src.source_id] >= BREAKER_FAILURES:
                self.open_breakers.add(src.source_id)
        elif status == "ok":
            self.breaker[src.source_id] = 0
            if src.source_id not in slot.sources_read:
                slot.sources_read.append(src.source_id)
            res = result.result
            if res is not None:
                slot.window_cut = slot.window_cut or res.window_cut or res.capped
                slot.history_cut = slot.history_cut or res.history_cut
                if res.cut:
                    slot.cut_reads += 1
                if res.window_total is not None and primitive.name in ("sweep", "first_seen", "rare", "sample"):
                    self.window_totals[src.source_id] = max(self.window_totals.get(src.source_id, 0),
                                                            int(res.window_total))
        if result.read_id:
            slot.read_log.append({"read_id": result.read_id, "source_id": src.source_id, "primitive": primitive.name,
                                  "status": status, "requests": result.requests,
                                  "request_hashes": list(result.request_hashes)[:12],
                                  "basis": result.result.basis if result.result is not None else None,
                                  "seconds": round(result.seconds, 3)})
        held = next((q for q in slot.queries if q["source_id"] == src.source_id), None)
        if held is None:
            text = RING_QUERY_TEXT if src.mode == "ring" else str(result.record.get("first_body") or "")
            held = {"slot": slot.slot, "source_id": src.source_id, "language": "ring" if src.mode == "ring" else "dsl",
                    "text": text[:REPORT_QUERY_CHARS], "truncated": len(text) > REPORT_QUERY_CHARS,
                    "grammar": (grammar or None), "first_read_id": result.read_id, "read_ids": [], "reads": 0}
            slot.queries.append(held)
        held["reads"] += 1
        if result.read_id and len(held["read_ids"]) < 16:
            held["read_ids"].append(result.read_id)
        if not held.get("first_read_id") and result.read_id:
            held["first_read_id"] = result.read_id


# --------------------------------------------------------------------------- #
# Indicators and case labels (HUNT-D40)
# --------------------------------------------------------------------------- #
_CASE_KINDS: dict[str, str] = {"ip": "ip", "user": "user", "host": "host", "domain": "domain", "file_hash": "hash"}


async def _case_context(run: Run, now: datetime) -> None:
    """The watchlist and the external indicators of cases a person classified true positive
    in the last 30 days (newest first, at most 100), the case labels of entities, and the
    most common technique of the last 7 days of cases (the library rotation)."""
    from ..constants import TERMINAL_CASE_STATUSES
    from .analyst_outcomes import analyst_confirmed_outcome

    out: list[tuple[str, str, str]] = []
    for entry in run.plan.watchlist:
        out.append((str(entry.kind), str(entry.value), "It matches a watchlist value."))
    cases_store = getattr(run.state, "real_cases", None) or getattr(run.state, "cases", None)
    cases: list[Any] = []
    if cases_store is not None:
        try:
            cases, _total = await cases_store.list(limit=CASE_SCAN, sort_field="updated_at", sort_order="desc")
        except Exception:  # noqa: BLE001 - the sweep goes on with the watchlist alone
            try:
                cases, _total = await cases_store.list(limit=CASE_SCAN)
            except Exception:  # noqa: BLE001
                cases = []
    since = now - timedelta(days=CASE_LOOKBACK_DAYS)
    week = now - timedelta(days=7)
    techniques: dict[str, int] = {}
    external = 0
    for case in cases:
        ent = getattr(case, "entity", None)
        etype = str(getattr(getattr(ent, "type", None), "value", getattr(ent, "type", "")) or "")
        value = str(getattr(ent, "value", "") or "")
        kind = _CASE_KINDS.get(etype)
        status = str(getattr(getattr(case, "status", None), "value", getattr(case, "status", "")) or "")
        number = str(getattr(case, "case_number", "") or getattr(case, "case_id", ""))[:40]
        updated = _parse(getattr(case, "updated_at", None))
        created = _parse(getattr(case, "created_at", None))
        if created is not None and created >= week:
            for t in getattr(case, "mitre", None) or []:
                techniques[str(t)] = techniques.get(str(t), 0) + 1
        if kind is None or not value:
            continue
        if status not in TERMINAL_CASE_STATUSES:
            run.case_labels.setdefault((kind, value), "Entity has an open case")
            continue
        if updated is None or updated < since:
            continue
        try:
            outcome, _source = analyst_confirmed_outcome(case)
        except Exception:  # noqa: BLE001
            outcome = None
        if outcome != "true_positive":
            continue
        internal = kind in ("user", "host") or (kind == "ip" and sc.is_internal(value))
        if internal:
            run.case_labels.setdefault((kind, value), f"Entity had case {number}"[:120])
            continue
        if external < MAX_CASE_INDICATORS:
            out.append((kind, value, f"It matches an indicator of case {number}."[:120]))
            external += 1
    seen: set[tuple[str, str]] = set()
    run.indicators = []
    for kind, value, sentence in out:
        key = (kind, value.strip().lower())
        if key in seen or not value.strip():
            continue
        seen.add(key)
        run.indicators.append((kind, value.strip(), sentence))
    if techniques:
        run.top_technique = sorted(techniques.items(), key=lambda kv: (-kv[1], kv[0]))[0][0]


def _parse(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def indicator_groups(indicators: Sequence[tuple[str, str, str]]) -> dict[str, list[tuple[str, str, str]]]:
    """The indicators by kind group (users and hosts only from the watchlist)."""
    out: dict[str, list[tuple[str, str, str]]] = {}
    for kind, value, sentence in indicators:
        for group, kinds in hunt_plan.INDICATOR_GROUPS.items():
            if kind in kinds:
                out.setdefault(group, []).append((kind, value, sentence))
    return {g: out[g] for g in hunt_plan.INDICATOR_GROUPS if g in out}


# --------------------------------------------------------------------------- #
# Compiling a slot's conditions per source (the grammar seam, HUNT-D27)
# --------------------------------------------------------------------------- #
@dataclass
class Compiled:
    clauses: dict[str, dict[str, Any] | None] = field(default_factory=dict)
    kql: str | None = None
    matchers: dict[str, Any] = field(default_factory=dict)
    grammar: str = ""
    nothing: str | None = None


async def compile_for(run: Run, src: Any, texts: Mapping[str, str]) -> Compiled:
    """``texts`` (``where``, ``first``, ``then``) checked and compiled for one source."""
    from ..connectors import filter_grammar as fg
    from .hunt_grammar import check_conditions
    from .hunt_targets import compile_context, entity_clauses

    out = Compiled()
    checked = check_conditions(texts, [src.info()], run.window_to_ms)
    if isinstance(checked, str):
        out.nothing = checked
        return out
    out.grammar = checked.text()
    filters = checked.items()
    if src.mode == "native":
        matches = [m for _k, f in filters for m in f.entity_matches()]
        ctx = compile_context(src, await entity_clauses(src, matches), run.window_to_ms)
        kqls = list(src.kql_filters())
        for key, f in filters:
            compiled = f.compile(ctx)
            if compiled.matches_nothing:
                out.nothing = compiled.skipped_reason or fg.NOTHING_REASON
                return out
            out.clauses[key] = compiled.clause
            if key == "where" and compiled.kql and compiled.kql != "*":
                kqls.append(compiled.kql)
        out.kql = " and ".join(f"({k})" if " or " in k else k for k in kqls) or "*"
    else:
        ring_ctx = compile_context(src, {}, run.window_to_ms)
        for key, f in filters:
            out.matchers[key] = (lambda ev, f=f: f.matches(ring_ctx, ev))
    return out


def _families(src: Any, fields: Sequence[str]) -> dict[str, str | None]:
    caps = src.caps if src.mode == "native" else None
    out: dict[str, str | None] = {}
    for name in fields:
        cap = caps.get(name) if isinstance(caps, Mapping) else None
        out[str(name)] = getattr(cap, "family", None) if cap is not None else None
    return out


def _entity_value(value: Any) -> tuple[str, bool]:
    text = str(value if value is not None else "")
    return (text[:256], len(text) > 256)


def _entity(kind: str, value: Any, field_name: str | None = None) -> dict[str, Any]:
    """A lead's entity or pair; an address range (a first-seen pair folded to its /24 or
    /64) is a ``network``, so every method finding that pair names one lead (HUNT-D44)."""
    text, cut = _entity_value(value)
    if kind == "ip" and "/" in text:
        kind = "network"
    return {"kind": kind, "value": text, "field": field_name, "value_truncated": cut}


def _outcome(slot: SlotState, found: bool) -> str:
    """Validated with a finding; invalidated with none and no cut or failed read; else
    inconclusive (HUNT-D8)."""
    if found:
        return "validated"
    if slot.window_cut or slot.history_cut or slot.cut_reads or slot.failures:
        return "inconclusive"
    if not slot.sources_read:
        return "failed_no_data"
    return "invalidated"


# --------------------------------------------------------------------------- #
# Slot 1: the indicator sweep
# --------------------------------------------------------------------------- #
async def slot_indicators(run: Run, slot: SlotState) -> None:
    from ..connectors.entity_fields import entity_fields_for, event_entity_roles, identity_for, validate_entity

    groups = indicator_groups(run.indicators)
    slot.reserved = len(groups) * len(run.readable)
    if not groups:
        slot.outcome, slot.not_run_reason = "not_run", None
        return
    if slot.reserved > run.left():
        slot.outcome, slot.not_run_reason = "not_run", "read_limit"
        run.flag("read_limit")
        return
    sentences = {f"{k}:{v}": s for k, v, s in run.indicators}
    found_any = False
    for src in run.readable:
        for _group, values in groups.items():
            sweep: list[hp.SweepValue] = []
            for kind, value, _sentence in values:
                match = validate_entity(kind, value)
                if isinstance(match, str):
                    continue
                key = f"{kind}:{value}"
                if src.mode == "native":
                    try:
                        clause = await src.conn.compile_entity(src.prefs, match)
                    except Exception:  # noqa: BLE001 - a value the source cannot search is skipped
                        continue
                    if clause.matches_nothing:
                        continue
                    sweep.append(hp.SweepValue(key, clause.clause))
                else:
                    fields = entity_fields_for(match.kind, prefs=src.prefs, python=True)

                    def matcher(ev: hp.HeldEvent, match: Any = match, fields: Any = fields) -> bool:
                        return bool(event_entity_roles(ev.source, match, fields,
                                                       identity_for(match.kind, ev.ip, ev.user, ev.host)))

                    sweep.append(hp.SweepValue(key, {}, matcher))
            if not sweep:
                continue
            result = await run.read(slot, src, hp.Sweep(sweep))
            if result is None or not result.answered:
                continue
            for cand in result.result.candidates:
                key = str(cand.key.get("value") or "")
                kind, _, value = key.partition(":")
                f = sc.Finding("indicators", "indicators", 1, _entity(kind, value),
                               refs=list(cand.refs)[:5], event_total=int(cand.count),
                               basis=result.result.basis, rank=(-int(cand.count),))
                f.score.add(sc.Component("indicator", sc.POINTS["indicator"],
                                         sentences.get(key, "It matches an indicator.")))
                label = run.case_labels.get((kind, value))
                if label:
                    f.labels.append(label)
                slot.findings.append(f)
                found_any = True
    slot.outcome = _outcome(slot, found_any)


# --------------------------------------------------------------------------- #
# Slot 2: first-seen pairs (HUNT-D10)
# --------------------------------------------------------------------------- #
async def slot_first_seen(run: Run, slot: SlotState) -> None:
    natives = [s for s in run.readable if s.mode == "native"]
    slot.reserved = len(FIRST_SEEN_KINDS) * len(natives)
    slot.hypothesis = {k: v.format(n=run.plan.history_days) for k, v in HYPOTHESES["first_seen"].items()}
    if not natives:
        slot.outcome = "failed_no_data"
        return
    if slot.reserved > run.left():
        slot.outcome, slot.not_run_reason = "not_run", "read_limit"
        run.flag("read_limit")
        return
    found = False
    history: list[int] = []
    for src in natives:
        for rank, (kind, pair, pair_range, where) in enumerate(FIRST_SEEN_KINDS):
            missing = src.missing(pair)
            if missing:
                slot.missing.setdefault(src.source_id, [])
                slot.missing[src.source_id] = list(dict.fromkeys([*slot.missing[src.source_id], *missing]))
                continue
            compiled = await compile_for(run, src, {"where": where})
            if compiled.nothing is not None:
                continue
            extra = [compiled.clauses["where"]] if compiled.clauses.get("where") else []
            prim = hp.FirstSeen(list(pair), pair_range=pair_range, history_days=int(run.plan.history_days),
                                field_types=_families(src, pair))
            result = await run.read(slot, src, prim, scope=run.scope(src, extra=extra), kql=compiled.kql,
                                    grammar=compiled.grammar)
            if result is None or not result.answered:
                continue
            days = result.result.extra.get("history_days_available")
            if isinstance(days, int):
                history.append(days)
            for cand in result.result.candidates:
                if cand.note is not None:
                    continue
                user = cand.key.get(pair[0])
                second = cand.key.get(pair[1])
                pair_kind = "network" if (pair_range == "network" and "/" in str(second)) else \
                    ("ip" if pair[1].endswith(".ip") else "host")
                f = sc.Finding("first_seen", "first_seen", 2, _entity("user", user, pair[0]),
                               pair=_entity(pair_kind, second, pair[1]), refs=list(cand.refs)[:5],
                               event_total=int(cand.count), basis=result.result.basis,
                               # HUNT-D10 and HUNT2-R9: the pair kind, the second value's
                               # prevalence (fewest first), then the pair's events in the
                               # window (most first) before the hash, so a new pair with more
                               # activity on an untouched host outranks a single stray event.
                               rank=(rank, cand.detail.get("prevalence") if cand.detail.get("prevalence")
                                     is not None else 10 ** 9, -int(cand.count)))
                f.score.add(sc.Component("first_seen", sc.POINTS["first_seen"],
                                         f"This pair was not seen in {days if isinstance(days, int) else run.plan.history_days} "
                                         "days of history."))
                if kind == "signin":
                    f.score.add(sc.Component("first_seen_success", sc.POINTS["first_seen_success"],
                                             "The new pair is a successful sign-in."))
                label = run.case_labels.get(("user", str(user)))
                if label:
                    f.labels.append(label)
                slot.findings.append(f)
                found = True
    if history:
        run.core.setdefault("_history_days", min(history))
    slot.outcome = _outcome(slot, found)


# --------------------------------------------------------------------------- #
# Slot 3: rare values
# --------------------------------------------------------------------------- #
def rare_field(reviewed_date: str, sources: Sequence[Any]) -> str | None:
    """The reviewed date's rotating field; a field absent on every native source moves to
    the next (a ring's fields are not known before it is read)."""
    override = ROTATION_OVERRIDE.get()
    if override is not None:
        return str(override.slot3_field)
    start = day_number(reviewed_date) % len(RARE_FIELDS)
    natives = [s for s in sources if s.mode == "native"]
    for i in range(len(RARE_FIELDS)):
        name = RARE_FIELDS[(start + i) % len(RARE_FIELDS)]
        if not natives or any(s.has_field(name) is not False for s in natives):
            return name
    return None


async def slot_rare(run: Run, slot: SlotState) -> None:
    natives = [s for s in run.readable if s.mode == "native"]
    slot.reserved = len(natives)
    field_name = rare_field(run.params.reviewed_date, natives)
    slot.hypothesis = dict(HYPOTHESES["rare"])
    if field_name is not None:
        slot.hypothesis["location"] = f"The rotating field ({field_name})."
    if not natives or field_name is None:
        slot.outcome = "failed_no_data"
        return
    if slot.reserved > run.left():
        slot.outcome, slot.not_run_reason = "not_run", "read_limit"
        run.flag("read_limit")
        return
    found = False
    kind = sc.kind_of_field(field_name)
    for src in natives:
        if src.has_field(field_name) is False:
            slot.missing.setdefault(src.source_id, []).append(field_name)
            continue
        result = await run.read(slot, src, hp.Rare(field_name, max_hosts=2, history_days=int(run.plan.history_days)),
                                kql=" and ".join(src.kql_filters()) or "*", grammar=f"rare {field_name}")
        if result is None or not result.answered:
            continue
        for cand in result.result.candidates:
            if cand.note is not None:
                continue
            value = cand.key.get(field_name)
            comp = sc.rarity_component(field_name, int(cand.detail.get("history_count") or 0),
                                       int(cand.detail.get("history_total") or 0), complete=True,
                                       days=int(run.plan.history_days))
            f = sc.Finding("rare", "rare", 3, _entity(kind, value, field_name), event_total=int(cand.count),
                           basis=result.result.basis,
                           rank=(float(cand.detail.get("share") or 0.0), int(cand.count)))
            f.score.add(comp)
            slot.findings.append(f)
            found = True
    slot.outcome = _outcome(slot, found)


# --------------------------------------------------------------------------- #
# Slot 4: the random review and telemetry (REV-03)
# --------------------------------------------------------------------------- #
def _first_seen_users(run: Run) -> dict[str, bool]:
    out: dict[str, bool] = {}
    for f in _pending(run):
        if f.method == "first_seen" and f.entity.get("kind") == "user":
            success = any(c.name == "first_seen_success" for c in f.score.components)
            out[str(f.entity.get("value"))] = out.get(str(f.entity.get("value")), False) or success
    return out


async def slot_random(run: Run, slot: SlotState) -> None:
    slot.reserved = hunt_plan.FIXED_READS["random"] * len(run.readable)
    slot.hypothesis = dict(HYPOTHESES["random"])
    if not run.readable:
        slot.outcome = "failed_no_data"
        return
    if slot.reserved > run.left():
        slot.outcome, slot.not_run_reason = "not_run", "read_limit"
        run.flag("read_limit")
        return
    n = int(run.plan.sample_size)
    counts = {s.source_id: run.window_totals.get(s.source_id, 1) or 1 for s in run.readable}
    shares = hp.split_sources(n, counts)
    read_ms = int(time.time() * 1000)
    rows: dict[str, list[rv.SampledRow]] = {}
    strata: dict[str, list[dict[str, Any]]] = {}
    seeds: dict[str, int] = {}
    n_actual = 0
    for src in run.readable:
        seed = run.source_seed(src.source_id)
        prim = hp.Sample(max(1, shares.get(src.source_id, 1)), seed, source_fields=hp.REVIEW_SOURCE_FIELDS)
        result = await run.read(slot, src, prim, grammar="sample")
        if result is None or not result.answered:
            continue
        seeds[src.source_id] = seed
        got = rv.rows_of(src.source_id, result.result.rows)
        rows[src.source_id] = got
        n_actual += len(got)
        strata[src.source_id] = rv.strata_with_fill(result.result.extra.get("strata") or [], got)
    inputs = rv.ReviewInputs(indicators={v.lower(): s for _k, v, s in run.indicators},
                             first_seen_users=_first_seen_users(run), case_labels=dict(run.case_labels),
                             zone=run.zone, history_days=int(run.plan.history_days))
    rarity: dict[str, Mapping[str, Any]] = {}
    sequence: dict[str, set[str]] = {}
    hours: dict[str, Mapping[str, Any]] = {}
    for src in run.readable:
        got = rows.get(src.source_id) or []
        if not got or src.mode != "native":
            continue
        values = rv.rarity_values(got)
        if values:
            result = await run.read(slot, src, hp.RarityHistory(values, history_days=int(run.plan.history_days)),
                                    grammar="rarity history")
            if result is not None and result.answered:
                rarity[src.source_id] = dict(result.result.extra)
        users = rv.auth_users(got)
        if users:
            first = {"bool": {"filter": [{"term": {"event.category": "authentication"}},
                                         {"term": {"event.outcome": "failure"}}]}}
            then = {"bool": {"filter": [{"term": {"event.category": "authentication"}},
                                        {"term": {"event.outcome": "success"}}]}}
            prim = hp.SequencePrimitive(["user.name"], first, then, within_ms=rv.FAIL_THEN_SUCCESS_MS,
                                        lookback_ms=HOUR_MS)
            result = await run.read(slot, src, prim, scope=run.scope(src, extra=[{"terms": {"user.name": users}}],
                                                                       lookback_ms=HOUR_MS),
                                    grammar="failure then success within 30 minutes")
            if result is not None and result.answered:
                sequence[src.source_id] = {str(c.key.get("user.name")) for c in result.result.candidates}
    inputs.rarity, inputs.fail_then_success = rarity, sequence
    for src in run.readable:
        got = rows.get(src.source_id) or []
        if not got or src.mode != "native":
            continue
        top = rv.top_entities(got, inputs, run.seed)
        if not top:
            continue
        prim = hp.HourOfWeek([(e.field, e.value) for e in top], zone=run.zone_name)
        result = await run.read(slot, src, prim, grammar="hour of week")
        if result is not None and result.answered:
            hours[src.source_id] = dict(result.result.extra)
    inputs.hours = hours
    every = [r for got in rows.values() for r in got]
    scored = rv.score_sample(every, inputs, seed=run.seed)
    slot.findings = [f for f in scored.findings if f.score.total >= int(run.plan.lead_floor_points)]
    for f in slot.findings:
        f.rank = ()
    # Telemetry (4.12.5 step 6).
    previous = await _previous_strata(run)
    findings: list[dict[str, Any]] = []
    silent = _silent(run)
    for src in run.sources:
        if src.source_id in silent:
            findings.append(rv.silent_feed(src.source_id, src.name))
    for src in run.readable:
        got = rows.get(src.source_id) or []
        findings += rv.fill_drops(src.source_id, src.name, strata.get(src.source_id) or [],
                                  previous.get(src.source_id))
        findings += rv.clock_and_lateness(src.source_id, src.name, got, read_ms=read_ms)
    findings.sort(key=lambda f: -abs(float(f.get("before") or 0) - float(f.get("now") or 0)))
    run.detail["telemetry"] = findings[:rv.MAX_FINDINGS]
    run.detail["random_review"] = {
        "n_target": n, "n_actual": n_actual, "allocation": {k: int(v) for k, v in shares.items()},
        "strata": strata, "seeds": seeds, "candidates": scored.candidates[:50],
        "basis": "ring" if all(s.mode == "ring" for s in run.readable) else "native",
    }
    slot.outcome = _outcome(slot, bool(slot.findings))


async def _previous_strata(run: Run) -> dict[str, list[dict[str, Any]]]:
    """The strata of the previous scheduled run's detail document (the fill-drop check)."""
    try:
        index = await run.store.read(INDEX_KEY)
    except HuntStoreUnavailable:
        return {}
    for row in index.get("rows") or []:
        if not isinstance(row, dict) or row.get("kind") != "scheduled" or row.get("run_id") == run.run_id:
            continue
        if row.get("state") == "running" or str(row.get("reviewed_date")) >= run.params.reviewed_date:
            continue
        try:
            found = await run.store.read_report(str(row.get("run_id")))
        except HuntStoreUnavailable:
            return {}
        if found is None:
            return {}
        review = found[1].get("random_review") if isinstance(found[1], dict) else None
        strata = review.get("strata") if isinstance(review, dict) else None
        return {str(k): list(v) for k, v in (strata or {}).items() if isinstance(v, list)}
    return {}


def _silent(run: Run) -> set[str]:
    reader = getattr(run.state, "silent_sources", None)
    if not callable(reader):
        return set()
    try:
        return {str(s) for s in reader()} & {s.source_id for s in run.sources}
    except Exception:  # noqa: BLE001 - advisory
        return set()


# --------------------------------------------------------------------------- #
# Slots 5 and 6: library hunts
# --------------------------------------------------------------------------- #
async def _rotation(run: Run) -> list[str]:
    """The rotation's ready hunts, best first (HUNT SPEC 4.12.2)."""
    from ..hunts.library import load_library
    from .hunt_rotation import RotationHunt, rotate

    last = await _last_runs(run)
    hunts: list[RotationHunt] = []
    for hunt in load_library():
        present = any(not s.missing(hunt.fields) for s in run.readable)
        days = None
        if hunt.id in last:
            days = max(0, day_number(run.params.reviewed_date) - day_number(last[hunt.id]))
        hunts.append(RotationHunt(hunt.id, tuple(hunt.mitre), ready=present, fields_present=present,
                                  days_since_last_run=days))
    override = ROTATION_OVERRIDE.get()
    fixed = list(override.library_hunts) if override is not None else None
    picks = rotate(hunts, reviewed_date=run.params.reviewed_date, top_technique=run.top_technique,
                   fixed_order=fixed)
    ready = [p.hunt_id for p in picks if not p.skipped]
    return [h for h in ready if h in fixed] if fixed is not None else ready


async def _last_runs(run: Run) -> dict[str, str]:
    """Each library hunt's newest reviewed date in the kept metrics months."""
    out: dict[str, str] = {}
    month = run.params.reviewed_date[:7]
    months = [month]
    year, mon = int(month[:4]), int(month[5:7])
    for _ in range(3):
        mon -= 1
        if mon == 0:
            year, mon = year - 1, 12
        months.append(f"{year:04d}-{mon:02d}")
    for m in months:
        try:
            doc = await run.store.read(metrics_key(m))
        except HuntStoreUnavailable:
            continue
        for day, entry in (doc.get("days") or {}).items():
            for method in ((entry or {}).get("m") or {}):
                if str(method).startswith("hunt-") and str(day) < run.params.reviewed_date:
                    out[str(method)] = max(out.get(str(method), ""), str(day))
    return out


def _query_primitive(query: Any, src: Any, compiled: Compiled) -> hp.Primitive:
    prim = query.primitive
    if prim == "distinct":
        return hp.Distinct(query.get("by") or [], str(query.get("target")),
                           min_distinct=int(query.get("min_distinct") or 2), min_count=int(query.get("min_count") or 1))
    if prim == "sequence":
        return hp.SequencePrimitive(query.get("by") or [], compiled.clauses.get("first"), compiled.clauses.get("then"),
                                    within_ms=query.within_ms(), min_first=int(query.get("min_first") or 1))
    if prim == "first_seen":
        pair = query.get("pair") or []
        return hp.FirstSeen(pair, pair_range=str(query.get("pair_range") or "exact"),
                            history_days=int(query.get("history_days") or 14), field_types=_families(src, pair))
    return hp.Rare(str(query.get("field")), max_hosts=int(query.get("max_hosts") or 2))


async def slot_library(run: Run, slot: SlotState, hunt_id: str | None) -> None:
    from ..hunts.library import QueryRun, counted_candidates, grammar_texts, hunt_by_id, hunt_outcome

    hunt = hunt_by_id(hunt_id) if hunt_id else None
    if hunt is None:
        slot.outcome, slot.not_run_reason = "not_run", "no_ready_source"
        return
    slot.hunt_id = hunt.id
    slot.method = hunt.name[:80]
    slot.hypothesis = {"actor": hunt.hypothesis.actor, "behavior": hunt.hypothesis.behavior,
                       "location": hunt.hypothesis.location, "evidence": hunt.hypothesis.evidence}
    targets = [s for s in run.readable if not s.missing(hunt.fields)]
    for s in run.readable:
        missing = s.missing(hunt.fields)
        if missing:
            slot.missing[s.source_id] = missing[:8]
    need = int(hunt.reads_per_source) * max(1, len(targets))
    slot.reserved = need
    if not targets:
        slot.outcome = "failed_no_data"
        return
    if need > min(hunt_plan.LIBRARY_MAX_READS, run.left()):
        slot.outcome, slot.not_run_reason = "not_run", "read_limit"
        run.flag("read_limit")
        return
    grammars = {g["id"]: g.get("grammar") or "" for g in grammar_texts(hunt)}
    runs: list[QueryRun] = []
    unable: dict[str, int] = {}
    for query in hunt.queries:
        texts = {k: query.get(k) for k in ("where", "first", "then") if query.get(k)}
        qrun = QueryRun(query.id, query.role)
        answered = 0
        looked = 0
        for src in targets:
            if src.mode == "ring" and query.primitive in ("first_seen", "rare"):
                unable[src.source_id] = unable.get(src.source_id, 0) + 1
                continue
            compiled = await compile_for(run, src, texts)
            if compiled.nothing is not None:
                unable[src.source_id] = unable.get(src.source_id, 0) + 1
                continue
            prim = _query_primitive(query, src, compiled)
            if src.mode == "native":
                extra = [compiled.clauses["where"]] if compiled.clauses.get("where") else []
                result = await run.read(slot, src, prim, scope=run.scope(src, extra=extra), kql=compiled.kql,
                                        grammar=grammars.get(query.id))
            else:
                scope = run.ring_scope(src, where=compiled.matchers.get("where"), first=compiled.matchers.get("first"),
                                       then=compiled.matchers.get("then"))
                result = await run.read(slot, src, prim, scope=scope, ring_fields=query.fields(),
                                        grammar=grammars.get(query.id))
            if result is None:
                qrun.cut = True
                continue
            if result.status == "not_searchable":
                unable[src.source_id] = unable.get(src.source_id, 0) + 1
                continue
            looked += 1
            if not result.answered:
                qrun.failed_sources.append(src.source_id)
                continue
            answered += 1
            qrun.cut = qrun.cut or result.result.cut
            qrun.candidates += counted_candidates(result.result.candidates)
            if query.role != "finding":
                continue
            for cand in result.result.candidates:
                if cand.note is not None:
                    continue
                names = list(cand.key)
                first_field = names[0] if names else "value"
                f = sc.Finding(hunt.id, "library", slot.slot,
                               _entity(sc.kind_of_field(first_field), cand.key.get(first_field), first_field),
                               pair=(_entity(sc.kind_of_field(names[1]), cand.key.get(names[1]), names[1])
                                     if len(names) > 1 else None),
                               refs=list(cand.refs)[:5], event_total=int(cand.count), basis=result.result.basis,
                               rank=(-(int(cand.distinct or 0)), -int(cand.count)))
                f.score.add(sc.Component("library", sc.POINTS["library"],
                                         f"A finding of the hunt {hunt.name}, query {query.id}."))
                slot.findings.append(f)
        if answered < looked:
            qrun.cut = True
        runs.append(qrun)
    cannot = {sid for sid, n in unable.items() if n >= len(hunt.queries)}
    readable = len([s for s in targets if s.source_id not in cannot])
    slot.outcome = hunt_outcome(hunt, runs, readable_sources=readable)


# --------------------------------------------------------------------------- #
# Provisional findings kept in the report core while the run goes (HUNT-D25)
# --------------------------------------------------------------------------- #
def _finding_dict(f: sc.Finding) -> dict[str, Any]:
    return {"method": f.method, "family": f.family, "slot": f.slot, "entity": f.entity, "pair": f.pair,
            "components": [c.as_dict() for c in f.score.components], "refs": f.refs[:5],
            "event_total": f.event_total, "basis": f.basis, "labels": f.labels[:4], "stratum": f.stratum,
            "rank": list(f.rank)}


def _finding_of(d: Mapping[str, Any]) -> sc.Finding:
    f = sc.Finding(str(d.get("method")), str(d.get("family")), int(d.get("slot") or 0), dict(d.get("entity") or {}),
                   pair=dict(d["pair"]) if isinstance(d.get("pair"), dict) else None,
                   refs=list(d.get("refs") or []), event_total=int(d.get("event_total") or 0),
                   basis=str(d.get("basis") or "exact"), labels=list(d.get("labels") or []),
                   stratum=d.get("stratum"), rank=tuple(d.get("rank") or ()))
    for c in d.get("components") or []:
        f.score.add(sc.Component(str(c.get("name")), int(c.get("points") or 0), str(c.get("detail") or "")))
    return f


def _pending(run: Run) -> list[sc.Finding]:
    return [_finding_of(d) for d in run.core.get("_pending") or [] if isinstance(d, dict)]


async def _suppressions(run: Run, now: datetime) -> set[tuple[str, str]]:
    try:
        doc = await run.store.read(SUPPRESSIONS_KEY)
    except HuntStoreUnavailable:
        return set()
    stamp = _iso(now)
    return {(str(r.get("method")), str(r.get("lead_key"))) for r in doc.get("rows") or []
            if isinstance(r, dict) and str(r.get("expires_at") or "") > stamp}


def _cap_for(run: Run, item: str) -> int:
    caps = run.plan.lead_caps
    return {"indicators": caps.indicators, "first_seen": caps.first_seen, "rare": caps.rare,
            "random": caps.random}.get(item, caps.library)


def _keep(run: Run, slot: SlotState, suppressed: set[tuple[str, str]]) -> list[sc.Finding]:
    """A slot's findings after the suppressions and its own caps."""
    kept: list[sc.Finding] = []
    for f in slot.findings:
        if (f.family, f.key) in suppressed:
            counts = run.core.setdefault("suppressed", {"count": 0, "by_method": {}})
            counts["count"] = int(counts.get("count") or 0) + 1
            counts["by_method"][f.family] = int(counts["by_method"].get(f.family) or 0) + 1
            continue
        kept.append(f)
    if slot.item == "random":
        return sc.cap_slot(kept, _cap_for(run, slot.item), run.seed, per_stratum=sc.PER_STRATUM,
                           floor=int(run.plan.lead_floor_points))
    # Slot 2 takes its pair kinds in turn (HUNT2-R9): a day of new sign-in pairs never leaves
    # no room for a first-time account on a host.
    return sc.cap_slot(kept, _cap_for(run, slot.item), run.seed, interleave=slot.item == "first_seen")


def _provisional_leads(run: Run, findings: Sequence[sc.Finding]) -> list[dict[str, Any]]:
    leads = sc.cap_run(sc.merge(findings), run.seed)
    return [_lead_dict(run, lead, new=True, earlier=0, first=None, sample=False) for lead in leads]


def _lead_dict(run: Run, lead: sc.Lead, *, new: bool, earlier: int, first: str | None, sample: bool) -> dict[str, Any]:
    refs = sorted(lead.refs, key=lambda r: str(r.get("at") or ""), reverse=True)
    return {
        "lead_id": f"{run.run_id}.{lead.key}", "lead_key": lead.key, "methods": lead.methods[:6],
        "entity": lead.entity, "pair": lead.pair, "score": lead.score.as_dict(), "new": new,
        "earlier_reports": earlier, "first_report_date": first, "labels": lead.labels[:4],
        "event_refs": refs[:5], "refs_dropped": max(0, len(refs) - 5), "event_total": lead.event_total,
        "event_total_basis": lead.basis, "record_kind": "event", "review_sample": sample,
        # Slot 7's note (REV-08, ``engine/hunt_triage.py``), kept by lead key until finalize.
        "ai_note": (run.core.get("_ai_notes") or {}).get(lead.key),
    }


# --------------------------------------------------------------------------- #
# The report documents
# --------------------------------------------------------------------------- #
def _scope_entry(run: Run, src: Any, last: Mapping[str, Any] | None) -> dict[str, Any]:
    """A source's scope row. ``feeds`` names the feeds the review reads, its declared Events
    feeds only (HUNT-D3): an alerts feed of the same source is never read, so it is not
    listed."""
    from .record_kind import feed_record_kind

    feeds = []
    for f in list(getattr(src, "feeds", []) or []):
        if len(feeds) >= 16:
            break
        try:
            if feed_record_kind(f) != "event":
                continue
        except ValueError:  # an ignore feed is never read
            continue
        fid = str(getattr(f, "id", "") or "")[:64]
        if fid:
            feeds.append({"feed_id": fid, "label": str(getattr(f, "label", "") or getattr(f, "name", "") or "")[:80]})
    return {"source_id": src.source_id, "name": str(src.name)[:120],
            "mode": src.mode if src.mode in ("native", "ring") else "none", "feeds": feeds, "read": False,
            "skipped_reason": src.skipped_reason, "history_days_available": None,
            "last_test": dict(last) if last else None}


def _report_state(run: Run, slots: Sequence[dict[str, Any]]) -> str:
    """Succeeded, or partial when a method did not run for a reason other than being off, a
    source failed or was skipped, or the run hit a limit."""
    if run.flags:
        return "partial"
    for s in slots:
        if int(s.get("slot") or 0) == 7:
            # Lead triage never makes a run partial (HUNT SPEC 4.14): a lead it could not
            # triage reads "Not triaged" with the reason.
            continue
        if s.get("outcome") == "not_run" and s.get("not_run_reason") not in (None, "off"):
            return "partial"
        if s.get("sources_failed"):
            return "partial"
    if any(not src.ready for src in run.sources):
        return "partial"
    return "succeeded"


async def _save(run: Run) -> None:
    """Write the report's detail, then its core (strict CAS each). Raises ``_StoreDown``."""
    try:
        await run.store.write_report(run.run_id, run.core, run.detail)
    except HuntStoreUnavailable as exc:
        raise _StoreDown(str(exc)) from exc


def _new_core(run: Run, lasts: Mapping[str, Any], reads: Any) -> dict[str, Any]:
    return {
        "schema": 1, "run_id": run.run_id, "kind": run.params.kind, "reviewed_date": run.params.reviewed_date,
        "fire_date": run.params.fire_date, "zone": run.zone_name,
        "window": {"from": run.params.window_from, "to": run.params.window_to,
                   "label": f"{run.params.reviewed_date} ({run.zone_name})"},
        "state": "running", "failure_code": None, "owner": run.principal[:128], "started_at": _iso(run.started_at),
        "finished_at": None, "sources": [_scope_entry(run, s, lasts.get(s.source_id)) for s in run.sources][:8],
        "plan": {"reads_cap": run.reads_cap, "reserved": dict(reads.reserved) if reads is not None else {},
                 "per_source": hunt_plan.per_source(reads, [s.source_id for s in run.readable]) if reads else {}},
        "slots": [], "leads": [], "suppressed": {"count": 0, "by_method": {}},
        "reads": {"used": 0, "by_slot": {}, "by_source": {}}, "cost_usd": 0.0, "seconds": 0.0,
        "partial_flags": [], "trimmed": [], "history_days": int(run.plan.history_days), "demo": False,
        "_pending": [],
    }


def _sync_counts(run: Run) -> None:
    run.core["reads"] = {"used": run.reads_used, "by_slot": dict(run.by_slot), "by_source": dict(run.by_source)}
    run.core["seconds"] = round((datetime.now(timezone.utc) - run.started_at).total_seconds(), 2)
    run.core["partial_flags"] = list(run.flags)[:16]
    read = {sid for slot in run.core.get("slots") or [] for sid in slot.get("sources_read") or []}
    for entry in run.core.get("sources") or []:
        entry["read"] = entry["source_id"] in read
        if entry.get("history_days_available") is None and run.core.get("_history_days") is not None \
                and entry["read"]:
            entry["history_days_available"] = int(run.core["_history_days"])


def _put_slot(run: Run, slot: SlotState) -> None:
    slots = [s for s in run.core.get("slots") or [] if s.get("slot") != slot.slot]
    slots.append(slot.entry())
    slots.sort(key=lambda s: int(s.get("slot") or 0))
    run.core["slots"] = slots
    queries = [q for q in run.detail.get("queries") or [] if q.get("slot") != slot.slot]
    queries += slot.queries
    run.detail["queries"] = sorted(queries, key=lambda q: (int(q.get("slot") or 0), str(q.get("source_id"))))[:56]


async def _slot_row(run: Run, slot: SlotState) -> None:
    """The slot's ``hunt.slot_finished`` row (its outcome, reads and their request hashes)."""
    try:
        await run.state.control_audit.record_strict(
            action_type=ActionType.SCAN, surface=HUNT_LEDGER_SURFACE, actor=HUNT_ACTOR, actor_type="service",
            action="hunt.slot_finished", outcome="success", run_id=run.run_id,
            event_id=f"hunt-slot:{run.run_id}:{slot.slot}", target={"type": "hunt", "id": run.run_id},
            result_summary=(f"daily event review {run.run_id}: {slot.method} {slot.outcome.replace('_', ' ')}, "
                            f"{slot.reads} reads, {len(slot.findings)} leads")[:300],
            tool_input={"slot": slot.slot, "method": slot.hunt_id or slot.item, "outcome": slot.outcome,
                        "not_run_reason": slot.not_run_reason, "reads": slot.read_log[:40],
                        "leads": len(slot.findings), "seconds": round(slot.seconds, 2),
                        "on_behalf_of": run.principal},
        )
    except Exception as exc:  # noqa: BLE001 - a missing outcome row never loses the report
        logger.warning("daily event review slot row not written: %s", type(exc).__name__)


# --------------------------------------------------------------------------- #
# The handler
# --------------------------------------------------------------------------- #
async def run_job(runner: Any, job: Any, token: str) -> None:
    """The ``hunt_run`` handler (HUNT SPEC 5.2). Finishes the job itself (HUNT-D43)."""
    from .jobs import JobAuthorityLost, JobCancelled

    params = HuntRunParams.model_validate(job.params)
    run: Run | None = None
    try:
        await runner.checkpoint(job.job_id, token)
        run = await _prepare(runner, job, token, params)
        await _run_items(run)
    except _Superseded:
        # A stop after finalize ended the day (``active_run`` cleared) leaves a finished
        # report: the job ends with its state, not ``hunt_superseded``.
        finished = await _finalized_run(runner, job, token, params, run)
        if finished is not None:
            await _complete(runner, job, token, finished)
            return
        await _end_superseded_day(runner.state, params)
        await _finish_job(runner, job, token, JobStatus.FAILED, code="hunt_superseded")
        return
    except _TurnedOff:
        await _end(runner, job, token, params, run, state_name="failed", code="cancelled",
                   job_status=JobStatus.CANCELLED)
        return
    except JobCancelled:
        await _end(runner, job, token, params, run, state_name="failed", code="cancelled",
                   job_status=JobStatus.CANCELLED)
        return
    except JobAuthorityLost as exc:
        if exc.code == "job_demo_mode":
            await _end(runner, job, token, params, run, state_name="failed", code="job_demo_mode",
                       day=("missed", "demo"))
            return
        await _owner_failure(runner, job, token, params, run)
        return
    except _StoreDown:
        await _end(runner, job, token, params, run, state_name="failed", code="hunt_store_unavailable")
        return
    except _Ended as ended:
        await _end(runner, job, token, params, run, state_name="failed", code=str(ended.args[0]))
        return


async def _owner_failure(runner: Any, job: Any, token: str, params: HuntRunParams, run: Run | None) -> None:
    """HUNT-D36: ``lost`` ends ``hunt_owner_lost`` and pauses a scheduled review;
    ``unknown`` or ``alive`` ends ``hunt_owner_unverified`` and pauses nothing."""
    from . import hunt_schedule as sched

    state = runner.state
    check = await sched.owner_check(state, job.actor, job.actor_generation, scheduled=params.kind == "scheduled")
    if check.status == "lost":
        await _end(runner, job, token, params, run, state_name="failed", code="hunt_owner_lost")
        if params.kind == "scheduled":
            with contextlib.suppress(Exception):
                await sched.pause(state, state.hunt_store, reason="owner_lost", now=datetime.now(timezone.utc),
                                  expect_generation=params.generation)
        return
    await _end(runner, job, token, params, run, state_name="failed", code="hunt_owner_unverified")


async def _prepare(runner: Any, job: Any, token: str, params: HuntRunParams) -> Run:
    """Steps 1 and 2 of 5.2: the schedule names this run; targets, plan and the report."""
    from . import hunt_schedule as sched

    state = runner.state
    store = state.hunt_store
    try:
        raw, _rev = await store.read_doc(SCHEDULE_KEY)
    except HuntStoreUnavailable as exc:
        raise _StoreDown(str(exc)) from exc
    if not raw:
        raise _Superseded()
    doc = sched.with_defaults(raw)
    active = doc.get("active_run") if isinstance(doc.get("active_run"), dict) else None
    if active is None or active.get("run_id") != params.run_id:
        raise _Superseded()
    _check_schedule_on(doc, params)
    run = _new_run(runner, job, token, params, doc)
    await _mark_running(run)
    existing = await store.read_report(params.run_id)
    run.core, run.detail = (dict(existing[0]), dict(existing[1])) if existing else ({}, {})
    run.finalized = isinstance(run.core.get("_final"), dict)
    return run


def _new_run(runner: Any, job: Any, token: str, params: HuntRunParams, doc: Mapping[str, Any]) -> Run:
    """The run of ``job`` under the schedule document ``doc`` (its salt and active run)."""
    from . import hunt_schedule as sched

    state = runner.state
    active = doc.get("active_run") if isinstance(doc.get("active_run"), dict) else {}
    tz, _name = sched.schedule_zone(state.prefs)
    try:
        from zoneinfo import ZoneInfo

        tz = ZoneInfo(params.zone) if params.zone and params.zone != "UTC" else tz
    except Exception:  # noqa: BLE001 - the plan's zone at run time
        pass
    started = sched.parse_iso(active.get("started_at")) or datetime.now(timezone.utc)
    if job.started_at:
        started = sched.parse_iso(job.started_at) or started
    return Run(state=state, runner=runner, job=job, token=token, params=params,
               plan=run_plan(state.prefs.hunting, job.item_states), store=state.hunt_store,
               principal=str(job.actor or ""), salt=str(doc.get("salt") or ""), started_at=started,
               window_from_ms=_ms(params.window_from), window_to_ms=_ms(params.window_to), zone=tz,
               zone_name=params.zone or "UTC", reads_cap=int(state.prefs.hunting.max_reads_per_run))


def _restore_counts(run: Run) -> None:
    """The flags and read counts a resumed run takes back from its stored report."""
    run.flags = list(run.core.get("partial_flags") or [])
    reads_held = run.core.get("reads") or {}
    run.reads_used = int(reads_held.get("used") or 0)
    run.by_slot = dict(reads_held.get("by_slot") or {})
    run.by_source = dict(reads_held.get("by_source") or {})


def _check_schedule_on(doc: Mapping[str, Any], params: HuntRunParams) -> None:
    """A scheduled run reads only while its schedule is ``on`` in the generation that claimed
    it (HUNT-D4): turned off, paused or re-enabled since, it stops (``_TurnedOff``)."""
    if params.kind != "scheduled":
        return
    if doc.get("state") != "on" or int(doc.get("generation") or 0) != int(params.generation):
        raise _TurnedOff()


#: The slot switch of each slot item (``library_1`` and ``library_2`` read ``slots.library``).
_ITEM_SWITCH: dict[str, str] = {"indicators": "indicators", "first_seen": "first_seen", "rare": "rare",
                                "random": "random_review", "lead_triage": "lead_triage"}


def run_plan(plan: Any, items: Mapping[str, Any]) -> Any:
    """The plan a run works to: the plan at run time (HUNT SPEC 5.2 step 2) with every slot its
    job does not hold turned off, so the read plan, the reservations and the slots that run
    agree. A slot turned off after the job was created reads "Not run: off"; one turned on
    after it waits for the next run."""
    held = set(items)
    slots = plan.slots
    update: dict[str, Any] = {key: bool(getattr(slots, key)) and item in held for item, key in _ITEM_SWITCH.items()}
    update["library"] = min(int(slots.library), sum(1 for item in ("library_1", "library_2") if item in held))
    return plan.model_copy(update={"slots": slots.model_copy(update=update)})


def _slot_on(plan: Any, item: str) -> bool:
    """Whether ``item`` runs under ``plan`` (:func:`run_plan`)."""
    if item == "library_1":
        return int(plan.slots.library) >= 1
    if item == "library_2":
        return int(plan.slots.library) >= 2
    key = _ITEM_SWITCH.get(item)
    return bool(getattr(plan.slots, key)) if key else False


async def _named(run: Run) -> bool:
    """Whether the schedule still names this run (``active_run``): a reset or a newer run
    that cleared it means the run writes no report, no index row and no notice (HUNT SPEC
    4.8). A schedule that cannot be read counts as not named."""
    try:
        raw, _rev = await run.store.read_doc(SCHEDULE_KEY)
    except HuntStoreUnavailable:
        return False
    active = raw.get("active_run") if isinstance(raw, dict) else None
    return bool(raw) and isinstance(active, dict) and active.get("run_id") == run.run_id


async def _mark_running(run: Run) -> None:
    fire = run.params.fire_date
    if not fire:
        return
    from . import hunt_schedule as sched

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc = sched.with_defaults(payload)
        record = sched.day_record(doc, fire)
        if record is not None and record.get("run_id") == run.run_id and record.get("state") == "claimed":
            record["state"] = "running"
            record["job_id"] = run.job.job_id
        return doc

    with contextlib.suppress(HuntStoreUnavailable):
        await run.store.mutate(SCHEDULE_KEY, change)


async def _targets(run: Run, stack: contextlib.AsyncExitStack) -> None:
    from .hunt_targets import review_sources

    state = run.state
    errors: list[str] = []
    try:
        from .source_health import sources_health_rows

        rows = await sources_health_rows(
            state.prefs, poller=getattr(state, "poller", None), silent_sources=None,
            cursor_store=getattr(state, "cursor_store", None),
            ingest_service=getattr(state, "real_ingest_service", None),
            last_event_map=getattr(state, "_source_last_event", {}) or {})
        errors = [str(r.get("id") or r.get("source_id")) for r in rows
                  if isinstance(r, dict) and r.get("last_poll_ok") is False and r.get("last_poll_error")]
    except Exception:  # noqa: BLE001 - health is advisory
        errors = []
    run.sources = await review_sources(
        state.prefs, list(run.plan.sources), stack=stack, es_client_for_source=state.es_client_for_source,
        ingest_service=getattr(state, "real_ingest_service", None) or getattr(state, "ingest_service", None),
        window_end_ms=run.window_to_ms, health_errors=[e for e in errors if e in run.plan.sources])


async def _run_items(run: Run) -> None:
    """Steps 2 to 4 of 5.2 over the item journal."""
    from .hunt_plan import last_tests
    from ..stores.source_tests import source_test_store_for

    runner, job, token = run.runner, run.job, run.token
    if run.finalized:
        # A resume after finalize saved the finished report: its methods are done and its
        # leads are final, so only the steps after the save are left (each applies once).
        _restore_counts(run)
        if _ended(run):
            # A run that stopped (``_end``) and saved its failed report: no more methods run.
            await _complete(runner, job, token, run)
            return
        await runner.store.begin_item(job.job_id, token, FINALIZE)
        await finalize(run)
        await runner.store.complete_item(job.job_id, token, FINALIZE)
        await _finish_job(runner, job, token, _job_status(run), code=run.core.get("failure_code"), run=run)
        return
    now = datetime.now(timezone.utc)
    async with contextlib.AsyncExitStack() as stack:
        await _targets(run, stack)
        await _case_context(run, now)
        groups = len(indicator_groups(run.indicators))
        reads = hunt_plan.compute(run.plan, max(1, len(run.readable)), indicator_groups=groups)
        if not run.core:
            reports: dict[str, Any] = {}
            tests = source_test_store_for(run.state.kv)
            for src in run.sources:
                with contextlib.suppress(Exception):
                    reports[src.source_id] = await tests.report(src.source_id)
            run.core = _new_core(run, last_tests(reports), reads)
            run.detail = {"run_id": run.run_id, "queries": [], "random_review": None, "telemetry": []}
        else:
            _restore_counts(run)
        if not run.readable:
            raise _Ended("hunt_no_readable_source")
        if not reads.fits:
            raise _Ended("hunt_plan_over_cap")
        await _save(run)
        _publish_run(run.state, {"run_id": run.run_id, "state": "running", "kind": run.params.kind, "slot": 0})
        library: list[str] | None = None
        suppressed = await _suppressions(run, now)
        items = [i for i in job.item_states if i != FINALIZE]
        total = len(job.item_states)
        for index, item in enumerate(items):
            current = await runner.checkpoint(job.job_id, token, done=index, total=total, unit="methods")
            item_state = current.item_states.get(item)
            if item_state in ("succeeded", "failed"):
                if item_state == "failed" and not any(s.get("slot") == SLOT_NUMBER[item]
                                                      for s in run.core.get("slots") or []):
                    interrupted = SlotState(item, SLOT_NUMBER[item], SLOT_METHOD[item], outcome="inconclusive")
                    _put_slot(run, interrupted)
                    run.flag("slot_interrupted")
                continue
            await _boundary(run)
            await runner.store.begin_item(job.job_id, token, item)
            slot = SlotState(item, SLOT_NUMBER[item], SLOT_METHOD[item],
                             hypothesis=dict(HYPOTHESES.get(item, {})))
            error: str | None = None
            try:
                run.check_time()
                if not _slot_on(run.plan, item):
                    # Turned off since the job was created: the plan at run time wins.
                    slot.outcome, slot.not_run_reason = "not_run", "off"
                elif item == "indicators":
                    await slot_indicators(run, slot)
                elif item == "first_seen":
                    await slot_first_seen(run, slot)
                elif item == "rare":
                    await slot_rare(run, slot)
                elif item == "random":
                    await slot_random(run, slot)
                elif item in ("library_1", "library_2"):
                    if library is None:
                        library = await _rotation(run)
                    pick = library[0 if item == "library_1" else 1] if len(library) > (item == "library_2") else None
                    await slot_library(run, slot, pick)
                elif item == "lead_triage":
                    from .hunt_triage import slot_lead_triage

                    await slot_lead_triage(run, slot, _provisional_leads(run, _pending(run)))
                else:
                    slot.outcome, slot.not_run_reason = "not_run", "off"
            except _TimeLimit:
                slot.outcome, slot.not_run_reason = "not_run", "time_limit"
                run.flag("time_limit")
            except (_StoreDown, asyncio.CancelledError):
                raise
            except Exception as exc:  # noqa: BLE001 - one method fails alone
                from .jobs import JobAuthorityLost, JobCancelled

                if isinstance(exc, (JobAuthorityLost, JobCancelled)):
                    raise
                logger.warning("daily event review %s failed: %s", item, type(exc).__name__)
                slot.outcome = "inconclusive"
                run.flag("slot_failed")
                error = "the method failed"
            slot.seconds = time.monotonic() - slot.started
            kept = _keep(run, slot, suppressed)
            slot.findings = kept
            pending = [d for d in run.core.get("_pending") or [] if int(d.get("slot") or 0) != slot.slot]
            pending += [_finding_dict(f) for f in kept]
            run.core["_pending"] = pending
            run.core["leads"] = _provisional_leads(run, _pending(run))
            _put_slot(run, slot)
            _sync_counts(run)
            if await _named(run):
                await _save(run)
            await _slot_row(run, slot)
            await _note_progress(run, index + 1, total)
            _publish_run(run.state, {"run_id": run.run_id, "state": "running", "kind": run.params.kind,
                                     "slot": slot.slot, "outcome": slot.outcome})
            await runner.store.complete_item(job.job_id, token, item, error=error)
            if slot.not_run_reason == "time_limit":
                await _time_limit_rest(run, items[index + 1:])
                break
        await runner.checkpoint(job.job_id, token)
        await runner.store.begin_item(job.job_id, token, FINALIZE)
        await finalize(run)
        await runner.store.complete_item(job.job_id, token, FINALIZE)
    await _finish_job(runner, job, token, _job_status(run), code=run.core.get("failure_code"), run=run)


def _job_status(run: Run) -> Any:
    """The job's end from the report's state (HUNT-D43); a run that stopped keeps the job
    status it ended with (``Cancelled`` for a cancellation)."""
    final = run.core.get("_final")
    held = final.get("job_status") if isinstance(final, dict) else None
    if held:
        with contextlib.suppress(ValueError):
            return JobStatus(str(held))
    state_name = str(run.core.get("state") or "failed")
    return {"succeeded": JobStatus.SUCCEEDED, "partial": JobStatus.PARTIAL}.get(state_name, JobStatus.FAILED)


class _Ended(Exception):
    """The run ended before its methods with a failure code (its report already says so)."""


async def _boundary(run: Run) -> None:
    """At each slot boundary: the schedule still names this run, and the role floor while
    role-based access is off (HUNT SPEC 5.2 step 3)."""
    from . import hunt_schedule as sched
    from .jobs import JobAuthorityLost

    try:
        raw, _rev = await run.store.read_doc(SCHEDULE_KEY)
    except HuntStoreUnavailable as exc:
        raise _StoreDown(str(exc)) from exc
    active = raw.get("active_run") if isinstance(raw, dict) else None
    if not raw or not isinstance(active, dict) or active.get("run_id") != run.run_id:
        raise _Superseded()
    _check_schedule_on(sched.with_defaults(raw), run.params)
    rbac = getattr(getattr(run.state, "prefs", None), "rbac", None)
    if not bool(getattr(rbac, "enabled", False)):
        check = await sched.owner_check(run.state, run.job.actor, run.job.actor_generation,
                                        scheduled=run.params.kind == "scheduled")
        if check.status != "alive":
            raise JobAuthorityLost("the review's owner no longer meets the role floor", code="job_permission_lost")


async def _note_progress(run: Run, done: int, total: int) -> None:
    from . import hunt_schedule as sched

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc = sched.with_defaults(payload)
        active = doc.get("active_run")
        if isinstance(active, dict) and active.get("run_id") == run.run_id:
            active["slot"], active["of"] = done, total
            if not active.get("job_id"):
                active["job_id"] = run.job.job_id
        return doc

    with contextlib.suppress(HuntStoreUnavailable):
        await run.store.mutate(SCHEDULE_KEY, change)


async def _time_limit_rest(run: Run, rest: Sequence[str]) -> None:
    """The remaining methods read "Not run: time limit"."""
    for item in rest:
        slot = SlotState(item, SLOT_NUMBER[item], SLOT_METHOD[item], outcome="not_run", not_run_reason="time_limit",
                         hypothesis=dict(HYPOTHESES.get(item, {})))
        await run.runner.store.begin_item(run.job.job_id, run.token, item)
        _put_slot(run, slot)
        await run.runner.store.complete_item(run.job.job_id, run.token, item)
    _sync_counts(run)
    if await _named(run):
        await _save(run)


# --------------------------------------------------------------------------- #
# Finalize (HUNT SPEC 5.2 step 4)
# --------------------------------------------------------------------------- #
async def finalize(run: Run) -> None:
    """The finished report, saved once (its private ``_final`` key holds the figures the
    later steps need), then :func:`_finish_steps`. A job resumed after the save never computes
    the report again: ``_pending`` is gone, so it would find no leads (HUNT-D43)."""
    if not await _named(run):
        # Reset or replaced since the last slot: no report, lead rows, index or metrics.
        raise _Superseded()
    if not run.finalized:
        await _finalize_report(run)
    await _finish_steps(run)


async def _finalize_report(run: Run) -> None:
    now = datetime.now(timezone.utc)
    findings = _pending(run)
    leads = sc.cap_run(sc.merge(findings), run.seed)
    try:
        lead_index = await run.store.read(LEAD_INDEX_KEY)
    except HuntStoreUnavailable as exc:
        raise _StoreDown(str(exc)) from exc
    keys = lead_index.get("keys") if isinstance(lead_index.get("keys"), dict) else {}
    sample = set(sc.review_sample([lead.key for lead in leads], run.seed))
    out: list[dict[str, Any]] = []
    for lead in leads:
        held = keys.get(lead.key)
        new = held is None
        earlier = int(held[2]) if isinstance(held, list) and len(held) > 2 else 0
        first = day_text(int(held[0])) if isinstance(held, list) and held else None
        out.append(_lead_dict(run, lead, new=new, earlier=earlier, first=first, sample=lead.key in sample))
    run.core["leads"] = out
    run.core.pop("_pending", None)
    run.core.pop("_ai_notes", None)
    history = run.core.pop("_history_days", None)
    if history is not None:
        run.core["history_days"] = int(history)
    slots = run.core.get("slots") or []
    if "time_limit" in run.flags:
        run.core["failure_code"] = "hunt_time_limit"
    state_name = _report_state(run, slots)
    if "time_limit" in run.flags and not any(s.get("outcome") != "not_run" for s in slots):
        state_name = "failed"
    run.core["state"] = state_name
    run.core["finished_at"] = _iso(now)
    _sync_counts(run)
    run.core["_final"] = {"leads": len(out), "new_leads": sum(1 for lead in out if lead.get("new")),
                          "problems": _data_problems(run), "gap": _gap(run) if state_name == "partial" else "",
                          "notified": False}
    try:
        await _save(run)
    except _StoreDown:
        # Not saved: the run ends as a stopped one (``_end``), not as a finished report.
        run.core.pop("_final", None)
        raise
    run.finalized = True


async def _finish_steps(run: Run) -> None:
    """The steps after the finished report's save, each applied once however often a job
    resumed after a restart repeats them (HUNT-D43): the lead day rows, the lead index and the
    metrics month record the run in the same write (:func:`_apply_once`), the index row is
    replaced by run id, the notice is marked sent in the report before the day ends (so a
    resume after the day ended has nothing left to send), and the day record ends once. The
    figures come from ``_final``, so a resume counts what the run counted. A run that stopped
    (``_end``, ``_final.ended``) writes no lead rows, lead index or metrics, as before: only
    its index row, its notice and the day, with the day's ending it recorded."""
    final = run.core.get("_final") if isinstance(run.core.get("_final"), dict) else {}
    ended = bool(final.get("ended"))
    leads = [lead for lead in run.core.get("leads") or [] if isinstance(lead, dict)]
    state_name = str(run.core.get("state") or "failed")
    count = int(final.get("leads", len(leads)))
    new_leads = int(final.get("new_leads") or 0)
    problems = int(final.get("problems") or 0)
    if not ended:
        await _write_lead_rows(run, leads)
        await _update_lead_index(run, leads)
    summary = _summary(run, count, new_leads, problems)
    await _update_index(run, summary)
    if not ended:
        await _update_metrics(run, leads, problems)
    if not final.get("notified"):
        await _notices(run, summary, gap=str(final.get("gap") or ""))
        final["notified"] = True
        # A stop between the notice and this save sends it once more on the resume.
        if await _named(run):
            with contextlib.suppress(_StoreDown):
                await _save(run)
    code = run.core.get("failure_code")
    if ended:
        held = final.get("day")
        day = (str(held[0]), str(held[1])) if isinstance(held, list) and len(held) == 2 else None
        await _end_day(run.state, run.store, run.params, run.run_id, run.job.job_id, state_name, code,
                       problems=problems, day=day)
        _publish_run(run.state, {"run_id": run.run_id, "state": state_name, "kind": run.params.kind,
                                 "failure_code": code})
    else:
        await _end_day(run.state, run.store, run.params, run.run_id, run.job.job_id, state_name, code,
                       leads=count, new_leads=new_leads, problems=problems)
        _publish_run(run.state, {"run_id": run.run_id, "state": state_name, "kind": run.params.kind,
                                 "leads": count, "new_leads": new_leads, "data_problems": problems})
    _drop_standup_cache()


def _ended(run: Run) -> bool:
    """Whether the stored report is a stopped run's (``_end``) rather than a finished one."""
    final = run.core.get("_final")
    return isinstance(final, dict) and bool(final.get("ended"))


def _data_problems(run: Run) -> int:
    """Skipped sources, failed sources and telemetry findings."""
    failed = {f["source_id"] for s in run.core.get("slots") or [] for f in s.get("sources_failed") or []}
    skipped = {s.source_id for s in run.sources if not s.ready}
    return len(failed | skipped) + len(run.detail.get("telemetry") or [])


def _gap(run: Run) -> str:
    """What a partial run could not read, for its notice (the sources it skipped)."""
    return ", ".join(sorted({s.name for s in run.sources if not s.ready}))[:200] or "a source or a method"


def _summary(run: Run, leads: int, new_leads: int, problems: int) -> dict[str, Any]:
    return {"run_id": run.run_id, "kind": run.params.kind, "reviewed_date": run.params.reviewed_date,
            "fire_date": run.params.fire_date, "zone": run.zone_name, "state": run.core.get("state") or "failed",
            "leads": leads, "new_leads": new_leads, "data_problems": problems,
            "started_at": run.core.get("started_at"), "finished_at": run.core.get("finished_at"),
            "failure_code": run.core.get("failure_code")}


class _Applied(Exception):
    """The document already holds this run's finalize step (a resumed job)."""


async def _apply_once(run: Run, key: str, change: Callable[[dict[str, Any]], dict[str, Any]]) -> None:
    """``change`` applied to the document ``key`` once per run: the same compare-and-set write
    adds the run to the document's ``applied_runs`` (the newest :data:`APPLIED_RUNS`), and a
    document that already holds the run is left as it is, so no stop between two steps counts
    a run twice. A store failure is skipped, as before."""
    def once(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        held = applied_runs(payload)
        if run.run_id in held:
            raise _Applied()
        out = change(payload)
        out["applied_runs"] = [*held, run.run_id][-APPLIED_RUNS:]
        return out

    with contextlib.suppress(HuntStoreUnavailable, _Applied):
        await run.store.mutate(key, once)


async def _write_lead_rows(run: Run, leads: Sequence[dict[str, Any]]) -> None:
    rows = [{"lead_id": lead["lead_id"], "run_id": run.run_id, "reviewed_date": run.params.reviewed_date,
             "entity": lead["entity"], "pair": lead["pair"], "methods": lead["methods"],
             "score_total": int((lead.get("score") or {}).get("total") or 0), "new": lead["new"],
             "review_sample": lead["review_sample"], "event_total": lead["event_total"], "state": "open"}
            for lead in leads]

    def change(payload: dict[str, Any]) -> dict[str, Any]:
        # Applied once per run, so a row of this run is already here only when a person
        # graded, promoted or suppressed its lead after the report was saved and before
        # this write (``hunt_leads.update_row`` gives the lead its row): it stays as they
        # left it, where it is, and only the run's other rows are added.
        held = [r for r in payload.get("rows") or [] if isinstance(r, dict)]
        acted = {r.get("lead_id") for r in held if r.get("run_id") == run.run_id}
        return {"reviewed_date": run.params.reviewed_date,
                "rows": [*held, *(r for r in rows if r["lead_id"] not in acted)],
                "more_in_reports": int(payload.get("more_in_reports") or 0)}

    # Once: a grade, a promotion or a suppression made since stays on its row.
    await _apply_once(run, leads_key(run.params.reviewed_date), change)


def _method_bit(family: str) -> int:
    families = ("indicators", "first_seen", "rare", "random", "library")
    return 1 << families.index(family) if family in families else 0


async def _update_lead_index(run: Run, leads: Sequence[Mapping[str, Any]]) -> None:
    """Each report lead's key seen once more (``leads`` are the report's lead entries, whose
    ``methods`` hold all of a lead's methods: one per slot, at most six)."""
    today = day_number(run.params.reviewed_date)

    def change(payload: dict[str, Any]) -> dict[str, Any]:
        keys = dict(payload.get("keys") or {}) if isinstance(payload.get("keys"), dict) else {}
        for lead in leads:
            key = str(lead.get("lead_key") or "")
            if not key:
                continue
            bits = 0
            for m in lead.get("methods") or []:
                bits |= _method_bit(sc.family_of(str(m)))
            held = keys.get(key)
            if isinstance(held, list) and len(held) >= 4:
                keys[key] = [min(int(held[0]), today), max(int(held[1]), today), int(held[2]) + 1,
                             int(held[3]) | bits]
            else:
                keys[key] = [today, today, 1, bits]
        return {"keys": keys}

    await _apply_once(run, LEAD_INDEX_KEY, change)


async def _update_index(run: Run, summary: Mapping[str, Any]) -> None:
    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        rows = [r for r in payload.get("rows") or [] if isinstance(r, dict) and r.get("run_id") != run.run_id]
        # The runs the trim dropped earlier stay listed until their documents are purged.
        return {**payload, "rows": [dict(summary), *rows]}

    with contextlib.suppress(HuntStoreUnavailable):
        await run.store.mutate(INDEX_KEY, change)
    # INT-R5: a run the 90-day index no longer lists loses its report, its lead day and its
    # metrics month documents with the trim (bounded per run; the rest at the next run).
    with contextlib.suppress(HuntStoreUnavailable):
        await run.store.purge_expired(today=datetime.now(timezone.utc).date())


#: The runs of one reviewed date whose reads, cost and seconds a month entry keeps (the
#: per-run median and 95th percentile of the Metrics tab).
METRICS_PER_RUN = 12


async def _update_metrics(run: Run, leads: Sequence[dict[str, Any]], problems: int) -> None:
    """The month document's day entry (HUNT SPEC 4.8): per method ``[leads, new, useful,
    benign, nei, sample_graded, choice_graded, promoted, investigated]`` (the grade, promote
    and investigate routes move 2 to 8, ``engine/hunt_leads.py``), the same overall in ``all``
    (each lead once), the runs per method (``mr``), the slot outcomes per slot, and each run's
    reads, cost and seconds (``per_run``, at most 12)."""
    day = run.params.reviewed_date
    slots = run.core.get("slots") or []

    def change(payload: dict[str, Any]) -> dict[str, Any]:
        methods = [str(m) for m in payload.get("methods") or []]
        days = dict(payload.get("days") or {}) if isinstance(payload.get("days"), dict) else {}
        entry = dict(days.get(day) or {})
        per = dict(entry.get("m") or {})
        runs_by = dict(entry.get("mr") or {})
        ran = [s.get("hunt_id") or _family_of_slot(int(s.get("slot") or 0)) for s in slots
               if s.get("outcome") != "not_run"]
        for method in ran:
            if method and method not in per:
                per[method] = [0] * 9
            if method:
                runs_by[method] = int(runs_by.get(method) or 0) + 1
        overall = list(entry.get("all") or [0] * 9)[:9]
        overall += [0] * (9 - len(overall))
        for lead in leads:
            overall[0] += 1
            overall[1] += 1 if lead.get("new") else 0
            for method in lead.get("methods") or []:
                row = list(per.get(method) or [0] * 9)
                row[0] += 1
                row[1] += 1 if lead.get("new") else 0
                per[method] = row
        for method in per:
            if method not in methods and len(methods) < 16:
                methods.append(method)
        outcomes = {k: dict(v) for k, v in (entry.get("outcomes") or {}).items() if isinstance(v, dict)}
        for s in slots:
            slot = outcomes.setdefault(str(s.get("slot")), {})
            slot[str(s.get("outcome"))] = int(slot.get(str(s.get("outcome")), 0)) + 1
        cost = float(run.core.get("cost_usd") or 0.0)
        per_run = [list(r) for r in entry.get("per_run") or [] if isinstance(r, list)][-(METRICS_PER_RUN - 1):]
        per_run.append([run.reads_used, round(cost, 6), round(float(run.core.get("seconds") or 0.0), 2)])
        entry.update({"m": per, "mr": runs_by, "all": overall, "runs": int(entry.get("runs") or 0) + 1,
                      "reads": int(entry.get("reads") or 0) + run.reads_used,
                      "cost": round(float(entry.get("cost") or 0.0) + cost, 6),
                      "seconds": round(float(entry.get("seconds") or 0.0) + float(run.core.get("seconds") or 0.0), 2),
                      "data_problems": int(entry.get("data_problems") or 0) + problems, "outcomes": outcomes,
                      "per_run": per_run, "missed": dict(entry.get("missed") or {})})
        days[day] = entry
        return {**payload, "methods": methods, "days": days}

    await _apply_once(run, metrics_key(day[:7]), change)


def _family_of_slot(slot: int) -> str | None:
    return {1: "indicators", 2: "first_seen", 3: "rare", 4: "random"}.get(slot)


async def _notices(run: Run, summary: Mapping[str, Any], *, gap: str | None = None) -> None:
    """The run's notice; ``gap`` is what a partial run could not read (computed from the run's
    sources when not given)."""
    from . import hunt_schedule as sched
    from .hunt_notify import notify_run

    if QUIET.get():
        return

    code = summary.get("failure_code")
    sentence = sched.failure_sentence(str(code), minutes=int(run.plan.max_minutes_per_run)) if code else ""
    if summary.get("state") != "partial":
        gap = ""
    elif not gap:
        gap = _gap(run)
    with contextlib.suppress(Exception):
        await notify_run(run.state, summary, principal=run.principal, sentence=sentence, gap=gap,
                         scheduled=run.params.kind == "scheduled")


def _drop_standup_cache() -> None:
    if QUIET.get():
        return
    with contextlib.suppress(Exception):
        from .hunt_standup import drop_cache

        drop_cache()


# --------------------------------------------------------------------------- #
# Ending a run (the day record, active_run and the job)
# --------------------------------------------------------------------------- #
async def _end_day(state: Any, store: Any, params: HuntRunParams, run_id: str, job_id: str, state_name: str,
                   code: Any, *, leads: int = 0, new_leads: int = 0, problems: int = 0,
                   day: tuple[str, str] | None = None) -> None:
    """Clear ``active_run`` (when it still names this run) and end the day record; a day
    that becomes ``missed`` (Demo) writes its ``hunt.day_missed`` row (4.8.1)."""
    from . import hunt_schedule as sched

    now = datetime.now(timezone.utc)
    pending = {"fire": None, "generation": 0}

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any] | None:
        if not payload:
            return None
        doc = sched.with_defaults(payload)
        active = doc.get("active_run")
        if isinstance(active, dict) and active.get("run_id") == run_id:
            doc["active_run"] = None
        fire = params.fire_date
        if fire:
            record = sched.day_record(doc, fire)
            if record is not None and record.get("run_id") == run_id and record.get("state") in ("claimed", "running"):
                record["state"], record["reason"] = (day or (state_name, code))
                record["finished_at"] = sched.iso(now)
                record["job_id"] = job_id
                record["leads"], record["new_leads"], record["data_problems"] = leads, new_leads, problems
                if record["state"] == "missed":
                    record["audit_pending"] = True
                    pending["fire"], pending["generation"] = fire, int(doc.get("generation") or 0)
        return doc

    try:
        raw, _rev = await store.read_doc(SCHEDULE_KEY)
        if not raw:
            return
        await store.mutate(SCHEDULE_KEY, change)
    except HuntStoreUnavailable:
        logger.warning("daily event review %s: the schedule could not be updated; the loop repairs it", run_id)
        return
    if pending["fire"]:
        with contextlib.suppress(Exception):
            await sched._flush_day_row(state, store, int(pending["generation"]), str(pending["fire"]))
    if QUIET.get():
        return
    with contextlib.suppress(Exception):
        sched.publish_schedule(state, sched.with_defaults(await store.read(SCHEDULE_KEY)), now=now)


async def _end_superseded_day(state: Any, params: HuntRunParams) -> None:
    """A run the schedule no longer names (a reset, a newer run) ends its own day by run id
    when the day record still names it unfinished: ``failed (cancelled)`` with its
    ``hunt.day_failed`` row (BS-4). Nothing when the schedule is gone (a factory reset)."""
    from . import hunt_schedule as sched

    if not params.fire_date:
        return
    store = state.hunt_store
    now = datetime.now(timezone.utc)
    ended = {"value": False, "generation": 0}

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any] | None:
        if not payload:
            return None
        doc = sched.with_defaults(payload)
        ended["value"] = sched.end_run_day(doc, run_id=params.run_id, fire_date=params.fire_date, now=now)
        ended["generation"] = int(doc.get("generation") or 0)
        return doc

    try:
        raw, _rev = await store.read_doc(SCHEDULE_KEY)
        if not raw:
            return
        await store.mutate(SCHEDULE_KEY, change)
    except HuntStoreUnavailable:
        logger.warning("daily event review %s: the superseded day could not be ended; the loop repairs it",
                       params.run_id)
        return
    if ended["value"]:
        with contextlib.suppress(Exception):
            await sched._flush_day_row(state, store, int(ended["generation"]), str(params.fire_date))  # noqa: SLF001


async def _finalized_run(runner: Any, job: Any, token: str, params: HuntRunParams, run: Run | None) -> Run | None:
    """The run when its finished report is saved (finalize's ``_final``), else ``None``: the
    run in hand, or, when it stopped before its run was built (a resumed job's first
    checkpoint, the schedule's checks), the stored report's."""
    if run is not None:
        return run if run.finalized else None
    try:
        found = await runner.state.hunt_store.read_report(params.run_id)
    except HuntStoreUnavailable:
        return None
    if found is None or not isinstance(found[0].get("_final"), dict):
        return None
    finished = _new_run(runner, job, token, params, {})
    finished.core, finished.detail = dict(found[0]), dict(found[1])
    finished.finalized = True
    _restore_counts(finished)
    return finished


async def _complete(runner: Any, job: Any, token: str, run: Run) -> None:
    """End a run whose finished report finalize saved, whatever stopped it since (a restart,
    then a cancellation, Demo Mode, an owner check or the schedule turned off): its reads are
    done, so the steps left run while the schedule still names it (each applies once) and the
    job ends with the report's state. The report is never rewritten (HUNT-D43)."""
    if await _named(run):
        await _finish_steps(run)
    await _finish_job(runner, job, token, _job_status(run), code=run.core.get("failure_code"), run=run)


async def _end(runner: Any, job: Any, token: str, params: HuntRunParams, run: Run | None, *, state_name: str,
               code: str, job_status: Any = None, day: tuple[str, str] | None = None) -> None:
    """End a run that stopped: its report (kept with what it read) reads ``failed`` with the
    code, the day record and ``active_run`` are ended, the job finishes. A run whose finished
    report is already saved is completed instead (:func:`_complete`)."""
    finished = await _finalized_run(runner, job, token, params, run)
    if finished is not None:
        await _complete(runner, job, token, finished)
        return
    state = runner.state
    status = job_status or JobStatus.FAILED
    if run is not None and run.core and await _named(run):
        run.core["state"], run.core["failure_code"] = state_name, code
        run.core["finished_at"] = _iso(datetime.now(timezone.utc))
        findings = _pending(run)
        if findings:
            run.core["leads"] = _provisional_leads(run, findings)
        run.core.pop("_pending", None)
        run.core.pop("_history_days", None)
        _sync_counts(run)
        # Saved as ended: a job resumed after a restart (the stop's cause gone by then) runs
        # no more methods and never rewrites this report; it finishes the steps below with
        # the job status and the day's ending recorded here (HUNT-D43).
        run.core["_final"] = {"ended": True, "leads": len(run.core.get("leads") or []), "new_leads": 0,
                              "problems": _data_problems(run), "gap": "", "notified": False,
                              "job_status": status.value, "day": list(day) if day else None}
        with contextlib.suppress(_StoreDown):
            await _save(run)
        run.finalized = True
        await _finish_steps(run)
        await _finish_job(runner, job, token, status, code=code, run=run)
        return
    await _end_day(state, state.hunt_store, params, params.run_id, job.job_id, state_name, code, day=day)
    _publish_run(state, {"run_id": params.run_id, "state": state_name, "kind": params.kind,
                         "failure_code": code})
    await _finish_job(runner, job, token, status, code=code, run=run)


async def _finish_job(runner: Any, job: Any, token: str, status: Any, *, code: Any = None,
                      run: Run | None = None) -> None:
    """The job ends with the report's state mapped (HUNT-D43)."""
    from ..models import JobResult
    from . import hunt_schedule as sched

    current = await runner.store.get(job.job_id)
    if current is None or current.status != JobStatus.RUNNING or current.lease_token != token:
        return
    counts: dict[str, int] = {}
    if run is not None and run.core:
        counts = {"slots": len(run.core.get("slots") or []), "leads": len(run.core.get("leads") or []),
                  "reads": int(run.reads_used)}
    error = None
    if code and status != JobStatus.SUCCEEDED:
        error = f"{code}: {sched.failure_sentence(str(code), minutes=int(runner.state.prefs.hunting.max_minutes_per_run))}"
        if code == "job_demo_mode":
            error = "job_demo_mode: Demo Mode was on."
    await runner._finish(current, token, status, result=JobResult(kind="hunt_run", counts=counts), error=error)


__all__ = [
    "FIRST_SEEN_KINDS", "HYPOTHESES", "ManualRunRefused", "RARE_FIELDS", "ROTATION_OVERRIDE", "Run", "SLOT_ITEMS",
    "SlotState", "compile_for", "finalize", "indicator_groups", "rare_field", "rotation_override", "run_job",
    "start_manual",
]

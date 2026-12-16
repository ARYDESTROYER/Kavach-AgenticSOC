"""The runbook trial store (Round 17).

One KV namespace, :data:`~app.constants.RUNBOOK_TRIALS_NS` (the zero-migration KV
pattern, #12: no new index, table or migration). Every document carries a fixed set of
``runbook_trial_``-prefixed top-level fields and the KV ``_rev``; its content is one
opaque canonical-JSON string, so runbook ids, case ids, rule names and dates never
become Elasticsearch field names (the config index maps new fields with date
detection). ``runbook_trial_store`` names the namespace on every document so a reset
can find them all.

Keys:

* ``index``: the runbooks with a trial that has not ended (a hint for listing the
  active trials; each trial document stays the authority), and since Round 19 its
  ``recent`` hint: the runbooks whose trial ended in the last 90 days, with the end
  time (at most 50; absent in a store written before Round 19, which the trials
  overview backfills once).
* ``trial:<runbook_id>``: the current trial (or none) and the last
  :data:`HISTORY_MAX` ended ones, newest first; at most :data:`TRIAL_DOC_MAX_BYTES`.
* ``rec:<trial_id>:<page>``: up to :data:`RECORDS_PER_PAGE` sampled cases a page, pages
  0 to :data:`MAX_PAGES` - 1, at most :data:`PAGE_MAX_BYTES` each: 2,000 records a trial.
  A full trial stops sampling (``complete``); a record is never evicted, so the evidence
  a reading rests on never silently shrinks.
* ``day:<slot>``: one operator day of counts (the global separate-investigation count,
  the blind review requests, and per trial its population, samples, skips by reason and
  whether its daily cap was reached), in a ring of :data:`DAY_SLOTS` slots; each
  document carries its date, so a slot reused by a later day reads as empty.

Every write is a strict compare-and-set on ``_rev`` with a confirming re-read on
conflict. The store never touches a case: it holds trial bookkeeping only, which is
never read by ``case_manager.decide()`` (#3) and never by a model (#7, #9). The Demo
stack has its own instance over the Demo KV; the real store is never swapped.
"""

from __future__ import annotations

import asyncio
import copy
import json
import logging
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable, Iterable

from pydantic import ValidationError

from ..constants import (
    RUNBOOK_TRIALS_DAY_KEY_PREFIX,
    RUNBOOK_TRIALS_NS,
    RUNBOOK_TRIALS_RECORDS_KEY_PREFIX,
    RUNBOOK_TRIALS_TRIAL_KEY_PREFIX,
)
from ..models import RunbookTrialMeta, RunbookTrialRecord

logger = logging.getLogger("tlsoc.stores.runbook_trials")

#: The fixed top-level fields (with ``_rev``) a document of this namespace may carry.
STORE_FIELD = "runbook_trial_store"
SCHEMA_FIELD = "runbook_trial_schema"
TRIAL_JSON_FIELD = "runbook_trial_json"
RECORDS_JSON_FIELD = "runbook_trial_records_json"
DAY_JSON_FIELD = "runbook_trial_day_json"
INDEX_JSON_FIELD = "runbook_trial_index_json"
TOP_LEVEL_FIELDS = frozenset({
    STORE_FIELD, SCHEMA_FIELD, TRIAL_JSON_FIELD, RECORDS_JSON_FIELD, DAY_JSON_FIELD,
    INDEX_JSON_FIELD, "_rev",
})
SCHEMA = 1
INDEX_KEY = "index"

HISTORY_MAX = 20
TRIAL_DOC_MAX_BYTES = 64 * 1024
RECORDS_PER_PAGE = 250
MAX_PAGES = 8
MAX_RECORDS = RECORDS_PER_PAGE * MAX_PAGES
PAGE_MAX_BYTES = 512 * 1024
DAY_SLOTS = 120
CAS_RETRIES = 8
#: Round 19: the ``recent`` hint keeps trials ended in the last 90 days, at most 50.
RECENT_DAYS = 90
RECENT_MAX = 50
#: Round 19: day documents read at once (``load_days``).
DAY_READ_CONCURRENCY = 8


class RunbookTrialsUnavailable(RuntimeError):
    """The trial store could not be read or written (an outage, or a malformed
    document)."""


class TrialStateError(RuntimeError):
    """A trial transition that the stored state does not allow (a trial is already
    running on this runbook, or there is none to end)."""


class TrialLimitError(RuntimeError):
    """``runbooks.trial.max_active_trials`` trials are already running."""


def _canonical(payload: Any) -> str:
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def trial_key(runbook_id: str) -> str:
    return f"{RUNBOOK_TRIALS_TRIAL_KEY_PREFIX}{runbook_id}"


def records_key(trial_id: str, page: int) -> str:
    return f"{RUNBOOK_TRIALS_RECORDS_KEY_PREFIX}{trial_id}:{int(page)}"


def day_slot(day: str) -> int:
    """The ring slot of an ISO day (``YYYY-MM-DD``)."""
    return date.fromisoformat(day[:10]).toordinal() % DAY_SLOTS


def day_key(day: str) -> str:
    return f"{RUNBOOK_TRIALS_DAY_KEY_PREFIX}{day_slot(day)}"


def _rev(doc: Any) -> int:
    try:
        return max(0, int((doc or {}).get("_rev", 0) or 0))
    except (TypeError, ValueError, AttributeError):
        return 0


# --------------------------------------------------------------------------- #
# Decoded documents
# --------------------------------------------------------------------------- #
@dataclass
class TrialDoc:
    """``trial:<runbook_id>``: the current trial and the ended ones, newest first."""

    runbook_id: str
    current: RunbookTrialMeta | None = None
    history: list[RunbookTrialMeta] = field(default_factory=list)
    rev: int = 0

    def to_json(self) -> str:
        history = list(self.history[:HISTORY_MAX])
        while True:
            text = _canonical({
                "schema": SCHEMA,
                "runbook_id": self.runbook_id,
                "current": self.current.model_dump(mode="json") if self.current else None,
                "history": [m.model_dump(mode="json") for m in history],
            })
            if len(text.encode("utf-8")) <= TRIAL_DOC_MAX_BYTES or not history:
                self.history = history
                return text
            history = history[:-1]  # the oldest ended trial goes first

    @classmethod
    def from_doc(cls, runbook_id: str, doc: Any) -> "TrialDoc":
        if doc is None:
            return cls(runbook_id=runbook_id)
        raw = doc.get(TRIAL_JSON_FIELD) if isinstance(doc, dict) else None
        if raw in (None, ""):
            return cls(runbook_id=runbook_id, rev=_rev(doc))
        try:
            parsed = json.loads(raw) if isinstance(raw, str) else None
            if not isinstance(parsed, dict):
                raise ValueError("not an object")
            current = parsed.get("current")
            meta = RunbookTrialMeta.model_validate(current) if isinstance(current, dict) else None
            history = [
                RunbookTrialMeta.model_validate(item)
                for item in (parsed.get("history") or []) if isinstance(item, dict)
            ]
        except (ValueError, ValidationError) as exc:
            raise RunbookTrialsUnavailable("The runbook trial document is malformed.") from exc
        return cls(runbook_id=runbook_id, current=meta, history=history[:HISTORY_MAX], rev=_rev(doc))

    def to_doc(self) -> dict[str, Any]:
        return {STORE_FIELD: RUNBOOK_TRIALS_NS, SCHEMA_FIELD: SCHEMA, TRIAL_JSON_FIELD: self.to_json()}

    def find(self, trial_id: str) -> RunbookTrialMeta | None:
        if self.current is not None and self.current.trial_id == trial_id:
            return self.current
        return next((m for m in self.history if m.trial_id == trial_id), None)


@dataclass
class RecordsPage:
    """``rec:<trial_id>:<page>``: up to :data:`RECORDS_PER_PAGE` records."""

    trial_id: str
    page: int
    records: list[RunbookTrialRecord] = field(default_factory=list)
    rev: int = 0

    def to_json(self) -> str:
        return _canonical({
            "schema": SCHEMA, "trial_id": self.trial_id, "page": self.page,
            "records": [r.model_dump(mode="json") for r in self.records],
        })

    def to_doc(self) -> dict[str, Any]:
        return {STORE_FIELD: RUNBOOK_TRIALS_NS, SCHEMA_FIELD: SCHEMA, RECORDS_JSON_FIELD: self.to_json()}

    def fits(self, record: RunbookTrialRecord) -> bool:
        if len(self.records) >= RECORDS_PER_PAGE:
            return False
        probe = RecordsPage(self.trial_id, self.page, [*self.records, record])
        return len(probe.to_json().encode("utf-8")) <= PAGE_MAX_BYTES

    @classmethod
    def from_doc(cls, trial_id: str, page: int, doc: Any) -> "RecordsPage":
        if doc is None:
            return cls(trial_id=trial_id, page=page)
        raw = doc.get(RECORDS_JSON_FIELD) if isinstance(doc, dict) else None
        if raw in (None, ""):
            return cls(trial_id=trial_id, page=page, rev=_rev(doc))
        try:
            parsed = json.loads(raw) if isinstance(raw, str) else None
            if not isinstance(parsed, dict):
                raise ValueError("not an object")
            records = [
                RunbookTrialRecord.model_validate(item)
                for item in (parsed.get("records") or []) if isinstance(item, dict)
            ]
        except (ValueError, ValidationError) as exc:
            raise RunbookTrialsUnavailable("A runbook trial records page is malformed.") from exc
        return cls(trial_id=trial_id, page=page, records=records, rev=_rev(doc))


@dataclass
class DayDoc:
    """``day:<slot>``: one operator day of counts. ``trials`` maps a trial id to
    ``{"population", "sampled", "skipped": {reason: n}, "cap_reached"}``."""

    day: str
    shadows: int = 0
    reviews: int = 0
    trials: dict[str, dict[str, Any]] = field(default_factory=dict)
    rev: int = 0
    #: Round 19: the slot holds another day (this day's counts left the ring).
    foreign: bool = False

    def trial(self, trial_id: str) -> dict[str, Any]:
        entry = self.trials.setdefault(trial_id, {})
        entry.setdefault("population", 0)
        entry.setdefault("sampled", 0)
        entry.setdefault("skipped", {})
        entry.setdefault("cap_reached", False)
        return entry

    def population(self, trial_id: str) -> int:
        return int((self.trials.get(trial_id) or {}).get("population", 0) or 0)

    def sampled(self, trial_id: str) -> int:
        return int((self.trials.get(trial_id) or {}).get("sampled", 0) or 0)

    def to_json(self) -> str:
        return _canonical({
            "schema": SCHEMA, "day": self.day, "shadows": self.shadows, "reviews": self.reviews,
            "trials": self.trials,
        })

    def to_doc(self) -> dict[str, Any]:
        return {STORE_FIELD: RUNBOOK_TRIALS_NS, SCHEMA_FIELD: SCHEMA, DAY_JSON_FIELD: self.to_json()}

    @classmethod
    def from_doc(cls, day: str, doc: Any) -> "DayDoc":
        """The counts of ``day``; a slot that holds another day reads as empty (keeping
        its revision, so the next write replaces it)."""
        rev = _rev(doc)
        raw = doc.get(DAY_JSON_FIELD) if isinstance(doc, dict) else None
        if raw in (None, ""):
            return cls(day=day, rev=rev)
        try:
            parsed = json.loads(raw) if isinstance(raw, str) else None
            if not isinstance(parsed, dict):
                raise ValueError("not an object")
        except ValueError as exc:
            raise RunbookTrialsUnavailable("A runbook trial day document is malformed.") from exc
        if str(parsed.get("day") or "") != day:
            return cls(day=day, rev=rev, foreign=True)
        trials = parsed.get("trials") if isinstance(parsed.get("trials"), dict) else {}
        return cls(
            day=day, shadows=int(parsed.get("shadows", 0) or 0), reviews=int(parsed.get("reviews", 0) or 0),
            trials={str(k): dict(v) for k, v in trials.items() if isinstance(v, dict)}, rev=rev,
        )


@dataclass
class _IndexDoc:
    """``index``: the running trials (``active``) and the Round 19 ``recent`` hint
    (None when the stored document has no such key)."""

    active: dict[str, str]
    recent: dict[str, str] | None = None
    rev: int = 0

    def to_doc(self) -> dict[str, Any]:
        payload: dict[str, Any] = {"schema": SCHEMA, "active": dict(sorted(self.active.items()))}
        if self.recent is not None:
            payload["recent"] = dict(sorted(self.recent.items()))
        return {STORE_FIELD: RUNBOOK_TRIALS_NS, SCHEMA_FIELD: SCHEMA, INDEX_JSON_FIELD: _canonical(payload)}


def _decode_index(raw: Any) -> _IndexDoc:
    text = raw.get(INDEX_JSON_FIELD) if isinstance(raw, dict) else None
    active: dict[str, str] = {}
    recent: dict[str, str] | None = None
    if text:
        try:
            parsed = json.loads(text)
        except ValueError:
            parsed = None
        if isinstance(parsed, dict):
            if isinstance(parsed.get("active"), dict):
                active = {str(k): str(v) for k, v in parsed["active"].items()}
            if isinstance(parsed.get("recent"), dict):
                recent = {str(k): str(v) for k, v in parsed["recent"].items()}
    return _IndexDoc(active=active, recent=recent, rev=_rev(raw))


def _moment(value: str) -> datetime | None:
    try:
        parsed = datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def prune_recent(recent: dict[str, str], *, now: datetime | None = None) -> dict[str, str]:
    """``recent`` without the entries older than :data:`RECENT_DAYS` (or unreadable),
    the newest :data:`RECENT_MAX` kept."""
    cutoff = (now or datetime.now(timezone.utc)) - timedelta(days=RECENT_DAYS)
    kept = []
    for runbook_id, ended_at in recent.items():
        moment = _moment(ended_at)
        if moment is not None and moment >= cutoff:
            kept.append((moment, runbook_id, ended_at))
    kept.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return {runbook_id: ended_at for _m, runbook_id, ended_at in kept[:RECENT_MAX]}


# --------------------------------------------------------------------------- #
# The store
# --------------------------------------------------------------------------- #
class RunbookTrialStore:
    """Strict compare-and-set trial bookkeeping over one KV (the real KV, or the Demo
    stack's own). Its lock serialises in-process writes; ``_rev`` covers another
    process."""

    def __init__(self, kv: Any) -> None:
        self.kv = kv
        self.lock = asyncio.Lock()

    # -- raw access --------------------------------------------------------- #
    async def _get(self, key: str) -> dict[str, Any] | None:
        getter = getattr(self.kv, "get_strict", None) or self.kv.get
        try:
            value = await getter(RUNBOOK_TRIALS_NS, key)
        except Exception as exc:  # noqa: BLE001 (an outage is reported, never guessed)
            raise RunbookTrialsUnavailable("The runbook trial store could not be read.") from exc
        return copy.deepcopy(value)

    async def _put_if(self, key: str, value: dict[str, Any], expected_rev: int) -> bool:
        writer = getattr(self.kv, "put_if_strict", None) or getattr(self.kv, "put_if", None)
        if writer is None:
            raise RunbookTrialsUnavailable("The KV store has no compare-and-set.")
        try:
            return bool(await writer(RUNBOOK_TRIALS_NS, key, value, expected_rev))
        except Exception as exc:  # noqa: BLE001
            raise RunbookTrialsUnavailable("The runbook trial store could not be saved.") from exc

    async def _mutate(self, key: str, decode: Callable[[Any], Any], change: Callable[[Any], Any | None]) -> Any | None:
        """Apply ``change`` to the decoded document with strict compare-and-set and a
        confirming re-read on conflict. ``change`` returns ``None`` to write nothing."""
        for _attempt in range(CAS_RETRIES):
            raw = await self._get(key)
            current = decode(raw)
            proposed = change(copy.deepcopy(current))
            if proposed is None:
                return None
            doc = proposed.to_doc()
            doc["_rev"] = current.rev + 1
            if await self._put_if(key, doc, current.rev):
                proposed.rev = current.rev + 1
                return proposed
        raise RunbookTrialsUnavailable("The runbook trial store changed too quickly; retry.")

    # -- trials ------------------------------------------------------------- #
    async def load_trial_doc(self, runbook_id: str) -> TrialDoc:
        return TrialDoc.from_doc(runbook_id, await self._get(trial_key(runbook_id)))

    async def current(self, runbook_id: str) -> RunbookTrialMeta | None:
        """The runbook's current trial (active or complete), or None."""
        return (await self.load_trial_doc(runbook_id)).current

    async def update_trial_doc(self, runbook_id: str, change: Callable[[TrialDoc], TrialDoc | None]) -> TrialDoc | None:
        return await self._mutate(
            trial_key(runbook_id), lambda raw: TrialDoc.from_doc(runbook_id, raw), change,
        )

    async def _index(self) -> dict[str, str]:
        return _decode_index(await self._get(INDEX_KEY)).active

    async def recent_hint(self) -> dict[str, str] | None:
        """Round 19: the ``recent`` hint (runbook id to the end time of its newest trial
        ended in the last 90 days), or None when the index has no such key (a store
        written before Round 19, or rewritten by an older build): the trials overview
        then backfills it."""
        return _decode_index(await self._get(INDEX_KEY)).recent

    async def set_recent(self, recent: dict[str, str], *, now: datetime | None = None) -> None:
        """Store the ``recent`` hint (the overview's one-time backfill), pruned."""
        pruned = prune_recent(recent, now=now)
        await self._set_index(lambda active: active, recent_change=lambda _current: pruned)

    async def _set_index(
        self,
        change: Callable[[dict[str, str]], dict[str, str] | None],
        *,
        recent_change: Callable[[dict[str, str] | None], dict[str, str] | None] | None = None,
    ) -> None:
        """Change the ``active`` map (and, with ``recent_change``, the ``recent`` hint;
        it receives None when the key is absent and returns None to leave it absent).
        A rewrite keeps ``recent`` as stored (Round 19)."""
        def apply(current: _IndexDoc) -> _IndexDoc | None:
            proposed = change(dict(current.active))
            active = current.active if proposed is None else proposed
            recent = current.recent
            if recent_change is not None:
                recent = recent_change(dict(current.recent) if current.recent is not None else None)
            if active == current.active and recent == current.recent:
                return None
            current.active = active
            current.recent = recent
            return current

        await self._mutate(INDEX_KEY, _decode_index, apply)

    async def ensure_indexed(self, runbook_id: str, trial_id: str) -> bool:
        """Round 19 (D4): add ``trial_id`` to the running trials' index when it is the
        runbook's current trial and has not ended (a start whose index write failed
        after its trial write landed). Returns False when it is not the current trial;
        raises :class:`RunbookTrialsUnavailable` when the store cannot be read or saved."""
        current = (await self.load_trial_doc(runbook_id)).current
        if current is None or current.trial_id != trial_id or current.phase == "ended":
            return False
        await self._set_index(lambda active: {**active, runbook_id: trial_id})
        return True

    async def active_trials(self) -> list[RunbookTrialMeta]:
        """Every trial that has not ended, read from each runbook's trial document (the
        index is a hint; a stale entry is dropped)."""
        out: list[RunbookTrialMeta] = []
        stale: list[str] = []
        for runbook_id, trial_id in sorted((await self._index()).items()):
            current = await self.current(runbook_id)
            if current is not None and current.phase != "ended" and current.trial_id == trial_id:
                out.append(current)
            else:
                stale.append(runbook_id)
        if stale:
            try:
                await self._set_index(lambda active: {k: v for k, v in active.items() if k not in stale})
            except RunbookTrialsUnavailable as exc:  # a hint; the next read repairs it
                logger.warning("Runbook trial index repair skipped: %s", exc)
        return out

    async def runbook_trials_running(self) -> list[RunbookTrialMeta]:
        """Round 20 (LOGS SPEC 4.13): the running trials of runbooks only, the ones
        ``runbooks.trial.max_active_trials`` counts (the investigator log access comparison,
        subject ``investigator_mode``, is never counted)."""
        return [m for m in await self.active_trials() if m.subject == "runbook"]

    async def start(self, meta: RunbookTrialMeta, *, max_active: int) -> TrialDoc:
        """Store ``meta`` as the runbook's current trial. Raises :class:`TrialStateError`
        when the runbook already has one that has not ended, and
        :class:`TrialLimitError` when ``max_active`` runbook trials are running. Round 20
        (LOGS SPEC 4.13): only runbook trials count against ``max_active``, and the
        investigator log access comparison (subject ``investigator_mode``) starts without
        that count."""
        async with self.lock:
            if meta.subject == "runbook":
                running = [m for m in await self.runbook_trials_running() if m.runbook_id != meta.runbook_id]
                if len(running) >= int(max_active):
                    raise TrialLimitError(f"{len(running)} trials are already running.")

            def change(doc: TrialDoc) -> TrialDoc:
                if doc.current is not None and doc.current.phase != "ended":
                    raise TrialStateError("This runbook already has a trial.")
                if doc.current is not None:
                    doc.history.insert(0, doc.current)
                doc.current = meta
                return doc

            saved = await self.update_trial_doc(meta.runbook_id, change)
            assert saved is not None
            await self._set_index(lambda active: {**active, meta.runbook_id: meta.trial_id})
            return saved

    async def end(self, runbook_id: str, ended_meta: RunbookTrialMeta) -> TrialDoc | None:
        """Move the current trial, ended as ``ended_meta`` (the same trial id), into the
        history. Returns None when the runbook has no such current trial."""
        if ended_meta.phase != "ended":
            raise TrialStateError("Only an ended trial can be stored as ended.")
        async with self.lock:
            def change(doc: TrialDoc) -> TrialDoc | None:
                if doc.current is None or doc.current.trial_id != ended_meta.trial_id:
                    return None
                doc.history.insert(0, ended_meta)
                doc.current = None
                return doc

            saved = await self.update_trial_doc(runbook_id, change)
            ended_at = str(ended_meta.ended_at or "")

            def recent(current: dict[str, str] | None) -> dict[str, str] | None:
                # An absent hint stays absent (the overview backfills it whole, so this
                # trial is found there too).
                if current is None or saved is None or not ended_at:
                    return current
                return prune_recent({**current, runbook_id: ended_at})

            await self._set_index(lambda active: {k: v for k, v in active.items() if k != runbook_id},
                                  recent_change=recent)
            return saved

    async def update_current(
        self, runbook_id: str, trial_id: str, change: Callable[[RunbookTrialMeta], RunbookTrialMeta | None],
    ) -> RunbookTrialMeta | None:
        """Change the current trial (its counters, phase or last reading) when it is
        still ``trial_id``. Returns the saved trial, or None."""
        def apply(doc: TrialDoc) -> TrialDoc | None:
            if doc.current is None or doc.current.trial_id != trial_id:
                return None
            proposed = change(doc.current.model_copy(deep=True))
            if proposed is None:
                return None
            doc.current = proposed
            return doc

        saved = await self.update_trial_doc(runbook_id, apply)
        return saved.current if saved is not None else None

    # -- records ------------------------------------------------------------ #
    async def load_page(self, trial_id: str, page: int) -> RecordsPage:
        return RecordsPage.from_doc(trial_id, page, await self._get(records_key(trial_id, page)))

    async def records(self, trial_id: str) -> list[RunbookTrialRecord]:
        """Every record of a trial, oldest first (at most :data:`MAX_PAGES` reads)."""
        out: list[RunbookTrialRecord] = []
        for page in range(MAX_PAGES):
            loaded = await self.load_page(trial_id, page)
            if not loaded.records and loaded.rev == 0:
                break
            out.extend(loaded.records)
        return out

    async def append_record(self, record: RunbookTrialRecord, *, start_page: int = 0) -> int | None:
        """Append ``record`` to the first page with room from ``start_page``. Returns the
        page it landed on, or None when the trial's record bound is reached (the caller
        stops sampling; nothing is evicted). A record id already stored is not added
        twice (the existing page is returned)."""
        for page in range(max(0, int(start_page)), MAX_PAGES):
            outcome: dict[str, Any] = {}

            def change(current: RecordsPage) -> RecordsPage | None:
                if any(r.record_id == record.record_id for r in current.records):
                    outcome["dup"] = True
                    return None
                if not current.fits(record):
                    outcome["full"] = True
                    return None
                current.records.append(record)
                return current

            saved = await self._mutate(
                records_key(record.trial_id, page),
                lambda raw, p=page: RecordsPage.from_doc(record.trial_id, p, raw), change,
            )
            if saved is not None or outcome.get("dup"):
                return page
        return None

    async def records_full(self, trial_id: str) -> bool:
        last = await self.load_page(trial_id, MAX_PAGES - 1)
        return len(last.records) >= RECORDS_PER_PAGE or (
            bool(last.records) and len(last.to_json().encode("utf-8")) >= PAGE_MAX_BYTES
        )

    async def update_record(
        self, trial_id: str, record_id: str,
        change: Callable[[RunbookTrialRecord], RunbookTrialRecord | None], *, page_hint: int | None = None,
    ) -> RunbookTrialRecord | None:
        """Change one record in place (the separate investigation's result, a review
        id, an exclusion). Returns the saved record, or None when it is not stored."""
        pages = list(range(MAX_PAGES))
        if page_hint is not None and 0 <= int(page_hint) < MAX_PAGES:
            pages.remove(int(page_hint))
            pages.insert(0, int(page_hint))
        for page in pages:
            found: dict[str, RunbookTrialRecord] = {}

            def apply(current: RecordsPage) -> RecordsPage | None:
                for index, existing in enumerate(current.records):
                    if existing.record_id == record_id:
                        proposed = change(existing.model_copy(deep=True))
                        if proposed is None:
                            return None
                        current.records[index] = proposed
                        found["record"] = proposed
                        return current
                return None

            await self._mutate(records_key(trial_id, page), lambda raw, p=page: RecordsPage.from_doc(trial_id, p, raw), apply)
            if "record" in found:
                return found["record"]
        return None

    async def sweep_pending(self, trial_id: str, *, reason: str) -> int:
        """Mark every record still waiting for its separate investigation as excluded
        with ``reason`` (``lost_on_restart`` at startup: the process-local queue did not
        survive, and a lost record is counted, never silently dropped). Returns how many
        were marked."""
        marked = 0
        for page in range(MAX_PAGES):
            counted: dict[str, int] = {"n": 0}

            def apply(current: RecordsPage) -> RecordsPage | None:
                n = 0
                for index, record in enumerate(current.records):
                    if record.shadow.status == "pending" and not record.excluded:
                        current.records[index] = record.model_copy(update={
                            "excluded": True, "exclusion_reason": reason,
                        })
                        n += 1
                counted["n"] = n
                return current if n else None

            loaded = await self.load_page(trial_id, page)
            if not loaded.records and loaded.rev == 0:
                break
            await self._mutate(records_key(trial_id, page), lambda raw, p=page: RecordsPage.from_doc(trial_id, p, raw), apply)
            marked += counted["n"]
        return marked

    # -- days --------------------------------------------------------------- #
    async def load_day(self, day: str) -> DayDoc:
        return DayDoc.from_doc(day, await self._get(day_key(day)))

    async def load_days(self, days: Iterable[str]) -> dict[str, DayDoc]:
        """Round 19: the day documents of ``days`` (eight reads at a time); a day whose
        slot holds another day reads empty with ``foreign`` set."""
        wanted = list(dict.fromkeys(days))
        gate = asyncio.Semaphore(DAY_READ_CONCURRENCY)

        async def one(day: str) -> DayDoc:
            async with gate:
                return await self.load_day(day)

        loaded = await asyncio.gather(*(one(day) for day in wanted))
        return dict(zip(wanted, loaded))

    async def update_day(self, day: str, change: Callable[[DayDoc], DayDoc | None]) -> DayDoc | None:
        def apply(current: DayDoc) -> DayDoc | None:
            if current.day != day:
                current = DayDoc(day=day, rev=current.rev)
            return change(current)

        return await self._mutate(day_key(day), lambda raw: DayDoc.from_doc(day, raw), apply)

    # -- export ------------------------------------------------------------- #
    async def export_rows(self, runbook_ids: list[str]) -> list[dict[str, Any]]:
        """The trials of ``runbook_ids`` and their records as plain data (ids, codes,
        counts and the arms' verdicts and actions; never a log value), for the data
        export."""
        rows: list[dict[str, Any]] = []
        for runbook_id in runbook_ids:
            doc = await self.load_trial_doc(runbook_id)
            metas = ([doc.current] if doc.current else []) + doc.history
            for meta in metas:
                rows.append({
                    "kind": "trial", **meta.model_dump(mode="json"),
                })
                for record in await self.records(meta.trial_id):
                    rows.append({"kind": "record", **record.model_dump(mode="json")})
        return rows


__all__ = [
    "CAS_RETRIES", "DAY_JSON_FIELD", "DAY_SLOTS", "HISTORY_MAX", "INDEX_JSON_FIELD", "INDEX_KEY",
    "RECENT_DAYS", "RECENT_MAX", "prune_recent",
    "MAX_PAGES", "MAX_RECORDS", "PAGE_MAX_BYTES", "RECORDS_JSON_FIELD", "RECORDS_PER_PAGE",
    "SCHEMA", "SCHEMA_FIELD", "STORE_FIELD", "TOP_LEVEL_FIELDS", "TRIAL_DOC_MAX_BYTES",
    "TRIAL_JSON_FIELD", "DayDoc", "RecordsPage", "RunbookTrialStore", "RunbookTrialsUnavailable",
    "TrialDoc", "TrialLimitError", "TrialStateError", "day_key", "day_slot", "records_key",
    "trial_key",
]

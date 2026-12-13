"""Bounded case members and the event activity attach buffer (Round 19 EVR, D16, C05, C16, C41).

A busy candidate (a DNS server adding 100,000 events a day) must not grow its case document without
bound, and must not save, refresh the index and nudge every open Case Manager on every poll.

* :func:`merge_members` is THE member merge of every case builder and the attach path: it keeps the
  newest :data:`~app.constants.CASE_MEMBER_KEYS_MAX` keys, ids and event times (parallel lists), counts
  every distinct member in ``member_count``, and remembers the newest EVICTED event time
  (``member_floor_millis``) so a window re-read of an evicted event is never counted again, while a late
  event newer than every evicted one still attaches.
* :func:`append_attach_history` keeps one ``attach`` history entry per UTC hour and folds entries beyond
  :data:`~app.constants.CASE_ATTACH_HOURS_MAX` into one rolled-up entry.
* :class:`EventAttachBuffer` holds new members of an event activity case between saves (at most every
  ``events_routing.attach_save_seconds``; sooner on a reason band, routing, origin or doubling change, or
  when the case stops being event activity).

Pure apart from the buffer. Bounds drop references, never cases, and every reader says so (#4). Never
read by ``decide()`` (#3).
"""

from __future__ import annotations

import collections
import logging
import time
from dataclasses import dataclass
from typing import Any, Iterable, NamedTuple

from ..constants import CASE_ATTACH_HOURS_MAX, CASE_MEMBER_KEYS_MAX
from ..models import Case, Cluster, split_cursor_event_key

logger = logging.getLogger("tlsoc.engine.case_members")

#: The attach buffer holds at most this many pending entries over all cases; over it, the largest
#: case is flushed first.
ATTACH_BUFFER_MAX_ENTRIES = 100_000


@dataclass(frozen=True)
class MemberMerge:
    ids: list[str]
    keys: list[str]
    millis: list[int]
    count: int
    floor_millis: int
    added: int
    #: The incoming ``(key, id, time)`` entries that were new (the attach buffer keeps them).
    new_entries: tuple[tuple[str, str, int], ...] = ()


def case_member_count(case: Any) -> int:
    """Every distinct member event attached to ``case``: ``member_count`` or, for a case stored before
    0.2.1, the length of its retained list."""
    if case is None:
        return 0
    retained = len(getattr(case, "member_event_keys", None) or getattr(case, "member_event_ids", None) or [])
    try:
        stored = int(getattr(case, "member_count", 0) or 0)
    except (TypeError, ValueError):
        stored = 0
    return max(stored, retained)


def cluster_entries(cluster: Cluster) -> list[tuple[str, str, int]]:
    """The cluster's members as ``(key, id, event time)`` triples (time 0 when unknown), in member order."""
    keys = list(cluster.member_event_keys or cluster.member_event_ids or [])
    ids = list(cluster.member_event_ids or [])
    by_key: dict[str, int] = {}
    for ev in cluster.member_events or []:
        try:
            by_key.setdefault(ev.event_key(), int(ev.timestamp_millis or 0))
        except Exception:  # noqa: BLE001 - a malformed member reads time 0
            continue
    out: list[tuple[str, str, int]] = []
    for idx, key in enumerate(keys):
        event_id = ids[idx] if idx < len(ids) else split_cursor_event_key(key)[1]
        out.append((key, event_id, by_key.get(key, 0)))
    return out


def merge_members(
    existing: Case | None,
    cluster: Cluster | None,
    *,
    cap: int = CASE_MEMBER_KEYS_MAX,
    extra: Iterable[tuple[str, str, int]] = (),
    extra_count: int = 0,
    extra_floor_millis: int = 0,
) -> MemberMerge:
    """Merge ``cluster``'s members (and ``extra`` pending entries, of which ``extra_count`` more were
    counted but not kept) into ``existing``'s (4.4).

    An incoming key is new when it is not retained (a case stored without keys compares by id) and not
    (``floor_millis > 0`` and ``0 < time <= floor_millis``). Merged lists are ``prior + new``; over
    ``cap`` the first entries are evicted from the keys and times together, the ids keep those of the
    retained keys, and ``floor_millis`` becomes the newest evicted time. ``count`` is
    ``case_member_count(existing) + added`` (``added`` includes ``extra_count``).

    ``extra_floor_millis`` is the newest event time the attach buffer evicted (counted in
    ``extra_count``, not kept): the cluster's own entries at or below it are not counted again, and the
    stored floor rises to it, so a later window re-read of those events never inflates the count."""
    cap = max(1, int(cap))
    prior_keys = list((existing.member_event_keys or existing.member_event_ids) if existing else [])
    prior_ids = list(existing.member_event_ids if existing else [])
    prior_millis = [int(x or 0) for x in (getattr(existing, "member_event_millis", None) or [])] if existing else []
    if len(prior_millis) < len(prior_keys):
        prior_millis = prior_millis + [0] * (len(prior_keys) - len(prior_millis))
    elif len(prior_millis) > len(prior_keys):
        prior_millis = prior_millis[: len(prior_keys)]
    floor = int(getattr(existing, "member_floor_millis", 0) or 0) if existing else 0
    buffer_floor = max(0, int(extra_floor_millis or 0))
    has_keys = bool(existing.member_event_keys) if existing else True
    prior_key_set = set(prior_keys)
    prior_id_set = set(prior_ids)
    own = list(cluster_entries(cluster)) if cluster is not None else []
    # (entry, the floor it is judged against): the cluster's own entries also against the buffer's.
    incoming = [(e, max(floor, buffer_floor)) for e in own] + [(e, floor) for e in extra]
    new_keys: list[str] = []
    new_ids: list[str] = []
    new_millis: list[int] = []
    taken: set[str] = set()
    kept_ids: list[str] = []
    for (key, event_id, ts), judged_floor in incoming:
        if key in taken:
            continue
        if existing is not None and not has_keys:
            is_new = event_id not in prior_id_set
        else:
            is_new = key not in prior_key_set
        if is_new and judged_floor > 0 and 0 < int(ts or 0) <= judged_floor:
            is_new = False
            continue
        kept_ids.append(event_id)
        if not is_new:
            continue
        taken.add(key)
        new_keys.append(key)
        new_ids.append(event_id)
        new_millis.append(int(ts or 0))
    keys = prior_keys + new_keys
    millis = prior_millis + new_millis
    # The native ids as before 0.2.1: the prior list plus every incoming id (de-duplicated).
    ids = list(dict.fromkeys(prior_ids + kept_ids))
    added = len(new_keys) + max(0, int(extra_count or 0))
    count = case_member_count(existing) + added
    if len(keys) > cap:
        drop = len(keys) - cap
        evicted_times = [t for t in millis[:drop] if t > 0]
        if evicted_times:
            floor = max(floor, max(evicted_times))
        keys = keys[drop:]
        millis = millis[drop:]
        retained_ids = [split_cursor_event_key(k)[1] for k in keys]
        ids = list(dict.fromkeys(retained_ids))
    if buffer_floor > floor and max(0, int(extra_count or 0)) > 0:
        floor = buffer_floor
    return MemberMerge(ids=ids, keys=keys, millis=millis, count=max(count, len(keys)),
                       floor_millis=floor, added=added,
                       new_entries=tuple(zip(new_keys, new_ids, new_millis)))


def apply_members(case: Case, merge: MemberMerge) -> None:
    """Write a :class:`MemberMerge` onto ``case``."""
    case.member_event_ids = list(merge.ids)
    case.member_event_keys = list(merge.keys)
    case.member_event_millis = list(merge.millis)
    case.member_count = int(merge.count)
    case.member_floor_millis = int(merge.floor_millis)


def member_fields(merge: MemberMerge) -> dict[str, Any]:
    """The ``Case(...)`` keyword arguments of a :class:`MemberMerge` (the pipeline builders)."""
    return {
        "member_event_ids": list(merge.ids),
        "member_event_keys": list(merge.keys),
        "member_event_millis": list(merge.millis),
        "member_count": int(merge.count),
        "member_floor_millis": int(merge.floor_millis),
    }


def append_attach_history(history: list[dict[str, Any]], added: int, now_iso: str,
                          *, hours_max: int = CASE_ATTACH_HOURS_MAX) -> None:
    """One ``attach`` entry per UTC hour (C16): when the newest ``attach`` entry's hour equals now's, it is
    updated in place (``added_events += n``, ``ts = now``, ``attaches += 1``, ``first_ts`` kept), else a
    new entry ``{"ts", "first_ts", "event": "attach", "added_events", "attaches": 1}`` is appended. Beyond
    ``hours_max`` attach entries the oldest fold into one ``rollup`` entry kept at the oldest's place;
    other entries are never touched. Mutates ``history``."""
    if added <= 0:
        return
    newest = None
    for entry in reversed(history):
        if isinstance(entry, dict) and entry.get("event") == "attach" and not entry.get("rollup"):
            newest = entry
            break
    if newest is not None and str(newest.get("ts") or "")[:13] == now_iso[:13]:
        newest["added_events"] = int(newest.get("added_events") or 0) + int(added)
        newest.setdefault("first_ts", newest.get("ts"))
        newest["ts"] = now_iso
        newest["attaches"] = int(newest.get("attaches") or 1) + 1
    else:
        history.append({"ts": now_iso, "first_ts": now_iso, "event": "attach",
                        "added_events": int(added), "attaches": 1})
    hourly = [i for i, e in enumerate(history)
              if isinstance(e, dict) and e.get("event") == "attach" and not e.get("rollup")]
    if len(hourly) <= hours_max:
        return
    rolled = [i for i, e in enumerate(history)
              if isinstance(e, dict) and e.get("event") == "attach" and e.get("rollup")]
    fold = sorted(rolled + hourly[: len(hourly) - hours_max])
    entries = [history[i] for i in fold]
    rollup = {
        "event": "attach",
        "rollup": True,
        "first_ts": min(str(e.get("first_ts") or e.get("ts") or "") for e in entries),
        "ts": max(str(e.get("ts") or "") for e in entries),
        "added_events": sum(int(e.get("added_events") or 0) for e in entries),
        "attaches": sum(int(e.get("attaches") or 1) for e in entries),
    }
    keep_at = fold[0]
    drop = set(fold[1:])
    history[keep_at] = rollup
    history[:] = [e for i, e in enumerate(history) if i not in drop]


# --------------------------------------------------------------------------- #
# The attach buffer
# --------------------------------------------------------------------------- #
class _Pending:
    __slots__ = ("entries", "overflow", "floor_millis", "since")

    def __init__(self, since: float = 0.0) -> None:
        self.entries: "collections.OrderedDict[str, tuple[str, int]]" = collections.OrderedDict()
        self.overflow = 0
        #: The newest event time evicted from ``entries`` (counted in ``overflow``, not kept); 0: none.
        self.floor_millis = 0
        #: When the first pending entry arrived (the clock of the buffer).
        self.since = float(since)

    def size(self) -> int:
        return len(self.entries)


class PendingTake(NamedTuple):
    """What :meth:`EventAttachBuffer.take` hands to a save: the kept entries, how many more were counted
    but not kept, and the newest evicted event time (pass it as ``merge_members(extra_floor_millis=...)``)."""

    entries: list[tuple[str, str, int]]
    overflow: int
    floor_millis: int


class EventAttachBuffer:
    """Pending new members of event activity cases between saves (one per pipeline).

    ``add`` keeps the newest :data:`CASE_MEMBER_KEYS_MAX` entries per case and counts the rest
    (``overflow``), remembering the newest evicted event time so a window re-read of an evicted event
    is not counted again (the same floor rule as :func:`merge_members`); ``take`` hands the pending
    entries to a save (the attach path or a pipeline builder) under the case lock. ``due`` says when a
    save is due: ``attach_save_seconds`` since the case's last save (its ``updated_at`` when this
    process has not saved it), or a doubling of the stored ``member_count``. ``flush_due`` (every poll
    tick and every ingest pass) saves a case whose save came due while no new event arrived;
    ``flush_all`` (shutdown) and ``flush_over_limit`` (over :data:`ATTACH_BUFFER_MAX_ENTRIES`, largest
    first) save under each case lock. A crash loses only the pending references, which the case's
    ``member_count`` then misses (a known limitation). Alert-born and Active cases never buffer."""

    def __init__(self, *, clock=time.time, max_entries: int = ATTACH_BUFFER_MAX_ENTRIES) -> None:
        self._clock = clock
        self._max_entries = int(max_entries)
        self._pending: dict[str, _Pending] = {}
        self._saved_at: dict[str, float] = {}
        self._total = 0

    # ----- bookkeeping ----------------------------------------------------- #
    def __len__(self) -> int:
        return self._total

    def pending_count(self, case_id: str) -> int:
        p = self._pending.get(case_id)
        return 0 if p is None else p.size() + p.overflow

    def case_ids(self) -> list[str]:
        return list(self._pending)

    def add(self, case_id: str, entries: Iterable[tuple[str, str, int]]) -> int:
        """Add new ``(key, id, time)`` entries for ``case_id``; returns how many were new to the buffer."""
        p = self._pending.get(case_id)
        if p is None:
            p = _Pending(float(self._clock()))
            self._pending[case_id] = p
        added = 0
        for key, event_id, ts in entries:
            if key in p.entries:
                continue
            ts = int(ts or 0)
            # Evicted already (counted in ``overflow``) or older than an evicted one: not counted again.
            if p.floor_millis > 0 and 0 < ts <= p.floor_millis:
                continue
            p.entries[key] = (event_id, ts)
            self._total += 1
            added += 1
            while len(p.entries) > CASE_MEMBER_KEYS_MAX:
                _key, (_event_id, evicted_ts) = p.entries.popitem(last=False)
                if evicted_ts > 0:
                    p.floor_millis = max(p.floor_millis, evicted_ts)
                p.overflow += 1
                self._total -= 1
        return added

    def take(self, case_id: str) -> PendingTake:
        """Remove and return the pending ``(entries, overflow, floor_millis)`` for ``case_id``."""
        p = self._pending.pop(case_id, None)
        if p is None:
            return PendingTake([], 0, 0)
        self._total -= p.size()
        return PendingTake([(k, v[0], v[1]) for k, v in p.entries.items()], p.overflow, p.floor_millis)

    def _restore(self, case_id: str, taken: PendingTake, since: float) -> None:
        """Put taken entries back after a failed save (the overflow and floor kept)."""
        p = self._pending.get(case_id)
        if p is None:
            p = _Pending(since)
            self._pending[case_id] = p
        p.overflow += int(taken.overflow or 0)
        p.floor_millis = max(p.floor_millis, int(taken.floor_millis or 0))
        p.since = min(p.since, since)
        self.add(case_id, taken.entries)

    def peek(self, case_id: str) -> tuple[list[tuple[str, str, int]], int]:
        p = self._pending.get(case_id)
        if p is None:
            return [], 0
        return [(k, v[0], v[1]) for k, v in p.entries.items()], p.overflow

    def mark_saved(self, case_id: str) -> None:
        self._saved_at[case_id] = float(self._clock())
        if len(self._saved_at) > 4 * CASE_MEMBER_KEYS_MAX * 10:
            # Bound the clock map: forget the oldest marks (they fall back to ``updated_at``).
            for key in list(self._saved_at)[: len(self._saved_at) // 2]:
                self._saved_at.pop(key, None)

    def last_saved(self, case: Any) -> float | None:
        case_id = getattr(case, "case_id", None)
        if case_id in self._saved_at:
            return self._saved_at[case_id]
        from ..utils import parse_es_timestamp

        try:
            parsed = parse_es_timestamp(getattr(case, "updated_at", None))
        except Exception:  # noqa: BLE001
            parsed = None
        return parsed.timestamp() if parsed is not None else None

    def due(self, case: Any, *, new_count: int, save_seconds: int) -> bool:
        """Whether an event activity attach should save now (time or doubling; the caller adds the band,
        routing, origin and leaving rules)."""
        stored = case_member_count(case)
        if stored > 0 and new_count >= 2 * stored:
            return True
        last = self.last_saved(case)
        if last is None:
            return True
        return float(self._clock()) - last >= max(0, int(save_seconds))

    def over_limit(self) -> bool:
        return self._total > self._max_entries

    def due_ids(self, *, save_seconds: int) -> list[str]:
        """The pending cases whose save is due by time alone: ``save_seconds`` since this process last
        saved the case (or, never saved here, since its first pending entry arrived)."""
        now = float(self._clock())
        window = max(0, int(save_seconds))
        out: list[str] = []
        for case_id, p in self._pending.items():
            last = self._saved_at.get(case_id, p.since)
            if now - last >= window:
                out.append(case_id)
        return out

    # ----- flushing -------------------------------------------------------- #
    async def flush_case(self, cases: Any, pipeline: Any, case_id: str) -> bool:
        """Save ``case_id``'s pending entries under its case lock (a fresh read). True when saved."""
        import contextlib

        from ..utils import iso_now

        case_lock = getattr(pipeline, "case_lock", None) if pipeline is not None else None
        ctx = case_lock(case_id) if callable(case_lock) else contextlib.nullcontext()
        async with ctx:
            pending = self._pending.get(case_id)
            since = pending.since if pending is not None else float(self._clock())
            taken = self.take(case_id)
            if not taken.entries and not taken.overflow:
                return False
            try:
                fresh = await cases.get(case_id)
            except Exception as exc:  # noqa: BLE001 - keep the entries for a later flush
                logger.warning("attach buffer: re-reading case %s failed: %s", case_id, exc)
                self._restore(case_id, taken, since)
                return False
            if fresh is None:
                return False
            merge = merge_members(fresh, None, extra=taken.entries, extra_count=taken.overflow,
                                  extra_floor_millis=taken.floor_millis)
            if merge.added <= 0:
                return False
            apply_members(fresh, merge)
            fresh.updated_at = iso_now()
            append_attach_history(fresh.history, merge.added, fresh.updated_at)
            await cases.save(fresh)
            self.mark_saved(case_id)
            return True

    async def flush_all(self, cases: Any, pipeline: Any) -> int:
        """Save every pending merge (shutdown). Returns how many cases were saved; never raises."""
        saved = 0
        for case_id in list(self._pending):
            try:
                if await self.flush_case(cases, pipeline, case_id):
                    saved += 1
            except Exception as exc:  # noqa: BLE001 - shutdown goes on
                logger.warning("attach buffer: flushing case %s failed: %s", case_id, exc)
        return saved

    async def flush_due(self, cases: Any, pipeline: Any, *, save_seconds: int) -> int:
        """Save every pending case whose save is due by time (:meth:`due_ids`), so a quiet Event activity
        case never holds new events past ``attach_save_seconds``. Returns how many were saved; never
        raises."""
        saved = 0
        for case_id in self.due_ids(save_seconds=save_seconds):
            try:
                if await self.flush_case(cases, pipeline, case_id):
                    saved += 1
            except Exception as exc:  # noqa: BLE001 - a flush never breaks a tick
                logger.warning("attach buffer: flushing case %s failed: %s", case_id, exc)
        return saved

    async def flush_over_limit(self, cases: Any, pipeline: Any) -> int:
        """While over :data:`ATTACH_BUFFER_MAX_ENTRIES`, flush the case with the most pending entries. A
        case whose save fails (its re-read failed, so the entries came back) is dropped from the buffer
        with :meth:`take` (the bound holds and ``len`` stays right); its references are then missed by its
        ``member_count``, as after a crash."""
        saved = 0
        while self.over_limit() and self._pending:
            largest = max(self._pending, key=lambda cid: self._pending[cid].size())
            try:
                if await self.flush_case(cases, pipeline, largest):
                    saved += 1
                elif largest in self._pending:
                    dropped = self.take(largest)
                    logger.warning("attach buffer: dropped %d pending references of case %s (save failed)",
                                   len(dropped.entries) + dropped.overflow, largest)
            except Exception as exc:  # noqa: BLE001
                logger.warning("attach buffer: flushing case %s failed: %s", largest, exc)
                break
        return saved

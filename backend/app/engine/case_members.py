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
from typing import Any, Iterable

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
) -> MemberMerge:
    """Merge ``cluster``'s members (and ``extra`` pending entries, of which ``extra_count`` more were
    counted but not kept) into ``existing``'s (4.4).

    An incoming key is new when it is not retained (a case stored without keys compares by id) and not
    (``floor_millis > 0`` and ``0 < time <= floor_millis``). Merged lists are ``prior + new``; over
    ``cap`` the first entries are evicted from the keys and times together, the ids keep those of the
    retained keys, and ``floor_millis`` becomes the newest evicted time. ``count`` is
    ``case_member_count(existing) + added`` (``added`` includes ``extra_count``)."""
    cap = max(1, int(cap))
    prior_keys = list((existing.member_event_keys or existing.member_event_ids) if existing else [])
    prior_ids = list(existing.member_event_ids if existing else [])
    prior_millis = [int(x or 0) for x in (getattr(existing, "member_event_millis", None) or [])] if existing else []
    if len(prior_millis) < len(prior_keys):
        prior_millis = prior_millis + [0] * (len(prior_keys) - len(prior_millis))
    elif len(prior_millis) > len(prior_keys):
        prior_millis = prior_millis[: len(prior_keys)]
    floor = int(getattr(existing, "member_floor_millis", 0) or 0) if existing else 0
    has_keys = bool(existing.member_event_keys) if existing else True
    prior_key_set = set(prior_keys)
    prior_id_set = set(prior_ids)
    incoming = list(cluster_entries(cluster)) if cluster is not None else []
    incoming.extend(extra)
    new_keys: list[str] = []
    new_ids: list[str] = []
    new_millis: list[int] = []
    taken: set[str] = set()
    kept_ids: list[str] = []
    for key, event_id, ts in incoming:
        if key in taken:
            continue
        if existing is not None and not has_keys:
            is_new = event_id not in prior_id_set
        else:
            is_new = key not in prior_key_set
        if is_new and floor > 0 and 0 < int(ts or 0) <= floor:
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
    __slots__ = ("entries", "overflow")

    def __init__(self) -> None:
        self.entries: "collections.OrderedDict[str, tuple[str, int]]" = collections.OrderedDict()
        self.overflow = 0

    def size(self) -> int:
        return len(self.entries)


class EventAttachBuffer:
    """Pending new members of event activity cases between saves (one per pipeline).

    ``add`` keeps the newest :data:`CASE_MEMBER_KEYS_MAX` entries per case and counts the rest
    (``overflow``); ``take`` hands the pending entries to a save (the attach path or a pipeline builder)
    under the case lock. ``due`` says when a save is due: ``attach_save_seconds`` since the case's last
    save (its ``updated_at`` when this process has not saved it), or a doubling of the stored
    ``member_count``. ``flush_all`` (shutdown) and ``flush_over_limit`` (over
    :data:`ATTACH_BUFFER_MAX_ENTRIES`, largest first) save under each case lock. A crash loses only the
    pending references, which the case's ``member_count`` then misses (a known limitation). Alert-born
    and Active cases never buffer."""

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
            p = _Pending()
            self._pending[case_id] = p
        added = 0
        for key, event_id, ts in entries:
            if key in p.entries:
                continue
            p.entries[key] = (event_id, int(ts or 0))
            self._total += 1
            added += 1
            while len(p.entries) > CASE_MEMBER_KEYS_MAX:
                p.entries.popitem(last=False)
                p.overflow += 1
                self._total -= 1
        return added

    def take(self, case_id: str) -> tuple[list[tuple[str, str, int]], int]:
        """Remove and return the pending ``(entries, overflow)`` for ``case_id``."""
        p = self._pending.pop(case_id, None)
        if p is None:
            return [], 0
        self._total -= p.size()
        return [(k, v[0], v[1]) for k, v in p.entries.items()], p.overflow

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

    # ----- flushing -------------------------------------------------------- #
    async def flush_case(self, cases: Any, pipeline: Any, case_id: str) -> bool:
        """Save ``case_id``'s pending entries under its case lock (a fresh read). True when saved."""
        import contextlib

        from ..utils import iso_now

        case_lock = getattr(pipeline, "case_lock", None) if pipeline is not None else None
        ctx = case_lock(case_id) if callable(case_lock) else contextlib.nullcontext()
        async with ctx:
            entries, overflow = self.take(case_id)
            if not entries and not overflow:
                return False
            try:
                fresh = await cases.get(case_id)
            except Exception as exc:  # noqa: BLE001 - keep the entries for a later flush
                logger.warning("attach buffer: re-reading case %s failed: %s", case_id, exc)
                self.add(case_id, entries)
                return False
            if fresh is None:
                return False
            merge = merge_members(fresh, None, extra=entries, extra_count=overflow)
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

    async def flush_over_limit(self, cases: Any, pipeline: Any) -> int:
        """While over :data:`ATTACH_BUFFER_MAX_ENTRIES`, flush the case with the most pending entries."""
        saved = 0
        while self.over_limit() and self._pending:
            largest = max(self._pending, key=lambda cid: self._pending[cid].size())
            try:
                if await self.flush_case(cases, pipeline, largest):
                    saved += 1
                else:
                    self._pending.pop(largest, None)
            except Exception as exc:  # noqa: BLE001
                logger.warning("attach buffer: flushing case %s failed: %s", largest, exc)
                break
        return saved

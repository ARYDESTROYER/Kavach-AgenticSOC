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
  when the case stops being event activity). A save that fails or is cancelled puts them back, marked
  with the saves that may have stored them (a member key each stored, or the member count one wrote
  when it stored no new key), so a save which landed before it raised is never counted twice.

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
#: What shows a sent save landed (:func:`save_witness`): a member key it stored (``str``), or, for a save
#: that stored no new key, the member count it wrote (``int``), which the stored case reaches only once that
#: save, or a later one carrying the same count, landed (every save that raises the count takes from the
#: buffer first). The exception is a count-only save made from an older copy whose count the stored case had
#: already passed: its witness is held before it is sent, so its failure is taken as stored and that count
#: can be missed (an under count, never an over count; see the known limitation).
Witness = str | int
#: The witnesses of the saves that carried a count or an entry and failed after they were sent, oldest
#: first. Any of them may have landed, so the count is stored when the stored case holds ANY of them.
Chain = tuple[Witness, ...]


class _Pending:
    __slots__ = ("entries", "overflow", "floor_millis", "since", "unsure", "unsure_keys")

    def __init__(self, since: float = 0.0) -> None:
        self.entries: "collections.OrderedDict[str, tuple[str, int]]" = collections.OrderedDict()
        self.overflow = 0
        #: The newest event time evicted from ``entries`` (counted in ``overflow``, not kept); 0: none.
        self.floor_millis = 0
        #: When the first pending entry arrived (the clock of the buffer).
        self.since = float(since)
        #: Counts carried by saves that failed after they were sent, by witness chain: such a save may have
        #: landed, so :meth:`EventAttachBuffer.take` hands a count out again only when the stored case
        #: holds none of its chain's witnesses (each the newest new member its save carried, or the count
        #: it wrote when it carried none). A save's overflow count, and its put-back entries that the bound
        #: evicted since.
        self.unsure: dict[Chain, int] = {}
        #: The put-back entries of such saves, by key, with their chain: a save may have stored them, so
        #: one the bound evicts joins its chain's count, never the certain ``overflow``.
        self.unsure_keys: dict[str, Chain] = {}

    def size(self) -> int:
        return len(self.entries)

    def evict_oldest(self) -> None:
        """Evict the oldest kept entry into the count it belongs to (the per-case bound)."""
        key, (_event_id, evicted_ts) = self.entries.popitem(last=False)
        if evicted_ts > 0:
            self.floor_millis = max(self.floor_millis, evicted_ts)
        chain = self.unsure_keys.pop(key, None)
        if chain:
            self.unsure[chain] = self.unsure.get(chain, 0) + 1
        else:
            self.overflow += 1


class PendingTake(NamedTuple):
    """What :meth:`EventAttachBuffer.take` hands to a save: the kept entries, how many more were counted
    but not kept, and the newest evicted event time (pass it as ``merge_members(extra_floor_millis=...)``).

    ``unsure`` and ``marks`` are for :meth:`EventAttachBuffer.restore` only: the part of ``overflow``
    that saves which may have landed carried, by witness chain, and the kept entries' chains. A take
    resolved against a copy read under the case lock hands neither out (that copy settles them)."""

    entries: list[tuple[str, str, int]]
    overflow: int
    floor_millis: int
    unsure: tuple[tuple[Chain, int], ...] = ()
    marks: tuple[tuple[str, Chain], ...] = ()


def save_witness(merge: MemberMerge) -> Witness | None:
    """What shows a save of ``merge`` landed (None when it adds nothing).

    Its newest new key, which the merge appends last, so the member bound never evicts it from that save.
    A merge that adds only a count (every pending reference it carries is stored already, and the cluster
    brings none) stores no new key: its witness is then the member count it writes. The stored count
    reaches it once that save lands; only a save that raises the count without first taking this count from
    the buffer could reach it otherwise, and every save does take (a take that raises aside), so a
    count-only save that may have landed is never counted again. A count-only save made from an older copy
    whose count the stored case had already passed is the exception: its witness is held before it is sent,
    so a failure of that save is taken as stored and its count can be missed (an under count, never an over
    count; the known limitation says so)."""
    if merge.new_entries:
        return merge.new_entries[-1][0]
    if merge.added > 0:
        return int(merge.count)
    return None


def _witness_test(case: Any):
    """A function of a :data:`Witness` that is True when ``case`` holds it: it holds the key, or its member
    count reached the count. Nothing is held without a case."""
    if case is None:
        return lambda _witness: False
    keys = set(getattr(case, "member_event_keys", None) or [])
    count = case_member_count(case)

    def holds(witness: Witness) -> bool:
        if isinstance(witness, int):
            return count >= witness
        return witness in keys

    return holds


def _counted_by(case: Any):
    """The test :func:`merge_members` applies to a pending entry merged into ``case``: a function of
    ``(key, id, time)`` that is True when the merge would not count it (``case`` holds its key, or its id
    when stored without keys, or it is at or below the case's floor). None: no stored case."""
    if case is None:
        return None
    keys = set(getattr(case, "member_event_keys", None) or [])
    ids = set(getattr(case, "member_event_ids", None) or []) if not keys else set()
    try:
        floor = int(getattr(case, "member_floor_millis", 0) or 0)
    except (TypeError, ValueError):
        floor = 0

    def held(key: str, event_id: str, ts: int) -> bool:
        if (key in keys) if keys else (event_id in ids):
            return True
        return floor > 0 and 0 < int(ts or 0) <= floor

    return held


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
    first) save under each case lock.

    Entries leave the buffer only with a save. A save that fails, or is cancelled, puts its take back
    (:meth:`restore`) for the next flush or attach, since those events can already be behind the
    durable polling cursor (#4). A pipeline build holds its take (:meth:`hold`) until it saves
    (:meth:`settle`) or releases the case lock (:meth:`release_held`). A save that raised after it was
    sent may have landed, so what it carried comes back marked with a witness (its newest new member,
    which that save stores and the member bound never evicts from it; for a save that carried only a
    count, the member count it wrote): the next :meth:`take` leaves out the entries the stored case
    holds, and the save's overflow count, with any of its entries the per-case bound evicted meanwhile,
    is handed out again only when the stored case lacks the witness. A take resolved against a copy that
    may be out of date (a run's re-read failed, or an attach's found no case, so an earlier copy stands
    in) cannot tell that an earlier save did not land, so what it hands out keeps the earlier witnesses
    and gains the new one (a witness chain): it is stored when the stored case holds any of them. A copy
    read under the case lock (``current``) settles the chain. Each take is resolved against the copy its
    save replaces, so every attached event is counted once (an event whose time is unknown aside, as the
    floor rule cannot date it). A crash loses the pending
    references, which the case's ``member_count`` then misses (a known limitation), and so does a
    failed save while the buffer is over its bound (:meth:`flush_over_limit`) or as the server stops
    (:meth:`flush_all`). Alert-born and Active cases never buffer."""

    def __init__(self, *, clock=time.time, max_entries: int = ATTACH_BUFFER_MAX_ENTRIES) -> None:
        self._clock = clock
        self._max_entries = int(max_entries)
        self._pending: dict[str, _Pending] = {}
        self._saved_at: dict[str, float] = {}
        #: Takes of pipeline builds that have not saved yet: ``case_id -> (take, witness, since)``.
        self._held: dict[str, tuple[PendingTake, Witness | None, float]] = {}
        self._total = 0

    # ----- bookkeeping ----------------------------------------------------- #
    def __len__(self) -> int:
        return self._total

    def pending_count(self, case_id: str) -> int:
        p = self._pending.get(case_id)
        return 0 if p is None else p.size() + p.overflow + sum(p.unsure.values())

    def pending_since(self, case_id: str) -> float | None:
        """When ``case_id``'s first pending entry arrived (None: nothing pending)."""
        p = self._pending.get(case_id)
        return None if p is None else p.since

    def case_ids(self) -> list[str]:
        return list(self._pending)

    def add(self, case_id: str, entries: Iterable[tuple[str, str, int]]) -> int:
        """Add new ``(key, id, time)`` entries for ``case_id``; returns how many were new to the buffer.

        The entries must be new to the stored case, judged against a copy read under the case lock: the
        per-case bound counts the oldest without their keys, and a count cannot be checked against the
        stored case again (the attach path buffers only such a copy's new members)."""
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
                p.evict_oldest()
                self._total -= 1
        return added

    def take(self, case_id: str, *, against: Any = None, current: bool = False) -> PendingTake:
        """Remove and return the pending ``(entries, overflow, floor_millis)`` for ``case_id``.

        ``against`` is the stored case the take is merged into, and the copy its save replaces (None: no
        stored case, or not known). Entries a merge into it would not count (it holds them, or they are at
        or below its floor) are left out, so a put-back entry a landed save stored never comes back once
        it is read. A count of failed saves one of whose witnesses it holds (a key, or a member count it
        reached) was stored by that save, so it is left out; every other is handed out.

        ``current`` says ``against`` was read under the case lock, so it is the stored case: a count it
        shows no witness of was never stored, and the take hands it out as certain. Otherwise ``against``
        may predate a save that landed, so the take hands the count out with its chain (``unsure``,
        ``marks``), for :meth:`restore` to keep should this save fail too.

        Everything is read before the case's entries leave the buffer, so a take that raises loses
        nothing."""
        p = self._pending.get(case_id)
        if p is None:
            return PendingTake([], 0, 0)
        holds = _witness_test(against) if p.unsure else None
        held = _counted_by(against)
        overflow = p.overflow
        carried: list[tuple[Chain, int]] = []
        for chain, n in p.unsure.items():
            if holds is not None and any(holds(witness) for witness in chain):
                continue  # a save that carried it landed, and ``against`` holds what it stored
            overflow += n
            if not current:
                carried.append((chain, n))
        entries = [(k, v[0], v[1]) for k, v in p.entries.items() if held is None or not held(k, v[0], v[1])]
        marks: tuple[tuple[str, Chain], ...] = ()
        if not current and p.unsure_keys:
            marks = tuple((k, p.unsure_keys[k]) for k, _, _ in entries if k in p.unsure_keys)
        del self._pending[case_id]
        self._total -= p.size()
        return PendingTake(entries, overflow, p.floor_millis, tuple(carried), marks)

    def restore(self, case_id: str, taken: PendingTake, *, since: float | None = None,
                witness: Witness | None = None) -> None:
        """Put ``taken`` back after its save failed or was cancelled, ahead of anything added since.

        The kept entries go back as they were, with the floor (no floor test: they were kept, not
        evicted). ``witness`` (:func:`save_witness`) says the save was sent and may have landed: the
        overflow count then waits beside it (see :meth:`take`), and each kept entry is marked with it, so
        one the per-case bound evicts later (by :meth:`add`, or here) joins that count instead of the
        certain overflow; without a witness both are certain. A sent save that carried a count always has
        one (the count it wrote, when it stored no new key), so its count never comes back as certain.
        What the take carried from earlier saves that may have landed (``taken.unsure``, ``taken.marks``)
        keeps their witnesses: with a witness the chain gains it, so the count stays stored when the
        stored case holds any of them; without one it goes back unchanged. ``since`` is when the take's
        first entry arrived, so the next flush comes due on the same clock."""
        if not taken.entries and not taken.overflow:
            return
        later = self._pending.pop(case_id, None)
        start = since if since is not None else (later.since if later is not None else float(self._clock()))
        p = _Pending(start)
        p.floor_millis = max(0, int(taken.floor_millis or 0))
        restored_floor = p.floor_millis
        extended: dict[Chain, Chain] = {}

        def chain_for(chain: Chain) -> Chain:
            """``chain`` with this save's witness (one tuple per chain, shared by every entry)."""
            if not witness:
                return chain
            out = extended.get(chain)
            if out is None:
                out = chain if witness in chain else chain + (witness,)
                extended[chain] = out
            return out

        marks = dict(taken.marks or ())
        for key, event_id, ts in taken.entries:
            if key in p.entries:
                continue
            p.entries[key] = (event_id, int(ts or 0))
            chain = chain_for(tuple(marks.get(key, ())))
            if chain:
                p.unsure_keys[key] = chain
        carried = 0
        for chain, n in taken.unsure or ():
            n = max(0, int(n or 0))
            if n and chain:
                kept = chain_for(tuple(chain))
                p.unsure[kept] = p.unsure.get(kept, 0) + n
                carried += n
        certain = max(0, int(taken.overflow or 0) - carried)
        if certain:
            chain = chain_for(())
            if chain:
                p.unsure[chain] = p.unsure.get(chain, 0) + certain
            else:
                p.overflow = certain
        if later is not None:
            # Entries added while the save ran (none under the case lock) follow the older restored ones.
            self._total -= later.size()
            p.since = min(p.since, later.since)
            p.overflow += later.overflow
            for later_chain, n in later.unsure.items():
                p.unsure[later_chain] = p.unsure.get(later_chain, 0) + n
            p.floor_millis = max(p.floor_millis, later.floor_millis)
            for key, value in later.entries.items():
                if key in p.entries:
                    continue
                # At or below the take's floor: a re-read of an event the take counted in its overflow,
                # which :meth:`add` would not have kept had the take not run.
                if restored_floor > 0 and 0 < int(value[1] or 0) <= restored_floor:
                    continue
                p.entries[key] = value
                if key in later.unsure_keys:
                    p.unsure_keys[key] = later.unsure_keys[key]
        # Over the per-case bound the oldest go first, which are restored ones (``later`` holds at most
        # the bound): each joins the count it belongs to (:meth:`_Pending.evict_oldest`).
        while len(p.entries) > CASE_MEMBER_KEYS_MAX:
            p.evict_oldest()
        self._total += p.size()
        self._pending[case_id] = p

    def hold(self, case_id: str, taken: PendingTake, merge: MemberMerge, *,
             since: float | None = None) -> None:
        """Remember a take a pipeline build merged (``merge``) into a case it has not saved yet, so a
        build that fails or is cancelled can put it back (:meth:`release_held`)."""
        if not taken.entries and not taken.overflow:
            return
        self.release_held(case_id)
        start = since if since is not None else float(self._clock())
        self._held[case_id] = (taken, save_witness(merge), start)

    def settle(self, case_id: str) -> None:
        """The build holding ``case_id``'s take saved the case: forget the take and mark the save."""
        if case_id in self._held:
            self.mark_saved(case_id)

    def release_held(self, case_id: str) -> None:
        """Put back the take of a build that ended without saving (:meth:`restore`, with the witness of
        its merge, since its save may have been sent)."""
        held = self._held.pop(case_id, None)
        if held is not None:
            taken, witness, since = held
            self.restore(case_id, taken, since=since, witness=witness)

    def peek(self, case_id: str) -> tuple[list[tuple[str, str, int]], int]:
        p = self._pending.get(case_id)
        if p is None:
            return [], 0
        return [(k, v[0], v[1]) for k, v in p.entries.items()], p.overflow

    def mark_saved(self, case_id: str) -> None:
        self._held.pop(case_id, None)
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
        """Save ``case_id``'s pending entries under its case lock (a fresh read). True when saved.

        A failed read leaves the entries pending and returns False. A failed save puts them back
        (:meth:`restore`, marked with the save's witness once it was sent) and returns False; a
        cancelled one (the poll loop stopped at shutdown, before :meth:`flush_all` runs) puts them back
        the same way and re-raises, since a swallowed cancellation would keep the stopping task running.
        A case that no longer exists drops them."""
        import contextlib

        from ..utils import iso_now

        case_lock = getattr(pipeline, "case_lock", None) if pipeline is not None else None
        ctx = case_lock(case_id) if callable(case_lock) else contextlib.nullcontext()
        async with ctx:
            self.release_held(case_id)
            if case_id not in self._pending:
                return False
            try:
                fresh = await cases.get(case_id)
            except Exception as exc:  # noqa: BLE001 - keep the entries for a later flush
                logger.warning("attach buffer: re-reading case %s failed: %s", case_id, exc)
                return False
            since = self.pending_since(case_id)
            # Read under the case lock: the stored case itself, which settles any witness chain.
            taken = self.take(case_id, against=fresh, current=True)
            if fresh is None or (not taken.entries and not taken.overflow):
                return False
            witness: Witness | None = None
            try:
                merge = merge_members(fresh, None, extra=taken.entries, extra_count=taken.overflow,
                                      extra_floor_millis=taken.floor_millis)
                if merge.added <= 0:
                    return False
                apply_members(fresh, merge)
                fresh.updated_at = iso_now()
                append_attach_history(fresh.history, merge.added, fresh.updated_at)
                # From here the save may land even when it raises.
                witness = save_witness(merge)
                await cases.save(fresh)
            except Exception as exc:  # noqa: BLE001 - keep the entries for a later flush
                logger.warning("attach buffer: saving case %s failed: %s", case_id, exc)
                self.restore(case_id, taken, since=since, witness=witness)
                return False
            except BaseException:
                self.restore(case_id, taken, since=since, witness=witness)
                raise
            self.mark_saved(case_id)
            return True

    async def flush_all(self, cases: Any, pipeline: Any) -> int:
        """Save every pending merge (shutdown, once before the tenant writers are cancelled and once
        after, for the takes a cancelled build put back). Returns how many cases were saved; never
        raises. A save that fails here loses that case's references, as the process stops."""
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
        case never holds new events past ``attach_save_seconds``. A case whose save fails stays pending
        and comes due again at the next call. Returns how many were saved; never raises."""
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
        case whose flush fails (its read or its save failed, so the entries came back, or the flush
        raised) is dropped from the buffer with :meth:`take`, so the bound holds and ``len`` stays right;
        its references are then missed by its ``member_count``, as after a crash."""
        saved = 0
        while self.over_limit() and self._pending:
            largest = max(self._pending, key=lambda cid: self._pending[cid].size())
            try:
                if await self.flush_case(cases, pipeline, largest):
                    saved += 1
                    continue
            except Exception as exc:  # noqa: BLE001
                logger.warning("attach buffer: flushing case %s failed: %s", largest, exc)
            if largest in self._pending:
                dropped = self.take(largest)
                logger.warning("attach buffer: dropped %d pending references of case %s (save failed)",
                               len(dropped.entries) + dropped.overflow, largest)
        return saved

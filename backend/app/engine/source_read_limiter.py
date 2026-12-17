"""Round 20 (LOGS SPEC 4.4, LOGS-D6, LOGS-D31): one read limiter per source and process.

Agents read your SIEM: chat, the automatic investigator, the daily event review (HUNT) and the
trial separate investigations. One token bucket per source, refilled at
``caps.max_log_reads_per_minute_per_source`` (``R``, 120 a minute by default), serves three
classes in priority order:

- ``chat`` (a person is waiting): takes a token when one is available, waits at most 2 s;
- ``investigation``: takes a token when one is available and, for 60 s after a chat read at
  this source waited or was refused, leaves the chat reserve (``ceil(0.3 * C)`` tokens);
  waits at most ``min(20 s, deadline - now - reserve_s)``;
- ``review`` (the daily review and trial reads): as investigation, and only while no
  investigation waiter is queued at this source and its grants at this source in the last
  60 s are fewer than ``floor(0.2 * R)``.

Capacity ``C = max(10, R // 4, F)`` where ``F`` is ``chat_agent.max_log_reads_per_turn`` (40),
so one chat question at its own read bound on an otherwise idle source is never refused. Both
``R`` and ``F`` are read at each acquire, so a settings change applies at once. Waiters queue
FIFO within a class and a higher class is always served first; a waiter sleeps until the next
token's arrival when it is at the head of the line, and otherwise until a waiter ahead of it leaves
a queue (granted, refused or cancelled), never polling; a cancelled waiter leaves its queue before
``CancelledError`` propagates.

:func:`read_scope` is THE one place a permit is taken: every metered read enters it before
its per-source timer starts (so a wait never eats the read's own time and an expired wait is
``busy``, never ``timeout``). People's own reads (the Logs explorer, View event, case events,
source tests) and the poller set no read class and are not metered; push rings are memory
reads and are never metered. Process-local: a restart clears it, and two replicas each allow
``R`` (stated on the health rows and in the Help Center). Never feeds ``decide()`` (#3).
"""

from __future__ import annotations

import asyncio
import contextlib
import math
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Any, AsyncIterator, Awaitable, Callable, Iterator, Literal

from ..connectors.base import (
    current_read_class_info,
    permitted_source,
    read_class_context,
    watch_sent_query,
    watched_read_record,
)
from ..constants import READ_CLASS_CHAT, READ_CLASS_INVESTIGATION, READ_CLASS_REVIEW, READ_CLASSES

ReadClass = Literal["chat", "investigation", "review"]

#: The longest a read of each class waits for a token.
CLASS_MAX_WAIT_S: dict[str, float] = {
    READ_CLASS_CHAT: 2.0,
    READ_CLASS_INVESTIGATION: 20.0,
    READ_CLASS_REVIEW: 20.0,
}
#: How long the chat reserve applies after a chat read waited or was refused.
CHAT_RESERVE_S = 60.0
CHAT_RESERVE_SHARE = 0.3
REVIEW_SHARE = 0.2
WINDOW_MINUTES = 60
_DEFAULT_RATE = 120
_DEFAULT_BURST_FLOOR = 40


class SourceBusy(Exception):
    """No read permit could be had in time (the wait expired, or nothing was left to wait)."""

    sentence = "The source is busy. Try again in a moment."


#: The shortest timed sleep of a waiter at the head of the line (a guard against float rounding).
_MIN_STEP_S = 0.01


@dataclass
class _Waiter:
    cls: str
    seq: int
    #: Resolved when a waiter ahead of this one leaves a queue at its source (:meth:`_wake`).
    woken: asyncio.Future | None = None


@dataclass
class _Bucket:
    tokens: float
    updated: float
    chat_reserve_until: float = -math.inf
    queues: dict[str, deque[_Waiter]] = field(default_factory=lambda: {c: deque() for c in READ_CLASSES})
    review_grants: deque[float] = field(default_factory=deque)
    #: minute slot -> class -> [granted, waited, refused]
    slots: dict[int, dict[str, list[int]]] = field(default_factory=dict)
    last_seen: float = 0.0


class SourceReadLimiter:
    """The process's per-source token buckets (see the module docstring)."""

    def __init__(self, rate_per_minute: Callable[[], int], burst_floor: Callable[[], int], *,
                 clock: Callable[[], float] = time.monotonic,
                 sleep: Callable[[float], Awaitable[Any]] | None = None) -> None:
        self._rate = rate_per_minute
        self._floor = burst_floor
        self._clock = clock
        self._sleep = sleep or asyncio.sleep
        self._buckets: dict[str, _Bucket] = {}
        self._seq = 0

    # -- configuration ------------------------------------------------------- #
    def rate(self) -> int:
        try:
            value = int(self._rate())
        except Exception:  # noqa: BLE001 - a broken reader keeps the default
            value = _DEFAULT_RATE
        return max(1, value)

    def floor(self) -> int:
        try:
            value = int(self._floor())
        except Exception:  # noqa: BLE001
            value = _DEFAULT_BURST_FLOOR
        return max(1, value)

    def capacity(self) -> int:
        rate = self.rate()
        return max(10, rate // 4, self.floor())

    def clock(self) -> float:
        return self._clock()

    # -- buckets ------------------------------------------------------------- #
    def _bucket(self, source_id: str) -> _Bucket:
        bucket = self._buckets.get(source_id)
        now = self._clock()
        if bucket is None:
            bucket = _Bucket(tokens=float(self.capacity()), updated=now)
            self._buckets[source_id] = bucket
        bucket.last_seen = now
        return bucket

    def _refill(self, bucket: _Bucket, now: float) -> None:
        cap = float(self.capacity())
        elapsed = max(0.0, now - bucket.updated)
        bucket.tokens = min(cap, bucket.tokens + elapsed * self.rate() / 60.0)
        bucket.updated = now
        cutoff = now - 60.0
        while bucket.review_grants and bucket.review_grants[0] <= cutoff:
            bucket.review_grants.popleft()

    def _reserve(self, bucket: _Bucket, now: float) -> int:
        if now < bucket.chat_reserve_until:
            return math.ceil(CHAT_RESERVE_SHARE * self.capacity())
        return 0

    def _eligible(self, bucket: _Bucket, waiter: _Waiter | None, cls: str, now: float) -> bool:
        """Whether a read of ``cls`` (``waiter`` when it is queued) may take a token now."""
        order = READ_CLASSES.index(cls)
        for higher in READ_CLASSES[:order]:
            if bucket.queues[higher]:
                return False
        queue = bucket.queues[cls]
        if queue and (waiter is None or queue[0] is not waiter):
            return False
        if bucket.tokens < 1.0:
            return False
        if cls == READ_CLASS_CHAT:
            return True
        if bucket.tokens - 1.0 < self._reserve(bucket, now):
            return False
        if cls == READ_CLASS_REVIEW:
            if bucket.queues[READ_CLASS_INVESTIGATION]:
                return False
            if len(bucket.review_grants) >= math.floor(REVIEW_SHARE * self.rate()):
                return False
        return True

    def _take(self, bucket: _Bucket, cls: str, now: float) -> None:
        bucket.tokens -= 1.0
        if cls == READ_CLASS_REVIEW:
            bucket.review_grants.append(now)

    def _count(self, bucket: _Bucket, cls: str, column: int, now: float) -> None:
        slot = int(now // 60)
        per_class = bucket.slots.setdefault(slot, {})
        counts = per_class.setdefault(cls, [0, 0, 0])
        counts[column] += 1
        oldest = slot - WINDOW_MINUTES + 1
        for old in [s for s in bucket.slots if s < oldest]:
            del bucket.slots[old]

    def _wake_after(self, bucket: _Bucket, waiter: _Waiter, cls: str, now: float) -> float | None:
        """Seconds until ``waiter`` could take a token with no other waiter moving: the next
        token's arrival (holding the chat reserve until it lapses) and, for a review read, a
        review grant leaving the 60 s window. ``None`` while a waiter is ahead of it (a queued
        higher class, an earlier waiter of its class, an investigation waiter for a review read):
        then only that waiter leaving its queue can let it through, and :meth:`_wake` says so."""
        order = READ_CLASSES.index(cls)
        if any(bucket.queues[higher] for higher in READ_CLASSES[:order]):
            return None
        queue = bucket.queues[cls]
        if queue and queue[0] is not waiter:
            return None
        if cls == READ_CLASS_REVIEW and bucket.queues[READ_CLASS_INVESTIGATION]:
            return None
        per_s = self.rate() / 60.0
        step = max(0.0, 1.0 - bucket.tokens) / per_s
        reserve = self._reserve(bucket, now) if cls != READ_CLASS_CHAT else 0
        if reserve:
            held = max(0.0, 1.0 + reserve - bucket.tokens) / per_s
            step = min(held, max(step, bucket.chat_reserve_until - now))
        if cls == READ_CLASS_REVIEW and len(bucket.review_grants) >= math.floor(REVIEW_SHARE * self.rate()):
            if not bucket.review_grants:
                return None  # a rate this low grants no review read: wait out the bound
            step = max(step, bucket.review_grants[0] + 60.0 - now)
        return step

    @staticmethod
    def _wake(bucket: _Bucket) -> None:
        """A waiter left a queue: wake the waiter now at the head of each class's line (the only
        ones whose turn can have come)."""
        for queue in bucket.queues.values():
            if not queue:
                continue
            fut = queue[0].woken
            if fut is not None and not fut.done() and not fut.get_loop().is_closed():
                fut.set_result(None)

    async def _pause(self, waiter: _Waiter, timeout: float | None, left: float) -> None:
        """Sleep until ``timeout`` (the next token's arrival, bounded by ``left``; ``left`` alone
        when another waiter is ahead) or until :meth:`_wake` wakes this waiter, whichever is
        first. The sleep is the injected one, so a test clock drives it."""
        woken = asyncio.get_running_loop().create_future()
        waiter.woken = woken
        span = left if timeout is None else min(left, max(timeout, _MIN_STEP_S))
        sleeper = asyncio.ensure_future(self._sleep(span))
        try:
            await asyncio.wait((sleeper, woken), return_when=asyncio.FIRST_COMPLETED)
        finally:
            # A loop closing under a pending waiter (shutdown) must not raise from here.
            with contextlib.suppress(RuntimeError):
                sleeper.cancel()
                woken.cancel()
            waiter.woken = None

    # -- acquire ------------------------------------------------------------- #
    async def acquire(self, source_id: str, cls: str, *, max_wait_s: float) -> float:
        """Take one token for ``cls`` at ``source_id``: the seconds waited. Raises
        :class:`SourceBusy` when no token came within ``max_wait_s`` (or nothing was left to
        wait); ``CancelledError`` propagates with the waiter removed from its queue."""
        if cls not in READ_CLASSES:
            raise ValueError(f"unknown read class {cls!r}")
        sid = str(source_id or "")
        bucket = self._bucket(sid)
        start = self._clock()
        self._refill(bucket, start)
        if self._eligible(bucket, None, cls, start):
            self._take(bucket, cls, start)
            self._count(bucket, cls, 0, start)
            return 0.0
        if max_wait_s <= 0:
            self._refuse(bucket, cls, start)
            raise SourceBusy(SourceBusy.sentence)
        self._seq += 1
        waiter = _Waiter(cls=cls, seq=self._seq)
        bucket.queues[cls].append(waiter)
        deadline = start + max_wait_s
        try:
            while True:
                now = self._clock()
                self._refill(bucket, now)
                if self._eligible(bucket, waiter, cls, now):
                    bucket.queues[cls].remove(waiter)
                    self._take(bucket, cls, now)
                    waited = max(0.0, now - start)
                    self._count(bucket, cls, 0, now)
                    if waited > 0:
                        self._count(bucket, cls, 1, now)
                        if cls == READ_CLASS_CHAT:
                            bucket.chat_reserve_until = now + CHAT_RESERVE_S
                    self._wake(bucket)
                    return waited
                left = deadline - now
                if left <= 0:
                    bucket.queues[cls].remove(waiter)
                    self._refuse(bucket, cls, now)
                    self._wake(bucket)
                    raise SourceBusy(SourceBusy.sentence)
                # At the head of the line: sleep until the next token's arrival; behind another
                # waiter: sleep until a waiter ahead leaves its queue (never polling).
                await self._pause(waiter, self._wake_after(bucket, waiter, cls, now), left)
        except asyncio.CancelledError:
            with contextlib.suppress(ValueError):
                bucket.queues[cls].remove(waiter)
            self._wake(bucket)
            raise

    def _refuse(self, bucket: _Bucket, cls: str, now: float) -> None:
        self._count(bucket, cls, 2, now)
        if cls == READ_CLASS_CHAT:
            bucket.chat_reserve_until = now + CHAT_RESERVE_S

    # -- reading ------------------------------------------------------------- #
    def counters(self, source_id: str) -> dict[str, dict[str, int]]:
        """``{"granted": {cls: n}, "waited": {...}, "refused": {...}}`` over the last 60 min."""
        out = {name: {cls: 0 for cls in READ_CLASSES} for name in ("granted", "waited", "refused")}
        bucket = self._buckets.get(str(source_id or ""))
        if bucket is None:
            return out
        oldest = int(self._clock() // 60) - WINDOW_MINUTES + 1
        for slot, per_class in bucket.slots.items():
            if slot < oldest:
                continue
            for cls, (granted, waited, refused) in per_class.items():
                out["granted"][cls] += granted
                out["waited"][cls] += waited
                out["refused"][cls] += refused
        return out

    def health_entry(self, source_id: str) -> dict[str, Any]:
        """The ``read_limiter`` field of a source health row (zeros for an unread source)."""
        counts = self.counters(source_id)
        return {**counts, "capacity": self.capacity(), "window_minutes": WINDOW_MINUTES,
                "process_local": True}

    def snapshot(self) -> list[dict[str, Any]]:
        """One entry per source seen in the last 60 minutes."""
        now = self._clock()
        out: list[dict[str, Any]] = []
        for sid, bucket in sorted(self._buckets.items()):
            if now - bucket.last_seen > WINDOW_MINUTES * 60:
                continue
            self._refill(bucket, now)
            counts = self.counters(sid)
            out.append({
                "source_id": sid, "rate_per_minute": self.rate(), "capacity": self.capacity(),
                "tokens": round(bucket.tokens, 2),
                "classes": {cls: {name: counts[name][cls] for name in ("granted", "waited", "refused")}
                            for cls in READ_CLASSES},
                "window_minutes": WINDOW_MINUTES,
            })
        return out

    def reset(self) -> None:
        """Forget every bucket (tests; a restart does the same)."""
        self._buckets.clear()


def _default_rate() -> int:
    return _DEFAULT_RATE


def _default_floor() -> int:
    return _DEFAULT_BURST_FLOOR


#: The process singleton, configured by ``AppState`` at startup (:func:`configure`).
LIMITER: SourceReadLimiter = SourceReadLimiter(_default_rate, _default_floor)


def configure(rate_per_minute: Callable[[], int], burst_floor: Callable[[], int], *,
              clock: Callable[[], float] = time.monotonic,
              sleep: Callable[[float], Awaitable[Any]] | None = None) -> SourceReadLimiter:
    """Point the process limiter at the live settings (and, in tests, a fake clock). The
    buckets are kept, so reconfiguring never forgets what was granted."""
    LIMITER._rate = rate_per_minute
    LIMITER._floor = burst_floor
    LIMITER._clock = clock
    LIMITER._sleep = sleep or asyncio.sleep
    return LIMITER


@contextlib.contextmanager
def read_class_scope(cls: ReadClass, *, deadline: float | None = None) -> Iterator[None]:
    """Set the read class (and an optional ``time.monotonic`` deadline) for the task: every
    metered read inside must enter :func:`read_scope` (else ``ReadNotScoped``)."""
    if cls not in READ_CLASSES:
        raise ValueError(f"unknown read class {cls!r}")
    with read_class_context(cls, deadline):
        yield


def current_read_class() -> tuple[str, float | None] | None:
    return current_read_class_info()


@dataclass
class ReadScope:
    """What :func:`read_scope` granted: the seconds waited and the read record it watches."""

    source_id: str
    read_class: str | None
    waited_s: float
    record: dict[str, Any]


@contextlib.asynccontextmanager
async def read_scope(source_id: str | None, *, read_class: str | None = None,
                     deadline: float | None = None, reserve_s: float = 0.0,
                     record: dict[str, Any] | None = None, metered: bool = True,
                     limiter: SourceReadLimiter | None = None) -> AsyncIterator[ReadScope]:
    """THE one place a read permit is taken (LOGS-D6, LOGS-D31).

    The class is ``read_class``, else the task's current class (:func:`read_class_scope`); with
    no class (or ``metered=False``, a memory read) no permit is taken. The wait is bounded by
    ``min(class wait, deadline - now - reserve_s)`` (``deadline`` defaults to the class scope's);
    :class:`SourceBusy` when it expires or nothing is left to wait (the record, when given, is
    marked ``status: "busy"``). Inside the block the source counts as permitted for
    ``announce_send``. ``record`` (an existing read record, the exact recount's case) that is
    already permitted takes no second permit and is watched again, so its one pre-send audit
    row is not written twice. Without ``record``, the watched record is used when it is this
    source's (a read nested in another source's read is its own read: its own permit, its own
    record, its own pre-send row), else a fresh one is opened and watched, so the
    ``before_send`` callback runs once for every request of the read."""
    lim = limiter or LIMITER
    sid = str(source_id or "")
    info = current_read_class_info()
    cls = read_class or (info[0] if info else None)
    if deadline is None and info is not None:
        deadline = info[1]
    rec = record
    if rec is None:
        watched = watched_read_record()
        if watched is not None and str(watched.get("source_id") or "") == sid:
            rec = watched
    already = rec is not None and bool(rec.get("_permitted"))
    waited = 0.0
    if cls is not None and metered and not already:
        wait = CLASS_MAX_WAIT_S.get(cls, 0.0)
        if deadline is not None:
            wait = min(wait, float(deadline) - time.monotonic() - float(reserve_s or 0.0))
        try:
            waited = await lim.acquire(sid, cls, max_wait_s=wait)
        except SourceBusy:
            if rec is not None:
                rec["status"] = "busy"
            raise
    opened = rec is None
    if opened:
        rec = {"source_id": sid}
    assert rec is not None
    if cls is not None and metered:
        rec["_permitted"] = True
    if waited:
        rec["waited_s"] = round(waited, 3)
    scope = ReadScope(source_id=sid, read_class=cls, waited_s=waited, record=rec)
    watch = opened or (record is not None and watched_read_record() is not record)
    with permitted_source(sid):
        if watch:
            with watch_sent_query(rec):
                yield scope
        else:
            yield scope


__all__ = [
    "CLASS_MAX_WAIT_S", "LIMITER", "ReadClass", "ReadScope", "SourceBusy", "SourceReadLimiter",
    "configure", "current_read_class", "read_class_scope", "read_scope",
]

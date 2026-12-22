"""Held-back counts: events dated in the future that polling leaves for later (Round 21, FIX-D6, FIX-D7).

Every poll read is bounded at its own start time by this server's clock (FIX-D3), so an
event dated after it waits until a later read whose start passes its time. After a feed's
poll read the connector starts one background count of such events (more than
:data:`FUTURE_SLACK_MS` ahead, in the indices the feed owns) and records the reading here;
the source insights show it.

The readings live in process memory only: no store, no mapping, empty after a restart until
the next count, at most :data:`MAX_ENTRIES` keys (the oldest dropped). A reading names the
time it was taken, so a deleted source's reading simply ages out of use.

At most one count is in flight per source (:func:`busy`, :func:`start`) and at most one
attempt is made per source and feed every :data:`COUNT_EVERY_S` seconds (:func:`due`,
:func:`mark_attempt`). A poller rebuilt or stopped cancels the counts in flight before it
closes their clients (:func:`cancel`, :func:`cancel_and_wait`), so a source edit, removal or
shutdown never reads as a skipped step. Every function swallows its own errors: a count can
never reach the poll that started it. Standard library only.
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections import OrderedDict
from collections.abc import Coroutine
from dataclasses import dataclass
from typing import Any

logger = logging.getLogger("tlsoc.connectors.future_dated")

#: Counted only when more than a minute after the bound, so ordinary clock drift reads zero.
FUTURE_SLACK_MS = 60_000
#: At most one attempt per source and feed every 5 minutes.
COUNT_EVERY_S = 300.0
#: The client-side bound beside the body's ``"5s"``.
COUNT_TIMEOUT_S = 5.0
MAX_ENTRIES = 1_000
#: The test suite turns it off (autouse fixture); the tests of the count turn it on.
COUNT_ON_POLL = True


@dataclass(frozen=True)
class FutureReading:
    """One held-back count for one source and feed."""

    count: int                # events in the indices the feed owns
    at_least: bool            # True when more than 100 indices held such events
    latest_ms: int | None     # the latest such event's time
    checked_at_ms: int        # the read's bound U


_READINGS: OrderedDict[tuple[str, str], FutureReading] = OrderedDict()
_ATTEMPTS: OrderedDict[tuple[str, str], float] = OrderedDict()
_TASKS: dict[str, asyncio.Task[Any]] = {}


def _mono(mono: float | None) -> float:
    return time.monotonic() if mono is None else float(mono)


def _put(table: OrderedDict, key: tuple[str, str], value: Any) -> None:
    table[key] = value
    table.move_to_end(key)
    while len(table) > MAX_ENTRIES:
        table.popitem(last=False)


def due(source_id: str, feed_id: str, *, mono: float | None = None) -> bool:
    """True when the key was never attempted in this process or its last attempt is at
    least :data:`COUNT_EVERY_S` old (attempts, not successes: a failing count retries at
    most every 5 minutes)."""
    try:
        last = _ATTEMPTS.get((str(source_id), str(feed_id)))
        return last is None or _mono(mono) - last >= COUNT_EVERY_S
    except Exception:  # noqa: BLE001 (never reaches the poll)
        logger.debug("held-back due check failed", exc_info=True)
        return False


def mark_attempt(source_id: str, feed_id: str, *, mono: float | None = None) -> None:
    try:
        _put(_ATTEMPTS, (str(source_id), str(feed_id)), _mono(mono))
    except Exception:  # noqa: BLE001 (never reaches the poll)
        logger.debug("held-back attempt mark failed", exc_info=True)


def busy(source_id: str) -> bool:
    """True while a count task for the source is running."""
    try:
        task = _TASKS.get(str(source_id))
        return task is not None and not task.done()
    except Exception:  # noqa: BLE001 (never reaches the poll)
        logger.debug("held-back busy check failed", exc_info=True)
        return True


def _finished(source_id: str, task: asyncio.Task[Any]) -> None:
    try:
        if _TASKS.get(source_id) is task:
            del _TASKS[source_id]
        if not task.cancelled():
            task.exception()  # retrieved, so it is never reported as unhandled
    except Exception:  # noqa: BLE001 (a task's own end never raises)
        logger.debug("held-back task end failed", exc_info=True)


def start(source_id: str, coro: Coroutine[Any, Any, None]) -> bool:
    """Run ``coro`` as a task on the running loop, holding a strong reference until it
    ends (one per source). When the source is busy or no loop is running, ``coro`` is
    closed unrun and the answer is False."""
    key = str(source_id)
    try:
        if busy(key):
            coro.close()
            return False
        loop = asyncio.get_running_loop()
        task = loop.create_task(coro)
    except Exception:  # noqa: BLE001 (no running loop, or the loop refused the task)
        try:
            coro.close()
        except Exception:  # noqa: BLE001
            pass
        return False
    _TASKS[key] = task
    task.add_done_callback(lambda t, k=key: _finished(k, t))
    return True


def record(source_id: str, feed_id: str, reading: FutureReading) -> None:
    try:
        _put(_READINGS, (str(source_id), str(feed_id)), reading)
    except Exception:  # noqa: BLE001 (never reaches the poll)
        logger.debug("held-back record failed", exc_info=True)


def reading(source_id: str, feed_id: str) -> FutureReading | None:
    try:
        return _READINGS.get((str(source_id), str(feed_id)))
    except Exception:  # noqa: BLE001 (a read never raises)
        return None


def cancel(source_id: str | None = None) -> list[asyncio.Task[Any]]:
    """Cancel the count in flight for one source, or every count (Round 21, review FIX-R2: a
    poller rebuilt or stopped, the server shutting down). A cancelled count records no reading
    and notes no skipped step. Returns the cancelled tasks, so an async caller can await them."""
    out: list[asyncio.Task[Any]] = []
    try:
        keys = [str(source_id)] if source_id is not None else list(_TASKS)
        for key in keys:
            task = _TASKS.get(key)
            if task is not None and not task.done():
                task.cancel()
                out.append(task)
    except Exception:  # noqa: BLE001 (a closed loop)
        logger.debug("held-back count cancel failed", exc_info=True)
    return out


async def cancel_and_wait(source_id: str | None = None, *, timeout: float = COUNT_TIMEOUT_S) -> None:
    """:func:`cancel`, then wait (at most ``timeout`` seconds) for the cancelled counts on this
    loop to end, so none is left pending when the loop closes."""
    tasks = cancel(source_id)
    try:
        loop = asyncio.get_running_loop()
        mine = [t for t in tasks if t.get_loop() is loop]
        if mine:
            await asyncio.wait(mine, timeout=timeout)
    except Exception:  # noqa: BLE001 (never reaches the caller)
        logger.debug("held-back count wait failed", exc_info=True)


async def settle() -> None:
    """Await every count in flight (tests)."""
    while True:
        pending = [t for t in list(_TASKS.values()) if not t.done()]
        if not pending:
            return
        await asyncio.gather(*pending, return_exceptions=True)


def reset() -> None:
    """Cancel every count in flight and clear every reading and attempt (tests)."""
    for task in list(_TASKS.values()):
        try:
            task.cancel()
        except Exception:  # noqa: BLE001 (a closed loop)
            pass
    _TASKS.clear()
    _READINGS.clear()
    _ATTEMPTS.clear()


__all__ = [
    "COUNT_EVERY_S", "COUNT_ON_POLL", "COUNT_TIMEOUT_S", "FUTURE_SLACK_MS", "FutureReading",
    "MAX_ENTRIES", "busy", "cancel", "cancel_and_wait", "due", "mark_attempt", "reading", "record", "reset",
    "settle", "start",
]

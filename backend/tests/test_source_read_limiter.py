"""Round 20 (LOGS SPEC 4.4, L1 to L6): the per-source read limiter.

Chat first, investigations next, the daily review and trial reads last; ``read_scope`` is the one
place a permit is taken; a metered send outside it is refused before anything is sent. The
fairness tests run on a fake clock (an event-driven simulation, so ten simulated minutes take
well under a second).
"""

from __future__ import annotations

import asyncio
import heapq
import itertools
import time

import pytest

from app.connectors.base import ReadNotScoped, announce_send, watch_sent_query
from app.engine import source_read_limiter as srl
from app.engine.source_read_limiter import SourceBusy, SourceReadLimiter, read_class_scope, read_scope


class FakeClock:
    """A monotonic clock whose sleeps wake in time order when :meth:`run_until` advances it."""

    def __init__(self) -> None:
        self.now = 0.0
        self._sleepers: list[tuple[float, int, asyncio.Future]] = []
        self._seq = itertools.count()

    def __call__(self) -> float:
        return self.now

    async def sleep(self, seconds: float) -> None:
        fut = asyncio.get_running_loop().create_future()
        heapq.heappush(self._sleepers, (self.now + max(0.0, seconds), next(self._seq), fut))
        await fut

    async def run_until(self, end: float) -> None:
        while True:
            for _ in range(5):
                await asyncio.sleep(0)
            if not self._sleepers:
                self.now = end
                return
            at, _seq, fut = heapq.heappop(self._sleepers)
            if at > end:
                heapq.heappush(self._sleepers, (at, _seq, fut))
                self.now = end
                return
            self.now = max(self.now, at)
            if not fut.done():
                fut.set_result(None)


def _limiter(clock: FakeClock, rate: int = 120, floor: int = 40) -> SourceReadLimiter:
    return SourceReadLimiter(lambda: rate, lambda: floor, clock=clock, sleep=clock.sleep)


# --------------------------------------------------------------------------- #
# L1: chat keeps its share under a saturating investigation load
# --------------------------------------------------------------------------- #
async def test_chat_keeps_at_least_thirty_percent_under_a_saturating_investigation_load() -> None:
    clock = FakeClock()
    lim = _limiter(clock)
    granted = {"chat": 0, "investigation": 0}
    stop = False

    async def investigator() -> None:
        while not stop:
            try:
                await lim.acquire("siem", "investigation", max_wait_s=20.0)
                granted["investigation"] += 1
            except SourceBusy:
                pass

    async def chat() -> None:
        while not stop:
            try:
                await lim.acquire("siem", "chat", max_wait_s=2.0)
                granted["chat"] += 1
            except SourceBusy:
                pass
            await clock.sleep(0.5)

    tasks = [asyncio.create_task(investigator()) for _ in range(50)] + [asyncio.create_task(chat())]
    await clock.run_until(600.0)
    stop = True
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
    # Demand 120 a minute (every 0.5 s); 0.3 R is 36 a minute: at least 360 in ten minutes.
    assert granted["chat"] >= 360
    assert granted["investigation"] > 0
    assert sum(granted.values()) <= 40 + 120 * 10 + 1  # never more than capacity plus refill


# --------------------------------------------------------------------------- #
# L2: the review class is last
# --------------------------------------------------------------------------- #
async def test_review_never_takes_a_token_while_an_investigation_waits() -> None:
    clock = FakeClock()
    lim = _limiter(clock)
    for _ in range(40):
        await lim.acquire("siem", "investigation", max_wait_s=0.0)
    waiter = asyncio.create_task(lim.acquire("siem", "investigation", max_wait_s=20.0))
    await clock.run_until(0.1)
    review = asyncio.create_task(lim.acquire("siem", "review", max_wait_s=20.0))
    await clock.run_until(0.6)  # one token arrives at 0.5 s: the investigation takes it
    assert waiter.done() and not review.done()
    await clock.run_until(30.0)
    assert review.done()


async def test_review_takes_at_most_a_fifth_of_the_rate_per_minute() -> None:
    clock = FakeClock()
    lim = _limiter(clock)
    granted = 0
    for _ in range(200):
        try:
            await lim.acquire("siem", "review", max_wait_s=0.0)
            granted += 1
        except SourceBusy:
            break
    assert granted == 24  # floor(0.2 * 120)
    clock.now = 61.0  # the 60 s window has passed
    await lim.acquire("siem", "review", max_wait_s=0.0)


# --------------------------------------------------------------------------- #
# L3: waits, busy, cancellation, counters
# --------------------------------------------------------------------------- #
async def test_chat_waits_at_most_two_seconds_then_is_busy() -> None:
    clock = FakeClock()
    lim = _limiter(clock, rate=10, floor=10)  # capacity 10, a token every 6 s
    for _ in range(10):
        await lim.acquire("siem", "chat", max_wait_s=0.0)
    task = asyncio.create_task(lim.acquire("siem", "chat", max_wait_s=2.0))
    await clock.run_until(2.5)
    with pytest.raises(SourceBusy):
        await task
    counts = lim.counters("siem")
    assert counts["granted"]["chat"] == 10 and counts["refused"]["chat"] == 1


async def test_a_wait_that_leaves_no_time_is_busy_at_once_and_read_scope_marks_the_record() -> None:
    clock = FakeClock()
    lim = _limiter(clock, rate=10, floor=10)
    for _ in range(10):
        await lim.acquire("siem", "investigation", max_wait_s=0.0)
    record: dict = {}
    deadline = time.monotonic() + 3.0
    with pytest.raises(SourceBusy):
        # 3 s left less the per-source timeout (8 s) plus one second: nothing to wait.
        async with read_scope("siem", read_class="investigation", deadline=deadline, reserve_s=9.0,
                              record=record, limiter=lim):
            pass
    assert record["status"] == "busy"
    assert lim.counters("siem")["refused"]["investigation"] == 1


async def test_a_cancelled_waiter_leaves_the_queue() -> None:
    clock = FakeClock()
    lim = _limiter(clock, rate=10, floor=10)
    for _ in range(10):
        await lim.acquire("siem", "investigation", max_wait_s=0.0)
    task = asyncio.create_task(lim.acquire("siem", "investigation", max_wait_s=20.0))
    await clock.run_until(0.1)
    assert len(lim._buckets["siem"].queues["investigation"]) == 1
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert len(lim._buckets["siem"].queues["investigation"]) == 0


async def test_waited_counter_and_health_entry() -> None:
    clock = FakeClock()
    lim = _limiter(clock, rate=60, floor=10)  # capacity 15
    for _ in range(15):
        await lim.acquire("siem", "investigation", max_wait_s=0.0)
    task = asyncio.create_task(lim.acquire("siem", "investigation", max_wait_s=20.0))
    await clock.run_until(1.5)
    assert await task > 0
    entry = lim.health_entry("siem")
    assert entry["granted"]["investigation"] == 16 and entry["waited"]["investigation"] == 1
    assert entry["capacity"] == 15 and entry["window_minutes"] == 60 and entry["process_local"] is True
    assert lim.health_entry("never-read")["granted"] == {"chat": 0, "investigation": 0, "review": 0}
    snap = lim.snapshot()
    assert snap[0]["source_id"] == "siem" and snap[0]["classes"]["investigation"]["granted"] == 16


# --------------------------------------------------------------------------- #
# L4: one permit per read record; unclassed and ring reads take none; fail closed
# --------------------------------------------------------------------------- #
async def test_one_permit_per_read_record_and_none_unclassed() -> None:
    clock = FakeClock()
    lim = _limiter(clock)
    record: dict = {}
    with read_class_scope("chat"):
        async with read_scope("siem", record=record, limiter=lim):
            with watch_sent_query(record):
                await announce_send("q1", source_id="siem")
                await announce_send("q2", source_id="siem")  # a second page: no second permit
        async with read_scope("siem", record=record, limiter=lim):  # the recount re-enters
            await announce_send("q3", source_id="siem")
        async with read_scope("ring", metered=False, limiter=lim):
            await announce_send(None, "ring", source_id="ring", metered=False)
    async with read_scope("siem", limiter=lim):  # no class: the explorer, the poller
        await announce_send("q4", source_id="siem")
    assert lim.counters("siem")["granted"]["chat"] == 1
    assert "ring" not in lim._buckets


async def test_a_metered_send_outside_read_scope_is_refused() -> None:
    with read_class_scope("investigation"):
        with pytest.raises(ReadNotScoped):
            await announce_send("q", source_id="siem")
        # A memory read is never metered.
        await announce_send(None, "ring", source_id="ring", metered=False)
    await announce_send("q", source_id="siem")  # unclassed: never refused


async def test_the_connector_sends_nothing_outside_read_scope() -> None:
    from app.config import Preferences
    from app.connectors.base import StructuredQuery
    from app.connectors.elastic import ElasticConnector
    from app.es.fake import InMemoryESClient

    client = InMemoryESClient()
    sent: list = []
    original = client.search_logs

    async def spy(index, body):
        sent.append(body)
        return await original(index, body)

    client.search_logs = spy  # type: ignore[method-assign]
    conn = ElasticConnector(client, connector_id="siem")
    with read_class_scope("chat"):
        with pytest.raises(ReadNotScoped):
            await conn.search(Preferences(), StructuredQuery(time_from="now-1h", time_to="now", size=1))
    assert sent == []


# --------------------------------------------------------------------------- #
# L5, L6: settings apply at once; one chat question at its bound is never refused
# --------------------------------------------------------------------------- #
async def test_a_settings_change_applies_to_the_next_acquire() -> None:
    clock = FakeClock()
    rate = {"r": 120, "f": 40}
    lim = SourceReadLimiter(lambda: rate["r"], lambda: rate["f"], clock=clock, sleep=clock.sleep)
    assert lim.capacity() == 40
    rate["f"] = 80
    assert lim.capacity() == 80
    rate["r"] = 600
    assert lim.capacity() == 150
    rate["r"] = 0  # a broken value never stops the limiter
    assert lim.rate() == 1


async def test_one_chat_question_at_its_read_bound_is_never_refused() -> None:
    clock = FakeClock()
    lim = _limiter(clock, rate=10, floor=40)
    for _ in range(40):
        await lim.acquire("siem", "chat", max_wait_s=0.0)
    assert lim.counters("siem")["refused"]["chat"] == 0


def test_the_process_limiter_reads_the_live_settings() -> None:
    from app.config import Preferences

    prefs = Preferences.model_validate({"caps": {"max_log_reads_per_minute_per_source": 600},
                                        "chat_agent": {"max_log_reads_per_turn": 100}})

    lim = srl.configure(lambda: prefs.caps.max_log_reads_per_minute_per_source,
                        lambda: prefs.chat_agent.max_log_reads_per_turn)
    try:
        assert lim is srl.LIMITER and lim.capacity() == 150
    finally:
        srl.configure(lambda: 120, lambda: 40)

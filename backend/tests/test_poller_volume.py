"""Round 19 EVR (C06): a 100,000 events an hour tick stays inside stated bounds.

``Poller.poll_once`` over a fake pull connector (one feed declared as Events; 833 new events a tick,
a 5,000-event correlation window over 500 entities, 10 per entity) with the real
``InvestigationPipeline`` on the in-memory Elasticsearch stores and the mock model, in signal mode.
Saves, bytes saved, refreshes (every case save refreshes), audit rows and ``case.changed`` frames are
counted through wrapped writers. Bounds: tick 1 at most 15 s, 500 candidate saves, 501 audit rows,
500 frames; tick 2 (30 s later) at most 8 s and 50 saves; the tick after 120 s flushes at most 500
saves; no case document over 200,000 bytes. ``stats["stage_ms"]`` is printed. With
``poll_batch_size=10`` and 1,000 window events the window reads truncated in the stats, the POLL
summary and the tick snapshot. A missed bound is a defect to fix, never a bound to raise.

The bounds are the poller's: the measured runs start on a collected and frozen heap
(``earlier_heap_frozen`` in ``conftest.py``), so a full garbage collection over what the tests
before this one left is never charged to a tick (Round 21, pull request 166).

The 1,000,000 events an hour run (8,333 new a tick) is printed, not gated: set ``EVR_VOLUME_1M=1``.
"""

from __future__ import annotations

import json
import os
import time
from collections import defaultdict
from typing import Any

import pytest

import app.stores.cases as cases_mod
from app.config import IndexPattern, Preferences
from app.engine.case_members import EventAttachBuffer
from app.engine.poller import Poller
from app.models import RawEvent
from app.stores.cursor_store import CursorStore
from app.utils import now_utc, to_millis
from tests._evr_helpers import routing_prefs

asyncio_mark = pytest.mark.asyncio
ENTITIES = 500
PER_ENTITY_WINDOW = 10


class _FakeConnector:
    """A pull source with one feed declared as Events. ``tick(n)`` makes ``n`` new events spread over
    the entities; ``poll_feed`` returns them once; ``poll`` returns the newest 10 per entity."""

    connector_id = "s1"

    def __init__(self) -> None:
        self._feed = IndexPattern.model_validate({"pattern": "logs-*", "id": "evt", "role": "events"})
        self._by_entity: dict[int, list[RawEvent]] = defaultdict(list)
        self._new: list[RawEvent] = []
        self._seq = 0
        self.now_ms = to_millis(now_utc()) - 3_600_000

    def feeds(self) -> list[IndexPattern]:
        return [self._feed]

    def tick(self, n: int, *, advance_s: int = 30) -> None:
        self.now_ms += advance_s * 1000
        self._new = []
        for i in range(n):
            self._seq += 1
            entity = self._seq % ENTITIES
            ev = RawEvent(
                id=f"e{self._seq}", index="logs-a", source={},
                timestamp_millis=self.now_ms - (n - i), ip=f"10.{entity // 250}.{entity % 250}.1",
                user="svc", host=f"srv-{entity}", rule="dns_query", rule_name="dns_query",
                severity=5.0, index_role="events", role_declared=True, source_id="s1",
                source_name="SIEM", feed_id="evt",
            )
            self._new.append(ev)
            bucket = self._by_entity[entity]
            bucket.append(ev)
            del bucket[:-PER_ENTITY_WINDOW]

    async def poll_feed(self, prefs, feed, cursor, cold_from) -> list[RawEvent]:
        return [ev.model_copy() for ev in self._new]

    async def poll(self, prefs, cursor, from_millis) -> list[RawEvent]:
        return [ev.model_copy() for bucket in self._by_entity.values() for ev in bucket]


class _Clock:
    def __init__(self) -> None:
        self.t = 5_000_000.0

    def __call__(self) -> float:
        return self.t


class _Counters:
    def __init__(self) -> None:
        self.saves = 0
        self.bytes = 0
        self.largest = 0
        self.frames = 0


def _wire(app_state, monkeypatch, counters: _Counters, clock: _Clock) -> tuple[Poller, Any]:
    store = app_state.cases
    real_save = store.save

    async def save(case):
        counters.saves += 1
        size = len(json.dumps(case.model_dump(mode="json")))
        counters.bytes += size
        counters.largest = max(counters.largest, size)
        await real_save(case)

    real_publish = cases_mod.publish_case_changed

    def publish(case, **kw):
        counters.frames += 1
        return real_publish(case, **kw)

    monkeypatch.setattr(store, "save", save)
    monkeypatch.setattr(cases_mod, "publish_case_changed", publish)
    app_state.pipeline.event_attach_buffer = EventAttachBuffer(clock=clock)
    connector = _FakeConnector()
    poller = Poller(app_state.es, store, CursorStore(app_state.es), app_state.audit,
                    app_state.pipeline, lambda: app_state.prefs, source=connector)
    return poller, connector


def _say(capsys, text: str) -> None:
    with capsys.disabled():
        print(text)


async def _audit_rows(app_state) -> int:
    return len(await app_state.audit.records(limit=20_000))


def _prefs(app_state, **kw) -> Preferences:
    prefs = routing_prefs(base=app_state.prefs, **kw)
    prefs.sources = []  # the fake connector carries the feed; routing reads the events' stamps
    return prefs


@asyncio_mark
async def test_a_100000_an_hour_tick_stays_inside_its_bounds(earlier_heap_frozen, app_state, monkeypatch,
                                                             capsys) -> None:
    counters, clock = _Counters(), _Clock()
    poller, connector = _wire(app_state, monkeypatch, counters, clock)
    prefs = _prefs(app_state)
    # Fill the window: ten ticks of history before the measured run (not counted).
    for _ in range(9):
        connector.tick(500)
    connector._new = []  # noqa: SLF001 - the history is window context only

    rows_before = await _audit_rows(app_state)
    connector.tick(833)
    started = time.perf_counter()
    stats = await poller.poll_once(prefs)
    tick1 = time.perf_counter() - started
    rows_after = await _audit_rows(app_state)
    _say(capsys, f"\ntick 1: {tick1:.2f}s saves={counters.saves} bytes={counters.bytes} "
          f"frames={counters.frames} audit={rows_after - rows_before} stage_ms={stats['stage_ms']}")
    assert stats["window_events"] == ENTITIES * PER_ENTITY_WINDOW
    assert stats["candidates"] == ENTITIES and stats["investigated"] == 0
    assert tick1 <= 15.0
    assert counters.saves == ENTITIES
    assert counters.frames == ENTITIES  # one save, one refresh, one frame per case
    assert rows_after - rows_before == ENTITIES + 1
    assert set(stats["stage_ms"]) == {"read", "correlate", "handle", "noise", "cross_source", "baseline"}

    saves1 = counters.saves
    clock.t += 30
    connector.tick(833)
    started = time.perf_counter()
    stats = await poller.poll_once(prefs)
    tick2 = time.perf_counter() - started
    _say(capsys, f"tick 2: {tick2:.2f}s saves={counters.saves - saves1} stage_ms={stats['stage_ms']}")
    assert stats["attached"] == ENTITIES and stats["candidates"] == 0
    assert tick2 <= 8.0
    assert counters.saves - saves1 <= 50

    for _ in range(2):  # 60 and 90 seconds: still inside the save interval
        clock.t += 30
        connector.tick(833)
        await poller.poll_once(prefs)
    saves_before_flush = counters.saves
    clock.t += 30  # 120 seconds since the registration save
    connector.tick(833)
    started = time.perf_counter()
    await poller.poll_once(prefs)
    flush = time.perf_counter() - started
    _say(capsys, f"tick at 120 s: {flush:.2f}s saves={counters.saves - saves_before_flush} "
          f"largest case={counters.largest} B")
    assert counters.saves - saves_before_flush <= ENTITIES
    assert counters.largest <= 200_000
    cases, _ = await app_state.cases.list(limit=5, sort_field="member_count")
    assert cases and all(c.member_count >= PER_ENTITY_WINDOW for c in cases)


@asyncio_mark
async def test_a_truncated_window_is_flagged(app_state, monkeypatch) -> None:
    counters, clock = _Counters(), _Clock()
    poller, connector = _wire(app_state, monkeypatch, counters, clock)
    prefs = _prefs(app_state)
    prefs.poll_batch_size = 10
    for _ in range(2):
        connector.tick(500)
    stats = await poller.poll_once(prefs)
    assert stats["window_events"] == 1000 and stats["window_truncated"] is True
    rows = [r for r in await app_state.audit.records(limit=50)
            if r.get("actor") == "poller" and str(r.get("result_summary", "")).startswith("polled=")]
    assert rows and rows[0]["result_summary"].endswith(" window_truncated=1")
    assert poller._last_tick["stats"]["window_truncated"] is True  # noqa: SLF001
    # A connector that says so itself wins over the inference.
    connector.last_poll_window_truncated = False
    connector.tick(5)
    assert (await poller.poll_once(prefs))["window_truncated"] is False


@pytest.mark.skipif(os.environ.get("EVR_VOLUME_1M") != "1", reason="printed on demand, not gated")
@asyncio_mark
async def test_a_1000000_an_hour_tick_is_printed(earlier_heap_frozen, app_state, monkeypatch,
                                                 capsys) -> None:
    counters, clock = _Counters(), _Clock()
    poller, connector = _wire(app_state, monkeypatch, counters, clock)
    prefs = _prefs(app_state)
    connector.tick(8333)
    started = time.perf_counter()
    stats = await poller.poll_once(prefs)
    first = time.perf_counter() - started
    clock.t += 30
    connector.tick(8333)
    started = time.perf_counter()
    stats2 = await poller.poll_once(prefs)
    second = time.perf_counter() - started
    with capsys.disabled():
        print(f"\n1M/h tick 1: {first:.2f}s saves={counters.saves} stage_ms={stats['stage_ms']}")
        print(f"1M/h tick 2: {second:.2f}s stage_ms={stats2['stage_ms']}")

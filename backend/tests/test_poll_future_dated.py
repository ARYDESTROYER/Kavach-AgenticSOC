"""Round 21 (FIX-D3 to FIX-D7, #4): every poll read is bounded at its own start time.

A sender whose clock runs ahead (or that writes local time labelled UTC) used to move a feed's
read position into the future, and a correctly dated event indexed afterwards was then skipped.
Every poll read now stops at the moment it starts by this server's clock (``_poll_until_ms``,
frozen here with ``freeze_poll_until``), so an event dated later waits until its time and is
never skipped; after a feed's poll a background count of the events held back runs at most once
every five minutes per feed and never delays the poll. Offline: the in-memory client."""

from __future__ import annotations

import asyncio
import time
from typing import Any

import pytest

from app.config import CorrelationRule
from app.connectors import elastic, future_dated
from app.connectors.elastic import ElasticConnector
from app.connectors.opensearch import OpenSearchConnector
from app.connectors.wazuh import WazuhConnector
from app.constants import CorrelationMode, EntityType
from app.engine import fail_open
from app.engine.poller import Poller
from app.es.fake import InMemoryESClient
from app.es.querybuilder import late_arrival_query, poll_query
from app.models import Cursor
from app.stores.cursor_store import CursorStore
from app.utils import now_utc, to_millis
from tests.conftest import make_log_event

MIN = 60_000
HOUR = 3_600_000


@pytest.fixture
def counting(monkeypatch):
    """Polls start the held-back count (the suite turns it off by default)."""
    monkeypatch.setattr(future_dated, "COUNT_ON_POLL", True)
    yield
    future_dated.reset()


class _Spy(InMemoryESClient):
    """Records every log search body; a count body (``aggs.by_index``) can be held open or
    made to fail."""

    def __init__(self) -> None:
        super().__init__()
        self.bodies: list[dict[str, Any]] = []
        self.mgmt_bodies: list[dict[str, Any]] = []
        self.hold: asyncio.Event | None = None
        self.count_error: Exception | None = None
        self.count_answer: dict[str, Any] | None = None

    async def search_logs(self, index: str, body: dict[str, Any]) -> dict[str, Any]:
        self.bodies.append(body)
        if "by_index" in (body.get("aggs") or {}):
            if self.hold is not None:
                await self.hold.wait()
            if self.count_error is not None:
                raise self.count_error
            if self.count_answer is not None:
                return self.count_answer
        return await super().search_logs(index, body)

    async def search(self, index: str, body: dict[str, Any], *args: Any, **kwargs: Any) -> dict[str, Any]:
        self.mgmt_bodies.append(body)
        return await super().search(index, body, *args, **kwargs)

    def count_bodies(self) -> list[dict[str, Any]]:
        return [b for b in self.bodies if "by_index" in (b.get("aggs") or {})]

    def frontier_bounds(self, time_field: str = "@timestamp") -> list[int]:
        out: list[int] = []
        for body in self.bodies:
            for clause in ((body.get("query") or {}).get("bool") or {}).get("filter") or []:
                rng = (clause.get("range") or {}).get(time_field) if isinstance(clause, dict) else None
                if isinstance(rng, dict) and "lte" in rng and "gte" not in rng:
                    out.append(int(rng["lte"]))
        return out


def _ev(ts: int, ip: str = "203.0.113.10") -> dict[str, Any]:
    return make_log_event(ip=ip, ts_millis=ts)


def _prefs(app_state, *, lookback_minutes: int = 60, n: int = 99):
    prefs = app_state.prefs.model_copy(deep=True)
    prefs.cold_start_lookback_minutes = lookback_minutes
    prefs.default_correlation = CorrelationRule(
        mode=CorrelationMode.THRESHOLD, n=n, window_seconds=3600, group_by=EntityType.IP)
    return prefs


def _poller(app_state, conn, store: CursorStore) -> Poller:
    return Poller(app_state.es, app_state.cases, store, app_state._real_audit,
                  app_state.pipeline, app_state.get_prefs, source=conn)


# --------------------------------------------------------------------------- #
# The bound (FIX-D3) and why nothing is skipped (FIX-D4)
# --------------------------------------------------------------------------- #
async def test_a_future_dated_event_never_moves_the_cursor_past_the_poll_start(app_state, freeze_poll_until) -> None:
    now = freeze_poll_until(to_millis(now_utc()))
    es = InMemoryESClient()
    es.add_log("all-logs-a", _ev(now - 30_000), doc_id="past")
    es.add_log("all-logs-a", _ev(now + 2 * HOUR), doc_id="ahead")
    conn = ElasticConnector(es, connector_id="s1")
    scan = await conn.poll_scan(_prefs(app_state), Cursor(timestamp_millis=now - MIN), now - HOUR)
    assert [e.id for e in scan.events] == ["past"]
    assert scan.scan_max_ts <= now


async def test_a_correct_event_indexed_after_a_future_one_is_read(app_state, freeze_poll_until) -> None:
    """The skip of SPEC 15.3, now read: before 0.2.2 the cursor moved two hours ahead and the
    event dated ten seconds ago, indexed afterwards, was never read into a case."""
    now = freeze_poll_until(to_millis(now_utc()))
    es = InMemoryESClient()
    es.add_log("all-logs-a", _ev(now - 30_000), doc_id="past")
    es.add_log("all-logs-a", _ev(now + 2 * HOUR), doc_id="ahead")
    store = CursorStore(InMemoryESClient())
    poller = _poller(app_state, ElasticConnector(es, connector_id="s1"), store)
    prefs = _prefs(app_state)
    first = await poller.poll_once(prefs)
    assert first["new"] == 1
    assert (await store.load()).timestamp_millis <= now
    es.add_log("all-logs-a", _ev(now - 10_000), doc_id="late")
    freeze_poll_until(now + 1_000)
    second = await poller.poll_once(prefs)
    assert second["new"] == 1
    assert (await store.load()).timestamp_millis <= now + 1_000


async def test_a_future_dated_event_is_read_once_its_time_arrives(app_state, freeze_poll_until) -> None:
    now = freeze_poll_until(to_millis(now_utc()))
    es = InMemoryESClient()
    es.add_log("all-logs-a", _ev(now - 30_000), doc_id="past")
    es.add_log("all-logs-a", _ev(now + 2 * HOUR), doc_id="ahead")
    conn = ElasticConnector(es, connector_id="s1")
    prefs = _prefs(app_state)
    cursor = Cursor(timestamp_millis=now - MIN)
    before = await conn.poll_scan(prefs, cursor, now - HOUR)
    assert [e.id for e in before.events] == ["past"]
    freeze_poll_until(now + 2 * HOUR + 1_000)
    after = await conn.poll_scan(prefs, Cursor(timestamp_millis=before.scan_max_ts,
                                               boundary_ids=before.scan_boundary_ids), now - HOUR)
    assert [e.id for e in after.events] == ["ahead"]


async def test_a_server_clock_behind_delays_but_never_skips(app_state, freeze_poll_until) -> None:
    """FIX-D4: this server's clock behind the true time delays every event, never skips one."""
    now = to_millis(now_utc())
    es = InMemoryESClient()
    for i, minutes in enumerate((5, 3, 1)):
        es.add_log("all-logs-a", _ev(now - minutes * MIN), doc_id=f"e{i}")
    store = CursorStore(InMemoryESClient())
    poller = _poller(app_state, ElasticConnector(es, connector_id="s1"), store)
    prefs = _prefs(app_state)
    freeze_poll_until(now - 10 * MIN)
    behind = await poller.poll_once(prefs)
    assert behind.get("new", 0) == 0
    freeze_poll_until(now)
    caught_up = await poller.poll_once(prefs)
    assert caught_up["new"] == 3
    again = await poller.poll_once(prefs)
    assert again.get("new", 0) == 0


async def test_the_bound_is_the_same_on_every_page_of_one_read(app_state, monkeypatch) -> None:
    now = to_millis(now_utc())
    reads = iter(range(now, now + 1_000_000, 1_000))
    monkeypatch.setattr(elastic, "_poll_until_ms", lambda: next(reads))
    es = _Spy()
    for i in range(7):
        es.add_log("all-logs-a", _ev(now - (10 - i) * 1_000), doc_id=f"e{i}")
    conn = ElasticConnector(es, connector_id="s1")
    prefs = _prefs(app_state)
    prefs.poll_batch_size = 2
    scan = await conn.poll_scan(prefs, Cursor(timestamp_millis=now - MIN), now - HOUR)
    assert len(scan.events) == 7
    bounds = es.frontier_bounds()
    assert len(bounds) >= 4 and set(bounds) == {now}


async def test_the_real_bound_is_this_servers_present(app_state) -> None:
    """Integration finding TST-1 (ruling I8): the one poll test that leaves ``_poll_until_ms``
    unfrozen, so a bound moved later than this server's present (drift slack, say) fails here:
    an event an hour ahead stays unread, and the bound sent is the clock at the read's start."""
    now = to_millis(now_utc())
    es = _Spy()
    es.add_log("all-logs-a", _ev(now - MIN), doc_id="past")
    es.add_log("all-logs-a", _ev(now + HOUR), doc_id="ahead")
    conn = ElasticConnector(es, connector_id="s1")
    before = to_millis(now_utc())
    scan = await conn.poll_scan(_prefs(app_state), Cursor(timestamp_millis=now - 2 * MIN), now - HOUR)
    after = to_millis(now_utc())
    assert [e.id for e in scan.events] == ["past"]
    assert scan.scan_max_ts <= after
    bounds = es.frontier_bounds()
    assert bounds and all(before <= b <= after for b in bounds), (before, bounds, after)
    start = to_millis(now_utc())
    assert start <= elastic._poll_until_ms() <= to_millis(now_utc())


def test_the_held_back_count_ships_switched_on(monkeypatch) -> None:
    """Integration finding TST-2 (ruling I8): the suite's autouse fixture turns the count off for
    every test, so the shipped default is read from a fresh copy of the module, which no fixture
    patches. A count switched off would leave every feed's held-back reading empty for good."""
    import importlib.util
    import sys

    path = future_dated.__file__
    spec = importlib.util.spec_from_file_location("_future_dated_fresh", path)
    assert spec is not None and spec.loader is not None
    fresh = importlib.util.module_from_spec(spec)
    monkeypatch.setitem(sys.modules, "_future_dated_fresh", fresh)
    spec.loader.exec_module(fresh)
    assert future_dated.COUNT_ON_POLL is False  # the autouse fixture, so the pin is not hollow
    assert fresh.COUNT_ON_POLL is True


async def test_a_cold_start_read_is_bounded_too(app_state, freeze_poll_until) -> None:
    now = freeze_poll_until(to_millis(now_utc()))
    es = _Spy()
    es.add_log("all-logs-a", _ev(now - MIN), doc_id="past")
    es.add_log("all-logs-a", _ev(now + HOUR), doc_id="ahead")
    conn = ElasticConnector(es, connector_id="s1")
    scan = await conn.poll_scan(_prefs(app_state), Cursor(), now - HOUR)
    assert [e.id for e in scan.events] == ["past"]
    filters = es.bodies[0]["query"]["bool"]["filter"]
    assert {"range": {"@timestamp": {"gte": now - HOUR, "format": "epoch_millis"}}} in filters
    assert {"range": {"@timestamp": {"lte": now, "format": "epoch_millis"}}} in filters


def test_poll_query_without_until_is_unchanged(app_state) -> None:
    prefs = app_state.prefs
    for cursor in (Cursor(), Cursor(timestamp_millis=1_000, boundary_ids=["i:a"])):
        plain = poll_query(prefs, cursor, 500)
        bounded = poll_query(prefs, cursor, 500, until_millis=9_000)
        assert bounded["query"]["bool"]["filter"][:-1] == plain["query"]["bool"]["filter"]
        assert bounded["query"]["bool"]["filter"][-1] == {
            "range": {prefs.time_field: {"lte": 9_000, "format": "epoch_millis"}}}
        assert {k: v for k, v in bounded.items() if k != "query"} == {k: v for k, v in plain.items() if k != "query"}
        assert not [f for f in plain["query"]["bool"]["filter"]
                    if "lte" in (f.get("range") or {}).get(prefs.time_field, {})
                    and "gte" not in (f.get("range") or {}).get(prefs.time_field, {})]


@pytest.mark.parametrize("cls", [OpenSearchConnector, WazuhConnector])
async def test_opensearch_and_wazuh_inherit_the_bound(app_state, freeze_poll_until, cls) -> None:
    now = freeze_poll_until(to_millis(now_utc()))
    es = _Spy()
    conn = cls(es, connector_id="s1")
    fp = conn._effective_prefs(_prefs(app_state))
    await conn.poll_scan(_prefs(app_state), Cursor(timestamp_millis=now - MIN), now - HOUR)
    assert es.frontier_bounds(fp.time_field) == [now]


async def test_the_late_arrival_window_is_unchanged(app_state, freeze_poll_until) -> None:
    now = freeze_poll_until(to_millis(now_utc()))
    es = _Spy()
    conn = ElasticConnector(es, connector_id="s1")
    prefs = _prefs(app_state)
    cursor = Cursor(timestamp_millis=now - MIN, overlap_initialized=True)
    await conn.poll_scan(prefs, cursor, now - HOUR)
    expected = late_arrival_query(prefs, cursor)
    assert expected is not None
    late = [b for b in es.bodies if b.get("query") == expected["query"]]
    assert late, "the late-arrival read is sent with the builder's own query"
    assert f"'lte': {now}" not in str(late[0]["query"])


# --------------------------------------------------------------------------- #
# The held-back count (FIX-D6, FIX-D7)
# --------------------------------------------------------------------------- #
async def test_the_held_back_count_never_delays_the_poll(app_state, freeze_poll_until, counting) -> None:
    now = freeze_poll_until(to_millis(now_utc()))
    es = _Spy()
    es.add_log("all-logs-a", _ev(now - MIN), doc_id="past")
    es.add_log("all-logs-a", _ev(now + HOUR), doc_id="ahead")
    es.hold = asyncio.Event()
    conn = ElasticConnector(es, connector_id="s1")
    scan = await asyncio.wait_for(conn.poll_scan(_prefs(app_state), Cursor(), now - HOUR), 5)
    assert [e.id for e in scan.events] == ["past"]
    await asyncio.sleep(0)
    assert future_dated.busy("s1") and future_dated.reading("s1", "") is None
    es.hold.set()
    await future_dated.settle()
    reading = future_dated.reading("s1", "")
    assert reading is not None and reading.count == 1 and reading.checked_at_ms == now
    assert reading.latest_ms == now + HOUR and reading.at_least is False


async def test_one_count_in_flight_per_source(
    earlier_heap_frozen, app_state, freeze_poll_until, counting,
) -> None:
    now = freeze_poll_until(to_millis(now_utc()))
    es = _Spy()
    es.add_log("logs-alerts-1", _ev(now + HOUR), doc_id="a")
    es.add_log("logs-events-1", _ev(now + HOUR), doc_id="e")
    es.hold = asyncio.Event()
    conn = ElasticConnector(es, config={"index_patterns": [
        {"pattern": "logs-alerts*", "role": "alerts"}, {"pattern": "logs-events*", "role": "events"}]},
        connector_id="s1")
    alerts, events = conn.feeds()
    prefs = _prefs(app_state)
    await conn.poll_feed_scan(prefs, alerts, Cursor(), now - HOUR)
    await conn.poll_feed_scan(prefs, events, Cursor(), now - HOUR)
    for _ in range(10):  # let the held count reach its read
        await asyncio.sleep(0)
    assert len(es.count_bodies()) == 1
    assert not future_dated.due("s1", alerts.id) and future_dated.due("s1", events.id)
    es.hold.set()
    await future_dated.settle()
    await conn.poll_feed_scan(prefs, events, Cursor(), now - HOUR)
    await future_dated.settle()
    assert len(es.count_bodies()) == 2
    assert future_dated.reading("s1", alerts.id).count == 1
    assert future_dated.reading("s1", events.id).count == 1


async def test_the_held_back_count_runs_at_most_once_per_five_minutes_per_feed(
        app_state, freeze_poll_until, counting) -> None:
    now = freeze_poll_until(to_millis(now_utc()))
    es = _Spy()
    es.add_log("all-logs-a", _ev(now + HOUR), doc_id="ahead")
    conn = ElasticConnector(es, connector_id="s1")
    prefs = _prefs(app_state)
    for _ in range(3):
        await conn.poll_scan(prefs, Cursor(), now - HOUR)
        await future_dated.settle()
    assert len(es.count_bodies()) == 1
    future_dated.mark_attempt("s1", "", mono=time.monotonic() - future_dated.COUNT_EVERY_S - 1)
    await conn.poll_scan(prefs, Cursor(), now - HOUR)
    await future_dated.settle()
    assert len(es.count_bodies()) == 2


async def test_the_held_back_count_is_skipped_after_a_truncated_read(
        app_state, freeze_poll_until, counting, monkeypatch) -> None:
    now = freeze_poll_until(to_millis(now_utc()))
    monkeypatch.setattr(elastic, "_MAX_FRONTIER_PAGES", 1)
    es = _Spy()
    for i in range(4):
        es.add_log("all-logs-a", _ev(now - (10 - i) * 1_000), doc_id=f"e{i}")
    es.add_log("all-logs-a", _ev(now + HOUR), doc_id="ahead")
    conn = ElasticConnector(es, connector_id="s1")
    prefs = _prefs(app_state)
    prefs.poll_batch_size = 2
    await conn.poll_scan(prefs, Cursor(timestamp_millis=now - MIN), now - HOUR)
    await future_dated.settle()
    assert conn.last_poll_window_truncated is True
    assert es.count_bodies() == []
    assert future_dated.due("s1", "")


async def test_the_held_back_count_ignores_events_less_than_a_minute_ahead(
        app_state, freeze_poll_until, counting) -> None:
    now = freeze_poll_until(to_millis(now_utc()))
    es = InMemoryESClient()
    es.add_log("all-logs-a", _ev(now + 30_000), doc_id="drift")
    es.add_log("all-logs-a", _ev(now + 90_000), doc_id="ahead")
    conn = ElasticConnector(es, connector_id="s1")
    await conn.poll_scan(_prefs(app_state), Cursor(), now - HOUR)
    await future_dated.settle()
    reading = future_dated.reading("s1", "")
    assert reading is not None and reading.count == 1 and reading.latest_ms == now + 90_000


async def test_the_held_back_count_counts_only_indices_the_feed_owns(
        app_state, freeze_poll_until, counting) -> None:
    """A broad events feed, a narrower alerts feed and an IGNORE carve-out, all holding future
    events: each feed counts its own, the carve-out counts nowhere, the sum is each event once."""
    now = freeze_poll_until(to_millis(now_utc()))
    es = InMemoryESClient()
    for i in range(2):
        es.add_log("logs-events-1", _ev(now + HOUR + i), doc_id=f"e{i}")
    for i in range(3):
        es.add_log("logs-alerts-1", _ev(now + HOUR + i), doc_id=f"a{i}")
    for i in range(4):
        es.add_log("logs-noisy-1", _ev(now + HOUR + i), doc_id=f"n{i}")
    conn = ElasticConnector(es, config={"index_patterns": [
        {"pattern": "logs-*", "role": "events"},
        {"pattern": "logs-alerts*", "role": "alerts"},
        {"pattern": "logs-noisy*", "role": "ignore"},
    ]}, connector_id="s1")
    prefs = _prefs(app_state)
    for feed in conn.feeds():
        await conn.poll_feed_scan(prefs, feed, Cursor(), now - HOUR)
        await future_dated.settle()
    broad, narrow = conn.feeds()
    counts = {feed.id: future_dated.reading("s1", feed.id).count for feed in (broad, narrow)}
    assert counts == {broad.id: 2, narrow.id: 3}
    assert sum(counts.values()) == 5
    assert future_dated.reading("s1", "logs-noisy") is None
    # The union read (a source with no poll feeds) leaves the carve-out out too.
    union = ElasticConnector(es, config={"index_patterns": [
        {"pattern": "logs-*", "role": "events"}, {"pattern": "logs-noisy*", "role": "ignore"}]},
        connector_id="s2")
    assert union._counts_index(None, "logs-events-1") and not union._counts_index(None, "logs-noisy-1")


async def test_more_than_a_hundred_indices_make_the_count_a_lower_bound(
        app_state, freeze_poll_until, counting) -> None:
    now = freeze_poll_until(to_millis(now_utc()))
    es = _Spy()
    es.count_answer = {"aggregations": {"by_index": {
        "sum_other_doc_count": 7,
        "buckets": [{"key": f"logs-{i}", "doc_count": 2, "latest": {"value": float(now + HOUR + i)}}
                    for i in range(100)],
    }}}
    conn = ElasticConnector(es, connector_id="s1")
    await conn.poll_scan(_prefs(app_state), Cursor(), now - HOUR)
    await future_dated.settle()
    body = es.count_bodies()[0]
    assert body["aggs"]["by_index"]["terms"] == {"field": "_index", "size": 100}
    assert body["size"] == 0 and body["timeout"] == "5s"
    assert {"range": {"@timestamp": {"gt": now + future_dated.FUTURE_SLACK_MS, "format": "epoch_millis"}}} \
        in body["query"]["bool"]["filter"]
    reading = future_dated.reading("s1", "")
    assert reading.count == 200 and reading.at_least is True and reading.latest_ms == now + HOUR + 99


async def test_the_held_back_count_reads_through_the_log_client_only(
        app_state, freeze_poll_until, counting) -> None:
    now = freeze_poll_until(to_millis(now_utc()))
    es = _Spy()
    es.add_log("all-logs-a", _ev(now + HOUR), doc_id="ahead")
    conn = ElasticConnector(es, connector_id="s1")
    await conn.poll_scan(_prefs(app_state), Cursor(), now - HOUR)
    await future_dated.settle()
    assert len(es.count_bodies()) == 1
    assert es.mgmt_bodies == []


async def test_a_failed_held_back_count_never_fails_the_poll(app_state, freeze_poll_until, counting) -> None:
    now = freeze_poll_until(to_millis(now_utc()))
    es = _Spy()
    es.add_log("all-logs-a", _ev(now - MIN), doc_id="past")
    es.count_error = RuntimeError("search_phase_execution_exception")
    conn = ElasticConnector(es, connector_id="s1")
    scan = await conn.poll_scan(_prefs(app_state), Cursor(), now - HOUR)
    await future_dated.settle()
    assert [e.id for e in scan.events] == ["past"]
    assert future_dated.reading("s1", "") is None
    assert fail_open.totals()["future_count_read"] == 1
    # Attempts, not successes: the next try waits five minutes.
    assert not future_dated.due("s1", "")


async def _held_count(app_state, now: int, sid: str = "s1") -> tuple[_Spy, asyncio.Task[Any]]:
    """A poll whose held-back count is held open on its read."""
    es = _Spy()
    es.add_log("all-logs-a", _ev(now + HOUR), doc_id="ahead")
    es.hold = asyncio.Event()
    conn = ElasticConnector(es, connector_id=sid)
    await conn.poll_scan(_prefs(app_state), Cursor(), now - HOUR)
    for _ in range(10):  # let the held count reach its read
        await asyncio.sleep(0)
    assert future_dated.busy(sid)
    return es, future_dated._TASKS[sid]  # noqa: SLF001


async def test_rebuilding_the_poller_cancels_a_count_in_flight(
    earlier_heap_frozen, app_state, freeze_poll_until, counting,
) -> None:
    """Review FIX-R2: a source edit or removal rebuilds the poller and closes the clients it
    owned; a count still reading on one is cancelled first, so it never fails on the closed
    client and never reads as a skipped step."""
    now = freeze_poll_until(to_millis(now_utc()))
    es, task = await _held_count(app_state, now)
    app_state.poller.rebuild()
    es.count_error = RuntimeError("Session is closed")
    es.hold.set()
    await asyncio.gather(task, return_exceptions=True)
    assert task.cancelled()
    assert fail_open.totals()["future_count_read"] == 0
    assert not future_dated.busy("s1") and future_dated.reading("s1", "") is None


async def test_stopping_the_poller_cancels_and_awaits_every_count(
    earlier_heap_frozen, app_state, freeze_poll_until, counting,
) -> None:
    now = freeze_poll_until(to_millis(now_utc()))
    es_a, task_a = await _held_count(app_state, now, "s1")
    es_b, task_b = await _held_count(app_state, now, "s2")
    await app_state.poller.stop()
    assert task_a.done() and task_a.cancelled() and task_b.done() and task_b.cancelled()
    es_a.hold.set()
    es_b.hold.set()
    assert fail_open.totals()["future_count_read"] == 0
    assert not future_dated.busy("s1") and not future_dated.busy("s2")


async def test_a_count_whose_read_fails_while_it_is_cancelled_notes_nothing(
        app_state, freeze_poll_until, counting) -> None:
    """The client closed under the read before the cancel reached the count: still no note."""
    now = freeze_poll_until(to_millis(now_utc()))
    es = _Spy()
    es.add_log("all-logs-a", _ev(now + HOUR), doc_id="ahead")
    conn = ElasticConnector(es, connector_id="s1")
    started = asyncio.Event()

    async def failing(index: str, body: dict[str, Any]) -> dict[str, Any]:
        if "by_index" not in (body.get("aggs") or {}):
            return await InMemoryESClient.search_logs(es, index, body)
        started.set()
        try:
            await asyncio.sleep(3600)
        except asyncio.CancelledError:
            raise RuntimeError("Session is closed") from None
        return {}

    es.search_logs = failing  # type: ignore[method-assign]
    await conn.poll_scan(_prefs(app_state), Cursor(), now - HOUR)
    await asyncio.wait_for(started.wait(), 5)
    task = future_dated._TASKS["s1"]  # noqa: SLF001
    future_dated.cancel("s1")
    await asyncio.gather(task, return_exceptions=True)
    assert task.cancelled()
    assert fail_open.totals()["future_count_read"] == 0


async def test_a_poll_tick_never_moves_a_feed_cursor_past_the_present(app_state, freeze_poll_until) -> None:
    now = freeze_poll_until(to_millis(now_utc()))
    es = InMemoryESClient()
    for feed in ("alerts", "events"):
        es.add_log(f"logs-{feed}-1", _ev(now - 2 * MIN), doc_id=f"{feed}-past")
        es.add_log(f"logs-{feed}-1", _ev(now + 3 * HOUR), doc_id=f"{feed}-ahead")
    conn = ElasticConnector(es, config={"index_patterns": [
        {"pattern": "logs-alerts*", "role": "alerts"}, {"pattern": "logs-events*", "role": "events"}]},
        connector_id="srcX")
    store = CursorStore(InMemoryESClient())
    await _poller(app_state, conn, store).poll_once(_prefs(app_state))
    for feed in conn.feeds():
        cursor = await store.load_keyed(f"srcX:{feed.id}")
        assert cursor.is_set() and cursor.timestamp_millis <= now, feed.id


# --------------------------------------------------------------------------- #
# Demo Mode (4.2.7)
# --------------------------------------------------------------------------- #
def test_turning_demo_on_runs_no_held_back_count(client, monkeypatch, freeze_poll_until) -> None:
    """4.2.7: turning Demo Mode on seeds its Event activity cases through the Demo connector's
    own poll read, now bounded at its start; that connector never counts held-back events, so no
    count body reaches the Demo client, no reading is kept and nothing is counted as skipped, and
    the seeded cases are the ones a bound far ahead seeds."""
    monkeypatch.setattr(future_dated, "COUNT_ON_POLL", True)
    seen: list[dict[str, Any]] = []
    original = InMemoryESClient.search_logs

    async def spy(self, index: str, body: dict[str, Any]) -> dict[str, Any]:
        seen.append(body)
        return await original(self, index, body)

    monkeypatch.setattr(InMemoryESClient, "search_logs", spy)
    state = client.app.state.tlsoc

    def enable_and_read() -> tuple[list[tuple[str, int]], list[str]]:
        r = client.post("/api/demo/enable", json={"mode": "seeded", "seed": 1337})
        assert r.status_code in (200, 202), r.text
        try:
            body = client.get("/api/cases", params={"activity": "only", "limit": 50}).json()
            rows = body.get("cases") or body.get("items") or []
            feeds = [f.id for f in state._demo.elastic.connector.feeds()]  # noqa: SLF001
            assert state._demo.elastic.connector.count_held_back is False  # noqa: SLF001
            return sorted((str(r["entity"]["value"]), int(r.get("member_count") or 0)) for r in rows), feeds
        finally:
            assert client.post("/api/demo/disable").status_code in (200, 202)

    bounded, feeds = enable_and_read()
    assert bounded, "the Demo seeds its Event activity cases"
    assert [b for b in seen if "by_index" in (b.get("aggs") or {})] == []
    for feed in [*feeds, ""]:
        assert future_dated.reading("demo-elastic", feed) is None
    assert all(v == 0 for v in fail_open.totals().values())
    freeze_poll_until(to_millis(now_utc()) + 3650 * 24 * HOUR)
    far, _feeds = enable_and_read()
    assert bounded == far

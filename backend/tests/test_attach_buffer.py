"""Round 19 EVR (C05, C16): the event activity attach buffer.

An attach to an Event activity case whose reason band, routing record and origin did not change waits
in the pipeline's buffer and saves at most every ``attach_save_seconds``; a band change, a routing
change, a doubling of the stored member count and leaving Event activity save at once; ``flush_all``
saves every pending merge; Active and alert-born cases save on every attach as before; a save that fails
or is cancelled (a timed flush, an attach, a pipeline build) keeps the buffered references, counted
once, also when the save landed before it raised and the per-case bound evicts them afterwards.
Offline."""

from __future__ import annotations

import asyncio

import pytest

from app.constants import EntityType, SourceSurface
from app.engine.case_members import EventAttachBuffer
from app.engine.correlation import cluster_from_events
from app.engine.events_routing import EVENTS_SHARE_REASON_DAILY, NO_SIGNAL_REASON, is_event_activity
from app.engine.ingest import attach_cluster, handle_clusters
from tests._evr_helpers import events, routing_prefs

asyncio_mark = pytest.mark.asyncio
IP = "198.51.100.77"


class _Clock:
    def __init__(self) -> None:
        self.t = 1_000_000.0

    def __call__(self) -> float:
        return self.t


def _counting(app_state, monkeypatch) -> list[float]:
    saves: list[float] = []
    real_save = app_state.cases.save

    async def save(case):
        saves.append(case.case_id)
        await real_save(case)

    monkeypatch.setattr(app_state.cases, "save", save)
    return saves


async def _register(app_state, prefs, n: int = 60):
    first = cluster_from_events(EntityType.IP, IP, events(IP, n, id_prefix="r0"))
    await handle_clusters([first], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
                          source_surface=SourceSurface.AUTOMATED_SCAN)
    cases, _ = await app_state.cases.list(limit=5)
    assert len(cases) == 1 and is_event_activity(cases[0])
    return cases[0]


@asyncio_mark
async def test_ten_ticks_thirty_seconds_apart_save_every_120_seconds(app_state, monkeypatch) -> None:
    clock = _Clock()
    app_state.pipeline.event_attach_buffer = EventAttachBuffer(clock=clock)
    prefs = routing_prefs(base=app_state.prefs)
    await _register(app_state, prefs)
    saves = _counting(app_state, monkeypatch)
    saved_at: list[int] = []
    for tick in range(1, 11):
        clock.t += 30
        before = len(saves)
        c = cluster_from_events(EntityType.IP, IP, events(IP, 3, id_prefix=f"t{tick}"))
        stats = await handle_clusters([c], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
                                      source_surface=SourceSurface.AUTOMATED_SCAN)
        assert stats["attached"] == 1 and stats["investigated"] == 0
        if len(saves) > before:
            saved_at.append(tick * 30)
    assert saved_at == [120, 240]
    case = (await app_state.cases.list(limit=5))[0][0]
    # 60 registered + 8 ticks x 3 saved; the last two ticks are still pending.
    assert case.member_count == 60 + 8 * 3
    assert app_state.pipeline.event_attach_buffer.pending_count(case.case_id) == 6
    # Shutdown saves every pending merge.
    assert await app_state.pipeline.event_attach_buffer.flush_all(app_state.cases, app_state.pipeline) == 1
    case = await app_state.cases.get(case.case_id)
    assert case.member_count == 90 and len(app_state.pipeline.event_attach_buffer) == 0


@asyncio_mark
async def test_a_doubling_saves_at_once(app_state, monkeypatch) -> None:
    clock = _Clock()
    app_state.pipeline.event_attach_buffer = EventAttachBuffer(clock=clock)
    prefs = routing_prefs(base=app_state.prefs)
    case = await _register(app_state, prefs, n=10)
    saves = _counting(app_state, monkeypatch)
    clock.t += 5
    await handle_clusters([cluster_from_events(EntityType.IP, IP, events(IP, 4, id_prefix="a"))], prefs,
                          cases=app_state.cases, pipeline=app_state.pipeline,
                          source_surface=SourceSurface.AUTOMATED_SCAN)
    assert saves == []
    clock.t += 5
    await handle_clusters([cluster_from_events(EntityType.IP, IP, events(IP, 6, id_prefix="b"))], prefs,
                          cases=app_state.cases, pipeline=app_state.pipeline,
                          source_surface=SourceSurface.AUTOMATED_SCAN)
    assert saves == [case.case_id]
    assert (await app_state.cases.get(case.case_id)).member_count == 20


@asyncio_mark
async def test_a_routing_change_and_leaving_event_activity_save_at_once(app_state, monkeypatch) -> None:
    clock = _Clock()
    buffer = EventAttachBuffer(clock=clock)
    app_state.pipeline.event_attach_buffer = buffer
    prefs = routing_prefs(base=app_state.prefs)
    case = await _register(app_state, prefs)
    saves = _counting(app_state, monkeypatch)
    clock.t += 1
    c = cluster_from_events(EntityType.IP, IP, events(IP, 3, id_prefix="x"))
    await attach_cluster(app_state.cases, case, c, pipeline=app_state.pipeline, prefs=prefs)
    assert saves == [] and buffer.pending_count(case.case_id) == 3
    # A new routing record saves now, with the pending references.
    record = {"mode": "signal", "gate": "no_signal", "fired": [], "rank": 0, "role_declared": True,
              "decided_at_ms": 1, "signals": []}
    c2 = cluster_from_events(EntityType.IP, IP, events(IP, 2, id_prefix="y"))
    await attach_cluster(app_state.cases, case, c2, pipeline=app_state.pipeline, prefs=prefs, routing=record)
    assert saves == [case.case_id] and buffer.pending_count(case.case_id) == 0
    stored = await app_state.cases.get(case.case_id)
    assert stored.member_count == 65 and stored.routing.decided_at_ms == 1
    # Leaving Event activity (a signal fired, the share deferred it) saves and marks the leave.
    c3 = cluster_from_events(EntityType.IP, IP, events(IP, 2, id_prefix="z"))
    await attach_cluster(app_state.cases, stored, c3, pipeline=app_state.pipeline, prefs=prefs,
                         awaiting_reason=EVENTS_SHARE_REASON_DAILY)
    stored = await app_state.cases.get(case.case_id)
    assert len(saves) == 2 and is_event_activity(stored) is False
    marks = [e for e in stored.history if e.get("event") == "event_activity"]
    assert [m["state"] for m in marks] == ["entered", "left"] and marks[-1]["reason"] == "signal"
    assert stored.summary.startswith("Waiting for budget room:")


@asyncio_mark
async def test_a_band_change_saves_at_once_in_volume_mode(app_state, monkeypatch) -> None:
    """In volume mode the floor reason carries the score: a move across a band of ten saves."""
    clock = _Clock()
    app_state.pipeline.event_attach_buffer = EventAttachBuffer(clock=clock)
    prefs = routing_prefs(base=app_state.prefs, mode="volume")
    case = await _register(app_state, prefs, n=6)
    saves = _counting(app_state, monkeypatch)
    reason = case.awaiting_reason
    assert reason.startswith("available-signal routing score 35.7")
    same_band = reason.replace("35.7", "38.2")
    clock.t += 1
    await attach_cluster(app_state.cases, case, cluster_from_events(EntityType.IP, IP, events(IP, 1, id_prefix="q")),
                         pipeline=app_state.pipeline, prefs=prefs, awaiting_reason=same_band)
    assert len(saves) == 1  # a changed reason text always saves (the band rule is the caller's)
    from app.engine.events_routing import same_reason_band

    assert same_reason_band(reason, same_band) is True
    assert same_reason_band(reason, reason.replace("35.7", "41.0")) is False
    assert same_reason_band(NO_SIGNAL_REASON, NO_SIGNAL_REASON) is True


@asyncio_mark
async def test_active_and_alert_born_cases_save_on_every_attach(app_state, monkeypatch) -> None:
    clock = _Clock()
    app_state.pipeline.event_attach_buffer = EventAttachBuffer(clock=clock)
    prefs = routing_prefs(base=app_state.prefs)
    prefs.background_scan_enabled = False  # the alert stays a candidate
    alert = cluster_from_events(EntityType.IP, IP, events(IP, 6, role="alerts", id_prefix="a0"))
    await handle_clusters([alert], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
                          source_surface=SourceSurface.AUTOMATED_SCAN)
    case = (await app_state.cases.list(limit=5))[0][0]
    assert case.origin_role == "alert" and not is_event_activity(case)
    saves = _counting(app_state, monkeypatch)
    for i in range(3):
        clock.t += 1
        more = cluster_from_events(EntityType.IP, IP, events(IP, 2, role="alerts", id_prefix=f"a{i + 1}"))
        await handle_clusters([more], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
                              source_surface=SourceSurface.AUTOMATED_SCAN)
    assert len(saves) == 3


@asyncio_mark
async def test_chat_last_attach_reads_the_hourly_entry(app_state) -> None:
    from app.agents.chat_tools.cases import _last_attach

    prefs = routing_prefs(base=app_state.prefs)
    prefs.events_routing.attach_save_seconds = 30
    clock = _Clock()
    app_state.pipeline.event_attach_buffer = EventAttachBuffer(clock=clock)
    case = await _register(app_state, prefs)
    clock.t += 60
    await handle_clusters([cluster_from_events(EntityType.IP, IP, events(IP, 3, id_prefix="h"))], prefs,
                          cases=app_state.cases, pipeline=app_state.pipeline,
                          source_surface=SourceSurface.AUTOMATED_SCAN)
    stored = await app_state.cases.get(case.case_id)
    attach = [e for e in stored.history if e.get("event") == "attach"]
    assert len(attach) == 1 and attach[0]["attaches"] == 1 and attach[0]["added_events"] == 3
    assert _last_attach(stored) is not None


# --------------------------------------------------------------------------- #
# EVR fix round: re-reads never inflate the count (RC-2), a failed save keeps the bound (RC-5),
# a quiet case saves on time (X4).
# --------------------------------------------------------------------------- #
def test_a_window_re_read_of_evicted_entries_is_counted_once() -> None:
    """RC-2: the same 1,500 events re-read on four ticks inside the save interval count 1,500 once."""
    from app.engine.case_members import merge_members

    buf = EventAttachBuffer(clock=lambda: 0.0)
    entries = [(f"k{i}", f"e{i}", 10_000 + i) for i in range(1500)]
    for _tick in range(4):
        buf.add("case-1", entries)
        assert buf.pending_count("case-1") == 1500
        assert len(buf) == 1000
    taken = buf.take("case-1")
    assert len(taken.entries) == 1000 and taken.overflow == 500
    assert taken.floor_millis == 10_000 + 499
    assert len(buf) == 0
    # The save: a case holding 2,000 members gains exactly 1,500.
    from app.models import Case, Entity

    case = Case(case_id="case-1", cluster_signature="s", source_surface=SourceSurface.AUTOMATED_SCAN,
                entity=Entity(type=EntityType.IP, value=IP), member_count=2000,
                member_event_keys=[f"old{i}" for i in range(1000)],
                member_event_ids=[f"old{i}" for i in range(1000)],
                member_event_millis=[1_000 + i for i in range(1000)], member_floor_millis=999)
    merge = merge_members(case, None, extra=taken.entries, extra_count=taken.overflow,
                          extra_floor_millis=taken.floor_millis)
    assert merge.count == 3500 and merge.added == 1500
    # The stored floor covers the buffer's evictions, so a later re-read of them adds nothing (the
    # attach-path test below re-reads through real keys).
    assert merge.floor_millis == 10_000 + 499


@asyncio_mark
async def test_re_reads_inside_the_interval_raise_the_saved_count_by_the_events_once(app_state, monkeypatch) -> None:
    """RC-2 through the attach path: four re-reads of 1,500 new events, then the due save."""
    from app.utils import now_utc, to_millis

    clock = _Clock()
    app_state.pipeline.event_attach_buffer = EventAttachBuffer(clock=clock)
    prefs = routing_prefs(base=app_state.prefs)
    t0 = to_millis(now_utc()) - 3_000_000
    first = cluster_from_events(EntityType.IP, IP, events(IP, 2000, id_prefix="r0", start_ms=t0, span_s=1000))
    await handle_clusters([first], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
                          source_surface=SourceSurface.AUTOMATED_SCAN)
    case = (await app_state.cases.list(limit=5))[0][0]
    assert is_event_activity(case) and case.member_count == 2000
    burst = events(IP, 1500, id_prefix="w", start_ms=t0 + 1_200_000, span_s=1000)
    for _tick in range(4):
        clock.t += 20
        await attach_cluster(app_state.cases, case, cluster_from_events(EntityType.IP, IP, burst),
                             pipeline=app_state.pipeline, prefs=prefs)
    assert app_state.pipeline.event_attach_buffer.pending_count(case.case_id) == 1500
    clock.t += 120
    await attach_cluster(app_state.cases, case, cluster_from_events(EntityType.IP, IP, burst),
                         pipeline=app_state.pipeline, prefs=prefs)
    stored = await app_state.cases.get(case.case_id)
    assert stored.member_count == 3500
    # And the next re-read after the save adds nothing.
    clock.t += 200
    await attach_cluster(app_state.cases, stored, cluster_from_events(EntityType.IP, IP, burst),
                         pipeline=app_state.pipeline, prefs=prefs)
    await app_state.pipeline.event_attach_buffer.flush_all(app_state.cases, app_state.pipeline)
    assert (await app_state.cases.get(case.case_id)).member_count == 3500


class _FailingGet:
    def __init__(self, inner) -> None:
        self._inner = inner

    async def get(self, case_id):
        raise RuntimeError("store down")

    async def save(self, case):
        await self._inner.save(case)


@asyncio_mark
async def test_a_failed_save_keeps_the_overflow_and_the_bound() -> None:
    """RC-5: a failed re-read puts the entries back with their overflow; over the limit the case is
    dropped with ``take`` so ``len`` stays right and the buffer keeps buffering."""
    from app.es.fake import InMemoryESClient
    from app.stores.cases import CaseStore

    store = _FailingGet(CaseStore(InMemoryESClient()))
    buf = EventAttachBuffer(clock=lambda: 0.0, max_entries=1500)
    buf.add("case-a", [(f"a{i}", f"a{i}", 100 + i) for i in range(1200)])
    assert buf.pending_count("case-a") == 1200 and len(buf) == 1000
    assert await buf.flush_case(store, None, "case-a") is False
    assert buf.pending_count("case-a") == 1200 and len(buf) == 1000  # overflow kept
    buf.add("case-b", [(f"b{i}", f"b{i}", 100 + i) for i in range(600)])
    assert buf.over_limit()
    await buf.flush_over_limit(store, None)
    assert not buf.over_limit()
    assert len(buf) == sum(len(buf.peek(c)[0]) for c in buf.case_ids())
    assert "case-a" not in buf.case_ids() and buf.pending_count("case-b") == 600


@asyncio_mark
async def test_a_quiet_event_activity_case_saves_when_its_interval_passes(app_state, monkeypatch) -> None:
    """X4: one burst, then no events for longer than ``attach_save_seconds``: the next poll tick (or any
    ingest pass) saves the held events."""
    clock = _Clock()
    app_state.pipeline.event_attach_buffer = EventAttachBuffer(clock=clock)
    prefs = routing_prefs(base=app_state.prefs)
    case = await _register(app_state, prefs)
    clock.t += 10
    await handle_clusters([cluster_from_events(EntityType.IP, IP, events(IP, 5, id_prefix="burst"))], prefs,
                          cases=app_state.cases, pipeline=app_state.pipeline,
                          source_surface=SourceSurface.AUTOMATED_SCAN)
    assert (await app_state.cases.get(case.case_id)).member_count == 60
    clock.t += 121
    # An ingest pass for another entity (or an empty one) saves the due case.
    stats = await handle_clusters([], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
                                  source_surface=SourceSurface.AUTOMATED_SCAN)
    assert stats["clusters"] == 0
    assert (await app_state.cases.get(case.case_id)).member_count == 65
    assert len(app_state.pipeline.event_attach_buffer) == 0


@asyncio_mark
async def test_the_poll_manager_flushes_due_attaches_once_per_tick() -> None:
    """X4 on a quiet tick: the manager's helper saves a case whose interval passed."""
    from types import SimpleNamespace

    from app.engine.poller_manager import PollerManager

    calls: list[int] = []

    class _Buf:
        def __len__(self) -> int:
            return 1

        async def flush_due(self, cases, pipeline, *, save_seconds):
            calls.append(save_seconds)
            return 1

    prefs = routing_prefs()
    prefs.events_routing.attach_save_seconds = 45
    pipeline = SimpleNamespace(event_attach_buffer=_Buf())
    manager = PollerManager.__new__(PollerManager)
    manager._state = SimpleNamespace(real_pipeline=pipeline, real_cases=object())
    assert await manager._flush_due_attaches(prefs) == 1
    assert calls == [45]


# --------------------------------------------------------------------------- #
# PR 158 review: a save that fails or is cancelled keeps the buffered references (#4). They can already be
# behind the durable polling cursor, so dropping them lost their references and their member_count share.
# --------------------------------------------------------------------------- #
class _SaveFails:
    """A case store whose ``save`` raises ``times`` times: before writing, or after (``landed``)."""

    def __init__(self, inner, *, times: int = 1, landed: bool = False) -> None:
        self._inner = inner
        self.times = times
        self.landed = landed

    async def get(self, case_id):
        return await self._inner.get(case_id)

    async def save(self, case):
        if self.times > 0:
            self.times -= 1
            if self.landed:
                await self._inner.save(case)
            raise RuntimeError("store timed out")
        await self._inner.save(case)


class _SaveHangs:
    """A case store whose ``save`` never returns (it writes first when ``landed``), so it can be cancelled."""

    def __init__(self, inner, *, landed: bool = False) -> None:
        self._inner = inner
        self.landed = landed
        self.started = asyncio.Event()

    async def get(self, case_id):
        return await self._inner.get(case_id)

    async def save(self, case):
        if self.landed:
            await self._inner.save(case)
        self.started.set()
        await asyncio.Event().wait()


def _member_case(case_id: str, n: int = 5):
    from app.models import Case, Entity

    return Case(case_id=case_id, cluster_signature="s", source_surface=SourceSurface.AUTOMATED_SCAN,
                entity=Entity(type=EntityType.IP, value=IP), member_count=n,
                member_event_keys=[f"o{i}" for i in range(n)], member_event_ids=[f"o{i}" for i in range(n)],
                member_event_millis=[100 + i for i in range(n)])


async def _store_with(*case_ids: str):
    from app.es.fake import InMemoryESClient
    from app.stores.cases import CaseStore

    store = CaseStore(InMemoryESClient())
    for case_id in case_ids:
        await store.save(_member_case(case_id))
    return store


def _entries(n: int, prefix: str = "n") -> list[tuple[str, str, int]]:
    return [(f"{prefix}{i}", f"{prefix}{i}", 5_000 + i) for i in range(n)]


def _attach_added(case) -> list[int]:
    return [int(e["added_events"]) for e in case.history if e.get("event") == "attach"]


def _fail_next_save(app_state, monkeypatch, *, landed: bool = False) -> None:
    real_save = app_state.cases.save
    left = {"n": 1}

    async def save(case):
        if left["n"] > 0:
            left["n"] -= 1
            if landed:
                await real_save(case)
            raise RuntimeError("store timed out")
        await real_save(case)

    monkeypatch.setattr(app_state.cases, "save", save)


@asyncio_mark
async def test_a_due_flush_whose_save_fails_keeps_every_entry_for_the_next_flush() -> None:
    inner = await _store_with("case-f")
    store = _SaveFails(inner)
    buf = EventAttachBuffer(clock=lambda: 0.0)
    entries = _entries(30)
    buf.add("case-f", entries)
    assert await buf.flush_due(store, None, save_seconds=0) == 0
    assert buf.pending_count("case-f") == 30 and len(buf) == 30
    assert (await inner.get("case-f")).member_count == 5
    assert await buf.flush_due(store, None, save_seconds=0) == 1
    stored = await inner.get("case-f")
    assert stored.member_count == 35
    assert {k for k, _, _ in entries} <= set(stored.member_event_keys)
    assert _attach_added(stored) == [30]
    assert len(buf) == 0 and buf.pending_count("case-f") == 0


@asyncio_mark
async def test_a_failed_save_keeps_the_overflow_count_and_the_floor() -> None:
    inner = await _store_with("case-o")
    store = _SaveFails(inner)
    buf = EventAttachBuffer(clock=lambda: 0.0)
    buf.add("case-o", _entries(1200))
    assert buf.pending_count("case-o") == 1200 and len(buf) == 1000
    assert await buf.flush_due(store, None, save_seconds=0) == 0
    assert buf.pending_count("case-o") == 1200 and len(buf) == 1000
    assert await buf.flush_due(store, None, save_seconds=0) == 1
    stored = await inner.get("case-o")
    assert stored.member_count == 1205
    assert stored.member_event_keys == [f"n{i}" for i in range(200, 1200)]
    assert stored.member_floor_millis == 5_000 + 199
    assert _attach_added(stored) == [1200]


@asyncio_mark
async def test_a_save_that_landed_and_then_raised_is_not_counted_twice() -> None:
    """The kept entries are counted once by key; the overflow count waits beside its witness key."""
    inner = await _store_with("case-l")
    store = _SaveFails(inner, landed=True)
    buf = EventAttachBuffer(clock=lambda: 0.0)
    buf.add("case-l", _entries(1200))
    assert await buf.flush_due(store, None, save_seconds=0) == 0
    assert (await inner.get("case-l")).member_count == 1205  # it landed
    assert buf.pending_count("case-l") == 1200  # but the buffer cannot know that yet
    # The next flush finds every kept key and the witness stored: nothing is new, nothing is saved.
    assert await buf.flush_due(store, None, save_seconds=0) == 0
    stored = await inner.get("case-l")
    assert stored.member_count == 1205 and _attach_added(stored) == [1200]
    assert len(buf) == 0 and buf.pending_count("case-l") == 0


@asyncio_mark
@pytest.mark.parametrize("landed", [False, True])
async def test_a_cancelled_save_puts_the_entries_back_and_the_cancellation_goes_on(landed: bool) -> None:
    """A poll loop stopped at shutdown cancels its flush mid-save: the entries come back for the shutdown
    flush, and the cancellation is not swallowed."""
    inner = await _store_with("case-c")
    store = _SaveHangs(inner, landed=landed)
    buf = EventAttachBuffer(clock=lambda: 0.0)
    buf.add("case-c", _entries(1200))
    task = asyncio.create_task(buf.flush_due(store, None, save_seconds=0))
    await asyncio.wait_for(store.started.wait(), 5)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert buf.pending_count("case-c") == 1200 and len(buf) == 1000
    assert await buf.flush_all(inner, None) == (0 if landed else 1)
    stored = await inner.get("case-c")
    assert stored.member_count == 1205 and _attach_added(stored) == [1200]
    assert len(buf) == 0


@asyncio_mark
async def test_a_failed_save_over_the_limit_drops_that_case_so_the_bound_holds() -> None:
    inner = await _store_with("case-a", "case-b")
    store = _SaveFails(inner)
    buf = EventAttachBuffer(clock=lambda: 0.0, max_entries=1500)
    buf.add("case-a", _entries(1000, "a"))
    buf.add("case-b", _entries(600, "b"))
    assert buf.over_limit()
    assert await buf.flush_over_limit(store, None) == 0
    assert not buf.over_limit() and len(buf) == 600
    assert "case-a" not in buf.case_ids() and buf.pending_count("case-b") == 600
    assert (await inner.get("case-a")).member_count == 5  # dropped, as after a crash


def test_restore_puts_the_take_back_ahead_of_later_entries_within_the_bound() -> None:
    from app.models import Case, Entity

    buf = EventAttachBuffer(clock=lambda: 0.0)
    buf.add("c", [(f"a{i}", f"a{i}", 100 + i) for i in range(800)])
    taken = buf.take("c")
    buf.add("c", [(f"b{i}", f"b{i}", 10_000 + i) for i in range(400)])  # arrived while the save ran
    buf.restore("c", taken, since=0.0)
    entries, overflow = buf.peek("c")
    assert len(entries) == 1000 and overflow == 200 and len(buf) == 1000
    assert [k for k, _, _ in entries[:600]] == [f"a{i}" for i in range(200, 800)]  # the oldest left first
    assert entries[-1][0] == "b399" and buf.pending_count("c") == 1200
    # A save that may have landed: the restored count waits beside its witness key.
    again = buf.take("c")
    buf.restore("c", again, since=0.0, witness="b399")
    assert buf.pending_count("c") == 1200 and buf.peek("c")[1] == 0
    unknown = buf.take("c", against=None)  # no stored case to show the save landed: counted
    assert unknown.overflow == 200 and len(unknown.entries) == 1000
    buf.restore("c", again, since=0.0, witness="b399")
    holder = Case(case_id="c", cluster_signature="s", source_surface=SourceSurface.AUTOMATED_SCAN,
                  entity=Entity(type=EntityType.IP, value=IP), member_event_keys=["b399"])
    landed = buf.take("c", against=holder)  # the stored case holds the witness: already counted
    # And the take leaves out the entries the stored case holds (here only the witness).
    assert landed.overflow == 0 and len(landed.entries) == 999 and len(buf) == 0
    assert "b399" not in {k for k, _, _ in landed.entries}


@asyncio_mark
async def test_an_attach_whose_save_fails_puts_the_buffered_events_back(app_state, monkeypatch) -> None:
    clock = _Clock()
    buffer = EventAttachBuffer(clock=clock)
    app_state.pipeline.event_attach_buffer = buffer
    prefs = routing_prefs(base=app_state.prefs)
    case = await _register(app_state, prefs)
    clock.t += 1
    await attach_cluster(app_state.cases, case, cluster_from_events(EntityType.IP, IP, events(IP, 3, id_prefix="x")),
                         pipeline=app_state.pipeline, prefs=prefs)
    assert buffer.pending_count(case.case_id) == 3
    _fail_next_save(app_state, monkeypatch)
    clock.t += 200  # the next attach saves
    with pytest.raises(RuntimeError, match="store timed out"):
        await attach_cluster(app_state.cases, case,
                             cluster_from_events(EntityType.IP, IP, events(IP, 2, id_prefix="y")),
                             pipeline=app_state.pipeline, prefs=prefs)
    assert buffer.pending_count(case.case_id) == 5
    assert (await app_state.cases.get(case.case_id)).member_count == 60
    assert await buffer.flush_all(app_state.cases, app_state.pipeline) == 1
    assert (await app_state.cases.get(case.case_id)).member_count == 65
    assert len(buffer) == 0


@asyncio_mark
async def test_a_candidate_rebuild_whose_save_fails_puts_the_buffered_events_back(app_state, monkeypatch) -> None:
    clock = _Clock()
    buffer = EventAttachBuffer(clock=clock)
    app_state.pipeline.event_attach_buffer = buffer
    prefs = routing_prefs(base=app_state.prefs)
    case = await _register(app_state, prefs)
    clock.t += 1
    await attach_cluster(app_state.cases, case, cluster_from_events(EntityType.IP, IP, events(IP, 3, id_prefix="x")),
                         pipeline=app_state.pipeline, prefs=prefs)
    assert buffer.pending_count(case.case_id) == 3
    _fail_next_save(app_state, monkeypatch)
    with pytest.raises(RuntimeError, match="store timed out"):
        await app_state.pipeline.register_candidate(
            cluster_from_events(EntityType.IP, IP, events(IP, 2, id_prefix="y")),
            SourceSurface.AUTOMATED_SCAN, prefs, awaiting_reason=case.awaiting_reason,
        )
    # The rebuild's take came back when it released the case lock; its cluster comes again with the poll.
    assert buffer.pending_count(case.case_id) == 3
    assert await buffer.flush_all(app_state.cases, app_state.pipeline) == 1
    assert (await app_state.cases.get(case.case_id)).member_count == 63


@asyncio_mark
@pytest.mark.parametrize("landed", [False, True])
async def test_an_investigation_whose_save_fails_keeps_the_buffered_events_on_its_failure_case(
    app_state, monkeypatch, landed: bool,
) -> None:
    """The run's save raised: the case it routes to a person carries the buffered references, counted once
    (the overflow beyond the newest 1,000 included) whether or not the run's save landed."""
    from app.utils import now_utc, to_millis

    clock = _Clock()
    buffer = EventAttachBuffer(clock=clock)
    app_state.pipeline.event_attach_buffer = buffer
    prefs = routing_prefs(base=app_state.prefs)
    t0 = to_millis(now_utc()) - 3_000_000
    first = cluster_from_events(EntityType.IP, IP, events(IP, 2000, id_prefix="r0", start_ms=t0, span_s=1000))
    await handle_clusters([first], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
                          source_surface=SourceSurface.AUTOMATED_SCAN)
    case = (await app_state.cases.list(limit=5))[0][0]
    assert is_event_activity(case) and case.member_count == 2000
    clock.t += 1
    burst = events(IP, 1200, id_prefix="w", start_ms=t0 + 1_200_000, span_s=1000)
    await attach_cluster(app_state.cases, case, cluster_from_events(EntityType.IP, IP, burst),
                         pipeline=app_state.pipeline, prefs=prefs)
    assert buffer.pending_count(case.case_id) == 1200 and len(buffer) == 1000
    _fail_next_save(app_state, monkeypatch, landed=landed)
    late = events(IP, 2, id_prefix="z", start_ms=t0 + 2_400_000, span_s=1)
    out = await app_state.pipeline.investigate_cluster(
        cluster_from_events(EntityType.IP, IP, late), SourceSurface.AUTOMATED_SCAN, prefs,
    )
    stored = await app_state.cases.get(case.case_id)
    assert out.case_id == case.case_id and stored.error
    assert stored.member_count == 2000 + 1200 + 2
    assert len(buffer) == 0 and buffer.pending_count(case.case_id) == 0


# --------------------------------------------------------------------------- #
# PR 158 review, second pass: the entries a landed save stored come back marked with its witness, so the
# bound evicting them later (an attach's add, or a restore) never counts them as new overflow.
# --------------------------------------------------------------------------- #
@asyncio_mark
async def test_entries_put_back_after_a_landed_save_are_not_counted_again_when_the_bound_evicts_them() -> None:
    inner = await _store_with("case-e")
    store = _SaveFails(inner, landed=True)
    buf = EventAttachBuffer(clock=lambda: 0.0)
    buf.add("case-e", _entries(1200))
    assert await buf.flush_due(store, None, save_seconds=0) == 0
    assert (await inner.get("case-e")).member_count == 1205  # it landed
    # 300 new events push 300 of the put-back entries out of the newest 1,000.
    late = [(f"z{i}", f"z{i}", 9_000 + i) for i in range(300)]
    buf.add("case-e", late)
    assert len(buf) == 1000
    assert await buf.flush_due(store, None, save_seconds=0) == 1
    stored = await inner.get("case-e")
    assert stored.member_count == 1505
    assert sum(_attach_added(stored)) == 1500
    assert {k for k, _, _ in late} <= set(stored.member_event_keys)
    assert len(buf) == 0 and buf.pending_count("case-e") == 0


@asyncio_mark
async def test_an_entry_put_back_after_a_save_that_did_not_land_is_counted_when_the_bound_evicts_it() -> None:
    """The other side of the witness: the save never reached the store, so the evicted entries count."""
    inner = await _store_with("case-n")
    store = _SaveFails(inner, landed=False)
    buf = EventAttachBuffer(clock=lambda: 0.0)
    buf.add("case-n", _entries(1200))
    assert await buf.flush_due(store, None, save_seconds=0) == 0
    buf.add("case-n", [(f"z{i}", f"z{i}", 9_000 + i) for i in range(300)])
    assert buf.pending_count("case-n") == 1500
    assert await buf.flush_due(store, None, save_seconds=0) == 1
    stored = await inner.get("case-n")
    assert stored.member_count == 1505 and sum(_attach_added(stored)) == 1500


@asyncio_mark
async def test_a_due_attach_after_a_landed_flush_counts_its_events_once(app_state, monkeypatch) -> None:
    """Through ``attach_cluster``: a 1,200-event burst waits, the due flush lands and raises, and the next
    attach of 300 new events (due, same buffer, no restart) adds exactly 300."""
    from app.utils import now_utc, to_millis

    clock = _Clock()
    buffer = EventAttachBuffer(clock=clock)
    app_state.pipeline.event_attach_buffer = buffer
    prefs = routing_prefs(base=app_state.prefs)
    t0 = to_millis(now_utc()) - 3_000_000
    first = cluster_from_events(EntityType.IP, IP, events(IP, 2000, id_prefix="r0", start_ms=t0, span_s=1000))
    await handle_clusters([first], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
                          source_surface=SourceSurface.AUTOMATED_SCAN)
    case = (await app_state.cases.list(limit=5))[0][0]
    assert is_event_activity(case) and case.member_count == 2000
    clock.t += 1
    burst = events(IP, 1200, id_prefix="w", start_ms=t0 + 1_200_000, span_s=1000)
    await attach_cluster(app_state.cases, case, cluster_from_events(EntityType.IP, IP, burst),
                         pipeline=app_state.pipeline, prefs=prefs)
    assert buffer.pending_count(case.case_id) == 1200
    _fail_next_save(app_state, monkeypatch, landed=True)
    clock.t += 121
    assert await buffer.flush_due(app_state.cases, app_state.pipeline, save_seconds=120) == 0
    assert (await app_state.cases.get(case.case_id)).member_count == 3200  # it landed
    clock.t += 1
    late = events(IP, 300, id_prefix="z", start_ms=t0 + 2_400_000, span_s=300)
    stored = await app_state.cases.get(case.case_id)
    await attach_cluster(app_state.cases, stored, cluster_from_events(EntityType.IP, IP, late),
                         pipeline=app_state.pipeline, prefs=prefs)
    stored = await app_state.cases.get(case.case_id)
    assert stored.member_count == 3500
    assert sum(_attach_added(stored)) == 1500
    await buffer.flush_all(app_state.cases, app_state.pipeline)
    assert (await app_state.cases.get(case.case_id)).member_count == 3500 and len(buffer) == 0


@asyncio_mark
async def test_a_candidate_rebuild_whose_save_landed_then_raised_counts_a_later_attach_once(
    app_state, monkeypatch,
) -> None:
    """A pipeline build's take comes back marked with its witness when its hold is released."""
    from app.utils import now_utc, to_millis

    clock = _Clock()
    buffer = EventAttachBuffer(clock=clock)
    app_state.pipeline.event_attach_buffer = buffer
    prefs = routing_prefs(base=app_state.prefs)
    t0 = to_millis(now_utc()) - 3_000_000
    first = cluster_from_events(EntityType.IP, IP, events(IP, 2000, id_prefix="r0", start_ms=t0, span_s=1000))
    await handle_clusters([first], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
                          source_surface=SourceSurface.AUTOMATED_SCAN)
    case = (await app_state.cases.list(limit=5))[0][0]
    clock.t += 1
    burst = events(IP, 1200, id_prefix="w", start_ms=t0 + 1_200_000, span_s=1000)
    await attach_cluster(app_state.cases, case, cluster_from_events(EntityType.IP, IP, burst),
                         pipeline=app_state.pipeline, prefs=prefs)
    assert buffer.pending_count(case.case_id) == 1200
    _fail_next_save(app_state, monkeypatch, landed=True)
    rebuild = events(IP, 2, id_prefix="y", start_ms=t0 + 2_300_000, span_s=1)
    with pytest.raises(RuntimeError, match="store timed out"):
        await app_state.pipeline.register_candidate(
            cluster_from_events(EntityType.IP, IP, rebuild),
            SourceSurface.AUTOMATED_SCAN, prefs, awaiting_reason=case.awaiting_reason,
        )
    assert (await app_state.cases.get(case.case_id)).member_count == 3202  # it landed
    clock.t += 200
    late = events(IP, 300, id_prefix="z", start_ms=t0 + 2_400_000, span_s=300)
    stored = await app_state.cases.get(case.case_id)
    await attach_cluster(app_state.cases, stored, cluster_from_events(EntityType.IP, IP, late),
                         pipeline=app_state.pipeline, prefs=prefs)
    await buffer.flush_all(app_state.cases, app_state.pipeline)
    assert (await app_state.cases.get(case.case_id)).member_count == 3502 and len(buffer) == 0


class _DictStore:
    """A minimal case store over copies, whose next save can fail before or after it is written."""

    def __init__(self, case) -> None:
        self.cases = {case.case_id: case.model_copy(deep=True)}
        self.fail: str | None = None

    async def get(self, case_id):
        case = self.cases.get(case_id)
        return None if case is None else case.model_copy(deep=True)

    async def save(self, case):
        fail, self.fail = self.fail, None
        if fail == "landed":
            self.cases[case.case_id] = case.model_copy(deep=True)
        if fail is not None:
            raise RuntimeError("store timed out")
        self.cases[case.case_id] = case.model_copy(deep=True)


@asyncio_mark
@pytest.mark.parametrize("seed", range(40))
async def test_every_event_is_counted_once_through_interleaved_failed_saves(seed: int) -> None:
    """Fuzz: bursts of new events (the attach path's filter against the stored case applied), flushes whose
    save succeeds, fails before it is written, or lands and then raises, and re-reads of recent events.
    After a clean final flush ``member_count`` is the number of distinct events, exactly."""
    import random

    from app.engine.case_members import merge_members

    rng = random.Random(seed)
    store = _DictStore(_member_case("case-z"))
    buf = EventAttachBuffer(clock=lambda: 0.0)
    seen: list[tuple[str, str, int]] = []
    for _step in range(30):
        stored = store.cases["case-z"]
        # A poll window re-reads recent events, then reads new ones, in time order as a cluster holds them.
        reread = seen[-rng.randint(1, min(len(seen), 1500)):] if seen and rng.random() < 0.4 else []
        burst = [(f"e{len(seen) + i}", f"e{len(seen) + i}", 10_000 + len(seen) + i)
                 for i in range(rng.choice([1, 40, 300, 700, 1100]))]
        seen.extend(burst)
        # The attach path adds only what is new to the stored case (``merge_members(existing, cluster)``).
        new = merge_members(stored, None, extra=reread + burst).new_entries
        buf.add("case-z", new)
        if rng.random() < 0.6:
            store.fail = rng.choice([None, "before", "landed"])
            await buf.flush_due(store, None, save_seconds=0)
            store.fail = None
    while buf.case_ids():
        await buf.flush_due(store, None, save_seconds=0)
    final = store.cases["case-z"]
    assert final.member_count == 5 + len(seen)
    assert sum(_attach_added(final)) == len(seen)

"""Round 20 HEALTH: the runtime counters, probes and sampler (health SPEC 5.1 to 5.4).

A12 the bus counters, A13 the cache families, A17 the sampler's bounds, A18 the cgroup
and ``/proc`` readers, A19 the store sizes, plus the minute counter windows and the
histogram percentiles with an injected clock.
"""

from __future__ import annotations

import asyncio
import gc
import tracemalloc
from datetime import datetime, timezone
from types import SimpleNamespace
from typing import Any

import pytest

from app.config import Secrets
from app.engine import runtime_health as rh
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.realtime import EventBus, _Subscriber
from app.state import AppState


class Clock:
    """A settable monotonic clock."""

    def __init__(self, start: float = 10_000.0) -> None:
        self.now = start

    def __call__(self) -> float:
        return self.now


@pytest.fixture(autouse=True)
def _fresh():
    rh.reset()
    yield
    rh.reset()


async def _state(tmp_path: Any = None, **extra: Any) -> AppState:
    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
                      openai_api_key=None, **extra)
    mock = MockProvider()
    state = AppState.create(secrets=secrets, es=InMemoryESClient(),
                            provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
    await state.startup(start_poller=False)
    return state


# --------------------------------------------------------------------------- #
# Minute counters and histograms
# --------------------------------------------------------------------------- #
def test_minute_counters_sum_only_the_window() -> None:
    clock = Clock()
    counters = rh.MinuteCounters(("a", "b"), clock=clock)
    counters.note("a", 3)
    clock.now += 60 * 10
    counters.note("a")
    counters.note("b", 2)
    assert counters.totals(15) == {"a": 4, "b": 2}
    assert counters.totals(5) == {"a": 1, "b": 2}
    clock.now += 60 * 61  # every bucket is older than the ring
    assert counters.totals(60) == {"a": 0, "b": 0}
    counters.note("unknown")  # an unknown name is ignored, never an error
    assert counters.totals(60) == {"a": 0, "b": 0}


def test_a_note_in_the_start_up_minute_is_counted_while_the_process_is_young(
        monkeypatch: pytest.MonkeyPatch) -> None:
    """A process started late in a minute spans one bucket more than its whole minutes
    of uptime: the start-up bucket stays in every window until it ages out."""
    clock = Clock(60 * 1_000 + 59.0)  # the last second of a minute
    monkeypatch.setattr(rh.CLOCKS, "mono", clock)
    rh.mark_started()
    counters = rh.MinuteCounters(("calls",))
    counters.note("calls")  # in the start-up minute
    clock.now += 177  # 2 min 57 s later: four buckets, ceil(177 / 60) = 3
    assert rh.window_minutes(60) == 4 and rh.window_minutes(15) == 4
    assert counters.totals(rh.window_minutes(60)) == {"calls": 1}
    llm = rh.LlmCounters()
    clock.now = 60 * 1_000 + 59.0
    llm.note(role="embedding", outcome="ok", latency_ms=50)
    clock.now += 177
    assert llm.stats(rh.window_minutes(60))["calls"] == 1
    # A process older than the window counts the window only.
    clock.now += 3_600
    assert rh.window_minutes(60) == 60 and rh.window_minutes(15) == 15
    # A start on a minute's first second spans exactly its whole minutes plus one.
    rh.reset()
    clock.now = 60 * 2_000.0
    rh.mark_started()
    assert rh.window_minutes(60) == 1
    clock.now += 60
    assert rh.window_minutes(60) == 2


def test_a_bucket_is_reused_when_its_minute_comes_round_again() -> None:
    clock = Clock()
    counters = rh.MinuteCounters(("a",), clock=clock)
    counters.note("a", 5)
    clock.now += 60 * 60  # the same slot, a new minute
    counters.note("a")
    assert counters.totals(60) == {"a": 1}


def test_percentiles_are_the_upper_bound_of_their_bin() -> None:
    bounds = rh.REQUEST_LATENCY_BOUNDS_MS
    counts = [0] * len(bounds)
    for ms in (5, 12, 40, 40, 90, 400, 900, 2500, 2500, 20000):
        counts[rh.bin_for(bounds, ms)] += 1
    assert rh.percentile_ms(bounds, counts, 0.5) == 100
    assert rh.percentile_ms(bounds, counts, 0.95) == 10000  # the open bin reads its last finite bound
    assert rh.percentile_ms(bounds, [0] * len(bounds), 0.5) is None


def test_llm_counters_keep_at_most_twelve_roles_and_the_rest_reads_other() -> None:
    clock = Clock()
    counters = rh.LlmCounters(clock)
    for i in range(15):
        counters.note(f"role{i}", "ok", 120)
    counters.note("Bad Role!", "error", 9_000)
    stats = counters.stats(60)
    names = {row["role"] for row in stats["by_role"]}
    assert len(names) <= 12 and "other" in {r for r in counters._ring.current().roles}  # noqa: SLF001
    assert stats["calls"] == 16 and stats["errors"] == 1 and stats["error_rate"] == round(1 / 16, 4)
    calls, errors, p95 = counters.drain_interval()
    assert (calls, errors) == (16, 1) and p95 is not None
    assert counters.drain_interval()[:2] == (0, 0)


# --------------------------------------------------------------------------- #
# A12: the event bus
# --------------------------------------------------------------------------- #
def test_the_bus_counts_published_dropped_and_evicted_and_clear_resets() -> None:
    bus = EventBus(subscriber_queue=2, max_subscribers=1)
    first = _Subscriber(None, frozenset({"t"}), 2)
    bus._register(first)  # noqa: SLF001
    for i in range(3):
        bus.publish("t", "x", {"i": i})
    # The subscriber still holds the newest two frames (drop-oldest unchanged).
    assert [e.payload for e in first._queue] == ['{"i":1}', '{"i":2}']  # noqa: SLF001
    second = _Subscriber(None, frozenset({"t"}), 2)
    bus._register(second)  # noqa: SLF001 - evicts the first at the cap
    stats = bus.stats()
    assert stats["published_15m"] == 3 and stats["dropped_15m"] == 1 and stats["evicted_15m"] == 1
    assert stats["subscribers"] == 1 and stats["max_subscribers"] == 1 and stats["history_topics"] == 1
    bus.clear()
    after = bus.stats()
    assert (after["published_15m"], after["dropped_15m"], after["evicted_15m"]) == (0, 0, 0)


async def test_live_updates_count_the_demo_bus_while_demo_mode_is_on() -> None:
    """In Demo mode ``GET /api/events`` subscribes browsers to the Demo's own bus; the
    Health figures add it to the real one (both are this process)."""
    state = await _state()
    try:
        await state.enable_demo(mode="seeded", seed=1337, history_days=1)
        demo_bus = state.event_bus
        assert demo_bus is not rh_event_bus()
        before = rh._realtime_block(state)  # noqa: SLF001
        sub = _Subscriber(None, frozenset({"cases"}), 4)
        demo_bus._register(sub)  # noqa: SLF001 - one browser through the Demo bus
        demo_bus.publish("cases", "case.changed", {"id": "c-1"})
        during = rh._realtime_block(state)  # noqa: SLF001
        assert during.subscribers == before.subscribers + 1
        assert during.published_15m >= before.published_15m + 1
        await state.disable_demo()
        assert rh._realtime_block(state).subscribers == rh_event_bus().subscriber_count  # noqa: SLF001
    finally:
        await state.shutdown()


async def test_the_hub_cache_keeps_one_demo_slot_whatever_the_demo_runs() -> None:
    """Each Demo enable or reset is a new run id; the hub keeps one Demo readiness and
    one Demo rows slot, tagged with the run, so memory stays bounded."""
    state = await _state()
    try:
        hub = rh.hub_for(state)
        await rh.collect(state, with_rows=True)
        real_keys = set(hub.cache)
        run_ids = []
        for _ in range(3):
            await state.enable_demo(mode="seeded", seed=1337, history_days=1)
            run_ids.append(state.demo_run_id)
            snap = await rh.collect(state, with_rows=True)
            assert snap.demo_active is True
            assert hub.cache["rows:demo"].tag == state.demo_run_id
            assert hub.cache["readiness:demo"].tag == state.demo_run_id
            await state.disable_demo()
        assert len(set(run_ids)) == 3
        assert set(hub.cache) == real_keys | {"rows:demo", "readiness:demo"}
        assert not [k for k in hub.cache if any(str(r) in k for r in run_ids)]
    finally:
        await state.shutdown()


async def test_a_new_demo_run_never_reads_the_last_runs_rows() -> None:
    state = await _state()
    try:
        hub = rh.hub_for(state)
        await state.enable_demo(mode="seeded", seed=1337, history_days=1)
        await rh.collect(state, with_rows=True)
        hub.cache["rows:demo"].value = [{"source_id": "stale-row"}]
        await state.disable_demo()
        await state.enable_demo(mode="seeded", seed=1337, history_days=1)
        snap = await rh.collect(state, with_rows=True)
        assert "stale-row" not in {r.source_id for r in snap.sources.rows or []}
    finally:
        await state.shutdown()


def rh_event_bus() -> Any:
    from app.realtime import get_event_bus

    return get_event_bus()


def test_offer_returns_whether_it_dropped() -> None:
    sub = _Subscriber(None, frozenset({"t"}), 1)
    bus = EventBus()
    bus.publish("t", "x", {})
    event = bus._history["t"][0]  # noqa: SLF001
    assert sub.offer(event) is False
    assert sub.offer(event) is True
    assert sub.pop_dropped() == 1


# --------------------------------------------------------------------------- #
# A13: the cache families
# --------------------------------------------------------------------------- #
def test_cache_families_come_from_a_closed_map() -> None:
    assert rh.cache_family("enrich:ip:203.0.113.7") == "enrichment"
    assert rh.cache_family("tlsoc:notif:rate:chan-1:2026") == "notifications"
    assert rh.cache_family("tlsoc:notif:dedup:abc") == "notifications"
    assert rh.cache_family("evil.example.com") == "other"
    assert rh.cache_family("tlsoc:other:x") == "other"
    assert rh.cache_family(None) == "other"


async def test_the_cache_counts_reads_hits_and_errors_per_family_only() -> None:
    from app.cache import Cache

    cache = Cache(None)
    await cache.set("enrich:ip:1", "v", 60)
    assert await cache.get("enrich:ip:1") == "v"
    assert await cache.get("enrich:ip:2") is None
    assert await cache.get("tlsoc:notif:rate:c") is None
    assert await cache.get("attacker.example.net") is None
    status = cache.status()
    families = {f["family"]: f for f in status["families"]}
    assert set(families) <= {"enrichment", "notifications", "other"}
    assert families["enrichment"] == {"family": "enrichment", "reads": 2, "hits": 1}
    assert families["notifications"]["reads"] == 1 and families["other"]["reads"] == 1
    assert status["backend"] == "memory" and status["configured"] is False and status["connected"] is False
    assert "attacker" not in repr(status)


async def test_never_connected_and_errors_are_told_apart() -> None:
    from app.cache import Cache

    class Broken:
        async def get(self, key: str) -> Any:
            raise ConnectionError("redis://user:secret@cache.internal:6379 refused")

        async def set(self, *a: Any, **k: Any) -> Any:
            raise ConnectionError("down")

        async def ping(self) -> Any:
            raise ConnectionError("down")

    never = Cache("redis://cache.internal:6379")
    assert never.status()["configured"] is True and never.status()["connected"] is False
    errored = Cache("redis://cache.internal:6379")
    errored._redis = Broken()  # noqa: SLF001 - a cache that connected at start, then failed
    for _ in range(3):
        await errored.get("enrich:x")
    status = errored.status()
    assert status["connected"] is True and status["errors_15m"] == 3
    assert await errored.ping(0.1) is None
    assert "secret" not in repr(status) and "cache.internal" not in repr(status)


# --------------------------------------------------------------------------- #
# A18: the cgroup and /proc readers
# --------------------------------------------------------------------------- #
def _probe(files: dict[str, str], **kw: Any) -> rh.ProcessProbe:
    return rh.ProcessProbe(read_text=files.get, listdir=lambda _p: ["0", "1", "2"],
                           getrusage=lambda: SimpleNamespace(ru_maxrss=2048, ru_utime=1.0, ru_stime=0.5),
                           nofile_limit=lambda: 1024, page_size=4096, platform="linux",
                           cores_fallback=lambda: 8, **kw)


def test_cgroup_v2_nested_path_from_proc_self_cgroup() -> None:
    files = {
        "/proc/self/cgroup": "0::/system.slice/agentic.service\n",
        "/proc/self/statm": "1000 2560 0 0 0 0 0",
        "/sys/fs/cgroup/system.slice/agentic.service/memory.max": "1073741824\n",
        "/sys/fs/cgroup/system.slice/agentic.service/memory.current": "209715200\n",
        "/sys/fs/cgroup/system.slice/agentic.service/cpu.max": "150000 100000\n",
    }
    probe = _probe(files)
    limits = probe.limits()
    assert limits["limit_source"] == "cgroup_v2" and limits["limit_bytes"] == 1073741824
    assert limits["usage_bytes"] == 209715200 and limits["cores"] == 1.5
    assert probe.rss_bytes() == 2560 * 4096
    # ``ru_maxrss`` (2 MiB here) lags the resident pages: the peak is never below them.
    assert probe.peak_rss_bytes() == 2560 * 4096
    assert probe.peak_rss_bytes(rss=1024) == 2048 * 1024


def test_the_peak_is_never_below_the_current_memory() -> None:
    files = {"/proc/self/statm": "1000 90000 0 0 0 0 0"}  # about 351 MiB resident
    lagging = rh.ProcessProbe(read_text=files.get, listdir=lambda _p: [],
                              getrusage=lambda: SimpleNamespace(ru_maxrss=359_860, ru_utime=0.0, ru_stime=0.0),
                              nofile_limit=lambda: 1024, page_size=4096, platform="linux",
                              cores_fallback=lambda: 2)
    rss = lagging.rss_bytes()
    assert rss == 90000 * 4096 and 359_860 * 1024 < rss
    assert lagging.peak_rss_bytes() == rss and lagging.peak_rss_bytes(rss) == rss
    higher = rh.ProcessProbe(read_text=files.get, listdir=lambda _p: [],
                             getrusage=lambda: SimpleNamespace(ru_maxrss=500_000, ru_utime=0.0, ru_stime=0.0),
                             nofile_limit=lambda: 1024, page_size=4096, platform="linux",
                             cores_fallback=lambda: 2)
    assert higher.peak_rss_bytes() == 500_000 * 1024


def test_cgroup_v2_root_fallback_and_max_means_no_limit() -> None:
    files = {
        "/proc/self/cgroup": "0::/\n",
        "/sys/fs/cgroup/memory.max": "max\n",
        "/sys/fs/cgroup/cpu.max": "max 100000\n",
    }
    limits = _probe(files).limits()
    assert limits["limit_source"] == "cgroup_v2" and limits["limit_bytes"] is None
    assert limits["cores"] == 8.0  # no quota: the cores this process may run on


def test_cgroup_v1_controllers_and_the_unlimited_value() -> None:
    files = {
        "/proc/self/cgroup": "4:memory:/docker/abc\n3:cpu,cpuacct:/docker/abc\n0::/\n",
        "/sys/fs/cgroup/memory/docker/abc/memory.limit_in_bytes": str(1 << 62),
        "/sys/fs/cgroup/memory/docker/abc/memory.usage_in_bytes": "5000",
        "/sys/fs/cgroup/cpu,cpuacct/docker/abc/cpu.cfs_quota_us": "200000",
        "/sys/fs/cgroup/cpu,cpuacct/docker/abc/cpu.cfs_period_us": "100000",
    }
    limits = _probe(files).limits()
    assert limits["limit_source"] == "cgroup_v1" and limits["limit_bytes"] is None
    assert limits["usage_bytes"] == 5000 and limits["cores"] == 2.0
    files["/sys/fs/cgroup/memory/docker/abc/memory.limit_in_bytes"] = "536870912"
    assert _probe(files).limits()["limit_bytes"] == 536870912


def test_cgroup_v1_private_namespace_reads_the_controller_root() -> None:
    files = {
        "/proc/self/cgroup": "4:memory:/kubepods/pod1/abc\n",
        "/sys/fs/cgroup/memory/memory.limit_in_bytes": "268435456",
    }
    assert _probe(files).limits()["limit_bytes"] == 268435456


def test_missing_files_read_none_never_raise_and_no_load_average_is_read() -> None:
    reads: list[str] = []

    def read(path: str) -> str | None:
        reads.append(path)
        return None

    probe = rh.ProcessProbe(read_text=read, listdir=lambda _p: (_ for _ in ()).throw(OSError("no proc")),
                            getrusage=lambda: None, nofile_limit=lambda: None, cores_fallback=lambda: None)
    assert probe.rss_bytes() is None and probe.peak_rss_bytes() is None
    limits = probe.limits()
    assert limits["limit_read"] is False and limits["limit_source"] == "none" and limits["cores"] is None
    assert probe.open_files() == (None, None)
    assert probe.cpu_sample() is None
    assert not any("loadavg" in p for p in reads)


async def test_missing_platform_files_become_unknowns(monkeypatch: pytest.MonkeyPatch) -> None:
    state = await _state()
    try:
        hub = rh.hub_for(state)
        hub.process = rh.ProcessProbe(read_text=lambda _p: None,
                                      listdir=lambda _p: (_ for _ in ()).throw(OSError("x")),
                                      getrusage=lambda: None, nofile_limit=lambda: None,
                                      cores_fallback=lambda: None, disk_usage=lambda _p: (_ for _ in ()).throw(
                                          OSError("x")))
        snap = await rh.collect(state, with_rows=False)
        reasons = {u.id: u.reason for u in snap.unknowns}
        for uid in ("process.memory", "process.memory_limit", "process.open_files", "process.data_volume"):
            assert reasons[uid] == "Not available on this platform."
        assert snap.application.memory.rss_bytes is None and snap.application.open_files is None
    finally:
        await state.shutdown()


def test_cpu_percent_is_a_share_of_one_core_over_samples() -> None:
    clock = Clock()
    usage = SimpleNamespace(ru_maxrss=1, ru_utime=0.0, ru_stime=0.0)
    probe = rh.ProcessProbe(read_text=lambda _p: None, getrusage=lambda: usage, clock=clock)
    assert probe.cpu_sample() is None
    clock.now += 10
    usage.ru_utime = 1.0  # one second of CPU in ten
    assert probe.cpu_sample() == 10.0
    assert probe.cpu_percent_1m() == 10.0


def test_disk_reading_takes_the_smallest_free_and_never_returns_the_path(tmp_path: Any) -> None:
    usage = {"a": SimpleNamespace(total=100, free=40), "b": SimpleNamespace(total=100, free=10)}
    (tmp_path / "a").mkdir()
    (tmp_path / "b").mkdir()
    probe = rh.ProcessProbe(read_text=lambda _p: None,
                            disk_usage=lambda p: usage[p.rsplit("/", 1)[-1]])
    reading = probe.disk([str(tmp_path / "a"), str(tmp_path / "b" / "missing" / "deeper")])
    assert reading == {"total_bytes": 100, "free_bytes": 10, "free_fraction": 0.1}
    assert str(tmp_path) not in repr(reading)


# --------------------------------------------------------------------------- #
# A17: the sampler's bounds
# --------------------------------------------------------------------------- #
def test_the_rings_never_exceed_their_size() -> None:
    hour = rh.SeriesRing(rh.HOUR_SERIES, rh.HOUR_POINTS)
    day = rh.SeriesRing(rh.DAY_SERIES, rh.DAY_POINTS)
    for i in range(500):
        hour.append(float(i), {"rss_bytes": i})
        day.append(float(i), {"rss_bytes": i})
    assert hour.count == 360 and len(hour.series("rss_bytes")) == 360
    assert day.count == 288 and len(day.series("rss_bytes")) == 288
    assert hour.series("rss_bytes")[-1] == 499 and hour.series("rss_bytes")[0] == 140
    assert hour.series("cpu_percent")[0] is None  # not measured reads null


class _Holder:
    """Something a sampler can hold a weak reference to."""


def test_a_full_sampler_stays_under_256_kib() -> None:
    holder = _Holder()
    gc.collect()
    tracemalloc.start()
    try:
        before = tracemalloc.take_snapshot()
        sampler = rh.HealthSampler(holder)
        values = dict.fromkeys(rh.HOUR_SERIES, 123456.789)
        for i in range(rh.HOUR_POINTS + 10):
            sampler.hour.append(1_700_000_000.0 + i * 10, values)
            sampler.tick_seconds.append(0.001)
        day_values = dict.fromkeys(rh.DAY_SERIES, 99.5)
        for i in range(rh.DAY_POINTS + 10):
            sampler.day.append(1_700_000_000.0 + i * 300, day_values)
        for _ in range(60):
            rh.LLM_COUNTERS[False].note("investigator", "ok", 1234)
            rh.REQUEST_COUNTERS.note(200, 0.05)
        after = tracemalloc.take_snapshot()
    finally:
        tracemalloc.stop()
    grown = sum(stat.size_diff for stat in after.compare_to(before, "filename"))
    assert grown < 256 * 1024, grown
    assert sampler.hour.count == 360 and sampler.day.count == 288


async def test_a_tick_whose_every_collaborator_raises_completes() -> None:
    class Hostile:
        def __getattr__(self, name: str) -> Any:
            raise RuntimeError(f"postgresql://admin:hunter2@db.internal/{name}")

    hostile = Hostile()
    sampler = rh.HealthSampler(hostile)
    await sampler.tick()  # never raises
    assert sampler.ticks == 1


async def test_the_sampler_ticks_probes_and_keeps_points(earlier_heap_frozen) -> None:
    state = await _state()
    try:
        sampler = rh.HealthSampler(state)
        for _ in range(4):
            await sampler.tick()
        hub = rh.hub_for(state)
        assert len(hub.probes) == 2  # ticks 1 and 4 probe the store (every third)
        assert sampler.hour.count == 4 and sampler.last_snapshot is not None
        history = sampler.history("hour", demo=False)
        assert set(history.series) == set(rh.HOUR_RESPONSE)
        assert {len(v) for v in history.series.values()} == {4}
    finally:
        await state.shutdown()


# --------------------------------------------------------------------------- #
# A19: the store sizes
# --------------------------------------------------------------------------- #
async def test_store_sizes_on_the_fake_elasticsearch_are_exact() -> None:
    state = await _state()
    try:
        await state.audit.record(action_type=__import__("app.constants", fromlist=["ActionType"]).ActionType.STATUS,
                                 surface="health-test", actor="tester")
        sizes = await rh.store_sizes(state)
        assert sizes.approximate is False and sizes.database_bytes is None and sizes.knowledge_chunks is None
        assert (sizes.audit_rows or 0) >= 1 and sizes.kv_documents is not None
    finally:
        await state.shutdown()


async def test_store_sizes_on_sqlite_count_rows_and_bytes(tmp_path: Any) -> None:
    state = await _state(state_backend="sqlite", state_db_url=f"sqlite+aiosqlite:///{tmp_path}/h.db")
    try:
        from app.constants import ActionType

        await state.audit.record(action_type=ActionType.STATUS, surface="health-test", actor="tester")
        sizes = await rh.store_sizes(state)
        assert sizes.approximate is False and (sizes.audit_rows or 0) >= 1
        assert sizes.cases == 0 and (sizes.database_bytes or 0) > 0
    finally:
        await state.shutdown()


async def test_a_slow_size_read_is_an_unknown_and_the_snapshot_still_returns(
        monkeypatch: pytest.MonkeyPatch) -> None:
    state = await _state()
    try:
        async def slow(_state: Any) -> Any:
            await asyncio.sleep(5)

        monkeypatch.setattr(rh, "store_sizes", slow)
        monkeypatch.setattr(rh, "SIZES_TIMEOUT_S", 0.05)
        snap = await rh.collect(state, with_rows=True)
        assert snap.store is not None and snap.store.sizes is None
        sizes_unknown = next(u for u in snap.unknowns if u.id == "store.sizes")
        assert sizes_unknown.reason in ("Did not answer within 2 seconds.", "Did not answer within 3 seconds.")
    finally:
        await state.shutdown()


async def test_the_store_probe_is_a_read_and_bounded() -> None:
    state = await _state()
    try:
        result = await rh.probe_store(state)
        assert result.ok is True and result.ms is not None
        writes: list[Any] = []

        async def no_write(*_a: Any, **_k: Any) -> Any:
            writes.append(1)

        state.es.write_state_probe = no_write  # type: ignore[method-assign]

        async def hang() -> bool:
            await asyncio.sleep(5)
            return True

        state.es.ping_state = hang  # type: ignore[method-assign]
        slow = await rh.probe_store(state, timeout=0.05)
        assert slow.ok is False and slow.ms is None and writes == []
    finally:
        await state.shutdown()


def test_identity_and_uptime() -> None:
    clock = Clock(500.0)
    rh.CLOCKS.mono = clock
    try:
        rh.mark_started()
        clock.now += 125
        assert rh.uptime_seconds() == 125
        assert len(rh.instance_id()) == 12 and all(c in "0123456789abcdef" for c in rh.instance_id())
        assert datetime.fromisoformat(rh.started_at()).tzinfo is not None
        rh.mark_started()  # idempotent
        assert rh.uptime_seconds() == 125
    finally:
        import time

        rh.CLOCKS.mono = time.monotonic
    assert isinstance(datetime.now(timezone.utc), datetime)


async def test_collect_reads_the_fail_open_counts() -> None:
    """Round 21 (FIX-D13): ``collect`` reads ``engine.fail_open`` counts of the last hour into
    the inputs the ``steps_skipped`` note reads."""
    from app.engine import fail_open

    state = await _state()
    try:
        fail_open.note("future_count_read")
        fail_open.note("future_count_read")
        snap = await rh.collect(state, with_rows=False)
        assert snap.inputs.fail_open_1h == {"event_drain_read": 0, "future_count_read": 2, "rule_scope_read": 0}
    finally:
        await state.shutdown()

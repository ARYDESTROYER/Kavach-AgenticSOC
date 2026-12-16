"""Round 20 HEALTH: the dwell rules with an injected clock (health SPEC 4.8.3; A8) and
"no viewer for an hour" over a ticking sampler (HEALTH-D23; A9b).
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest

from app.api import routes_health
from app.config import Secrets, SourceInstance
from app.constants import SourceType
from app.engine import health_assess as ha
from app.engine import runtime_health as rh
from app.engine.health_assess import AssessState, ProbeResult
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.state import AppState
from tests.test_health_assess import T0, base, ids

# --------------------------------------------------------------------------- #
# A8: each dwell rule over readings 10 s apart
# --------------------------------------------------------------------------- #
Mut = Any


def series(mutations: list[Mut], *, state: AssessState | None = None, start: int = 0):
    """Assess ``base(step)`` changed by each mutation in turn (one per 10 s step)."""
    state = state or AssessState()
    held: list[set[str]] = []
    for offset, mutate in enumerate(mutations):
        snap = base(start + offset)
        mutate(snap, start + offset)
        checks, _s, state = ha.assess(snap, demo_active=False, previous=state, now=snap.now)
        held.append(ids(checks))
    return held, state


def _loop(p99: float) -> Mut:
    def mutate(snap: Any, _step: int) -> None:
        snap.application.event_loop.p99_ms = p99
    return mutate


def _probe_log(entries: list[tuple[bool, float | None]]) -> Mut:
    def mutate(snap: Any, _step: int) -> None:
        n = len(entries)
        snap.inputs.store_probes = tuple(
            ProbeResult(mono=snap.mono - 30 * (n - 1 - i), at=(snap.now - timedelta(seconds=30 * (n - 1 - i))).isoformat(),
                        ok=ok, ms=ms) for i, (ok, ms) in enumerate(entries))
    return mutate


def test_one_slow_store_probe_never_holds_and_three_of_ten_do() -> None:
    one = [(True, 4.0)] * 9 + [(True, 1800.0)]
    assert "store_slow" not in series([_probe_log(one)])[0][-1]
    three = [(True, 4.0)] * 7 + [(True, 1500.0)] * 3
    assert "store_slow" in series([_probe_log(three)])[0][-1]
    too_few = [(True, 1500.0)] * 4  # three or more slow, but fewer than five recorded
    assert "store_slow" not in series([_probe_log(too_few)])[0][-1]


def test_one_stall_that_lifts_the_p99_for_six_readings_never_holds_loop_lagging() -> None:
    # A stall at step 2 keeps the 60 s p99 high for six readings (steps 2 to 7).
    steps = [_loop(5.0)] * 2 + [_loop(600.0)] * 6 + [_loop(5.0)] * 3
    held, _state = series(steps)
    assert not any("loop_lagging" in h or "loop_stalled" in h for h in held)


def test_two_disjoint_windows_over_the_threshold_hold_and_stalled_replaces_lagging() -> None:
    held, _state = series([_loop(400.0)] * 8)
    assert "loop_lagging" not in held[5] and "loop_lagging" in held[6]  # now and 60 s earlier
    held, _state = series([_loop(2500.0)] * 8)
    assert "loop_stalled" in held[6] and "loop_lagging" not in held[6]
    held, _state = series([_loop(400.0)] * 8 + [_loop(100.0)])
    assert "loop_lagging" not in held[-1]  # clears at the first reading under


def test_memory_clears_two_hundredths_under() -> None:
    def mem(fraction: float) -> Mut:
        def mutate(snap: Any, _step: int) -> None:
            snap.application.memory.used_fraction = fraction
        return mutate

    held, _ = series([mem(0.81), mem(0.79), mem(0.785), mem(0.77)])
    assert ["memory_high" in h for h in held] == [True, True, True, False]
    held, _ = series([mem(0.91), mem(0.885), mem(0.879)])
    assert ["memory_critical" in h for h in held] == [True, True, False]
    assert "memory_high" in held[2]


def test_files_clear_at_seventy_eight_percent() -> None:
    def files(n: int) -> Mut:
        def mutate(snap: Any, _step: int) -> None:
            snap.application.open_files = n
        return mutate

    held, _ = series([files(800), files(790), files(779)])
    assert ["files_high" in h for h in held] == [True, True, False]


def test_a_source_needs_two_failed_polls() -> None:
    def tick(index: int, ok: bool) -> Mut:
        def mutate(snap: Any, _step: int) -> None:
            snap.inputs.source_ticks = {"s1": ((T0 + timedelta(seconds=30 * index)).isoformat(), ok)}
        return mutate

    # The same failed tick seen three times is one poll; a second failed poll holds.
    held, _ = series([tick(1, False), tick(1, False), tick(1, False), tick(2, False), tick(3, True)])
    assert ["sources_failing" in h for h in held] == [False, False, False, True, False]


def test_a_receiver_needs_sixty_seconds_in_retrying() -> None:
    def retry(since_offset: int) -> Mut:
        def mutate(snap: Any, _step: int) -> None:
            snap.inputs.receivers = {"r1": ("retrying", (snap.now - timedelta(seconds=since_offset)).isoformat())}
        return mutate

    # Each retry moves the receiver's own ``since``; the onset of the run is kept.
    held, _ = series([retry(0), retry(5), retry(5), retry(5), retry(5), retry(5), retry(5)])
    assert ["receivers_retrying" in h for h in held] == [False] * 6 + [True]


def test_the_poller_needs_two_readings_ten_seconds_apart() -> None:
    def dead(snap: Any, _step: int) -> None:
        snap.inputs.poller_alive = False

    def alive(snap: Any, _step: int) -> None:
        snap.inputs.poller_alive = True

    held, _ = series([dead, dead, alive, dead])
    assert ["collection_stopped" in h for h in held] == [False, True, False, False]


def test_jobs_unreadable_needs_two_failed_reads() -> None:
    def failed(snap: Any, _step: int) -> None:
        snap.background.jobs.readable = False
        snap.inputs.jobs_read = (snap.mono, False)

    def same_read(snap: Any, _step: int) -> None:
        snap.background.jobs.readable = False
        snap.inputs.jobs_read = (1000.0, False)  # one read seen twice

    held, _ = series([same_read, same_read])
    assert "jobs_unreadable" not in held[-1]
    held, _ = series([failed, failed])
    assert ["jobs_unreadable" in h for h in held] == [False, True]


def test_the_window_counters_hold_from_their_threshold_and_clear_under_it() -> None:
    def api(requests: int, errors: int) -> Mut:
        def mutate(snap: Any, _step: int) -> None:
            snap.application.api.requests = requests
            snap.application.api.server_errors = errors
        return mutate

    held, _ = series([api(19, 19), api(20, 1), api(100, 4)])
    assert ["api_errors_high" in h for h in held] == [False, True, False]


# --------------------------------------------------------------------------- #
# A9b: no viewer for an hour
# --------------------------------------------------------------------------- #
class Clocks:
    def __init__(self) -> None:
        self.mono = 50_000.0
        self.wall = T0 - timedelta(minutes=5)

    def advance(self, seconds: float) -> None:
        self.mono += seconds
        self.wall += timedelta(seconds=seconds)


@pytest.fixture
def clocks(monkeypatch: pytest.MonkeyPatch):
    rh.reset()
    routes_health.reset()
    fake = Clocks()
    monkeypatch.setattr(rh.CLOCKS, "mono", lambda: fake.mono)
    monkeypatch.setattr(rh.CLOCKS, "wall", lambda: fake.wall)
    yield fake
    rh.reset()
    routes_health.reset()


async def test_no_viewer_for_an_hour_keeps_the_true_onsets(clocks: Clocks) -> None:
    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="", anthropic_api_key=None,
                      openai_api_key=None)
    mock = MockProvider()
    state = AppState.create(secrets=secrets, es=InMemoryESClient(),
                            provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})
    await state.startup(start_poller=False)
    try:
        prefs = state.prefs.model_copy(deep=True)
        prefs.sources = [SourceInstance(id="siem", source_type=SourceType.ELASTICSEARCH,
                                        config={"data_view_pattern": "logs-*"})]
        await state.update_prefs(prefs)
        onset = T0  # the source starts failing and memory crosses 0.80 at T0

        def ticks() -> dict[str, Any]:
            now = clocks.wall
            index = int((now - (T0 - timedelta(minutes=5))).total_seconds() // 30)
            ts = (T0 - timedelta(minutes=5) + timedelta(seconds=30 * index)).isoformat()
            return {"siem": {"ts": ts, "ok": now < onset, "error": None if now < onset else "HTTP 401 unauthorized",
                             "stats": {}, "events_per_min": 0.0}}

        state.poller.last_tick_by_source = ticks  # type: ignore[method-assign]

        def read(path: str) -> str | None:
            if path.endswith("/statm"):
                pages = 500 if clocks.wall < onset else 850
                return f"1000 {pages} 0 0 0 0 0"
            if path.endswith("/cgroup"):
                return "0::/\n"
            if path.endswith("memory.max"):
                return str(1000 * 4096)
            return None

        hub = rh.hub_for(state)
        hub.process = rh.ProcessProbe(read_text=read, page_size=4096, clock=lambda: clocks.mono)
        rh.PROCESS.background_started = True
        sampler = rh.HealthSampler(state)
        rh._SAMPLER = sampler  # noqa: SLF001 - the process's sampler, driven by hand
        sampler._task = asyncio.get_running_loop().create_future()  # noqa: SLF001 - reads as running
        try:
            # Five minutes before the onset, then one hour after it, one tick per 10 s.
            for _ in range(int((65 * 60) / 10) + 1):
                await sampler.tick()
                clocks.advance(10)
            reading = await routes_health.shared_reading(state)
        finally:
            sampler._task.cancel()  # noqa: SLF001
        checks = {c.id: c for c in reading.summary.checks}
        failing = checks["sources_failing"]
        assert failing.since_basis == "data" and failing.since == onset.isoformat()
        memory = checks["memory_high"]
        noticed = datetime.fromisoformat(memory.since)
        assert memory.since_basis == "observed"
        assert timedelta(0) <= noticed - onset <= timedelta(seconds=10)
        assert sampler.hour.count == 360  # one hour of points, the ring full
    finally:
        await state.shutdown()


def test_a_tick_uses_its_cadences() -> None:
    assert (rh.PROBE_EVERY, rh.SLOW_EVERY, rh.SAMPLE_SECONDS) == (3, 6, 10.0)
    assert datetime(2026, 1, 1, tzinfo=timezone.utc).tzinfo is timezone.utc

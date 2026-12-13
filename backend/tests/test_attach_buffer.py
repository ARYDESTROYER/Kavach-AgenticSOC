"""Round 19 EVR (C05, C16): the event activity attach buffer.

An attach to an Event activity case whose reason band, routing record and origin did not change waits
in the pipeline's buffer and saves at most every ``attach_save_seconds``; a band change, a routing
change, a doubling of the stored member count and leaving Event activity save at once; ``flush_all``
saves every pending merge; Active and alert-born cases save on every attach as before. Offline."""

from __future__ import annotations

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

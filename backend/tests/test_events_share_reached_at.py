"""Round 19 EVR fix round (RC-4, X13): the Budget card's "Event investigations stopped at {time}".

The time is looked up by the audit row's action, so alert investigations writing many decision rows
on the same surface after the stop never push it out; and the routing context remembers the newest
reach of the day (after the share was released and reached again), which the route prefers. Offline."""

from __future__ import annotations

import pytest

from app.api import routes_models
from app.constants import ActionType
from app.engine.events_routing import EventRoutingContext, events_share_state
from app.config import BudgetConfig
from app.utils import now_utc

asyncio_mark = pytest.mark.asyncio


def _state(reached: bool):
    budget = BudgetConfig(enabled=True, daily_usd=10.0, events_share=0.6)
    return events_share_state(budget=budget, day_spent=7.0 if reached else 1.0, month_spent=7.0 if reached else 1.0)


@asyncio_mark
async def test_the_stop_time_survives_many_later_decision_rows(app_state, monkeypatch) -> None:
    routes_models._SHARE_REACHED_CACHE.update({"day": None, "at": None, "read": 0.0})
    audit = app_state._real_audit
    ctx = EventRoutingContext(audit=audit)
    await ctx.note_share_reached(_state(True))
    for i in range(80):
        await audit.record(action_type=ActionType.DECISION, surface="automated_scan", actor="case_manager",
                           actor_type="system", outcome="success", result_summary=f"decision {i}")
    # A restarted process has no in-memory time: the audit lookup by action answers.
    monkeypatch.setattr(app_state.real_pipeline, "routing_signals", None)
    at = await routes_models._events_share_reached_at(app_state)
    assert at is not None and at[:10] == now_utc().strftime("%Y-%m-%d")


@asyncio_mark
async def test_a_second_reach_after_room_moves_the_time_once_a_day_row_kept(app_state) -> None:
    audit = app_state._real_audit
    ctx = EventRoutingContext(audit=audit)
    ctx.observe_share(_state(False))
    await ctx.note_share_reached(_state(True))
    first = ctx.reached_at_today()
    assert first is not None
    # More blocked clusters at the same reach keep the first time.
    await ctx.note_share_reached(_state(True))
    assert ctx.reached_at_today() == first
    # The share frees (a higher budget), then is reached again: the newest reach is named.
    ctx.observe_share(_state(False))
    import asyncio

    await asyncio.sleep(0.002)
    await ctx.note_share_reached(_state(True))
    second = ctx.reached_at_today()
    assert second is not None and second >= first
    rows = [r for r in await audit.records(limit=50) if r.get("action") == "routing.events_share_reached"]
    assert len(rows) == 1  # the audit row stays once per UTC day


@asyncio_mark
async def test_the_route_prefers_the_contexts_newest_reach(app_state) -> None:
    routes_models._SHARE_REACHED_CACHE.update({"day": None, "at": None, "read": 0.0})
    ctx = app_state.real_pipeline.routing_signals
    assert ctx is not None
    day = now_utc().strftime("%Y-%m-%d")
    ctx.share_reached_at = f"{day}T23:59:58+00:00"
    assert await routes_models._events_share_reached_at(app_state) == f"{day}T23:59:58+00:00"

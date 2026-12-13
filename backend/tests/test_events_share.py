"""Round 19 EVR (D15, C02, C14, C21, C22, C24, C29, C31): the events share of the AI budget.

Investigations of event clusters stop once the day's AI spend reaches ``budget.events_share`` of the
daily budget; alerts keep the rest. A stopped cluster stays a deferred candidate in Active and the
SLA, never NEEDS_HUMAN. Offline: in-memory stores, mock model, the budget read stubbed."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest

from app.config import BudgetConfig
from app.constants import CaseStatus, EntityType, SourceSurface
from app.engine.events_routing import (
    EVENTS_SHARE_REASON_DAILY,
    EVENTS_SHARE_REASON_MONTHLY,
    events_share_state,
    is_event_activity,
)
from app.engine.ingest import InvestigationBudget, handle_clusters
from app.engine.metrics import sla_metrics
from app.engine.shift_report import _is_attention
from app.models import Case, CaseRouting, Entity
from app.utils import now_utc, to_millis
from tests._evr_helpers import cluster, routing_prefs

asyncio_mark = pytest.mark.asyncio


def _status(day: float, month: float = 0.0) -> dict[str, Any]:
    return {"daily": {"spent": day}, "monthly": {"spent": month}}


def _spend(app_state, monkeypatch, day: float, month: float = 0.0) -> None:
    async def status(*_a, **_k):
        return _status(day, month)

    monkeypatch.setattr(app_state.budget_gate, "status", status)


def _signal_cluster(ip: str = "198.51.100.30"):
    return cluster(ip, 6, sev=90.0)  # a critical member: the severity signal fires


# --------------------------------------------------------------------------- #
# The pure state
# --------------------------------------------------------------------------- #
def test_events_share_state_rules() -> None:
    b = BudgetConfig(daily_usd=10.0)
    assert events_share_state(budget=b, day_spent=6.01, month_spent=0.0).reached is True
    st = events_share_state(budget=b, day_spent=5.99, month_spent=0.0)
    assert st.applies and not st.reached and st.limit_usd == 6.0 and st.window == "daily"
    assert events_share_state(budget=b, day_spent=None, month_spent=None).reached is False
    off = events_share_state(budget=BudgetConfig(enabled=False), day_spent=99.0, month_spent=99.0)
    assert off.reason == "off" and not off.applies and not off.reached
    full = events_share_state(budget=BudgetConfig(events_share=1.0), day_spent=99.0, month_spent=99.0)
    assert full.reason == "share_off" and not full.reached
    none = events_share_state(budget=BudgetConfig(daily_usd=None), day_spent=99.0, month_spent=99.0)
    assert none.reason == "no_ceiling" and not none.reached
    warn = events_share_state(budget=BudgetConfig(on_exceed="warn"), day_spent=7.0, month_spent=0.0)
    assert warn.reason == "warn_mode" and warn.reached
    monthly = events_share_state(budget=BudgetConfig(daily_usd=None, monthly_usd=100.0),
                                 day_spent=0.0, month_spent=61.0)
    assert monthly.reached and monthly.window == "monthly" and monthly.limit_usd == 60.0
    zero = events_share_state(budget=BudgetConfig(events_share=0.0), day_spent=0.0, month_spent=0.0)
    assert zero.reached


# --------------------------------------------------------------------------- #
# The ingest path
# --------------------------------------------------------------------------- #
@asyncio_mark
async def test_an_event_cluster_waits_and_an_alert_runs_once_the_share_is_reached(app_state, monkeypatch) -> None:
    _spend(app_state, monkeypatch, 6.01)
    prefs = routing_prefs(base=app_state.prefs)
    budget = InvestigationBudget(25)
    alert = cluster("198.51.100.40", 6, role="alerts")
    stats = await handle_clusters(
        [_signal_cluster(), alert], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
        source_surface=SourceSurface.AUTOMATED_SCAN, investigation_budget=budget,
    )
    assert stats["deferred_events_share"] == 1
    assert stats["investigated"] == 1  # the alert
    assert stats["deferred"] == 0  # C29: a share stop is not a cap deferral
    assert budget.claimed == 1  # no cap slot for the held event cluster
    cases, _ = await app_state.cases.list(limit=10)
    held = [c for c in cases if c.origin_role == "event"][0]
    assert held.awaiting_reason == EVENTS_SHARE_REASON_DAILY
    assert held.status == CaseStatus.OPEN and held.verdict is None
    assert held.summary.startswith("Waiting for budget room:")
    # C02: a cluster a signal sent stays in Active, in the SLA and in the attention queue.
    assert is_event_activity(held) is False
    assert _is_attention(held) is True
    prefs.sla.enabled = True
    report = sla_metrics([held], prefs.sla, prefs=prefs)
    assert "event_activity_excluded" not in report
    assert held.routing is not None and held.routing.fired == ["severity"]
    # X1: the record says the share held it (the gate alone reads "sent on a signal").
    assert held.routing.gate == "signal" and held.routing.held == "share"


@asyncio_mark
async def test_a_cap_deferral_records_the_hold_and_a_released_one_replaces_it(app_state, monkeypatch) -> None:
    """X1: a cluster the per-tick cap held records ``held: cap``; when a later tick sends it, the hold
    change replaces the stored record."""
    from app.engine.events_routing import record_changed, routing_record

    _spend(app_state, monkeypatch, 0.0)
    prefs = routing_prefs(base=app_state.prefs)
    budget = InvestigationBudget(1)
    await budget.try_claim()  # the tick's only slot is gone
    stats = await handle_clusters(
        [_signal_cluster("198.51.100.31")], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
        source_surface=SourceSurface.AUTOMATED_SCAN, investigation_budget=budget,
    )
    assert stats["deferred"] == 1
    held = (await app_state.cases.list(limit=10))[0][0]
    assert held.routing is not None and held.routing.held == "cap"
    released = dict(held.routing.model_dump(mode="json"), held=None)
    released.pop("held")
    assert record_changed(held.routing, released, now_ms=held.routing.decided_at_ms) is True
    from app.engine.events_routing import route_decision

    # The key is written only when set, so a forward keeps the earlier record shape.
    decision = route_decision(_signal_cluster("198.51.100.32"), prefs, routing_score=0.0, readings=None)
    assert "held" not in routing_record(decision, now_ms=1)
    assert routing_record(decision, now_ms=1, held="share")["held"] == "share"


@pytest.mark.parametrize("budget_kw", [
    {"events_share": 1.0}, {"enabled": False}, {"daily_usd": None, "monthly_usd": None},
])
@asyncio_mark
async def test_share_off_budget_off_and_no_ceiling_never_stop(app_state, monkeypatch, budget_kw) -> None:
    _spend(app_state, monkeypatch, 99.0, 99.0)
    prefs = routing_prefs(base=app_state.prefs)
    prefs.budget = BudgetConfig(**budget_kw)
    stats = await handle_clusters(
        [_signal_cluster()], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
        source_surface=SourceSurface.AUTOMATED_SCAN,
    )
    assert stats["deferred_events_share"] == 0 and stats["investigated"] == 1


@asyncio_mark
async def test_warn_mode_still_stops_and_the_monthly_window_has_its_reason(app_state, monkeypatch) -> None:
    _spend(app_state, monkeypatch, 7.0)
    prefs = routing_prefs(base=app_state.prefs)
    prefs.budget = BudgetConfig(on_exceed="warn")
    stats = await handle_clusters(
        [_signal_cluster()], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
        source_surface=SourceSurface.AUTOMATED_SCAN,
    )
    assert stats["deferred_events_share"] == 1
    _spend(app_state, monkeypatch, 0.0, 61.0)
    prefs.budget = BudgetConfig(daily_usd=None, monthly_usd=100.0)
    await handle_clusters(
        [_signal_cluster("198.51.100.31")], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
        source_surface=SourceSurface.AUTOMATED_SCAN,
    )
    cases, _ = await app_state.cases.list(limit=10)
    reasons = {c.entity.value: c.awaiting_reason for c in cases}
    assert reasons["198.51.100.31"] == EVENTS_SHARE_REASON_MONTHLY


@asyncio_mark
async def test_a_failed_budget_read_fails_open(app_state, monkeypatch) -> None:
    """C31: an exception from ``status()`` reads as no spend; a failed ledger read is $0 inside it."""
    async def boom(*_a, **_k):
        raise RuntimeError("ledger down")

    monkeypatch.setattr(app_state.budget_gate, "status", boom)
    prefs = routing_prefs(base=app_state.prefs)
    stats = await handle_clusters(
        [_signal_cluster()], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
        source_surface=SourceSurface.AUTOMATED_SCAN,
    )
    assert stats["deferred_events_share"] == 0 and stats["investigated"] == 1
    monkeypatch.undo()

    async def summary_boom(*_a, **_k):
        raise RuntimeError("ledger down")

    monkeypatch.setattr(app_state.budget_gate._usage, "summary", summary_boom)  # noqa: SLF001
    stats = await handle_clusters(
        [_signal_cluster("198.51.100.33")], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
        source_surface=SourceSurface.AUTOMATED_SCAN,
    )
    assert stats["deferred_events_share"] == 0 and stats["investigated"] == 1


@asyncio_mark
async def test_one_audit_row_per_utc_day_without_amounts(app_state, monkeypatch) -> None:
    _spend(app_state, monkeypatch, 6.5)
    prefs = routing_prefs(base=app_state.prefs)
    for i in range(3):
        await handle_clusters(
            [_signal_cluster(f"198.51.100.{50 + i}")], prefs, cases=app_state.cases,
            pipeline=app_state.pipeline, source_surface=SourceSurface.AUTOMATED_SCAN,
        )
    rows = [r for r in await app_state.audit.records(limit=500)
            if r.get("action") == "routing.events_share_reached"]
    assert len(rows) == 1
    row = rows[0]
    assert set(row["tool_input"]) == {"share", "window", "utc_day"}
    assert row["tool_input"]["share"] == 0.6 and row["tool_input"]["window"] == "daily"
    assert row["result_summary"] == (
        "the day's AI spend reached 60% of the daily budget; event clusters wait as deferred candidates")
    assert row["actor"] == "pipeline" and row["actor_type"] == "system"


@asyncio_mark
async def test_a_forced_investigation_runs_while_the_share_is_reached(app_state, monkeypatch) -> None:
    _spend(app_state, monkeypatch, 9.0)
    prefs = routing_prefs(base=app_state.prefs)
    case = await app_state.pipeline.investigate_cluster(
        _signal_cluster(), SourceSurface.INVESTIGATE, prefs, force=True,
    )
    assert case.verdict is not None


# --------------------------------------------------------------------------- #
# The deferred drain (C21, C22)
# --------------------------------------------------------------------------- #
TICK = "2099-01-01T00:00:00+00:00"


def _deferred(i: int, *, origin: str | None, rank: int = 0, decided_ms: int = 0,
              reason: str = EVENTS_SHARE_REASON_DAILY) -> Case:
    return Case(
        case_id=f"case-{i:05d}", cluster_signature=f"sig-{i}", source_surface=SourceSurface.AUTOMATED_SCAN,
        entity=Entity(type=EntityType.IP, value=f"198.51.100.{i % 250}"), status=CaseStatus.OPEN,
        awaiting_reason=reason, created_at=f"2026-11-01T00:{i // 60 % 60:02d}:{i % 60:02d}+00:00",
        updated_at="2026-11-01T00:00:00+00:00", origin_role=origin,
        routing=CaseRouting(mode="signal", gate="signal", rank=rank, decided_at_ms=decided_ms)
        if origin == "event" else None,
    )


def _wire_drain(app_state, monkeypatch) -> list[str]:
    drained: list[str] = []

    async def _cluster_for(case):
        return SimpleNamespace(signature=case.cluster_signature)

    async def _investigate(cluster, *_a, **_k):
        drained.append(cluster.signature)

    monkeypatch.setattr(app_state, "cluster_for_case", _cluster_for)
    monkeypatch.setattr(app_state.real_pipeline, "investigate_cluster", _investigate)
    return drained


@asyncio_mark
async def test_the_drain_skips_event_born_candidates_while_the_share_is_reached(app_state, monkeypatch) -> None:
    now_ms = to_millis(now_utc())
    for i in range(3):
        await app_state.real_cases.save(_deferred(i, origin="event", rank=i, decided_ms=now_ms - 1000))
    drained = _wire_drain(app_state, monkeypatch)
    _spend(app_state, monkeypatch, 9.0)
    assert await app_state.poller._drain_deferred(app_state.prefs, older_than=TICK, limit=5) == 0  # noqa: SLF001
    assert drained == []
    # The day turns (the spend falls): they drain by rank, highest first.
    _spend(app_state, monkeypatch, 0.0)
    assert await app_state.poller._drain_deferred(app_state.prefs, older_than=TICK, limit=5) == 3  # noqa: SLF001
    assert drained == ["sig-2", "sig-1", "sig-0"]


@asyncio_mark
async def test_the_drain_stops_mid_page_when_the_share_is_reached(app_state, monkeypatch) -> None:
    now_ms = to_millis(now_utc())
    for i in range(3):
        await app_state.real_cases.save(_deferred(i, origin="event", rank=4, decided_ms=now_ms - i))
    spent = {"day": 0.0}

    async def status(*_a, **_k):
        return _status(spent["day"])

    monkeypatch.setattr(app_state.budget_gate, "status", status)
    drained: list[str] = []

    async def _cluster_for(case):
        return SimpleNamespace(signature=case.cluster_signature)

    async def _investigate(cluster, *_a, **_k):
        drained.append(cluster.signature)
        spent["day"] = 7.0  # the first run passes the share

    monkeypatch.setattr(app_state, "cluster_for_case", _cluster_for)
    monkeypatch.setattr(app_state.real_pipeline, "investigate_cluster", _investigate)
    assert await app_state.poller._drain_deferred(app_state.prefs, older_than=TICK, limit=5) == 1  # noqa: SLF001
    assert drained == ["sig-0"]  # newest first among equal ranks
    assert app_state.poller.last_drain_skipped_events_share == 2


@asyncio_mark
async def test_a_day_old_share_stop_is_not_drained_on_its_own(app_state, monkeypatch) -> None:
    old = to_millis(now_utc()) - 25 * 3600 * 1000
    await app_state.real_cases.save(_deferred(0, origin="event", rank=7, decided_ms=old))
    drained = _wire_drain(app_state, monkeypatch)
    _spend(app_state, monkeypatch, 0.0)
    assert await app_state.poller._drain_deferred(app_state.prefs, older_than=TICK, limit=5) == 0  # noqa: SLF001
    assert drained == []


@asyncio_mark
async def test_an_alert_behind_500_event_born_candidates_drains_on_the_first_tick(app_state, monkeypatch) -> None:
    """C22: the first pass leaves event-born candidates out in the store."""
    now_ms = to_millis(now_utc())
    for i in range(500):
        await app_state.real_cases.save(_deferred(i, origin="event", rank=1, decided_ms=now_ms))
    await app_state.real_cases.save(_deferred(
        900, origin=None, reason="deferred: per-tick auto-investigation cap reached"))
    drained = _wire_drain(app_state, monkeypatch)
    _spend(app_state, monkeypatch, 9.0)  # the share is reached: no event-born one runs
    assert await app_state.poller._drain_deferred(app_state.prefs, older_than=TICK, limit=1) == 1  # noqa: SLF001
    assert drained == ["sig-900"]


# --------------------------------------------------------------------------- #
# The bulk reinvestigate job (C14)
# --------------------------------------------------------------------------- #
@asyncio_mark
async def test_the_bulk_job_fails_an_event_activity_item_while_the_share_is_reached(app_state, monkeypatch) -> None:
    from app.engine.jobs import _EVENT_ACTIVITY_SHARE_REACHED, _refuse_event_activity_over_share
    from app.engine.events_routing import NO_SIGNAL_REASON

    activity = _deferred(1, origin="event", reason=NO_SIGNAL_REASON)
    assert is_event_activity(activity)
    _spend(app_state, monkeypatch, 9.0)
    with pytest.raises(RuntimeError) as err:
        await _refuse_event_activity_over_share(app_state, activity)
    assert str(err.value) == _EVENT_ACTIVITY_SHARE_REACHED
    # Room again, or a case that is not Event activity: no refusal.
    _spend(app_state, monkeypatch, 0.0)
    await _refuse_event_activity_over_share(app_state, activity)
    _spend(app_state, monkeypatch, 9.0)
    await _refuse_event_activity_over_share(app_state, _deferred(2, origin="alert"))


@asyncio_mark
async def test_the_bulk_job_reads_the_demo_share_while_demo_mode_is_on(app_state, monkeypatch) -> None:
    """RC-7: in Demo Mode the job asks the Demo routing context over the Demo settings, so the
    tenant's real spend never refuses a Demo case."""
    from app.engine.events_routing import NO_SIGNAL_REASON
    from app.engine.jobs import _refuse_event_activity_over_share

    await app_state.enable_demo(mode="seeded", seed=1337, history_days=1)
    try:
        _spend(app_state, monkeypatch, 9.0)  # the REAL share is reached
        activity = _deferred(1, origin="event", reason=NO_SIGNAL_REASON)
        await _refuse_event_activity_over_share(app_state, activity)  # no refusal in Demo
    finally:
        await app_state.disable_demo()
    # Off Demo, the real share refuses again.
    with pytest.raises(RuntimeError):
        await _refuse_event_activity_over_share(app_state, _deferred(1, origin="event", reason=NO_SIGNAL_REASON))

"""Round 19 EVR (4.3, 4.11, C11, C12, C13): Event activity and what leaves it out.

``is_event_activity`` and ``event_activity_span`` over every mark; no SLA for event activity and the
clocks starting when it left; aging, SLA, attention and lifecycle intervals leave it out; an analyst
outcome is never learned from a close made while the case was event activity; legacy outputs are
byte-identical; the ``origin_role`` aggregate group and the ``event_activity_open`` metric. Pure."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from app.config import Preferences, SlaPolicy
from app.constants import CaseStatus, DecisionBy, Disposition, EntityType, SourceSurface, Verdict
from app.engine.analyst_outcomes import analyst_confirmed_outcome
from app.engine.events_routing import (
    EVENTS_SHARE_REASON_DAILY,
    NO_SIGNAL_REASON,
    closed_as_event_activity,
    event_activity_span,
    is_event_activity,
)
from app.engine.metrics import aging, lifecycle_samples, sla_case_reading, sla_metrics
from app.engine.shift_report import sla_aging
from app.engine.sla_reading import case_sla_reading, sla_not_tracked
from app.models import Case, Entity, StatusHistoryEntry

NOW = datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc)


def _iso(minutes_ago: float) -> str:
    return (NOW - timedelta(minutes=minutes_ago)).isoformat()


def _activity(case_id: str = "c1", **kw) -> Case:
    base = dict(
        case_id=case_id, cluster_signature=f"sig-{case_id}", source_surface=SourceSurface.AUTOMATED_SCAN,
        entity=Entity(type=EntityType.IP, value="10.0.0.1"), status=CaseStatus.OPEN,
        origin_role="event", awaiting_reason=NO_SIGNAL_REASON, created_at=_iso(600),
        priority_level="P2",
        history=[{"ts": _iso(600), "event": "event_activity", "state": "entered"}],
    )
    base.update(kw)
    return Case(**base)


def _sla() -> SlaPolicy:
    from app.config import SlaTarget

    return SlaPolicy(enabled=True, targets={"P2": SlaTarget(response_minutes=60, resolve_minutes=240)})


def test_is_event_activity_rules() -> None:
    assert is_event_activity(_activity())
    assert not is_event_activity(_activity(origin_role=None))
    assert not is_event_activity(_activity(origin_role="mixed"))
    assert not is_event_activity(_activity(verdict=Verdict.NEEDS_HUMAN))
    assert not is_event_activity(_activity(decision_by=DecisionBy.ANALYST))
    assert not is_event_activity(_activity(assignee="alice"))
    assert is_event_activity(_activity(assignee="  "))
    assert not is_event_activity(_activity(awaiting_reason=""))
    assert not is_event_activity(_activity(awaiting_reason=EVENTS_SHARE_REASON_DAILY))  # C02
    assert not is_event_activity(_activity(status=CaseStatus.CLOSED))


def test_event_activity_span_over_every_mark() -> None:
    assert event_activity_span(_activity()) == (_iso(600), None, None)
    assert event_activity_span(_activity(history=[])) == (None, None, None)
    routed = _activity(history=[{"ts": _iso(600), "event": "event_activity", "state": "entered"},
                                {"ts": _iso(300), "event": "event_activity", "state": "left"}])
    assert event_activity_span(routed)[1:] == (_iso(300), "routing")
    assigned = _activity(history=[{"ts": _iso(600), "event": "event_activity", "state": "entered"},
                                  {"ts": _iso(200), "event": "assigned", "assignee": "a"}])
    assert event_activity_span(assigned)[2] == "person"
    run = _activity(history=[{"ts": _iso(600), "event": "event_activity", "state": "entered"},
                             {"ts": _iso(100), "event": "decision"}])
    assert event_activity_span(run)[2] == "run"
    acked = _activity(acknowledged_at=NOW - timedelta(minutes=50))
    assert event_activity_span(acked)[2] == "person"
    closed = _activity(
        status=CaseStatus.CLOSED,
        status_history=[StatusHistoryEntry(from_status="open", to_status="closed", by="bob", at=_iso(30))],
        history=[{"ts": _iso(600), "event": "event_activity", "state": "entered"},
                 {"ts": _iso(30), "event": "analyst_action", "action": "close"}],
    )
    assert event_activity_span(closed)[1:] == (_iso(30), "close")
    assert closed_as_event_activity(closed)
    # The earliest mark wins: assigned before the close reads ``person``.
    worked = _activity(
        status=CaseStatus.CLOSED,
        status_history=[StatusHistoryEntry(from_status="open", to_status="closed", by="bob", at=_iso(30))],
        history=[{"ts": _iso(600), "event": "event_activity", "state": "entered"},
                 {"ts": _iso(200), "event": "assigned", "assignee": "bob"}],
    )
    assert event_activity_span(worked)[2] == "person" and not closed_as_event_activity(worked)


def test_no_sla_for_event_activity_and_clocks_start_when_it_left() -> None:
    prefs = Preferences(sla=_sla())
    case = _activity()
    assert case_sla_reading(case, prefs, now=NOW) is None
    assert sla_not_tracked(case) == "event_activity"
    # A person assigned it 30 minutes ago: it left Event activity and its clocks start then.
    left = _activity(assignee="alice", history=[
        {"ts": _iso(600), "event": "event_activity", "state": "entered"},
        {"ts": _iso(30), "event": "assigned", "assignee": "alice"},
    ])
    assert sla_not_tracked(left) is None
    reading = sla_case_reading(left, prefs.sla.targets["P2"], None, now=NOW)
    assert reading.start == NOW - timedelta(minutes=30)
    assert reading.start_source == "event_activity_left"
    assert reading.response.state == "ok"  # 30 of 60 minutes, not 600
    assert case_sla_reading(left, prefs, now=NOW)["state"] == "ok"
    # X11: the triage reading names what started the clock, so the Explain does not say "opened".
    assert case_sla_reading(left, prefs, now=NOW)["start_source"] == "event_activity_left"
    legacy = _activity(origin_role=None)
    assert sla_not_tracked(legacy) is None and case_sla_reading(legacy, prefs, now=NOW) is not None


def test_lifecycle_clocks_start_when_the_case_left_event_activity() -> None:
    """Round 19 integration review (BE-SEAM-8): MTTA, dwell and MTTR start where the SLA reading
    starts (the moment the case left Event activity), in the posture samples, their explanation
    and the exact aggregate, so a case picked up after days in Event activity does not read
    "responded on time" on its SLA while adding days to MTTA. MTTD stays on creation."""
    from app.engine.case_aggregate import _intervals

    picked = _activity(
        "p1", assignee="alice", status=CaseStatus.RESOLVED, created_at=_iso(5 * 24 * 60),
        first_seen_millis=int((NOW - timedelta(minutes=5 * 24 * 60 + 3)).timestamp() * 1000),
        acknowledged_at=NOW - timedelta(minutes=20),
        status_history=[
            StatusHistoryEntry(from_status="open", to_status="investigating", by="alice", at=_iso(20)),
            StatusHistoryEntry(from_status="investigating", to_status="resolved", by="alice", at=_iso(0)),
        ],
        history=[{"ts": _iso(5 * 24 * 60), "event": "event_activity", "state": "entered"},
                 {"ts": _iso(30), "event": "assigned", "assignee": "alice"}],
    )
    reading = sla_case_reading(picked, _sla().targets["P2"], None, now=NOW)
    assert reading.start == NOW - timedelta(minutes=30) and reading.start_source == "event_activity_left"
    samples = lifecycle_samples([picked])
    assert samples["mtta"] == [pytest.approx(10.0)]
    assert samples["dwell"] == [pytest.approx(10.0)]
    assert samples["mttr"] == [pytest.approx(30.0)]
    assert samples["mttd"] == [pytest.approx(3.0)]
    detail = lifecycle_samples([picked], detail=True)
    assert detail["mtta"][0].start == reading.start
    assert detail["mtta"][0].start_anchor == "event_activity_left"
    assert detail["mttd"][0].start_anchor == "first_seen_millis"
    mtta, mttr, mttd = _intervals(picked)
    assert (mtta, mttr, mttd) == (pytest.approx(10.0), pytest.approx(30.0), pytest.approx(3.0))
    # A close made while it was Event activity is no time in the aggregate either (C12).
    cleared = _bulk_cleared("p2")
    assert _intervals(cleared)[:2] == (None, None)
    # A case that never was Event activity keeps creation as its start.
    legacy = picked.model_copy(deep=True)
    legacy.origin_role = None
    assert lifecycle_samples([legacy], detail=True)["mtta"][0].start_anchor == "created_at"
    assert lifecycle_samples([legacy])["mtta"] == [pytest.approx(5 * 24 * 60 - 20.0)]


def test_the_response_trend_and_team_acknowledgement_start_when_the_case_left_event_activity() -> None:
    """Round 19 integration review (BE-SEAM-8, repair): the Mean time to respond trend
    (``timing_trend``) and the Team activity time to acknowledge follow the MTTA rule, so a case
    picked up after days in Event activity adds its minutes since it left, not the days it
    waited, and a close made while it was Event activity is no response or resolution time."""
    from app.engine import team_activity as ta
    from app.engine.metrics import timing_trend
    from app.engine.time_windows import resolve_window

    picked = _activity(
        "p1", assignee="alice", status=CaseStatus.RESOLVED, created_at=_iso(5 * 24 * 60),
        acknowledged_at=NOW - timedelta(minutes=20),
        status_history=[
            StatusHistoryEntry(from_status="open", to_status="investigating", by="alice", at=_iso(20)),
            StatusHistoryEntry(from_status="investigating", to_status="resolved", by="alice", at=_iso(0)),
        ],
        history=[{"ts": _iso(5 * 24 * 60), "event": "event_activity", "state": "entered"},
                 {"ts": _iso(30), "event": "assigned", "assignee": "alice"},
                 {"ts": _iso(20), "event": "analyst_action", "action": "acknowledge", "analyst": "alice"}],
    )
    day = NOW.date().isoformat()
    trend = {row["date"]: row for row in timing_trend([picked])}
    assert trend[day]["respond"] == pytest.approx(10.0)
    assert trend[day]["resolve"] == pytest.approx(30.0)
    # A close made while the case was Event activity is no time on the trend.
    cleared = _bulk_cleared("p2", created_at=_iso(60))
    assert all(row["respond"] is None and row["resolve"] is None for row in timing_trend([cleared]))
    # A case that never was Event activity keeps creation (detection) as its start.
    legacy = picked.model_copy(deep=True)
    legacy.origin_role = None
    trend = {row["date"]: row for row in timing_trend([legacy])}
    assert trend[day]["respond"] == pytest.approx(5 * 24 * 60 - 20.0)

    window = resolve_window("now-1d", tz="UTC", now=NOW)
    assert ta.acknowledgement_seconds(picked, window) == ("alice", pytest.approx(600.0))
    assert ta.acknowledgement_seconds(legacy, window) == ("alice", pytest.approx((5 * 24 * 60 - 20) * 60.0))


def test_aging_sla_attention_and_intervals_leave_event_activity_out() -> None:
    prefs = Preferences(sla=_sla())
    active = _activity("a2", origin_role="alert", awaiting_reason="")
    cases = [_activity("a1"), active]
    report = aging(cases, now=NOW)
    assert report["queue_depth"] == 1 and report["event_activity_excluded"] == 1
    sla = sla_metrics(cases, prefs.sla, now=NOW, prefs=prefs)
    assert sla["evaluated"] == 1 and sla["event_activity_excluded"] == 1
    standup = sla_aging(cases, prefs.sla, now=NOW, prefs=prefs)
    assert standup["totals"]["open"] == 1 and standup["event_activity_excluded"] == 1
    bulk_closed = _activity(
        "a3", status=CaseStatus.CLOSED, disposition=Disposition.FALSE_POSITIVE,
        decision_by=DecisionBy.ANALYST, acknowledged_at=NOW - timedelta(minutes=10),
        status_history=[StatusHistoryEntry(from_status="open", to_status="closed", by="bob", at=_iso(10))],
        history=[{"ts": _iso(600), "event": "event_activity", "state": "entered"},
                 {"ts": _iso(10), "event": "analyst_action", "action": "close", "disposition_declared": True,
                  "classified_disposition": "false_positive"}],
    )
    samples = lifecycle_samples([bulk_closed])
    assert samples["mtta"] == [] and samples["mttr"] == [] and samples["dwell"] == []
    assert sla_metrics([bulk_closed], prefs.sla, now=NOW, prefs=prefs)["event_activity_excluded"] == 1


def test_the_active_risk_index_leaves_open_event_activity_out() -> None:
    """Round 19 integration (EVR C12): the Active Risk Index averages the Active cases, as the Case
    Manager's Active scope reads them; open Event activity never dilutes it, and its explanation
    says so with the same figure. A case that left Event activity counts again."""
    from app.engine.metrics import compute_metrics, explain_metric

    alert = _activity("a1", origin_role="alert", awaiting_reason="", risk_score=80.0)
    quiet = _activity("e1", risk_score=10.0)
    picked = _activity("e2", risk_score=40.0, assignee="alice")
    metrics = compute_metrics([alert, quiet, picked])
    assert metrics["active_risk_index"] == 60.0 and metrics["active_risk_case_count"] == 2
    explained = explain_metric([alert, quiet, picked], "active_risk_index", now=NOW)
    assert explained["value"] == 60.0 and explained["denominator"] == 2
    assert explained["event_activity_excluded"] == 1
    assert explained["population"].endswith(" Open Event activity is left out.")
    assert [row["case_id"] for row in explained["samples"]] == ["a1", "e2"]
    # Without Event activity the explanation is what it was (no new key, the same sentence).
    legacy = explain_metric([alert], "active_risk_index", now=NOW)
    assert "event_activity_excluded" not in legacy
    assert legacy["population"] == "Every case that is not resolved or closed, all time."


def test_legacy_outputs_are_byte_identical() -> None:
    """A case without an event origin is never left out, and no new key appears."""
    prefs = Preferences(sla=_sla())
    legacy = [_activity("l1", origin_role=None), _activity("l2", origin_role="alert")]
    assert "event_activity_excluded" not in aging(legacy, now=NOW)
    assert "event_activity_excluded" not in sla_metrics(legacy, prefs.sla, now=NOW, prefs=prefs)
    assert "event_activity_excluded" not in sla_aging(legacy, prefs.sla, now=NOW, prefs=prefs)
    assert aging(legacy, now=NOW)["queue_depth"] == 2


def test_no_outcome_is_learned_from_a_close_made_while_it_was_event_activity() -> None:
    closed = Case(
        case_id="c", cluster_signature="s", source_surface=SourceSurface.AUTOMATED_SCAN,
        entity=Entity(type=EntityType.IP, value="10.0.0.1"), status=CaseStatus.CLOSED,
        origin_role="event", decision_by=DecisionBy.ANALYST, disposition=Disposition.FALSE_POSITIVE,
        status_history=[StatusHistoryEntry(from_status="open", to_status="closed", by="bob", at=_iso(5))],
        history=[{"ts": _iso(60), "event": "event_activity", "state": "entered"},
                 {"ts": _iso(5), "event": "analyst_action", "action": "close", "analyst": "bob",
                  "disposition_declared": True, "classified_disposition": "false_positive"}],
    )
    assert closed_as_event_activity(closed)
    assert analyst_confirmed_outcome(closed) == (None, None)
    worked = closed.model_copy(deep=True)
    worked.origin_role = None
    assert analyst_confirmed_outcome(worked)[0] == "false_positive"


def test_a_true_positive_found_in_event_activity_is_still_learned() -> None:
    """Round 19 integration review (BE-SEAM-2): C13 drops the false-positive label of a close made
    while the case was Event activity (benign clearing must not teach that a rule is noise), but
    a true positive a person found there, by an explicit classification or graded feedback, stays
    ground truth, so the tuner's true-positive guard and the confirmed figures still see it."""
    from app.models import FeedbackEntry

    found = Case(
        case_id="t", cluster_signature="s", source_surface=SourceSurface.AUTOMATED_SCAN,
        entity=Entity(type=EntityType.IP, value="10.0.0.1"), status=CaseStatus.CLOSED,
        origin_role="event", decision_by=DecisionBy.ANALYST, disposition=Disposition.TRUE_POSITIVE,
        status_history=[StatusHistoryEntry(from_status="open", to_status="closed", by="bob", at=_iso(5))],
        history=[{"ts": _iso(60), "event": "event_activity", "state": "entered"},
                 {"ts": _iso(5), "event": "analyst_action", "action": "close", "analyst": "bob",
                  "disposition_declared": True, "classified_disposition": "true_positive"}],
    )
    assert closed_as_event_activity(found)
    assert analyst_confirmed_outcome(found) == ("true_positive", "explicit_analyst_disposition")
    # Graded later: a true positive is kept, a false positive is still not learned.
    graded = _bulk_cleared("g1")
    graded.feedback = [FeedbackEntry(actual_outcome="true_positive", ts=_iso(1))]
    assert analyst_confirmed_outcome(graded) == ("true_positive", "analyst_feedback")
    graded.feedback = [FeedbackEntry(actual_outcome="false_positive", ts=_iso(1))]
    assert analyst_confirmed_outcome(graded) == (None, None)
    # The tuner's true-positive guard reads the same authority.
    from app.engine.threshold_tuner import _analyst_outcome

    assert _analyst_outcome(found)[0] == "true_positive"


@pytest.mark.asyncio
async def test_case_aggregate_origin_group_and_event_activity_metric() -> None:
    from app.engine.case_aggregate import CaseAggregateSpec, aggregate_cases
    from app.engine.time_windows import resolve_window
    from app.es.fake import InMemoryESClient
    from app.stores.cases import CaseStore

    store = CaseStore(InMemoryESClient())
    for case in (_activity("x1"), _activity("x2", assignee="alice"), _activity("x3", origin_role="alert"),
                 _activity("x4", origin_role=None)):
        case.created_at = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
        await store.save(case)
    spec = CaseAggregateSpec(window=resolve_window("all"), group_by=("origin_role",),
                             metrics=("count", "event_activity_open"))
    result = await aggregate_cases(store, spec)
    rows = {row["key"]["origin_role"]: row["metrics"] for row in result.groups}
    assert rows["event"]["count"] == 2 and rows["alert"]["count"] == 1 and rows["unknown"]["count"] == 1
    assert rows["event"]["event_activity_open"] == 1 and rows["alert"]["event_activity_open"] == 0
    assert result.totals["event_activity_open"] == 1
    filtered = await aggregate_cases(store, CaseAggregateSpec(
        window=resolve_window("all"), filters={"origin_role": "event"}))
    assert filtered.total == 2


def _bulk_cleared(case_id: str, disposition: Disposition = Disposition.FALSE_POSITIVE, **kw) -> Case:
    """An Event activity case a person closed in bulk with a declared disposition (C13)."""
    base = dict(
        status=CaseStatus.CLOSED, decision_by=DecisionBy.ANALYST, disposition=disposition,
        awaiting_reason="", created_at=(datetime.now(timezone.utc) - timedelta(hours=2)).isoformat(),
        status_history=[StatusHistoryEntry(from_status="open", to_status="closed", by="bob", at=_iso(5))],
        history=[{"ts": _iso(60), "event": "event_activity", "state": "entered"},
                 {"ts": _iso(5), "event": "analyst_action", "action": "close", "analyst": "bob",
                  "disposition_declared": True, "classified_disposition": disposition.value}],
    )
    base.update(kw)
    return _activity(case_id, **base)


async def _analyst_totals(store) -> dict:
    from app.engine.case_aggregate import CaseAggregateSpec, aggregate_cases
    from app.engine.time_windows import resolve_window

    spec = CaseAggregateSpec(window=resolve_window("all"),
                             metrics=("count", "analyst_tp", "analyst_fp", "analyst_ungraded"))
    result = await aggregate_cases(store, spec)
    assert result.exact
    return result.totals


@pytest.mark.parametrize("backend", ["elasticsearch", "sqlite"])
async def test_the_projected_analyst_fold_leaves_event_activity_closes_out(backend: str) -> None:
    """Round 19 integration review (BE-SEAM-3): the projected analyst fold reads every field the
    C13 check reads, so chat ``case_stats``, the dashboards' breakdown and the rule sheet count
    exactly what ``analyst_confirmed_outcome`` (metrics, the tuner, Effectiveness) counts."""
    cleared = _bulk_cleared("b1")
    worked = _bulk_cleared("b2", origin_role="alert")
    worked.history = [{"ts": _iso(5), "event": "analyst_action", "action": "close", "analyst": "bob",
                       "disposition_declared": True, "classified_disposition": "false_positive"}]
    found = _bulk_cleared("b3", Disposition.TRUE_POSITIVE)
    cases = [cleared, worked, found]
    assert analyst_confirmed_outcome(cleared) == (None, None)
    assert analyst_confirmed_outcome(found)[0] == "true_positive"
    assert analyst_confirmed_outcome(worked)[0] == "false_positive"
    if backend == "elasticsearch":
        from app.es.fake import InMemoryESClient
        from app.stores.cases import CaseStore

        store = CaseStore(InMemoryESClient())
        for case in cases:
            await store.save(case)
        totals = await _analyst_totals(store)
    else:
        from app.stores.sql import SqlCaseRepository, build_async_engine, create_all

        engine = build_async_engine("sqlite+aiosqlite:///:memory:")
        try:
            await create_all(engine)
            store = SqlCaseRepository(engine)
            for case in cases:
                await store.save(case)
            totals = await _analyst_totals(store)
        finally:
            await engine.dispose()
    expected = [analyst_confirmed_outcome(c)[0] for c in cases]
    assert (totals["count"], totals["analyst_fp"], totals["analyst_tp"]) == (
        3, expected.count("false_positive"), expected.count("true_positive")) == (3, 1, 1)
    assert totals["analyst_ungraded"] == 1


@pytest.mark.parametrize("backend", ["elasticsearch", "sqlite"])
async def test_the_event_activity_filter_counts_as_the_active_scope(backend: str) -> None:
    """Round 19 integration review (the SOC operations board's Unassigned): the aggregate's
    ``event_activity`` filter keeps open Event activity out (``exclude``) or alone (``only``) by
    the Case Manager scope's predicate, on a count the stores would otherwise push down and on
    the window-exempt open stock; an unknown value is refused."""
    from app.engine.case_aggregate import AggregateRequestError, CaseAggregateSpec, aggregate_cases
    from app.engine.time_windows import resolve_window

    now = datetime.now(timezone.utc)
    recent = (now - timedelta(hours=2)).isoformat()
    cases = [
        _activity("e1", created_at=recent),
        _activity("e2", created_at=(now - timedelta(days=3)).isoformat()),
        _activity("p1", created_at=recent, assignee="alice"),
        _activity("a1", created_at=recent, origin_role="alert", awaiting_reason=""),
    ]

    async def run(store) -> dict:
        out = {}
        for value in (None, "exclude", "only"):
            filters = {"status_group": "active"}
            if value:
                filters["event_activity"] = value
            count = await aggregate_cases(store, CaseAggregateSpec(
                window=resolve_window("all"), filters=filters, metrics=("count",)))
            stock = await aggregate_cases(store, CaseAggregateSpec(
                window=resolve_window("now-1d"), filters=filters, metrics=("count", "open_now")))
            out[value] = (count.totals["count"], stock.totals["count"], stock.totals["open_now"])
        with pytest.raises(AggregateRequestError):
            await aggregate_cases(store, CaseAggregateSpec(
                window=resolve_window("all"), filters={"event_activity": "all"}, metrics=("count",)))
        return out

    if backend == "elasticsearch":
        from app.es.fake import InMemoryESClient
        from app.stores.cases import CaseStore

        store = CaseStore(InMemoryESClient())
        for case in cases:
            await store.save(case)
        got = await run(store)
    else:
        from app.stores.sql import SqlCaseRepository, build_async_engine, create_all

        engine = build_async_engine("sqlite+aiosqlite:///:memory:")
        try:
            await create_all(engine)
            store = SqlCaseRepository(engine)
            for case in cases:
                await store.save(case)
            got = await run(store)
        finally:
            await engine.dispose()
    # (all-time open count, open created in the last day, open stock whenever created)
    assert got[None] == (4, 3, 4)
    assert got["exclude"] == (2, 2, 2)
    assert got["only"] == (2, 1, 2)


def _store_population_cases() -> list[Case]:
    """Two open Event activity cases (one created 3 days ago), one picked up, one alert case,
    and one closed while it was Event activity."""
    def at(hours: float) -> str:
        return (datetime.now(timezone.utc) - timedelta(hours=hours)).isoformat()

    return [
        _activity("s1", created_at=at(72)),
        _activity("s2", created_at=at(1)),
        _activity("s3", created_at=at(2), assignee="alice"),
        _activity("s4", origin_role="alert", awaiting_reason="", created_at=at(3)),
        _bulk_cleared("s5"),
    ]


async def test_the_open_stock_leaves_open_event_activity_out(app_state) -> None:
    """Round 19 integration review (X19, DEMO-6): the posture's Open cases stock is the Active
    cases, as the Case Manager's Active scope reads them; the population also carries the open
    Event activity it left out, counted now over the whole store. The fallback count over the
    fetched cases follows the same rule."""
    from app.api.metrics_shared import fetch_case_population, open_event_activity_count
    from app.api.routes_metrics import metrics_posture
    from app.engine.metrics import open_case_count

    cases = _store_population_cases()
    for case in cases:
        await app_state.cases.save(case)
    assert await open_event_activity_count(app_state.cases) == 2
    population = await fetch_case_population(app_state.cases, span_hours=None, limit=1000)
    assert (population.open_now, population.open_event_activity) == (2, 2)
    assert open_case_count(cases) == 2
    body = await metrics_posture(window_hours=24, compare="", state=app_state, _=None)
    assert body["open_now"]["count"] == 2 and body["open_now"]["complete"] is True
    # Store-listed truth: the Active scope with Event activity left out.
    _rows, active = await app_state.cases.list(limit=1, activity="exclude", status="open")
    _rows, picked_and_alert = await app_state.cases.list(limit=1, activity="exclude")
    assert active == 2 and picked_and_alert == 3  # the closed one is not open


async def test_an_uncounted_open_event_activity_is_named_as_the_cause(app_state, monkeypatch) -> None:
    """Round 19 integration review (nit): a store that counts every case but cannot count its
    open Event activity reports the open stock as a lower bound for that reason, not as a store
    that could not count its open cases."""
    from app.api import metrics_shared
    from app.api.routes_metrics import metrics_posture

    for case in _store_population_cases():
        await app_state.cases.save(case)

    async def _cannot(_store, *, now=None):
        return None

    monkeypatch.setattr(metrics_shared, "open_event_activity_count", _cannot)
    metrics_shared.invalidate_case_population_cache()
    body = await metrics_posture(window_hours=24, compare="", state=app_state, _=None)
    assert body["open_now"]["complete"] is False
    assert "could not tell open Event activity apart" in body["open_now"]["reason"]
    assert "could not count its open cases" not in body["open_now"]["reason"]


async def test_the_metrics_payload_names_open_event_activity(app_state) -> None:
    """Round 19 integration review (CON-12): ``GET /api/metrics`` keeps Event activity in
    ``by_status`` and names it, so Metrics > Operational reconciles with the Case Manager."""
    from app.api.routes_metrics import legacy_metrics_payload

    for case in _store_population_cases():
        await app_state.cases.save(case)
    body = await legacy_metrics_payload(app_state, 24)
    assert body["event_activity_open"] == 2
    assert sum(n for s, n in body["by_status"].items() if s not in ("closed", "resolved")) == 4


async def test_the_noise_lane_counts_open_event_activity_now(app_state, monkeypatch) -> None:
    """Round 19 integration review (BE-SEAM-5): the Event activity lane's figure is the store's
    open Event activity now, as Settings and the Case Manager scope count it, not the part of it
    created inside the window (an Event activity case lives for days)."""
    from app.api.routes_metrics import metrics_noise_reduction
    from app.engine import noise_counters as EN

    for case in _store_population_cases():
        await app_state.cases.save(case)
    now = datetime.now(timezone.utc)
    counters = {
        "available": True, "since": (now - timedelta(days=5)).isoformat(),
        "coverage_start": (now - timedelta(days=5)).isoformat(), "incomplete": False,
        "ingested": {**EN.zero_bands(), "low": 100}, "clustered": {**EN.zero_bands(), "low": 10},
        "suppressed": 0, "ignored": 0, "by_source": {},
        "events_ingested": {**EN.zero_bands(), "low": 40}, "events_clustered": {**EN.zero_bands(), "low": 3},
        "routing": {"by_signal": {}, "no_signal": 3}, "role_split": {"from": (now - timedelta(days=5)).isoformat(),
                                                                    "complete": True},
    }

    async def _read_window(*_a, **_k):
        return counters

    monkeypatch.setattr(app_state.noise_counters, "read_window", _read_window)
    body = await metrics_noise_reduction(window_hours=24, state=app_state, _=None)
    assert body["event_lane"]["event_activity_open"] == 2  # s1 was created 3 days ago
    # The pure builder never presents the windowed part as the figure.
    lane = EN.build_noise_reduction(_store_population_cases(), counters, window_hours=24,
                                    generated_at=now.isoformat(), now=now)["event_lane"]
    assert lane["event_activity_open"] is None


async def test_the_open_event_activity_count_is_one_request_on_sql_too() -> None:
    """The SQL store counts open Event activity with its own ``activity`` filter, like the Case
    Manager's scope; a store that cannot filter it reads ``None`` (not counted), never a guess."""
    from app.api.metrics_shared import fetch_case_population, open_event_activity_count
    from app.stores.sql import SqlCaseRepository, build_async_engine, create_all

    engine = build_async_engine("sqlite+aiosqlite:///:memory:")
    try:
        await create_all(engine)
        repo = SqlCaseRepository(engine)
        for case in _store_population_cases():
            await repo.save(case)
        assert await open_event_activity_count(repo) == 2
        population = await fetch_case_population(repo, span_hours=None, limit=1000)
        assert (population.open_now, population.open_event_activity) == (2, 2)
    finally:
        await engine.dispose()

    class _NoActivity:
        async def list(self, *, limit: int = 50, offset: int = 0):
            return [], 0

    assert await open_event_activity_count(_NoActivity()) is None

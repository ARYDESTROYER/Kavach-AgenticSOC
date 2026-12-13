"""Round 19 TRIAL: every telemetry formula (SPEC 4.6) on a hand-built fixture, the
progress and its projection, the needed counts, the percentile contract vector, and the
read counts of the telemetry route (acceptance 5)."""

from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any

import pytest

from app.engine import runbook_trial_stats as S
from app.models import (
    RunbookStep,
    RunbookTrialCounters,
    RunbookTrialLimits,
    RunbookTrialLookupCounts,
    RunbookTrialMeta,
    RunbookTrialSettings,
    RunbookTrialSpendCell,
)

from tests.round19_trial_helpers import (
    CLASSIFIED_FP,
    CLASSIFIED_TP,
    CLOSED_UNLABELLED,
    OPEN,
    REVIEW_PENDING,
    record,
)

NOW = datetime(2026, 12, 13, 12, 0, tzinfo=timezone.utc)
TODAY = "2026-12-13"
T = "trial-0123456789ab"


def _trial(**update: Any) -> RunbookTrialMeta:
    base = RunbookTrialMeta(
        trial_id=T, runbook_id="op-brute", version=5, content_hash="a" * 64,
        started_at="2026-12-01T09:00:00Z", started_by="pat",
        settings=RunbookTrialSettings(target_pairs=100, min_days=14, max_days=90),
    )
    return base.model_copy(update=update)


def _limits() -> RunbookTrialLimits:
    return RunbookTrialLimits(trials_spent_today_usd=0.5, daily_spend_usd=1.0)


def _telemetry(records, labels, trial=None, *, days=None, day_docs=None, definition=None,
               include_cost: bool = True):
    trial = trial or _trial()
    return S.telemetry(
        trial, records, labels, now=NOW, today=TODAY, start_day="2026-12-01",
        days=days or [], days_truncated=False, day_docs=day_docs or {}, definition=definition,
        include_cost=include_cost, limits=_limits(),
    )


# --------------------------------------------------------------------------- #
# Fixture: four classified pairs, one open, one closed unlabelled
# --------------------------------------------------------------------------- #
def _fixture():
    records = [
        # FP: normal leaves for a person, trial closes (trial right, c).
        record(T, 1, normal="person", trial="close", live_confidence=0.55, trial_confidence=0.95,
               live_seconds=20, trial_seconds=70, live_risk=40, trial_risk=40.4),
        # FP: both close.
        record(T, 2, normal="close", trial="close", live_confidence=0.92, trial_confidence=0.93,
               live_seconds=100, trial_seconds=110, live_tools={}, trial_tools={"es_query": 1}),
        # TP: normal escalates, trial closes (normal right, b; a trial-only missed threat).
        record(T, 3, normal="escalate", trial="close", live_confidence=0.75, trial_confidence=0.85,
               live_risk=80, trial_risk=60, live_calls=None, live_tokens=None, no_live_tools=True),
        # TP: both leave for a person.
        record(T, 4, normal="person", trial="person", live_confidence=0.65, trial_confidence=0.62,
               nv="TRUE_POSITIVE", tv="TRUE_POSITIVE"),
        # Open (hidden).
        record(T, 5, normal="person", trial="close"),
        # Closed with no label to come (shown, unlabelled), discordant.
        record(T, 6, normal="close", trial="person", review_id="rev-6"),
    ]
    labels = {
        "case-001": CLASSIFIED_FP, "case-002": CLASSIFIED_FP, "case-003": CLASSIFIED_TP,
        "case-004": CLASSIFIED_TP, "case-005": OPEN, "case-006": CLOSED_UNLABELLED,
    }
    return records, labels


def test_outcomes_two_by_two_and_the_paired_difference() -> None:
    records, labels = _fixture()
    out = _telemetry(records, labels)
    normal, trial = out.normal_outcomes, out.trial_outcomes
    assert (normal.classified, normal.false_positive, normal.threat) == (4, 2, 2)
    assert (normal.closed_false_positive, normal.not_closed_false_positive) == (1, 1)
    assert (normal.closed_threat, normal.not_closed_threat) == (0, 2)
    assert (trial.closed_false_positive, trial.not_closed_false_positive) == (2, 0)
    assert (trial.closed_threat, trial.not_closed_threat) == (1, 1)
    assert normal.right_calls.count == 3 and trial.right_calls.count == 3
    assert trial.missed_threat_rate.count == 1 and trial.missed_threat_rate.of == 2
    assert trial.missed_threat_rate.rate is None  # below 30
    assert normal.extra_work_rate.count == 1 and normal.extra_work_rate.of == 2
    assert out.paired_difference.model_dump() == {"classified": 2, "b": 1, "c": 1, "difference": 0}


def test_matrices_and_verdict_against_decision_count_shown_pairs_only() -> None:
    records, labels = _fixture()
    out = _telemetry(records, labels)
    assert out.matrix_n == 5 and out.matrix_hidden == 1
    cells = {(c.normal, c.trial): c.count for c in out.action_matrix}
    assert len(cells) == 9 and cells[("person", "close")] == 1 and cells[("close", "close")] == 1
    assert cells[("escalate", "close")] == 1 and cells[("close", "person")] == 1 and cells[("person", "person")] == 1
    verdicts = {(c.normal, c.trial): c.count for c in out.verdict_matrix}
    assert len(verdicts) == 16 and verdicts[("NEEDS_HUMAN", "FALSE_POSITIVE")] == 1
    assert out.verdict_decision == {
        "same_verdict_same_decision": 2, "same_verdict_different_decision": 0,
        "different_verdict_same_decision": 0, "different_verdict_different_decision": 3,
    }
    assert out.verdict_decision_hidden == 1


def test_distributions_bins_and_percentiles() -> None:
    assert S._percentile([4, 9, 31, 62], 0.5) == 20.0  # noqa: SLF001 - the contract vector
    assert S._percentile([4, 9, 31, 62], 0.9) == 52.7  # noqa: SLF001
    records, labels = _fixture()
    out = _telemetry(records, labels)
    seconds = next(d for d in out.distributions if d.metric == "seconds")
    assert (seconds.n_normal, seconds.n_trial) == (5, 5)
    assert seconds.p50_normal == 40.0 and seconds.p90_normal is None  # p90 needs 10
    bins = {b.low: (b.normal, b.trial) for b in seconds.bins}
    assert bins[0.0] == (1, 0) and bins[60.0] == (1, 2) and bins[30.0] == (3, 3)
    assert seconds.bins[-1].high is None
    calls = next(d for d in out.distributions if d.metric == "calls")
    assert calls.missing_normal == 1 and calls.n_normal == 4
    steps = next(d for d in out.distributions if d.metric == "tool_steps")
    assert steps.missing_normal == 1  # the record with no live tools recorded
    confidence = next(d for d in out.distributions if d.metric == "confidence")
    assert confidence.bins[-1].high == 1.0
    assert {d.metric for d in _telemetry(records, labels, include_cost=False).distributions} == {
        "seconds", "confidence", "risk_score", "calls", "tokens", "tool_steps"}


def test_calibration_risk_differences_and_tools() -> None:
    records, labels = _fixture()
    out = _telemetry(records, labels)
    bins = {b.low: b for b in out.calibration}
    assert bins[0.5].normal_classified == 1 and bins[0.5].normal_right.count == 0
    assert bins[0.9].trial_classified == 2 and bins[0.9].trial_right.count == 2
    assert out.risk_differs == 1  # 80 against 60 (40 against 40.4 is within 0.5)
    tools = {row.tool: row for row in out.tools}
    assert tools["es_query"].trial_cases.count == 5 and tools["es_query"].trial_calls == 13
    assert tools["enrich"].trial_cases.count == 4
    assert tools["es_query"].normal_cases.of == 4  # one shown record has no live tools recorded
    assert tools["rag_retrieve"].trial_calls == 0


def test_step_use_and_lookups_by_step() -> None:
    from app.models import LookupTemplate

    steps = [
        RunbookStep(id="hosts", phase="triage", kind="lookup", title="Hosts touched",
                    lookup=LookupTemplate(tool="log_stats")),
        RunbookStep(id="previous", phase="triage", kind="lookup", title="Previous cases",
                    lookup=LookupTemplate(tool="related_cases")),
        RunbookStep(id="decide", phase="investigate", kind="check", title="Decide"),
    ]
    definition = SimpleNamespace(steps=steps)
    counters = RunbookTrialCounters(lookup_steps={
        "previous": {"ok": 0, "empty": 2, "partial": 0, "error": 0, "not_applicable": 0},
        "hosts": {"ok": 3, "empty": 0, "partial": 1, "error": 0, "not_applicable": 0},
        "other": {"ok": 1, "empty": 0, "partial": 0, "error": 0, "not_applicable": 0},
    })
    records, labels = _fixture()
    out = _telemetry(records, labels, trial=_trial(counters=counters), definition=definition)
    assert [s.step_id for s in out.step_use] == ["hosts", "previous"]
    assert out.step_use[0].investigator_tool == "es_query" and out.step_use[0].used.count == 5
    assert out.step_use[1].investigator_tool is None and out.step_use[1].used is None
    assert [(row.step_id, row.ok, row.empty) for row in out.lookups] == [
        ("hosts", 3, 0), ("previous", 0, 2), ("other", 1, 0)]


def test_breakdowns_count_attributes_on_all_and_answers_on_shown() -> None:
    records, labels = _fixture()
    out = _telemetry(records, labels)
    (row,) = out.breakdowns["rule"]
    assert (row.paired, row.blinded, row.shown) == (6, 1, 5)
    assert (row.discordant, row.trial_right, row.normal_right, row.unlabelled) == (3, 1, 1, 1)
    assert (row.normal_close, row.trial_close) == (2, 3)
    assert out.rules_total == 1 and out.rules_truncated is False
    assert set(out.breakdowns) == set(S.BREAKDOWN_KEYS)


def test_day_points_with_an_overwritten_ring_slot() -> None:
    records, labels = _fixture()
    records[0] = records[0].model_copy(update={"day": "2026-12-02"})
    docs = {
        "2026-12-01": SimpleNamespace(foreign=False, trials={T: {
            "population": 9, "sampled": 4, "shadows": 3, "identical": 1, "skipped": {"above_rate": 5},
            "cap_reached": True, "snap": {"at": "x", "paired": 5, "b": 1, "c": 0, "reading": "not_enough_evidence"},
        }}),
        "2026-12-02": SimpleNamespace(foreign=True, trials={}),
    }
    out = _telemetry(records, labels, days=["2026-12-01", "2026-12-02"], day_docs=docs)
    first, second = out.days
    assert first.in_ring and first.population == 9 and first.cap_reached is True
    assert first.recorded == 5 and first.blinded == 1 and first.reading == "not_enough_evidence"
    assert (first.reading_paired, first.b, first.c) == (5, 1, 0)
    assert second.in_ring is False and second.population is None and second.recorded == 1


def test_the_funnel_arithmetic_and_not_recorded() -> None:
    records, labels = _fixture()
    pending = record(T, 7, status="pending")
    excluded = record(T, 8, status="timeout", excluded=True, reason="timeout")
    counters = RunbookTrialCounters(population=20, sampled=12, recorded=8, identical=2,
                                    skipped={"above_rate": 6, "cap_trial": 2})
    out = _telemetry([*records, pending, excluded], {**labels}, trial=_trial(counters=counters))
    funnel = {step.key: step for step in out.funnel}
    assert funnel["matched"].count == 20 and funnel["sampled"].of == 20
    assert funnel["sampled"].reasons == {"above_rate": 6, "cap_trial": 2}
    assert funnel["identical"].count == 2 and funnel["recorded"].count == 8
    assert funnel["not_recorded"].count == 2  # 12 - 2 - 8
    assert funnel["left_out"].count == 1 and funnel["left_out"].reasons == {"timeout": 1}
    assert funnel["running"].count == 1 and funnel["paired"].count == 6
    assert funnel["disagreed"].count == 4 and funnel["classified"].count == 2
    assert funnel["classified"].reasons == {"waiting": 1, "unlabelled": 1}


def test_spend_limits_reviews_and_people_resolve() -> None:
    records, labels = _fixture()
    counters = RunbookTrialCounters(
        models={"m-a": RunbookTrialSpendCell(calls=3, tokens=900, cost_usd=0.02),
                "m-b": RunbookTrialSpendCell(calls=1, tokens=100, cost_usd=0.05)},
        roles={"investigator": RunbookTrialSpendCell(calls=4, tokens=1_000, cost_usd=0.07)},
    )
    out = _telemetry(records, {**labels, "case-006": CLOSED_UNLABELLED}, trial=_trial(counters=counters))
    assert out.spend.spend_usd == pytest.approx(0.18)
    assert out.spend.per_paired_usd == pytest.approx(0.03)
    assert out.spend.projected_to_target_usd == pytest.approx(0.03 * 94)
    assert [row.name for row in out.spend.by_model] == ["m-b", "m-a"]
    assert out.limits.trials_spent_today_usd == 0.5
    withheld = _telemetry(records, labels, trial=_trial(counters=counters), include_cost=False)
    assert withheld.spend.spend_usd is None and all(r.cost_usd is None for r in withheld.spend.by_model)
    assert withheld.cost_withheld is True
    # Reviews: one asked, read from its case's review state.
    labels_review = {**labels, "case-006": REVIEW_PENDING}
    reviews = _telemetry(records, labels_review).reviews
    assert (reviews.requested, reviews.pending, reviews.completed) == (1, 1, 0)
    completed = S.CaseLabel(outcome="false_positive", terminal=True, review="completed",
                            review_classification="false_positive")
    reviews = _telemetry(records, {**labels, "case-006": completed}).reviews
    assert reviews.completed == 1 and reviews.classifications["false_positive"] == 1
    assert reviews.normal_right == 1  # the normal arm closed a false positive
    people = _telemetry(records, labels).people_resolve
    assert people.metric == "resolve_seconds" and people.n_normal == 3  # cases 1, 3, 4 went to a person
    assert people.p50_normal == 7_200.0


# --------------------------------------------------------------------------- #
# Progress and the projection
# --------------------------------------------------------------------------- #
def _progress(trial, records, labels, *, records_full: bool = False, today: str = TODAY):
    pairs = [r for r in records if S.kind_of(r) == "paired"]
    disc = S.discordance(pairs, labels)
    test = S.mcnemar_test(disc.b, disc.c, interim=len(pairs) < int(trial.settings.target_pairs))
    return S.progress_of(trial, records, labels, disc, test, now=NOW, today=today, start_day="2026-12-01",
                         records_full=records_full)


def _pairs(n: int, day: str) -> list[Any]:
    return [record(T, 500 + i, normal="person", trial="person", day=day) for i in range(n)]


def test_projection_states() -> None:
    labels: dict[str, Any] = {}
    assert _progress(_trial(phase="ended", ended_at="2026-12-10T00:00:00Z"), [], labels).projection == "ended"
    stopped = _progress(_trial(phase="complete"), [], labels, records_full=True)
    assert stopped.projection == "sampling_stopped" and stopped.sampling_stopped_reason == "record_bound"
    assert _progress(_trial(phase="complete"), [], labels).sampling_stopped_reason == "max_days"
    small = _trial(settings=RunbookTrialSettings(target_pairs=30, min_days=1))
    assert _progress(small, _pairs(30, "2026-12-12"), labels).projection == "reached"
    assert _progress(_trial(), _pairs(5, "2026-12-02"), labels).projection == "no_recent_pairs"
    # 14 paired in the last 7 days (2 a day): 86 remaining, 43 days, 2027-01-25.
    on_track = _progress(_trial(), _pairs(14, "2026-12-12"), labels)
    assert on_track.window_days == 7 and on_track.per_day == 2.0
    assert on_track.projection == "on_track" and on_track.projected_target_day == "2027-01-25"
    assert on_track.min_days_day == "2026-12-15" and on_track.sampling_ends_day == "2027-03-01"
    short = _trial(settings=RunbookTrialSettings(target_pairs=100, min_days=14, max_days=20))
    late = _progress(short, _pairs(7, "2026-12-12"), labels)
    assert late.projection == "after_max_days" and late.projected_paired_at_end == 7 + 8


def test_needed_counts_and_the_smallest_one_sided() -> None:
    assert [S.needed_for_ahead(b, before_target=True) for b in (0, 1, 2)] == [10, 11, 13]
    assert [S.needed_for_ahead(b, before_target=False) for b in (0, 1, 2)] == [6, 8, 10]
    assert S.needed_for_behind(0, alpha=0.01) == 8 and S.needed_for_behind(0, alpha=0.05) == 6
    progress = _progress(_trial(), [], {})
    assert progress.smallest_one_sided == 8 and progress.classified_needed == 10
    small = _trial(settings=RunbookTrialSettings(target_pairs=30, min_days=1))
    assert _progress(small, _pairs(30, "2026-12-12"), {}).smallest_one_sided == 6


# --------------------------------------------------------------------------- #
# Read counts (acceptance 5)
# --------------------------------------------------------------------------- #
def test_the_telemetry_route_reads_each_store_once_and_caches(monkeypatch) -> None:
    from fastapi.testclient import TestClient

    from app.stores.runbook_trials import RunbookTrialStore

    from tests.round19_trial_helpers import backdate, install_bulk, patch_labels, start_trial
    from tests.test_runbook_trial_api import _app

    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        meta = start_trial(client, "acme-reads")
        backdate(client, "acme-reads", meta.trial_id, days=89)
        day = (datetime.now(timezone.utc) - timedelta(days=1)).date().isoformat()
        install_bulk(client, meta.trial_id, [
            record(meta.trial_id, i, day=day, lookups=RunbookTrialLookupCounts(ok=1)) for i in range(2_000)])
        labels = patch_labels(monkeypatch, {f"case-{i:03d}": CLASSIFIED_FP for i in range(2_000)})
        calls: dict[str, int] = {"records": 0, "load_page": 0, "load_day": 0}
        store: RunbookTrialStore = client.app.state.tlsoc.runbook_trials
        for name in calls:
            real = getattr(store, name)

            def counted(*args, __real=real, __name=name, **kwargs):
                calls[__name] += 1
                return __real(*args, **kwargs)

            monkeypatch.setattr(store, name, counted)
        started = time.perf_counter()
        response = client.get("/api/runbooks/acme-reads/trial/telemetry")
        elapsed = time.perf_counter() - started
        assert response.status_code == 200, response.text
        assert response.json()["paired"] == 2_000
        assert calls["records"] == 1 and calls["load_page"] <= 8 and calls["load_day"] <= 90
        assert labels.reads == [2_000]
        before = dict(calls)
        assert client.get("/api/runbooks/acme-reads/trial/telemetry").status_code == 200
        assert calls == before and labels.reads == [2_000]
        print(f"telemetry over 2,000 records: {elapsed * 1000:.0f} ms (measured, not asserted)")


def test_the_telemetry_names_the_operator_zone_its_days_are_in() -> None:
    """The Over time caption prints the zone the day series is in (SPEC 5.2, D24): the
    telemetry carries ``SlaPolicy.timezone``, UTC when unset, with or without a trial."""
    from fastapi.testclient import TestClient

    from tests.round19_trial_helpers import start_trial
    from tests.test_runbook_trial_api import _app

    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        state = client.app.state.tlsoc
        start_trial(client, "acme-zone-utc")
        unset = client.get("/api/runbooks/acme-zone-utc/trial/telemetry")
        assert unset.status_code == 200, unset.text
        assert unset.json()["day_zone"] == "UTC"
        state.prefs.sla.timezone = "America/Los_Angeles"
        start_trial(client, "acme-zone-la")
        response = client.get("/api/runbooks/acme-zone-la/trial/telemetry")
        assert response.status_code == 200, response.text
        assert response.json()["day_zone"] == "America/Los_Angeles"

"""Round 17 runbook trials, part T2: the statistics and the reading
(``engine/runbook_trial_stats.py``).

Table-driven readings (each of the four with its reason), the fixed constants, the
interim and final thresholds, the safety rule (one trial-only missed threat turns the
reading to "Trial behind" at once), labels only from analyst-confirmed outcomes,
waiting versus unlabelled discordant pairs (an expired review never holds the reading),
the People column and the incumbent breakdown, what is shown apart, the blinding, and no
rate below 30.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from app.engine import stats
from app.engine import runbook_trial_stats as S
from app.models import (
    Case,
    FeedbackEntry,
    RunbookTrialIncumbent,
    RunbookTrialLiveArm,
    RunbookTrialLookupCounts,
    RunbookTrialMeta,
    RunbookTrialRecord,
    RunbookTrialSettings,
    RunbookTrialShadowArm,
    StatusHistoryEntry,
)

NOW = datetime(2026, 12, 2, 12, 0, tzinfo=timezone.utc)
FP, TP = S.FALSE_POSITIVE, S.TRUE_POSITIVE
_VERDICT = {"close": "FALSE_POSITIVE", "person": "NEEDS_HUMAN", "escalate": "TRUE_POSITIVE"}


def _trial(days: int = 20, *, target: int = 100, min_days: int = 14) -> RunbookTrialMeta:
    return RunbookTrialMeta(
        trial_id="trial-0123456789ab", runbook_id="op-brute", version=5, content_hash="a" * 64,
        started_at=(NOW - timedelta(days=days)).isoformat(), started_by="pat",
        settings=RunbookTrialSettings(target_pairs=target, min_days=min_days),
    )


_counter = {"n": 0}


def _rec(normal: str = "person", trial: str = "close", *, rule: str = "rule-a",
         incumbent: RunbookTrialIncumbent | None = None, shadow_status: str = "ok",
         consulted: bool | None = True, live_action: str | None = None, excluded: bool = False,
         reason: str | None = None, review_id: str | None = None, cost: float = 0.01,
         seconds: float = 10.0, nv: str | None = None, tv: str | None = None) -> RunbookTrialRecord:
    _counter["n"] += 1
    n = _counter["n"]
    return RunbookTrialRecord(
        record_id=f"rbt-{n:016x}", trial_id="trial-0123456789ab", case_id=f"case-{n}",
        case_number=f"CASE-{n:04d}", sampled_at=(NOW - timedelta(minutes=n)).isoformat(), rule=rule,
        incumbent=incumbent,
        live=RunbookTrialLiveArm(verdict=nv or _VERDICT[normal], action=live_action or normal,
                                 offline_action=normal, cost_usd=cost, seconds=seconds),
        shadow=RunbookTrialShadowArm(status=shadow_status, verdict=tv or _VERDICT[trial], action=trial,
                                     cost_usd=cost * 2, seconds=seconds * 2, runbook_consulted=consulted),
        excluded=excluded, exclusion_reason=reason, review_id=review_id,
    )


def _closed(outcome: str | None) -> S.CaseLabel:
    return S.CaseLabel(outcome=outcome, terminal=True, resolve_seconds=3_600.0)


def _figures(records, labels, trial=None, *, include_cost: bool = True) -> S.TrialFigures:
    return S.figures(trial or _trial(), records, labels, now=NOW, include_cost=include_cost)


def _same(n: int) -> list[RunbookTrialRecord]:
    """Concordant pairs: both arms leave the case for a person."""
    return [_rec("person", "person") for _ in range(n)]


# --------------------------------------------------------------------------- #
# Constants
# --------------------------------------------------------------------------- #
def test_the_fixed_constants() -> None:
    assert (S.MIN_PAIRS, S.MIN_CLASSIFIED_DISAGREEMENTS, S.ALPHA_FINAL, S.ALPHA_INTERIM, S.MAX_WAITING_SHARE) == (
        30, 10, 0.05, 0.01, 0.2)


# --------------------------------------------------------------------------- #
# The readings
# --------------------------------------------------------------------------- #
def test_not_enough_evidence_names_what_is_missing() -> None:
    trial = _trial(days=9)
    records = _same(20) + [_rec("person", "close") for _ in range(6)]
    labels = {r.case_id: _closed(FP) for r in records}
    view = _figures(records, labels, trial).reading
    assert view.reading == "not_enough_evidence"
    codes = {r.code: (r.have, r.need) for r in view.reasons}
    assert codes["min_days"] == (9, 14) and codes["min_pairs"] == (26, 30)
    assert codes["classified_disagreements"] == (6, 10)
    assert view.paired == 26 and view.target_pairs == 100 and view.days_running == 9


def test_one_trial_only_missed_threat_turns_the_reading_behind_at_once() -> None:
    trial = _trial(days=1)
    missed = _rec("person", "close")
    records = [missed, *_same(3)]
    labels = {missed.case_id: _closed(TP)}
    figures = _figures(records, labels, trial)
    assert figures.reading.reading == "trial_behind"
    assert figures.reading.reasons[0].code == "trial_only_missed_threat"
    assert [c.case_id for c in figures.disagreements.trial_only_missed] == [missed.case_id]
    assert figures.trial_only_missed == 1 and figures.with_trial.missed_threats == 1


def test_trial_ahead_needs_c_over_b_below_the_interim_threshold() -> None:
    records = _same(28) + [_rec("person", "close") for _ in range(12)]
    labels = {r.case_id: _closed(FP) for r in records}
    figures = _figures(records, labels)
    assert (figures.test.b, figures.test.c) == (0, 12) and figures.test.interim and figures.test.alpha == 0.01
    assert figures.test.p_exact == pytest.approx(stats.mcnemar_exact(0, 12), abs=1e-6) and figures.test.significant
    assert figures.reading.reading == "trial_ahead"
    assert figures.reading.reasons[0].code == "trial_right_more_often"
    assert figures.disagreements.work_off_people == 12 and figures.disagreements.work_off_people_false_positive == 12


def test_trial_behind_when_the_normal_path_is_right_more_often() -> None:
    records = _same(28) + [_rec("close", "person") for _ in range(12)]
    labels = {r.case_id: _closed(FP) for r in records}
    figures = _figures(records, labels)
    assert (figures.test.b, figures.test.c) == (12, 0)
    assert figures.reading.reading == "trial_behind" and figures.reading.reasons[0].code == "normal_right_more_often"
    assert figures.disagreements.trial_only_missed == []


def test_no_clear_difference_when_both_paths_are_right_as_often() -> None:
    records = _same(28) + [_rec("person", "close") for _ in range(6)] + [_rec("close", "person") for _ in range(6)]
    labels = {r.case_id: _closed(FP) for r in records}
    figures = _figures(records, labels)
    assert (figures.test.b, figures.test.c) == (6, 6) and figures.test.p_exact == 1.0
    assert figures.reading.reading == "no_clear_difference"
    assert figures.reading.reasons[0].code == "no_significant_difference"


def test_at_target_with_few_changes_reads_no_clear_difference_not_waiting_forever() -> None:
    trial = _trial(target=30)
    records = _same(28) + [_rec("person", "close") for _ in range(3)]
    labels = {r.case_id: _closed(FP) for r in records}
    view = _figures(records, labels, trial).reading
    assert view.reading == "no_clear_difference" and view.reasons[0].code == "changed_few_cases"
    assert (view.reasons[0].have, view.reasons[0].need) == (3, 31)


def test_the_stricter_interim_threshold_until_the_target() -> None:
    """b=2, c=10: p is about 0.039, below the final 0.05 and above the interim 0.01."""
    discordant = [_rec("person", "close") for _ in range(10)] + [_rec("close", "person") for _ in range(2)]
    records = _same(28) + discordant
    labels = {r.case_id: _closed(FP) for r in records}
    assert stats.mcnemar_exact(2, 10) == pytest.approx(158 / 4096)
    interim = _figures(records, labels, _trial(target=100))
    assert interim.test.interim and not interim.test.significant
    assert interim.reading.reading == "no_clear_difference"
    final = _figures(records, labels, _trial(target=30))
    assert not final.test.interim and final.test.alpha == 0.05 and final.test.significant
    assert final.reading.reading == "trial_ahead"


def test_waiting_pairs_hold_the_reading_but_unlabelled_ones_never_do() -> None:
    """Critique 8: a discordant pair whose case is closed with no classification and no
    pending review (its review request expired) is unlabelled, not waiting."""
    classified = [_rec("person", "close") for _ in range(10)]
    pending = [_rec("person", "close") for _ in range(5)]
    records = _same(28) + classified + pending
    labels = {r.case_id: _closed(FP) for r in _same(0) + classified}
    labels.update({r.case_id: S.CaseLabel(outcome=None, terminal=False) for r in pending})
    view = _figures(records, labels).reading
    assert view.reading == "not_enough_evidence"
    assert {r.code for r in view.reasons} == {"waiting_for_classification"}
    # The same five, now closed with no label and their reviews expired.
    labels.update({r.case_id: S.CaseLabel(outcome=None, terminal=True, review="expired") for r in pending})
    figures = _figures(records, labels)
    assert figures.disagreements.waiting == 0 and figures.disagreements.unlabelled == 5
    assert figures.reading.reading == "trial_ahead"
    # A closed case whose review is still pending can still be labelled: it waits.
    labels.update({r.case_id: S.CaseLabel(outcome=None, terminal=True, review="pending") for r in pending})
    assert _figures(records, labels).disagreements.waiting == 5


# --------------------------------------------------------------------------- #
# Labels: only analyst-confirmed outcomes
# --------------------------------------------------------------------------- #
def _case(**kw) -> Case:
    created = (NOW - timedelta(hours=3)).isoformat()
    base = dict(case_id="case-x", case_number="CASE-0042", cluster_signature="sig", source_surface="automated_scan",
                entity={"type": "ip", "value": "198.51.100.7"},
                status="closed", created_at=created, verdict="FALSE_POSITIVE",
                status_history=[StatusHistoryEntry(from_status="new", to_status="open", at=created),
                                StatusHistoryEntry(from_status="open", to_status="closed",
                                                   at=(NOW - timedelta(hours=1)).isoformat())])
    base.update(kw)
    return Case(**base)


def test_labels_come_only_from_analyst_confirmed_outcomes() -> None:
    # A model-derived disposition labels nothing.
    assert S.label_from_case(_case(disposition="false_positive", decision_by="agent")).outcome is None
    # Graded feedback labels.
    graded = _case(feedback=[FeedbackEntry(actual_outcome="true_positive")])
    label = S.label_from_case(graded)
    assert label.outcome == TP and label.terminal and label.resolve_seconds == pytest.approx(7_200.0)
    assert label.case_number == "CASE-0042"
    # An "unsure" review grade (no binary outcome) labels nothing; a review grade does.
    assert S.label_from_case(_case(feedback=[FeedbackEntry(actual_outcome="unknown", origin="auto_close_review")])).outcome is None
    review = _case(feedback=[FeedbackEntry(actual_outcome="false_positive", origin="auto_close_review")])
    assert S.label_from_case(review, review="completed").outcome == FP
    open_case = _case(status="open", status_history=[])
    assert not S.label_from_case(open_case).terminal and S.label_from_case(open_case).resolve_seconds is None


# --------------------------------------------------------------------------- #
# The arms, the People column and the incumbents
# --------------------------------------------------------------------------- #
def test_arm_figures_and_no_rate_below_thirty() -> None:
    records = _same(20) + [_rec("person", "close") for _ in range(5)]
    labels = {r.case_id: _closed(FP) for r in records}
    figures = _figures(records, labels)
    assert figures.normal.left_for_person.count == 25 and figures.normal.left_for_person.rate is None
    assert figures.with_trial.would_close.count == 5 and figures.with_trial.would_close.of == 25
    assert figures.with_trial.would_close.interval is None
    records = _same(25) + [_rec("person", "close") for _ in range(15)]
    labels = {r.case_id: _closed(FP) for r in records}
    figures = _figures(records, labels)
    share = figures.with_trial.would_close
    low, high = stats.wilson_interval(15, 40)
    assert share.rate == pytest.approx(0.375) and share.interval == [round(low, 4), round(high, 4)]
    # Agreement with people: the trial said FALSE_POSITIVE on 15 false positives; the
    # normal arm said "needs a person" on all 40 (no call).
    assert figures.with_trial.agreed_with_people.count == 15 and figures.normal.made_no_call == 40
    # Every case was a false positive: closing was right, leaving it for a person was not.
    assert figures.with_trial.right_calls.count == 15 and figures.normal.right_calls.count == 0


def test_the_people_column_is_a_comparison_not_a_cause() -> None:
    sent = [_rec("person", "close") for _ in range(4)] + [_rec("escalate", "escalate") for _ in range(2)]
    closed_by_ai = [_rec("close", "close") for _ in range(3)]
    labels = {r.case_id: _closed(FP) for r in sent[:4]}
    labels.update({r.case_id: _closed(TP) for r in sent[4:]})
    labels.update({r.case_id: _closed(FP) for r in closed_by_ai})
    people = _figures(sent + closed_by_ai, labels).people
    assert people.cases == 6 and people.classified == 6 and (people.false_positive, people.threat) == (4, 2)
    assert people.resolved == 6 and people.median_resolve_seconds == 3_600.0
    assert people.trial_matched.count == 6 and people.normal_matched.count == 2
    assert people.trial_matched.rate is None  # below 30
    assert people.note == "comparison, not cause"


def test_the_comparison_is_broken_down_by_incumbent() -> None:
    earlier = RunbookTrialIncumbent(runbook_id="op-brute", version=4, status="matched")
    other = RunbookTrialIncumbent(runbook_id="op-other", version=2, status="matched")
    fallback = RunbookTrialIncumbent(runbook_id="generic", version=1, status="fallback")
    records = ([_rec(incumbent=earlier) for _ in range(3)] + [_rec(incumbent=other) for _ in range(2)]
               + [_rec(incumbent=None), _rec(incumbent=fallback)])
    labels = {r.case_id: _closed(FP) for r in records}
    rows = {(row.kind, row.runbook_id, row.version): row for row in _figures(records, labels).incumbents}
    assert rows[("earlier_version", "op-brute", 4)].paired == 3
    assert rows[("other_runbook", "op-other", 2)].paired == 2
    assert rows[("none", None, None)].paired == 2 and rows[("none", None, None)].trial_right == 2


def test_per_rule_rows_top_ten_by_paired() -> None:
    records = []
    for i in range(12):
        records += [_rec(rule=f"rule-{i:02d}") for _ in range(i + 1)]
    rows = _figures(records, {}).per_rule
    assert len(rows) == 10 and rows[0].rule == "rule-11" and rows[0].paired == 12


# --------------------------------------------------------------------------- #
# What is shown apart, exclusions and cost
# --------------------------------------------------------------------------- #
def test_identical_not_consulted_pending_and_exclusions_are_shown_apart() -> None:
    records = [
        _rec(shadow_status="identical", consulted=None),
        _rec(consulted=False),
        _rec(shadow_status="pending"),
        _rec(excluded=True, reason="lost_on_restart"),
        _rec(shadow_status="kill_switch"),
        _rec(live_action="close"),                 # live closed, its projection says person
        _rec("person", "person"),
    ]
    figures = _figures(records, {})
    sep = figures.separate
    assert (sep.identical_by_construction, sep.not_consulted, sep.pending) == (1, 1, 1)
    assert sep.excluded == {"kill_switch": 1, "lost_on_restart": 1, "policy_drift": 1}
    assert figures.disagreements.paired == 1


def test_lookup_counts_and_cost_withheld() -> None:
    a = _rec()
    a.lookups = RunbookTrialLookupCounts(ok=2, empty=1)
    b = _rec()
    b.lookups = RunbookTrialLookupCounts(error=1)
    figures = _figures([a, b, _rec()], {}, include_cost=False)
    assert (figures.lookups.records, figures.lookups.ok, figures.lookups.empty, figures.lookups.error) == (2, 2, 1, 1)
    assert figures.spend_usd is None and figures.normal.median_cost_usd is None
    assert figures.with_trial.median_seconds == 20.0
    with_cost = _figures([a, b], {}, include_cost=True)
    assert with_cost.spend_usd == pytest.approx(0.04) and with_cost.with_trial.median_cost_usd == pytest.approx(0.02)


# --------------------------------------------------------------------------- #
# Blinding
# --------------------------------------------------------------------------- #
def test_an_open_unlabelled_case_hides_both_arms_from_every_viewer() -> None:
    record = _rec("person", "close", review_id="acr-1")
    for label in (None, S.CaseLabel(outcome=None, terminal=False)):
        view = S.blind(record, label, runbook_id="op-brute", include_cost=True)
        assert view.normal.hidden == view.with_trial.hidden == "until_closed"
        assert view.normal.verdict is None and view.with_trial.action is None and view.with_trial.cost_usd is None
        # Whether a review was asked is withheld too: it would say why the case was picked.
        assert view.review_requested is None
    # Closed, unclassified, its review still pending: a label can still arrive, so the
    # record stays blinded (review finding).
    pending = S.blind(record, S.CaseLabel(outcome=None, terminal=True, review="pending"),
                      runbook_id="op-brute", include_cost=True)
    assert pending.normal.hidden == pending.with_trial.hidden == "until_closed"
    assert pending.review_requested is None
    expired = S.blind(record, S.CaseLabel(outcome=None, terminal=True, review="expired"),
                      runbook_id="op-brute", include_cost=True)
    assert expired.with_trial.hidden is None and expired.review_requested is True
    closed = S.blind(record, _closed(FP), runbook_id="op-brute", include_cost=False)
    assert closed.normal.hidden is None and closed.with_trial.action == "close" and closed.people == FP
    assert closed.with_trial.cost_usd is None  # no cost:view
    labelled_open = S.blind(record, S.CaseLabel(outcome=TP, terminal=False), runbook_id="op-brute", include_cost=True)
    assert labelled_open.normal.hidden is None and labelled_open.with_trial.cost_usd == pytest.approx(0.02)


def test_records_of_another_trial_are_ignored() -> None:
    stray = _rec()
    stray.trial_id = "trial-ffffffffffff"
    assert _figures([stray, _rec()], {}).disagreements.paired == 1


# --------------------------------------------------------------------------- #
# Review finding F2: an unreadable review ledger is never read as "no review"
# --------------------------------------------------------------------------- #
def test_an_unknown_review_state_keeps_a_closed_case_blinded_and_waiting() -> None:
    """When the auto-close review ledger could not be read, a closed case with no
    classification may still have a review pending: it stays blinded and is counted as
    waiting, never unlabelled, and the labels say they are incomplete."""
    record = _rec("person", "close", review_id="acr-9")
    unknown = S.CaseLabel(outcome=None, terminal=True, review=S.REVIEW_UNKNOWN)
    assert unknown.can_still_be_labelled and S.blinded(unknown)
    view = S.blind(record, unknown, runbook_id="op-brute", include_cost=True)
    assert view.normal.hidden == view.with_trial.hidden == "until_closed"
    assert view.review_requested is None
    disc = S.discordance([record], {record.case_id: unknown})
    assert (disc.waiting, disc.unlabelled) == (1, 0)
    assert S.labels_complete({record.case_id: _closed(FP)})
    assert not S.labels_complete({record.case_id: unknown})
    # A classified case reads as classified whatever the ledger said.
    classified = S.CaseLabel(outcome=FP, terminal=True, review=S.REVIEW_UNKNOWN)
    assert not S.blinded(classified)

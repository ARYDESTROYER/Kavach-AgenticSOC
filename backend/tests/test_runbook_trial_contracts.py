"""Round 17 runbook trials, part T1: the contracts.

* ``RunbookState`` gains ``trial`` on the wire, in the list filter and in the catalog's
  state filter; the library document never stores it (a rollback reads it unchanged).
* ``runbooks.trial`` settings: defaults (opt-in per version, inside the daily budget),
  the repair on load and the strict 422 on a settings write.
* The two McNemar functions moved to ``engine/stats.py`` unchanged; replay re-exports
  them, so a replay result is byte-identical.
* The audit catalog names the trial actions and the ``runbook_trial`` actor (an agent,
  so Team activity never counts it); a failed stop reads ``runbook.trial_stop_failed``.
* A trial's spend row is withheld from a viewer without ``cost:view`` on every read
  path (the spend is in the summary text, never ``tool_input``).
* The auto-close review ledger learns a reason: trial requests never use up the random
  sample's caps, never move its figures, and write the same blind audit row.
* None of the new pure modules imports the decision core.
"""

from __future__ import annotations

import ast
from datetime import timedelta
from pathlib import Path
from typing import Any, get_args

import pytest
from fastapi import HTTPException

from app.api import cost_text
from app.api.routes import _reject_out_of_range_runbooks
from app.audit import events
from app.audit.write import failure_action
from app.config import RUNBOOK_TRIAL_BOUNDS, Preferences, RunbookConfig, RunbookTrialConfig
from app.constants import (
    REVIEW_REASON_RANDOM,
    REVIEW_REASON_RUNBOOK_TRIAL,
    RUNBOOK_TRIAL_ACTOR,
    RUNBOOK_TRIAL_LEDGER_SURFACE,
    RUNBOOK_TRIALS_NS,
)
from app.engine import auto_close_review as acr
from app.engine import stats
from app.engine.replay import scoring
from app.engine.runbook_catalog import _matches_state, _visible_state
from app.engine.runbook_trial import trial_shadow_summary
from app.models import (
    RunbookDetail,
    RunbookPublishBody,
    RunbookState,
    RunbookSummary,
    RunbookTrialStartBody,
    RunbookTrialStopBody,
    RunbookTrialSummary,
)
from app.stores.auto_close_review import AutoCloseReviewStore, ReviewEntry, ReviewLedger
from tests.test_round15_wp5_auto_close_review import (
    NOW,
    _Audit,
    _agent_closed,
    _Bus,
    _cfg,
    _high_id,
    _low_ids,
    _prefs,
    _sampler,
    _KV,
)

APP = Path(__file__).resolve().parents[1] / "app"


# --------------------------------------------------------------------------- #
# The trial state
# --------------------------------------------------------------------------- #
def test_runbook_state_gains_trial_on_the_wire_and_in_both_filters() -> None:
    assert get_args(RunbookState) == ("draft", "in_review", "trial", "published", "retired")
    trial = RunbookSummary(id="a", origin="operator", state="trial", in_review_version=2,
                           trial=RunbookTrialSummary(version=2))
    published = RunbookSummary(id="b", origin="operator", state="published", live_version=4,
                               trial=RunbookTrialSummary(version=5))
    plain = RunbookSummary(id="c", origin="operator", state="in_review", in_review_version=1)
    ended = RunbookSummary(id="d", origin="operator", state="in_review", in_review_version=1,
                           trial=RunbookTrialSummary(version=1, phase="ended"))
    assert [s.id for s in (trial, published, plain, ended) if _matches_state(s, "trial")] == ["a", "b"]
    assert _matches_state(published, "published") and not _matches_state(plain, "trial")


def test_the_visible_state_reads_trial_only_without_a_live_version() -> None:
    assert _visible_state(live=None, retired=False, in_review=3, draft=None, trial=True) == "trial"
    assert _visible_state(live=2, retired=False, in_review=3, draft=None, trial=True) == "published"
    assert _visible_state(live=None, retired=False, in_review=3, draft=None) == "in_review"
    # A draft alone (no in-review version) never reads as a trial.
    assert _visible_state(live=None, retired=False, in_review=None, draft=1, trial=True) == "draft"


def test_the_list_route_accepts_state_trial() -> None:
    import inspect

    from app.api import routes_runbooks

    source = inspect.getsource(routes_runbooks)
    assert 'Literal["draft", "in_review", "trial", "published", "retired"]' in source


def test_the_library_version_state_never_stores_trial() -> None:
    """D2: the version stays ``in_review``; a document written by this build reads in
    an earlier one (whose ``RunbookVersionState`` has no ``trial``)."""
    from app.models import RunbookVersionState

    assert "trial" not in get_args(RunbookVersionState)


def test_the_detail_carries_the_trial_and_the_eligibility_additively() -> None:
    detail = RunbookDetail(summary=RunbookSummary(id="a", origin="operator", state="in_review"))
    assert detail.trial is None and detail.trial_eligibility is None
    assert RunbookSummary(id="a", origin="operator", state="draft").trial is None


def test_the_request_bodies() -> None:
    body = RunbookPublishBody(version=2, expected_revision=3, trial_override_reason="Urgent fix")
    assert body.trial_override_reason == "Urgent fix"
    assert RunbookPublishBody(version=2, expected_revision=3).trial_override_reason is None
    with pytest.raises(ValueError):
        RunbookPublishBody(version=2, expected_revision=3, trial_override_reason="x" * 5_001)
    start = RunbookTrialStartBody(version=2, content_hash="a" * 64, expected_revision=1)
    assert start.target_pairs is None and start.min_days is None
    for bad in ({"target_pairs": 29}, {"target_pairs": 2_001}, {"min_days": 0}, {"min_days": 91}, {"extra": 1}):
        with pytest.raises(ValueError):
            RunbookTrialStartBody(version=2, content_hash="a" * 64, expected_revision=1, **bad)
    with pytest.raises(ValueError):
        RunbookTrialStopBody(reason="")
    assert RunbookTrialStopBody(reason="r" * 5_000).reason


# --------------------------------------------------------------------------- #
# Settings
# --------------------------------------------------------------------------- #
def test_trial_settings_defaults_are_opt_in_and_inside_the_budget() -> None:
    cfg = Preferences().runbooks.trial
    assert cfg.enabled is True  # nothing runs until a publisher starts a trial
    assert cfg.sample_rate is None and cfg.max_cases_per_trial_per_day == 20
    assert cfg.max_shadow_runs_per_day == 100 and cfg.daily_spend_usd == 1.0
    assert cfg.budget_headroom == 0.8 and cfg.max_active_trials == 5
    assert (cfg.target_pairs_default, cfg.min_days_default, cfg.max_days) == (100, 14, 90)
    assert cfg.lookup_dry_run and cfg.disagreement_review and cfg.max_disagreement_reviews_per_day == 5
    assert cfg.require_trial_before_publish is False


def test_the_bounds_table_matches_the_field_constraints() -> None:
    for name, (lo, hi, _integer) in RUNBOOK_TRIAL_BOUNDS.items():
        metadata = RunbookTrialConfig.model_fields[name].metadata
        ge = next(m.ge for m in metadata if hasattr(m, "ge"))
        le = next(m.le for m in metadata if hasattr(m, "le"))
        assert (ge, le) == (lo, hi), name


def test_a_stored_trial_block_is_repaired_never_rejected() -> None:
    cfg = RunbookConfig.model_validate({"trial": {
        "budget_headroom": 5, "sample_rate": 0, "enabled": "off", "max_days": "x",
        "max_active_trials": True, "daily_spend_usd": -3,
    }}).trial
    assert cfg.budget_headroom == 0.9 and cfg.sample_rate == 0.0005 and cfg.enabled is False
    assert cfg.max_days == 90 and cfg.max_active_trials == 5 and cfg.daily_spend_usd == 0.01
    assert RunbookConfig.model_validate({"trial": "nonsense"}).trial == RunbookTrialConfig()
    assert RunbookConfig.model_validate({"trial": {"sample_rate": None}}).trial.sample_rate is None
    # A whole stored Preferences document with a broken trial block keeps everything else.
    prefs = Preferences.model_validate({"runbooks": {"trial": {"max_days": 1}, "fallback": False}})
    assert prefs.runbooks.trial.max_days == 7 and prefs.runbooks.fallback is False


def test_a_runbooks_block_naming_trial_is_current_vocabulary() -> None:
    """A block that names ``trial`` is stamped, never remapped from the retired keys."""
    prefs = Preferences.model_validate({"runbooks": {"enabled": False, "trial": {"enabled": False}}})
    assert prefs.runbooks.enabled is False and prefs.runbooks.trial.enabled is False


@pytest.mark.parametrize("trial", [
    {"budget_headroom": 0.95}, {"sample_rate": 0}, {"sample_rate": 1.5}, {"max_days": 3},
    {"max_active_trials": 2.5}, {"enabled": "yes"}, {"daily_spend_usd": "1"}, "on",
])
def test_a_settings_write_out_of_range_answers_422(trial: Any) -> None:
    with pytest.raises(HTTPException) as caught:
        _reject_out_of_range_runbooks({"runbooks": {"trial": trial}})
    assert caught.value.status_code == 422
    assert "runbooks.trial" in str(caught.value.detail)


def test_a_settings_write_in_range_passes() -> None:
    _reject_out_of_range_runbooks({"runbooks": {"trial": {
        "sample_rate": None, "budget_headroom": 0.5, "max_days": 30, "enabled": False,
        "daily_spend_usd": 2.5, "max_disagreement_reviews_per_day": 0,
    }}})
    _reject_out_of_range_runbooks({"runbooks": {"trial": {"sample_rate": 0.0005}}})


# --------------------------------------------------------------------------- #
# McNemar moved to engine/stats.py
# --------------------------------------------------------------------------- #
def test_mcnemar_lives_in_stats_and_replay_re_exports_the_same_functions() -> None:
    assert scoring.mcnemar_exact is stats.mcnemar_exact
    assert scoring.mcnemar_chi2_corrected is stats.mcnemar_chi2_corrected
    assert stats.mcnemar_exact(5, 0) == pytest.approx(0.0625)
    assert stats.mcnemar_exact(0, 0) == 1.0
    assert stats.mcnemar_exact(10, 10) == 1.0
    assert stats.mcnemar_chi2_corrected(0, 0) is None
    assert stats.mcnemar_chi2_corrected(5, 0) == pytest.approx(16 / 5)


# --------------------------------------------------------------------------- #
# Audit catalog
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize(("action", "category", "label"), [
    ("runbook.trial_started", "config", "Runbook trial started"),
    ("runbook.trial_start_failed", "config", "Runbook trial start failed"),
    ("runbook.trial_stopped", "config", "Runbook trial stopped"),
    ("runbook.trial_stop_failed", "config", "Runbook trial stop failed"),
    ("runbook.trial_shadow_run", "agent", "Runbook trial investigation"),
    ("runbook.trial_shadow_step", "agent", "Runbook trial investigation step"),
])
def test_the_trial_actions_have_exact_entries(action: str, category: str, label: str) -> None:
    assert events.classify({"action": action}) == events.EventInfo(category, label)


def test_the_failure_rows_of_the_trial_writes() -> None:
    assert failure_action("runbook.trial_started") == "runbook.trial_start_failed"
    assert failure_action("runbook.trial_stopped") == "runbook.trial_stop_failed"


def test_the_trial_actor_is_an_agent_never_a_person() -> None:
    assert RUNBOOK_TRIAL_ACTOR == "runbook_trial"
    assert RUNBOOK_TRIAL_ACTOR in events.TABLE.agent_actors
    assert events.derive_actor_type({"actor": RUNBOOK_TRIAL_ACTOR, "action": "runbook.trial_shadow_run"})[0] == "agent"
    assert events.derive_actor_type({"actor": RUNBOOK_TRIAL_ACTOR, "action": "case.commented"})[0] == "agent"


def test_the_trial_namespace_and_surface_names() -> None:
    assert RUNBOOK_TRIALS_NS == "runbook_trials"
    assert RUNBOOK_TRIAL_LEDGER_SURFACE == "runbook_trial"
    from app.llm.gateway import BUDGET_EXEMPT_SURFACES

    assert RUNBOOK_TRIAL_LEDGER_SURFACE not in BUDGET_EXEMPT_SURFACES  # inside the budget


# --------------------------------------------------------------------------- #
# Cost withheld on the trial's spend row
# --------------------------------------------------------------------------- #
def test_the_trial_spend_row_is_withheld_without_cost_view() -> None:
    text = trial_shadow_summary(record_id="rbt-0123456789abcdef", outcome="recorded", calls=3,
                                tokens=1200, cost_usd=0.001234)
    assert text.startswith(cost_text.RUNBOOK_TRIAL_SPEND_LEAD)
    assert "cost=0.001234" in text and "verdict" not in text.lower()
    for action_type in ("invoke_agent", "automation", "job", ""):
        withheld = cost_text.withhold_row_cost_text(action_type, text)
        assert "0.001234" not in withheld and "cost=hidden" in withheld
        assert "calls=3" in withheld and "rbt-0123456789abcdef" in withheld
    # Another row's evidence that merely holds a cost figure is never rewritten.
    assert cost_text.withhold_row_cost_text("collab", "price cost=1.5") == "price cost=1.5"


# --------------------------------------------------------------------------- #
# The auto-close review learns a reason (blind trial requests)
# --------------------------------------------------------------------------- #
def _trial_entry(cid: str, day: str = "2026-11-23") -> ReviewEntry:
    return ReviewEntry(review_id=f"acr-{cid}", case_id=cid, rule="rule-a", sampled_at=NOW.isoformat(),
                       day=day, reason=REVIEW_REASON_RUNBOOK_TRIAL)


def test_an_entry_without_a_reason_reads_random_and_an_unknown_reason_too() -> None:
    assert ReviewEntry.from_doc({"review_id": "r", "case_id": "c"}).reason == REVIEW_REASON_RANDOM
    assert ReviewEntry.from_doc({"review_id": "r", "case_id": "c", "reason": "x"}).reason == REVIEW_REASON_RANDOM
    entry = ReviewEntry.from_doc({"review_id": "r", "case_id": "c", "reason": "runbook_trial"})
    assert entry is not None and entry.reason == REVIEW_REASON_RUNBOOK_TRIAL and not entry.is_random


def test_trial_requests_are_counted_apart_and_never_use_up_the_random_caps() -> None:
    ledger = ReviewLedger()
    for i in range(4):
        ledger.add(_trial_entry(f"t{i}"), now=NOW, expiry_days=7)
    assert ledger.day_count("2026-11-23") == 0 and ledger.rule_count("2026-11-23", "rule-a") == 0
    assert ledger.trial_day_count("2026-11-23") == 4
    low = _low_ids(1)[0]
    decision = acr.select_for_review(ledger, _agent_closed(low), _cfg(daily_cap=1, per_rule_daily_cap=1),
                                     now=NOW, tz="UTC")
    assert decision.selected  # the random sample still has its whole cap
    # The trial count survives the stored form.
    again = ReviewLedger.from_doc({**ledger.to_doc(), "_rev": 3})
    assert again.trial_day_count("2026-11-23") == 4 and again.day_count("2026-11-23") == 0


def test_the_trials_own_cap_and_once_per_case() -> None:
    ledger = ReviewLedger()
    first = acr.select_for_trial_review(ledger, _agent_closed("c1"), cap=2, now=NOW, tz="UTC")
    assert first.selected and first.reason == "selected"
    ledger.add(_trial_entry("c1"), now=NOW, expiry_days=7)
    assert acr.select_for_trial_review(ledger, _agent_closed("c1"), cap=2, now=NOW, tz="UTC").reason == "already_sampled"
    ledger.add(_trial_entry("c2"), now=NOW, expiry_days=7)
    assert acr.select_for_trial_review(ledger, _agent_closed("c3"), cap=2, now=NOW, tz="UTC").reason == "trial_cap"
    assert acr.select_for_trial_review(ReviewLedger(), _agent_closed("c4"), cap=0, now=NOW, tz="UTC").reason == "disabled"
    escalated = _agent_closed("c5").model_copy(update={"decision_by": "analyst"})
    assert acr.select_for_trial_review(ReviewLedger(), escalated, cap=2, now=NOW, tz="UTC").reason == "not_eligible"


def test_review_metrics_and_summary_count_only_random_entries() -> None:
    ledger = ReviewLedger()
    random_entry = acr.new_entry(_agent_closed("r1"), acr.select_for_review(
        ledger, _agent_closed("r1"), _cfg(sample_rate=1.0), now=NOW, tz="UTC", score=0.0), NOW)
    ledger.add(random_entry, now=NOW, expiry_days=7)
    trial = _trial_entry("t1")
    trial.state, trial.classification, trial.agrees, trial.ai_verdict = "completed", "true_positive", False, "FALSE_POSITIVE"
    trial.completed_at = (NOW + timedelta(hours=1)).isoformat()
    ledger.add(trial, now=NOW, expiry_days=7)
    ledger.add(_trial_entry("t2"), now=NOW, expiry_days=7)
    metrics = acr.review_metrics(ledger, _cfg(), start=None, end=NOW + timedelta(days=1), now=NOW, tz="UTC")
    assert metrics["sampled"] == 1 and metrics["reviewed"] == 0 and metrics["pending"] == 1
    assert metrics["missed_threats"]["count"] == 0  # the trial's threat is not the sample's
    assert metrics["agreement"]["reviews"] == 0
    assert [row["rule"] for row in metrics["by_rule"]] == ["rule-a"] and metrics["by_rule"][0]["sampled"] == 1
    assert metrics["trial_requested"] == {"count": 2, "reviewed": 1, "pending": 1}
    summary = acr.review_summary(ledger, _cfg(), now=NOW, tz="UTC", open_disagreements=0)
    assert summary["sampled_today"] == 1 and summary["pending"] == 2 and summary["trial_requested"] == 1


def test_the_review_routes_show_trial_requests_on_metrics_only() -> None:
    """Round 17 part 3: the metrics response carries the trial-requested count and how many
    were reviewed (the Effectiveness module says they are not counted); the summary a reviewer
    sees never does, so a reviewer cannot tell a trial request from a random pick."""
    from app.api.routes_auto_close_review import AutoCloseReviewMetrics, AutoCloseReviewSummary

    ledger = ReviewLedger()
    trial = _trial_entry("t1")
    trial.state, trial.classification, trial.agrees, trial.ai_verdict = "completed", "true_positive", False, "FALSE_POSITIVE"
    trial.completed_at = (NOW + timedelta(hours=1)).isoformat()
    ledger.add(trial, now=NOW, expiry_days=7)
    ledger.add(_trial_entry("t2"), now=NOW, expiry_days=7)
    metrics = acr.review_metrics(ledger, _cfg(), start=None, end=NOW + timedelta(days=1), now=NOW, tz="UTC")
    route_fields = {
        "window": {"token": "now-30d", "label": "last 30 days", "tz": "UTC", "start": None, "end": NOW.isoformat()},
        "enabled": True, "sample_rate": 0.05, "daily_cap": 10, "per_rule_daily_cap": 3, "expiry_days": 7,
        "statement": acr.AGREEMENT_STATEMENT, "generated_at": NOW.isoformat(),
    }
    wire = AutoCloseReviewMetrics.model_validate({**route_fields, **metrics}).model_dump(mode="json")
    assert wire["trial_requested"] == {"count": 2, "reviewed": 1}
    summary = acr.review_summary(ledger, _cfg(), now=NOW, tz="UTC", open_disagreements=0)
    assert "trial_requested" not in AutoCloseReviewSummary.model_validate(summary).model_dump(mode="json")


async def test_a_trial_request_writes_the_same_blind_row_as_a_random_pick() -> None:
    store, audit, bus = AutoCloseReviewStore(_KV()), _Audit(), _Bus()
    random_case = _agent_closed(_low_ids(1)[0], number="CASE-0001")
    assert await _sampler(store, audit, bus)(random_case, _prefs()) is True
    trial_case = _agent_closed(_high_id(), number="CASE-0002")
    review_id = await acr.request_trial_review(store=store, audit=audit, bus=bus, case=trial_case,
                                               prefs=_prefs(), cap=5, now=NOW)
    assert review_id is not None
    random_row, trial_row = audit.rows
    for key in ("action", "actor", "actor_type", "action_type", "surface", "outcome", "changes"):
        assert random_row[key] == trial_row[key], key
    assert set(random_row["tool_input"]) == set(trial_row["tool_input"])
    for row in (random_row, trial_row):
        assert set(row["tool_input"]) == {"review_id", "sample_rate", "day", "daily_cap", "rule", "per_rule_daily_cap"}
        assert row["result_summary"] == f"review_requested review_id={row['tool_input']['review_id']}"
        assert "score" not in str(row) and "runbook_trial" not in str(row) and "reason" not in row["tool_input"]
    # Config values only: identical for both picks.
    for key in ("sample_rate", "daily_cap", "per_rule_daily_cap", "day"):
        assert random_row["tool_input"][key] == trial_row["tool_input"][key]
    ledger = await store.load()
    reasons = {e.case_id: e.reason for e in ledger.entries}
    assert reasons == {random_case.case_id: "random", trial_case.case_id: "runbook_trial"}
    assert ledger.day_count("2026-11-23") == 1 and ledger.trial_day_count("2026-11-23") == 1
    # Once per case, and nothing when the review is off.
    assert await acr.request_trial_review(store=store, audit=audit, bus=bus, case=trial_case,
                                          prefs=_prefs(), cap=5, now=NOW) is None
    off = await acr.request_trial_review(store=store, audit=audit, bus=bus, case=_agent_closed("c-off"),
                                         prefs=_prefs(enabled=False), cap=5, now=NOW)
    assert off is None and len(audit.rows) == 2


async def test_a_trial_request_never_raises_and_writes_nothing_when_the_audit_is_down() -> None:
    store, audit = AutoCloseReviewStore(_KV()), _Audit(fail=True)
    assert await acr.request_trial_review(store=store, audit=audit, bus=None, case=_agent_closed("c1"),
                                          prefs=_prefs(), cap=5, now=NOW) is None
    assert (await store.load()).entries == []


# --------------------------------------------------------------------------- #
# The spine guard
# --------------------------------------------------------------------------- #
TRIAL_MODULES = (
    "engine/runbook_trial.py", "engine/runbook_trial_stats.py", "stores/runbook_trials.py",
    "api/routes_runbook_trials.py",
)


def _imports(path: Path) -> list[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    names: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            module = "." * node.level + (node.module or "")
            names.append(module)
            names.extend(f"{module}.{alias.name}" for alias in node.names)
    return names


def test_no_trial_module_imports_the_decision_core_or_the_metrics_module() -> None:
    checked = 0
    for rel in TRIAL_MODULES:
        path = APP / rel
        if not path.exists():
            continue  # lands in a later package; checked from then on
        checked += 1
        for name in _imports(path):
            assert "case_manager" not in name, f"{rel} imports the decision core: {name!r}"
            # engine.metrics imports the decision core, so a pure trial module stays off it.
            assert not name.endswith(".metrics") and ".metrics." not in name, f"{rel}: {name!r}"
    assert checked >= 3


def test_the_decision_modules_import_no_trial_module() -> None:
    for module in ("case_manager.py", "risk.py"):
        for name in _imports(APP / "engine" / module):
            assert "runbook_trial" not in name

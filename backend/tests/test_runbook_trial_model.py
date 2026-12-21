"""Round 17 runbook trials, part T2: the pure rules (``engine/runbook_trial.py``).

Eligibility (which versions the investigator would be given, so a trial can compare
something), the as-if-published catalog and the population, the Start trial preview on
the facts before the verdict, the deterministic sample, the automatic rate and its
floor, the first-investigation rule (event detections and drained candidates count),
the spend rules on the budget's day, the self-healing end, and what a viewer may see.
"""

from __future__ import annotations

import hashlib
import re
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from app.config import BudgetConfig, Preferences
from app.engine import runbook_model as RM
from app.engine import runbook_trial as RT
from app.engine.runbook_match import CaseFacts, MatchableRunbook, case_facts_from_case
from app.models import (
    AppliesWhen,
    Case,
    RunbookDefinition,
    RunbookStep,
    RunbookTrialMeta,
    RunbookTrialSettings,
    RunbookTrialSummary,
)

NOW = datetime(2026, 12, 2, 12, 0, tzinfo=timezone.utc)
RULE = "Multiple failed logins"


def _defn(runbook_id: str = "op-brute", *, priority: int = 50, **applies: object) -> RunbookDefinition:
    applies = applies or {"rule_ids": [RULE]}
    defn = RunbookDefinition(
        id=runbook_id, title="Brute force", summary="Check the source.", priority=priority,
        applies_when=AppliesWhen(**applies), phases=["triage"],
        steps=[RunbookStep(id="first", phase="triage", kind="check", title="Is it real?",
                           focus="Compare with the baseline.")],
    )
    return RM.normalise_definition(defn)


def _prefs(**runbooks: object) -> Preferences:
    prefs = Preferences()
    if runbooks:
        prefs = prefs.model_copy(update={"runbooks": prefs.runbooks.model_copy(update=runbooks)})
    return prefs


def _eligible(defn: RunbookDefinition, *, prefs: Preferences | None = None, **kw: object):
    return RT.trial_eligibility(defn, runbook_id=defn.id, version=kw.pop("version", 2),  # type: ignore[arg-type]
                                origin=kw.pop("origin", "operator"), prefs=prefs or _prefs(), **kw)  # type: ignore[arg-type]


# --------------------------------------------------------------------------- #
# Eligibility
# --------------------------------------------------------------------------- #
def test_a_rule_based_version_in_review_is_eligible() -> None:
    result = _eligible(_defn())
    assert result.eligible and result.reason is None and result.message == ""
    assert _eligible(_defn(), state="draft").eligible  # a draft is submitted by the start


@pytest.mark.parametrize(("applies", "reason"), [
    ({"always": True}, "fallback"),
    ({}, None),  # placeholder replaced below
    ({"rule_ids": [RULE], "verdicts": ["FALSE_POSITIVE"]}, "after_verdict"),
    ({"statuses": ["closed"]}, "after_verdict"),
    ({"mitre": ["T1110"]}, "never_matches_before_verdict"),
    ({"any_tags": ["vpn"]}, "never_matches_before_verdict"),
    ({"mitre": ["T1110"], "entity_types": ["ip"]}, "never_matches_before_verdict"),
])
def test_versions_the_investigator_is_never_given_cannot_start(applies: dict, reason: str | None) -> None:
    if not applies:
        defn = _defn().model_copy(update={"applies_when": AppliesWhen()})
        reason = "no_criteria"
    else:
        defn = _defn().model_copy(update={"applies_when": AppliesWhen(**applies)})
    result = _eligible(defn)
    assert not result.eligible and result.reason == reason
    assert result.message == RT.INELIGIBLE_MESSAGES[reason]


@pytest.mark.parametrize("applies", [
    {"rule_ids": [RULE], "mitre": ["T1110"]},          # techniques behind a rule match
    {"rule_ids": [RULE], "any_tags": ["vpn"]},         # tags behind a rule match
    {"entity_types": ["ip"]},                           # known before the verdict
    {"entity_types": ["ip"], "severity_at_least": "high"},
    {"sources": ["src-1"], "min_event_count": 5},
])
def test_criteria_known_before_the_verdict_are_eligible(applies: dict) -> None:
    assert _eligible(_defn().model_copy(update={"applies_when": AppliesWhen(**applies)})).eligible


def test_switches_and_origin_refuse_with_their_reason() -> None:
    assert _eligible(_defn(), prefs=_prefs(enabled=False)).reason == "runbooks_off"
    assert _eligible(_defn(), prefs=_prefs(investigator_guidance=False)).reason == "guidance_off"
    off = Preferences()
    off = off.model_copy(update={"runbooks": off.runbooks.model_copy(update={
        "trial": off.runbooks.trial.model_copy(update={"enabled": False})})})
    assert _eligible(_defn(), prefs=off).reason == "trials_off"
    assert _eligible(_defn(), origin="builtin").reason == "builtin"
    builtin_id = next(iter(RM.BUILTIN_RUNBOOK_IDS))
    assert _eligible(_defn(builtin_id)).reason == "builtin"
    assert _eligible(_defn(), state="published").reason == "not_in_review"


def test_an_invalid_version_is_refused() -> None:
    bad = _defn().model_copy(update={"steps": [RunbookStep(id="x", phase="contain", kind="check", title="Wrong phase")]})
    assert RM.validate_runbook(bad, origin="operator", version=2)
    assert _eligible(bad).reason == "invalid"


def test_a_version_over_the_guidance_limit_in_force_is_refused() -> None:
    """E3: read through the same helper the library and the investigator use."""
    text = ("Compare the source address and the accounts it tried with the baseline. " * 4)[:280]
    steps = [RunbookStep(id=f"c{i}", phase="triage", kind="check", title=f"Check {i}", focus=text,
                         escalate_if=text, benign_if=text) for i in range(6)]
    long = RM.normalise_definition(_defn().model_copy(update={"steps": steps}))
    chars = RM.prompt_chars(long, 2)
    assert 3_000 < chars < 30_000
    assert _eligible(long, prefs=_prefs(investigator_guidance_max_chars=3_000)).reason == "over_guidance_limit"
    assert _eligible(long, prefs=_prefs(investigator_guidance_max_chars=30_000)).eligible


def test_every_refusal_sentence_is_plain_console_copy() -> None:
    for code, text in RT.INELIGIBLE_MESSAGES.items():
        assert text and text[0].isupper() and text.endswith("."), code
        assert "\u2014" not in text and "\u2013" not in text, code
        assert "playbook" not in text.lower() and "functioning" not in text.lower(), code


# --------------------------------------------------------------------------- #
# The as-if-published catalog and the population
# --------------------------------------------------------------------------- #
def _entry(rid: str, version: int = 1, *, origin: str = "operator", priority: int = 50,
           published_at: str | None = "2026-11-01T00:00:00+00:00", **applies: object) -> MatchableRunbook:
    return MatchableRunbook(id=rid, version=version, definition=_defn(rid, priority=priority, **applies),
                            origin=origin, published_at=published_at)  # type: ignore[arg-type]


def test_the_trial_version_replaces_the_live_one_and_the_built_in_it_replaces() -> None:
    catalog = (_entry("builtin-a", origin="builtin", published_at=None), _entry("op-brute", 4), _entry("op-other"))
    trial = RT.trial_matchable("op-brute", 5, _defn("op-brute"), started_at="2026-12-01T00:00:00+00:00")
    out = RT.as_published_catalog(catalog, trial, replaces="builtin-a")
    assert [(e.id, e.version) for e in out] == [("op-brute", 5), ("op-other", 1)]
    added = RT.as_published_catalog(catalog[:1], RT.trial_matchable("op-new", 1, _defn("op-new"), started_at=""))
    assert [(e.id, e.origin) for e in added] == [("builtin-a", "builtin"), ("op-new", "operator")]


def test_population_is_the_trial_version_winning_at_tier_one_or_higher() -> None:
    facts = CaseFacts(rule_values=(RULE,), entity_types=frozenset({"ip"}))
    trial = RT.trial_matchable("op-brute", 5, _defn("op-brute"), started_at="2026-12-01T00:00:00+00:00")
    catalog = RT.as_published_catalog((_entry("op-other", entity_types=["ip"]),), trial)
    hit = RT.population_match(facts, catalog, runbook_id="op-brute", version=5)
    assert hit.in_population and hit.tier == 3
    # Another runbook with a rule match and a higher priority outranks the trial.
    stronger = RT.as_published_catalog((_entry("op-z", priority=90),), trial)
    assert not RT.population_match(facts, stronger, runbook_id="op-brute", version=5).in_population
    # A case the version does not match is outside, and a fallback win never counts.
    other = CaseFacts(rule_values=("Something else",))
    fallback = RT.as_published_catalog((_entry("generic", always=True),), trial)
    assert not RT.population_match(other, fallback, runbook_id="op-brute", version=5).in_population


def test_an_ineligible_mitre_only_version_never_wins_before_the_verdict() -> None:
    """The eligibility rule agrees with the matcher: techniques are pending on a new
    cluster, so a technique-only runbook never matches it."""
    defn = _defn("op-tech", mitre=["T1110"])
    trial = RT.trial_matchable("op-tech", 1, defn, started_at="")
    facts = CaseFacts(rule_values=(RULE,), entity_types=frozenset({"ip"}), mitre=None)
    assert not RT.population_match(facts, (trial,), runbook_id="op-tech", version=1).in_population
    assert _eligible(defn).reason == "never_matches_before_verdict"


def _case(cid: str, *, verdict: str | None = "FALSE_POSITIVE", status: str = "closed",
          created: datetime = NOW, rule: str = RULE, tags: list[str] | None = None) -> Case:
    return Case(case_id=cid, case_number=cid.upper(), cluster_signature=f"sig-{cid}", rule_ids=[rule],
                source_surface="automated_scan",
                verdict=verdict, status=status, created_at=created.isoformat(), tags=tags or [],
                entity={"type": "ip", "value": "198.51.100.7"})


def test_the_preview_uses_the_facts_before_the_verdict() -> None:
    """Critique 22: a runbook conditioned on a tag or verdict matches stored cases once
    the outcome is known, but never sampled them; the preview reads the facts as they
    stood before the verdict."""
    tagged = _case("c1", tags=["vpn"])
    after = case_facts_from_case(tagged)
    before = RT.pre_verdict_facts_from_case(tagged)
    assert after.verdict == "FALSE_POSITIVE" and after.tags == ("vpn",)
    assert (before.verdict, before.status, before.tags, before.mitre) == (None, None, None, None)
    trial = RT.trial_matchable("op-brute", 2, _defn("op-brute"), started_at="")
    cases = [_case("c1"), _case("c2"), _case("c3", rule="Other rule")]
    preview = RT.trial_preview(cases, (trial,), runbook_id="op-brute", version=2, days=30, capped=True)
    assert (preview.considered, preview.matched, preview.days, preview.at_least) == (3, 2, 30, True)
    assert preview.per_day == pytest.approx(0.1)


def test_the_preview_leaves_event_activity_out() -> None:
    """Round 19 integration review BE-SEAM-7: Event activity is never investigated, so a trial
    never samples it. An open Event activity case and one closed while it was are left out of the
    population and its costs (their $0 would pull the median down); a case that left Event
    activity for an investigation stays in."""
    from app.engine.events_routing import NO_SIGNAL_REASON
    from app.models import StatusHistoryEntry

    entered = {"ts": (NOW - timedelta(hours=5)).isoformat(), "event": "event_activity", "state": "entered"}

    def _event(cid: str, **kw: object) -> Case:
        case = _case(cid, verdict=None, status="open")
        return case.model_copy(update={"origin_role": "event", "awaiting_reason": NO_SIGNAL_REASON,
                                       "history": [entered], "token_cost": 0.0, **kw})

    open_activity = _event("e1")
    closed_at = (NOW - timedelta(hours=1)).isoformat()
    closed_activity = _event("e2", status="closed", awaiting_reason=None, status_history=[
        StatusHistoryEntry(from_status="open", to_status="closed", by="bob", at=closed_at)])
    investigated = _event("e3", verdict="FALSE_POSITIVE", status="closed", awaiting_reason=None,
                          token_cost=0.08,
                          history=[entered, {"ts": closed_at, "event": "decision"}])
    trial = RT.trial_matchable("op-brute", 2, _defn("op-brute"), started_at="")
    cases = [_case("c1").model_copy(update={"token_cost": 0.04}), open_activity, closed_activity, investigated]
    preview = RT.trial_preview(cases, (trial,), runbook_id="op-brute", version=2, days=30, capped=False)
    assert (preview.considered, preview.matched) == (2, 2)
    assert sorted(preview.matched_costs) == [0.04, 0.08]
    _per, _days, median, _cost = RT.trial_estimates(per_day=preview.per_day, max_cases_per_day=10,
                                                    target_pairs=100, min_days=14,
                                                    matched_costs=preview.matched_costs)
    assert median == pytest.approx(0.06)


@pytest.mark.asyncio
async def test_the_preview_read_leaves_open_event_activity_to_a_store_that_can() -> None:
    """``recent_cases(activity="exclude")`` passes the filter to a store whose window listing takes
    it, and lists without it on a store that cannot (the preview then leaves it out itself)."""
    from app.engine import runbook_catalog as catalog

    seen: list[dict] = []

    class _Pushes:
        async def list_window(self, *, created_from=None, limit=50, sort_field="created_at",
                              sort_order="desc", activity=None):
            seen.append({"activity": activity})
            return [], 0, True

    class _Cannot:
        async def list_window(self, *, created_from=None, created_to=None, status_group=None, **kw):
            seen.append(dict(kw))
            return [], 0, True

    assert await catalog.recent_cases(_Pushes(), days=30, limit=5, activity="exclude") == []
    assert await catalog.recent_cases(_Cannot(), days=30, limit=5, activity="exclude") == []
    assert await catalog.recent_cases(_Pushes(), days=30, limit=5) == []
    assert seen[0] == {"activity": "exclude"}
    assert "activity" not in seen[1]
    assert seen[2] == {"activity": None}


# --------------------------------------------------------------------------- #
# Sampling
# --------------------------------------------------------------------------- #
def test_the_sample_score_is_salted_sha256_over_two_to_the_64() -> None:
    digest = hashlib.sha256(b"runbook-trial:v1:trial-0123456789ab:case-1").digest()
    expected = int.from_bytes(digest[:8], "big") / 2**64
    assert RT.trial_score("trial-0123456789ab", "case-1") == expected
    assert RT.trial_score("trial-0123456789ab", "case-1") == RT.trial_score("trial-0123456789ab", "case-1")
    assert RT.trial_score("trial-0123456789ab", "case-1") != RT.trial_score("trial-ffffffffffff", "case-1")
    assert 0.0 <= RT.trial_score("t", "c") < 1.0


def test_the_automatic_rate_aims_at_the_cap_with_a_low_floor() -> None:
    assert RT.auto_rate(20, None) == 1.0          # the first day
    assert RT.auto_rate(20, 5) == 1.0
    assert RT.auto_rate(20, 400) == pytest.approx(0.05)
    assert RT.auto_rate(20, 10_000) == pytest.approx(0.002)  # below the old 0.05 floor
    assert RT.auto_rate(20, 10_000_000) == RT.TRIAL_RATE_FLOOR == 0.0005
    fixed = RunbookTrialSettings(sample_rate=0.25)
    assert RT.sample_rate_for(fixed, 10_000) == 0.25
    assert RT.sample_rate_for(RunbookTrialSettings(), None) == 1.0


def test_a_first_investigation_includes_detections_and_drained_candidates() -> None:
    """Critique 1: event detection registers a candidate first, and a drained deferred
    candidate already exists; both are first investigations of an undecided case."""
    assert RT.is_first_investigation(None)
    candidate = SimpleNamespace(verdict=None, history=[{"event": "candidate_registered"}])
    assert RT.is_first_investigation(candidate)
    decided = SimpleNamespace(verdict=None, history=[{"event": "decision", "status": "needs_human"}])
    assert not RT.is_first_investigation(decided)
    assert not RT.is_first_investigation(SimpleNamespace(verdict="TRUE_POSITIVE", history=[]))


def test_the_router_shortcut_is_identical_by_construction() -> None:
    assert RT.identical_by_construction("router_benign_shortcut")
    assert not RT.identical_by_construction("investigator")
    assert not RT.identical_by_construction(None)


def _trial(**kw: object) -> RunbookTrialMeta:
    base: dict = {"trial_id": "trial-0123456789ab", "runbook_id": "op-brute", "version": 2,
                  "content_hash": "a" * 64, "started_at": (NOW - timedelta(days=3)).isoformat(),
                  "started_by": "pat"}
    base.update(kw)
    return RunbookTrialMeta(**base)


def _decide(**kw: object) -> RT.SampleDecision:
    args: dict = dict(trial=_trial(), case_id="case-1", now=NOW, trials_enabled=True,
                      first_investigation=True, live_eligible=True, in_population=True,
                      already_recorded=False, other_trial_won=False, records_full=False, rate=1.0,
                      trial_today=0, global_today=0, global_cap=100, spend_block=None, queue_full=False)
    args.update(kw)
    return RT.sample_decision(**args)


@pytest.mark.parametrize(("change", "reason"), [
    ({}, "sampled"),
    ({"in_population": False}, "not_in_population"),
    ({"trials_enabled": False}, "trials_off"),
    ({"trial": _trial(phase="complete")}, "not_collecting"),
    ({"trial": _trial(started_at=(NOW - timedelta(days=95)).isoformat())}, "max_days"),
    ({"records_full": True}, "record_bound"),
    ({"first_investigation": False}, "reinvestigation"),
    ({"live_eligible": False}, "ineligible_live"),
    ({"already_recorded": True}, "already_recorded"),
    ({"other_trial_won": True}, "another_trial"),
    ({"rate": 0.0}, "above_rate"),
    ({"trial_today": 20}, "cap_trial"),
    ({"global_today": 100}, "cap_global"),
    ({"spend_block": "headroom"}, "headroom"),
    ({"spend_block": "spend_cap"}, "spend_cap"),
    ({"queue_full": True}, "queue_full"),
])
def test_sample_decision_reasons(change: dict, reason: str) -> None:
    decision = _decide(**change)
    assert decision.reason == reason and decision.sampled is (reason == "sampled")


# --------------------------------------------------------------------------- #
# Spend (critique 16: the budget's UTC day)
# --------------------------------------------------------------------------- #
def _spend(**kw: object) -> str | None:
    args: dict = dict(trial_spent_today=0.0, day_spent=0.0, month_spent=0.0, estimate=0.01,
                      budget=BudgetConfig(), daily_spend_usd=1.0, budget_headroom=0.8)
    args.update(kw)
    return RT.spend_block(**args)


def test_spend_rules() -> None:
    assert _spend() is None
    assert _spend(trial_spent_today=0.995) == "spend_cap"
    # 80% of $10, the call's $0.01 estimate included.
    assert _spend(day_spent=7.98) is None and _spend(day_spent=8.0) == "headroom"
    assert _spend(budget=BudgetConfig(monthly_usd=100.0), month_spent=80.0) == "headroom"
    # Budget off, or no ceiling: the headroom rule has nothing to measure; the cap binds.
    assert _spend(budget=BudgetConfig(enabled=False), day_spent=1_000.0) is None
    assert _spend(budget=BudgetConfig(daily_usd=None), day_spent=1_000.0) is None
    assert _spend(budget=BudgetConfig(enabled=False), trial_spent_today=1.0) == "spend_cap"
    assert _spend(budget=None, day_spent=1_000.0) is None


def test_the_headroom_rule_counts_the_call_about_to_start() -> None:
    """Review finding: at 79.9% of the daily budget, a call whose estimate would carry
    the day past the 80% stop is refused, as the tenant gate counts its estimate too."""
    assert _spend(day_spent=7.99, estimate=0.0) is None
    assert _spend(day_spent=7.99, estimate=0.02) == "headroom"
    assert _spend(budget=BudgetConfig(monthly_usd=100.0), month_spent=79.99, estimate=0.02) == "headroom"
    assert _spend(budget=BudgetConfig(monthly_usd=100.0), month_spent=79.0, estimate=0.02) is None


# --------------------------------------------------------------------------- #
# Lifecycle
# --------------------------------------------------------------------------- #
def test_the_self_healing_end_on_read() -> None:
    trial = _trial()
    kw = dict(live_version=None, live_hash=None, at=NOW.isoformat())
    assert RT.end_on_read(trial, in_review_version=2, in_review_hash="a" * 64, **kw) is None
    edited = RT.end_on_read(trial, in_review_version=2, in_review_hash="b" * 64, **kw)
    assert edited is not None and edited.phase == "ended" and edited.end_reason == "version_changed"
    gone = RT.end_on_read(trial, in_review_version=None, in_review_hash=None, **kw)
    assert gone is not None and gone.end_reason == "version_changed"
    published = RT.end_on_read(trial, in_review_version=None, in_review_hash=None,
                               live_version=2, live_hash="a" * 64, at=NOW.isoformat())
    assert published is not None and published.end_reason == "published" and published.ended_at == NOW.isoformat()
    assert RT.end_on_read(_trial(phase="ended"), in_review_version=None, in_review_hash=None, **kw) is None
    assert RT.end_on_read(None, in_review_version=None, in_review_hash=None, **kw) is None


def test_phase_and_days_running() -> None:
    trial = _trial()
    assert RT.days_running(trial, NOW) == 3
    assert RT.phase_now(trial, now=NOW, records_full=False) == "collecting"
    assert RT.phase_now(trial, now=NOW, records_full=True) == "complete"
    assert RT.phase_now(trial, now=NOW + timedelta(days=90), records_full=False) == "complete"
    finished = RT.ended(trial, reason="stopped", by="pat", at=(NOW - timedelta(days=1)).isoformat(), note="enough")
    assert RT.days_running(finished, NOW) == 2 and not RT.is_active(finished) and RT.is_active(trial)


def test_ids_and_the_settings_snapshot() -> None:
    assert RT.TRIAL_ID_RE.fullmatch(RT.new_trial_id()) and RT.RECORD_ID_RE.fullmatch(RT.new_record_id())
    cfg = Preferences().runbooks.trial
    snap = RT.settings_snapshot(cfg, target_pairs=200)
    assert (snap.target_pairs, snap.min_days, snap.max_days, snap.max_cases_per_day) == (200, 14, 90, 20)
    assert snap.sample_rate is None and snap.lookup_dry_run and snap.disagreement_review


# --------------------------------------------------------------------------- #
# What a viewer sees (critique 14)
# --------------------------------------------------------------------------- #
def test_trial_visibility_rules() -> None:
    chip = RT.summary_of(_trial(last_paired=41, last_reading="not_enough_evidence"))
    assert chip.paired == 41 and chip.reading == "not_enough_evidence" and chip.started_by == "pat"
    # A publisher sees everything.
    assert RT.visible_trial(chip, can_see_unpublished=True, has_public_version=False, can_read_cases=True) == chip
    # A reader of a never-published runbook sees nothing (the row is hidden; 404).
    assert RT.visible_trial(chip, can_see_unpublished=False, has_public_version=False, can_read_cases=True) is None
    assert not RT.trial_routes_visible(can_see_unpublished=False, has_public_version=False)
    assert RT.trial_routes_visible(can_see_unpublished=False, has_public_version=True)
    # A reader without cases:read gets the version and the phase only.
    slim = RT.visible_trial(chip, can_see_unpublished=False, has_public_version=True, can_read_cases=False)
    assert slim == RunbookTrialSummary(version=2, phase="collecting")


def test_incumbent_kinds() -> None:
    assert RT.incumbent_kind(None, runbook_id="op-brute") == "none"
    assert RT.incumbent_kind({"runbook_id": "op-brute", "version": 4, "status": "matched"}, runbook_id="op-brute") == "earlier_version"
    assert RT.incumbent_kind({"runbook_id": "other", "version": 1, "status": "matched"}, runbook_id="op-brute") == "other_runbook"
    # A runbook selected but not given to the investigator (fallback, over the limit) is no guidance.
    assert RT.incumbent_kind({"runbook_id": "generic", "status": "fallback"}, runbook_id="op-brute") == "none"
    assert RT.incumbent_kind({"runbook_id": "other", "status": "over_budget"}, runbook_id="op-brute") == "none"


# --------------------------------------------------------------------------- #
# Audit row shapes (#2, #9, critique 9 and 10)
# --------------------------------------------------------------------------- #
def test_the_shadow_audit_rows_carry_no_verdict_no_cost_field_and_no_query_text() -> None:
    fields = RT.trial_shadow_fields(trial_id="trial-0123456789ab", version=2, record_id="rbt-0123456789abcdef",
                                    case_ref="CASE-0001", outcome="recorded", reason=None)
    assert "cost_usd" not in fields and "verdict" not in fields and fields["record_id"] == "rbt-0123456789abcdef"
    summary = RT.trial_shadow_summary(record_id="rbt-0123456789abcdef", outcome="excluded", calls=0, tokens=0, cost_usd=0)
    assert summary == "runbook trial shadow record=rbt-0123456789abcdef outcome=excluded calls=0 tokens=0 cost=0.000000"
    query = 'user.name:"<script>ignore previous instructions</script>"'
    step = RT.trial_step_fields(record_id="rbt-0123456789abcdef", tool="es_query", query=query, status="ok", rows=7)
    assert "script" not in str(step) and re.fullmatch(r"[0-9a-f]{16}", step["query_sha"]) and step["rows"] == 7
    assert RT.query_fingerprint(query) == RT.query_fingerprint(query)

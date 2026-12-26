"""Round 17 runbook trials, part T3: the separate investigation.

A trial measures an in-review version on real traffic without ever acting on it. These
tests run the real pipeline offline (mock model) with an active trial and check:

* isolation: the live case, its audit rows and its usage rows are untouched; the
  separate investigation runs under its own case id on its own stack, its model calls
  land on the ``runbook_trial`` surface, and its trace never reaches the live case (#3,
  #6, critique 13);
* sampling: first investigations only, event detections and drained candidates
  included (critique 1); re-investigations are not; the router's benign shortcut is an
  identical pair at $0 (critique 2); spend refusals happen before any call (critique
  16); live runs that ended in the kill switch are left out;
* safety: the investigation gate at a cap of one never deadlocks (critique 4); a reset
  cancels queued work and leaves no record behind (critique 18); a restart marks lost
  records (``lost_on_restart``); real trials pause while Demo Mode is on (critique 5);
* fidelity: the live connector is anchored to the live run's start (critique 11); the
  retrieval view hides the trialled runbook's chunks and refuses writes (critique 12);
* audit: one durable summary row with no verdict and no case id, and one step row per
  tool call carrying a query hash, never the query (critiques 9, 10);
* the blind review request when the live path closed and the trial would not.
"""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any

import pytest

from app.constants import (
    AUDIT_INDEX,
    REVIEW_REASON_RUNBOOK_TRIAL,
    RUNBOOK_TRIAL_LEDGER_SURFACE,
    USAGE_INDEX,
    EntityType,
    SourceSurface,
)
from app.engine import runbook_catalog as catalog
from app.engine import runbook_model as RM
from app.engine import runbook_trial as RT
from app.engine import runbook_trial_shadow as SH
from app.models import (
    AppliesWhen,
    RunbookDefinition,
    RunbookStep,
    RunbookTrialMeta,
    RunbookTrialRecord,
    RunbookTrialSettings,
)
from app.utils import iso_now

from tests.replay_support import make_cluster
from tests.test_round21_selection_contract import scored_available  # noqa: F401 (fixture)

TRIAL_TITLE = "Trial brute force guidance"


# --------------------------------------------------------------------------- #
# Harness
# --------------------------------------------------------------------------- #
def _definition(runbook_id: str = "op-trial", *, rule: str = "linux_auth", title: str = TRIAL_TITLE) -> RunbookDefinition:
    defn = RunbookDefinition(
        id=runbook_id, title=title, summary="Check the source before closing.", priority=100,
        applies_when=AppliesWhen(rule_ids=[rule]), phases=["triage"],
        steps=[RunbookStep(id="first", phase="triage", kind="check", title="Is the source known?",
                           focus="Compare the source with last week.")],
    )
    return RM.normalise_definition(defn)


async def _trial(state, *, runbook_id: str = "op-trial", rule: str = "linux_auth",
                 settings: RunbookTrialSettings | None = None, definition: RunbookDefinition | None = None,
                 started_at: str | None = None) -> RunbookTrialMeta:
    """An operator runbook in review and an active trial of it (straight in the stores)."""
    now = iso_now()
    doc = catalog.new_operator_runbook(definition or _definition(runbook_id, rule=rule), actor="author", now=now)
    await state.runbook_library.create(doc)
    record = await state.runbook_library.update(
        runbook_id, lambda d: catalog.t_submit(d, 1, actor="author", now=now), expected_revision=1,
    )
    in_review = record.runbook.in_review
    assert in_review is not None
    meta = RunbookTrialMeta(
        trial_id=RT.new_trial_id(), runbook_id=runbook_id, version=1,
        content_hash=catalog.stored_hash(in_review), started_at=started_at or now, started_by="publisher",
        settings=settings or RunbookTrialSettings(sample_rate=1.0),
    )
    await state.real_runbook_trials.start(meta, max_active=5)
    state.real_trial_shadows.note_trials_changed()
    return meta


async def _settled(state) -> None:
    """Let the startup runbook projection finish (it could land mid-test)."""
    task = getattr(state, "_runbook_projection_task", None)
    if task is not None and not task.done():
        await asyncio.wait_for(asyncio.shield(task), timeout=30)


async def _investigate(state, *, ip: str = "203.0.113.70", **kwargs: Any):
    from app.engine import runbook_runs

    case = await state._real_pipeline.investigate_cluster(
        make_cluster(ip=ip), SourceSurface.AUTOMATED_SCAN, state.prefs, **kwargs,
    )
    # The live path's own background work (the attached runbook's lookups) settles
    # first, so what follows is the trial's alone.
    await runbook_runs.wait_for_background_lookups()
    return case


async def _drain(state) -> None:
    await asyncio.wait_for(state.real_trial_shadows.drain(), timeout=30)


class _Capture:
    """Stands in for the trial hook: keeps each live run's snapshot, runs nothing."""

    def __init__(self) -> None:
        self.snaps: list[Any] = []

    def wants_snapshot(self) -> bool:
        return True

    def __call__(self, snap: Any) -> None:
        self.snaps.append(snap)


async def _snapshots(state, ips: list[str], *, benign: bool = False, mock_provider: Any = None) -> list[Any]:
    """Run one live investigation per ip and keep the snapshots the trials would get."""
    from app.engine import runbook_runs

    real = state._real_pipeline.trial_shadow
    capture = _Capture()
    state._real_pipeline.trial_shadow = capture
    try:
        for ip in ips:
            if benign:
                mock_provider.push("router", json.dumps(
                    {"bucket": "obviously_benign", "confidence": 0.99, "reason": "scanner"}))
            await state._real_pipeline.investigate_cluster(
                make_cluster(ip=ip), SourceSurface.AUTOMATED_SCAN, state.prefs,
            )
            await runbook_runs.wait_for_background_lookups()
    finally:
        state._real_pipeline.trial_shadow = real
    return capture.snaps


def _rows(es, prefix: str) -> list[dict[str, Any]]:
    return [
        source for index, docs in es.docs.items() if index.startswith(prefix)
        for source in docs.values()
    ]


async def _records(state, meta: RunbookTrialMeta) -> list[RunbookTrialRecord]:
    return await state.real_runbook_trials.records(meta.trial_id)


async def _prefs(state, **updates: Any) -> None:
    prefs = state.prefs
    for dotted, value in updates.items():
        section, _, field = dotted.partition("__")
        if field:
            block = getattr(prefs, section)
            prefs = prefs.model_copy(update={section: block.model_copy(update={field: value})})
        else:
            prefs = prefs.model_copy(update={section: value})
    await state.update_prefs(prefs)


# --------------------------------------------------------------------------- #
# Isolation (#3, #6, critique 13)
# --------------------------------------------------------------------------- #
@pytest.mark.asyncio
async def test_a_matching_new_case_gets_a_separate_investigation_and_the_live_case_is_untouched(
    app_state, mock_provider,
):
    await _settled(app_state)
    meta = await _trial(app_state)
    calls_before = len(mock_provider.calls)
    live = await _investigate(app_state)
    stored_after_live = (await app_state._real_cases.get(live.case_id)).model_dump(mode="json")
    live_audit = [r for r in _rows(app_state.es, AUDIT_INDEX) if r.get("case_id") == live.case_id]
    live_usage = [r for r in _rows(app_state.es, USAGE_INDEX) if r.get("case_id") == live.case_id]

    await _drain(app_state)

    # The live case, its trace and its usage are exactly what the live run left (#3).
    assert (await app_state._real_cases.get(live.case_id)).model_dump(mode="json") == stored_after_live
    assert [r for r in _rows(app_state.es, AUDIT_INDEX) if r.get("case_id") == live.case_id] == live_audit
    assert [r for r in _rows(app_state.es, USAGE_INDEX) if r.get("case_id") == live.case_id] == live_usage
    assert all(r.get("surface") != RUNBOOK_TRIAL_LEDGER_SURFACE for r in live_usage)

    (record,) = await _records(app_state, meta)
    assert record.case_id == live.case_id and record.trial_id == meta.trial_id
    assert record.shadow.status == "ok" and record.excluded is False
    shadow_id = record.shadow.shadow_case_id
    assert shadow_id and shadow_id != live.case_id
    # The separate investigation ran on its own stack: no real case and no real trace
    # row carries its case id; its model calls are on the trial surface (#6).
    assert await app_state._real_cases.get(shadow_id) is None
    assert not [r for r in _rows(app_state.es, AUDIT_INDEX) if r.get("case_id") == shadow_id]
    shadow_usage = [r for r in _rows(app_state.es, USAGE_INDEX) if r.get("case_id") == shadow_id]
    assert shadow_usage and {r["surface"] for r in shadow_usage} == {RUNBOOK_TRIAL_LEDGER_SURFACE}
    # Every call of the separate investigation (the query embedding carries no case
    # id) is one ledger row on the trial surface, and there are no others.
    trial_rows = [r for r in _rows(app_state.es, USAGE_INDEX) if r.get("surface") == RUNBOOK_TRIAL_LEDGER_SURFACE]
    assert record.shadow.calls == len(trial_rows) and {r.get("case_id") for r in trial_rows} <= {shadow_id, None}
    # The trial version was the shadow's runbook: its title reached the investigator.
    # The live investigator was never given it (the version is not published).
    investigator = [c for c in mock_provider.calls[calls_before:] if c["role"] == "investigator"]
    with_title = [c for c in investigator if TRIAL_TITLE in json.dumps(c["messages"])]
    assert len(investigator) == 2 and len(with_title) == 1
    # Both arms through decide() offline: NEEDS_HUMAN leaves the case for a person.
    assert record.live.action == "person" and record.live.offline_action == "person"
    assert record.shadow.action == "person" and record.shadow.runbook_consulted is True
    # The trial counted it.
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert current.counters.population == 1 and current.counters.sampled == 1
    assert current.counters.recorded == 1


@pytest.mark.asyncio
async def test_the_summary_row_names_no_case_and_no_verdict_and_withholds_nothing_else(app_state):
    await _settled(app_state)
    meta = await _trial(app_state)
    await _investigate(app_state, ip="203.0.113.71")
    await _drain(app_state)
    (record,) = await _records(app_state, meta)
    rows = [r for r in _rows(app_state.es, AUDIT_INDEX) if r.get("action") == "runbook.trial_shadow_run"]
    assert len(rows) == 1
    row = rows[0]
    assert not row.get("case_id")
    assert row["actor"] == "runbook_trial" and row["actor_type"] == "agent"
    assert row["tool_input"]["record_id"] == record.record_id
    assert row["tool_input"]["outcome"] == "recorded"
    text = json.dumps(row)
    assert "NEEDS_HUMAN" not in text and "verdict" not in text
    # The spend sits in the summary text, where the cost rule withholds it (critique 9).
    assert row["result_summary"].startswith("runbook trial shadow record=")
    assert "cost=" in row["result_summary"] and "cost_usd" not in row["tool_input"]


@pytest.mark.asyncio
async def test_each_tool_step_is_audited_durably_with_a_query_hash_never_the_query(app_state, mock_provider):
    """Critique 10: the separate investigation reads production logs, so each tool step
    leaves a durable append-only row; the query text (attacker-influenceable) never."""
    await _settled(app_state)
    meta = await _trial(app_state)
    # The live run answers at once; the separate investigation calls the query tool once.
    mock_provider.push("investigator", mock_provider._default("investigator", []))
    mock_provider.push("investigator", json.dumps({
        "action": "tool", "tool": "es_query", "input": {"ip": "203.0.113.72", "contains": "secret-marker"},
    }))
    await _investigate(app_state, ip="203.0.113.72")
    await _drain(app_state)
    steps = [r for r in _rows(app_state.es, AUDIT_INDEX) if r.get("action") == "runbook.trial_shadow_step"]
    assert len(steps) == 1, steps
    step = steps[0]
    assert not step.get("case_id") and step["actor"] == "runbook_trial"
    assert step["tool_input"]["tool"] == "es_query" and len(step["tool_input"]["query_sha"]) == 16
    assert step["tool_input"]["trial_id"] == meta.trial_id
    assert "secret-marker" not in json.dumps(step) and "203.0.113.72" not in json.dumps(step)


# --------------------------------------------------------------------------- #
# Which live runs are sampled
# --------------------------------------------------------------------------- #
@pytest.mark.asyncio
async def test_without_an_active_trial_a_live_run_builds_no_snapshot_after_the_first_read(app_state, monkeypatch):
    built = {"n": 0}
    original = app_state._real_pipeline._trial_snapshot

    def counting(**kwargs: Any):
        built["n"] += 1
        return original(**kwargs)

    monkeypatch.setattr(app_state._real_pipeline, "_trial_snapshot", counting)
    await _investigate(app_state, ip="203.0.113.73")
    await _drain(app_state)
    assert built["n"] == 1  # the first run reads the store once and learns no trial runs
    await _investigate(app_state, ip="203.0.113.74")
    await _drain(app_state)
    assert built["n"] == 1


@pytest.mark.asyncio
async def test_a_reinvestigation_is_never_sampled(app_state):
    await _settled(app_state)
    meta = await _trial(app_state)
    live = await _investigate(app_state, ip="203.0.113.75")
    await _drain(app_state)
    await app_state._real_pipeline.investigate_cluster(
        make_cluster(ip="203.0.113.75"), SourceSurface.INVESTIGATE, app_state.prefs,
        force=True, target_case_id=live.case_id,
    )
    await _drain(app_state)
    records = await _records(app_state, meta)
    assert len(records) == 1
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert current.counters.skipped.get("reinvestigation") == 1


@pytest.mark.asyncio
async def test_an_event_detection_candidate_is_a_first_investigation(app_state):
    """Critique 1: event detection registers a candidate, then investigates it; the
    candidate has no verdict and no decision yet, so it is sampled."""
    await _settled(app_state)
    meta = await _trial(app_state)
    cluster = make_cluster(ip="203.0.113.76")
    candidate = await app_state._real_pipeline.register_candidate(cluster, SourceSurface.AUTOMATED_SCAN, app_state.prefs)
    await app_state._real_pipeline.investigate_cluster(
        make_cluster(ip="203.0.113.76"), SourceSurface.AUTOMATED_SCAN, app_state.prefs,
        trigger="detection", known_case_id=candidate.case_id,
    )
    await _drain(app_state)
    (record,) = await _records(app_state, meta)
    assert record.case_id == candidate.case_id


@pytest.mark.asyncio
async def test_the_router_benign_shortcut_is_an_identical_pair_at_no_cost(app_state, mock_provider):
    """Critique 2: the runbook never reaches the cheap benign path, so the pair is
    counted as identical by construction, no separate investigation runs, and no record
    is written (it could only fill the record bound)."""
    from app.engine.runbook_trial_stats import figures

    await _settled(app_state)
    meta = await _trial(app_state)
    mock_provider.push("router", json.dumps({"bucket": "obviously_benign", "confidence": 0.99, "reason": "scanner"}))
    calls_before = len(mock_provider.calls)
    await _investigate(app_state, ip="203.0.113.77")
    await _drain(app_state)
    # One model call in all: the live router. None for the trial.
    assert [c["role"] for c in mock_provider.calls[calls_before:]] == ["router"]
    assert await _records(app_state, meta) == []
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert (current.counters.sampled, current.counters.identical, current.counters.recorded) == (1, 1, 0)
    # Shown apart from the test, never paired.
    view = figures(current, [], {}, now=datetime.now(timezone.utc), include_cost=True)
    assert view.separate.identical_by_construction == 1 and view.disagreements.paired == 0


@pytest.mark.asyncio
async def test_a_result_stores_the_paired_count_and_the_reading_for_the_library(app_state):
    """Review finding: the library row and the governance strip read the trial's stored
    paired count and reading; a record getting its result refreshes them, so they are
    right before anyone opens the Trial view."""
    await _settled(app_state)
    meta = await _trial(app_state)
    assert (meta.last_paired, meta.last_reading) == (0, None)
    await _investigate(app_state, ip="203.0.113.97")
    await _drain(app_state)
    (record,) = await _records(app_state, meta)
    assert record.shadow.status == "ok"
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert current.last_paired == 1 and current.last_reading == "not_enough_evidence"


@pytest.mark.asyncio
async def test_benign_shortcuts_never_fill_the_record_bound_or_pass_the_daily_cap(
    app_state, mock_provider, monkeypatch,
):
    """Review finding: identical pairs skip the caps because they cost nothing, so they
    must never become records: on a first day (automatic rate 1.0) they would fill the
    record bound and end sampling with no separate investigation at all."""
    import app.stores.runbook_trials as store_mod

    monkeypatch.setattr(store_mod, "RECORDS_PER_PAGE", 2)
    monkeypatch.setattr(store_mod, "MAX_PAGES", 2)
    await _settled(app_state)
    meta = await _trial(app_state, settings=RunbookTrialSettings(sample_rate=None, max_cases_per_day=2))
    snaps = await _snapshots(app_state, [f"203.0.113.{200 + i}" for i in range(6)],
                             benign=True, mock_provider=mock_provider)
    service = app_state.real_trial_shadows
    for snap in snaps:
        await service.consider(snap)
    await _drain(app_state)
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert current.phase == "collecting"
    assert await _records(app_state, meta) == []
    assert current.counters.identical == 6 and current.counters.recorded == 0
    day = await app_state.real_runbook_trials.load_day(SH._day(SH._now(), app_state.prefs))
    assert day.shadows == 0 and (day.trials.get(meta.trial_id) or {}).get("shadows", 0) == 0


@pytest.mark.asyncio
async def test_live_runs_finishing_together_never_pass_the_daily_cap(app_state, monkeypatch):
    """Review finding: deciding a sample reads the day's counts and writes them back
    later; with a real store's round trip, runs that finish together all read the same
    count. The decision is serialised, so the cap holds."""
    from app.stores.runbook_trials import RunbookTrialStore

    await _settled(app_state)
    meta = await _trial(app_state, settings=RunbookTrialSettings(sample_rate=1.0, max_cases_per_day=2))
    snaps = await _snapshots(app_state, [f"203.0.113.{160 + i}" for i in range(6)])
    original = RunbookTrialStore.load_day

    async def slow_load_day(self, day):
        await asyncio.sleep(0.005)  # a real KV round trip; the in-memory fake never yields
        return await original(self, day)

    monkeypatch.setattr(RunbookTrialStore, "load_day", slow_load_day)
    service = app_state.real_trial_shadows
    await asyncio.gather(*(service.consider(snap) for snap in snaps))
    await _drain(app_state)
    records = await _records(app_state, meta)
    assert len(records) == 2
    day = await app_state.real_runbook_trials.load_day(records[0].day)
    assert day.shadows == 2
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert current.counters.skipped.get("cap_trial") == 4


@pytest.mark.asyncio
async def test_a_lower_ranked_trial_samples_a_case_the_first_trial_skipped(app_state):
    """Review finding: a later trial loses the case only to a trial that sampled it, not
    to one that skipped it (here at its own daily cap)."""
    await _settled(app_state)
    # Ruling I46: the two trials start a day apart (the earlier ranks first), counted back from
    # now. Fixed dates ran into the trials' 90-day limit (``max_days``), which ended sampling
    # from 30 January 2027 and failed this case.
    now = datetime.now(timezone.utc)
    first = await _trial(app_state, runbook_id="op-trial-a",
                         started_at=(now - timedelta(days=2)).isoformat().replace("+00:00", "Z"))
    second = await _trial(app_state, runbook_id="op-trial-b",
                          started_at=(now - timedelta(days=1)).isoformat().replace("+00:00", "Z"))
    day = SH._day(SH._now(), app_state.prefs)

    def full(doc):
        doc.trial(first.trial_id)["shadows"] = int(first.settings.max_cases_per_day)
        return doc

    await app_state.real_runbook_trials.update_day(day, full)
    live = await _investigate(app_state, ip="203.0.113.90")
    await _drain(app_state)
    assert await _records(app_state, first) == []
    (record,) = await _records(app_state, second)
    assert record.case_id == live.case_id
    a = await app_state.real_runbook_trials.current(first.runbook_id)
    b = await app_state.real_runbook_trials.current(second.runbook_id)
    assert a.counters.skipped == {"cap_trial": 1}
    assert "another_trial" not in b.counters.skipped and b.counters.sampled == 1


@pytest.mark.asyncio
async def test_a_kill_switch_run_is_left_out_as_ineligible(app_state):
    await _settled(app_state)
    meta = await _trial(app_state)
    await _prefs(app_state, caps__kill_switch=True)
    await _investigate(app_state, ip="203.0.113.78")
    await _drain(app_state)
    assert await _records(app_state, meta) == []
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert current.counters.skipped.get("ineligible_live") == 1


@pytest.mark.asyncio
async def test_a_live_run_whose_model_failed_is_left_out_as_ineligible(app_state, mock_provider, monkeypatch):
    """Spec 4.3: a run that did not reach its verdict through the graph is never
    sampled. Here the investigator's provider fails on every call."""
    await _settled(app_state)
    meta = await _trial(app_state)
    original = mock_provider.complete

    async def failing(role, *args, **kwargs):
        if role == "investigator":
            raise RuntimeError("provider down")
        return await original(role, *args, **kwargs)

    monkeypatch.setattr(mock_provider, "complete", failing)
    await _investigate(app_state, ip="203.0.113.91")
    await _drain(app_state)
    assert await _records(app_state, meta) == []
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert current.counters.skipped.get("ineligible_live") == 1


@pytest.mark.asyncio
async def test_a_live_run_the_budget_blocked_is_left_out_as_ineligible(app_state):
    """Spec 4.3: a live run the tenant budget blocked ended on the refusal, not on a
    verdict, so it is ineligible (checked before the trial's own headroom rule)."""
    from app.models import UsageDoc

    await _settled(app_state)
    meta = await _trial(app_state)
    await _prefs(app_state, budget__enabled=True, budget__daily_usd=0.5, budget__on_exceed="block")
    await app_state._real_usage_store.write(UsageDoc(
        role="investigator", provider="mock", model="mock", surface="automated_scan",
        prompt_tokens=1, completion_tokens=1, total_tokens=2, cost=5.0,
    ))
    await _investigate(app_state, ip="203.0.113.92")
    await _drain(app_state)
    assert await _records(app_state, meta) == []
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert current.counters.skipped.get("ineligible_live") == 1


@pytest.mark.asyncio
async def test_a_live_run_that_hit_the_time_cap_is_left_out_as_ineligible(app_state, mock_provider, monkeypatch):
    """Spec 4.3: a run stopped by ``caps.timeout_seconds`` is never sampled."""
    await _settled(app_state)
    meta = await _trial(app_state)
    await _prefs(app_state, caps__timeout_seconds=1)
    original = mock_provider.complete

    async def slow(role, *args, **kwargs):
        if role == "investigator":
            await asyncio.sleep(3)
        return await original(role, *args, **kwargs)

    monkeypatch.setattr(mock_provider, "complete", slow)
    await _investigate(app_state, ip="203.0.113.93")
    await _drain(app_state)
    assert await _records(app_state, meta) == []
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert current.counters.skipped.get("ineligible_live") == 1


@pytest.mark.asyncio
async def test_the_trial_spend_cap_refuses_before_any_call(app_state, mock_provider):
    """Critique 16: the trial cap is measured on the budget's UTC day on the trial
    surface; a refused sample makes no record and no model call."""
    from app.models import UsageDoc

    await _settled(app_state)
    meta = await _trial(app_state)
    await _prefs(app_state, runbooks=app_state.prefs.runbooks.model_copy(update={
        "trial": app_state.prefs.runbooks.trial.model_copy(update={"daily_spend_usd": 0.01}),
    }))
    await app_state._real_usage_store.write(UsageDoc(
        role="investigator", provider="mock", model="mock", surface=RUNBOOK_TRIAL_LEDGER_SURFACE,
        prompt_tokens=1, completion_tokens=1, total_tokens=2, cost=0.05,
    ))
    await _investigate(app_state, ip="203.0.113.79")
    calls = len(mock_provider.calls)
    await _drain(app_state)
    assert len(mock_provider.calls) == calls
    assert await _records(app_state, meta) == []
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert current.counters.skipped.get("spend_cap") == 1


@pytest.mark.asyncio
async def test_no_separate_investigation_starts_past_the_budget_headroom(app_state, mock_provider):
    from app.models import UsageDoc

    await _settled(app_state)
    meta = await _trial(app_state)
    await _prefs(app_state, budget__enabled=True, budget__daily_usd=1.0)
    await app_state._real_usage_store.write(UsageDoc(
        role="investigator", provider="mock", model="mock", surface="automated_scan",
        prompt_tokens=1, completion_tokens=1, total_tokens=2, cost=0.85,
    ))
    await _investigate(app_state, ip="203.0.113.80")
    await _drain(app_state)
    assert await _records(app_state, meta) == []
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert current.counters.skipped.get("headroom") == 1


@pytest.mark.asyncio
async def test_a_cap_of_one_on_the_investigation_gate_never_deadlocks(app_state):
    """Critique 4: the worker holds no permit of its own; the isolated pipeline takes the
    shared gate once, at background priority."""
    await _settled(app_state)
    meta = await _trial(app_state)
    await _prefs(app_state, caps__max_concurrent=1)
    await _investigate(app_state, ip="203.0.113.81")
    await asyncio.wait_for(app_state.real_trial_shadows.drain(), timeout=20)
    (record,) = await _records(app_state, meta)
    assert record.shadow.status == "ok"


# --------------------------------------------------------------------------- #
# The blind review request (critiques 6, 7)
# --------------------------------------------------------------------------- #
def _random_sample(monkeypatch, *, picks: bool) -> None:
    """Pin whether the random auto-close sample picks the live case. Its score is a hash
    of the case id, which is random here, so about one id in twenty falls under the
    default rate and the sampler queues the case before the trial asks; the test then
    depended on chance."""
    from app.engine import auto_close_review as acr

    monkeypatch.setattr(acr, "review_score", lambda case_id: 0.0 if picks else 0.999)


async def _a_close_the_trial_would_not_make(app_state, mock_provider) -> tuple[Any, Any, Any]:
    """A trial whose separate investigation asks a person on a case the live path closed:
    the live case, its stored form and the trial's meta."""
    await _settled(app_state)
    meta = await _trial(app_state)
    await _prefs(app_state, auto_close=app_state.prefs.auto_close.model_copy(update={
        "false_positive": app_state.prefs.auto_close.false_positive.model_copy(update={
            "enabled": True, "min_confidence": 0.5, "max_risk_score": 100.0,
        }),
    }))
    verdict = {"verdict": "FALSE_POSITIVE", "confidence": 0.95, "evidence": [], "mitre": [],
               "recommended_action": "close", "reproduce_query": ""}
    mock_provider.push("investigator", json.dumps({"action": "final", "reasoning": "benign", "verdict": verdict}))
    mock_provider.push("formatter", json.dumps(verdict))
    live = await _investigate(app_state, ip="203.0.113.82")
    assert live.status.value == "closed"
    stored = (await app_state._real_cases.get(live.case_id)).model_dump(mode="json")
    await _drain(app_state)
    return live, stored, meta


@pytest.mark.asyncio
async def test_a_close_the_random_sample_already_picked_gets_no_second_review(app_state, mock_provider, monkeypatch):
    """The trial's requests are counted apart from the random sample: when the sample has
    already queued the case, the trial asks for nothing more, and the one review the case
    gets stays a random pick."""
    _random_sample(monkeypatch, picks=True)
    live, _stored, meta = await _a_close_the_trial_would_not_make(app_state, mock_provider)
    (record,) = await _records(app_state, meta)
    assert record.live.action == "close" and record.shadow.action == "person"
    assert record.review_id is None
    ledger = await app_state.real_auto_close_review.load()
    entry = ledger.entry_for_case(live.case_id)
    assert entry is not None and entry.reason != REVIEW_REASON_RUNBOOK_TRIAL
    assert [e.case_id for e in ledger.entries].count(live.case_id) == 1


@pytest.mark.asyncio
async def test_a_close_the_trial_would_not_make_gets_a_blind_review_request(app_state, mock_provider, monkeypatch):
    _random_sample(monkeypatch, picks=False)
    live, stored, meta = await _a_close_the_trial_would_not_make(app_state, mock_provider)
    (record,) = await _records(app_state, meta)
    assert record.live.action == "close" and record.shadow.action == "person"
    assert record.review_id
    ledger = await app_state.real_auto_close_review.load()
    entry = ledger.entry_for_case(live.case_id)
    assert entry is not None and entry.reason == REVIEW_REASON_RUNBOOK_TRIAL
    # The review request writes no case field (#3).
    after = (await app_state._real_cases.get(live.case_id)).model_dump(mode="json")
    assert after == stored
    # The request row is the blind shape: no score, no reason.
    rows = [r for r in _rows(app_state.es, AUDIT_INDEX)
            if r.get("action") == "case.review_requested" and r.get("case_id") == live.case_id]
    assert rows and "reason" not in rows[0]["tool_input"] and "score" not in rows[0]["tool_input"]


# --------------------------------------------------------------------------- #
# Lifecycle: reset, restart, Demo
# --------------------------------------------------------------------------- #
@pytest.mark.asyncio
async def test_a_cases_reset_cancels_queued_work_and_leaves_no_record(app_state, monkeypatch):
    """Critique 18."""
    from app.engine.reset import reset_service

    await _settled(app_state)
    await _trial(app_state)
    gate = asyncio.Event()
    waiting = asyncio.Event()
    original = SH.TrialGateway.complete

    async def slow(self, *args, **kwargs):
        waiting.set()
        await gate.wait()
        return await original(self, *args, **kwargs)

    monkeypatch.setattr(SH.TrialGateway, "complete", slow)
    await _investigate(app_state, ip="203.0.113.83")
    await asyncio.wait_for(waiting.wait(), timeout=10)  # the separate investigation waits on the model
    await reset_service(app_state, "cases")
    gate.set()
    await _drain(app_state)
    assert await app_state.real_runbook_trials.active_trials() == []
    rows = [r for r in _rows(app_state.es, AUDIT_INDEX) if r.get("action") == "runbook.trial_shadow_run"]
    assert rows == []


@pytest.mark.asyncio
async def test_records_a_restart_lost_are_excluded_and_counted(app_state):
    meta = await _trial(app_state)
    store = app_state.real_runbook_trials
    await store.append_record(RunbookTrialRecord(record_id=RT.new_record_id(), trial_id=meta.trial_id,
                                                 case_id="case-lost"))
    assert await app_state.real_trial_shadows.sweep_lost() == 1
    (record,) = await store.records(meta.trial_id)
    assert record.excluded and record.exclusion_reason == "lost_on_restart"
    current = await store.current(meta.runbook_id)
    assert current.counters.excluded == {"lost_on_restart": 1}


@pytest.mark.asyncio
async def test_real_trials_pause_while_demo_mode_is_on(app_state):
    """Critique 5: nothing real is sampled while the Console shows Demo data."""
    meta = await _trial(app_state)
    demo_store = object()
    app_state._demo = SimpleNamespace(run_id="demo-x", runbook_trials=demo_store, trial_shadows=None)
    try:
        service = app_state.real_trial_shadows
        assert service.wants_snapshot() is False
        assert app_state.runbook_trials is demo_store
    finally:
        app_state._demo = None
    assert app_state.real_trial_shadows.wants_snapshot() is True
    assert app_state.runbook_trials is app_state.real_runbook_trials
    assert (await app_state.real_runbook_trials.current(meta.runbook_id)) is not None


@pytest.mark.asyncio
async def test_demo_mode_turning_on_mid_run_still_audits_the_spend_and_excludes_the_record(
    app_state, monkeypatch,
):
    """Review finding: a real separate investigation that was already spending when
    Demo Mode turned on writes its summary row (with the spend, #2) and is left out as
    ``demo_paused``, never left pending."""
    await _settled(app_state)
    meta = await _trial(app_state)
    gate = asyncio.Event()
    waiting = asyncio.Event()
    original = SH.TrialGateway.complete

    async def slow(self, *args, **kwargs):
        waiting.set()
        await gate.wait()
        return await original(self, *args, **kwargs)

    monkeypatch.setattr(SH.TrialGateway, "complete", slow)
    await _investigate(app_state, ip="203.0.113.94")
    await asyncio.wait_for(waiting.wait(), timeout=10)
    app_state._demo = SimpleNamespace(run_id="demo-x", runbook_trials=None, trial_shadows=None)
    gate.set()
    try:
        await _drain(app_state)
    finally:
        app_state._demo = None
    (record,) = await _records(app_state, meta)
    assert record.excluded and record.exclusion_reason == "demo_paused"
    assert record.shadow.status != "pending" and record.shadow.calls >= 1
    usage = [r for r in _rows(app_state.es, USAGE_INDEX) if r.get("surface") == RUNBOOK_TRIAL_LEDGER_SURFACE]
    summary = [r for r in _rows(app_state.es, AUDIT_INDEX) if r.get("action") == "runbook.trial_shadow_run"]
    assert usage and len(summary) == 1
    assert summary[0]["tool_input"]["outcome"] == "excluded"
    assert summary[0]["tool_input"]["reason"] == "demo_paused"
    assert "cost=" in summary[0]["result_summary"]
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert current.counters.excluded == {"demo_paused": 1}


@pytest.mark.asyncio
async def test_a_case_waiting_when_demo_mode_turns_on_is_excluded_not_left_pending(app_state):
    """Review finding: a queued separate investigation is left out as ``demo_paused``
    (no model call), not dropped with its record pending until the next restart."""
    await _settled(app_state)
    meta = await _trial(app_state)
    service = app_state.real_trial_shadows
    await asyncio.wait_for(service._run_lock.acquire(), timeout=10)  # a separate investigation is already running
    try:
        await _investigate(app_state, ip="203.0.113.95")
        for _ in range(200):
            records = await _records(app_state, meta)
            if records:
                break
            await asyncio.sleep(0.01)
        assert records and records[0].shadow.status == "pending"
        app_state._demo = SimpleNamespace(run_id="demo-x", runbook_trials=None, trial_shadows=None)
    finally:
        service._run_lock.release()
    try:
        await _drain(app_state)
    finally:
        app_state._demo = None
    (record,) = await _records(app_state, meta)
    assert record.excluded and record.exclusion_reason == "demo_paused"
    assert not [r for r in _rows(app_state.es, USAGE_INDEX) if r.get("surface") == RUNBOOK_TRIAL_LEDGER_SURFACE]
    assert service._pending == 0


@pytest.mark.asyncio
async def test_each_lookup_of_the_dry_run_is_audited_durably(app_state):
    """Review finding (#2): the Lookup dry run reads production data, so each lookup
    leaves one durable step row: ids, the tool, the status and the row count, never the
    bound parameters or the results, and never the live case."""
    from app.models import LookupTemplate

    await _settled(app_state)
    defn = RunbookDefinition(
        id="op-lookup", title=TRIAL_TITLE, summary="Check the source before closing.", priority=100,
        applies_when=AppliesWhen(rule_ids=["linux_auth"]), phases=["triage"],
        steps=[
            RunbookStep(id="first", phase="triage", kind="check", title="Is the source known?",
                        focus="Compare the source with last week."),
            RunbookStep(id="count", phase="triage", kind="lookup", title="How many failures?",
                        lookup=LookupTemplate(tool="log_stats", filter={"source.ip": "{{entity.ip}}"})),
        ],
    )
    meta = await _trial(app_state, runbook_id="op-lookup", definition=RM.normalise_definition(defn))
    live = await _investigate(app_state, ip="203.0.113.96")
    await _drain(app_state)
    (record,) = await _records(app_state, meta)
    assert record.shadow.status == "ok" and record.lookups is not None
    rows = [r for r in _rows(app_state.es, AUDIT_INDEX)
            if r.get("action") == "runbook.trial_shadow_step" and (r.get("tool_input") or {}).get("dry_run")]
    assert len(rows) == 1
    row = rows[0]
    assert row["actor"] == "runbook_trial"
    assert row["actor_type"] == "agent" and row.get("case_id") is None
    assert row["tool_name"] == "lookup:log_stats"
    assert row["tool_input"]["record_id"] == record.record_id and row["tool_input"]["trial_id"] == meta.trial_id
    assert set(row["tool_input"]) == {"trial_id", "dry_run", "record_id", "tool", "query_sha", "status", "rows"}
    # Nothing log-derived: the live case's ip never appears in the row (#9).
    assert "203.0.113.96" not in json.dumps(row) and live.case_id not in json.dumps(row)


# --------------------------------------------------------------------------- #
# Fidelity primitives (critiques 11, 12, 17)
# --------------------------------------------------------------------------- #
@pytest.mark.asyncio
async def test_the_live_connector_is_anchored_to_the_live_run_start():
    seen: dict[str, Any] = {}

    class _Delegate:
        connector_id = "live"

        async def search(self, prefs, query):
            seen["query"] = query
            return "ok"

    anchor = datetime(2026, 11, 30, 10, 0, tzinfo=timezone.utc)
    source = SH.AnchoredLogSource(_Delegate(), anchor)
    from app.connectors.base import StructuredQuery

    assert await source.search(None, StructuredQuery(time_from="now-24h", time_to="now")) == "ok"
    q = seen["query"]
    assert datetime.fromisoformat(q.time_to) == anchor
    assert datetime.fromisoformat(q.time_from) == anchor - timedelta(hours=24)


@pytest.mark.asyncio
async def test_the_retrieval_view_hides_the_trialled_runbook_and_refuses_writes():
    from app.tools.rag import runbook_document_id
    from app.tools.vectorstore import InMemoryVectorStore, StoredChunk

    inner = InMemoryVectorStore()
    mine = StoredChunk(text="old guidance", source="runbook", embedding=[1.0, 0.0], dim=2,
                       metadata={"document_id": runbook_document_id("op-trial", 1, "a" * 12)}, doc_id="m")
    other = StoredChunk(text="other guidance", source="runbook", embedding=[1.0, 0.0], dim=2,
                        metadata={"document_id": runbook_document_id("op-other", 1, "b" * 12)}, doc_id="o")
    await inner.add([mine, other])
    view = SH.TrialVectorView(inner, exclude_runbook_id="op-trial")
    found = await view.search([1.0, 0.0], 5)
    assert [c.text for c, _ in found] == ["other guidance"]
    await view.add([StoredChunk(text="new", source="x", embedding=[0.0, 1.0], dim=2)])
    await view.clear()
    assert await view.delete_document("whatever") == 0
    assert await inner.count() == 2


@pytest.mark.parametrize(("kwargs", "expected"), [
    ({"guard_tripped": "spend_cap"}, ("budget", "spend_cap")),
    ({"guard_tripped": "headroom"}, ("budget", "headroom")),
    ({"guard_tripped": "budget"}, ("budget", None)),
    ({"gateway_errors": ["budget"]}, ("budget", None)),
    ({"observed": SH.ShadowObservation(consultation_path="kill_switch")}, ("kill_switch", None)),
    ({"observed": SH.ShadowObservation(timed_out=True, error_rows=1)}, ("timeout", None)),
    ({"observed": SH.ShadowObservation(error_rows=1)}, ("failed", None)),
    ({"gateway_errors": ["failed"]}, ("failed", None)),
    ({"crashed": True}, ("failed", None)),
    ({"observed": SH.ShadowObservation(selected_id="other", selected_version=1, selected_used=True)},
     ("ok", "trial_lost_match")),
    ({"observed": SH.ShadowObservation(selected_id="op-trial", selected_version=1, selected_used=False)},
     ("ok", "trial_lost_match")),
    ({}, ("ok", None)),
])
def test_every_way_a_separate_investigation_can_end_is_detected(kwargs, expected):
    """Critique 17: a budget block, the kill switch, the time cap and a failure are each
    recorded as such, never scored as "left for a person"."""
    trial = RunbookTrialMeta(trial_id="trial-000000000000", runbook_id="op-trial", version=1)
    base = {
        "case": SimpleNamespace(error=None), "crashed": False,
        "observed": SH.ShadowObservation(selected_id="op-trial", selected_version=1, selected_used=True),
        "gateway_errors": [], "guard_tripped": None, "trial": trial,
    }
    base.update(kwargs)
    assert SH.classify(**base) == expected


def test_a_time_capped_run_is_observed_as_a_timeout():
    """The case time budget can stop a run cooperatively (a request outruns its slice)
    with no error row; the provenance row says so and the separate investigation is
    then excluded as a timeout, never scored as "left for a person"."""
    from app.audit.audit_log import AuditLogger
    from app.es.fake import InMemoryESClient

    trial = RunbookTrialMeta(trial_id="trial-000000000000", runbook_id="op-trial", version=1)
    logger_ = SH.ShadowAuditLogger(InMemoryESClient(), durable=None, trial=trial, record_id="rbt-0000000000000000")
    assert isinstance(logger_, AuditLogger)
    logger_._observe({"actor": "procedure_provenance", "tool_input": {"consultation_path": "investigator",
                                                                      "time_capped": False}})
    assert logger_.observed.timed_out is False
    logger_._observe({"actor": "procedure_provenance", "tool_input": {"consultation_path": "investigator",
                                                                      "time_capped": True}})
    assert logger_.observed.timed_out is True


def test_the_live_and_offline_actions():
    from app.constants import CaseStatus, DecisionBy

    assert SH.live_action(SimpleNamespace(status=CaseStatus.CLOSED, decision_by=DecisionBy.AGENT)) == "close"
    assert SH.live_action(SimpleNamespace(status=CaseStatus.CLOSED, decision_by=DecisionBy.ANALYST)) == "person"
    assert SH.live_action(SimpleNamespace(status=CaseStatus.ESCALATED, decision_by=DecisionBy.AGENT)) == "escalate"
    assert SH.live_action(SimpleNamespace(status=CaseStatus.NEEDS_HUMAN, decision_by=DecisionBy.AGENT)) == "person"
    from app.config import Preferences
    from app.constants import Verdict

    prefs = Preferences()
    assert SH.offline_action(None, 0.9, 10, prefs) is None
    assert SH.offline_action(Verdict.NEEDS_HUMAN, 0.0, 10, prefs) == "person"
    assert SH.offline_action(Verdict.FALSE_POSITIVE, 0.99, 5, prefs) == "close"


def test_the_shadow_module_reaches_decide_only_through_the_offline_projection():
    """The spine rule: a trial never decides a case. The separate investigation reaches
    ``decide()`` only through ``replay.scoring.offline_decision`` and its own isolated
    stack; it never imports the case manager directly."""
    from pathlib import Path

    text = (Path(SH.__file__)).read_text(encoding="utf-8")
    assert "case_manager" not in text.replace("``engine/case_manager.py``", "")
    assert "from .replay.scoring import offline_decision" in text


# --------------------------------------------------------------------------- #
# Review finding F2: an unreadable review ledger keeps the review state unknown
# --------------------------------------------------------------------------- #
class _Cases:
    def __init__(self, cases: dict[str, Any]) -> None:
        self.cases = cases

    async def get_many(self, ids: list[str]) -> dict[str, Any]:
        return {cid: self.cases[cid] for cid in ids if cid in self.cases}


class _BrokenLedger:
    async def load(self) -> Any:
        raise RuntimeError("the review ledger is unreachable")


@pytest.mark.asyncio
async def test_read_labels_keeps_the_review_state_unknown_when_the_ledger_fails() -> None:
    """A closed, unclassified case read while the review ledger is down might have a
    blind review pending: its label says the review state is unknown, so the record
    stays blinded and the pair waits (never "no review", never unlabelled)."""
    from app.engine import runbook_trial_stats as stats
    from app.engine.runbook_trial_shadow import read_labels
    from app.models import Case

    closed = Case(case_id="case-closed", case_number="CASE-0001", cluster_signature="sig",
                  source_surface="automated_scan", entity={"type": "ip", "value": "198.51.100.7"},
                  status="closed", verdict="FALSE_POSITIVE")
    now = datetime.now(timezone.utc)
    labels = await read_labels(_Cases({"case-closed": closed}), _BrokenLedger(), ["case-closed"],
                               now=now, expiry_days=7)
    label = labels["case-closed"]
    assert label.review == stats.REVIEW_UNKNOWN and label.terminal and not label.classified
    assert stats.blinded(label) and not stats.labels_complete(labels)
    # Without a ledger at all (none configured) there is no review: nothing is unknown.
    plain = await read_labels(_Cases({"case-closed": closed}), None, ["case-closed"], now=now, expiry_days=7)
    assert plain["case-closed"].review is None and stats.labels_complete(plain)


@pytest.mark.asyncio
async def test_a_reading_is_not_stored_from_a_failed_ledger_read(app_state, monkeypatch):
    """The library chip's stored reading is never refreshed from labels read while the
    review ledger was down (the next refresh, or the Trial view, computes it)."""
    await _settled(app_state)
    meta = await _trial(app_state)

    async def broken() -> Any:
        raise RuntimeError("the review ledger is unreachable")

    monkeypatch.setattr(app_state.real_auto_close_review, "load", broken)
    await _investigate(app_state, ip="203.0.113.98")
    await _drain(app_state)
    (record,) = await _records(app_state, meta)
    assert record.shadow.status == "ok"
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert (current.last_paired, current.last_reading) == (0, None)


# --------------------------------------------------------------------------- #
# Codex follow-up A: a case chunk that cannot be read is unknown, not absent
# --------------------------------------------------------------------------- #
class _FlakyCases(_Cases):
    """Fails every read of a chunk that holds ``bad``."""

    def __init__(self, cases: dict[str, Any], bad: str) -> None:
        super().__init__(cases)
        self.bad = bad

    async def get_many(self, ids: list[str]) -> dict[str, Any]:
        if self.bad in ids:
            raise RuntimeError("the case store is unreachable")
        return await super().get_many(ids)


@pytest.mark.asyncio
async def test_read_labels_marks_an_unread_case_unknown_and_leaves_an_absent_case_out() -> None:
    from app.engine import runbook_trial_stats as stats
    from app.engine.runbook_trial_shadow import read_labels
    from app.models import Case

    def closed(case_id: str) -> Case:
        return Case(case_id=case_id, case_number=case_id.upper(), cluster_signature=f"sig-{case_id}",
                    source_surface="automated_scan", entity={"type": "ip", "value": "198.51.100.7"},
                    status="closed", verdict="FALSE_POSITIVE")

    now = datetime.now(timezone.utc)
    # 500 ids a chunk: the first chunk fails, the second holds one stored case and one
    # the store does not hold.
    first = [f"case-a{i:03d}" for i in range(500)]
    store = _FlakyCases({"case-b-stored": closed("case-b-stored")}, bad="case-a000")
    labels = await read_labels(store, None, [*first, "case-b-stored", "case-b-gone"], now=now, expiry_days=7)
    unknown = labels["case-a123"]
    assert unknown.review == stats.REVIEW_UNKNOWN and not unknown.terminal and not unknown.classified
    assert stats.blinded(unknown) and unknown.can_still_be_labelled
    assert all(labels[cid].review == stats.REVIEW_UNKNOWN for cid in first)
    assert labels["case-b-stored"].terminal and labels["case-b-stored"].review is None
    assert "case-b-gone" not in labels
    assert not stats.labels_complete(labels)
    # Every chunk read: nothing is unknown.
    healthy = await read_labels(_Cases({"case-b-stored": closed("case-b-stored")}), None,
                                ["case-b-stored", "case-b-gone"], now=now, expiry_days=7)
    assert set(healthy) == {"case-b-stored"} and stats.labels_complete(healthy)


@pytest.mark.asyncio
async def test_a_reading_is_not_stored_from_a_failed_case_read(app_state, monkeypatch):
    """The library chip's stored reading is never refreshed from labels read while the
    case store was down."""
    await _settled(app_state)
    meta = await _trial(app_state)

    async def broken(_ids: Any) -> Any:
        raise RuntimeError("the case store is unreachable")

    # Only the bulk read fails (the trial's labels); the live run reads case by case.
    monkeypatch.setattr(app_state._real_cases, "get_many", broken)
    await _investigate(app_state, ip="203.0.113.97")
    await _drain(app_state)
    (record,) = await _records(app_state, meta)
    assert record.shadow.status == "ok"
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert (current.last_paired, current.last_reading) == (0, None)


@pytest.mark.asyncio
@pytest.mark.usefixtures("scored_available")
async def test_the_population_reads_the_facts_the_live_selection_read(app_state, monkeypatch):
    """Under a method other than Rules the trial population is decided on the facts the live
    selection read: the live case's selection facts (the stored ones when the cluster had no
    member events), never a fresh extraction from an empty cluster (review RBS-A8)."""
    from dataclasses import replace

    from app.engine import runbook_select as RS
    from app.models import CaseSelectionFacts, RecordedAiChoice

    snap = (await _snapshots(app_state, ["198.51.100.61"]))[0]
    scored = app_state.prefs.model_copy(update={"runbooks": app_state.prefs.runbooks.model_copy(update={
        "selection": app_state.prefs.runbooks.selection.model_copy(update={"mode": "scored"})})})
    stored = CaseSelectionFacts(recorded_at="2026-12-23T00:00:00Z", rule_names=["Kerberos golden ticket"],
                                source_techniques=["T1558"],
                                ai_choice=RecordedAiChoice(runbook_id="x", confidence="high"))
    live_case = snap.live_case.model_copy(update={"selection_facts": stored})
    emptied = snap.cluster.model_copy(update={"member_events": []}) if hasattr(snap.cluster, "model_copy") else snap.cluster
    snapshot = replace(snap, prefs=scored, live_case=live_case, cluster=emptied)
    seen: list[Any] = []
    real = RS.selection_input_from_cluster

    def spy(*args: Any, **kwargs: Any) -> Any:
        seen.append(kwargs.get("selection_facts"))
        return real(*args, **kwargs)

    monkeypatch.setattr(RS, "selection_input_from_cluster", spy)
    await app_state._real_pipeline.trial_shadow._candidates([], snapshot)  # noqa: SLF001
    assert len(seen) == 1 and seen[0] is not None
    assert seen[0].rule_names == ["Kerberos golden ticket"] and seen[0].source_techniques == ["T1558"]
    assert seen[0].ai_choice is None

"""Round 20 (LOGS SPEC 5.9, 9.1 T2 to T7, LOGS-D15): the investigator log access comparison.

The comparison is a trial with ``subject`` ``investigator_mode`` under the reserved id
``@investigator-logs``. These tests run the real pipeline offline (mock model):

* T2: it samples only first investigations that ran in v1; a v2 live run is skipped
  ``investigator_mode``; it never takes a case a runbook trial sampled (it ranks last); the
  router's benign shortcut is counted identical and never run; it never reads the library;
* T3: no live case is written; the separate investigation's spend is on ``runbook_trial``;
* T6: once the live settings read v2 the comparison ends ``mode_changed`` at the next sampling
  read, with the notice; a separate investigation already running finishes and is recorded;
* T7: the separate investigation runs in v2 with only the live run's own guidance (or none);
  unreadable guidance excludes the pair ``guidance_unavailable``; notices link to the Settings
  anchor; the durable rows target the setting.

The routes (T4, T5) are in ``test_investigator_logs_comparison_routes.py``.
"""

from __future__ import annotations

import asyncio
import json
from typing import Any

import pytest

from app.constants import AUDIT_INDEX, INVESTIGATOR_MODE_TRIAL_ID, RUNBOOK_TRIAL_LEDGER_SURFACE, USAGE_INDEX
from app.engine import investigator_mode_trial as MT
from app.engine import runbook_trial as RT
from app.engine import runbook_trial_shadow as SH
from app.models import RunbookTrialSettings
from app.utils import iso_now

from tests.test_runbook_trial_shadow import (
    _drain,
    _investigate,
    _rows,
    _settled,
    _snapshots,
    _trial,
)


@pytest.fixture(autouse=True)
def _fresh_read_state() -> Any:
    """Each test starts with the process read state empty: the read limiter's buckets, the field
    capabilities cache (keyed by source id, so an earlier test's ``elasticsearch`` fields would
    decide whether this one's opening read can search an IP) and the index lists."""
    from app.connectors.elastic import clear_field_caps_cache
    from app.engine import log_explore
    from app.engine import source_read_limiter as srl

    def clear() -> None:
        srl.LIMITER.reset()
        clear_field_caps_cache()
        log_explore.clear_index_lists()

    clear()
    yield
    clear()


V2_SECTION = "## Reading the logs"


async def _comparison(state, *, settings: RunbookTrialSettings | None = None, actor: str = "admin"):
    """An active comparison, straight in the store (the routes are tested apart). It starts
    now (ruling I46): a fixed start date ran into the trial's 90-day limit (``max_days``),
    which ended sampling from 16 March 2027 and failed the cases that sample."""
    config = state.prefs.runbooks.trial
    meta = MT.new_meta(
        trial_id=RT.new_trial_id(), actor=actor,
        settings=settings or MT.settings_for(config, target_pairs=100, min_days=14, max_cases_per_day=20)
        .model_copy(update={"sample_rate": 1.0}),
        now=iso_now(),
    )
    await state.real_runbook_trials.start(meta, max_active=int(config.max_active_trials))
    state.real_trial_shadows.note_trials_changed()
    return meta


async def _mode_records(state):
    meta = await state.real_runbook_trials.current(INVESTIGATOR_MODE_TRIAL_ID)
    trial_id = meta.trial_id if meta is not None else (
        await state.real_runbook_trials.load_trial_doc(INVESTIGATOR_MODE_TRIAL_ID)).history[0].trial_id
    return await state.real_runbook_trials.records(trial_id)


async def _set_mode(state, mode: str) -> None:
    prefs = state.prefs
    await state.update_prefs(prefs.model_copy(update={
        "investigator_logs": prefs.investigator_logs.model_copy(update={"mode": mode})}))


def test_the_comparison_meta_is_the_reserved_trial() -> None:
    meta = MT.new_meta(trial_id="trial-0123456789ab", actor="a",
                       settings=RunbookTrialSettings(), now="2026-12-16T00:00:00Z")
    assert meta.runbook_id == INVESTIGATOR_MODE_TRIAL_ID == "@investigator-logs"
    assert meta.subject == "investigator_mode" and meta.version == 2 and meta.content_hash == ""
    assert MT.is_mode_trial(meta) and not MT.is_mode_trial(meta.model_copy(update={
        "subject": "runbook", "runbook_id": "op-trial"}))
    # A stored trial without the field reads as a runbook trial.
    from app.models import RunbookTrialMeta

    legacy = RunbookTrialMeta.model_validate({"trial_id": "t", "runbook_id": "op", "version": 1})
    assert legacy.subject == "runbook"
    settings = MT.settings_for(SimpleConfig(), target_pairs=60, min_days=7, max_cases_per_day=9)
    assert settings.sample_rate is None and settings.lookup_dry_run is False
    assert (settings.target_pairs, settings.min_days, settings.max_cases_per_day) == (60, 7, 9)
    assert MT.target().model_dump() == {"type": "setting", "id": "investigator_logs",
                                        "label": "Investigator log access", "revision": None}


class SimpleConfig:
    max_days = 90
    disagreement_review = True


# --------------------------------------------------------------------------- #
# T2, T3, T7: sampling, isolation and guidance
# --------------------------------------------------------------------------- #
@pytest.mark.asyncio
async def test_a_v1_first_investigation_gets_a_v2_separate_investigation_and_the_live_case_is_untouched(
    app_state, mock_provider,
):
    await _settled(app_state)
    meta = await _comparison(app_state)
    calls_before = len(mock_provider.calls)
    live = await _investigate(app_state, ip="203.0.113.81")
    stored = (await app_state._real_cases.get(live.case_id)).model_dump(mode="json")
    await _drain(app_state)

    # T3: the live case is exactly what the live run left (#3).
    assert (await app_state._real_cases.get(live.case_id)).model_dump(mode="json") == stored
    (record,) = await _mode_records(app_state)
    assert record.trial_id == meta.trial_id and record.case_id == live.case_id
    assert record.shadow.status == "ok" and record.excluded is False and record.tier == MT.MODE_TRIAL_TIER
    investigator = [c for c in mock_provider.calls[calls_before:] if c["role"] == "investigator"]
    systems = [c["messages"][0]["content"] for c in investigator]
    # The live run in v1, the separate investigation in v2 (the mode it trials).
    assert len(systems) == 2 and V2_SECTION not in systems[0] and V2_SECTION in systems[1]
    # The separate investigation's spend is on the trial surface (#6), none on the live case.
    shadow_id = record.shadow.shadow_case_id
    assert shadow_id and shadow_id != live.case_id and await app_state._real_cases.get(shadow_id) is None
    usage = [r for r in _rows(app_state.es, USAGE_INDEX) if r.get("case_id") == shadow_id]
    assert usage and {r["surface"] for r in usage} == {RUNBOOK_TRIAL_LEDGER_SURFACE}
    # T7: every durable row of the separate investigation targets the setting.
    for action in ("runbook.trial_shadow_run", "runbook.trial_shadow_read"):
        rows = [r for r in _rows(app_state.es, AUDIT_INDEX) if r.get("action") == action]
        assert rows, action
        assert all(r["target"]["type"] == "setting" and r["target"]["id"] == "investigator_logs"
                   for r in rows), action
    current = await app_state.real_runbook_trials.current(INVESTIGATOR_MODE_TRIAL_ID)
    assert current.counters.population == 1 and current.counters.sampled == 1 and current.counters.recorded == 1


@pytest.mark.asyncio
async def test_a_live_run_that_did_not_run_in_v1_is_skipped_investigator_mode(app_state):
    await _settled(app_state)
    meta = await _comparison(app_state)
    (snap,) = await _snapshots(app_state, ["203.0.113.82"])
    from dataclasses import replace

    v2_snap = replace(snap, investigator_mode="v2")
    assert await app_state.real_trial_shadows.consider(v2_snap) is None
    assert await _mode_records(app_state) == []
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert current.counters.population == 1 and current.counters.sampled == 0
    assert current.counters.skipped == {"investigator_mode": 1}


@pytest.mark.asyncio
async def test_it_never_takes_a_case_a_runbook_trial_sampled(app_state):
    await _settled(app_state)
    runbook = await _trial(app_state)
    mode = await _comparison(app_state)
    await _investigate(app_state, ip="203.0.113.83")
    await _drain(app_state)
    runbook_records = await app_state.real_runbook_trials.records(runbook.trial_id)
    assert len(runbook_records) == 1
    assert await _mode_records(app_state) == []
    current = await app_state.real_runbook_trials.current(mode.runbook_id)
    assert current.counters.skipped == {"another_trial": 1}


@pytest.mark.asyncio
async def test_a_benign_shortcut_is_counted_identical_and_never_run(app_state, mock_provider):
    await _settled(app_state)
    mode = await _comparison(app_state)
    (snap,) = await _snapshots(app_state, ["203.0.113.84"], benign=True, mock_provider=mock_provider)
    calls_before = len(mock_provider.calls)
    await app_state.real_trial_shadows.consider(snap)
    assert len(mock_provider.calls) == calls_before
    assert await _mode_records(app_state) == []
    current = await app_state.real_runbook_trials.current(mode.runbook_id)
    assert current.counters.identical == 1 and current.counters.recorded == 0


@pytest.mark.asyncio
async def test_sampling_never_reads_the_library_for_the_comparison(app_state):
    await _settled(app_state)
    await _comparison(app_state)
    env = app_state.real_trial_shadows.env
    reads: list[str] = []
    real_library = env.library

    class _Watch:
        def __init__(self, inner: Any) -> None:
            self.inner = inner

        async def get(self, runbook_id: str) -> Any:
            reads.append(runbook_id)
            return await self.inner.get(runbook_id)

    env.library = lambda: _Watch(real_library())
    try:
        (snap,) = await _snapshots(app_state, ["203.0.113.85"])
        await app_state.real_trial_shadows.consider(snap)
    finally:
        env.library = real_library
    assert INVESTIGATOR_MODE_TRIAL_ID not in reads


@pytest.mark.asyncio
async def test_the_separate_investigation_gets_only_the_live_runs_guidance(app_state):
    await _settled(app_state)
    await _comparison(app_state)
    (snap,) = await _snapshots(app_state, ["203.0.113.86"])
    job = SH.ShadowJob(snapshot=snap, trial=await app_state.real_runbook_trials.current(INVESTIGATOR_MODE_TRIAL_ID),
                       record_id="rbt-0000000000000001", definition=None, replaces=None, origin="operator",
                       generation=0)
    env = app_state.real_trial_shadows.env
    job.guidance = await MT.resolve_incumbent(catalog=await env.catalog(), library=env.library(),
                                              incumbent=snap.incumbent)
    stack = SH.TrialStack(env=env, job=job, gateway=app_state.gateway)
    try:
        entries = await stack._catalog_provider()  # noqa: SLF001
        assert stack.prefs.investigator_logs.mode == "v2"
        if snap.incumbent:
            (entry,) = entries
            assert (entry.id, entry.version) == (snap.incumbent["runbook_id"], snap.incumbent["version"])
        else:
            assert entries == ()
    finally:
        await stack.aclose()


@pytest.mark.asyncio
async def test_guidance_resolution_reads_the_catalog_then_the_builtins_then_the_library() -> None:
    from app.engine.runbook_match import MatchableRunbook
    from app.engine.runbook_model import BUILTIN_RUNBOOK_IDS, builtin_runbook

    builtin = builtin_runbook(BUILTIN_RUNBOOK_IDS[0])
    assert builtin is not None
    live_entry = MatchableRunbook(id="op-a", version=3, definition=builtin.definition, origin="operator")

    class _Library:
        def __init__(self, *, fail: bool = False) -> None:
            self.fail = fail

        async def get(self, runbook_id: str) -> Any:
            if self.fail:
                raise RuntimeError("down")
            return None

    # No guidance: nothing to pin.
    assert await MT.resolve_incumbent(catalog=(), library=_Library(), incumbent=None) is None
    # The live catalog's entry at that version.
    assert await MT.resolve_incumbent(catalog=(live_entry,), library=_Library(),
                                      incumbent={"runbook_id": "op-a", "version": 3}) is live_entry
    # A built-in at its version.
    entry = await MT.resolve_incumbent(catalog=(), library=_Library(),
                                       incumbent={"runbook_id": builtin.id, "version": builtin.version})
    assert entry.id == builtin.id and entry.origin == "builtin"
    # An operator version that is no longer stored, or a library that cannot be read.
    with pytest.raises(MT.GuidanceUnavailable):
        await MT.resolve_incumbent(catalog=(live_entry,), library=_Library(),
                                   incumbent={"runbook_id": "op-a", "version": 2})
    with pytest.raises(MT.GuidanceUnavailable):
        await MT.resolve_incumbent(catalog=(), library=_Library(fail=True),
                                   incumbent={"runbook_id": "op-b", "version": 1})


@pytest.mark.asyncio
async def test_unreadable_guidance_excludes_the_pair(app_state, monkeypatch):
    await _settled(app_state)
    await _comparison(app_state)

    async def unreadable(**_kwargs: Any) -> Any:
        raise MT.GuidanceUnavailable("gone")

    monkeypatch.setattr(MT, "resolve_incumbent", unreadable)
    await _investigate(app_state, ip="203.0.113.87")
    await _drain(app_state)
    (record,) = await _mode_records(app_state)
    assert record.excluded is True and record.exclusion_reason == "guidance_unavailable"
    current = await app_state.real_runbook_trials.current(INVESTIGATOR_MODE_TRIAL_ID)
    assert current.counters.excluded == {"guidance_unavailable": 1}


def test_classify_reads_the_guidance_for_the_comparison() -> None:
    from types import SimpleNamespace

    meta = MT.new_meta(trial_id="trial-0123456789ab", actor="a", settings=RunbookTrialSettings(),
                       now="2026-12-16T00:00:00Z")
    guidance = SimpleNamespace(id="op-a", version=3)
    case = SimpleNamespace(error=None)
    seen = SH.ShadowObservation(selected_id="op-a", selected_version=3, selected_used=True)
    assert SH.classify(case=case, crashed=False, observed=seen, gateway_errors=[], guard_tripped=None,
                       trial=meta, guidance=guidance) == ("ok", None)
    other = SH.ShadowObservation(selected_id="op-b", selected_version=1, selected_used=True)
    assert SH.classify(case=case, crashed=False, observed=other, gateway_errors=[], guard_tripped=None,
                       trial=meta, guidance=guidance) == ("ok", "guidance_unavailable")
    # No guidance on the live run: the separate investigation selected none.
    assert SH.classify(case=case, crashed=False, observed=SH.ShadowObservation(), gateway_errors=[],
                       guard_tripped=None, trial=meta, guidance=None) == ("ok", None)


# --------------------------------------------------------------------------- #
# T6: the self-healing end, and T7: the notices
# --------------------------------------------------------------------------- #
@pytest.mark.asyncio
async def test_switching_to_v2_ends_the_comparison_at_the_next_sampling_read_with_the_notice(app_state):
    await _settled(app_state)
    meta = await _comparison(app_state, actor="admin")
    await _set_mode(app_state, "v2")
    await _investigate(app_state, ip="203.0.113.88")
    await _drain(app_state)
    doc = await app_state.real_runbook_trials.load_trial_doc(INVESTIGATOR_MODE_TRIAL_ID)
    assert doc.current is None
    (ended,) = doc.history
    assert ended.trial_id == meta.trial_id and ended.end_reason == "mode_changed" and ended.phase == "ended"
    assert await app_state.real_runbook_trials.records(meta.trial_id) == []
    notices, _total = await app_state._real_inbox.list_for_user("admin")  # noqa: SLF001
    (notice,) = [n for n in notices if (n.ref or {}).get("event") == "mode_changed"]
    assert notice.title == MT.MODE_CHANGED_TITLE and notice.body == MT.MODE_CHANGED_BODY
    # The form the Console's router reads (``settingsSectionHash``), not a second shape
    # (review LOGS2-X15).
    assert notice.url == MT.SETTINGS_URL == "/settings?s=advanced&a=advanced-investigator-logs"


@pytest.mark.asyncio
async def test_a_separate_investigation_in_flight_finishes_and_is_recorded_after_the_end(app_state, monkeypatch):
    await _settled(app_state)
    meta = await _comparison(app_state)
    started = asyncio.Event()
    release = asyncio.Event()
    real_investigate = SH.TrialStack.investigate

    async def slow(self: Any) -> Any:
        started.set()
        await release.wait()
        return await real_investigate(self)

    monkeypatch.setattr(SH.TrialStack, "investigate", slow)
    await _investigate(app_state, ip="203.0.113.89")
    await asyncio.wait_for(started.wait(), timeout=30)
    # The mode changes and a later sampling read ends the comparison while the first runs.
    await _set_mode(app_state, "v2")
    ended = await MT.end_if_mode_changed(
        app_state.real_runbook_trials, await app_state.real_runbook_trials.current(meta.runbook_id),
        app_state.prefs, at=iso_now(), env=app_state.real_trial_shadows.env)
    assert ended is not None and ended.end_reason == "mode_changed"
    release.set()
    await _drain(app_state)
    (record,) = await app_state.real_runbook_trials.records(meta.trial_id)
    assert record.shadow.status == "ok" and record.excluded is False


@pytest.mark.asyncio
async def test_the_comparisons_notices_link_to_settings_and_name_the_comparison(app_state):
    await _settled(app_state)
    meta = await _comparison(app_state, actor="admin")
    env = app_state.real_trial_shadows.env
    complete = meta.model_copy(update={"phase": "complete"})
    await SH.notify_complete(env, complete)
    await SH.notify_reading(env, meta, "trial_ahead")
    notices, _total = await app_state._real_inbox.list_for_user("admin")  # noqa: SLF001
    by_event = {(n.ref or {}).get("event"): n for n in notices}
    assert by_event["complete"].title == MT.COMPLETE_TITLE and by_event["complete"].body == MT.COMPLETE_BODY
    assert by_event["reading"].title == "The investigator log comparison now reads Reading all sources ahead"
    assert all(n.url == MT.SETTINGS_URL for n in by_event.values())
    assert "runbook" not in json.dumps([n.title + n.body for n in by_event.values()]).lower()


@pytest.mark.asyncio
async def test_a_starter_without_the_settings_grant_gets_no_figures(app_state):
    await _settled(app_state)
    meta = await _comparison(app_state, actor="viewer")
    env = app_state.real_trial_shadows.env

    async def no_access(_username: str) -> str:
        return SH.RECIPIENT_NO_ACCESS

    env.mode_recipient_access = no_access
    try:
        await SH.notify_complete(env, meta.model_copy(update={"phase": "complete"}))
        assert await SH.notify_missed_threat(env, meta) is False
        assert await SH.notify_mode_changed(env, meta) is False
    finally:
        env.mode_recipient_access = app_state._mode_trial_recipient_access  # noqa: SLF001
    notices, _total = await app_state._real_inbox.list_for_user("viewer")  # noqa: SLF001
    (notice,) = notices
    assert notice.body == MT.COMPLETE_BODY_NO_ACCESS


@pytest.mark.asyncio
async def test_the_mode_trial_recipient_check_reads_settings_and_cases(app_state):
    # Sign-in off: everyone reads (the route allows it).
    assert await app_state._mode_trial_recipient_access("anyone") == "reads"  # noqa: SLF001

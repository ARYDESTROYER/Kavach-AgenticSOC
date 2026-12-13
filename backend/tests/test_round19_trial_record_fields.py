"""Round 19 TRIAL: the record fields and write points (SPEC 4.6.2, 4.9).

A separate investigation's record carries the live case's severity, source and entity
kind, the live run's calls and tokens (its ledger rows joined by surface, pipeline
roles and the run's window, reconciled with its cost) and tool kinds (its audit rows by
run id), and the separate investigation's tool kinds; the trial counters add spend by
model and role and the Lookup dry run by step. The byte bounds hold with the stated
worst-case inputs; Round 17 documents load unchanged; the day snapshot and
``reading_at`` are written only when they change; the reading notice is sent once per
new reading, never to a scoped starter and never beside a missed-threat notice.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any

import pytest

from app.constants import AUDIT_INDEX, USAGE_INDEX
from app.engine import runbook_trial as RT
from app.engine import runbook_trial_shadow as SH
from app.models import (
    RunbookStep,
    RunbookTrialCounters,
    RunbookTrialIncumbent,
    RunbookTrialLiveArm,
    RunbookTrialLookupCounts,
    RunbookTrialMeta,
    RunbookTrialRecord,
    RunbookTrialShadowArm,
    RunbookTrialSpendCell,
)
from app.stores.runbook_trials import HISTORY_MAX, PAGE_MAX_BYTES, RECORDS_PER_PAGE, RecordsPage, TrialDoc

from tests.test_runbook_trial_shadow import _drain, _investigate, _records, _rows, _settled, _trial

START = datetime(2026, 12, 13, 10, 0, tzinfo=timezone.utc)


# --------------------------------------------------------------------------- #
# End to end: the write points
# --------------------------------------------------------------------------- #
@pytest.mark.asyncio
async def test_a_record_carries_the_round_19_fields(app_state):
    await _settled(app_state)
    meta = await _trial(app_state)
    live = await _investigate(app_state)
    await _drain(app_state)
    (record,) = await _records(app_state, meta)
    assert record.entity_kind == "ip" and record.severity
    assert record.source_id == (live.source_id or None)
    # The live run's calls and tokens: its pipeline rows on its surface.
    rows = [r for r in _rows(app_state.es, USAGE_INDEX) if r.get("case_id") == live.case_id
            and r.get("role") in ("router", "investigator", "formatter")]
    assert record.live.calls == len(rows) and record.live.tokens == sum(int(r.get("total_tokens") or 0) for r in rows)
    # The live run's tool kinds, from its audit rows by run id.
    run_tools = [r for r in _rows(app_state.es, AUDIT_INDEX)
                 if r.get("case_id") == live.case_id and r.get("action_type") == "tool_call"]
    assert record.live.tools == RT.clamp_tools({r.get("tool_name"): 1 for r in run_tools}) or {}
    assert record.shadow.tools is not None
    current = await app_state.real_runbook_trials.current(meta.runbook_id)
    assert current.counters.spend_usd == pytest.approx(record.shadow.cost_usd)
    assert sum(cell.calls for cell in current.counters.roles.values()) == record.shadow.calls
    assert sum(cell.calls for cell in current.counters.models.values()) == record.shadow.calls


# --------------------------------------------------------------------------- #
# The live arm's ledger join (deviation D-b)
# --------------------------------------------------------------------------- #
def _row(ts: datetime, *, surface: str = "automated_scan", role: str = "investigator", cost: float = 0.01,
         tokens: int = 1_000) -> dict[str, Any]:
    return {"ts": ts.isoformat(), "surface": surface, "role": role, "cost": cost, "total_tokens": tokens,
            "case_id": "case-1"}


def test_the_join_keeps_only_the_live_runs_pipeline_rows() -> None:
    rows = [
        _row(START + timedelta(seconds=1), role="router", tokens=500),
        _row(START + timedelta(seconds=20)),
        _row(START + timedelta(seconds=30), role="formatter", tokens=200),
        # Case chat inside the window: another role.
        _row(START + timedelta(seconds=25), surface="chat", role="chat", tokens=9_000),
        # The trial's own surface with the live case id inside the window.
        _row(START + timedelta(seconds=26), surface="runbook_trial", tokens=8_000),
        # Runbook AI help on the case.
        _row(START + timedelta(seconds=27), surface="runbooks", role="runbook_ai", tokens=7_000),
        # A re-investigation after the window.
        _row(START + timedelta(seconds=200)),
    ]
    calls, tokens = SH.live_usage_join(rows, surface="automated_scan", started_at=START, seconds=40.0,
                                       cost_usd=0.03)
    assert (calls, tokens) == (3, 1_700)
    # A cost that does not add up reads "not recorded".
    assert SH.live_usage_join(rows, surface="automated_scan", started_at=START, seconds=40.0,
                              cost_usd=0.05) == (None, None)


def test_tool_kinds_fold_into_the_allowlist() -> None:
    assert RT.tool_kind("es_query") == "es_query" and RT.tool_kind("lookup:x") == "other"
    assert RT.clamp_tools({"es_query": 2, "mystery": 1, "another": 2, "enrich": 0}) == {"es_query": 2, "other": 3}
    assert RT.clamp_tools({"es_query": 50_000}) == {"es_query": RT.TRIAL_COUNT_MAX}
    assert RT.clamp_tools(None) is None


def test_spend_folds_models_beyond_eight_and_late_lookup_steps() -> None:
    steps = [RunbookStep(id=f"s{i:02d}", phase="triage", kind="lookup", title=f"Step {i}",
                         lookup={"tool": "log_stats"}) for i in range(14)]
    definition = SimpleNamespace(steps=steps)
    meta = RunbookTrialMeta(trial_id="trial-0123456789ab", runbook_id="op", version=1)
    for i in range(10):
        rows = [{"model": f"model-{i}", "role": "investigator", "total_tokens": 10, "cost": 0.01}]
        update = SH._spend_update(cost=0.01, usage_rows=rows, step_statuses={}, definition=definition)  # noqa: SLF001
        meta = SH._count_spend(meta, update)  # noqa: SLF001
    assert len(meta.counters.models) == 9 and meta.counters.models["other"].calls == 2
    assert meta.counters.spend_usd == pytest.approx(0.10)
    statuses = {"s00": "ok", "s12": "empty", "s13": "error"}
    meta = SH._count_spend(meta, SH._spend_update(  # noqa: SLF001
        cost=0.0, usage_rows=[], step_statuses=statuses, definition=definition))
    assert meta.counters.lookup_steps["s00"]["ok"] == 1
    assert meta.counters.lookup_steps["other"] == {"ok": 0, "empty": 1, "partial": 0, "error": 1,
                                                   "not_applicable": 0}


# --------------------------------------------------------------------------- #
# Clamps at write and the byte bounds (SPEC 4.3, 4.9)
# --------------------------------------------------------------------------- #
def _worst_record(ids: int = 64) -> RunbookTrialRecord:
    long_float = 0.12345678901234568
    arm_tools = {"es_query": 9_999, "enrich": 9_999, "rag_retrieve": 9_999, "other": 9_999}
    return RunbookTrialRecord(
        record_id="rbt-0123456789abcdef", trial_id="trial-0123456789ab", case_id="c" * ids,
        case_number="N" * RT.TRIAL_CASE_NUMBER_MAX_CHARS, sampled_at="2026-12-13T10:00:00.123456Z",
        day="2026-12-13", rate=long_float, score=long_float, rule="r" * 256, tier=3,
        severity="s" * RT.TRIAL_SEVERITY_MAX_CHARS, source_id="x" * RT.TRIAL_SOURCE_ID_MAX_CHARS,
        entity_kind="e" * RT.TRIAL_ENTITY_KIND_MAX_CHARS,
        incumbent=RunbookTrialIncumbent(runbook_id="i" * 64, version=9_999, status="matched"),
        live=RunbookTrialLiveArm(
            verdict="NEEDS_HUMAN", confidence=long_float, risk_score=99.12345678901234, status="t" * 24,
            action="escalate", offline_action="escalate", cost_usd=long_float, seconds=12345.678,
            runbook_consulted=True, consultation_path="p" * 32, calls=9_999, tokens=99_999_999, tools=arm_tools,
        ),
        shadow=RunbookTrialShadowArm(
            status="timeout", shadow_case_id="s" * ids, verdict="NEEDS_HUMAN", confidence=long_float,
            risk_score=99.12345678901234, action="escalate", cost_usd=long_float, calls=9_999,
            tokens=99_999_999, seconds=12345.678, runbook_consulted=True, consultation_path="p" * 32,
            retrieval_observation_status="not_measured", tools=arm_tools,
        ),
        lookups=RunbookTrialLookupCounts(ok=9_999, empty=9_999, partial=9_999, error=9_999, not_applicable=9_999),
        excluded=True, exclusion_reason="trial_lost_match", review_id="r" * 36,
    )


def _record_bytes(item: RunbookTrialRecord) -> int:
    empty = len(RecordsPage("trial-0123456789ab", 7).to_json().encode("utf-8"))
    one = len(RecordsPage("trial-0123456789ab", 7, [item]).to_json().encode("utf-8"))
    return one - empty


def test_a_worst_case_record_keeps_250_to_a_page() -> None:
    size = _record_bytes(_worst_record())
    print(f"worst-case record: {size} B (64-character ids); limit {PAGE_MAX_BYTES // RECORDS_PER_PAGE} B")
    assert size <= 2_097
    page = RecordsPage("trial-0123456789ab", 7, [_worst_record() for _ in range(RECORDS_PER_PAGE)])
    assert len(page.to_json().encode("utf-8")) <= PAGE_MAX_BYTES
    # Longer ids spill to the next page, as long multi-byte rules do.
    print(f"with 128-character ids: {_record_bytes(_worst_record(128))} B")


def test_a_typical_record_stays_small() -> None:
    typical = RunbookTrialRecord(
        record_id="rbt-0123456789abcdef", trial_id="trial-0123456789ab", case_id="case-" + "a" * 32,
        case_number="CASE-000123", sampled_at="2026-12-13T10:00:00Z", day="2026-12-13", rate=1.0, score=0.42,
        rule="linux_auth", tier=1, severity="high", source_id="elastic-main", entity_kind="ip",
        live=RunbookTrialLiveArm(verdict="FALSE_POSITIVE", confidence=0.93, risk_score=40.0, status="closed",
                                 action="close", offline_action="close", cost_usd=0.012, seconds=42.1,
                                 runbook_consulted=True, consultation_path="investigator", calls=4,
                                 tokens=8_200, tools={"enrich": 1, "es_query": 2}),
        shadow=RunbookTrialShadowArm(status="ok", shadow_case_id="case-" + "b" * 32, verdict="FALSE_POSITIVE",
                                     confidence=0.95, risk_score=40.0, action="close", cost_usd=0.013, calls=4,
                                     tokens=7_800, seconds=39.2, runbook_consulted=True,
                                     consultation_path="investigator", retrieval_observation_status="measured",
                                     tools={"enrich": 1, "es_query": 3}),
    )
    assert _record_bytes(typical) < 1_600


_SKIPS = ("trials_off", "not_collecting", "max_days", "record_bound", "reinvestigation", "ineligible_live",
          "already_recorded", "another_trial", "above_rate", "cap_trial", "cap_global", "spend_cap", "headroom",
          "queue_full")
_EXCLUSIONS = ("policy_drift", "trial_lost_match", "lost_on_restart", "failed", "timeout", "budget", "kill_switch",
               "spend_cap", "headroom", "reset", "trial_ended", "demo_paused")


def _max_meta(n: int, note: int, *, skips: int = len(_SKIPS), exclusions: int = len(_EXCLUSIONS)) -> RunbookTrialMeta:
    cell = RunbookTrialSpendCell(calls=999_999, tokens=999_999_999, cost_usd=1234.123456)
    counters = RunbookTrialCounters(
        population=99_999, sampled=99_999, recorded=2_000, identical=99_999,
        excluded={r: 9_999 for r in _EXCLUSIONS[:exclusions]},
        skipped={r: 9_999 for r in _SKIPS[:skips]},
        cap_days=365, spend_usd=1234.123456,
        lookup_steps={("k" * 63) + f"{i:x}"[-1]: {"ok": 9_999, "empty": 9_999, "partial": 9_999, "error": 9_999,
                                                 "not_applicable": 9_999} for i in range(12)}
        | {"other": {"ok": 9_999, "empty": 9_999, "partial": 9_999, "error": 9_999, "not_applicable": 9_999}},
        models={("m" * 62) + f"{i:02d}": cell for i in range(8)} | {"other": cell},
        roles={name: cell for name in ("router", "investigator", "formatter", "embedding", "chat", "overview")},
    )
    return RunbookTrialMeta(
        trial_id=f"trial-{n:012x}", runbook_id="r" * 64, version=99, content_hash="a" * 64, phase="ended",
        started_at="2026-12-13T10:00:00.123456Z", started_by="u" * 128, ended_at="2026-12-13T10:00:00.123456Z",
        ended_by="u" * 128, end_reason="version_changed", end_note="n" * note, counters=counters,
        last_reading="not_enough_evidence", last_paired=2_000, reading_at="2026-12-13T10:00:00.123456Z",
        origin="returned", returned_from_version=98, meanwhile="previous", restored_version=97,
        published_from_trial="trial-0123456789ab", notified_complete=True, notified_missed_threat=True,
        notified_reading="no_clear_difference",
    )


@pytest.mark.parametrize(("note", "skips", "exclusions", "kept"), [
    # Every map at its maximum, every skip and exclusion reason counted (measured: the
    # meta is about 5,450 B without its note; HANDOFF-part2 records the deviation).
    (500, 14, 12, 10), (5_000, 14, 12, 5),
    # The spec's stated inputs (about 5,030 B: the maps at their maximum, half the skip
    # and exclusion reasons counted).
    (5_000, 7, 6, 6),
])
def test_a_trial_document_keeps_enough_ended_trials_at_maximal_maps(note, skips, exclusions, kept) -> None:
    meta = _max_meta(0, note, skips=skips, exclusions=exclusions)
    print(f"meta with a {note}-character note: {len(json.dumps(meta.model_dump(mode='json')))} B")
    current = meta.model_copy(update={"phase": "collecting", "end_note": None})
    doc = TrialDoc(runbook_id="r" * 64, current=current,
                   history=[_max_meta(i + 1, note, skips=skips, exclusions=exclusions) for i in range(HISTORY_MAX)])
    doc.to_json()
    assert len(doc.history) >= kept


def test_all_twenty_typical_ended_trials_fit() -> None:
    cell = RunbookTrialSpendCell(calls=40, tokens=31_000, cost_usd=0.4)
    counters = RunbookTrialCounters(population=400, sampled=120, recorded=110, skipped={"above_rate": 280},
                                    models={"model-a": cell, "model-b": cell},
                                    roles={"router": cell, "investigator": cell, "formatter": cell},
                                    lookup_steps={f"step-{i}": {"ok": 3, "empty": 1, "partial": 0, "error": 0,
                                                                "not_applicable": 0} for i in range(3)})
    history = [RunbookTrialMeta(trial_id=f"trial-{i:012x}", runbook_id="op-brute", version=i + 1,
                                content_hash="a" * 64, phase="ended", started_at="2026-12-01T10:00:00Z",
                                started_by="pat", ended_at="2026-12-13T10:00:00Z", ended_by="pat",
                                end_reason="stopped", end_note="Enough evidence.", counters=counters)
               for i in range(HISTORY_MAX)]
    doc = TrialDoc(runbook_id="op-brute", current=None, history=history)
    doc.to_json()
    assert len(doc.history) == HISTORY_MAX


def test_round_17_documents_load_unchanged() -> None:
    old_record = {
        "record_id": "rbt-0123456789abcdef", "trial_id": "trial-0123456789ab", "case_id": "case-1",
        "rule": "linux_auth", "tier": 1, "live": {"verdict": "FALSE_POSITIVE", "action": "close", "cost_usd": 0.1},
        "shadow": {"status": "ok", "verdict": "FALSE_POSITIVE", "action": "close", "calls": 3, "tokens": 900},
    }
    record = RunbookTrialRecord.model_validate(old_record)
    assert record.severity is None and record.live.calls is None and record.live.tools is None
    assert record.shadow.tools is None
    old_meta = {"trial_id": "trial-0123456789ab", "runbook_id": "op", "version": 2,
                "counters": {"population": 3, "sampled": 2}}
    meta = RunbookTrialMeta.model_validate(old_meta)
    assert meta.origin == "start" and meta.reading_at is None and meta.counters.spend_usd == 0.0
    assert meta.counters.models == {} and meta.notified_reading is None


# --------------------------------------------------------------------------- #
# The day snapshot and reading_at are written only when they change
# --------------------------------------------------------------------------- #
class _DayStore:
    def __init__(self) -> None:
        self.docs: dict[str, Any] = {}
        self.writes = 0

    async def load_day(self, day: str) -> Any:
        from app.stores.runbook_trials import DayDoc

        return self.docs.get(day) or DayDoc(day=day)

    async def update_day(self, day: str, change: Any) -> Any:
        self.writes += 1
        self.docs[day] = change(await self.load_day(day))
        return self.docs[day]


def _figures(reading: str, paired: int, b: int, c: int) -> Any:
    return SimpleNamespace(disagreements=SimpleNamespace(paired=paired), test=SimpleNamespace(b=b, c=c),
                           reading=SimpleNamespace(reading=reading))


@pytest.mark.asyncio
async def test_the_day_snapshot_is_written_only_when_it_changes() -> None:
    store = _DayStore()
    meta = RunbookTrialMeta(trial_id="trial-0123456789ab", runbook_id="op", version=1)
    for _ in range(3):
        await SH.record_day_snapshot(store, meta, _figures("not_enough_evidence", 4, 1, 0), now=START,
                                     day="2026-12-13")
    assert store.writes == 1
    await SH.record_day_snapshot(store, meta, _figures("not_enough_evidence", 5, 1, 0), now=START, day="2026-12-13")
    assert store.writes == 2
    snap = store.docs["2026-12-13"].trials[meta.trial_id]["snap"]
    assert snap == {"at": "2026-12-13T10:00:00Z", "paired": 5, "b": 1, "c": 0, "reading": "not_enough_evidence"}


def test_reading_at_is_stored_only_when_the_reading_moves() -> None:
    from fastapi.testclient import TestClient

    from app.api.routes_runbook_trials import invalidate_trial_views

    from tests.round19_trial_helpers import start_trial
    from tests.test_runbook_trial_api import _app

    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        start_trial(client, "acme-reading")
        state = client.app.state.tlsoc
        assert client.get("/api/runbooks/acme-reading/trial").status_code == 200
        first = client.portal.call(state.runbook_trials.current, "acme-reading")
        assert first.reading_at is not None and first.last_reading == "not_enough_evidence"
        invalidate_trial_views()
        assert client.get("/api/runbooks/acme-reading/trial").status_code == 200
        second = client.portal.call(state.runbook_trials.current, "acme-reading")
        assert second.reading_at == first.reading_at


# --------------------------------------------------------------------------- #
# The reading notice
# --------------------------------------------------------------------------- #
class _Env:
    def __init__(self, access: str | None) -> None:
        self.sent: list[Any] = []
        self.marked: list[str] = []
        self._access = access
        env = self

        class Inbox:
            async def append(self, notice: Any) -> None:
                env.sent.append(notice)

        class Store:
            async def update_current(self, runbook_id: str, trial_id: str, change: Any) -> Any:
                meta = change(RunbookTrialMeta(trial_id=trial_id, runbook_id=runbook_id, version=1))
                env.marked.append(meta.notified_reading)
                return meta

        class Library:
            async def get(self, runbook_id: str) -> Any:
                from app.engine.runbook_catalog import new_version
                from app.engine.runbook_model import builtin_runbook
                from app.stores.runbook_library import StoredRunbook, StoredRunbookRecord

                defn = builtin_runbook("brute-force-password-spray").definition.model_copy(update={"id": "op"})
                doc = StoredRunbook(id="op", versions=[new_version(defn, number=1, state="published",
                                                                   author="a", now="t")])
                return StoredRunbookRecord(runbook=doc, revision=1)

        self.inbox = lambda: Inbox()
        self.store = lambda: Store()
        self.library = lambda: Library()
        self.bus = lambda: None

        async def access(_name: str, _public: bool) -> str:
            if env._access is None:
                raise RuntimeError("cannot read")
            return env._access

        self.recipient_access = access


def _meta(**update: Any) -> RunbookTrialMeta:
    return RunbookTrialMeta(trial_id="trial-0123456789ab", runbook_id="op", version=5, started_by="pat").model_copy(
        update=update)


@pytest.mark.asyncio
async def test_the_reading_notice_is_sent_once_per_new_reading() -> None:
    env = _Env(SH.RECIPIENT_READS)
    await SH.notify_reading(env, _meta(), "trial_ahead")
    assert [n.title for n in env.sent] == ["Trial of op v5 now reads Trial ahead"]
    assert env.sent[0].body == "Open the runbook to read why." and env.sent[0].ref["event"] == "reading"
    assert env.marked == ["trial_ahead"]
    await SH.notify_reading(env, _meta(notified_reading="trial_ahead"), "trial_ahead")
    assert len(env.sent) == 1
    await SH.notify_reading(env, _meta(notified_reading="trial_ahead"), "not_enough_evidence")
    assert len(env.sent) == 1  # never for "Not enough evidence yet"
    await SH.notify_reading(env, _meta(notified_reading="trial_ahead"), "no_clear_difference")
    assert env.sent[-1].title == "Trial of op v5 now reads No clear difference"


@pytest.mark.asyncio
async def test_a_scoped_starter_is_never_told_and_the_reading_is_handled() -> None:
    env = _Env(SH.RECIPIENT_SCOPED)
    await SH.notify_reading(env, _meta(), "trial_behind")
    assert env.sent == [] and env.marked == ["trial_behind"]
    unknown = _Env(None)
    await SH.notify_reading(unknown, _meta(), "trial_behind")
    assert unknown.sent == [] and unknown.marked == []  # retried on a later read


@pytest.mark.asyncio
async def test_no_reading_notice_beside_a_missed_threat_notice() -> None:
    env = _Env(SH.RECIPIENT_READS)
    await SH.notify_reading(env, _meta(), "trial_behind", missed_threat_sent=True)
    assert env.sent == [] and env.marked == ["trial_behind"]

"""Round 17 runbook trials, part T2: the store (``stores/runbook_trials.py``).

Strict compare-and-set with a confirming re-read; one trial per runbook and the
deployment's active limit; the history bound; record pages that stop at the bound and
never evict; the day ring; the opaque document shape (every top-level field
``runbook_trial_``-prefixed, no raw id or date in a top-level field); the startup sweep
of lost records; and the cases reset finding every document on Elasticsearch and SQL.
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest

from app.config import Secrets
from app.constants import RUNBOOK_TRIALS_NS
from app.engine import runbook_trial as RT
from app.engine.reset import reset_service
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.models import RunbookTrialMeta, RunbookTrialRecord
from app.state import AppState
from app.stores import runbook_trials as store_mod
from app.stores.runbook_trials import (
    DayDoc,
    RunbookTrialsUnavailable,
    RunbookTrialStore,
    TrialLimitError,
    TrialStateError,
)
from tests.test_round15_wp5_auto_close_review import _KV

NOW = datetime(2026, 12, 2, 12, 0, tzinfo=timezone.utc)


def _meta(runbook_id: str = "op-brute", trial_id: str | None = None, **kw: Any) -> RunbookTrialMeta:
    return RunbookTrialMeta(
        trial_id=trial_id or RT.new_trial_id(), runbook_id=runbook_id, version=kw.pop("version", 2),
        content_hash="a" * 64, started_at=NOW.isoformat(), started_by="pat", **kw,
    )


def _record(trial_id: str, n: int, *, status: str = "ok") -> RunbookTrialRecord:
    return RunbookTrialRecord(
        record_id=f"rbt-{n:016x}", trial_id=trial_id, case_id=f"case-{n}", case_number=f"CASE-{n:04d}",
        sampled_at=(NOW + timedelta(minutes=n)).isoformat(), day="2026-12-02", rule="Multiple failed logins",
        shadow={"status": status},
    )


# --------------------------------------------------------------------------- #
# Trials
# --------------------------------------------------------------------------- #
async def test_start_end_and_one_trial_per_runbook() -> None:
    store = RunbookTrialStore(_KV())
    first = _meta()
    saved = await store.start(first, max_active=5)
    assert saved.current == first and (await store.current("op-brute")) == first
    assert [m.trial_id for m in await store.active_trials()] == [first.trial_id]
    with pytest.raises(TrialStateError):
        await store.start(_meta(), max_active=5)
    ended = RT.ended(first, reason="stopped", by="pat", at=NOW.isoformat(), note="enough")
    doc = await store.end("op-brute", ended)
    assert doc is not None and doc.current is None and doc.history[0].end_reason == "stopped"
    assert await store.active_trials() == []
    # A new trial starts after the old one ended; the history keeps the old one.
    second = _meta()
    saved = await store.start(second, max_active=5)
    assert saved.current == second and saved.history[0].trial_id == first.trial_id
    assert saved.find(first.trial_id) is not None and saved.find(second.trial_id) == second
    with pytest.raises(TrialStateError):
        await store.end("op-brute", second)  # not ended


async def test_the_active_trial_limit_counts_other_runbooks() -> None:
    store = RunbookTrialStore(_KV())
    await store.start(_meta("rb-a"), max_active=2)
    await store.start(_meta("rb-b"), max_active=2)
    with pytest.raises(TrialLimitError):
        await store.start(_meta("rb-c"), max_active=2)
    assert {m.runbook_id for m in await store.active_trials()} == {"rb-a", "rb-b"}


async def test_a_stale_index_entry_is_dropped_on_read() -> None:
    kv = _KV()
    store = RunbookTrialStore(kv)
    meta = _meta("rb-a")
    await store.start(meta, max_active=5)
    # The trial document is replaced behind the index's back (another build, a repair).
    await store.update_trial_doc("rb-a", lambda doc: doc.__class__(runbook_id="rb-a", current=None, history=[]))
    assert await store.active_trials() == []
    raw = kv.docs[(RUNBOOK_TRIALS_NS, "index")]
    assert "rb-a" not in raw[store_mod.INDEX_JSON_FIELD]


async def test_update_current_only_touches_the_named_trial() -> None:
    store = RunbookTrialStore(_KV())
    meta = _meta()
    await store.start(meta, max_active=5)
    saved = await store.update_current("op-brute", meta.trial_id,
                                       lambda m: m.model_copy(update={"last_paired": 41, "last_reading": "not_enough_evidence"}))
    assert saved is not None and saved.last_paired == 41
    assert await store.update_current("op-brute", "trial-000000000000", lambda m: m) is None


async def test_the_history_is_bounded_by_count_and_bytes() -> None:
    store = RunbookTrialStore(_KV())
    for i in range(25):
        meta = _meta(end_note="n" * 3_000)
        await store.start(meta, max_active=5)
        await store.end("op-brute", RT.ended(meta, reason="stopped", by="pat", at=NOW.isoformat(), note="n" * 3_000))
    doc = await store.load_trial_doc("op-brute")
    assert 0 < len(doc.history) <= store_mod.HISTORY_MAX
    assert len(doc.to_json().encode()) <= store_mod.TRIAL_DOC_MAX_BYTES


async def test_compare_and_set_retries_then_reports_an_outage() -> None:
    kv = _KV()
    store = RunbookTrialStore(kv)
    calls = {"n": 0}

    def change(doc):
        calls["n"] += 1
        if calls["n"] == 1:  # another writer saves first
            kv.docs[(RUNBOOK_TRIALS_NS, "trial:op-brute")] = {**doc.to_doc(), "_rev": 1}
        doc.current = _meta()
        return doc

    saved = await store.update_trial_doc("op-brute", change)
    assert calls["n"] == 2 and saved is not None and saved.rev == 2
    kv.fail_put = True
    with pytest.raises(RunbookTrialsUnavailable):
        await store.start(_meta("rb-x"), max_active=5)
    kv.fail_put, kv.fail_get = False, True
    with pytest.raises(RunbookTrialsUnavailable):
        await store.current("op-brute")


async def test_a_malformed_document_is_unavailable_never_guessed() -> None:
    kv = _KV()
    kv.docs[(RUNBOOK_TRIALS_NS, "trial:op-brute")] = {store_mod.TRIAL_JSON_FIELD: "{not json", "_rev": 1}
    with pytest.raises(RunbookTrialsUnavailable):
        await RunbookTrialStore(kv).load_trial_doc("op-brute")


# --------------------------------------------------------------------------- #
# Records
# --------------------------------------------------------------------------- #
async def test_records_fill_pages_then_stop_at_the_bound_and_never_evict(monkeypatch) -> None:
    monkeypatch.setattr(store_mod, "RECORDS_PER_PAGE", 3)
    monkeypatch.setattr(store_mod, "MAX_PAGES", 2)
    store = RunbookTrialStore(_KV())
    pages = [await store.append_record(_record("trial-0123456789ab", n)) for n in range(6)]
    assert pages == [0, 0, 0, 1, 1, 1]
    assert await store.records_full("trial-0123456789ab")
    assert await store.append_record(_record("trial-0123456789ab", 99)) is None  # full: refused
    kept = await store.records("trial-0123456789ab")
    assert [r.record_id for r in kept] == [f"rbt-{n:016x}" for n in range(6)]  # nothing evicted
    # The same record is never added twice.
    assert await store.append_record(_record("trial-0123456789ab", 4)) == 1
    assert len(await store.records("trial-0123456789ab")) == 6


async def test_a_page_also_stops_at_its_byte_bound(monkeypatch) -> None:
    monkeypatch.setattr(store_mod, "PAGE_MAX_BYTES", 2_500)
    store = RunbookTrialStore(_KV())
    pages = [await store.append_record(_record("trial-0123456789ab", n)) for n in range(4)]
    assert pages[0] == 0 and pages[-1] >= 1
    for page in range(store_mod.MAX_PAGES):
        loaded = await store.load_page("trial-0123456789ab", page)
        assert len(loaded.to_json().encode()) <= 2_500


async def test_update_record_and_the_startup_sweep() -> None:
    store = RunbookTrialStore(_KV())
    for n in range(3):
        await store.append_record(_record("trial-0123456789ab", n, status="pending"))
    done = await store.update_record(
        "trial-0123456789ab", "rbt-0000000000000001",
        lambda r: r.model_copy(update={"shadow": r.shadow.model_copy(update={"status": "ok", "action": "close"})}),
        page_hint=0,
    )
    assert done is not None and done.shadow.status == "ok"
    assert await store.update_record("trial-0123456789ab", "rbt-ffffffffffffffff", lambda r: r) is None
    assert await store.sweep_pending("trial-0123456789ab", reason="lost_on_restart") == 2
    records = {r.record_id: r for r in await store.records("trial-0123456789ab")}
    assert records["rbt-0000000000000000"].exclusion_reason == "lost_on_restart"
    assert not records["rbt-0000000000000001"].excluded
    assert await store.sweep_pending("trial-0123456789ab", reason="lost_on_restart") == 0


# --------------------------------------------------------------------------- #
# Days
# --------------------------------------------------------------------------- #
async def test_the_day_ring_reuses_slots_and_reads_another_day_as_empty() -> None:
    store = RunbookTrialStore(_KV())

    def bump(doc: DayDoc) -> DayDoc:
        doc.shadows += 1
        entry = doc.trial("trial-0123456789ab")
        entry["population"] += 3
        entry["skipped"]["above_rate"] = entry["skipped"].get("above_rate", 0) + 2
        return doc

    await store.update_day("2026-12-02", bump)
    await store.update_day("2026-12-02", bump)
    day = await store.load_day("2026-12-02")
    assert day.shadows == 2 and day.population("trial-0123456789ab") == 6
    assert day.trials["trial-0123456789ab"]["skipped"] == {"above_rate": 4}
    later = (datetime(2026, 12, 2) + timedelta(days=store_mod.DAY_SLOTS)).date().isoformat()
    assert store_mod.day_key(later) == store_mod.day_key("2026-12-02")
    assert (await store.load_day(later)).shadows == 0  # the slot holds another day
    await store.update_day(later, bump)
    assert (await store.load_day(later)).shadows == 1
    assert (await store.load_day("2026-12-02")).shadows == 0  # replaced, not merged


# --------------------------------------------------------------------------- #
# The document shape
# --------------------------------------------------------------------------- #
_DATE_LIKE = re.compile(r"^\d{4}-\d{2}-\d{2}")


async def test_every_document_is_opaque_and_prefixed() -> None:
    kv = _KV()
    store = RunbookTrialStore(kv)
    meta = _meta()
    await store.start(meta, max_active=5)
    await store.append_record(_record(meta.trial_id, 1))
    await store.update_day("2026-12-02", lambda d: d)
    await store.update_day("2026-12-03", lambda d: (setattr(d, "shadows", 1), d)[1])
    assert {ns for ns, _key in kv.docs} == {RUNBOOK_TRIALS_NS}
    for (_ns, key), doc in kv.docs.items():
        assert set(doc) <= store_mod.TOP_LEVEL_FIELDS, key
        assert doc[store_mod.STORE_FIELD] == RUNBOOK_TRIALS_NS
        for name, value in doc.items():
            assert name == "_rev" or name.startswith("runbook_trial_"), name
            if isinstance(value, str):
                assert not _DATE_LIKE.match(value), (key, name)
                assert value.startswith("{") or value == RUNBOOK_TRIALS_NS, (key, name)


async def test_export_rows_list_trials_and_records() -> None:
    store = RunbookTrialStore(_KV())
    meta = _meta()
    await store.start(meta, max_active=5)
    await store.append_record(_record(meta.trial_id, 1))
    rows = await store.export_rows(["op-brute", "never"])
    assert [r["kind"] for r in rows] == ["trial", "record"] and rows[1]["case_id"] == "case-1"


# --------------------------------------------------------------------------- #
# The cases reset finds every document (Elasticsearch and SQL)
# --------------------------------------------------------------------------- #
def _state(**secret_overrides: Any) -> AppState:
    mock = MockProvider()
    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="",
                      anthropic_api_key=None, openai_api_key=None, **secret_overrides)
    return AppState.create(secrets=secrets, es=InMemoryESClient(),
                           provider_overrides={"anthropic": mock, "openai": mock, "mock": mock})


async def _seed_and_reset(state: AppState) -> None:
    await state.startup(start_poller=False)
    try:
        await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True}))
        store = RunbookTrialStore(state.kv)
        meta = _meta()
        await store.start(meta, max_active=5)
        await store.append_record(_record(meta.trial_id, 1))
        await store.update_day("2026-12-02", lambda d: (setattr(d, "shadows", 1), d)[1])
        receipt = await reset_service(state, "cases")
        assert "kv:runbook_trials:4" in receipt["cleared"], receipt  # trial, index, page, day
        assert not any(f.startswith("kv:runbook_trials") for f in receipt.get("failed", []))
        fresh = RunbookTrialStore(state.kv)
        assert await fresh.current("op-brute") is None and await fresh.active_trials() == []
        assert await fresh.records(meta.trial_id) == []
        assert (await fresh.load_day("2026-12-02")).shadows == 0
    finally:
        await state.shutdown()


async def test_the_cases_reset_clears_trials_on_elasticsearch() -> None:
    await _seed_and_reset(_state())


async def test_the_cases_reset_clears_trials_on_sql(tmp_path) -> None:
    await _seed_and_reset(_state(state_backend="sqlite", state_db_url=f"sqlite+aiosqlite:///{tmp_path / 'state.db'}"))

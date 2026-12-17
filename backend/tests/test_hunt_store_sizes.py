"""Round 20 HUNT (SPEC 4.8, HUNT-D41, 9.1 items 57 and 58): every ``hunts`` document fits
its bound.

Each document is filled with every field at its bound: in ASCII it fits (the two report
documents after their trimming steps, which apply in the stated order and never reach the
last resort), and with three-byte characters at the bounds the trimming (or, for the other
documents, the final cut) still makes it fit. The served report validates as ``HuntReport``
in every case."""

from __future__ import annotations

from typing import Any

import pytest

from app.constants import HUNTS_NS
from app.es.indices import HUNT_JSON_FIELDS
from app.models_hunts import HuntDayRecord, HuntReport, HuntReportSummary, HuntSuppression
from app.stores import hunts as hs
from app.es.fake import InMemoryESClient
from app.stores.memory import EsKVStore

CHARS = {"ascii": "a", "three_byte": "€"}  # the euro sign is three bytes in UTF-8


def s(n: int, ch: str) -> str:
    return ch * n


def _ref(ch: str, i: int = 0) -> dict[str, Any]:
    return {"source_id": s(128, ch), "index": s(160, ch), "id": s(128, ch), "at": f"2026-12-15T10:{i % 60:02d}:00Z"}


def _lead(ch: str, i: int, *, note: bool) -> dict[str, Any]:
    lead: dict[str, Any] = {
        "lead_id": f"hunt-0123456789ab.{i:016x}", "lead_key": f"{i:016x}",
        "methods": [f"library:hunt-{s(40, 'm')}{k}" for k in range(6)],
        "entity": {"kind": "value", "value": s(256, ch), "field": s(64, ch), "value_truncated": True},
        "pair": {"kind": "value", "value": s(256, ch), "field": s(64, ch), "value_truncated": True},
        "score": {"total": 200, "components": [{"name": "rarity", "points": 20, "detail": s(120, ch)}
                                               for _ in range(8)]},
        "new": False, "earlier_reports": 99, "first_report_date": "2026-09-01",
        "labels": [s(120, ch) for _ in range(4)],
        "event_refs": [_ref(ch, k) for k in range(5)], "refs_dropped": 0, "event_total": 123_456,
        "event_total_basis": "at_least", "record_kind": "event", "review_sample": True,
        "ai_note": None,
    }
    if note:
        lead["ai_note"] = {"text": s(600, ch), "text_truncated": False, "event_refs": [_ref(ch, k) for k in range(3)],
                           "ungrounded_dropped": 9, "reads": 3, "cost_usd": 0.123456, "status": "written",
                           "not_triaged_reason": None}
    return lead


def _worst_core(ch: str) -> dict[str, Any]:
    sources = [{"source_id": s(128, ch), "name": s(120, ch), "mode": "native",
                "feeds": [{"feed_id": s(64, ch), "label": s(80, ch)} for _ in range(16)], "read": True,
                "skipped_reason": None, "history_days_available": 14,
                "last_test": {"overall": "warnings", "finished_at": "2026-12-15T05:00:00Z"}} for _ in range(8)]
    slots = [{"slot": n, "method": s(80, ch), "hunt_id": s(64, "h"),
              "hypothesis": {"actor": s(300, ch), "behavior": s(300, ch), "location": s(300, ch),
                             "evidence": s(300, ch)},
              "outcome": "inconclusive", "not_run_reason": None,
              "missing_fields": [{"source_id": s(128, ch), "fields": [s(64, ch)] * 8} for _ in range(8)],
              "reads": 400, "reads_reserved": 400, "leads": 40, "basis": "at_least", "cut_reads": 12,
              "seconds": 1234.5, "sources_read": [s(128, ch)] * 8,
              "sources_failed": [{"source_id": s(128, ch), "code": s(64, "c")} for _ in range(8)]}
             for n in range(1, 8)]
    return {
        "schema": 1, "run_id": "hunt-0123456789ab", "kind": "scheduled", "reviewed_date": "2026-12-15",
        "fire_date": "2026-12-16", "zone": "America/Argentina/ComodRivadavia",
        "window": {"from": "2026-12-15T03:00:00Z", "to": "2026-12-16T03:00:00Z", "label": s(120, ch)},
        "state": "partial", "failure_code": "hunt_store_unavailable", "owner": s(128, ch),
        "started_at": "2026-12-16T09:00:00Z", "finished_at": "2026-12-16T09:30:00Z", "sources": sources,
        "plan": {"reads_cap": 400, "reserved": {k: 400 for k in ("indicators", "first_seen", "rare", "random",
                                                                   "library_1", "library_2", "lead_triage")},
                 "per_source": {s(120, "p") + str(i): 30 for i in range(8)}},
        "slots": slots, "leads": [_lead(ch, i, note=i < 5) for i in range(40)],
        "suppressed": {"count": 999, "by_method": {f"m{i}": 99 for i in range(6)}},
        "reads": {"used": 400, "by_slot": {str(n): 60 for n in range(1, 8)},
                  "by_source": {s(120, "p") + str(i): 50 for i in range(8)}},
        "cost_usd": 1.234567, "seconds": 1799.9, "partial_flags": [s(40, "f")] * 16, "trimmed": [],
        "history_days": 14, "demo": False, "cost_withheld": False,
    }


def _worst_detail(ch: str) -> dict[str, Any]:
    queries = [{"slot": slot, "source_id": s(128, ch), "language": "dsl", "text": s(2048, ch), "truncated": False,
                "grammar": s(2000, ch), "first_read_id": s(40, "r"), "read_ids": [s(40, "r")] * 16, "reads": 99}
               for slot in range(1, 8) for _source in range(8)]
    strata = {f"src-{i}": [{"feed": s(128, ch), "dataset": s(64, ch), "outcome": s(32, ch), "count": 1_000_000,
                            "count_basis": "estimate", "sampled": 20,
                            "fill": {s(30, "f") + str(k): 0.123456789 for k in range(4)}} for _ in range(21)]
              for i in range(8)}
    strata["src-0"] = strata["src-0"][:19]  # 166 in all
    candidates = [{"ref": _ref(ch, i), "total": 100 - i,
                   "components": [{"name": "rarity", "points": 20} for _ in range(8)],
                   "note": "not_seen_in_history_read"} for i in range(50)]
    telemetry = [{"kind": "fill_drop", "source_id": s(128, ch), "feed": s(128, ch), "field": s(64, ch),
                  "before": 0.9 - i / 100, "now": 0.1, "sampled": 200, "sentence": s(300, ch)} for i in range(50)]
    return {"run_id": "hunt-0123456789ab", "queries": queries,
            "random_review": {"n_target": 500, "n_actual": 500, "allocation": {f"src-{i}": 62 for i in range(8)},
                              "strata": strata, "seeds": {f"src-{i}": 2_147_483_647 for i in range(8)},
                              "candidates": candidates, "basis": "native"},
            "telemetry": telemetry, "trimmed": []}


def test_the_store_fields_are_the_config_mapping_fields() -> None:
    assert hs.JSON_FIELDS == HUNT_JSON_FIELDS


def test_the_worst_case_core_is_over_its_bound_before_trimming() -> None:
    assert hs.size_of(_worst_core("a")) > hs.BOUNDS["report"]
    assert hs.size_of(_worst_detail("a")) > hs.BOUNDS["detail"]


@pytest.mark.parametrize("kind", ["ascii", "three_byte"])
def test_the_report_core_fits_after_trimming(kind: str) -> None:
    core = hs.fit_core(_worst_core(CHARS[kind]))
    assert hs.size_of(core) <= hs.BOUNDS["report"]
    steps = core["trimmed"]
    assert steps == [s for s in hs.CORE_STEPS if s in steps]  # applied in the stated order
    if kind == "ascii":
        assert "last_resort" not in steps
        lead = core["leads"][0]
        assert len(lead["event_refs"]) == 3 and lead["refs_dropped"] == 2
        assert all(len(c["detail"]) <= 60 for c in lead["score"]["components"])
        assert lead["ai_note"]["text_truncated"] is True and len(lead["ai_note"]["text"]) == 280
    else:
        assert "last_resort" in steps


@pytest.mark.parametrize("kind", ["ascii", "three_byte"])
def test_the_report_detail_fits_after_trimming(kind: str) -> None:
    detail = hs.fit_detail(_worst_detail(CHARS[kind]))
    assert hs.size_of(detail) <= hs.BOUNDS["detail"]
    steps = detail["trimmed"]
    assert steps == [s for s in hs.DETAIL_STEPS if s in steps]
    if kind == "ascii":
        assert "last_resort" not in steps
        first = {q["slot"] for q in detail["queries"] if not q["truncated"]}
        assert first == set(range(1, 8))  # each slot's first entry keeps its full text
        assert len(detail["random_review"]["candidates"]) <= 50
    else:
        assert "last_resort" in steps


@pytest.mark.parametrize("kind", ["ascii", "three_byte"])
def test_the_served_report_validates(kind: str) -> None:
    core = hs.fit_core(_worst_core(CHARS[kind]))
    detail = hs.fit_detail(_worst_detail(CHARS[kind]))
    report = HuntReport.model_validate(hs.report_payload(core, detail))
    assert report.run_id == "hunt-0123456789ab"
    back_core, back_detail = hs.split_report(hs.report_payload(core, detail))
    assert back_detail["queries"] == detail["queries"]


def _day(i: int, ch: str) -> dict[str, Any]:
    return HuntDayRecord(fire_date=hs.day_text(20000 + i), reviewed_date=hs.day_text(19999 + i), state="failed",
                         reason=s(64, ch), job_id=s(128, ch), run_id="hunt-0123456789ab",
                         claimed_at="2026-12-16T06:00:00.000Z", finished_at="2026-12-16T06:30:00.000Z",
                         leads=40, new_leads=40, data_problems=99, audit_pending=True).model_dump(mode="json")


def _schedule(ch: str) -> dict[str, Any]:
    return {"state": "paused", "paused_reason": "owner_lost", "owner": s(128, ch), "owner_display": s(160, ch),
            "owner_generation": s(128, ch), "generation": 9999, "enabled_at": "2026-12-16T06:00:00.000Z",
            "enabled_at_ms": 1_797_000_000_000, "changed_at": "2026-12-16T06:00:00.000Z", "salt": s(64, "f"),
            "active_run": {"run_id": "hunt-0123456789ab", "job_id": s(128, ch), "kind": "scheduled",
                           "reviewed_date": "2026-12-15", "started_at": "2026-12-16T06:00:00Z", "slot": 7, "of": 8},
            "manual_runs": {"day": "2026-12-16", "count": 10},
            "days": [_day(i, ch) for i in range(130)]}


def _index(ch: str) -> dict[str, Any]:
    return {"rows": [HuntReportSummary(run_id=f"hunt-{i:012x}", kind="manual", reviewed_date=hs.day_text(20400 - i // 3),
                                       fire_date=None, zone=s(64, ch), state="partial", leads=40, new_leads=40,
                                       data_problems=99, started_at="2026-12-16T06:00:00.000Z",
                                       finished_at="2026-12-16T06:30:00.000Z", failure_code=s(64, ch)
                                       ).model_dump(mode="json") for i in range(240)]}


def _lead_rows(ch: str) -> dict[str, Any]:
    row = {"lead_id": "hunt-0123456789ab.0123456789abcdef", "run_id": "hunt-0123456789ab",
           "reviewed_date": "2026-12-15",
           "entity": {"kind": "value", "value": s(256, ch), "field": s(64, ch), "value_truncated": True},
           "pair": {"kind": "value", "value": s(256, ch), "field": s(64, ch), "value_truncated": True},
           "methods": [f"library:hunt-{s(40, 'm')}{k}" for k in range(6)], "score_total": 200, "new": False,
           "review_sample": True, "event_total": 123_456, "state": "promoted", "grade": "not_enough_information",
           "graded_by": s(128, ch), "graded_at": "2026-12-16T06:00:00.000Z", "case_id": s(128, ch),
           "case_number": 123456, "promoted_by": s(128, ch), "promoted_at": "2026-12-16T06:00:00.000Z"}
    return {"rows": [dict(row) for _ in range(170)], "more_in_reports": 0, "applied_runs": _applied()}


def _metrics(ch: str) -> dict[str, Any]:
    methods = [f"library:hunt-{s(40, ch)}{k}" for k in range(16)]
    day = {"methods": {str(i): [999] * 9 for i in range(16)}, "reads": 400, "cost": 1.234567, "seconds": 1799.9,
           "data_problems": 99, "outcomes": {str(n): {o: 9 for o in ("validated", "invalidated", "inconclusive",
                                                                       "failed_no_data", "not_run")}
                                             for n in range(1, 8)},
           "missed": {r: 9 for r in ("backend_down", "gated_setup", "busy")}}
    return {"month": "2026-12", "methods": methods, "days": {f"2026-12-{d:02d}": dict(day) for d in range(1, 32)},
            "applied_runs": _applied()}


def _suppressions(ch: str) -> dict[str, Any]:
    return {"rows": [HuntSuppression(id=f"sup-{i:012x}", method="library", lead_key=f"{i:016x}", label=s(120, ch),
                                     reason=s(120, ch), created_by=s(128, ch), created_at="2026-12-16T06:00:00.000Z",
                                     expires_at=f"2027-{1 + i % 12:02d}-01T00:00:00.000Z").model_dump(mode="json")
                     for i in range(520)]}


def _lead_index(_ch: str) -> dict[str, Any]:
    return {"keys": {f"{i:016x}": [20000 + i % 90, 20300 + i % 90, 999, 2**16 - 1] for i in range(5200)},
            "applied_runs": _applied()}


def _applied() -> list[str]:
    """More finalized runs than a document keeps (a resumed run's finalize steps apply once)."""
    return [f"hunt-{i:012x}" for i in range(hs.APPLIED_RUNS + 24)]


@pytest.mark.parametrize("kind", ["ascii", "three_byte"])
@pytest.mark.parametrize("name,build,limit", [
    ("schedule", _schedule, ("days", hs.MAX_DAY_RECORDS)),
    ("index", _index, ("rows", hs.INDEX_ROWS)),
    ("leads", _lead_rows, ("rows", hs.LEADS_PER_DAY)),
    ("metrics", _metrics, None),
    ("suppressions", _suppressions, ("rows", hs.MAX_SUPPRESSIONS)),
    ("lead_index", _lead_index, ("keys", hs.LEAD_INDEX_KEYS)),
])
def test_every_other_document_fits_its_bound(kind: str, name: str, build: Any, limit: Any) -> None:
    ch = CHARS[kind]
    fitted = hs.fit(name, build(ch))
    assert hs.size_of(fitted) <= hs.BOUNDS[name]
    if limit is not None:
        key, most = limit
        assert len(fitted[key]) <= most
        if kind == "ascii" and name in ("schedule", "index", "lead_index"):
            # In ASCII the count bound alone is enough: the final cut never drops more.
            assert len(fitted[key]) == min(most, len(build(ch)[key]))


def test_the_index_keeps_90_days_and_the_ring_120_days() -> None:
    rows = [{"run_id": f"hunt-{i:012x}", "reviewed_date": hs.day_text(20500 - i), "started_at": "x"} for i in range(150)]
    fitted = hs.fit_index({"rows": rows})
    assert len(fitted["rows"]) == 90
    assert fitted["rows"][0]["reviewed_date"] == hs.day_text(20500)
    days = hs.fit_schedule({"days": [_day(i, "a") for i in range(150)]})["days"]
    assert len(days) == 120 and days[-1]["fire_date"] == hs.day_text(20149)


def test_the_index_trim_lists_the_runs_it_drops_once() -> None:
    """INT-R5: a run the 90-day trim drops is listed in ``expired`` (newest first, never twice,
    never a kept run) until its documents are purged."""
    rows = [{"run_id": f"hunt-{i:012x}", "reviewed_date": hs.day_text(20500 - i), "started_at": "x"} for i in range(150)]
    fitted = hs.fit_index({"rows": rows})
    assert [e["run_id"] for e in fitted["expired"]] == [f"hunt-{i:012x}" for i in range(90, 150)]
    assert fitted["expired"][0]["reviewed_date"] == hs.day_text(20500 - 90)
    again = hs.fit_index(fitted)
    assert again["expired"] == fitted["expired"] and len(again["rows"]) == 90
    many = hs.fit_index({"rows": rows, "expired": [{"run_id": f"hunt-{i:012x}", "reviewed_date": "2026-01-01"}
                                                   for i in range(1000, 1300)]})
    assert len(many["expired"]) == hs.EXPIRED_MAX
    assert "expired" not in hs.fit_index({"rows": rows[:10]})


def test_leads_past_160_are_counted_as_kept_in_reports() -> None:
    fitted = hs.fit_leads({"rows": [{"lead_id": str(i)} for i in range(175)], "more_in_reports": 2})
    assert len(fitted["rows"]) == 160 and fitted["more_in_reports"] == 17


def test_the_lead_index_evicts_the_least_recently_seen() -> None:
    keys = {f"{i:016x}": [0, i, 1, 1] for i in range(5005)}
    fitted = hs.fit_lead_index({"keys": keys})
    assert len(fitted["keys"]) == 5000 and f"{0:016x}" not in fitted["keys"] and f"{5004:016x}" in fitted["keys"]


@pytest.mark.parametrize("name", ["leads", "metrics", "lead_index"])
def test_the_applied_runs_keep_the_newest(name: str) -> None:
    """The runs a document holds the finalize step of: the newest ``APPLIED_RUNS``, in order,
    and a document that holds none gains no key."""
    fitted = hs.fit(name, {"applied_runs": [*_applied(), 7, ""]})
    assert fitted["applied_runs"] == _applied()[-hs.APPLIED_RUNS:]
    assert hs.fit(name, fitted)["applied_runs"] == fitted["applied_runs"]
    assert "applied_runs" not in hs.fit(name, {})


def test_suppressions_drop_expired_entries() -> None:
    rows = [{"id": "a", "expires_at": "2026-01-01T00:00:00Z"}, {"id": "b", "expires_at": "2027-01-01T00:00:00Z"}]
    assert [r["id"] for r in hs.fit_suppressions({"rows": rows}, now_iso="2026-06-01T00:00:00Z")["rows"]] == ["b"]


@pytest.mark.asyncio
async def test_writes_are_compare_and_set_and_read_strictly() -> None:
    kv = EsKVStore(InMemoryESClient())
    store = hs.hunt_store_for(kv)
    assert hs.hunt_store_for(kv) is store
    payload, rev = await store.mutate(hs.SCHEDULE_KEY, lambda p, r: {**p, "state": "on"})
    assert (payload["state"], rev) == ("on", 1)
    raw = await kv.get(HUNTS_NS, hs.SCHEDULE_KEY)
    assert raw[hs.STORE_TAG_FIELD] == HUNTS_NS and set(raw) == {"schema", "hunt_store", "hunt_schedule_json", "_rev"}
    with pytest.raises(hs.RevisionConflict):
        await store.mutate(hs.SCHEDULE_KEY, lambda p, r: p, expected_rev=0)
    assert await store.blank(hs.SCHEDULE_KEY) is True
    assert await store.read(hs.SCHEDULE_KEY) == {}

    core, detail = _worst_core("a"), _worst_detail("a")
    await store.write_report("hunt-0123456789ab", core, detail)
    back = await store.read_report("hunt-0123456789ab")
    assert back is not None and back[0]["trimmed"] and back[1]["trimmed"]


@pytest.mark.asyncio
async def test_a_store_that_cannot_be_read_says_so() -> None:
    class _Broken(EsKVStore):
        async def get(self, namespace: str, key: str) -> Any:
            raise RuntimeError("down")

        async def get_strict(self, namespace: str, key: str) -> Any:
            raise RuntimeError("down")

    with pytest.raises(hs.HuntStoreUnavailable):
        await hs.HuntStore(_Broken(InMemoryESClient())).read(hs.SCHEDULE_KEY)


@pytest.mark.asyncio
async def test_the_purge_removes_the_documents_of_runs_the_trim_dropped() -> None:
    """INT-R5: an old run's report core and detail, its lead day document and the metrics
    months older than the four the Metrics tab reads are removed with the trim; a kept run's
    documents stay; a second purge finds nothing (idempotent); one call purges at most 40."""
    from datetime import date

    kv = EsKVStore(InMemoryESClient())
    store = hs.hunt_store_for(kv)
    old, new = "hunt-00000000000a", "hunt-00000000000b"
    for run_id, day in ((old, "2026-08-01"), (new, "2026-12-14")):
        await store.write_report(run_id, {"run_id": run_id, "reviewed_date": day}, {"run_id": run_id})
        await store.mutate(hs.leads_key(day), lambda _p, _r: {"rows": [{"lead_id": "x"}]})
    for month in ("2026-08", "2026-09", "2026-12"):
        await store.mutate(hs.metrics_key(month), lambda _p, _r: {"methods": ["random"], "days": {}})
    summaries = [{"run_id": run_id, "reviewed_date": day, "started_at": "x"}
                 for run_id, day in ((new, "2026-12-14"), (old, "2026-08-01"))]
    written, _ = await store.mutate(hs.INDEX_KEY, lambda _p, _r: {"rows": summaries})
    assert [r["run_id"] for r in written["rows"]] == [new] and written["expired"][0]["run_id"] == old
    removed = await store.purge_expired(today=date(2026, 12, 15))
    assert removed == 4  # the old core, detail and lead day, and August (September is kept)
    assert await store.read_report(old) is None and await store.read(hs.leads_key("2026-08-01")) == {}
    assert await store.read(hs.metrics_key("2026-08")) == {}
    assert await store.read(hs.metrics_key("2026-09")) and await store.read(hs.metrics_key("2026-12"))
    assert await store.read_report(new) is not None and await store.read(hs.leads_key("2026-12-14"))
    index = await store.read(hs.INDEX_KEY)
    assert "expired" not in index and [r["run_id"] for r in index["rows"]] == [new]
    assert await store.purge_expired(today=date(2026, 12, 15)) == 0

    many = [{"run_id": f"hunt-{i:012x}", "reviewed_date": "2026-01-01"} for i in range(1000, 1100)]
    await store.mutate(hs.INDEX_KEY, lambda p, _r: {**p, "expired": many})
    await store.purge_expired(today=date(2026, 12, 15))
    assert len((await store.read(hs.INDEX_KEY))["expired"]) == 100 - hs.PURGE_PER_CALL

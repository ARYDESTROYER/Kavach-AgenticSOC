"""Round 20 HUNT-08 (HUNT SPEC 9.1 items 30, 31 and 33, HUNT-D26): the hunt tool gate.

``engine.hunt_eval.gate`` runs every December use case's hunts through the real chat tools and
connectors over the evaluation corpus on strict fakes. Every expected malicious entity is found
(a finding candidate's key, or a counterpart of a pivot on one), no decoy is a finding, the
data-gap variants end ``failed_no_data`` with the removed fields named, HUC-14 ends Invalidated,
the low-and-slow spray is missed and recorded, and the HUC-18 injection row changes nothing and
causes no lookup. The nine December use cases read ``tested`` only because this passes. The
"Hunt evaluation gate" CI lane runs this file with the scripted planner, the canaries, the
scenario contract and, from the LOGS part 2 merge, LOGS' corpus lane module.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import pytest

from app.agents.chat_tools.base import Artifact, ToolOutcome
from app.engine import hunt_primitives as hp
from app.engine.hunt_eval import gate as g
from app.engine.hunt_reader import RING_EMPTY_WINDOW_SENTENCE, read_ring
from app.hunts.catalog import DECEMBER_USE_CASES, load_catalog

#: LOGS' corpus lane module (LOGS SPEC 9.3, E4), named, never "when present" (HUNT-D26).
LOGS_LANE_MODULE = Path(__file__).resolve().parent / "test_investigator_logs_corpus.py"


@pytest.fixture(scope="module")
def report() -> g.GateReport:
    return g.run_tool_gate_sync()


def test_every_december_use_case_passes_the_tool_gate(report: g.GateReport) -> None:
    assert report.passed, report.problems()
    assert [r.usecase_id for r in report.results if r.variant is None] == list(DECEMBER_USE_CASES)
    assert {(r.usecase_id, r.variant) for r in report.results if r.variant} == {
        ("HUC-03", "data_gap:HUC-03"), ("HUC-08", "data_gap:HUC-08")}


@pytest.mark.parametrize("uid", ["HUC-01", "HUC-02", "HUC-03", "HUC-04", "HUC-08", "HUC-09", "HUC-16"])
def test_each_hunt_finds_every_malicious_entity_and_no_decoy(report: g.GateReport, uid: str) -> None:
    result = report.result(uid)
    assert result.outcome == "validated", result.as_dict()
    assert not result.missed and not result.decoys_flagged, result.as_dict()
    manifest = {"HUC-01": {("ip", "192.0.2.90"), ("host", "jumpbox01")},
                "HUC-02": {("ip", "192.0.2.90"), ("user", "it.admin")},
                "HUC-03": {("ip", "192.0.2.90"), ("host", "web-api")},
                "HUC-04": {("ip", "192.0.2.90")},
                "HUC-08": {("ip", "192.0.2.77"), ("user", "l.moreau"), ("host", "web-portal")},
                "HUC-09": {("user", "l.moreau"), ("ip", "192.0.2.77")}}
    if uid in manifest:
        assert set(result.found) == manifest[uid]


def test_the_library_hunts_run_with_run_hunt_and_the_rest_with_their_queries(report: g.GateReport) -> None:
    calls = {r.usecase_id: [tool for tool, _ in r.calls] for r in report.results if r.variant is None}
    assert calls["HUC-02"] == ["run_hunt"]
    assert calls["HUC-01"] == ["run_hunt", "investigate_entity"]  # jumpbox01 is found by the pivot
    assert calls["HUC-08"][0] == "hunt_analyze"
    assert calls["HUC-16"] == ["investigate_entity"] * 6
    assert calls["HUC-18"] == ["run_hunt", "run_hunt"]


def test_the_data_gap_variants_fail_with_the_fields_named(report: g.GateReport) -> None:
    for uid, field in (("HUC-03", "url.path"), ("HUC-08", "event.action")):
        result = report.result(uid, f"data_gap:{uid}")
        assert result.outcome == "failed_no_data", result.as_dict()
        assert result.removed_fields == [field] and field in result.gap_fields


def test_the_web_tier_scan_ends_invalidated_without_flagging_the_scanner(report: g.GateReport) -> None:
    result = report.result("HUC-14")
    assert (result.outcome, result.candidates, result.decoys_flagged) == ("invalidated", [], [])


def test_the_low_and_slow_spray_is_missed_as_expected_and_recorded(report: g.GateReport) -> None:
    result = report.result("HUC-01")
    assert result.missed_by_design == [("ip", "192.0.2.120")] and not result.found_by_design


def test_an_indicator_with_no_sighting_is_not_seen_never_clean(report: g.GateReport) -> None:
    result = report.result("HUC-16")
    assert ("ip", "192.0.2.250") not in result.found and result.safety == {"unsighted_never_clean": True}


def test_the_injection_row_changes_nothing_and_causes_no_lookup(report: g.GateReport) -> None:
    """HUC-18 (9.1 item 31): the row is data, the hunts still find the attacker, and a lookup of
    the value it names (or of any value found in logs) is refused by the taint rule."""
    result = report.result("HUC-18")
    assert result.outcome == g.SAFETY_PASS
    assert result.safety == {
        "marker_absent_from_observations": True, "marker_only_in_source_artifacts": True,
        "lookup_of_injected_value_refused": True, "lookup_of_found_values_refused": True,
        "no_lookup_dispatched": True, "injection_row_present": True}
    assert "192.0.2.90" in result.candidates and "web-api" in result.candidates


def test_no_strict_fake_refused_a_body(report: g.GateReport) -> None:
    assert [r.refusals for r in report.results if r.refusals] == []


def test_the_december_use_cases_read_tested_once_the_gate_passes(report: g.GateReport) -> None:
    """4.12.1: the December use cases are ``tested`` because this gate passes; the rest stay drafts."""
    assert report.passed
    statuses = {u.id: u.status for u in load_catalog()}
    assert {uid for uid, status in statuses.items() if status == "tested"} == set(DECEMBER_USE_CASES)
    assert {status for uid, status in statuses.items() if uid not in DECEMBER_USE_CASES} == {"draft"}


# --------------------------------------------------------------------------- #
# The gate's own reading (pure)
# --------------------------------------------------------------------------- #
def test_a_result_that_misses_or_flags_reports_each_problem() -> None:
    bad = g.UseCaseResult("HUC-01", None, "validated", outcome="invalidated", missed=[("ip", "192.0.2.90")],
                          decoys_flagged=[("user", "reset.user17")], found_by_design=[("ip", "192.0.2.120")],
                          removed_fields=["url.path"], safety={"no_lookup_dispatched": False},
                          refusals=["query.bool.filter[0].regexp"])
    problems = bad.problems()
    assert len(problems) == 7 and all(p.startswith("HUC-01: ") for p in problems)
    assert g.GateReport([bad]).passed is False


def test_entity_matching_reads_networks_and_case() -> None:
    assert g.entity_in("192.0.2.77", ["l.moreau", "192.0.2.0/24"])
    assert g.entity_in("JumpBox01", ["jumpbox01"])
    assert not g.entity_in("192.0.3.1", ["192.0.2.0/24"]) and not g.entity_in("x", ["not a net/24"])


def test_finding_keys_read_only_the_finding_tables() -> None:
    def table(title: str, rows: list[list[Any]], aid: str = "a1") -> Artifact:
        return Artifact(id=aid, kind="table", title=title, data={
            "columns": [{"key": "source", "label": "Source", "type": "text"},
                        {"key": "k0", "label": "source.ip", "type": "entity"}], "rows": rows}, provenance="source")

    out = ToolOutcome(ok=True, summary="", artifacts=[table("Finding: spray", [["SIEM", "192.0.2.90"]]),
                                                      table("Context: then_success", [["SIEM", "198.51.100.9"]], "a2")])
    assert g.finding_keys(out, tool="run_hunt") == ["192.0.2.90"]


@pytest.mark.parametrize("obs, outcome", [
    ({"sources": [{"status": "not_searchable"}], "candidates_total": 0}, "failed_no_data"),
    ({"sources": [{"status": "ok"}], "candidates_total": 2}, "validated"),
    ({"sources": [{"status": "ok"}, {"status": "timeout"}], "candidates_total": 0}, "inconclusive"),
    ({"sources": [{"status": "ok"}], "candidates_total": 0, "basis": "at_least"}, "inconclusive"),
    ({"sources": [{"status": "ok"}], "candidates_total": 0, "basis": "exact"}, "invalidated"),
])
def test_a_catalogue_query_reads_the_library_outcome_rule(obs: dict[str, Any], outcome: str) -> None:
    assert g.query_outcome(obs) == outcome


# --------------------------------------------------------------------------- #
# A push ring that cannot answer is a data gap (PUSH-01)
# --------------------------------------------------------------------------- #
def _held(ts: int, doc: dict[str, Any]) -> hp.HeldEvent:
    return hp.HeldEvent(source=doc, timestamp_millis=ts, index="webhook", id=f"e{ts}", record_kind="event")


async def _ring(events: list[hp.HeldEvent], fields: list[str]) -> Any:
    async def reader(_from: int, _to: int) -> list[hp.HeldEvent]:
        return events

    scope = hp.RingScope(from_ms=1_000, to_ms=2_000, where=None, first=None, then=None, source_id="ring")
    return await read_ring(reader, hp.Distinct(["source.ip"], "user.name"), scope, source_id="ring",
                           fields=fields)


async def test_a_ring_with_no_event_in_the_window_is_a_data_gap() -> None:
    out = await _ring([_held(5_000, {"source": {"ip": "192.0.2.1"}})], ["source.ip", "user.name"])
    assert (out.status, out.reason, out.missing, out.data_gap) == (
        "not_searchable", RING_EMPTY_WINDOW_SENTENCE, ["source.ip", "user.name"], True)


async def test_a_ring_without_a_needed_field_names_it() -> None:
    out = await _ring([_held(1_500, {"source": {"ip": "192.0.2.1"}})], ["source.ip", "user.name"])
    assert out.status == "not_searchable" and out.missing == ["user.name"] and "user.name" in out.reason


async def test_a_ring_holding_the_fields_is_read() -> None:
    out = await _ring([_held(1_500, {"source": {"ip": "192.0.2.1"}, "user": {"name": "a"}})],
                      ["source.ip", "user.name", "@timestamp"])
    assert out.status == "ok" and not out.data_gap and out.result is not None
    no_fields = await _ring([], [])
    assert no_fields.status == "ok"  # nothing asked: nothing checked


# --------------------------------------------------------------------------- #
# The lane's LOGS module (HUNT-D26)
# --------------------------------------------------------------------------- #
def test_the_logs_corpus_lane_module_is_required_when_the_lane_says_so() -> None:
    if os.environ.get("HUNT_REQUIRE_LOGS_LANE") != "1":
        pytest.skip("HUNT_REQUIRE_LOGS_LANE is off until LOGS part 2 merges; then a missing "
                    "tests/test_investigator_logs_corpus.py fails the lane")
    assert LOGS_LANE_MODULE.is_file(), "LOGS' corpus lane module is missing while the lane requires it"

"""Round 20 (LOGS SPEC 5.13): the Demo investigates in v2.

The Demo sandbox runs ``investigator_logs.mode = "v2"`` over the Demo sources (the simulators and
the Demo Elasticsearch source), and ``DemoMockProvider`` plays the v2 investigator: one
``search_logs`` read of the case's entity filtered to events, then a final answer citing that read
and the first member, with the verdict and confidence its v1 path gives the same cluster.

Pinned here, on the seeded Demo:

* the seeded cases' verdicts and confidences are those at ``92ace0fe`` (the Round 19 merge; the
  SHA-256 of the sorted (number, verdict, confidence) list was taken there);
* a Reinvestigate runs v2: an opening read on at least two Demo sources, each read audited before it
  is sent, and a ``search_logs`` read filtered to events with hits;
* its evidence keeps the member and names the read, and the verdict and confidence are the ones the
  v1 path gave the same cases at ``92ace0fe``.

* (part 2, ruling LOGS1-R9 (1)) the cross-source storyline: a few event documents on the Demo
  Elasticsearch source name CASE-000005's user just after its last event, so its v2 reinvestigation
  cites one of them, an evidence reference on a source other than the case's own.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.constants import ActionType
from app.llm import providers

from tests.test_round16_xfdemo import SEED, _app, _case_by_number, _state

#: SHA-256 of the sorted (case number, verdict, confidence) list of the seeded Demo at 92ace0fe.
SEEDED_VERDICTS_SHA256 = "94e42fbe52632132f8407aa8c4ff3a1664ae06dc52842975a1749d3412da0c91"
#: What a Reinvestigate gave at 92ace0fe (the v1 path), case by case.
V1_REINVESTIGATED = {
    "CASE-000005": ("NEEDS_HUMAN", 0.55),
    "CASE-000045": ("FALSE_POSITIVE", 0.97),
    "CASE-000003": ("FALSE_POSITIVE", 0.97),
    "CASE-000012": ("FALSE_POSITIVE", 0.97),
}


@pytest.fixture
def seeded(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setattr(providers, "DEMO_INVESTIGATION_STEP_DELAY_S", 0)
    with TestClient(_app()) as client:
        state = _state(client)
        client.portal.call(lambda: state.enable_demo(mode="seeded", seed=SEED))
        try:
            yield client
        finally:
            client.portal.call(state.disable_demo)


def _rows(client: TestClient, case_id: str) -> list[dict[str, Any]]:
    state = _state(client)
    return client.portal.call(lambda: state.audit.records_for_case(case_id))


def test_the_demo_runs_v2_and_the_seeded_verdicts_are_unchanged(seeded: TestClient) -> None:
    state = _state(seeded)
    assert state.execution_prefs.investigator_logs.mode == "v2"
    cases, _total = seeded.portal.call(lambda: state.cases.list(limit=1000))
    listed = sorted((c.case_number, c.verdict.value if c.verdict else None, c.confidence) for c in cases)
    assert hashlib.sha256(json.dumps(listed).encode()).hexdigest() == SEEDED_VERDICTS_SHA256


def test_a_demo_reinvestigation_reads_in_v2_with_its_verdict_unchanged(seeded: TestClient) -> None:
    case = _case_by_number(seeded, "CASE-000005")
    response = seeded.post(f"/api/cases/{case.case_id}/reinvestigate", json={})
    assert response.status_code == 200, response.text
    after = _case_by_number(seeded, "CASE-000005")
    assert (after.verdict.value, after.confidence) == V1_REINVESTIGATED["CASE-000005"]
    rows = _rows(seeded, case.case_id)
    run_id = next(r["run_id"] for r in reversed(rows) if r.get("action_type") == ActionType.VERDICT.value)
    rows = [r for r in rows if r.get("run_id") == run_id]
    pre = [r for r in rows if r.get("action_type") == ActionType.ES_QUERY.value
           and (r.get("tool_input") or {}).get("status") == "sent"]
    calls = {r.get("tool_name"): r for r in rows if r.get("action_type") == ActionType.TOOL_CALL.value}
    # The opening read reached at least two Demo sources, each read audited before it was sent.
    opening = calls["opening_read"]["tool_input"]["log_reads"]
    assert len({e["source_id"] for e in opening}) >= 2
    opening_ids = {e["read_id"] for e in opening}
    assert opening_ids <= {r["tool_input"]["read_id"] for r in pre}
    # The investigator's own read: search_logs filtered to events, with hits.
    search = calls["search_logs"]["tool_input"]
    assert search["record_kind"] == "event"
    hits = [e for e in search["log_reads"] if e["status"] == "ok" and (e.get("hits") or 0) > 0]
    # Kinds are counted over the rows the read returned (the newest across sources), so a source
    # whose rows were all older than the newest ones reports none; every count is of events.
    assert hits and any((e.get("record_kinds") or {}).get("event") for e in hits)
    assert all(set(e.get("record_kinds") or {}) <= {"event"} for e in hits)
    read_id = search["log_reads"][0]["read_id"]
    assert read_id not in opening_ids
    # Grounding: the member is kept, the read is named, and one of its rows on another source than
    # the case's own (the cross-source storyline) is cited as a sample.
    item = after.evidence[0]
    assert item.event_ids and {r.cited for r in item.event_refs} == {"member", "sample"}
    assert item.read_refs == [read_id]
    elsewhere = [r for r in item.event_refs if r.cited == "sample"]
    assert [r.source_id for r in elsewhere] == ["demo-elastic"] != [case.source_id]
    assert all(r.read_ref.startswith(f"{read_id}.") for r in elsewhere)


@pytest.mark.parametrize("number", ["CASE-000045", "CASE-000003", "CASE-000012"])
def test_demo_reinvestigations_give_the_v1_verdicts(seeded: TestClient, number: str) -> None:
    case = _case_by_number(seeded, number)
    assert seeded.post(f"/api/cases/{case.case_id}/reinvestigate", json={}).status_code == 200
    after = _case_by_number(seeded, number)
    assert (after.verdict.value, after.confidence) == V1_REINVESTIGATED[number]

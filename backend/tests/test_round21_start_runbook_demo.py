"""Round 21 (RBT): Start runbook in the seeded Demo (SPEC sections 5.3, 7 and 11.2).

Offline: the fake Elasticsearch store, the mock model, the deterministic Demo seed (1337).
Pins TRBUG option D1 as RBT builds it (RBT-D9):

* the Demo case path reads the Demo library view: its runbook in trial is listed under
  ``in_trial`` and a direct start answers ``409``, never ``404``;
* the two display-only Demo runbooks (``RunbookCatalog.manual``) are listed under All
  published runbooks and start by hand, writing only the Demo stores at no cost;
* Demo matching, the Demo suggestion pool and the Demo pipeline's catalog never hold them
  (the investigator's guidance is unchanged, #3);
* disabling Demo Mode removes them, and the answer is deterministic for a seed.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import asynccontextmanager
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import Secrets
from app.engine import demo_runbook_trial as demo_trial
from app.engine import runbook_runs as R
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.models import LookupResult
from app.state import AppState
from tests.conftest import mount_moved_routers

SEED = 1337
TRIAL_ID = demo_trial.DEMO_TRIAL_RUNBOOK_ID
TUNED = demo_trial.DEMO_TUNED_ID
SENDER = demo_trial.DEMO_SENDER_ID
DEMO_RUNBOOKS = {TRIAL_ID, TUNED, SENDER}
#: A seeded scanning case with no runbook on it (its id is derived from the seed).
SCAN_CASE = "demo-tune-00000539-0000"
SENTENCE = "Version 1 is in trial. It can be started on a case once it is published."


def _app() -> FastAPI:
    from app.api.routes import router as monolith_router
    from app.api.routes_case_runbooks import router as case_router
    from app.api.routes_runbook_trials import router as trials_router

    secrets = Secrets(_env_file=None, es_store_enabled=False, redis_url="",
                      anthropic_api_key=None, openai_api_key=None)
    mock = MockProvider()
    overrides = {"anthropic": mock, "openai": mock, "mock": mock}

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state = AppState.create(secrets=secrets, es=InMemoryESClient(), provider_overrides=overrides)
        await state.startup(start_poller=False)
        await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True}))
        app.state.tlsoc = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    for router in (monolith_router, trials_router, case_router):
        api.include_router(router)
    mount_moved_routers(api)
    return api


@pytest.fixture(autouse=True)
def _no_lookups(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_execute(state, case, template, *, ran_by, now=None, events=None, load_events=True):
        return LookupResult(tool=template.tool, status="empty", count=0, ran_at="2026-12-22T10:00:00Z",
                            ran_by=ran_by, facts=[{"label": "Events", "value": "0"}])

    monkeypatch.setattr(R, "execute_lookup", fake_execute)


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(_app()) as c:
        yield c


def _state(client: TestClient) -> AppState:
    return client.app.state.tlsoc


@pytest.fixture
def demo(client: TestClient) -> Iterator[TestClient]:
    state = _state(client)
    client.portal.call(lambda: state.enable_demo(mode="seeded", seed=SEED))
    try:
        yield client
    finally:
        client.portal.call(state.disable_demo)


def _cands(client: TestClient, case_id: str = SCAN_CASE, q: str | None = None) -> list[dict[str, Any]]:
    response = client.get(f"/api/cases/{case_id}/runbooks/candidates", params={"q": q} if q else None)
    assert response.status_code == 200, response.text
    return response.json()["candidates"]


def test_the_seeded_scanning_case_lists_the_demo_trial_runbook_in_trial(demo: TestClient) -> None:
    assert demo.get(f"/api/cases/{SCAN_CASE}/runbooks").json()["runs"] == []
    cands = _cands(demo)
    groups = {c["id"]: c["group"] for c in cands}
    assert cands[0]["id"] == "scanning-reconnaissance" and cands[0]["group"] == "best"
    assert groups["generic-incident"] == "fallback"
    last = cands[-1]
    assert last["id"] == TRIAL_ID and last["group"] == "in_trial"
    assert last["title"] == demo_trial.DEMO_TRIAL_TITLE
    assert last["startable"] is False and last["unavailable_reason"] == SENTENCE
    assert last["trial"] == {"version": 1}
    # Search: the runbook in trial is found by its title, below the no-match line's empty
    # startable list; a display-only runbook is found by its title.
    found = _cands(demo, q="approved scanner")
    assert [(c["id"], c["group"]) for c in found] == [(TRIAL_ID, "in_trial")]
    assert [c["id"] for c in _cands(demo, q="lockout")] == [TUNED]


def test_starting_the_demo_trial_runbook_answers_409_not_404(demo: TestClient) -> None:
    response = demo.post(f"/api/cases/{SCAN_CASE}/runbooks", json={"runbook_id": TRIAL_ID})
    assert response.status_code == 409
    assert response.json()["detail"] == {"code": "runbook_state", "message": SENTENCE}
    assert demo.get(f"/api/cases/{SCAN_CASE}/runbooks").json()["runs"] == []


def test_an_automation_rule_naming_the_demo_trial_runbook_reads_not_published(demo: TestClient) -> None:
    """SPEC 5.6 and RBT-D11 in the Demo: automation reads the active library, so a rule
    naming the Demo runbook in trial is skipped as "not published", never as "does not
    exist", and the case-scoped row names no trial or version. Only the Demo audit is
    written."""
    from app.constants import CaseStatus, EntityType, SourceSurface
    from app.models import Case, Entity

    state = _state(demo)
    case = Case(case_id="demo-auto-0001", cluster_signature="sig-demo-auto", source_surface=SourceSurface.INVESTIGATE,
                rule_ids=["suricata"], entity=Entity(type=EntityType.IP, value="203.0.113.9"),
                status=CaseStatus.NEEDS_HUMAN, case_number="CASE-000902", title="Demo automation case")
    demo.portal.call(state.cases.save, case)
    real_rows_before = demo.portal.call(state._real_audit.records_for_case, case.case_id)
    run = demo.portal.call(lambda: R.attach_by_automation(state, case, TRIAL_ID, rule_id="rule-1"))
    assert run is None
    skipped = [r for r in demo.portal.call(state.audit.records_for_case, case.case_id)
               if isinstance(r, dict) and r.get("action") == "run.attach_skipped"]
    assert len(skipped) == 1
    row = skipped[0]
    assert row["tool_input"]["reason"] == "The runbook is not published."
    assert row["result_summary"] == "No runbook attached: The runbook is not published."
    text = repr(row["tool_input"]) + str(row["result_summary"])
    assert "trial" not in text.casefold() and "version" not in text.casefold()
    assert demo.portal.call(state._real_audit.records_for_case, case.case_id) == real_rows_before
    assert list(demo.portal.call(state.runbook_runs.get, case.case_id).runs) == []


def test_the_two_display_only_runbooks_are_listed_under_all_and_start_by_hand(demo: TestClient) -> None:
    state = _state(demo)
    manual = demo.portal.call(state.runbook_library_view.manual_catalog)
    assert [item.runbook.id for item in manual] == sorted([TUNED, SENDER])
    assert all(item.live is not None for item in manual)
    cands = {c["id"]: c for c in _cands(demo)}
    for rid in (TUNED, SENDER):
        assert cands[rid]["group"] == "all" and cands[rid]["origin"] == "operator"
        assert cands[rid]["startable"] is True and cands[rid]["trial"] is None
    assert cands[TUNED]["title"] == demo_trial.DEMO_TUNED_TITLE and cands[TUNED]["version"] == 2
    response = demo.post(f"/api/cases/{SCAN_CASE}/runbooks", json={"runbook_id": TUNED})
    assert response.status_code == 201, response.text
    assert response.json()["run"]["version"] == 2 and response.json()["run"]["runbook_id"] == TUNED
    again = demo.post(f"/api/cases/{SCAN_CASE}/runbooks", json={"runbook_id": TUNED})
    assert again.status_code == 200 and again.json()["already_attached"] is True
    assert TUNED not in {c["id"] for c in _cands(demo)}


def test_starting_one_writes_only_the_demo_run_store(demo: TestClient) -> None:
    state = _state(demo)
    real_rows_before = demo.portal.call(state._real_audit.records_for_case, SCAN_CASE)
    real_usage_before = len(demo.portal.call(lambda: state._real_usage_store.records(limit=500)))
    demo_usage_before = len(demo.portal.call(lambda: state.usage_store.records(limit=500)))
    response = demo.post(f"/api/cases/{SCAN_CASE}/runbooks", json={"runbook_id": SENDER})
    assert response.status_code == 201, response.text
    demo_runs = demo.portal.call(state.runbook_runs.get, SCAN_CASE)
    assert [r.runbook_id for r in demo_runs.runs] == [SENDER]
    real_runs = demo.portal.call(state.real_runbook_runs.get, SCAN_CASE)
    assert list(real_runs.runs) == []
    assert demo.portal.call(state._real_audit.records_for_case, SCAN_CASE) == real_rows_before
    attached = [r for r in demo.portal.call(state.audit.records_for_case, SCAN_CASE)
                if isinstance(r, dict) and r.get("action") == "run.attached"]
    assert len(attached) == 1 and "next_version_in_trial" not in attached[0]["tool_input"]
    assert len(demo.portal.call(lambda: state._real_usage_store.records(limit=500))) == real_usage_before
    assert len(demo.portal.call(lambda: state.usage_store.records(limit=500))) == demo_usage_before
    # The real library holds none of the Demo runbooks.
    for rid in DEMO_RUNBOOKS:
        assert demo.portal.call(state.runbook_library.get, rid) is None


def test_demo_matching_and_the_demo_suggestion_are_unchanged(demo: TestClient) -> None:
    state = _state(demo)
    catalog = demo.portal.call(lambda: R.load_catalog(state))
    real = demo.portal.call(lambda: R.load_catalog(SimpleNamespace(
        runbook_library=state.runbook_library, runbook_catalog_overlay=state.runbook_catalog_overlay)))
    assert [(m.id, m.version) for m in catalog.matchable] == [(m.id, m.version) for m in real.matchable]
    assert catalog.replaced == real.replaced
    assert {m.id for m in catalog.manual} == {TUNED, SENDER}
    assert not DEMO_RUNBOOKS & {m.id for m in catalog.matchable}
    assert not DEMO_RUNBOOKS & {m.id for m in catalog.everything()}
    assert {TUNED, SENDER} <= {m.id for m in catalog.startable()}
    assert TRIAL_ID not in {m.id for m in catalog.startable()}
    assert catalog.published(TUNED) is not None and catalog.published(TRIAL_ID) is None


def test_the_demo_pipeline_catalog_never_holds_the_demo_runbooks(demo: TestClient) -> None:
    state = _state(demo)
    stack = state._demo
    entries = demo.portal.call(stack.runbook_catalog)
    ids = {getattr(e, "id", None) for e in entries}
    assert ids and not DEMO_RUNBOOKS & ids
    investigator = demo.portal.call(state._runbook_catalog)
    assert not DEMO_RUNBOOKS & {m.id for m in investigator.matchable}
    assert investigator.manual == ()


def test_disabling_demo_removes_them(client: TestClient) -> None:
    state = _state(client)
    client.portal.call(lambda: state.enable_demo(mode="seeded", seed=SEED))
    assert {TUNED, SENDER} <= {m.id for m in client.portal.call(lambda: R.load_catalog(state)).manual}
    client.portal.call(state.disable_demo)
    assert state.runbook_library_view is state.runbook_library
    catalog = client.portal.call(lambda: R.load_catalog(state))
    assert catalog.manual == () and catalog.published(TUNED) is None
    from app.constants import CaseStatus, EntityType, SourceSurface
    from app.models import Case, Entity

    case = Case(case_id="case-real-0001", cluster_signature="sig-real", source_surface=SourceSurface.INVESTIGATE,
                rule_ids=["suricata"], entity=Entity(type=EntityType.IP, value="203.0.113.7"),
                status=CaseStatus.NEEDS_HUMAN, case_number="CASE-000901", title="Real case")
    client.portal.call(state.cases.save, case)
    ids = {c["id"] for c in _cands(client, "case-real-0001")}
    assert not DEMO_RUNBOOKS & ids
    response = client.post("/api/cases/case-real-0001/runbooks", json={"runbook_id": TUNED})
    assert response.status_code == 404


def test_the_demo_candidates_are_deterministic_for_a_seed(client: TestClient) -> None:
    state = _state(client)
    seen: list[list[dict[str, Any]]] = []
    for _ in range(2):
        client.portal.call(lambda: state.enable_demo(mode="seeded", seed=SEED))
        try:
            seen.append(_cands(client))
        finally:
            client.portal.call(state.disable_demo)
    assert seen[0] == seen[1]
    assert seen[0][-1]["id"] == TRIAL_ID

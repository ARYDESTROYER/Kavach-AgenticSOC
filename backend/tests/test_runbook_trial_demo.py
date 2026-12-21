"""Round 17 runbook trials, part T6: the Demo-only trial fixture (critique 5).

Offline: the fake Elasticsearch store, the mock model, the deterministic Demo seed. Pins:

* a seeded Demo shows one runbook in trial (a Demo operator copy of the built-in scanning
  runbook, version 1 in review), in the library (``state=trial`` lists it) and in its
  detail, with the trial chip;
* its trial view has a reading, both arms, the People column, the incumbent breakdown
  and the records, from the seeded cases' own labels; an open case's record is blinded;
* the Demo runbook is never written to the real library, and the real trial store holds
  nothing; Start trial and Stop trial answer ``409 runbook_demo_readonly``;
* disabling Demo Mode takes the Demo runbook and its trial away;
* the fixture is deterministic for a seed (pure helpers).
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import Preferences, Secrets
from app.engine import demo_generator as gen
from app.engine import demo_runbook_trial as demo_trial
from app.engine import runbook_trial as RT
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.state import AppState
from app.utils import now_utc, to_millis
from tests.conftest import mount_moved_routers

SEED = 1337
RID = demo_trial.DEMO_TRIAL_RUNBOOK_ID


def _app() -> FastAPI:
    from app.api.routes import router as monolith_router
    from app.api.routes_runbook_trials import router as trials_router
    from app.api.routes_runbooks import router as runbooks_router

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
    for router in (monolith_router, runbooks_router, trials_router):
        api.include_router(router)
    mount_moved_routers(api)
    return api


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


def test_the_seeded_demo_lists_one_runbook_in_trial(demo: TestClient) -> None:
    rows = demo.get("/api/runbooks").json()["runbooks"]
    row = next(r for r in rows if r["id"] == RID)
    assert row["state"] == "trial"
    assert row["origin"] == "operator"
    assert row["trial"]["version"] == 1
    assert row["trial"]["phase"] == "collecting"
    # The reading is on the row before anyone opens the Trial view (review finding).
    assert row["trial"]["paired"] >= 30 and row["trial"]["reading"] is not None
    trial_rows = demo.get("/api/runbooks", params={"state": "trial"}).json()["runbooks"]
    assert [r["id"] for r in trial_rows] == [RID]
    detail = demo.get(f"/api/runbooks/{RID}").json()
    assert detail["in_review"]["version"] == 1
    assert detail["trial"]["version"] == 1
    assert detail["summary"]["replaces"] == demo_trial.DEMO_TRIAL_BASE_ID


def test_the_demo_trial_view_has_every_section(demo: TestClient) -> None:
    view = demo.get(f"/api/runbooks/{RID}/trial").json()
    assert view["trial"]["started_by"] == demo_trial.DEMO_TRIAL_STARTER
    assert view["reading"]["reading"] in {"not_enough_evidence", "no_clear_difference", "trial_ahead", "trial_behind"}
    assert view["reading"]["paired"] >= 30, view["reading"]
    assert view["reading"]["days_running"] >= view["reading"]["min_days"]
    assert view["normal"]["would_close"]["rate"] is not None  # from 30 paired cases
    assert view["with_trial"]["would_close"]["of"] == view["reading"]["paired"]
    disagreements = view["disagreements"]
    assert disagreements["discordant"] >= 2
    assert disagreements["normal_right"] >= 1
    assert disagreements["waiting"] >= 1
    assert view["people"]["note"] == "comparison, not cause"
    assert view["people"]["cases"] >= 1
    assert view["incumbents"] and view["incumbents"][0]["kind"] == "other_runbook"
    assert view["incumbents"][0]["runbook_id"] == demo_trial.DEMO_TRIAL_BASE_ID
    assert view["separate"]["identical_by_construction"] == demo_trial.DEMO_IDENTICAL
    assert view["separate"]["excluded"] == {"timeout": 1}
    assert view["per_rule"]


def test_an_open_case_record_is_blinded_in_the_demo(demo: TestClient) -> None:
    page = demo.get(f"/api/runbooks/{RID}/trial/records").json()
    assert page["total"] >= 30
    hidden = [r for r in page["records"] if r["normal"]["hidden"] == "until_closed"]
    assert hidden, "the open case the normal investigation left for a person is blinded"
    for record in hidden:
        assert record["with_trial"]["hidden"] == "until_closed"
        assert record["normal"]["verdict"] is None and record["with_trial"]["action"] is None


def test_the_demo_never_writes_the_real_library_or_real_trials(demo: TestClient) -> None:
    state = _state(demo)
    real_rows = demo.portal.call(state.runbook_library.list_rows)
    assert all(r.id != RID for r in real_rows)
    assert demo.portal.call(lambda: state.runbook_library.get(RID)) is None
    assert demo.portal.call(state.real_runbook_trials.active_trials) == []
    detail = demo.get(f"/api/runbooks/{RID}").json()
    start = demo.post(f"/api/runbooks/{RID}/trial", json={
        "version": 1, "content_hash": detail["in_review"]["content_hash"],
        "expected_revision": detail["revision"],
    })
    assert start.status_code == 409 and start.json()["detail"]["code"] == "runbook_demo_readonly"
    stop = demo.post(f"/api/runbooks/{RID}/trial/stop", json={"reason": "enough"})
    assert stop.status_code == 409 and stop.json()["detail"]["code"] == "runbook_demo_readonly"


def test_disabling_demo_takes_the_demo_trial_away(client: TestClient) -> None:
    state = _state(client)
    client.portal.call(lambda: state.enable_demo(mode="seeded", seed=SEED))
    assert client.get(f"/api/runbooks/{RID}").status_code == 200
    client.portal.call(state.disable_demo)
    assert client.get(f"/api/runbooks/{RID}").status_code == 404
    assert all(r["id"] != RID for r in client.get("/api/runbooks").json()["runbooks"])
    assert client.get(f"/api/runbooks/{RID}/trial").status_code == 404


# --------------------------------------------------------------------------- #
# The pure fixture
# --------------------------------------------------------------------------- #
def _seeded():
    now_ms = to_millis(now_utc())
    org = gen.build_org(SEED)
    history = gen.generate_historical_cases(SEED, org, history_days=30, run_id="r", now_millis=now_ms)
    recent, _ = gen.generate_recent_preseed(SEED, org, run_id="r", now_millis=now_ms)
    hitl, tuner = gen.generate_capability_seed_cases(SEED, org, run_id="r", now_millis=now_ms)
    return [*history, *recent, *hitl, *tuner], now_ms


def test_the_demo_runbook_is_eligible_and_names_rules_known_before_the_verdict() -> None:
    doc = demo_trial.demo_trial_runbook(datetime.now(timezone.utc))
    version = doc.in_review
    assert doc.id == RID and version.version == 1 and doc.live is None
    eligibility = RT.trial_eligibility(version.definition, runbook_id=RID, version=1, origin="operator",
                                       prefs=Preferences(), state="in_review")
    assert eligibility.eligible, eligibility.message
    assert "demo_noisy_scanner" in version.definition.applies_when.rule_ids
    assert any(demo_trial.DEMO_TRIAL_BENIGN_LINE in (s.benign_if or "") for s in version.definition.steps)


def test_the_fixture_is_deterministic_and_only_takes_cases_after_the_start() -> None:
    cases, now_ms = _seeded()
    now = datetime.fromtimestamp(now_ms / 1000, tz=timezone.utc)
    meta = demo_trial.demo_trial_meta(seed=SEED, now=now, content_hash="h")
    started = now - timedelta(days=demo_trial.DEMO_TRIAL_DAYS)
    first = demo_trial.demo_trial_records(meta, cases, seed=SEED, prefs=Preferences(), started=started)
    again = demo_trial.demo_trial_records(meta, cases, seed=SEED, prefs=Preferences(), started=started)
    assert [r.model_dump() for r in first] == [r.model_dump() for r in again]
    assert len(first) >= 30
    for record in first:
        assert record.sampled_at >= meta.started_at
        assert record.trial_id == meta.trial_id
        # The normal arm is the case as it stands: no record carries a cost on the trial
        # surface beyond the illustrative Demo figure, and none names a verdict it lacks.
        assert record.live.action in ("close", "escalate", "person")


def test_the_demo_trial_service_reads_the_demo_runbook(demo: TestClient) -> None:
    """The Demo trial service matches new Demo cases against the Demo runbook (the
    library view), so its self-healing read never ends the seeded trial as a changed
    version; the real service stays on the real library and is paused."""
    state = _state(demo)
    service = state.trial_shadows
    assert service is not state.real_trial_shadows
    record = demo.portal.call(lambda: service.env.library().get(RID))
    assert record is not None and record.runbook.in_review.version == 1
    assert demo.portal.call(lambda: state.real_trial_shadows.env.library().get(RID)) is None
    assert state.real_trial_shadows.wants_snapshot() is False
    # Reading the view twice keeps the trial running (no self-healing end).
    demo.get(f"/api/runbooks/{RID}/trial")
    meta = demo.portal.call(lambda: state.runbook_trials.current(RID))
    assert meta is not None and meta.phase != "ended"


def test_the_demo_preview_counts_the_seeded_cases_its_runbook_would_take(demo: TestClient) -> None:
    """The Start trial preview reads the Demo runbook through the same library view: it
    counts the seeded scanner cases the version would match, as it would replace the
    built-in it was derived from."""
    body = demo.get(f"/api/runbooks/{RID}/trial/preview", params={"version": 1}).json()
    assert body["version"] == 1
    assert body["considered"] > 0
    assert body["matched"] > 0
    # Eligibility is about the version's text (would the investigator be given it?), never
    # about a running trial; a second start answers 409 on its own.
    assert body["eligibility"]["eligible"] is True

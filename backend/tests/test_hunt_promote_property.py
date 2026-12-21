"""Round 20 HUNT part 2 (SPEC 5.4, HUNT-D17, 9.1 items 73 to 75): what Promote does to a case.

``pipeline.register_held_candidate`` registers the lead's cluster as a held case a person owns
(``decision_by = ANALYST``, the assignee and an ``assigned`` entry), with no analyst-policy close,
so a later alerts-role or signal cluster for the signature only attaches (``engine/ingest.py``,
``is_attach_only``): it is never forwarded, drained or closed by ``apply()``. Promote on a
signature with an open case attaches and opens nothing, a policy match leaves the case open with
``policy_matched``, and an Event activity case's clocks start at the promotion. A ring lead's
events are re-read from the ring by id, a lead none of whose events can be read answers ``409
hunt_lead_events_gone``, and Investigate answers ``202`` at once with a forced manual run."""

from __future__ import annotations

import json
import time
from contextlib import asynccontextmanager
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import AnalystRulePolicy, CorrelationRule, Preferences
from app.constants import CaseStatus, CorrelationMode, DecisionBy, EntityType, SourceSurface
from app.engine import hunt_leads as hl
from app.engine.correlation import correlate
from app.engine.events_routing import event_activity_span, is_event_activity
from app.engine.ingest import handle_clusters
from app.models import RawEvent
from app.utils import iso_now
from tests._evr_helpers import measured_entities, routing_prefs

asyncio_mark = pytest.mark.asyncio
BASE = 1_700_000_000_000
STAMP = "2026-12-15T07:30:00+00:00"


def _events(ip: str, n: int, *, role: str = "alerts", prefix: str = "e", severity: float = 3.0) -> list[RawEvent]:
    return [
        RawEvent(id=f"{prefix}-{ip}-{i}", index="logs", source={}, timestamp_millis=BASE + i * 1000, ip=ip,
                 user="u", host="h", rule="r", rule_name="r", severity=severity, index_role=role,
                 source_id="s1", source_name="s1")
        for i in range(n)
    ]


def _quiet(prefs: Preferences) -> Preferences:
    p = prefs.model_copy(deep=True)
    p.enrichment.enabled = False
    p.default_correlation = CorrelationRule(mode=CorrelationMode.THRESHOLD, n=2, window_seconds=3600,
                                            group_by=EntityType.IP)
    return p


def _entries(who: str = "ann", lead_id: str = "hunt-0123456789ab.k1") -> list[dict[str, Any]]:
    return [
        {"ts": STAMP, "event": "assigned", "assignee": who, "analyst": who, "by": who, "to": who},
        {"ts": STAMP, "event": "hunt_promoted", "run_id": lead_id.split(".")[0], "lead_key": "k1",
         "lead_id": lead_id, "methods": ["random"], "reviewed_date": "2026-12-14", "by": who},
    ]


def _script_close(mock_provider) -> None:
    """A run, if one started, would close the case as a false positive."""
    mock_provider.push("router", json.dumps({"bucket": "needs_strong_model", "confidence": 0.9, "reason": "x"}))
    mock_provider.push("investigator", json.dumps({
        "action": "final", "reasoning": "scripted",
        "verdict": {"verdict": "FALSE_POSITIVE", "confidence": 0.99,
                    "evidence": [{"summary": "scripted", "event_ids": []}], "mitre": [],
                    "recommended_action": "none", "reproduce_query": "x"},
    }))


# --------------------------------------------------------------------------- #
# 73: the property
# --------------------------------------------------------------------------- #
@asyncio_mark
@pytest.mark.parametrize("role,severity", [("alerts", 3.0), ("events", 9.5)])
async def test_a_promoted_case_is_never_forwarded_drained_or_closed(app_state, mock_provider, role: str,
                                                                   severity: float) -> None:
    prefs = _quiet(app_state.prefs)
    prefs.background_scan_enabled = True
    (cluster,) = correlate(_events("192.0.2.60", 3, prefix="first"), prefs)
    case, attached, policy = await app_state.pipeline.register_held_candidate(
        cluster, SourceSurface.INVESTIGATE, prefs, assignee="ann", actor="ann", history_entries=_entries())
    assert attached is False and policy is False
    assert case.status == CaseStatus.OPEN and case.decision_by == DecisionBy.ANALYST
    assert case.assignee == "ann" and case.verdict is None
    assert [e["event"] for e in case.history if e.get("event") in ("assigned", "hunt_promoted")] == [
        "assigned", "hunt_promoted"]

    _script_close(mock_provider)
    for wave in range(3):
        more = correlate(_events("192.0.2.60", 4 + wave, role=role, prefix=f"more{wave}", severity=severity), prefs)
        stats = await handle_clusters(more, prefs, cases=app_state.cases, pipeline=app_state.pipeline,
                                      source_surface=SourceSurface.AUTOMATED_SCAN)
        assert stats["investigated"] == 0 and stats["attached"] == 1, stats
    stored = await app_state.cases.get(case.case_id)
    assert stored.status == CaseStatus.OPEN and stored.decision_by == DecisionBy.ANALYST
    assert stored.verdict is None and stored.assignee == "ann"
    assert mock_provider.calls == []
    cases, total = await app_state.cases.list(limit=10)
    assert total == 1


@asyncio_mark
async def test_promote_on_an_open_signature_attaches_and_opens_nothing(app_state, mock_provider) -> None:
    prefs = _quiet(app_state.prefs)
    prefs.background_scan_enabled = False  # the first tick registers a candidate only
    clusters = correlate(_events("192.0.2.61", 3), prefs)
    await handle_clusters(clusters, prefs, cases=app_state.cases, pipeline=app_state.pipeline,
                          source_surface=SourceSurface.AUTOMATED_SCAN)
    (candidate,), _total = await app_state.cases.list(limit=10)
    assert candidate.decision_by is None
    (again,) = correlate(_events("192.0.2.61", 3), prefs)
    case, attached, _policy = await app_state.pipeline.register_held_candidate(
        again, SourceSurface.INVESTIGATE, prefs, assignee="ann", actor="ann", history_entries=_entries())
    assert attached is True and case.case_id == candidate.case_id
    stored = await app_state.cases.get(candidate.case_id)
    assert stored.decision_by == DecisionBy.ANALYST and stored.assignee == "ann"
    assert any(e.get("event") == "hunt_promoted" for e in stored.history)
    assert (await app_state.cases.list(limit=10))[1] == 1
    assert mock_provider.calls == []


async def _assigned_candidate(app_state: Any, prefs: Preferences, ip: str, owner: str) -> Any:
    """An open candidate someone took through ``POST /cases/{id}/assign``: an assignee and an
    ``assigned`` entry, no decision, no verdict (so a promotion rebuilds it)."""
    clusters = correlate(_events(ip, 3), prefs)
    await handle_clusters(clusters, prefs, cases=app_state.cases, pipeline=app_state.pipeline,
                          source_surface=SourceSurface.AUTOMATED_SCAN)
    (candidate,), _total = await app_state.cases.list(limit=10)
    candidate.assignee = owner
    candidate.history.append({"ts": STAMP, "event": "assigned", "assignee": owner, "analyst": owner, "by": owner})
    await app_state.cases.save(candidate)
    stored = await app_state.cases.get(candidate.case_id)
    assert stored.decision_by is None and stored.verdict is None and stored.assignee == owner
    return stored


def _kept(stored: Any, owner: str, asked: str) -> None:
    assert stored.assignee == owner
    assigned = [e for e in stored.history if e.get("event") == "assigned"]
    assert [e.get("assignee") for e in assigned] == [owner], "no entry claims the promoter took the case"
    (promoted,) = [e for e in stored.history if e.get("event") == "hunt_promoted"]
    assert promoted["kept_assignee"] == owner and promoted["by"] == asked


@asyncio_mark
async def test_promote_never_takes_an_assigned_candidate_from_its_owner(app_state, mock_provider) -> None:
    """BS-5: an open candidate Alice assigned herself (no decision yet, so the promotion
    rebuilds it) keeps Alice; the lead joins her case and no entry says Ann took it."""
    prefs = _quiet(app_state.prefs)
    prefs.background_scan_enabled = False
    candidate = await _assigned_candidate(app_state, prefs, "192.0.2.63", "alice")
    (again,) = correlate(_events("192.0.2.63", 3), prefs)
    case, attached, _policy = await app_state.pipeline.register_held_candidate(
        again, SourceSurface.INVESTIGATE, prefs, assignee="ann", actor="ann", history_entries=_entries("ann"))
    assert attached is True and case.case_id == candidate.case_id
    stored = await app_state.cases.get(candidate.case_id)
    assert stored.decision_by == DecisionBy.ANALYST and stored.verdict is None
    _kept(stored, "alice", "ann")
    assert mock_provider.calls == []


@asyncio_mark
async def test_promote_keeps_the_owner_of_a_case_it_attaches_to(app_state, mock_provider) -> None:
    """BS-5, the attach path: a case a person already owns (decided by a person) keeps its
    owner, and a second promotion of the same lead adds nothing (BS-6)."""
    prefs = _quiet(app_state.prefs)
    prefs.background_scan_enabled = False
    (cluster,) = correlate(_events("192.0.2.64", 3), prefs)
    owned, _attached, _policy = await app_state.pipeline.register_held_candidate(
        cluster, SourceSurface.INVESTIGATE, prefs, assignee="alice", actor="alice",
        history_entries=[_entries("alice")[0]])
    (again,) = correlate(_events("192.0.2.64", 3), prefs)
    case, attached, _policy = await app_state.pipeline.register_held_candidate(
        again, SourceSurface.INVESTIGATE, prefs, assignee="ann", actor="ann", history_entries=_entries("ann"))
    assert attached is True and case.case_id == owned.case_id
    _kept(await app_state.cases.get(owned.case_id), "alice", "ann")
    (third,) = correlate(_events("192.0.2.64", 3), prefs)
    await app_state.pipeline.register_held_candidate(
        third, SourceSurface.INVESTIGATE, prefs, assignee="ann", actor="ann", history_entries=_entries("ann"))
    _kept(await app_state.cases.get(owned.case_id), "alice", "ann")


@asyncio_mark
async def test_a_policy_match_leaves_the_case_open(app_state, mock_provider) -> None:
    prefs = _quiet(app_state.prefs)
    prefs.analyst_rule_policies = [AnalystRulePolicy(rule_id="r", reason="Declared benign in the test.")]
    (cluster,) = correlate(_events("192.0.2.62", 3), prefs)
    case, _attached, policy = await app_state.pipeline.register_held_candidate(
        cluster, SourceSurface.INVESTIGATE, prefs, assignee="ann", actor="ann", history_entries=_entries())
    assert policy is True
    stored = await app_state.cases.get(case.case_id)
    assert stored.status == CaseStatus.OPEN and stored.decision_by == DecisionBy.ANALYST
    promoted = next(e for e in stored.history if e.get("event") == "hunt_promoted")
    assert promoted["policy_matched"] is True
    assert mock_provider.calls == []


@asyncio_mark
async def test_promoting_event_activity_starts_its_clocks(app_state) -> None:
    prefs = routing_prefs(base=app_state.prefs)
    first = measured_entities()[0]
    stats = await handle_clusters([first], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
                                  source_surface=SourceSurface.AUTOMATED_SCAN)
    assert stats["candidates"] == 1
    (activity,), _total = await app_state.cases.list(limit=10)
    assert is_event_activity(activity)
    _entered, left_at, _by = event_activity_span(activity)
    assert left_at is None
    stamp = iso_now()
    entries = [{**e, "ts": stamp} for e in _entries()]
    case, attached, _policy = await app_state.pipeline.register_held_candidate(
        measured_entities()[0], SourceSurface.INVESTIGATE, prefs, assignee="ann", actor="ann",
        history_entries=entries)
    assert attached is True and case.case_id == activity.case_id
    stored = await app_state.cases.get(activity.case_id)
    assert not is_event_activity(stored)
    assert stored.decision_by == DecisionBy.ANALYST and stored.assignee == "ann"
    _entered, left_at, left_by = event_activity_span(stored)
    assert left_by == "person" and left_at == stamp


# --------------------------------------------------------------------------- #
# 74: ring refs and events gone
# --------------------------------------------------------------------------- #
@asyncio_mark
async def test_a_ring_leads_events_are_re_read_by_id() -> None:
    from app.connectors.base import before_send_scope

    held = [RawEvent(id=f"r-{i}", index="ring", source={}, timestamp_millis=BASE + i, ip="192.0.2.70")
            for i in range(3)]
    opened = hl.Opened("push-1", "Push", "ring", ring=held)
    sent: list[Any] = []

    async def note(source_id: Any, *_rest: Any) -> None:
        sent.append(source_id)

    with before_send_scope(note):
        found = await hl.read_refs(opened, [{"id": "r-1", "index": "ring"}, {"id": "gone", "index": "ring"}],
                                   Preferences())
    assert list(found) == [("ring", "r-1")] and found[("ring", "r-1")].id == "r-1"
    assert sent == ["push-1"]


# --------------------------------------------------------------------------- #
# The routes: events gone, Investigate
# --------------------------------------------------------------------------- #
@pytest.fixture
def box() -> Any:
    from app.api.routes import router
    from app.api.routes_hunts import router as hunts_router
    from hunt_run_support import make_state, report, scheduled_run
    from tests.conftest import mount_moved_routers

    holder: dict[str, Any] = {}

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state, stack = await make_state(0)
        _job, run_id = await scheduled_run(state)
        holder.update(state=state, stack=stack, run_id=run_id, report=await report(state, run_id))
        app.state.tlsoc = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    api.include_router(router)
    api.include_router(hunts_router)
    mount_moved_routers(api)
    with TestClient(api) as client:
        holder["client"] = client
        yield SimpleNamespace(**holder)


def _code(resp: Any) -> str:
    detail = resp.json().get("detail")
    return detail.get("code") if isinstance(detail, dict) else str(detail)


def test_a_lead_none_of_whose_events_can_be_read_answers_409(box, monkeypatch) -> None:
    async def nothing(_state: Any, _stack: Any, _sid: str) -> None:
        return None

    monkeypatch.setattr(hl, "open_source", nothing)
    lead = box.report["leads"][0]
    resp = box.client.post(f"/api/hunts/leads/{lead['lead_id']}/promote", json={})
    assert resp.status_code == 409 and _code(resp) == "hunt_lead_events_gone", resp.text
    leads = box.client.get("/api/hunts/leads", params={"from": box.report["reviewed_date"],
                                                       "to": box.report["reviewed_date"]}).json()["items"]
    assert next(row for row in leads if row["lead_id"] == lead["lead_id"])["state"] != "promoted"


def test_investigate_answers_202_at_once_with_a_forced_manual_run(box, monkeypatch) -> None:
    from app.api import routes as base_routes

    started: list[dict[str, Any]] = []

    async def fake_run(pipeline: Any, cluster: Any, surface: Any, prefs: Any, **kwargs: Any) -> None:
        started.append({"cluster": cluster, "surface": surface, **kwargs})

    monkeypatch.setattr(base_routes, "_run_manual_investigation", fake_run)
    lead = box.report["leads"][0]
    resp = box.client.post(f"/api/hunts/leads/{lead['lead_id']}/investigate", json={})
    assert resp.status_code == 202, resp.text
    body = resp.json()
    assert set(body) == {"case_id", "run_id"} and body["run_id"]
    for _ in range(100):  # the run is spawned after the answer
        if started:
            break
        time.sleep(0.02)
    assert len(started) == 1
    run = started[0]
    assert run["trigger"] == "manual" and run["known_case_id"] == run["target_case_id"] == body["case_id"]
    assert run["run_id"] == body["run_id"] and run["surface"] == SourceSurface.INVESTIGATE

    async def case() -> Any:
        return await box.state.cases.get(body["case_id"])

    stored = box.client.portal.call(case)
    assert stored.decision_by == DecisionBy.ANALYST
    again = box.client.post(f"/api/hunts/leads/{lead['lead_id']}/investigate", json={})
    assert again.status_code == 202 and again.json()["case_id"] == body["case_id"]
    assert again.json()["run_id"] != body["run_id"]


def test_investigate_needs_cases_reinvestigate() -> None:
    from app.api.routes_hunts import router

    route = next(r for r in router.routes if getattr(r, "path", "").endswith("/leads/{lead_id}/investigate"))
    names = {getattr(d.call, "__qualname__", "") + repr(getattr(d.call, "__closure__", None))
             for d in route.dependant.dependencies}
    cells = []
    for dep in route.dependant.dependencies:
        for cell in getattr(dep.call, "__closure__", None) or ():
            cells.append(cell.cell_contents)
    assert "reinvestigate" in cells and "cases" in cells, names

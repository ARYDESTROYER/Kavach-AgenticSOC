"""Round 20 HUNT part 2 (SPEC 4.5, 4.6, 9.1 items 46 to 49, 52, 61, 63): the daily event
review's routes, with sign-in off (the no-auth profile), and the scheduler health row.

The schedule: the plan's one-write PUT with its revision, enable (needs a passing source test)
and disable; Run now and the active run; the reports; the library; ``hunting_moved`` on
``PUT /api/settings``; ``hunt_run`` refused by ``POST /api/jobs``; the role floor."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from datetime import timedelta
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app.config import SourceInstance
from app.constants import SourceType
from app.engine import hunt_plan
from app.es.fake import InMemoryESClient
from app.state import AppState
from tests.conftest import mount_moved_routers

SOURCE = SourceInstance(id="siem", source_type=SourceType.ELASTICSEARCH, is_primary=True,
                        config={"data_view_pattern": "logs-*", "index_patterns": [
                            {"id": "ev", "pattern": "logs-events-*", "role": "events", "label": "Events"}]})


@pytest.fixture
def box(secrets, mock_provider, monkeypatch) -> Any:
    from app.api.routes import router
    from app.api.routes_hunts import router as hunts_router
    from app.api.routes_jobs import router as jobs_router

    holder: dict[str, Any] = {}
    overrides = {"anthropic": mock_provider, "openai": mock_provider, "mock": mock_provider}

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state = AppState.create(secrets=secrets, es=InMemoryESClient(), provider_overrides=overrides)
        await state.startup(start_poller=False)
        await state.job_runner.stop()
        prefs = state.prefs.model_copy(deep=True)
        prefs.setup_complete = True
        prefs.sources = [SOURCE]
        prefs.hunting = prefs.hunting.model_copy(update={"sources": ["siem"]})
        await state.update_prefs(prefs)
        app.state.tlsoc = state
        holder["state"] = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    api.include_router(router)
    api.include_router(hunts_router)
    api.include_router(jobs_router)
    mount_moved_routers(api)
    with TestClient(api) as client:
        holder["client"] = client
        yield SimpleNamespace(**holder)


def _code(resp: Any) -> str:
    detail = resp.json().get("detail")
    return detail.get("code") if isinstance(detail, dict) else str(detail)


def test_the_schedule_reads_off_and_never_serves_the_salt(box) -> None:
    resp = box.client.get("/api/hunts/schedule")
    assert resp.status_code == 200
    body = resp.json()
    assert body["state"] == "off" and body["plan"]["sources"] == ["siem"] and body["plan_reads"]["fits"]
    assert "salt" not in resp.text
    assert [r["source_id"] for r in body["readiness"]] == ["siem"] and body["readiness"][0]["ready"] is False


def test_the_schedule_names_the_zone_it_runs_in(box) -> None:
    """HUNT part 3 (the Console): an empty plan zone means the SLA policy's zone, and the
    schedule names it, so the enable dialog and the Schedule tab never print "()"."""
    from app.engine.hunt_schedule import schedule_zone

    body = box.client.get("/api/hunts/schedule").json()
    assert body["plan"]["schedule"]["timezone"] == ""
    assert body["zone"] == schedule_zone(box.state.prefs)[1]
    saved = box.client.put("/api/hunts/schedule", json={"plan": {"schedule": {"timezone": "Europe/London"}},
                                                        "expected_plan_revision": 0})
    assert saved.status_code == 200 and saved.json()["zone"] == "Europe/London"


def test_the_plan_saves_once_per_revision(box) -> None:
    first = box.client.put("/api/hunts/schedule", json={"plan": {"history_days": 21}, "expected_plan_revision": 0})
    assert first.status_code == 200 and first.json()["plan"]["plan_revision"] == 1
    assert first.json()["plan"]["history_days"] == 21
    stale = box.client.put("/api/hunts/schedule", json={"plan": {"history_days": 7}, "expected_plan_revision": 0})
    assert stale.status_code == 409 and _code(stale) == "hunt_revision_conflict"
    bad = box.client.put("/api/hunts/schedule", json={"plan": {"schedule": {"local_time": "06:75"}},
                                                     "expected_plan_revision": 1})
    assert bad.status_code == 422 and _code(bad) == "hunt_schedule_invalid"
    assert bad.json()["detail"]["message"].startswith("schedule.local_time:")
    # HUNT part 3 (REV-08): lead triage is available in this version, so the switch saves.
    assert box.client.get("/api/hunts/schedule").json()["triage_available"] is True
    triage = box.client.put("/api/hunts/schedule", json={"plan": {"slots": {"lead_triage": True}},
                                                        "expected_plan_revision": 1})
    assert triage.status_code == 200 and triage.json()["plan"]["slots"]["lead_triage"] is True


def test_the_settings_route_answers_hunting_moved(box) -> None:
    settings = box.client.get("/api/settings").json()
    prefs = settings.get("prefs", settings)
    changed = dict(prefs)
    changed["hunting"] = {**prefs["hunting"], "history_days": 9}
    resp = box.client.put("/api/settings", json=changed)
    assert resp.status_code == 409 and _code(resp) == "hunting_moved"
    assert resp.json()["detail"]["message"] == "Change the daily event review on the Hunts page, Schedule tab."
    same = box.client.put("/api/settings", json=prefs)
    assert same.status_code == 200


def _review_on(box: Any) -> None:
    from app.engine import hunt_schedule as sched
    from app.stores.hunts import SCHEDULE_KEY, hunt_store_for

    def change(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
        doc = sched.with_defaults(payload)
        doc.update({"state": "on", "owner": "", "owner_display": "", "owner_generation": "", "owner_auth_off": True,
                    "generation": int(doc["generation"]) + 1, "enabled_at": "2026-12-01T00:00:00Z",
                    "changed_at": "2026-12-01T00:00:00Z", "salt": doc.get("salt") or "a" * 64})
        return doc

    box.client.portal.call(hunt_store_for(box.state.kv).mutate, SCHEDULE_KEY, change)


def _zone_rows(box: Any) -> list[dict[str, Any]]:
    async def read() -> list[dict[str, Any]]:
        rows = await box.state.control_audit.records(limit=500)
        return [r for r in rows if r.get("action") == "hunt.schedule_changed"]

    return box.client.portal.call(read)


def test_an_sla_zone_change_that_moves_the_review_names_the_hours_it_leaves(box, monkeypatch) -> None:
    """BS-7: the review runs in the SLA policy's zone (its own is empty, the default). Moving
    that zone west in Settings while the review is on writes the hunt.schedule_changed row
    the Schedule tab's warning reads, with the unreviewed span; with the review off, or a
    save that does not move the zone, nothing is written."""
    from datetime import datetime, timezone

    from app.engine import hunt_schedule as sched

    monkeypatch.setattr(sched, "now_utc", lambda: datetime(2026, 12, 16, 12, 0, tzinfo=timezone.utc))
    prefs = box.state.prefs.model_copy(deep=True)
    prefs.hunting = prefs.hunting.model_copy(update={"schedule": prefs.hunting.schedule.model_copy(
        update={"timezone": "", "local_time": "06:00"})})
    prefs.sla = prefs.sla.model_copy(update={"timezone": "Asia/Kolkata"})
    box.client.portal.call(box.state.update_prefs, prefs)
    # Off: a zone move leaves nothing unreviewed, so nothing is noted.
    assert box.client.put("/api/settings", json={"sla": {"timezone": "Europe/London"}}).status_code == 200
    assert _zone_rows(box) == []
    assert box.client.put("/api/settings", json={"sla": {"timezone": "Asia/Kolkata"}}).status_code == 200
    _review_on(box)
    # A save that does not move the zone writes nothing.
    assert box.client.put("/api/settings", json={"sla": {"timezone": "Asia/Kolkata"}}).status_code == 200
    assert _zone_rows(box) == []
    moved = box.client.put("/api/settings", json={"sla": {"timezone": "America/New_York"}})
    assert moved.status_code == 200, moved.text
    (row,) = _zone_rows(box)
    assert row["tool_input"]["unreviewed_from"] == "2026-12-15T18:30:00.000Z"
    assert row["tool_input"]["unreviewed_to"] == "2026-12-16T05:00:00.000Z"
    assert (row["tool_input"]["zone_from"], row["tool_input"]["zone_to"]) == ("Asia/Kolkata", "America/New_York")
    assert "unreviewed" in row["result_summary"] and row["surface"] == "hunts"
    # The review's own zone, when set, is not moved by the SLA policy.
    prefs = box.state.prefs.model_copy(deep=True)
    prefs.hunting = prefs.hunting.model_copy(update={"schedule": prefs.hunting.schedule.model_copy(
        update={"timezone": "UTC"})})
    box.client.portal.call(box.state.update_prefs, prefs)
    assert box.client.put("/api/settings", json={"sla": {"timezone": "Asia/Tokyo"}}).status_code == 200
    assert len(_zone_rows(box)) == 1


def test_a_hunt_run_is_never_submitted_through_the_jobs_route(box) -> None:
    resp = box.client.post("/api/jobs", json={"kind": "hunt_run", "params": {}, "idempotency_key": "hunt-key-1"})
    assert resp.status_code == 422 and _code(resp) == "hunt_run_not_submittable"


def test_enable_needs_a_passing_source_test_and_disable_turns_it_off(box, monkeypatch) -> None:
    refused = box.client.post("/api/hunts/schedule/enable",
                              json={"expected_state_revision": 0, "expected_plan_revision": 0})
    assert refused.status_code == 409 and _code(refused) == "hunt_source_not_ready"
    assert refused.json()["detail"]["message"] == "siem has no passing source test in the last 7 days. Test it first."
    monkeypatch.setattr(hunt_plan, "test_passing", lambda _report, _now: True)
    stale = box.client.post("/api/hunts/schedule/enable",
                            json={"expected_state_revision": 5, "expected_plan_revision": 0})
    assert stale.status_code == 409 and _code(stale) == "hunt_revision_conflict"
    on = box.client.post("/api/hunts/schedule/enable", json={"expected_state_revision": 0,
                                                            "expected_plan_revision": 0})
    assert on.status_code == 200
    body = on.json()
    assert body["state"] == "on" and body["owner"] == "" and body["generation"] == 1 and body["next_fire"]
    off = box.client.post("/api/hunts/schedule/disable", json={"expected_state_revision": body["state_revision"]})
    assert off.status_code == 200 and off.json()["state"] == "off"


def test_disable_and_a_new_owner_stop_a_claimed_scheduled_run(box, monkeypatch) -> None:
    from app.constants import JobStatus
    from app.engine import hunt_schedule as sched

    monkeypatch.setattr(hunt_plan, "test_passing", lambda _report, _now: True)
    on = box.client.post("/api/hunts/schedule/enable", json={"expected_state_revision": 0,
                                                            "expected_plan_revision": 0}).json()
    fire = sched.parse_iso(on["next_fire"]["at"])

    async def claim() -> Any:
        return await sched.tick(box.state, now=fire + timedelta(seconds=30))

    first = box.client.portal.call(claim)
    assert first.claimed == on["next_fire"]["fire_date"] and first.submitted
    state_now = box.client.get("/api/hunts/schedule").json()
    assert state_now["active_run"]["job_id"] == first.submitted
    off = box.client.post("/api/hunts/schedule/disable", json={"expected_state_revision": state_now["state_revision"]})
    assert off.status_code == 200
    body = off.json()
    assert body["state"] == "off" and body["active_run"] is None
    day = next(d for d in body["days"] if d["fire_date"] == first.claimed)
    assert (day["state"], day["reason"]) == ("failed", "cancelled")
    job = box.client.portal.call(box.state.jobs.get, first.submitted)
    assert job.status == JobStatus.CANCELLED
    # Turned on again by someone else: the next claim of the old generation is ended too.
    again = box.client.post("/api/hunts/schedule/enable", json={"expected_state_revision": body["state_revision"],
                                                               "expected_plan_revision": 0}).json()
    fire = sched.parse_iso(again["next_fire"]["at"])
    second = box.client.portal.call(claim)
    assert second.claimed == again["next_fire"]["fire_date"] and second.submitted
    revision = box.client.get("/api/hunts/schedule").json()["state_revision"]
    renewed = box.client.post("/api/hunts/schedule/enable", json={"expected_state_revision": revision,
                                                                 "expected_plan_revision": 0}).json()
    assert renewed["generation"] == again["generation"] + 1 and renewed["active_run"] is None
    job = box.client.portal.call(box.state.jobs.get, second.submitted)
    assert job.status == JobStatus.CANCELLED


def test_run_now_is_one_at_a_time_and_the_reports_read(box) -> None:
    started = box.client.post("/api/hunts/runs", json={})
    assert started.status_code == 202
    run_id = started.json()["run_id"]
    assert box.client.get("/api/hunts/runs/active").json()["active_run"]["run_id"] == run_id
    again = box.client.post("/api/hunts/runs", json={})
    assert again.status_code == 409 and _code(again) == "hunt_running"
    purge = box.client.request("DELETE", "/api/hunts/reports", json={"confirm": "DELETE HUNT REPORTS"})
    assert purge.status_code == 409 and _code(purge) == "hunt_running"
    assert box.client.get("/api/hunts/reports").json() == {"items": [], "next": None}
    missing = box.client.get("/api/hunts/reports/hunt-000000000000")
    assert missing.status_code == 404 and _code(missing) == "hunt_report_not_found"
    assert box.client.get("/api/hunts/reports?kind=other").status_code == 422


def _report_with_refs(run_id: str) -> tuple[dict[str, Any], dict[str, Any]]:
    ref = {"source_id": "siem", "index": "logs-events-2026.12.15", "id": "doc-AAA", "at": None}
    lead = {"lead_id": f"{run_id}.0123456789abcdef", "lead_key": "0123456789abcdef", "methods": ["random"],
            "entity": {"kind": "host", "value": "db-01"}, "event_refs": [ref], "event_total": 1,
            "ai_note": {"text": "Looks routine.", "event_refs": [ref], "reads": 1, "status": "written"}}
    core = {"run_id": run_id, "kind": "manual", "reviewed_date": "2026-12-14", "zone": "UTC",
            "state": "succeeded", "started_at": "2026-12-15T06:00:00Z", "window": {"from": "a", "to": "b"},
            "leads": [lead]}
    detail = {"run_id": run_id, "queries": [{"slot": 1, "source_id": "siem", "text": "q"}],
              "random_review": {"candidates": [{"ref": ref, "total": 12}]}, "telemetry": []}
    return core, detail


def test_a_report_read_without_sources_read_carries_no_event_reference(box, monkeypatch) -> None:
    """SEC-1: without ``sources:read`` the queries, the leads' references, the review
    sample's references and lead triage's cited events are all empty; the stored report
    keeps them, and a reader with ``sources:read`` sees them."""
    from app.api import routes_hunts
    from app.stores.hunts import hunt_store_for

    run_id = "hunt-0123456789ab"
    store = hunt_store_for(box.state.kv)
    core, detail = _report_with_refs(run_id)
    box.client.portal.call(store.write_report, run_id, core, detail)
    full = box.client.get(f"/api/hunts/reports/{run_id}").json()
    assert full["leads"][0]["ai_note"]["event_refs"][0]["id"] == "doc-AAA"
    real = routes_hunts.has_permission

    async def no_sources(request: Any, resource: str, action: str) -> bool:
        return False if resource == "sources" else await real(request, resource, action)

    monkeypatch.setattr(routes_hunts, "has_permission", no_sources)
    bare = box.client.get(f"/api/hunts/reports/{run_id}").json()
    assert bare["queries"] == [] and bare["leads"][0]["event_refs"] == []
    assert bare["leads"][0]["ai_note"]["event_refs"] == []
    assert bare["leads"][0]["ai_note"]["text"] == "Looks routine."
    assert all(c["ref"]["id"] == "" for c in bare["random_review"]["candidates"])
    stored = box.client.portal.call(store.read_report, run_id)
    assert stored[0]["leads"][0]["ai_note"]["event_refs"][0]["id"] == "doc-AAA"


def test_a_report_the_90_day_index_dropped_is_purged_and_reads_not_found(box) -> None:
    """INT-R5: when a run's summary trims an old run out of the index, that run's report is
    purged with it, so GET /api/hunts/reports/{run_id} answers 404; the new one reads."""
    from app.engine import hunt_run as hr
    from app.stores.hunts import hunt_store_for

    store = hunt_store_for(box.state.kv)
    old, new = "hunt-0000000000a1", "hunt-0000000000b2"
    for run_id, day in ((old, "2026-08-01"), (new, "2026-12-14")):
        core, detail = _report_with_refs(run_id)
        core["reviewed_date"] = day
        box.client.portal.call(store.write_report, run_id, core, detail)
    seed = {"rows": [{"run_id": old, "kind": "manual", "reviewed_date": "2026-08-01", "zone": "UTC",
                      "state": "succeeded", "started_at": "2026-08-02T06:00:00Z"}]}
    box.client.portal.call(store.mutate, "index", lambda _p, _r: seed)
    assert box.client.get(f"/api/hunts/reports/{old}").status_code == 200
    summary = {"run_id": new, "kind": "manual", "reviewed_date": "2026-12-14", "zone": "UTC",
               "state": "succeeded", "started_at": "2026-12-15T06:00:00Z"}
    box.client.portal.call(hr._update_index, SimpleNamespace(store=store, run_id=new), summary)  # noqa: SLF001
    gone = box.client.get(f"/api/hunts/reports/{old}")
    assert gone.status_code == 404 and _code(gone) == "hunt_report_not_found"
    assert box.client.get(f"/api/hunts/reports/{new}").status_code == 200
    assert [r["run_id"] for r in box.client.get("/api/hunts/reports").json()["items"]] == [new]


def test_the_purge_needs_its_confirmation(box) -> None:
    resp = box.client.request("DELETE", "/api/hunts/reports", json={"confirm": "yes"})
    assert resp.status_code == 400 and _code(resp) == "hunt_confirm_required"
    ok = box.client.request("DELETE", "/api/hunts/reports", json={"confirm": "DELETE HUNT REPORTS"})
    assert ok.status_code == 200 and ok.json() == {"deleted": 0}


def test_the_library_lists_the_built_in_hunts(box) -> None:
    items = box.client.get("/api/hunts/library").json()["items"]
    assert len(items) == 6 and all(i["queries"] for i in items)


def test_the_library_serves_readiness_and_esql_with_sources_read(box, monkeypatch) -> None:
    """HUNT2-R4: readiness per selected source and the ES|QL text per Elasticsearch source
    with ``sources:read``; neither without it."""
    items = box.client.get("/api/hunts/library").json()["items"]
    for item in items:
        assert [r["source_id"] for r in item["readiness"]] == ["siem"]
        # The fake cluster holds no event index yet: not ready, nothing missing to name.
        assert item["readiness"][0]["ready"] is False
        assert set(item["esql"]) == {"siem"}
        text = item["esql"]["siem"]
        assert text.startswith(f"// {item['id']}:") and "FROM logs-events-*" in text and len(text) <= 4_000
    from app.api import routes_hunts

    real = routes_hunts.has_permission

    async def no_sources(request: Any, resource: str, action: str) -> bool:
        return False if resource == "sources" else await real(request, resource, action)

    monkeypatch.setattr(routes_hunts, "has_permission", no_sources)
    bare = box.client.get("/api/hunts/library").json()["items"]
    assert all(i["readiness"] is None and i["esql"] is None for i in bare)


def test_the_plan_preview_reads_nothing(box) -> None:
    resp = box.client.post("/api/hunts/plan/preview", json={"plan": {"max_reads_per_run": 10}})
    assert resp.status_code == 200
    reads = resp.json()["plan_reads"]
    # One source: three indicator groups, two first-seen reads, one rare read and four
    # random-review reads fit exactly and leave nothing for the library.
    assert reads["fits"] is True and reads["needed"] == 10 and reads["library_remaining"] == 0
    assert box.state.prefs.hunting.max_reads_per_run == 60  # a preview saves nothing


def test_the_health_row_has_the_agreed_shape(box) -> None:
    async def read() -> dict[str, Any]:
        return (await box.state.scheduler_health())["workers"]["daily_event_review"]

    row = box.client.portal.call(read)
    assert row["cadence"] == "daily" and row["local_time"] == "06:00" and row["zone"]
    assert row["paused_reason"] in (None, "demo", "setup", "kill_switch", "owner_lost", "manual")
    for key in ("enabled", "gated", "running", "next_run_at", "last_attempt_at", "last_success_at", "last_error",
                "processed"):
        assert key in row


def test_the_health_row_reads_paused_for_the_demo_and_an_off_review_attempts_nothing() -> None:
    """HUNT part 3 (X3X-14): while Demo Mode is on the row is enabled and paused for the Demo
    (Settings shows the Demo's review as on); an off review never takes the loop's tick as an
    attempt."""
    from app.config import Preferences
    from app.engine.hunt_health import health_row

    class _Store:
        def __init__(self, doc: dict[str, Any]) -> None:
            self.doc = doc

        async def read(self, _key: str) -> dict[str, Any]:
            return dict(self.doc)

    tick = {"last_attempt_at": "2026-12-16T09:00:00+00:00", "last_error": ""}
    prefs = Preferences()
    prefs.setup_complete = True
    demo = SimpleNamespace(prefs=prefs, demo_active=True, hunt_store=_Store({"state": "off"}))
    row = asyncio.run(health_row(demo, dict(tick), gated=False))
    assert (row["enabled"], row["gated"], row["paused_reason"], row["running"]) == (True, True, "demo", False)
    assert row["next_run_at"] is None and row["last_attempt_at"] == ""
    off = SimpleNamespace(prefs=prefs, demo_active=False, hunt_store=_Store({"state": "off"}))
    row = asyncio.run(health_row(off, dict(tick), gated=False))
    assert (row["enabled"], row["paused_reason"], row["last_attempt_at"]) == (False, None, "")
    on = SimpleNamespace(prefs=prefs, demo_active=False, hunt_store=_Store({"state": "on"}),
                         _scheduler_running=True)
    row = asyncio.run(health_row(on, dict(tick), gated=False))
    assert row["enabled"] and row["last_attempt_at"] == tick["last_attempt_at"]


def test_the_hunts_topic_is_served_with_hunts_read_and_its_frames_are_typed() -> None:
    """HUNT part 3 (the Console, SPEC 4.9.1): the stream serves the ``hunts`` topic, only
    with ``hunts:read``, and each frame names its channel so the browser can listen for it."""
    from app.api.routes import _REALTIME_TOPICS, gate_realtime_topics
    from app.realtime import (
        HUNT_LEAD_EVENT, HUNT_RUN_EVENT, HUNT_SCHEDULE_EVENT, HUNTS_TOPIC, SSE_EVENT_TYPES, EventBus,
    )

    assert HUNTS_TOPIC in _REALTIME_TOPICS
    assert gate_realtime_topics([HUNTS_TOPIC, "jobs"], lambda r, a: (r, a) != ("hunts", "read")) == ["jobs"]
    assert {HUNT_RUN_EVENT, HUNT_SCHEDULE_EVENT, HUNT_LEAD_EVENT} <= SSE_EVENT_TYPES

    import app.realtime as realtime
    from app.engine.hunt_leads import publish_lead

    realtime.reset_event_bus()
    try:
        publish_lead({"lead_id": "hunt-a.0123456789abcdef", "state": "graded", "grade": "useful", "case_id": None})
        replayed = realtime.get_event_bus().replay(frozenset({HUNTS_TOPIC}), None, "0")
        assert [e.event_type for e in replayed] == [HUNT_LEAD_EVENT]
        assert isinstance(realtime.get_event_bus(), EventBus)
    finally:
        realtime.reset_event_bus()


# --------------------------------------------------------------------------- #
# The role floor while role-based access is off (HUNT-D23)
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("role,level,allowed", [
    ("analyst_tier1", "manage", False), ("analyst_tier1", "run", True), ("analyst_tier1", "investigate", False),
    ("analyst_tier2", "investigate", True), ("auditor", "read", True), ("auditor", "run", False),
    ("soc_manager", "manage", True),
])
def test_the_role_floor(monkeypatch, role: str, level: str, allowed: bool) -> None:
    from app.api import routes_hunts as rh

    denied: list[Any] = []

    async def record(_request: Any, grants: Any) -> None:
        denied.append(grants)

    monkeypatch.setattr(rh, "current_user", lambda _r: SimpleNamespace(role=role))
    monkeypatch.setattr(rh, "_rbac_enabled", lambda _s: False)
    monkeypatch.setattr(rh, "record_access_denied", record)
    state = SimpleNamespace(auth=SimpleNamespace(is_enabled=True))
    try:
        asyncio.run(rh._floor(SimpleNamespace(), state, level, [("hunts", level)]))  # noqa: SLF001
        outcome = True
    except HTTPException as exc:
        assert exc.status_code == 403 and exc.detail["code"] == "hunts_role_required"
        assert exc.detail["message"] == rh.FLOOR_MESSAGES[level]
        outcome = False
    assert outcome is allowed
    assert len(denied) == (0 if allowed else 1)


def test_the_standup_line_needs_the_read_floor(monkeypatch) -> None:
    from app.api import deps
    from app.api import routes_standup as rs

    async def yes(_request: Any, _resource: str, _action: str) -> bool:
        return True

    monkeypatch.setattr(deps, "has_permission", yes)
    monkeypatch.setattr(deps, "_rbac_enabled", lambda _s: False)
    state = SimpleNamespace(auth=SimpleNamespace(is_enabled=True))
    for role, allowed in (("auditor", True), ("analyst_tier1", True), ("readonly_guest", False)):
        monkeypatch.setattr(deps, "current_user", lambda _r, role=role: SimpleNamespace(role=role))
        assert asyncio.run(rs._may_read_hunts(SimpleNamespace(), state)) is allowed  # noqa: SLF001

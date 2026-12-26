"""Round 20 HUNT part 2 (SPEC 4.5, 5.4, 9.1 items 73 to 79): the daily event review's leads.

A real scheduled run over the HUNT evaluation corpus writes a report with leads; the routes
then grade, promote (``pipeline.register_held_candidate``, HUNT-D17), investigate, suppress
and read them back, with sign-in off (the no-auth profile). Each action writes its audit row
before its write."""

from __future__ import annotations

import re
from contextlib import asynccontextmanager
from datetime import timedelta
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.engine import hunt_leads as hl
from app.engine import hunt_schedule as sched
from app.stores.hunts import SUPPRESSIONS_KEY, hunt_store_for, leads_key, metrics_key
from hunt_run_support import audit_rows, day0, make_state, report, scheduled_run
from tests.conftest import mount_moved_routers


@pytest.fixture
def box(monkeypatch) -> Any:
    from app.api.routes import router
    from app.api.routes_hunts import router as hunts_router

    # Ruling I46: the run reviews a fixed date (``day0() - 1``), and ``GET /api/hunts/leads``
    # reads the last 14 reviewed dates up to today by default and marks a suppression by its
    # expiry, so the clocks the routes read (the schedule's and the leads') are pinned to the
    # run's own fire time; read on the wall clock, the default list missed the run's leads
    # from 28 December 2026 (UTC) on.
    fire = day0() + timedelta(hours=6, minutes=1)
    monkeypatch.setattr(sched, "now_utc", lambda: fire)
    monkeypatch.setattr(hl, "now_utc", lambda: fire)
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


def _rows(box: Any, **match: Any) -> list[dict[str, Any]]:
    async def read() -> list[dict[str, Any]]:
        return await audit_rows(box.state, **match)

    return box.client.portal.call(read)


def test_the_leads_route_reads_the_day_documents(box) -> None:
    leads = box.report["leads"]
    assert leads, "the corpus run makes leads"
    reviewed = box.report["reviewed_date"]
    resp = box.client.get("/api/hunts/leads", params={"from": reviewed, "to": reviewed, "limit": 2})
    assert resp.status_code == 200
    page = resp.json()
    assert len(page["items"]) == min(2, len(leads)) and page["items"][0]["state"] == "open"
    if len(leads) > 2:
        assert page["next"] == f"{reviewed}:2"
        more = box.client.get("/api/hunts/leads", params={"from": reviewed, "to": reviewed, "cursor": page["next"]})
        assert len(more.json()["items"]) == len(leads) - 2
    wide = box.client.get("/api/hunts/leads", params={"from": "2026-01-01", "to": "2026-03-01"})
    assert wide.status_code == 422 and _code(wide) == "hunt_query_invalid" and "the most is 31" in wide.text


def test_grade_moves_the_counters_by_the_difference(box) -> None:
    lead = box.report["leads"][0]
    first = box.client.post(f"/api/hunts/leads/{lead['lead_id']}/grade", json={"grade": "useful"})
    assert first.status_code == 200 and first.json()["grade"] == "useful" and first.json()["state"] == "graded"
    again = box.client.post(f"/api/hunts/leads/{lead['lead_id']}/grade", json={"grade": "benign"})
    assert again.status_code == 200 and again.json()["grade"] == "benign"
    bad = box.client.post(f"/api/hunts/leads/{lead['lead_id']}/grade", json={"grade": "maybe"})
    assert bad.status_code == 422
    gone = box.client.post("/api/hunts/leads/hunt-000000000000.0000000000000000/grade", json={"grade": "useful"})
    assert gone.status_code == 404 and _code(gone) == "hunt_lead_not_found"
    store = hunt_store_for(box.state.kv)
    month = box.client.portal.call(store.read, metrics_key(box.report["reviewed_date"][:7]))
    entry = month["days"][box.report["reviewed_date"]]
    sample = bool(lead["review_sample"])
    if sample:
        assert entry["all"][hl.C_BENIGN] == 1 and entry["all"][hl.C_USEFUL] == 0 and entry["all"][hl.C_SAMPLE] == 1
    else:
        assert entry["choice"] == {"useful": 0, "benign": 1, "not_enough_information": 0}
        assert entry["all"][hl.C_CHOICE] == 1
    rows = _rows(box, action="hunt.lead_graded")
    assert len(rows) == 2
    report_view = box.client.get(f"/api/hunts/reports/{box.run_id}").json()
    assert next(x for x in report_view["leads"] if x["lead_id"] == lead["lead_id"])["grade"] == "benign"


def test_suppressions_bound_expire_and_mark_the_lead(box) -> None:
    lead = box.report["leads"][0]
    method = lead["methods"][0]
    wrong = box.client.post("/api/hunts/suppressions", json={"lead_id": lead["lead_id"], "method": "nope"})
    assert wrong.status_code == 422
    added = box.client.post("/api/hunts/suppressions",
                            json={"lead_id": lead["lead_id"], "method": method, "reason": "Known scanner"})
    assert added.status_code == 200
    sup = added.json()
    assert sup["lead_key"] == lead["lead_key"] and sup["id"].startswith("sup-") and sup["lead_id"] == lead["lead_id"]
    listed = box.client.get("/api/hunts/suppressions").json()
    assert listed["active"] == 1 and listed["limit"] == 500
    leads = box.client.get("/api/hunts/leads", params={"state": "suppressed"}).json()["items"]
    assert [x["lead_id"] for x in leads] == [lead["lead_id"]]
    # HUNT part 3: the row says until when (the Leads tab's "Suppressed until {date}").
    assert leads[0]["suppressed_until"] == sup["expires_at"]
    removed = box.client.delete(f"/api/hunts/suppressions/{sup['id']}")
    assert removed.status_code == 200 and removed.json() == {"removed": True}
    twice = box.client.delete(f"/api/hunts/suppressions/{sup['id']}")
    assert twice.status_code == 404 and _code(twice) == "hunt_suppression_not_found"
    assert box.client.get("/api/hunts/leads", params={"state": "suppressed"}).json()["items"] == []
    assert len(_rows(box, action="hunt.suppression_added")) == 1
    assert len(_rows(box, action="hunt.suppression_removed")) == 1


def test_an_expired_suppression_reads_open_without_a_rewrite() -> None:
    from app.engine.hunt_leads import served_row

    row = {"lead_id": "x", "state": "suppressed", "suppressed_until": "2026-12-01T00:00:00Z", "grade": None}
    assert served_row(row, "2026-12-02T00:00:00Z")["state"] == "open"
    assert served_row({**row, "grade": "benign"}, "2026-12-02T00:00:00Z")["state"] == "graded"
    still = served_row(row, "2026-11-30T00:00:00Z")
    assert still["state"] == "suppressed" and still["suppressed_until"] == "2026-12-01T00:00:00Z"
    # A row suppressed before the expiry was recorded keeps reading suppressed.
    assert served_row({"state": "suppressed"}, "2099-01-01T00:00:00Z")["state"] == "suppressed"
    assert row["state"] == "suppressed"


def test_the_suppression_list_holds_500(box) -> None:
    store = hunt_store_for(box.state.kv)
    rows = [{"id": f"sup-{i:012x}", "method": "random", "lead_key": f"{i:016x}", "label": "x", "reason": "",
             "created_by": "", "created_at": "2026-12-01T00:00:00Z", "expires_at": "2099-01-01T00:00:00Z"}
            for i in range(500)]
    box.client.portal.call(store.mutate, SUPPRESSIONS_KEY, lambda _p, _r: {"rows": rows})
    lead = box.report["leads"][0]
    full = box.client.post("/api/hunts/suppressions", json={"lead_id": lead["lead_id"], "method": lead["methods"][0]})
    assert full.status_code == 409 and _code(full) == "hunt_suppressions_full"
    assert _rows(box, action="hunt.suppression_added") == []


def test_promote_makes_a_held_case_and_refuses_a_second(box) -> None:
    lead = next((x for x in box.report["leads"] if x["event_refs"]), box.report["leads"][0])
    resp = box.client.post(f"/api/hunts/leads/{lead['lead_id']}/promote", json={})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["case_id"].startswith("case-") and body["policy_matched"] is False
    case = box.client.portal.call(box.state.cases.get, body["case_id"])
    assert case.decision_by is not None and case.decision_by.value == "analyst" and case.assignee == "analyst"
    events = [e.get("event") for e in case.history]
    assert "assigned" in events and "hunt_promoted" in events and case.verdict is None
    row = box.client.get("/api/hunts/leads", params={"state": "promoted"}).json()["items"]
    assert [x["case_id"] for x in row] == [body["case_id"]]
    again = box.client.post(f"/api/hunts/leads/{lead['lead_id']}/promote", json={})
    assert again.status_code == 409 and _code(again) == "hunt_lead_already_promoted"
    promoted = _rows(box, action="hunt.lead_promoted")
    assert len(promoted) == 1
    reads = [r for r in _rows(box, action_type="es_query")
             if (r.get("tool_input") or {}).get("lead_id") == lead["lead_id"]]
    assert reads and all(r["actor_type"] == "human" for r in reads)


def test_promote_onto_a_case_someone_owns_keeps_the_owner_and_says_so(box) -> None:
    """BS-5: the open case for the lead's events already belongs to Alice; Promote (asked for
    the caller) attaches the lead to it, Alice keeps it, and the answer says so."""
    from app.constants import SourceSurface

    lead = next((x for x in box.report["leads"] if x["event_refs"]), box.report["leads"][0])

    async def own() -> str:
        ref = await hl.find_lead(box.state.hunt_store, lead["lead_id"])
        events, _gone = await hl.reread_members(box.state, ref, actor="alice", purpose="make a case")
        cluster = hl.cluster_for_lead(ref.lead, events, box.state.prefs)
        entry = {"ts": "2026-12-15T07:00:00Z", "event": "assigned", "assignee": "alice", "by": "alice"}
        case, _a, _p = await box.state.pipeline.register_held_candidate(
            cluster, SourceSurface.INVESTIGATE, box.state.prefs, assignee="alice", actor="alice",
            history_entries=[entry])
        return case.case_id

    owned = box.client.portal.call(own)
    resp = box.client.post(f"/api/hunts/leads/{lead['lead_id']}/promote", json={})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["case_id"] == owned and body["attached"] is True
    assert body["assignee"] == "alice" and body["assignee_kept"] is True
    case = box.client.portal.call(box.state.cases.get, owned)
    assert case.assignee == "alice"
    assert [e.get("assignee") for e in case.history if e.get("event") == "assigned"] == ["alice"]
    # NP-4: the audit row, written before the case write, names the assignee asked for and
    # never reads as giving the case to them.
    (row,) = _rows(box, action="hunt.lead_promoted")
    summary = str(row.get("result_summary") or "")
    assert "assignee asked for: analyst" in summary and "already has an owner keeps them" in summary
    assert not re.search(r"\b(?:for|to) analyst$", summary)


def _concurrently(box: Any, monkeypatch: Any, paths: list[str]) -> list[Any]:
    """POST ``paths`` at once on the app's own loop (the lead's re-read slowed so both calls
    are inside it together, the window BS-6 found)."""
    import asyncio

    import httpx

    real = hl.reread_members

    async def slow(*args: Any, **kwargs: Any) -> Any:
        await asyncio.sleep(0.05)
        return await real(*args, **kwargs)

    monkeypatch.setattr(hl, "reread_members", slow)

    async def go() -> list[Any]:
        transport = httpx.ASGITransport(app=box.client.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return list(await asyncio.gather(*(client.post(p, json={}) for p in paths)))

    return box.client.portal.call(go)


def _promoted_once(box: Any, lead: dict[str, Any], case_id: str) -> None:
    case = box.client.portal.call(box.state.cases.get, case_id)
    promoted = [e for e in case.history if e.get("event") == "hunt_promoted" and e.get("lead_id") == lead["lead_id"]]
    assert len(promoted) == 1
    assert [e.get("event") for e in case.history].count("assigned") == 1
    store = hunt_store_for(box.state.kv)
    month = box.client.portal.call(store.read, metrics_key(box.report["reviewed_date"][:7]))
    assert month["days"][box.report["reviewed_date"]]["all"][hl.C_PROMOTED] == 1
    assert len(_rows(box, action="hunt.lead_promoted")) == 1


def test_two_promotes_at_once_make_one_promotion(box, monkeypatch) -> None:
    """BS-6: two Promote calls on one lead at the same moment: one makes the case, the other
    answers 409 hunt_lead_already_promoted; the history, the counters and the audit count
    the promotion once."""
    lead = next((x for x in box.report["leads"] if x["event_refs"]), box.report["leads"][0])
    path = f"/api/hunts/leads/{lead['lead_id']}/promote"
    first, second = _concurrently(box, monkeypatch, [path, path])
    codes = sorted([first.status_code, second.status_code])
    assert codes == [200, 409], (first.text, second.text)
    refused = first if first.status_code == 409 else second
    made = second if refused is first else first
    assert _code(refused) == "hunt_lead_already_promoted"
    _promoted_once(box, lead, made.json()["case_id"])


def test_promote_and_investigate_at_once_promote_once(box, monkeypatch) -> None:
    """BS-6: Promote and Investigate on one lead at the same moment promote it once; the
    Investigate that comes second uses the case the Promote made."""
    from app.api import routes as base_routes

    async def no_run(*_args: Any, **_kwargs: Any) -> None:
        return None

    monkeypatch.setattr(base_routes, "_run_manual_investigation", no_run)
    lead = next((x for x in box.report["leads"] if x["event_refs"]), box.report["leads"][0])
    promote, investigate = _concurrently(box, monkeypatch, [f"/api/hunts/leads/{lead['lead_id']}/promote",
                                                            f"/api/hunts/leads/{lead['lead_id']}/investigate"])
    assert promote.status_code in (200, 409) and investigate.status_code == 202, (promote.text, investigate.text)
    case_id = investigate.json()["case_id"]
    if promote.status_code == 200:
        assert promote.json()["case_id"] == case_id
    else:
        assert _code(promote) == "hunt_lead_already_promoted"
    _promoted_once(box, lead, case_id)


def test_metrics_and_rows_and_download(box) -> None:
    metrics = box.client.get("/api/hunts/metrics")
    assert metrics.status_code == 200
    body = metrics.json()
    assert body["runs"] == 1 and body["window_days"] == 90 and body["precision"]["precision"] is None
    lead = next((x for x in box.report["leads"] if x["event_refs"]), None)
    if lead is not None:
        rows = box.client.get(f"/api/hunts/reports/{box.run_id}/rows", params={"lead": lead["lead_key"]})
        assert rows.status_code == 200
        page = rows.json()
        assert page["total"] == len(lead["event_refs"]) and page["rows"][0]["status"] in ("ok", "not_in_ring",
                                                                                          "aged_out")
    neither = box.client.get(f"/api/hunts/reports/{box.run_id}/rows")
    assert neither.status_code == 422
    csv = box.client.get(f"/api/hunts/reports/{box.run_id}/download", params={"format": "csv"})
    assert csv.status_code == 200 and csv.headers["content-type"].startswith("text/csv")
    assert csv.text.splitlines()[0].startswith("kind,run_id,reviewed_date")
    nd = box.client.get(f"/api/hunts/reports/{box.run_id}/download")
    assert nd.status_code == 200 and nd.text.count("\n") >= 1 + len(box.report["slots"])
    assert len(_rows(box, action="hunt.report_downloaded")) == 2


def test_report_rows_audit_every_re_read_and_the_view_with_sign_in_off(box) -> None:
    """HUNT2-R3: with sign-in off the rows route still writes an ``ES_QUERY`` row before each
    re-read it sends, and a report read writes its ``hunt.report_viewed`` row."""
    assert not box.state.auth.is_enabled
    sent: list[str] = []
    for sid, client in box.stack.clients.items():
        real = client.search_logs

        async def spy(pattern: Any, body: Any, _real: Any = real, _sid: str = sid, **kw: Any) -> Any:
            sent.append(_sid)
            return await _real(pattern, body, **kw)

        client.search_logs = spy
    lead = next(x for x in box.report["leads"] if any(r["source_id"] != "corpus-ring" for r in x["event_refs"]))
    resp = box.client.get(f"/api/hunts/reports/{box.run_id}/rows", params={"lead": lead["lead_key"]})
    assert resp.status_code == 200
    reads = [r for r in _rows(box, action_type="es_query") if (r.get("tool_input") or {}).get("run_id") == box.run_id]
    native = {r["source_id"] for r in lead["event_refs"] if r["source_id"] != "corpus-ring"}
    assert sent and set(sent) <= native
    assert {r["source_id"] for r in reads} >= set(sent)
    assert all(r["actor"] == "analyst" and r["actor_type"] == "human" for r in reads)
    assert all((r.get("tool_input") or {}).get("lead_id") == lead["lead_id"] for r in reads)
    views = [r for r in _rows(box, action="hunt.report_viewed")]
    assert len(views) == 1 and views[0]["actor"] == "analyst"
    assert box.client.get(f"/api/hunts/reports/{box.run_id}").status_code == 200
    assert len(_rows(box, action="hunt.report_viewed")) == 1  # coalesced for ten minutes


def test_a_report_read_writes_its_view_row_with_sign_in_off(box) -> None:
    assert box.client.get(f"/api/hunts/reports/{box.run_id}").status_code == 200
    rows = _rows(box, action="hunt.report_viewed")
    assert len(rows) == 1 and rows[0]["actor"] == "analyst"

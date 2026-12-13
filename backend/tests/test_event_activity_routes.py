"""Round 19 EVR (4.14): the events routing summary and the Event activity actions.

``GET /api/events-routing`` reports the mode, the sources still routed on the routing score and the
open Event activity count; the suppression draft waives only the verdict requirement and is audited
before it is stored; the allowlist action goes through the audited settings write and is idempotent.
Offline (in-memory stores, no model)."""

from __future__ import annotations

import pytest

from app.config import SourceInstance
from app.constants import ActionType, CaseStatus, EntityType, IngestMode, SourceSurface, SourceType, Verdict
from app.engine.events_routing import NO_SIGNAL_REASON
from app.models import Case, Entity
from tests._evr_helpers import routing_prefs

IP = "198.51.100.71"


@pytest.fixture
def client(client):
    """The shared test app plus this package's feature router (production discovers it)."""
    from app.api.routes_event_activity import router

    client.app.include_router(router)
    return client


def _case(case_id: str, **kw) -> Case:
    base = dict(
        case_id=case_id, cluster_signature=f"sig-{case_id}", source_surface=SourceSurface.AUTOMATED_SCAN,
        entity=Entity(type=EntityType.IP, value=IP), status=CaseStatus.OPEN, origin_role="event",
        awaiting_reason=NO_SIGNAL_REASON, rule_ids=["web-scan"],
        member_event_ids=[f"{case_id}-{i}" for i in range(5)],
    )
    base.update(kw)
    return Case(**base)


def _seed(client, *cases: Case, prefs=None):
    state = client.app.state.tlsoc
    client.portal.call(state.update_prefs, prefs or routing_prefs(base=state.prefs))
    for case in cases:
        client.portal.call(state.cases.save, case)
    return state


def _docs(field: str = "rule.id", value: str = "web-scan", n: int = 5) -> list[dict]:
    return [{"rule": {"id": value} if field == "rule.id" else {}, "message": f"m{i}"} for i in range(n)]


# --------------------------------------------------------------------------- #
# GET /api/events-routing
# --------------------------------------------------------------------------- #
def test_the_summary_reports_mode_undeclared_sources_and_the_open_count(client) -> None:
    state = client.app.state.tlsoc
    prefs = routing_prefs(base=state.prefs)
    prefs.sources = [*prefs.sources, SourceInstance(
        id="push1", source_type=SourceType.WEBHOOK, display_name="Firewall webhook",
        ingest_mode=IngestMode.PUSH_HTTP, config={},
    )]
    _seed(client, _case("ea1"), _case("ea2"), _case("taken", assignee="ana"),
          _case("alert", origin_role="alert"), prefs=prefs)
    body = client.get("/api/events-routing").json()
    assert body["mode"] == "signal" and body["changed_on_upgrade"] is False
    assert body["undeclared"] == [{"source_id": "push1", "name": "Firewall webhook", "implicit": False}]
    assert body["counts"] == {"event_activity_open": 2}


def test_source_names_need_sources_read(client, monkeypatch) -> None:
    import app.api.routes_event_activity as mod

    state = client.app.state.tlsoc
    prefs = routing_prefs(base=state.prefs)
    prefs.sources = []
    _seed(client, prefs=prefs)

    async def _no(_request, resource, action):
        return not (resource == "sources" and action == "read")

    monkeypatch.setattr(mod, "has_permission", _no)
    body = client.get("/api/events-routing").json()
    assert body["undeclared"] == [{"source_id": "elasticsearch", "name": "", "implicit": True}]


def test_a_failed_count_reads_null(client, monkeypatch) -> None:
    import app.api.routes_event_activity as mod

    _seed(client)

    async def _boom(_state):
        raise RuntimeError("store down")

    monkeypatch.setattr(mod, "_event_activity_open", _boom)
    assert client.get("/api/events-routing").json()["counts"] == {"event_activity_open": None}


# --------------------------------------------------------------------------- #
# The suppression draft
# --------------------------------------------------------------------------- #
@pytest.fixture
def _sample(monkeypatch):
    import app.agents.proposer as proposer

    docs: dict[str, list[dict]] = {"rows": _docs()}

    async def _fake(case, *, source, prefs):
        return docs["rows"]

    monkeypatch.setattr(proposer, "_sample_event_sources", _fake)
    return docs


def test_a_suppression_is_drafted_from_event_activity_and_audited_first(client, _sample) -> None:
    state = _seed(client, _case("ea1"))
    resp = client.post("/api/cases/ea1/event-activity/suppression")
    assert resp.status_code == 200, resp.text
    proposal = resp.json()["proposal"]
    assert proposal["kind"] == "suppression" and proposal["status"] == "pending"
    assert proposal["payload"]["field"] == "rule.id" and proposal["payload"]["value"] == "web-scan"
    assert proposal["payload"]["reason"] == "Proposed from event activity case ea1"
    assert proposal["rationale"].startswith("Event activity case ea1")
    stored = client.portal.call(state.proposals.get, proposal["id"])
    assert stored is not None
    rows = client.portal.call(lambda: state.audit.records(action_type=ActionType.PROPOSAL.value, case_id="ea1"))
    rows = rows[0] if isinstance(rows, tuple) else rows
    assert any(f"drafted suppression proposal {proposal['id']} from event activity" in (r.get("result_summary") or "")
               for r in rows)
    # The case itself is unchanged.
    case = client.portal.call(state.cases.get, "ea1")
    assert case.verdict is None and case.status == CaseStatus.OPEN


def test_the_refusals(client, _sample) -> None:
    _seed(client, _case("closed", status=CaseStatus.CLOSED, verdict=Verdict.FALSE_POSITIVE, awaiting_reason=""),
          _case("two", rule_ids=["a", "b"]), _case("ea1"))
    resp = client.post("/api/cases/closed/event-activity/suppression")
    assert resp.status_code == 409 and resp.json()["detail"]["code"] == "event_activity_required"
    resp = client.post("/api/cases/two/event-activity/suppression")
    assert resp.status_code == 409 and resp.json()["detail"]["code"] == "single_rule_required"
    resp = client.post("/api/cases/missing/event-activity/suppression")
    assert resp.status_code == 404
    _sample["rows"] = [{"message": "free text only"} for _ in range(5)]
    resp = client.post("/api/cases/ea1/event-activity/suppression")
    assert resp.status_code == 422
    assert resp.json()["detail"] == {"code": "suppression_not_derivable",
                                     "message": "No safe field and value covers most of these events."}


def test_no_audit_row_means_no_proposal(client, _sample, monkeypatch) -> None:
    state = _seed(client, _case("ea1"))
    before = client.portal.call(state.proposals.list)

    async def _down(**_kw):
        raise RuntimeError("audit down")

    monkeypatch.setattr(state.audit, "record_strict", _down)
    resp = client.post("/api/cases/ea1/event-activity/suppression")
    assert resp.status_code == 503 and resp.json()["detail"]["code"] == "audit_unavailable"
    assert len(client.portal.call(state.proposals.list)) == len(before)


@pytest.mark.asyncio
async def test_the_verdict_requirement_stays_for_every_other_caller() -> None:
    from app.agents.proposer import draft_suppression_proposal
    from app.config import Preferences

    case = _case("ea1")
    assert await draft_suppression_proposal(case, source=None, prefs=Preferences()) is None


# --------------------------------------------------------------------------- #
# The allowlist action
# --------------------------------------------------------------------------- #
def test_the_allowlist_adds_the_rule_once_through_the_audited_write(client) -> None:
    state = _seed(client, _case("ea1"))
    resp = client.post("/api/cases/ea1/event-activity/allowlist")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["added"] is True and body["rule"] == "web-scan"
    assert "web-scan" in state.execution_prefs.auto_forward_allowlist
    rows = client.portal.call(lambda: state.control_audit.records(limit=20))
    rows = rows[0] if isinstance(rows, tuple) else rows
    assert any(r.get("action") == "settings.updated" and "auto_forward_allowlist" in (r.get("result_summary") or "")
               for r in rows)
    again = client.post("/api/cases/ea1/event-activity/allowlist").json()
    assert again["added"] is False
    assert state.execution_prefs.auto_forward_allowlist.count("web-scan") == 1


def test_the_allowlist_refusals(client) -> None:
    _seed(client, _case("two", rule_ids=["a", "b"]), _case("alert", origin_role="alert"))
    resp = client.post("/api/cases/two/event-activity/allowlist")
    assert resp.status_code == 409 and resp.json()["detail"]["code"] == "single_rule_required"
    resp = client.post("/api/cases/alert/event-activity/allowlist")
    assert resp.status_code == 409 and resp.json()["detail"]["code"] == "event_activity_required"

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


def test_demo_mode_lists_no_undeclared_source(client) -> None:
    """RC-7, X15: the Demo settings hold no ``sources``; the route must not report the deployment's
    implicit connection, which the Demo does not show."""
    state = client.app.state.tlsoc
    client.portal.call(lambda: state.enable_demo(mode="seeded", seed=1337, history_days=0))
    try:
        body = client.get("/api/events-routing").json()
        assert body["undeclared"] == []
    finally:
        client.portal.call(state.disable_demo)
    assert client.get("/api/events-routing").json()["undeclared"] != [] or state.prefs.sources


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
        # Stands in for the source read: the route counts what came back (EVR-X2).
        if hasattr(source, "returned"):
            source.returned += len(docs["rows"])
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


class _FakeSource:
    def __init__(self, docs: list[dict]) -> None:
        self.docs = docs
        self.calls: list[list[str]] = []

    async def fetch_by_ids(self, prefs, ids, size):
        from app.connectors.base import SearchResult
        from app.models import RawEvent

        self.calls.append(list(ids))
        events = [RawEvent(id=i, index="logs-b", source=dict(self.docs[n % len(self.docs)]))
                  for n, i in enumerate(ids)] if self.docs else []
        return SearchResult(events=events, total=len(events))


def test_the_sample_is_read_from_the_cases_own_source(client, monkeypatch) -> None:
    """X2: a case on a second pull source samples through that source, never the primary one."""
    state = _seed(client, _case("ea1", source_id="s2"))
    own = _FakeSource(_docs())
    primary = _FakeSource(_docs())
    monkeypatch.setattr(state, "log_source", primary, raising=False)
    real = state.active_source_for_id
    monkeypatch.setattr(state, "active_source_for_id",
                        lambda sid: own if sid == "s2" else real(sid))
    resp = client.post("/api/cases/ea1/event-activity/suppression")
    assert resp.status_code == 200, resp.text
    assert own.calls and not primary.calls


def test_a_push_source_samples_its_ring_and_says_when_nothing_can_be_read(client, monkeypatch) -> None:
    """X2: a push source's live-tail ring is read by id; an empty ring answers its own sentence."""
    from app.models import RawEvent

    state = client.app.state.tlsoc
    prefs = routing_prefs(base=state.prefs)
    prefs.sources = [*prefs.sources, SourceInstance(
        id="push1", source_type=SourceType.WEBHOOK, display_name="Firewall webhook",
        ingest_mode=IngestMode.PUSH_HTTP, config={"role": "events"},
    )]
    _seed(client, _case("ea1", source_id="push1"), prefs=prefs)
    ring = [RawEvent(id=f"ea1-{i}", index="push", source={"rule": {"id": "web-scan"}}) for i in range(5)]
    monkeypatch.setattr(state.ingest_service, "recent_events_for_source", lambda sid, limit=100: list(ring))
    resp = client.post("/api/cases/ea1/event-activity/suppression")
    assert resp.status_code == 200, resp.text
    assert resp.json()["proposal"]["payload"] == {**resp.json()["proposal"]["payload"],
                                                  "field": "rule.id", "value": "web-scan"}
    ring.clear()
    resp = client.post("/api/cases/ea1/event-activity/suppression")
    assert resp.status_code == 422
    assert resp.json()["detail"] == {
        "code": "events_not_readable",
        "message": "The events of this case cannot be read back from their source, so no proposal can be drafted.",
    }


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
def _rule_prefs(client, rule_field: str | None = "rule.id"):
    """The routing prefs with the rule read from ``rule_field`` (None: the default event.module).
    These cases name no source, so the implicit deployment connection reads them."""
    prefs = routing_prefs(base=client.app.state.tlsoc.prefs)
    if rule_field:
        prefs.rule_field = rule_field
    return prefs


def test_the_allowlist_adds_the_rule_once_through_the_audited_write(client) -> None:
    state = _seed(client, _case("ea1"), prefs=_rule_prefs(client))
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


def test_a_module_value_is_not_allowlisted_from_a_case(client) -> None:
    """Round 19 integration review (BE-SEAM-1, DEMO-2): on a source that reads the default rule
    field (event.module) the case's value names the module that logged the events, not a
    detection rule (the Logs explorer's rule_kind module), and allowlisting it would send every
    event cluster of that module, from every source, to an investigation. The route refuses with
    a fixed sentence and writes nothing; a value already on the list still answers added false."""
    state = _seed(client, _case("ea1", rule_ids=["endpoint"]), prefs=_rule_prefs(client, None))
    resp = client.post("/api/cases/ea1/event-activity/allowlist")
    assert resp.status_code == 409, resp.text
    detail = resp.json()["detail"]
    assert detail["code"] == "rule_is_module" and "endpoint" not in detail["message"]
    assert "endpoint" not in (state.execution_prefs.auto_forward_allowlist or [])
    listed = _rule_prefs(client, None)
    listed.auto_forward_allowlist = ["endpoint"]
    client.portal.call(state.update_prefs, listed)
    again = client.post("/api/cases/ea1/event-activity/allowlist")
    assert again.status_code == 200 and again.json()["added"] is False


def _with_triage(client):
    from app.api.routes_triage import router

    client.app.include_router(router)
    return client


def test_the_seeded_demo_refuses_its_module_values(client) -> None:
    """The seeded Demo's Event activity cases come from the Demo Elasticsearch source, whose rule
    field is event.module: none of their values goes on the allowlist from a case, and the triage
    read names them as modules before anyone clicks (the repair of DEMO-2)."""
    state = client.app.state.tlsoc
    _with_triage(client)
    assert client.post("/api/demo/enable", json={"mode": "seeded", "seed": 1337}).status_code in (200, 202)
    try:
        rows = client.get("/api/cases", params={"activity": "only", "limit": 50}).json().get("cases") or []
        assert rows
        codes = []
        for row in rows:
            assert client.get(f"/api/cases/{row['case_id']}/triage").json()["rule_kind"] == "module"
            resp = client.post(f"/api/cases/{row['case_id']}/event-activity/allowlist")
            assert resp.status_code == 409, (row["case_id"], resp.text)
            codes.append(resp.json()["detail"]["code"])
        assert "rule_is_module" in codes and set(codes) <= {"rule_is_module", "single_rule_required"}
        assert not (state.execution_prefs.auto_forward_allowlist or [])
    finally:
        client.post("/api/demo/disable")


def test_a_module_value_is_named_as_a_module_before_the_click_and_in_the_proposal(client, _sample) -> None:
    """Round 19 integration review (BE-SEAM-1, DEMO-2, repair): the triage read says whether the
    case's rule values name a module (``rule_kind``), so the Console labels them Module and does
    not offer the allowlist action; the suppression drafted from such a case names the module in
    its rationale, never "rule". A source with a detection rule field reads ``rule`` as before."""
    _with_triage(client)
    _seed(client, _case("ea1", rule_ids=["endpoint"]), prefs=_rule_prefs(client, None))
    assert client.get("/api/cases/ea1/triage").json()["rule_kind"] == "module"
    resp = client.post("/api/cases/ea1/event-activity/suppression")
    assert resp.status_code == 200, resp.text
    proposal = resp.json()["proposal"]
    assert "module endpoint" in proposal["rationale"] and "rule endpoint" not in proposal["rationale"]
    assert proposal["payload"]["rationale"] == proposal["rationale"]

    _seed(client, _case("ea2"), prefs=_rule_prefs(client))
    assert client.get("/api/cases/ea2/triage").json()["rule_kind"] == "rule"
    resp = client.post("/api/cases/ea2/event-activity/suppression")
    assert resp.status_code == 200, resp.text
    assert "rule web-scan" in resp.json()["proposal"]["rationale"]
    # The not-found shell says nothing about it.
    assert client.get("/api/cases/missing/triage").json()["rule_kind"] is None


def test_the_allowlist_refusals(client) -> None:
    _seed(client, _case("two", rule_ids=["a", "b"]), _case("alert", origin_role="alert"))
    resp = client.post("/api/cases/two/event-activity/allowlist")
    assert resp.status_code == 409 and resp.json()["detail"]["code"] == "single_rule_required"
    resp = client.post("/api/cases/alert/event-activity/allowlist")
    assert resp.status_code == 409 and resp.json()["detail"]["code"] == "event_activity_required"


# --------------------------------------------------------------------------- #
# The forwarding route's "At the time" for holds and push sources (X1, X18)
# --------------------------------------------------------------------------- #
def test_the_forwarding_route_names_a_push_source_and_returns_the_hold(client) -> None:
    from app.engine.events_routing import EVENTS_SHARE_REASON_DAILY

    state = client.app.state.tlsoc
    prefs = routing_prefs(base=state.prefs)
    prefs.sources = [*prefs.sources, SourceInstance(
        id="push1", source_type=SourceType.WEBHOOK, display_name="Firewall webhook",
        ingest_mode=IngestMode.PUSH_HTTP, config={"role": "events"},
    )]
    held = _case("held", source_id="push1", awaiting_reason=EVENTS_SHARE_REASON_DAILY,
                 routing={"mode": "signal", "gate": "signal", "forwarded_by": "signal", "fired": ["severity"],
                          "rank": 2, "role_declared": True, "decided_at_ms": 1_700_000_000_000,
                          "signals": [], "held": "share"})
    _seed(client, held, prefs=prefs)
    body = client.get("/api/cases/held/forwarding").json()
    assert body["gate"] == "unknown" and body["unknown_reason"] == "push_source"
    assert "push source" in body["sentence"] and "no longer retrievable" not in body["sentence"]
    assert body["recorded"]["gate"] == "signal" and body["recorded"]["held"] == "share"
    # A case whose source is gone reads as not retrievable.
    _seed(client, _case("gone", source_id="deleted-source"), prefs=prefs)
    body = client.get("/api/cases/gone/forwarding").json()
    assert body["gate"] == "unknown" and body["unknown_reason"] == "not_retrievable"
    assert body["recorded"] is None

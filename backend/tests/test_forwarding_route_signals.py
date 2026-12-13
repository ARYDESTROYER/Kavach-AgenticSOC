"""Round 19 EVR (4.5, C08, C24): the forwarding route.

``GET /api/cases/{id}/forwarding`` adds the routing keys and ``recorded`` (the decision as made); the
share's ``reached`` reaches every caller while its amounts need ``cost:view``. Offline."""

from __future__ import annotations

from app.constants import CaseStatus, EntityType, SourceSurface
from app.engine.correlation import cluster_from_events
from app.engine.events_routing import NO_SIGNAL_REASON
from app.models import Case, CaseRouting, Entity
from tests._evr_helpers import events, routing_prefs

IP = "198.51.100.61"


def _case(**kw) -> Case:
    base = dict(
        case_id="fwd", cluster_signature="sig", source_surface=SourceSurface.AUTOMATED_SCAN,
        entity=Entity(type=EntityType.IP, value=IP), status=CaseStatus.OPEN, origin_role="event",
        awaiting_reason=NO_SIGNAL_REASON,
        routing=CaseRouting(mode="signal", gate="no_signal", fired=[], rank=0, role_declared=True,
                            decided_at_ms=1_765_000_000_000,
                            signals=[{"signal": "severity", "state": "not_fired", "value": 0.0,
                                      "threshold": None}]),
    )
    base.update(kw)
    return Case(**base)


def _wire(client, monkeypatch, *, spend: float = 0.0, cost_view: bool = True):
    import app.api.routes as routes_mod

    state = client.app.state.tlsoc
    prefs = routing_prefs(base=state.prefs)
    client.portal.call(state.update_prefs, prefs)
    client.portal.call(state.cases.save, _case())

    async def _cluster(_state, _case, query_source=None):
        return cluster_from_events(EntityType.IP, IP, events(IP, 6))

    async def _status(*_a, **_k):
        return {"daily": {"spent": spend}, "monthly": {"spent": spend}}

    async def _visible(_request):
        return cost_view

    monkeypatch.setattr(routes_mod, "_cluster_for_case", _cluster)
    monkeypatch.setattr(state.budget_gate, "status", _status)
    monkeypatch.setattr(routes_mod, "_case_spend_visible", _visible)
    return state


def test_the_route_returns_the_routing_keys_and_the_recorded_decision(client, monkeypatch) -> None:
    _wire(client, monkeypatch)
    body = client.get("/api/cases/fwd/forwarding").json()
    assert body["gate"] == "no_signal" and body["forwarded"] is False
    assert body["routing_mode"] == "signal" and body["role_declared"] is True
    assert body["origin_role"] == "event" and body["forwarded_by"] is None
    assert [s["signal"] for s in body["signals"]] == [
        "allowlist", "rule", "severity", "reputation", "anomaly", "asset"]
    assert all(set(s) == {"signal", "state", "sentence", "value", "threshold"} for s in body["signals"])
    recorded = body["recorded"]
    assert recorded["gate"] == "no_signal" and recorded["mode"] == "signal" and recorded["fired"] == []
    assert recorded["decided_at"].startswith("2025-12-06")
    share = body["events_share"]
    assert share["reached"] is False and share["limit_usd"] == 6.0


def test_reached_reaches_every_caller_and_amounts_need_cost_view(client, monkeypatch) -> None:
    _wire(client, monkeypatch, spend=7.0, cost_view=False)
    body = client.get("/api/cases/fwd/forwarding").json()
    share = body["events_share"]
    assert share["reached"] is True and share["window"] == "daily"
    assert share["limit_usd"] is None and share["spent_usd"] is None and share["monthly_limit_usd"] is None


def test_the_unknown_answer_carries_the_new_keys(client, monkeypatch) -> None:
    import app.api.routes as routes_mod

    state = _wire(client, monkeypatch)

    async def _none(*_a, **_k):
        return None

    monkeypatch.setattr(routes_mod, "_cluster_for_case", _none)
    body = client.get("/api/cases/fwd/forwarding").json()
    assert body["gate"] == "unknown" and body["signals"] == [] and body["events_share"] is None
    assert body["routing_mode"] == state.prefs.events_routing.mode
    assert body["recorded"]["gate"] == "no_signal"

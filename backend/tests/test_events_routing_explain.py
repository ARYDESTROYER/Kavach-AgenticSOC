"""Round 19 EVR (4.5, C32): the forwarding explainer and the ingest gate use ONE predicate.

A seeded random property test drives 500 clusters (both modes, declared and undeclared roles, random
readings, allowlists, assets, gates and events share) through ``handle_clusters`` with a stub pipeline
and through ``explain_forwarding`` with the same readings and share, and asserts they agree on
forward, gate and reason. Offline and deterministic."""

from __future__ import annotations

import random
from typing import Any

import pytest

from app.constants import EntityType, SourceSurface
from app.engine.correlation import cluster_from_events
from app.engine.events_routing import (
    EVENTS_SHARE_REASON_DAILY,
    EVENTS_SHARE_REASON_MONTHLY,
    NO_SIGNAL_REASON,
    AnomalyReading,
    EventsShareState,
    ReputationReading,
    SignalReadings,
    route_decision,
)
from app.engine.forwarding import GATES, explain_forwarding
from app.engine.ingest import handle_clusters
from app.engine.risk import compute_routing_risk
from tests._evr_helpers import events, routing_prefs

asyncio_mark = pytest.mark.asyncio


class _Tracker:
    def __init__(self, state: EventsShareState) -> None:
        self._state = state

    async def state(self) -> EventsShareState:
        return self._state

    def invalidate(self) -> None:
        return None

    async def note_reached(self, state: EventsShareState) -> None:
        return None


class _Ctx:
    def __init__(self, readings: SignalReadings, share: EventsShareState) -> None:
        self._readings = readings
        self._share = share

    def new_tick(self) -> None:
        return None

    async def readings(self, cluster, prefs) -> SignalReadings:
        return self._readings

    def share_tracker(self, prefs) -> _Tracker:
        return _Tracker(self._share)

    def cooldown_for(self, prefs):
        return lambda signature: False

    def note_asset_forward(self, signature: str) -> None:
        return None


class _Store:
    async def find_open_by_signature(self, signature: str):
        return None


class _Pipe:
    def __init__(self, ctx: _Ctx) -> None:
        self.routing_signals = ctx
        self.outcome: tuple[str, str] | None = None

    async def investigate_cluster(self, cluster, surface, prefs, **kwargs: Any) -> None:
        self.outcome = ("forwarded", "")

    async def register_candidate(self, cluster, surface, prefs, *, awaiting_reason: str = "",
                                 routing: Any = None) -> None:
        self.outcome = ("candidate", awaiting_reason)


def _share(rng: random.Random) -> EventsShareState:
    reached = rng.random() < 0.3
    window = rng.choice(["daily", "monthly"])
    return EventsShareState(share=0.6, applies=True, reached=reached, window=window, limit_usd=6.0,
                            spent_usd=7.0 if reached else 1.0, monthly_limit_usd=None, reason="applies")


def _readings(rng: random.Random) -> SignalReadings:
    anomaly = rng.choice([
        None, "learning_off", "unavailable",
        AnomalyReading(True, rng.choice([1.0, 6.0, float("inf")]), rng.choice([2.0, 30.0]), 3.5, 600, 504),
        AnomalyReading(False, 9.0, 1.0, 3.5, 100, 504),
    ])
    reputation = rng.choice([
        None,
        ReputationReading("read", 3, 2, rng.choice([0, 1]), 50.0, None),
        ReputationReading("enrichment_off", 0, 0, 0, 50.0, None),
        ReputationReading("limit", 2, 0, 0, 50.0, None),
    ])
    return SignalReadings(anomaly=anomaly, reputation=reputation)


@asyncio_mark
async def test_the_explainer_agrees_with_the_ingest_gate_on_500_clusters() -> None:
    rng = random.Random(1937)
    agreed = 0
    for i in range(500):
        mode = rng.choice(["signal", "volume"])
        declared = rng.random() < 0.7
        prefs = routing_prefs(mode=mode, declared=declared)
        prefs.background_scan_enabled = rng.random() > 0.05
        prefs.auto_forward_allowlist = rng.choice([[], [], ["rule-a"], ["*"]])
        ip = f"203.0.113.{i % 250}"
        if rng.random() < 0.3:
            prefs.asset_criticality = {ip: rng.choice([50.0, 90.0])}
        prefs.events_routing.severity_signal = rng.choice(["high", "critical", "off"])
        n = rng.choice([3, 6, 20, 40, 300])
        role = "alerts" if rng.random() < 0.1 else "events"
        evs = events(ip, n, rules=tuple(rng.sample(["rule-a", "rule-b", "rule-c", "modsec_xss"],
                                                   rng.randint(1, 3))),
                     sev=rng.choice([5.0, 30.0, 60.0, 90.0]), declared=declared, role=role,
                     id_prefix=f"c{i}")
        if rng.random() < 0.05:
            for ev in evs:
                ev.auto_investigate_eligible = False
        cluster = cluster_from_events(EntityType.IP, ip, evs)
        readings = _readings(rng)
        share = _share(rng)
        pipe = _Pipe(_Ctx(readings, share))
        stats = await handle_clusters(
            [cluster], prefs, cases=_Store(), pipeline=pipe, source_surface=SourceSurface.AUTOMATED_SCAN,
        )
        explanation = explain_forwarding(cluster, prefs, readings=readings, share=share)
        assert pipe.outcome is not None
        kind, reason = pipe.outcome
        assert explanation.forwarded is (kind == "forwarded"), (i, explanation.gate, kind, reason)
        assert explanation.gate in GATES
        if kind == "candidate":
            expected = {
                "no_signal": NO_SIGNAL_REASON,
                "events_share": EVENTS_SHARE_REASON_MONTHLY if share.window == "monthly"
                else EVENTS_SHARE_REASON_DAILY,
                "background_scan": "automated background investigation is disabled",
                "severity_floor": "every event is below its feed's severity floor",
            }.get(explanation.gate)
            if expected is not None:
                assert reason == expected, (i, explanation.gate, reason)
            elif explanation.gate == "risk_floor":
                assert reason.startswith("available-signal routing score"), (i, reason)
        else:
            assert stats["investigated"] == 1
        # #9: no entity value, rule value or address in any sentence.
        texts = [explanation.sentence, *[s["sentence"] for s in explanation.to_dict()["signals"]]]
        for text in texts:
            assert ip not in text and "rule-a" not in text and "modsec_xss" not in text
        agreed += 1
    assert agreed == 500


@pytest.mark.parametrize("verdict, decider, expected_gate", [
    (None, None, "events_share"),          # an open legacy candidate infers ``event``: held by the share
    ("FALSE_POSITIVE", None, "forwarded"),  # a legacy case with a verdict keeps no origin: not share-limited
    (None, "analyst", "forwarded"),         # a person's case keeps no origin either
])
def test_the_explainer_reads_a_stored_legacy_case_like_ingest(verdict, decider, expected_gate) -> None:
    """RC-6: with the stored case, the explainer's events-share rule is ingest's ``share_subject``."""
    from app.constants import CaseStatus, DecisionBy, Verdict
    from app.engine.events_routing import share_subject
    from app.models import Case, Entity

    prefs = routing_prefs(mode="signal")
    prefs.auto_forward_allowlist = ["rule-a"]  # forwarded on a signal unless the share holds it
    ip = "203.0.113.200"
    cluster = cluster_from_events(EntityType.IP, ip, events(ip, 6, rules=("rule-a",), id_prefix="leg"))
    legacy = Case(
        case_id="case-leg", cluster_signature=cluster.signature, source_surface=SourceSurface.AUTOMATED_SCAN,
        entity=Entity(type=EntityType.IP, value=ip), status=CaseStatus.OPEN,
        verdict=Verdict(verdict) if verdict else None,
        decision_by=DecisionBy(decider) if decider else None,
    )
    assert legacy.origin_role is None
    share = EventsShareState(share=0.6, applies=True, reached=True, window="daily", limit_usd=6.0,
                             spent_usd=7.0, monthly_limit_usd=None, reason="applies")
    explanation = explain_forwarding(cluster, prefs, share=share, existing_origin=legacy.origin_role,
                                     existing_case=legacy)
    assert (explanation.gate == "events_share") is share_subject(legacy, cluster)
    assert explanation.gate == expected_gate


def test_the_gate_mapping_table() -> None:
    """RouteDecision gate to explainer gate (4.5): alert, allowlist, signal and volume forward;
    no_signal and risk_floor hold; the share holds an eligible event-born cluster."""
    prefs = routing_prefs()
    cases = {
        "alert": cluster_from_events(EntityType.IP, "203.0.113.1",
                                     events("203.0.113.1", 6, role="alerts")),
        "no_signal": cluster_from_events(EntityType.IP, "203.0.113.2", events("203.0.113.2", 6)),
        "signal": cluster_from_events(EntityType.IP, "203.0.113.3", events("203.0.113.3", 6, sev=90.0)),
    }
    for gate, cluster in cases.items():
        score = compute_routing_risk(cluster, prefs, reputation=None).total
        decision = route_decision(cluster, prefs, routing_score=score, readings=None)
        explanation = explain_forwarding(cluster, prefs)
        assert decision.gate == gate
        if decision.forward:
            assert explanation.gate == "forwarded" and explanation.forwarded_by == gate
        else:
            assert explanation.gate == "no_signal" and explanation.forwarded_by is None
    volume = routing_prefs(mode="volume")
    big = cluster_from_events(EntityType.IP, "203.0.113.4", events("203.0.113.4", 300))
    small = cluster_from_events(EntityType.IP, "203.0.113.5", events("203.0.113.5", 6))
    assert explain_forwarding(big, volume).forwarded_by == "volume"
    small_explained = explain_forwarding(small, volume)
    assert small_explained.gate == "risk_floor" and small_explained.routing_gate_applied is True
    reached = EventsShareState(0.6, True, True, "daily", 6.0, 7.0, None, "applies")
    held = explain_forwarding(cases["signal"], prefs, share=reached)
    assert held.gate == "events_share" and held.forwarded is False
    assert held.sentence == ("Registered as a deferred candidate: the day's AI spend reached 60% of the "
                             "daily budget, so investigations of event clusters wait until there is room.")
    # An alert is never held by the share.
    assert explain_forwarding(cases["alert"], prefs, share=reached).gate == "forwarded"


def test_signal_mode_sentences() -> None:
    prefs = routing_prefs()
    held = explain_forwarding(cluster_from_events(EntityType.IP, "203.0.113.2", events("203.0.113.2", 6)), prefs)
    assert held.sentence.startswith(
        "Registered as a candidate: event clusters go to an investigation on a signal, and none fired: ")
    assert held.routing_mode == "signal" and held.role_declared is True and held.origin_role == "event"
    assert held.routing_gate_applied is False
    fired = explain_forwarding(
        cluster_from_events(EntityType.IP, "203.0.113.3", events("203.0.113.3", 6, sev=90.0)), prefs)
    assert fired.sentence.endswith("and a signal fired: an event is critical on its source's severity scale.")
    undeclared = routing_prefs(declared=False)
    note = explain_forwarding(
        cluster_from_events(EntityType.IP, "203.0.113.6", events("203.0.113.6", 6, declared=False)),
        undeclared)
    assert note.routing_mode == "volume" and note.role_declared is False and note.origin_role is None
    assert note.sentence.endswith(
        "Its feed does not declare a role, so it is routed on the routing score as before version 0.2.1.")

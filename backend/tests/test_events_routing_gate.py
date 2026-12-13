"""Round 19 EVR (D13, C01, C07, C30): the events routing gate.

A cluster from a feed DECLARED as Events goes to an investigation only on a signal in the default
``signal`` mode; ``volume`` mode and records whose feed declares no role keep the Round 10 gate. Pure
checks on ``route_decision`` plus the real ``handle_clusters`` on the in-memory stores. Offline."""

from __future__ import annotations

import math

import pytest

from app.config import Preferences, RuleDefinition, RuleMatch
from app.constants import CaseStatus, SourceSurface
from app.engine.events_routing import (
    NO_SIGNAL_REASON,
    AnomalyReading,
    ReputationReading,
    SignalReadings,
    role_declared,
    route_decision,
)
from app.engine.ingest import handle_clusters
from app.engine.risk import compute_routing_risk
from tests._evr_helpers import cluster, events, measured_entities, routing_prefs

asyncio_mark = pytest.mark.asyncio


def _decide(c, prefs, readings=None, cooldown=None):
    score = compute_routing_risk(c, prefs, reputation=None).total
    return route_decision(c, prefs, routing_score=score, readings=readings, asset_cooldown=cooldown)


# --------------------------------------------------------------------------- #
# Defaults and the measured entities
# --------------------------------------------------------------------------- #
def test_defaults_are_signal_mode_and_a_sixty_percent_share() -> None:
    prefs = Preferences()
    assert prefs.events_routing.mode == "signal"
    assert prefs.events_routing.severity_signal == "high"
    assert prefs.events_routing.mitre_rule_signal is True
    assert prefs.events_routing.asset_criticality_min == 70
    assert prefs.events_routing.asset_cooldown_hours == 24
    assert prefs.events_routing.attach_save_seconds == 120
    assert prefs.events_routing.changed_on_upgrade is False
    assert prefs.budget.events_share == 0.6


def test_the_measured_entities_hold_on_a_declared_events_feed() -> None:
    prefs = routing_prefs()
    scores = [compute_routing_risk(c, prefs, reputation=None).total for c in measured_entities()]
    assert scores == [80.0, 82.69, 35.7]
    for c in measured_entities():
        assert role_declared(c) is True
        decision = _decide(c, prefs)
        assert decision.forward is False and decision.gate == "no_signal"
        assert [s.signal for s in decision.signals] == [
            "allowlist", "rule", "severity", "reputation", "anomaly", "asset",
        ]


@asyncio_mark
async def test_measured_entities_give_no_investigation_and_three_candidates(app_state) -> None:
    prefs = routing_prefs(base=app_state.prefs)
    stats = await handle_clusters(
        measured_entities(), prefs, cases=app_state.cases, pipeline=app_state.pipeline,
        source_surface=SourceSurface.AUTOMATED_SCAN,
    )
    assert stats["investigated"] == 0 and stats["candidates"] == 3
    assert stats["no_signal"] == 3
    cases, _total = await app_state.cases.list(limit=10)
    assert len(cases) == 3
    for case in cases:
        assert case.awaiting_reason == NO_SIGNAL_REASON
        assert case.origin_role == "event"
        assert case.summary == "Event activity: no signal sent these events to an investigation."
        assert case.routing is not None and case.routing.gate == "no_signal"
        assert case.routing.mode == "signal" and case.routing.fired == []
        assert any(e.get("event") == "event_activity" and e.get("state") == "entered"
                   for e in case.history)


@asyncio_mark
async def test_volume_mode_reproduces_round_ten(app_state) -> None:
    prefs = routing_prefs(base=app_state.prefs, mode="volume")
    stats = await handle_clusters(
        measured_entities(), prefs, cases=app_state.cases, pipeline=app_state.pipeline,
        source_surface=SourceSurface.AUTOMATED_SCAN,
    )
    assert stats["investigated"] == 2 and stats["candidates"] == 1
    cases, _ = await app_state.cases.list(limit=10)
    held = [c for c in cases if c.verdict is None]
    assert len(held) == 1 and held[0].awaiting_reason.startswith("available-signal routing score 35.7")


@asyncio_mark
async def test_undeclared_roles_keep_round_ten_in_signal_mode(app_state) -> None:
    """C01: the same entities from a feed that declares no role route on the routing score."""
    prefs = routing_prefs(base=app_state.prefs, declared=False)
    assert prefs.events_routing.mode == "signal"
    clusters = measured_entities(declared=False)
    assert all(role_declared(c) is False for c in clusters)
    stats = await handle_clusters(
        clusters, prefs, cases=app_state.cases, pipeline=app_state.pipeline,
        source_surface=SourceSurface.AUTOMATED_SCAN,
    )
    assert stats["investigated"] == 2 and stats["candidates"] == 1
    assert stats["undeclared_volume"] == 3
    cases, _ = await app_state.cases.list(limit=10)
    held = [c for c in cases if c.verdict is None][0]
    assert held.origin_role is None
    assert held.awaiting_reason.startswith("available-signal routing score")
    assert held.routing is not None and held.routing.role_declared is False
    # X7: an undeclared forward is the Round 10 behaviour: no ``routing.forwarded`` row calls it an
    # event cluster.
    rows = await app_state.audit.records(limit=500)
    assert not [r for r in rows if r.get("action") == "routing.forwarded"]


@asyncio_mark
async def test_a_declared_forward_writes_one_routing_forwarded_row(app_state) -> None:
    prefs = routing_prefs(base=app_state.prefs)
    prefs.auto_forward_allowlist = ["r1"]
    stats = await handle_clusters(
        [measured_entities()[2]], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
        source_surface=SourceSurface.AUTOMATED_SCAN,
    )
    assert stats["investigated"] == 1
    rows = [r for r in await app_state.audit.records(limit=500) if r.get("action") == "routing.forwarded"]
    assert len(rows) == 1 and rows[0]["tool_input"]["routing"]["role_declared"] is True


# --------------------------------------------------------------------------- #
# Each signal alone forwards
# --------------------------------------------------------------------------- #
def test_allowlist_and_wildcard_forward() -> None:
    prefs = routing_prefs()
    prefs.auto_forward_allowlist = ["r1"]
    d = _decide(cluster("198.51.100.30", 6, rules=("r1",)), prefs)
    assert d.forward and d.gate == "allowlist" and d.fired == ("allowlist",) and d.rank == 7
    prefs.auto_forward_allowlist = ["*"]
    assert _decide(cluster("198.51.100.30", 6, rules=("r9",)), prefs).gate == "allowlist"


def test_a_mitre_mapped_rule_forwards_and_classifiers_do_not() -> None:
    prefs = routing_prefs()
    prefs.rule_catalog = [
        RuleDefinition(name="r1", match=RuleMatch(field="event.module", op="equals", value="x"),
                       mitre=["T1110"]),
        RuleDefinition(name="classifier", match=RuleMatch(field="event.module", op="equals", value="y")),
    ]
    d = _decide(cluster("198.51.100.30", 6, rules=("r1",)), prefs)
    assert d.forward and d.gate == "signal" and d.fired == ("rule",)
    assert "detection rule mapped to ATT&CK" in d.signals[1].sentence
    assert _decide(cluster("198.51.100.30", 6, rules=("classifier",)), prefs).forward is False
    prefs.events_routing.mitre_rule_signal = False
    off = _decide(cluster("198.51.100.30", 6, rules=("r1",)), prefs)
    assert off.forward is False and off.signals[1].state == "off"


def test_a_bundled_modsecurity_detection_forwards() -> None:
    d = _decide(cluster("198.51.100.30", 6, rules=("modsec_sqli",)), routing_prefs())
    assert d.forward and d.fired == ("rule",)
    assert "bundled ModSecurity detection rule" in d.signals[1].sentence


def test_high_and_critical_members() -> None:
    prefs = routing_prefs()
    high = cluster("198.51.100.30", 6, sev=60.0)
    d = _decide(high, prefs)
    assert d.forward and d.fired == ("severity",) and d.rank == 2
    assert d.signals[2].sentence == "an event is high on its source's severity scale"
    crit = cluster("198.51.100.30", 6, sev=90.0)
    assert _decide(crit, prefs).rank == 5
    prefs.events_routing.severity_signal = "critical"
    assert _decide(high, prefs).forward is False
    assert _decide(crit, prefs).fired == ("severity",)
    prefs.events_routing.severity_signal = "off"
    off = _decide(crit, prefs)
    assert off.forward is False and off.signals[2].state == "off"


def test_a_warm_anomaly_forwards_and_learning_does_not() -> None:
    prefs = routing_prefs()
    c = cluster("198.51.100.20", 40, rules=("r1", "r2"))
    warm = AnomalyReading(warm=True, modified_z=6.0, median=10.0, threshold=3.5, n=600, target=504)
    d = _decide(c, prefs, SignalReadings(anomaly=warm))
    assert d.forward and d.fired == ("anomaly",) and d.rank == 4
    assert d.signals[4].sentence == (
        "the event count is unusual for this hour of the week (modified z 6, over 3.5)")
    learning = AnomalyReading(warm=False, modified_z=9.0, median=1.0, threshold=3.5, n=120, target=504)
    d = _decide(c, prefs, SignalReadings(anomaly=learning))
    assert d.forward is False and d.signals[4].state == "learning"
    assert "(120 of 504 observations)" in d.signals[4].sentence


def test_a_flat_history_one_event_deviation_does_not_fire() -> None:
    """C30: modified z is infinite against a flat history; the median guard holds a small step."""
    prefs = routing_prefs()
    small = cluster("198.51.100.30", 6)  # value 6 against a flat median of 5: 6 < 5 + 3
    flat = AnomalyReading(warm=True, modified_z=math.inf, median=5.0, threshold=3.5, n=600, target=504)
    d = _decide(small, prefs, SignalReadings(anomaly=flat))
    assert d.forward is False and d.signals[4].state == "not_fired"
    assert "inf" not in d.signals[4].sentence
    big = cluster("198.51.100.20", 40)
    d = _decide(big, prefs, SignalReadings(anomaly=flat))
    assert d.forward and "far above the usual count" in d.signals[4].sentence
    assert "inf" not in d.signals[4].sentence


def test_a_cached_bad_counterpart_forwards() -> None:
    prefs = routing_prefs()
    reading = ReputationReading("read", addresses=3, cached=2, over=1, threshold=50.0, entity_score=None)
    d = _decide(cluster("198.51.100.30", 6), prefs, SignalReadings(reputation=reading))
    assert d.forward and d.fired == ("reputation",) and d.rank == 6
    assert d.signals[3].sentence == (
        "1 of 3 public addresses in these events have a cached reputation of 50 or more")
    clean = ReputationReading("read", addresses=3, cached=2, over=0, threshold=50.0, entity_score=None)
    d = _decide(cluster("198.51.100.30", 6), prefs, SignalReadings(reputation=clean))
    assert d.forward is False and "(2 cached)" in d.signals[3].sentence


def test_a_critical_asset_needs_a_sign_beyond_volume() -> None:
    """C07: criticality 90 with 40 events and a medium member forwards; 40 low events with two rules
    stays (no sign beyond volume); a quiet critical asset stays (below the floor)."""
    prefs = routing_prefs()
    ip = "198.51.100.20"
    prefs.asset_criticality = {ip: 90.0}
    medium = events(ip, 40, rules=("r1", "r2"))
    medium[-1].severity = 40.0
    from app.constants import EntityType
    from app.engine.correlation import cluster_from_events

    c = cluster_from_events(EntityType.IP, ip, medium)
    d = _decide(c, prefs)
    assert d.forward and d.fired == ("asset",) and d.rank == 1
    assert d.signals[5].sentence.endswith("and shows an event at medium or above")
    low = cluster(ip, 40, rules=("r1", "r2"))
    d = _decide(low, prefs)
    assert d.forward is False and "no sign beyond volume" in d.signals[5].sentence
    quiet = cluster(ip, 6, rules=("r1",))
    prefs.asset_criticality = {ip: 90.0}
    d = _decide(quiet, prefs)
    assert d.forward is False and "is below the floor 70" in d.signals[5].sentence
    prefs.asset_criticality = {ip: 50.0}
    assert "is below 70" in _decide(c, prefs).signals[5].sentence


def test_alerts_and_mixed_clusters_forward_in_both_modes() -> None:
    from app.constants import EntityType
    from app.engine.correlation import cluster_from_events

    for mode in ("signal", "volume"):
        prefs = routing_prefs(mode=mode)
        alerts = cluster("198.51.100.30", 6, role="alerts")
        mixed = cluster_from_events(
            EntityType.IP, "198.51.100.40",
            events("198.51.100.40", 3, role="alerts", id_prefix="a")
            + events("198.51.100.40", 3, id_prefix="e"),
        )
        for c in (alerts, mixed):
            d = _decide(c, prefs)
            assert d.forward and d.gate == "alert"


def test_sentences_carry_numbers_and_config_only() -> None:
    """#9: no rule value, entity value or address reaches a sentence."""
    prefs = routing_prefs()
    prefs.asset_criticality = {"198.51.100.20": 90.0}
    c = cluster("198.51.100.20", 40, rules=("evil<script>", "r2"),
                source={"source": {"ip": "8.8.8.8"}})
    readings = SignalReadings(
        anomaly=AnomalyReading(True, 1.0, 40.0, 3.5, 600, 504),
        reputation=ReputationReading("read", 1, 1, 0, 50.0, None),
    )
    for s in _decide(c, prefs, readings).signals:
        assert "198.51.100.20" not in s.sentence and "8.8.8.8" not in s.sentence
        assert "evil" not in s.sentence and "<" not in s.sentence


# --------------------------------------------------------------------------- #
# The asset cooldown on the real ingest path (C07)
# --------------------------------------------------------------------------- #
@asyncio_mark
async def test_the_asset_cooldown_allows_one_investigation_in_ten_ticks(app_state) -> None:
    from app.constants import EntityType
    from app.engine.correlation import cluster_from_events

    prefs = routing_prefs(base=app_state.prefs)
    ip = "198.51.100.20"
    prefs.asset_criticality = {ip: 90.0}
    investigated = 0
    for tick in range(10):
        evs = events(ip, 40, rules=("r1", "r2"), id_prefix=f"t{tick}")
        evs[-1].severity = 40.0
        c = cluster_from_events(EntityType.IP, ip, evs)
        stats = await handle_clusters(
            [c], prefs, cases=app_state.cases, pipeline=app_state.pipeline,
            source_surface=SourceSurface.AUTOMATED_SCAN,
        )
        investigated += stats["investigated"]
        # The run's case is closed after each tick, so the next tick opens a new one.
        for case in (await app_state.cases.list(limit=50))[0]:
            if case.status != CaseStatus.CLOSED:
                case.status = CaseStatus.CLOSED
                await app_state.cases.save(case)
    assert investigated == 1

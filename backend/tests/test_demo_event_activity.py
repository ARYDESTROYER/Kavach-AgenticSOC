"""Round 19 EVR (SPEC section 6, C04, C38): the Demo Event activity builder and routing context.

The builder runs here over a synthetic in-memory corpus with declared Events feeds; the seeded-Demo
assertions (host names, counts, the route's ``no_signal``) run at integration once the event corpus
and its feeds are merged. Offline: no model, no network."""

from __future__ import annotations

import hashlib
import subprocess
from pathlib import Path

import pytest

from app.config import Preferences
from app.constants import CASE_MEMBER_KEYS_MAX, CaseStatus, EntityType
from app.engine.demo_event_activity import (
    DEMO_ANOMALY_OBSERVED,
    DEMO_ANOMALY_TARGET,
    DemoRoutingContext,
    build_demo_event_activity,
    choose_hosts,
)
from app.engine.events_routing import NO_SIGNAL_REASON, is_event_activity
from app.engine.correlation import cluster_from_events
from app.engine.risk import compute_risk
from app.models import RawEvent

NOW = 1_765_540_800_000          # 2025-12-12T12:00:00Z
HOUR = 3_600_000
BACKEND = Path(__file__).resolve().parents[1]
REPO = BACKEND.parent


def _ev(host: str, i: int, *, minutes_ago: float, sev: float = 1.0, rule: str = "dns-query",
        process_start: bool = False, declared: bool = True, role: str = "events",
        counterpart: str | None = None) -> RawEvent:
    source: dict = {"host": {"name": host}, "event": {"category": ["network"], "type": ["connection"]}}
    if process_start:
        source["event"] = {"category": ["process"], "type": ["start"]}
    if counterpart:
        source["destination"] = {"ip": counterpart}
    return RawEvent(
        id=f"{host}-{i}", index="logs-demo-ecs-events-2025.12.12", source=source,
        timestamp_millis=int(NOW - minutes_ago * 60_000), host=host, rule=rule, rule_name=rule,
        severity=sev, index_role=role, role_declared=declared, source_id="demo-elastic",
        source_name="Elasticsearch (ECS logs)", feed_id="events" if declared else "",
    )


def _corpus() -> list[RawEvent]:
    out: list[RawEvent] = []
    out += [_ev("srv-dns02", i, minutes_ago=1 + i * 0.9, counterpart="203.0.113.9") for i in range(1_200)]
    out += [_ev("srv-web01", i, minutes_ago=2 + i * 10) for i in range(40)]
    out += [_ev("srv-mail01", i, minutes_ago=5 + i * 30) for i in range(5)]
    out += [_ev("srv-tiny", i, minutes_ago=7 + i) for i in range(2)]
    out += [_ev("ws-fin-01", i, minutes_ago=3 + i * 20, process_start=i < 9) for i in range(12)]
    out += [_ev("ws-hr-02", i, minutes_ago=4 + i * 20, process_start=True) for i in range(4)]
    # Not Event activity material: an alerts feed, an undeclared feed, a record from yesterday.
    out += [_ev("srv-alerts", i, minutes_ago=6, role="alerts") for i in range(5_000)]
    out += [_ev("srv-undeclared", i, minutes_ago=6, declared=False) for i in range(5_000)]
    out += [_ev("srv-old", i, minutes_ago=25 * 60) for i in range(5_000)]
    return out


def _reader(events: list[RawEvent]):
    calls: list[tuple[int, int]] = []

    async def read(start: int, end: int) -> list[RawEvent]:
        calls.append((start, end))
        return list(events)

    read.calls = calls  # type: ignore[attr-defined]
    return read


def _prefs() -> Preferences:
    prefs = Preferences()
    prefs.enrichment.enabled = False
    return prefs


async def _build(events=None, prefs=None):
    return await build_demo_event_activity(_reader(_corpus() if events is None else events), NOW,
                                           prefs or _prefs())


def test_the_three_hosts_are_chosen_by_rule_from_the_corpus() -> None:
    chosen = choose_hosts([ev for ev in _corpus() if ev.role_declared and ev.index_role != "alerts"
                           and ev.timestamp_millis >= NOW - 24 * HOUR])
    assert chosen == [("busy_server", "srv-dns02"), ("workstation", "ws-fin-01"), ("quiet_host", "srv-mail01")]


@pytest.mark.asyncio
async def test_the_cases_are_open_event_activity_with_their_members_and_routing() -> None:
    cases = await _build()
    assert [c.entity.value for c in cases] == ["srv-dns02", "ws-fin-01", "srv-mail01"]
    busy, station, quiet = cases
    for case in cases:
        assert case.entity.type == EntityType.HOST
        assert case.case_id.startswith("demo-evt-") and "demo" in case.tags
        assert case.status == CaseStatus.OPEN and case.verdict is None and case.decision_by is None
        assert case.origin_role == "event" and case.source_id == "demo-elastic"
        assert case.awaiting_reason == NO_SIGNAL_REASON
        assert case.summary == "Event activity: no signal sent these events to an investigation."
        assert case.history[0]["event"] == "event_activity" and case.history[0]["state"] == "entered"
        assert is_event_activity(case)
        assert case.routing is not None and case.routing.gate == "no_signal" and case.routing.fired == []
        anomaly = next(s for s in case.routing.signals if s["signal"] == "anomaly")
        assert anomaly["state"] == "learning"
        assert case.risk_breakdown is not None and case.risk_breakdown.inputs is not None
    # The busy server keeps its newest 1,000 members and counts all of them.
    assert busy.member_count == 1_200
    assert len(busy.member_event_ids) == len(busy.member_event_keys) == CASE_MEMBER_KEYS_MAX
    assert len(busy.member_event_millis) == CASE_MEMBER_KEYS_MAX
    assert busy.member_floor_millis > 0 and min(busy.member_event_millis) > busy.member_floor_millis
    assert "srv-dns02-0" in busy.member_event_ids and "srv-dns02-1199" not in busy.member_event_ids
    assert station.member_count == 12 and quiet.member_count == 5
    # Risk is compute_risk over the members, as the pipeline records a candidate.
    members = sorted((ev for ev in _corpus() if ev.host == "srv-mail01"), key=lambda e: e.timestamp_millis)
    expected = compute_risk(cluster_from_events(EntityType.HOST, "srv-mail01", members), _prefs(), 0.0).total
    assert quiet.risk_score == expected


@pytest.mark.asyncio
async def test_the_build_is_deterministic_and_reads_the_last_day() -> None:
    read = _reader(_corpus())
    first = await build_demo_event_activity(read, NOW, _prefs())
    second = await build_demo_event_activity(_reader(_corpus()), NOW, _prefs())
    assert [c.model_dump(mode="json") for c in first] == [c.model_dump(mode="json") for c in second]
    assert read.calls == [(NOW - 24 * HOUR, NOW)]


@pytest.mark.asyncio
async def test_an_entity_a_signal_would_send_is_not_seeded() -> None:
    corpus = _corpus()
    corpus.append(_ev("srv-mail01", 99, minutes_ago=3, sev=99.0))
    hosts = [c.entity.value for c in await _build(corpus)]
    assert "srv-mail01" not in hosts and hosts[:2] == ["srv-dns02", "ws-fin-01"]


@pytest.mark.asyncio
async def test_a_corpus_without_declared_events_or_a_failed_read_seeds_nothing() -> None:
    undeclared = [ev.model_copy(update={"role_declared": False}) for ev in _corpus()]
    assert await _build(undeclared) == []

    async def boom(_s, _e):
        raise RuntimeError("store down")

    assert await build_demo_event_activity(boom, NOW, _prefs()) == []


@pytest.mark.asyncio
async def test_the_demo_routing_context_is_deterministic_and_free() -> None:
    ctx = DemoRoutingContext()
    members = [_ev("srv-dns02", i, minutes_ago=i, counterpart=f"8.0.{i + 1}.9") for i in range(3)]
    cluster = cluster_from_events(EntityType.HOST, "srv-dns02", members)
    readings = await ctx.readings(cluster, _prefs())
    assert readings.anomaly.warm is False
    assert (readings.anomaly.n, readings.anomaly.target) == (DEMO_ANOMALY_OBSERVED, DEMO_ANOMALY_TARGET)
    assert readings.reputation.state == "read"
    assert (readings.reputation.addresses, readings.reputation.cached, readings.reputation.over) == (3, 0, 0)
    # The Demo spends nothing: with the default budget the share applies with room, as the Budget card
    # says (EVR-X15); with the budget off it reads off.
    share = await ctx.share_tracker(_prefs()).state()
    assert share.applies is True and share.reached is False and share.reason == "applies"
    assert share.window == "daily" and share.limit_usd == 6.0 and share.spent_usd == 0.0
    off = _prefs()
    off.budget.enabled = False
    share = await ctx.share_tracker(off).state()
    assert share.applies is False and share.reached is False and share.reason == "off"
    ctx.note_asset_forward(cluster.signature)
    assert ctx.cooldown_for(_prefs())(cluster.signature) is False


@pytest.mark.asyncio
async def test_the_state_seeds_through_the_connector_and_numbers_after_the_others(app_state) -> None:
    """``AppState._seed_demo_event_activity`` reads the Demo Elasticsearch source through its poll read,
    numbers the cases and saves them in the Demo store (a fake stack stands in for the Demo)."""
    from types import SimpleNamespace

    from app.connectors.elastic import FeedScan

    saved: list = []
    numbered: list = []
    corpus = _corpus()

    class _Connector:
        def feeds(self):
            return []

        async def poll_scan(self, prefs, cursor, from_millis):
            assert cursor.timestamp_millis == from_millis
            return FeedScan(events=corpus)

    async def _number(cases):
        numbered.extend(c.case_id for c in cases)
        return len(cases)

    async def _save(case):
        saved.append(case)

    stack = SimpleNamespace(
        elastic=SimpleNamespace(connector=_Connector()), pipeline=SimpleNamespace(routing_signals=None),
        number_seeded_cases=_number, cases=SimpleNamespace(save=_save), _demo_prefs=_prefs,
    )
    cases = await app_state._seed_demo_event_activity(stack, NOW)
    assert [c.entity.value for c in cases] == ["srv-dns02", "ws-fin-01", "srv-mail01"]
    assert numbered == [c.case_id for c in cases] and saved == cases
    # Without the Demo Elasticsearch source nothing is seeded.
    assert await app_state._seed_demo_event_activity(SimpleNamespace(elastic=None), NOW) == []


def test_the_spine_is_byte_identical() -> None:
    """``decide()``, the risk score and the signatures stay byte-identical to the Round 19 base."""
    for rel in ("backend/app/engine/case_manager.py", "backend/app/engine/risk.py",
                "backend/app/engine/signatures.py"):
        try:
            base = subprocess.run(["git", "show", f"c8cf92ca:{rel}"], cwd=REPO, capture_output=True,
                                  check=True).stdout
        except (OSError, subprocess.CalledProcessError):
            pytest.skip("the base commit is not in this checkout")
        assert hashlib.sha256(base).hexdigest() == hashlib.sha256((REPO / rel).read_bytes()).hexdigest(), rel

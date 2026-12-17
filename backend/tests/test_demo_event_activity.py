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


# --------------------------------------------------------------------------- #
# The seeded Demo (Round 19 integration, D41): EVT's events corpus on the Demo Elasticsearch
# source, its feeds declaring their roles, and this builder together.
# --------------------------------------------------------------------------- #
#: 2025-12-09T00:17:00Z, a Tuesday: the corpus's routine traffic follows the UTC day and its
#: business hours, so the hosts' counts are pinned at one clock.
FIXED_NOW = 1_765_239_420_000


def _demo_like_prefs() -> Preferences:
    """What the Demo pipeline runs under for correlation (``DemoStack._demo_prefs``): every rule
    in mode EVERY, enrichment off."""
    from app.config import CorrelationRule
    from app.constants import CorrelationMode

    prefs = _prefs()
    prefs.default_correlation = CorrelationRule(mode=CorrelationMode.EVERY, n=1)
    return prefs


@pytest.mark.asyncio
async def test_the_seeded_corpus_gives_the_pinned_hosts_and_counts() -> None:
    from app.engine.demo_elastic import DEMO_ELASTIC_SOURCE_ID, DemoElasticSource
    from app.engine.demo_event_activity import connector_reader

    prefs = _demo_like_prefs()
    source = DemoElasticSource(1337, now_millis=FIXED_NOW)
    cases = await build_demo_event_activity(connector_reader(source.connector, prefs), FIXED_NOW, prefs)
    assert [(c.entity.value, c.member_count, c.rule_ids) for c in cases] == [
        ("srv-web03", 79, ["nginx"]),
        ("ws-0152", 13, ["dns", "endpoint", "windows"]),
        ("srv-file02", 38, ["endpoint"]),
    ]
    # The trigger reason correlation records: the primary rule's events (every member on a
    # one-rule host; the workstation's sign-ins on ws-0152).
    assert [(c.trigger_reason.rule_value, c.trigger_reason.observed_count) for c in cases] == [
        ("nginx", 79), ("windows", 5), ("endpoint", 38)]
    for case in cases:
        assert case.source_id == DEMO_ELASTIC_SOURCE_ID and case.entity.type == EntityType.HOST
        assert len(case.member_event_ids) == case.member_count
        assert case.routing is not None and case.routing.gate == "no_signal" and case.routing.fired == []
        # Created when the Demo builds it, after its first event.
        assert case.created_at == case.updated_at == "2025-12-09T00:17:00+00:00"
        assert case.first_seen_millis < FIXED_NOW and case.first_seen_millis >= FIXED_NOW - 24 * HOUR


@pytest.fixture
def demo_client(secrets, mock_provider):
    """The base routes, the moved ones and the case events route, over a fake store."""
    from contextlib import asynccontextmanager

    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.api.routes import router
    from app.api.routes_case_events import router as events_router
    from app.api.routes_event_activity import router as event_activity_router
    from app.api.routes_metrics import router as metrics_router
    from app.es.fake import InMemoryESClient
    from app.state import AppState
    from tests.conftest import mount_moved_routers

    overrides = {"anthropic": mock_provider, "openai": mock_provider, "mock": mock_provider}

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state = AppState.create(secrets=secrets, es=InMemoryESClient(), provider_overrides=overrides)
        await state.startup(start_poller=False)
        await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True}))
        app.state.tlsoc = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    api.include_router(router)
    api.include_router(events_router)
    api.include_router(event_activity_router)
    api.include_router(metrics_router)
    mount_moved_routers(api)
    with TestClient(api) as c:
        yield c


def test_the_seeded_demo_seeds_three_event_activity_cases(demo_client) -> None:
    """The seeded Demo through the routes: Event activity holds the busy web server, the file
    server and the workstation with the most process starts (a week of clocks swept at
    integration gives these two servers every time; the workstation and the counts follow the
    clock), each counting its declared events of the 24 hours before seeding, each read back
    whole, and each routed ``no_signal`` with nothing fired."""
    from app.engine.demo_event_logs import EVENTS_INDEX_PREFIX

    client = demo_client
    assert client.post("/api/demo/enable", json={"mode": "seeded", "seed": 1337}).status_code in (200, 202)
    try:
        state = client.app.state.tlsoc
        body = client.get("/api/cases", params={"activity": "only", "limit": 50}).json()
        rows = body.get("cases") or body.get("items") or []
        assert sorted(r["case_id"] for r in rows) == sorted(r["case_id"] for r in rows
                                                            if r["case_id"].startswith("demo-evt-"))
        assert len(rows) == 3, [r.get("case_id") for r in rows]
        by_host = {r["entity"]["value"]: r for r in rows}
        assert {"srv-web03", "srv-file02"} <= set(by_host), sorted(by_host)
        (station,) = [h for h in by_host if h.startswith("ws-")]
        docs = state._demo.elastic.client.docs  # noqa: SLF001 - the Demo client's own documents
        for host, row in by_host.items():
            case = client.get(f"/api/cases/{row['case_id']}").json()
            seeded_at = case["routing"]["decided_at_ms"]
            expected = sum(
                1 for index, by_id in docs.items() if index.startswith(EVENTS_INDEX_PREFIX)
                for doc in by_id.values()
                if (doc.get("host") or {}).get("name") == host
                and seeded_at - 24 * HOUR <= _doc_ms(doc) <= seeded_at
            )
            assert case["member_count"] == expected > 0, (host, case["member_count"], expected)
            assert case["origin_role"] == "event" and case["status"] == "open" and case["verdict"] is None
            assert case["awaiting_reason"] == NO_SIGNAL_REASON
            # Every member reads back through the case's own events route.
            read, cursor = 0, None
            while True:
                page = client.get(f"/api/cases/{row['case_id']}/events",
                                  params={"cursor": cursor} if cursor else {}).json()
                read += len(page.get("rows") or [])
                cursor = page.get("next_cursor")
                if not cursor:
                    break
            assert read == expected, (host, read, expected)
            # The forwarding route walks the gates again and agrees with the record: no signal.
            forwarding = client.get(f"/api/cases/{row['case_id']}/forwarding").json()
            assert forwarding["recorded"]["gate"] == "no_signal" and forwarding["recorded"]["fired"] == []
            assert forwarding["gate"] == "no_signal", forwarding
        # The workstation is the one with the most process starts in that window (ties by name).
        seeded_at = client.get(f"/api/cases/{by_host[station]['case_id']}").json()["routing"]["decided_at_ms"]
        starts: dict[str, int] = {}
        for index, by_id in docs.items():
            if not index.startswith(EVENTS_INDEX_PREFIX):
                continue
            for doc in by_id.values():
                name = str((doc.get("host") or {}).get("name") or "")
                event = doc.get("event") or {}
                if (name.startswith("ws-") and seeded_at - 24 * HOUR <= _doc_ms(doc) <= seeded_at
                        and "process" in (event.get("category") or []) and "start" in (event.get("type") or [])):
                    starts[name] = starts.get(name, 0) + 1
        assert station == min(starts, key=lambda h: (-starts[h], h)), (station, starts)
    finally:
        client.post("/api/demo/disable")


def _seeded_event_born(client) -> tuple[list[dict], list[dict]]:
    """The seeded Demo's cases created in the last 24 hours (the window its funnel seed covers),
    and those of them opened from event logs (``origin_role`` event)."""
    from datetime import datetime, timedelta, timezone

    body = client.get("/api/cases", params={"limit": 500}).json()
    rows = body.get("cases") or body.get("items") or []
    cutoff = datetime.now(timezone.utc) - timedelta(hours=24)
    recent = [r for r in rows if datetime.fromisoformat(str(r["created_at"]).replace("Z", "+00:00")) >= cutoff]
    return recent, [r for r in recent if r.get("origin_role") == "event"]


def _members(row: dict) -> int:
    """What the funnel seed counts for one case: every member it attached, at least one."""
    keys = row.get("member_event_keys") or row.get("member_event_ids") or []
    return max(1, len(keys), int(row.get("member_count") or 0))


def test_the_seeded_demo_counts_its_event_activity_in_the_noise_flow(demo_client) -> None:
    """The seeded Demo writes the role split the pipeline writes with every tick (Round 19
    integration review BE-SEAM-4, CON-7, DEMO-5): the members of the cases opened from event logs
    are the records from feeds declared as Events, each case one event cluster, the Event
    activity cases held with no signal. So the noise flow has its Event activity lane, the alert
    reduction counts the alert feeds only, and the Event routing panel counts what it held.

    Review of the Round 20 integration (NP-5, re-pinned): since the seeded history cases carry
    the origin their own rows give them (BS-2), the ones opened from event logs count in the split
    and the lane too, not the three Event activity cases alone."""
    client = demo_client
    assert client.post("/api/demo/enable", json={"mode": "seeded", "seed": 1337}).status_code in (200, 202)
    try:
        body = client.get("/api/cases", params={"activity": "only", "limit": 50}).json()
        rows = body.get("cases") or body.get("items") or []
        assert len(rows) == 3
        _recent, event_born = _seeded_event_born(client)
        assert {r["case_id"] for r in rows} <= {r["case_id"] for r in event_born}
        members = sum(_members(r) for r in event_born)
        clusters = len(event_born)
        assert clusters > 3, clusters
        assert client.get("/api/events-routing").json()["counts"]["event_activity_open"] == 3
        for hours in (1, 24, 168):
            funnel = client.get("/api/metrics/noise-reduction", params={"window_hours": hours}).json()
            split = funnel["role_split"]
            assert split["available"] is True and split["events_ingested"] == members, (hours, split)
            assert split["events_clustered"] == clusters, (hours, split)
            lane = funnel["event_lane"]
            assert lane == {"records": members, "clusters": clusters, "event_activity_open": 3,
                            "forwarded_on_signal": 0, "held": 3}, (hours, lane)
            reduction = funnel["alert_reduction"]
            assert reduction["basis"] == "alert_feeds", (hours, reduction)
            assert reduction["records"] == split["other_ingested"] > 0
            days = funnel["routing_by_day"]
            assert sum(d["no_signal"] for d in days) == 3, (hours, days)
            assert sum(d["event_clusters"] for d in days) == clusters, (hours, days)
            assert all(not d["by_signal"] for d in days), days
    finally:
        client.post("/api/demo/disable")


def test_the_seeded_demo_alert_reduction_counts_one_population(demo_client) -> None:
    """Review of the Round 20 integration (NP-5): the alert reduction's records and its cases come
    from the same feeds. Its cases leave out every case opened from event logs (``origin_role``
    event, ``noise_counters``), so its records leave out those cases' members: the seed counts
    them as records from feeds declared as Events, the seeded history cases (BS-2) included."""
    client = demo_client
    assert client.post("/api/demo/enable", json={"mode": "seeded", "seed": 1337}).status_code in (200, 202)
    try:
        recent, event_born = _seeded_event_born(client)
        # Seeded history cases opened from event logs, beside the three Event activity cases.
        assert any(not r["case_id"].startswith("demo-evt-") for r in event_born), event_born
        funnel = client.get("/api/metrics/noise-reduction", params={"window_hours": 24}).json()
        split, reduction = funnel["role_split"], funnel["alert_reduction"]
        assert reduction["basis"] == "alert_feeds", reduction
        assert reduction["cases"] == len(recent) - len(event_born), (reduction, len(recent), len(event_born))
        assert split["events_ingested"] == sum(_members(r) for r in event_born), split
        assert split["events_clustered"] == len(event_born), split
        assert reduction["records"] == split["other_ingested"], (reduction, split)
    finally:
        client.post("/api/demo/disable")


def test_the_demo_forwarding_and_the_case_list_read_the_demo_settings(demo_client) -> None:
    """In Demo Mode the forwarding explanation walks the gates with the Demo copy of the settings
    the Demo Settings, the Event activity actions and the Demo pipeline use, and the case list
    echoes the Demo routing mode (Round 19 integration review BE-SEAM-6). The tenant's settings
    stay untouched. The seeded srv-web03 case's rule value is the nginx module, so the allowlist
    action refuses it (BE-SEAM-1, ``409 rule_is_module``); the test puts the value on the Demo
    allowlist directly to see the forwarding explanation read the Demo settings."""
    client = demo_client
    assert client.post("/api/demo/enable", json={"mode": "seeded", "seed": 1337}).status_code in (200, 202)
    try:
        state = client.app.state.tlsoc
        body = client.get("/api/cases", params={"activity": "only", "limit": 50}).json()
        rows = body.get("cases") or body.get("items") or []
        web = next(r for r in rows if r["entity"]["value"] == "srv-web03")
        before = client.get(f"/api/cases/{web['case_id']}/forwarding").json()
        allow = [s for s in before["signals"] if s["signal"] == "allowlist"]
        assert allow and allow[0]["state"] != "fired", before["signals"]
        refused = client.post(f"/api/cases/{web['case_id']}/event-activity/allowlist")
        assert refused.status_code == 409, refused.text
        assert refused.json()["detail"]["code"] == "rule_is_module"
        case = client.portal.call(state.cases.get, web["case_id"])
        (rule,) = sorted({str(r).strip() for r in (case.rule_ids or []) if str(r).strip()})
        demo_prefs = state.execution_prefs
        allowed = demo_prefs.model_copy(update={
            "auto_forward_allowlist": [*(demo_prefs.auto_forward_allowlist or []), rule]})
        client.portal.call(state.update_execution_prefs, allowed)
        assert rule in state.execution_prefs.auto_forward_allowlist
        assert rule not in (state.prefs.auto_forward_allowlist or [])
        after = client.get(f"/api/cases/{web['case_id']}/forwarding").json()
        allow = [s for s in after["signals"] if s["signal"] == "allowlist"]
        assert allow and allow[0]["state"] == "fired", after["signals"]
        assert after["gate"] != "no_signal", after
        # The Demo routing mode, not the tenant's, in the forwarding answer and the case list echo.
        demo_prefs = state.execution_prefs
        volume = demo_prefs.model_copy(update={"events_routing": demo_prefs.events_routing.model_copy(
            update={"mode": "volume"})})
        client.portal.call(state.update_execution_prefs, volume)
        assert state.execution_prefs.events_routing.mode == "volume"
        assert state.prefs.events_routing.mode == "signal"
        echoed = client.get("/api/cases", params={"activity": "only", "limit": 50}).json()
        assert echoed["events_routing"]["mode"] == "volume", echoed.get("events_routing")
        assert client.get(f"/api/cases/{web['case_id']}/forwarding").json()["routing_mode"] == "volume"
    finally:
        client.post("/api/demo/disable")


def _doc_ms(doc: dict) -> int:
    from datetime import datetime

    return int(datetime.fromisoformat(str(doc["@timestamp"])).timestamp() * 1000)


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

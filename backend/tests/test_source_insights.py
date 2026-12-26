"""Round 19 SRC (sources SPEC 4.11, 7.1): ``GET /api/sources/{id}/insights``.

168 hourly buckets from the noise counters' per-source bands; the usual band needs 4
days with data; EVR's per-source events split fills ``events``/``alerts``; polls from
the audit with ``at_least``; the ``cases`` mask after the cache (RBAC test in
``test_source_test_route``); Demo held volume; a slow part answers ``timeout``.
"""

from __future__ import annotations

import asyncio
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import Secrets
from app.constants import NOISE_KEY, NOISE_NS, ActionType
from app.engine import source_insights
from app.utils import now_utc, to_millis
from tests.test_source_test_route import _build_app

HOUR_MS = 3_600_000


@pytest.fixture
def client():
    source_insights.reset_caches()
    secrets = Secrets(anthropic_api_key=None, openai_api_key=None)
    with TestClient(_build_app(secrets)) as c:
        assert c.post("/api/sources", json={"id": "s1", "source_type": "elasticsearch",
                                            "config": {"data_view_pattern": "x-*"}}).status_code == 200
        yield c
    source_insights.reset_caches()


def _put_counters(client: TestClient, per_hour: dict[int, tuple[int, int | None]]) -> None:
    state = client.app.state.tlsoc
    now_hour = to_millis(now_utc()) // HOUR_MS
    buckets: dict[str, Any] = {}
    for back, (count, events) in per_hour.items():
        sub: dict[str, Any] = {"ingested": {"low": count}}
        if events is not None:
            sub["events_ingested_total"] = events
        buckets[str(now_hour - back)] = {"ingested": {"low": count}, "by_source": {"s1": sub}}
    doc = {"buckets": buckets, "since": (now_utc() - timedelta(days=10)).isoformat()}
    client.portal.call(state.kv.put, NOISE_NS, NOISE_KEY, doc)
    source_insights.reset_caches()


def test_volume_buckets_and_usual_band(client) -> None:
    # The same hour on 5 previous days held 10, 20, 30, 40, 50; the last hour holds 7.
    counts = {24 * d: (10 * d, None) for d in range(1, 6)}
    counts[0] = (7, None)
    _put_counters(client, counts)
    body = client.get("/api/sources/s1/insights").json()
    volume = body["volume"]
    assert volume["available"] and volume["unit"] == "ingested" and len(volume["buckets"]) == 168
    last = volume["buckets"][-1]
    assert last["count"] == 7
    assert (last["usual_low"], last["usual_mid"], last["usual_high"]) == (20, 30, 40)
    assert volume["total_24h"] == 7 and volume["history_days"] >= 5
    assert volume["role_split"]["available"] is False


def test_short_history_has_no_band_and_role_split(client) -> None:
    _put_counters(client, {0: (9, 4), 24: (5, None), 48: (5, None)})
    body = client.get("/api/sources/s1/insights").json()
    last = body["volume"]["buckets"][-1]
    assert last["usual_mid"] is None
    assert last["events"] == 4 and last["alerts"] == 5
    assert body["volume"]["role_split"]["available"] is True


def test_polls_and_at_least(client, monkeypatch) -> None:
    state = client.app.state.tlsoc

    async def seed() -> None:
        for outcome in ("success", "success", "partial", "failure"):
            await state.audit.record(action_type=ActionType.POLL, surface="poller", actor="poller",
                                     actor_type="system", outcome=outcome, source_id="s1",
                                     result_summary="poll failed: https://user:pw@es:9200 refused"
                                     if outcome == "failure" else "polled=1")

    client.portal.call(seed)
    polls = client.get("/api/sources/s1/insights").json()["polls"]
    assert polls["ticks"] == 4 and polls["success"] == 2 and polls["partial"] == 1 and polls["failure"] == 1
    assert "pw@" not in (polls["last_failure"] or "") and polls["at_least"] is False
    assert len(polls["hourly"]) == 24
    monkeypatch.setattr(source_insights, "POLL_ROWS_MAX", 2)
    source_insights.reset_caches()
    assert client.get("/api/sources/s1/insights").json()["polls"]["at_least"] is True


def test_cases_feeds_and_unknown(client) -> None:
    body = client.get("/api/sources/s1/insights").json()
    assert body["cases"]["available"] is True and body["cases"]["opened_7d"] == 0
    assert len(body["cases"]["per_day"]) == 7
    assert body["feeds"][0]["feed_id"] == "" and body["feeds"][0]["cursor_key"] == "s1:primary"
    missing = client.get("/api/sources/nope/insights")
    assert missing.status_code == 404 and missing.json()["detail"]["code"] == "source_not_found"


def test_slow_part_times_out(client, monkeypatch) -> None:
    async def slow(*_a: Any, **_k: Any) -> dict[str, Any]:
        await asyncio.sleep(1)
        return {}

    monkeypatch.setattr(source_insights, "PART_TIMEOUT_S", 0.05)
    monkeypatch.setattr(source_insights, "_cases_part", slow)
    body = client.get("/api/sources/s1/insights").json()
    assert body["cases"] == {"available": False, "reason": "timeout"}


def test_demo_held_volume(client) -> None:
    assert client.post("/api/demo/enable", json={"mode": "seeded"}).status_code in (200, 202)
    try:
        source_insights.reset_caches()
        body = client.get("/api/sources/demo-elastic/insights").json()
        assert body["demo"] is True and body["volume"]["unit"] == "held"
        assert sum(b["count"] for b in body["volume"]["buckets"]) > 0
        assert body["polls"] == {"available": False, "reason": "demo_never_polled"}
        # SRC-X18: the feed card reads the configured auto-investigate value.
        assert body["feeds"][0]["auto_investigate"] is True
        # Review DEMO-4: the declared feeds, as Configuration and the Logs rows read them,
        # never one "All data" row with no role.
        from app.engine.demo_elastic import DEMO_ELASTIC_FEEDS

        feeds = [(f["feed_id"], f["role"], f["label"], f["pattern"]) for f in body["feeds"]]
        assert feeds == [(f["id"], f["role"], f["label"], f["pattern"]) for f in DEMO_ELASTIC_FEEDS]
        assert all(f["cursor_key"] is None and f["cursor_millis"] is None for f in body["feeds"])
        health = client.get("/api/sources/health").json()["sources"]
        row = next(r for r in health if r["source_id"] == "demo-elastic")
        assert row["volume_unit"] == "held" and len(row["volume_24h"]) == 24
    finally:
        client.post("/api/demo/disable")


def test_demo_push_sources_agree_with_their_test(client) -> None:
    """SRC-X6 (SPEC 4.11): a Demo push source's events come from its simulator's held
    events by event time, the figure its test's R6 reads, never an empty counter."""
    assert client.post("/api/demo/enable", json={"mode": "seeded"}).status_code in (200, 202)
    try:
        source_insights.reset_caches()
        health = {r["source_id"]: r for r in client.get("/api/sources/health").json()["sources"]}
        for sid in ("demo-splunk", "demo-qradar", "demo-wazuh", "demo-syslog", "demo-entra-id"):
            body = client.get(f"/api/sources/{sid}/insights").json()
            total = body["volume"]["total_24h"]
            assert body["volume"]["unit"] == "held"
            assert health[sid]["events_24h"] == total and health[sid]["volume_unit"] == "held"
            assert len(health[sid]["volume_24h"]) == 24
            r6 = next(c for c in client.post("/api/sources/test", json={
                "group": "receiver", "source_id": sid}).json()["checks"] if c["id"] == "R6")
            assert r6["evidence"]["events_24h"] == total, (sid, r6["summary"], total)
        assert sum(health[s]["events_24h"] for s in ("demo-splunk", "demo-qradar", "demo-syslog")) > 0
    finally:
        client.post("/api/demo/disable")


def test_demo_held_24_hours_is_the_rolling_window_logs_reads(client, monkeypatch) -> None:
    """Review DEMO-14: Events in 24 hours on a held Demo source counts the events with an
    event time in the rolling last 24 hours, as Logs' Last 24 hours does; the last 24
    hourly buckets start at the top of an hour and miss the events before it."""
    from datetime import datetime, timezone

    assert client.post("/api/demo/enable", json={"mode": "seeded"}).status_code in (200, 202)
    try:
        state = client.app.state.tlsoc
        elastic = state._demo.elastic
        real_now = to_millis(now_utc())
        # A held event in the last week that is not on the hour, with "now" one millisecond
        # short of 24 hours after it: in the rolling window, outside the hourly buckets.
        stamp = next(ts for ts in reversed(elastic._stamps)
                     if ts <= real_now - 2 * 86_400_000 and ts % HOUR_MS)
        now_ms = stamp + 86_400_000 - 1
        fixed = datetime.fromtimestamp(now_ms / 1000, tz=timezone.utc)
        monkeypatch.setattr(source_insights, "now_utc", lambda: fixed)
        source_insights.reset_caches()
        expected = sum(1 for ts in elastic._stamps if now_ms - 86_400_000 <= ts <= now_ms)
        rows = client.portal.call(source_insights.enrich_demo_health_rows, state, [{"source_id": "demo-elastic"}])
        assert rows[0]["events_24h"] == expected
        assert sum(rows[0]["volume_24h"]) < expected
        body = client.get("/api/sources/demo-elastic/insights").json()
        assert body["volume"]["total_24h"] == expected
    finally:
        client.post("/api/demo/disable")


def test_demo_push_24_hours_counts_held_events_when_counters_hold_the_source(client) -> None:
    """Review DEMO-14: once the Demo stack's counters hold a Demo push source, its Events
    in 24 hours still counts the events its simulator holds over the rolling 24 hours
    (the rows Logs reads), on the health row, the source page and its test's R6 alike."""
    assert client.post("/api/demo/enable", json={"mode": "seeded"}).status_code in (200, 202)
    try:
        state = client.app.state.tlsoc
        sid = "demo-splunk"
        now_hour = to_millis(now_utc()) // HOUR_MS
        # The Demo counters hold the source with many more ingests than it holds.
        sub = {"ingested": {"low": 500}}
        doc = {"buckets": {str(now_hour - back): {"ingested": {"low": 500}, "by_source": {sid: sub}}
                           for back in range(3)},
               "since": (now_utc() - timedelta(days=10)).isoformat()}
        client.portal.call(state._demo.kv.put, NOISE_NS, NOISE_KEY, doc)
        source_insights.reset_caches()
        now_ms = to_millis(now_utc())
        stamps = source_insights._demo_push_stamps(state, sid)
        assert stamps
        expected = sum(1 for ts in stamps if now_ms - 86_400_000 <= ts <= now_ms)
        assert expected != 1_500
        row = next(r for r in client.get("/api/sources/health").json()["sources"] if r["source_id"] == sid)
        assert row["events_24h"] == expected
        # Round 19 leftover L8: the bars come from the same held series as the total, never
        # the counters' 1,500, so the sparkline and the figure beside it agree.
        held = source_insights.demo_push_hourly(state, sid, to_millis(now_utc()))
        assert held is not None and sum(held[-3:]) != 1_500
        assert row["volume_24h"] == held[-24:]
        assert sum(row["volume_24h"]) <= row["events_24h"]
        body = client.get(f"/api/sources/{sid}/insights").json()
        assert body["volume"]["total_24h"] == expected
        assert [b["count"] for b in body["volume"]["buckets"]] == held
        r6 = next(c for c in client.post("/api/sources/test", json={
            "group": "receiver", "source_id": sid}).json()["checks"] if c["id"] == "R6")
        assert r6["evidence"]["events_24h"] == expected
    finally:
        client.post("/api/demo/disable")


def test_case_figures_count_one_window(earlier_heap_frozen, client) -> None:
    """SRC-X11: the per-day bars, the total, the open count and the verdicts count the
    same seven whole days, so they add up."""
    assert client.post("/api/demo/enable", json={"mode": "seeded"}).status_code in (200, 202)
    try:
        source_insights.reset_caches()
        for sid in ("demo-splunk", "demo-qradar", "demo-wazuh", "demo-entra-id", "demo-syslog"):
            cases = client.get(f"/api/sources/{sid}/insights").json()["cases"]
            assert len(cases["per_day"]) == 7
            assert sum(d["count"] for d in cases["per_day"]) == cases["opened_7d"]
            assert sum(cases["by_verdict"].values()) == cases["opened_7d"], (sid, cases)
            # Open cases is the stock now (review DEMO-10): at least the seven days' open cohort.
            assert cases["open_now"] >= sum(d["open_now"] for d in cases["per_day"])
            assert cases["event_activity_open"] == 0, (sid, cases)
        # Round 19 integration (SRC 4.11, R-EVR-2 wired): the Demo Elasticsearch source holds the
        # three seeded Event activity cases; they are open, counted apart and split by origin.
        cases = client.get("/api/sources/demo-elastic/insights").json()["cases"]
        assert cases["event_activity_open"] == 3 and cases["by_origin"].get("event") == 3, cases
        assert cases["open_now"] >= cases["event_activity_open"]
    finally:
        client.post("/api/demo/disable")


def test_open_cases_count_every_open_case_whenever_it_was_opened(client) -> None:
    """Round 19 review DEMO-10: Open cases is the window-exempt stock, so a case opened
    ten days ago and still open counts, as does its event activity waiting; the per-day
    bars keep the seven days' cohort."""
    from app.constants import CaseStatus, EntityType, SourceSurface, Verdict
    from app.engine.events_routing import NO_SIGNAL_REASON
    from app.models import Case, Entity

    state = client.app.state.tlsoc
    now = now_utc()

    def case(cid: str, days_ago: float, **kw: Any) -> Case:
        base: dict[str, Any] = dict(
            case_id=cid, cluster_signature=f"sig-{cid}", source_surface=SourceSurface.AUTOMATED_SCAN,
            entity=Entity(type=EntityType.IP, value="10.0.0.9"), status=CaseStatus.OPEN, source_id="s1",
            created_at=(now - timedelta(days=days_ago)).isoformat())
        base.update(kw)
        return Case(**base)

    corpus = [
        case("old-open", 10),
        case("old-waiting", 12, origin_role="event", awaiting_reason=NO_SIGNAL_REASON),
        case("old-closed", 11, status=CaseStatus.CLOSED, verdict=Verdict.FALSE_POSITIVE),
        case("new-open", 0.1),
        case("new-waiting", 0.2, origin_role="event", awaiting_reason=NO_SIGNAL_REASON),
        case("new-closed", 0.3, status=CaseStatus.CLOSED, verdict=Verdict.FALSE_POSITIVE),
        case("other-source", 10, source_id="s2"),
    ]

    async def seed() -> None:
        for c in corpus:
            await state.cases.save(c)

    client.portal.call(seed)
    source_insights.reset_caches()
    cases = client.get("/api/sources/s1/insights").json()["cases"]
    assert cases["opened_7d"] == 3
    assert sum(d["open_now"] for d in cases["per_day"]) == 2
    assert cases["open_now"] == 4, cases
    assert cases["event_activity_open"] == 2, cases


def test_deleting_a_source_clears_only_its_own_counters(client) -> None:
    """Round 19 integration (SRC S19, R-EVR-1 wired): deleting a source drops its per-source
    sub-blocks through the counter store's ``clear_source``; another source's history and the
    pooled totals stay."""
    assert client.post("/api/sources", json={"id": "s2", "source_type": "elasticsearch",
                                             "config": {"data_view_pattern": "y-*"}}).status_code == 200
    state = client.app.state.tlsoc
    hour = str(to_millis(now_utc()) // HOUR_MS)
    doc = {"buckets": {hour: {"ingested": {"low": 7}, "by_source": {
        "s1": {"ingested": {"low": 3}, "events_ingested_total": 3},
        "s2": {"ingested": {"low": 4}, "events_ingested_total": 1}}}},
        "since": (now_utc() - timedelta(days=10)).isoformat()}
    client.portal.call(state.kv.put, NOISE_NS, NOISE_KEY, doc)
    assert client.delete("/api/sources/s1").status_code == 200
    after = client.portal.call(state.kv.get, NOISE_NS, NOISE_KEY)
    bucket = after["buckets"][hour]
    assert set(bucket["by_source"]) == {"s2"} and bucket["ingested"] == {"low": 7}

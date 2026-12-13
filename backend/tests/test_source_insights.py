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
        health = client.get("/api/sources/health").json()["sources"]
        row = next(r for r in health if r["source_id"] == "demo-elastic")
        assert row["volume_unit"] == "held" and len(row["volume_24h"]) == 24
    finally:
        client.post("/api/demo/disable")

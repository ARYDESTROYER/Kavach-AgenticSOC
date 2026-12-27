"""Round 21 (FIX-D5, FIX-D6, FIX-D7): each feed row of ``GET /api/sources/{id}/insights``
carries its last held-back count (``held_back``) and how far its stored read position is ahead
of now (``cursor_ahead_seconds``). Both are additive and ``null`` when there is nothing to say;
Demo rows always read ``null`` (the Demo connector never counts and never polls)."""

from __future__ import annotations

from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app.config import Secrets
from app.connectors import future_dated
from app.engine import source_insights
from app.models import Cursor
from app.utils import now_utc, to_millis
from tests.test_source_test_route import _build_app

HOUR_MS = 3_600_000


@pytest.fixture
def client():
    source_insights.reset_caches()
    secrets = Secrets(anthropic_api_key=None, openai_api_key=None)
    with TestClient(_build_app(secrets)) as c:
        assert c.post("/api/sources", json={"id": "s1", "source_type": "elasticsearch", "config": {
            "data_view_pattern": "x-*",
            "index_patterns": [{"pattern": "x-alerts*", "role": "alerts"},
                               {"pattern": "x-events*", "role": "events"},
                               {"pattern": "x-noise*", "role": "ignore"}],
        }}).status_code == 200
        yield c
    source_insights.reset_caches()


def _rows(client: TestClient) -> dict[str, dict]:
    source_insights.reset_caches()
    body = client.get("/api/sources/s1/insights").json()
    return {row["pattern"]: row for row in body["feeds"]}


def test_feeds_carry_the_held_back_reading(client) -> None:
    now = to_millis(now_utc())
    rows = _rows(client)
    alerts_id = rows["x-alerts*"]["feed_id"]
    future_dated.record("s1", alerts_id, future_dated.FutureReading(
        count=1_204, at_least=True, latest_ms=now + 3 * HOUR_MS, checked_at_ms=now))
    held = _rows(client)["x-alerts*"]["held_back"]
    assert held["count"] == 1_204 and held["at_least"] is True
    assert datetime.fromisoformat(held["latest_at"]).timestamp() * 1000 == pytest.approx(now + 3 * HOUR_MS, abs=1)
    assert datetime.fromisoformat(held["checked_at"]).timestamp() * 1000 == pytest.approx(now, abs=1)


def test_a_feed_never_counted_reads_null(client) -> None:
    rows = _rows(client)
    assert rows["x-events*"]["held_back"] is None
    assert rows["x-events*"]["cursor_ahead_seconds"] is None
    # An IGNORE row is never polled, so it never has a reading.
    future_dated.record("s1", rows["x-noise*"]["feed_id"], future_dated.FutureReading(
        count=3, at_least=False, latest_ms=None, checked_at_ms=0))
    assert _rows(client)["x-noise*"]["held_back"] is None


def test_a_cursor_ahead_of_now_is_reported(client) -> None:
    state = client.app.state.tlsoc
    rows = _rows(client)
    now = to_millis(now_utc())
    events_key = rows["x-events*"]["cursor_key"]
    alerts_key = rows["x-alerts*"]["cursor_key"]
    client.portal.call(state.cursor_store.save_keyed, events_key, Cursor(timestamp_millis=now + 2 * HOUR_MS))
    client.portal.call(state.cursor_store.save_keyed, alerts_key, Cursor(timestamp_millis=now + 30_000))
    rows = _rows(client)
    assert 2 * 3600 - 60 <= rows["x-events*"]["cursor_ahead_seconds"] <= 2 * 3600
    # Within a minute of now is ordinary drift: not reported.
    assert rows["x-alerts*"]["cursor_ahead_seconds"] is None


def test_demo_feed_rows_carry_null(client) -> None:
    assert client.post("/api/demo/enable", json={"mode": "seeded"}).status_code in (200, 202)
    try:
        source_insights.reset_caches()
        body = client.get("/api/sources/demo-elastic/insights").json()
        assert body["feeds"]
        for row in body["feeds"]:
            assert row["held_back"] is None and row["cursor_ahead_seconds"] is None
    finally:
        client.post("/api/demo/disable")

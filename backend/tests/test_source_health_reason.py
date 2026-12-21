"""Round 19 SRC (sources SPEC 4.8, 4.11, S18, S20): the health rows' additions.

The classifier kind and reason of a failed poll; the error redacted (a userinfo URL);
``secret_lost`` with the ``credential_lost`` finding; the ``window_truncated`` and
Events-role findings; the coverage fields; no KV read after the first call.
"""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import Secrets
from app.engine import source_insights
from app.engine.source_insights import poll_error_fields
from app.models_sources import SourceTestCheckStored, SourceTestReport
from tests.test_source_test_route import _build_app


@pytest.fixture
def client():
    source_insights.reset_caches()
    secrets = Secrets(anthropic_api_key=None, openai_api_key=None)
    with TestClient(_build_app(secrets)) as c:
        yield c
    source_insights.reset_caches()


def test_poll_error_fields_redact_and_classify() -> None:
    out = poll_error_fields("ConnectionError: https://admin:hunter2@es.corp:9200 Connection refused",
                            "elasticsearch")
    assert "hunter2" not in out["last_poll_error"] and "admin:" not in out["last_poll_error"]
    assert out["poll_error_kind"] == "refused"
    assert out["status_reason"] == "The server refused the connection."
    assert len(poll_error_fields("x" * 2000, "elasticsearch")["last_poll_error"]) == 500
    assert poll_error_fields(None, "elasticsearch") == {"last_poll_error": None, "poll_error_kind": None,
                                                        "status_reason": None}


def _snap(state: Any, sid: str, **snap: Any) -> None:
    child = next((p for p in [state.poller._primary, *state.poller._children]
                  if getattr(p._source, "connector_id", None) == sid), None)
    assert child is not None
    child._last_tick = {"ts": "2026-12-13T00:00:00+00:00", "events_per_min": 0.0, **snap}


def test_health_findings(client) -> None:
    state = client.app.state.tlsoc
    assert client.post("/api/sources", json={"id": "s1", "source_type": "elasticsearch", "is_primary": True,
                                             "config": {"data_view_pattern": "x-*"}}).status_code == 200
    _snap(state, "s1", ok=False, error="poll failed: https://u:secretpw@h:9200 Name or service not known",
          stats={"window_truncated": True})
    rows = client.get("/api/sources/health").json()["sources"]
    row = next(r for r in rows if r["source_id"] == "s1")
    assert "secretpw" not in str(row)
    assert row["poll_error_kind"] == "dns" and row["status_reason"] == "The host name could not be resolved."
    codes = {f["code"] for f in row["findings"]}
    assert {"poll_failed", "window_truncated"} <= codes
    truncated = next(f for f in row["findings"] if f["code"] == "window_truncated")
    assert truncated["level"] == "warning"
    for key in ("secret_lost", "key_posture", "last_test", "config_hash", "receiver", "events_24h", "volume_24h"):
        assert key in row
    assert len(row["volume_24h"]) == 24


def test_secret_lost_and_events_role_finding(client) -> None:
    state = client.app.state.tlsoc
    assert client.post("/api/sources", json={"id": "s2", "source_type": "elasticsearch",
                                             "config": {"data_view_pattern": "x-*"}}).status_code == 200
    # The name persisted, the value is gone (a restart).
    from app.stores.source_tests import source_test_store_for

    async def lose_and_report() -> None:
        prefs = state.prefs.model_copy(deep=True)
        prefs.sources = [s.model_copy(update={"configured_secrets": ["es_api_key"]}) for s in prefs.sources]
        await state.update_prefs(prefs)
        report = SourceTestReport(
            source_id="s2", run_id="c" * 32, actor="a", started_at="x", finished_at="y",
            source_type="elasticsearch", endpoint=None, config_hash="0" * 16, complete=True, overall="warnings",
            counts={"warn": 1}, checks=[SourceTestCheckStored(
                id="C14", group="data", title="Alerts versus events", status="warn",
                summary="This feed's role is Events, but 70% of its documents are alerts. "
                        "Set the role to Alerts to investigate every alert.")])
        await source_test_store_for(state.kv).put_report("s2", report)

    client.portal.call(lose_and_report)
    row = next(r for r in client.get("/api/sources/health").json()["sources"] if r["source_id"] == "s2")
    assert row["secret_lost"] == ["es_api_key"]
    assert {"level": "error", "code": "credential_lost",
            "sentence": "Its key was lost when the backend restarted. Enter it again."} in row["findings"]
    assert any(f["code"] == "events_role_alerts" and f["level"] == "warning" for f in row["findings"])
    assert row["last_test"]["overall"] == "warnings" and row["last_test"]["stale"] is True


def test_coverage_fields_and_cached_reads(client, monkeypatch) -> None:
    state = client.app.state.tlsoc
    assert client.post("/api/sources", json={"id": "s3", "source_type": "elasticsearch",
                                             "config": {"data_view_pattern": "x-*"}}).status_code == 200
    cov = client.get("/api/sources/coverage").json()
    assert cov["cases_opened_24h"] == cov["alerts_triaged_24h"] and "events_24h" in cov
    calls = {"n": 0}
    original = state.kv.get

    async def counting(ns: str, key: str) -> Any:
        if ns == "noise_counters":
            calls["n"] += 1
        return await original(ns, key)

    monkeypatch.setattr(state.kv, "get", counting)
    source_insights.reset_caches()
    client.get("/api/sources/health")
    client.get("/api/sources/health")
    assert calls["n"] == 1

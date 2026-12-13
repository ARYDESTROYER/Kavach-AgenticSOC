"""Round 19 SRC (sources SPEC 4.6): one atomic save.

``POST /api/sources`` takes ``secrets`` (write-only: names recorded on the source, values
to the in-memory tier only after the audited write, never echoed) and
``expected_updated_at`` (``409 source_changed`` when someone saved since).
"""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.config import Secrets
from tests.test_source_test_route import _build_app


def _client() -> TestClient:
    secrets = Secrets(anthropic_api_key=None, openai_api_key=None)
    return TestClient(_build_app(secrets))


def test_secrets_names_values_and_no_echo() -> None:
    with _client() as client:
        r = client.post("/api/sources", json={"id": "wh", "source_type": "webhook",
                                              "config": {"auth_mode": "bearer"},
                                              "secrets": {"token": "TOKEN-VALUE"}})
        assert r.status_code == 200, r.text
        assert "TOKEN-VALUE" not in r.text
        src = next(s for s in r.json()["sources"] if s["id"] == "wh")
        assert src["configured_secrets"] == ["token"]
        state = client.app.state.tlsoc
        assert state.secrets.source_secrets("wh") == {"token": "TOKEN-VALUE"}
        stored = state.prefs.source_by_id("wh")
        assert "TOKEN-VALUE" not in stored.model_dump_json()
        # Clearing one name removes it; others are kept.
        r2 = client.post("/api/sources", json={"id": "wh", "source_type": "webhook",
                                               "config": {"auth_mode": "none"}, "secrets": {"token": None}})
        assert next(s for s in r2.json()["sources"] if s["id"] == "wh")["configured_secrets"] == []
        assert state.secrets.source_secrets("wh") == {}

        async def read() -> list[dict]:
            return await state.control_audit.records(limit=50)

        rows = [x for x in client.portal.call(read) if str(x.get("action", "")).startswith("source.")]
        assert rows and all("TOKEN-VALUE" not in str(x) for x in rows)


def test_expected_updated_at_conflict() -> None:
    with _client() as client:
        first = client.post("/api/sources", json={"id": "wh", "source_type": "webhook", "config": {}})
        stamp = next(s for s in first.json()["sources"] if s["id"] == "wh")["updated_at"]
        ok = client.post("/api/sources", json={"id": "wh", "source_type": "webhook", "config": {"path": "a"},
                                               "expected_updated_at": stamp})
        assert ok.status_code == 200
        stale = client.post("/api/sources", json={"id": "wh", "source_type": "webhook", "config": {"path": "b"},
                                                  "expected_updated_at": stamp})
        assert stale.status_code == 409
        detail = stale.json()["detail"]
        assert detail["code"] == "source_changed"
        assert detail["message"] == ("Someone changed this source after you opened it. "
                                     "Reload it to see their changes.")
        assert detail["updated_at"] != stamp

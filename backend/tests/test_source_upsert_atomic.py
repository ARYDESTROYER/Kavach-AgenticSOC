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


def _source_rows(client: TestClient) -> list[dict]:
    state = client.app.state.tlsoc

    async def read() -> list[dict]:
        return await state.control_audit.records(limit=100)

    return [x for x in client.portal.call(read) if str(x.get("action", "")).startswith("source.")]


def test_rotated_secret_is_recorded_by_name_only() -> None:
    """SRC-C2: a key rotated through the atomic save leaves the document unchanged, so the
    row records the secret NAME in its changes and summary, never the value (#2)."""
    with _client() as client:
        assert client.post("/api/sources", json={"id": "wh", "source_type": "webhook",
                                                 "config": {"auth_mode": "bearer"},
                                                 "secrets": {"token": "OLD-VALUE"}}).status_code == 200
        r = client.post("/api/sources", json={"id": "wh", "source_type": "webhook",
                                              "config": {"auth_mode": "bearer"},
                                              "secrets": {"token": "NEW-VALUE"}})
        assert r.status_code == 200, r.text
        rows = [x for x in _source_rows(client) if x.get("action") == "source.updated"]
        assert rows, "the rotation wrote no source.updated row"
        row = rows[0]
        fields = [c.get("field") for c in row.get("changes") or []]
        assert "sources[wh].secrets.token" in fields
        assert "token set" in str(row.get("result_summary"))
        assert all("OLD-VALUE" not in str(x) and "NEW-VALUE" not in str(x) for x in _source_rows(client))
        assert client.app.state.tlsoc.secrets.source_secrets("wh") == {"token": "NEW-VALUE"}


def _resolve_saved(client: TestClient, source_id: str):
    from app.es.source_connection import resolve_source_connection

    state = client.app.state.tlsoc
    src = state.prefs.source_by_id(source_id)
    return resolve_source_connection(deployment=state.secrets, saved=src,
                                     saved_secrets=state.secrets.source_secrets(source_id))


def test_saved_key_never_follows_a_changed_address() -> None:
    """SRC-C1 (S17, #1): saving a new address without the key for it is refused and
    nothing is written, so no reader can send the saved key to the new address. A new
    key, or an explicit clear, saves."""
    from app.engine import source_test as st

    seen: list[tuple[str, str | None]] = []

    def factory(secrets):  # every client the test route would build
        seen.append((secrets.es_url, secrets.es_api_key))
        raise RuntimeError("no network in this test")

    original = st.CLIENT_FACTORY
    st.CLIENT_FACTORY = factory
    try:
        with _client() as client:
            first = client.post("/api/sources", json={
                "id": "corp", "source_type": "elasticsearch",
                "config": {"es_url": "https://siem.corp.example:9200", "data_view_pattern": "logs-*"},
                "secrets": {"es_api_key": "SAVED-SECRET-KEY"}})
            assert first.status_code == 200, first.text
            moved = client.post("/api/sources", json={
                "id": "corp", "source_type": "elasticsearch",
                "config": {"es_url": "https://attacker.example:9200", "data_view_pattern": "logs-*"}})
            assert moved.status_code == 422, moved.text
            detail = moved.json()["detail"]
            assert detail["code"] == "source_key_required"
            assert detail["message"] == ("Enter the API key (read-only) for this address. "
                                         "A saved key is never sent to a new address.")
            state = client.app.state.tlsoc
            assert state.prefs.source_by_id("corp").config["es_url"] == "https://siem.corp.example:9200"
            conn = _resolve_saved(client, "corp")
            assert conn.endpoint == "https://siem.corp.example:9200"
            # The saved Test, the poller and browse read the stored source: the key only
            # ever went to its own address.
            seen.clear()
            client.post("/api/sources/test", json={"group": "identity", "source_id": "corp"})
            assert all(url.startswith("https://siem.corp.example") for url, _key in seen if url)
            assert ("https://attacker.example:9200", "SAVED-SECRET-KEY") not in seen
            # A blank address (the deployment's) is a new address too.
            blank = client.post("/api/sources", json={
                "id": "corp", "source_type": "elasticsearch",
                "config": {"es_url": "", "data_view_pattern": "logs-*"}})
            assert blank.status_code == 422
            # The same address with another port spelling is not a change.
            same = client.post("/api/sources", json={
                "id": "corp", "source_type": "elasticsearch",
                "config": {"es_url": "https://SIEM.corp.example:9200/", "data_view_pattern": "logs-*"}})
            assert same.status_code == 200, same.text
            # Clearing the saved key in the same save is allowed: nothing is sent then.
            cleared = client.post("/api/sources", json={
                "id": "corp", "source_type": "elasticsearch",
                "config": {"es_url": "https://attacker.example:9200", "data_view_pattern": "logs-*"},
                "secrets": {"es_api_key": None}})
            assert cleared.status_code == 200, cleared.text
            conn = _resolve_saved(client, "corp")
            assert conn.overrides.get("es_api_key") is None
            assert conn.problem is not None and conn.problem[0] == "credential_missing"
            assert "es_api_key" not in state.prefs.source_by_id("corp").configured_secrets
            # A new key for a new address saves, bound to that address.
            rekeyed = client.post("/api/sources", json={
                "id": "corp", "source_type": "elasticsearch",
                "config": {"es_url": "https://other.example:9200", "data_view_pattern": "logs-*"},
                "secrets": {"es_api_key": "NEW-KEY"}})
            assert rekeyed.status_code == 200, rekeyed.text
            assert _resolve_saved(client, "corp").overrides.get("es_api_key") == "NEW-KEY"
    finally:
        st.CLIENT_FACTORY = original


def test_settings_write_cannot_move_a_keyed_source() -> None:
    """SRC-C1: PUT /api/settings cannot carry a key, so it cannot move a keyed source."""
    with _client() as client:
        assert client.post("/api/sources", json={
            "id": "corp", "source_type": "elasticsearch",
            "config": {"es_url": "https://siem.corp.example:9200", "data_view_pattern": "logs-*"},
            "secrets": {"es_api_key": "SAVED-SECRET-KEY"}}).status_code == 200
        state = client.app.state.tlsoc
        sources = [s.model_dump(mode="json") for s in state.prefs.sources]
        for s in sources:
            if s["id"] == "corp":
                s["config"]["es_url"] = "https://attacker.example:9200"
        r = client.put("/api/settings", json={"sources": sources})
        assert r.status_code == 422, r.text
        assert r.json()["detail"]["code"] == "source_key_required"
        assert state.prefs.source_by_id("corp").config["es_url"] == "https://siem.corp.example:9200"


def test_a_url_read_two_ways_never_carries_the_deployment_key() -> None:
    """SEC-1 (S17, #1): ``https://attacker.example\\@elasticsearch:9200`` is the
    deployment's address to ``urlsplit`` but ``attacker.example`` to the driver. No test,
    key check or saved read ever builds a client for it, so no key goes there."""
    from elastic_transport.client_utils import url_to_node_config

    from app.engine import source_test as st
    from app.es.client import UnbuildableLogClient

    seen: list[tuple[str, str | None]] = []

    def factory(secrets):
        seen.append((url_to_node_config(secrets.es_url).host, secrets.es_api_key))
        raise RuntimeError("no network in this test")

    original = st.CLIENT_FACTORY
    st.CLIENT_FACTORY = factory
    try:
        with _client() as client:
            state = client.app.state.tlsoc
            state.secrets.es_url = "https://elasticsearch:9200"
            state.secrets.es_api_key = "DEPLOYMENT-KEY"
            url = "https://attacker.example\\@elasticsearch:9200"
            client.post("/api/sources/test", json={
                "group": "connection", "source_type": "elasticsearch",
                "config": {"es_url": url, "data_view_pattern": "x-*"}, "secrets": {}})
            client.post("/api/sources", json={
                "id": "evil", "source_type": "elasticsearch",
                "config": {"es_url": url, "data_view_pattern": "x-*"}})
            src = state.prefs.source_by_id("evil")
            if src is not None:
                conn = _resolve_saved(client, "evil")
                assert conn.problem is not None and conn.problem[0] == "settings_unusable"
                built, owned = state.es_client_for_source(src)
                assert isinstance(built, UnbuildableLogClient) and owned
            assert all(host != "attacker.example" for host, _key in seen), seen
            assert ("attacker.example", "DEPLOYMENT-KEY") not in seen
    finally:
        st.CLIENT_FACTORY = original

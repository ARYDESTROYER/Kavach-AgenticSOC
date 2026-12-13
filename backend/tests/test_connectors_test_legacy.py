"""Round 19 SRC (sources SPEC 4.1, S5 to S7, S9, S15): the legacy one-shot test.

``POST /api/connectors/test`` keeps its response shape (OpenAPI deprecated) but counts
events (``track_total_hits: 10000``), never prints "ingesting successfully" for zero,
reads cluster monitor from the read-only client, classifies failures without naming
the deployment's variable, resolves the connection through the one resolver (a blank
URL on a draft fails with no call) and writes one ``source.tested`` row (group
``legacy``), the empty-body branch included.
"""

from __future__ import annotations

from typing import Any

from app.config import Preferences
from app.connectors.elastic import ElasticConnector
from app.es.fake import FakeHTTPError, InMemoryESClient
from app.utils import now_utc


class _Recording(InMemoryESClient):
    def __init__(self) -> None:
        super().__init__()
        self.bodies: list[dict[str, Any]] = []

    async def search_logs(self, index: str, body: dict[str, Any]) -> dict[str, Any]:
        self.bodies.append(body)
        return await super().search_logs(index, body)


async def test_counts_and_sentences() -> None:
    es = _Recording()
    for i in range(3):
        es.add_log("logs-1", {"@timestamp": now_utc().isoformat(), "n": i})
    conn = ElasticConnector(es, config={"data_view_pattern": "logs-*"})
    r = await conn.test_connection(Preferences())
    assert es.bodies[0]["track_total_hits"] == 10_000
    assert r.ok and r.message == "Read access verified: 3 events readable in 'logs-*'."
    assert r.mode == "read_only" and r.cluster_monitor is False
    empty = await ElasticConnector(InMemoryESClient(), config={"data_view_pattern": "none-*"}).test_connection(Preferences())
    assert empty.ok and empty.message == "Read access verified, but 'none-*' holds no events."
    assert "ingesting" not in empty.message


async def test_at_least_and_monitor() -> None:
    es = InMemoryESClient()
    es.log_cluster_monitor = True
    for i in range(10_005):
        es.docs.setdefault("big-1", {})[f"d{i}"] = {"@timestamp": "2026-12-12T00:00:00Z"}
    r = await ElasticConnector(es, config={"data_view_pattern": "big-*"}).test_connection(Preferences())
    assert r.message == "Read access verified: at least 10,000 events readable in 'big-*'."
    assert r.mode == "full" and r.cluster_monitor is True


async def test_failures_are_classified() -> None:
    es = InMemoryESClient()
    es.log_errors = {"search": RuntimeError("Read-only ES API key (ES_API_KEY) is not configured")}
    r = await ElasticConnector(es, config={"data_view_pattern": "x"}).test_connection(Preferences())
    assert not r.ok and r.message == "No key is saved for this address."
    assert "ES_API_KEY" not in r.message and r.detail["error_kind"] == "credential_missing"
    es.log_errors = {"search": FakeHTTPError(401, "unable to authenticate")}
    r401 = await ElasticConnector(es, config={"data_view_pattern": "x"}).test_connection(Preferences())
    assert r401.message == "The key was rejected (HTTP 401)."


def _tested_rows(client) -> list[dict[str, Any]]:
    state = client.app.state.tlsoc

    async def read() -> list[dict[str, Any]]:
        return await state.audit.records(limit=200)

    return [r for r in client.portal.call(read) if r.get("action") == "source.tested"]


def test_route_rows_and_blank_url(client) -> None:
    empty = client.post("/api/connectors/test", json={})
    assert empty.status_code == 200
    rows = _tested_rows(client)
    assert len(rows) == 1 and rows[0]["tool_input"]["group"] == "legacy"
    draft = client.post("/api/connectors/test", json={
        "source_type": "elasticsearch", "config": {"data_view_pattern": "x-*"},
        "secrets": {"es_api_key": "request-only-key"}})
    assert draft.status_code == 200
    assert draft.json()["ok"] is False and draft.json()["message"] == "No Elasticsearch URL is set."
    rows = _tested_rows(client)
    assert len(rows) == 2 and rows[-1]["source_id"] is None
    assert "request-only-key" not in str(rows[-1])


def test_saved_key_never_reaches_a_changed_address(client, monkeypatch) -> None:
    state = client.app.state.tlsoc
    assert client.post("/api/sources", json={
        "id": "corp", "source_type": "elasticsearch",
        "config": {"es_url": "https://es.corp:9200", "data_view_pattern": "x-*"}}).status_code == 200
    state.secrets.set_source_secret("corp", "es_api_key", "SAVED")
    seen: list[Any] = []

    def client_for_source(src):  # noqa: ANN001
        seen.append(src)
        return InMemoryESClient(), False

    monkeypatch.setattr(state, "es_client_for_source", client_for_source)
    r = client.post("/api/connectors/test", json={"source_id": "corp",
                                                  "config": {"es_url": "https://attacker.example:9200"}})
    assert r.json()["ok"] is False
    assert r.json()["message"] == ("Enter the API key (read-only) for this address. "
                                   "A saved key is never sent to a new address.")
    assert seen == []  # no client was built, no request carried the saved key


def _capture_clients(monkeypatch) -> list[tuple[str, str | None]]:
    """Record every Elasticsearch client the app builds, whichever seam builds it."""
    import app.es.client as esc

    seen: list[tuple[str, str | None]] = []

    class Capture(InMemoryESClient):
        def __init__(self, secrets: Any) -> None:
            super().__init__()
            seen.append((secrets.es_url, secrets.es_api_key))

    monkeypatch.setattr(esc, "RealESClient", Capture)
    return seen


def test_a_draft_key_never_brings_the_saved_key_to_its_address(client, monkeypatch) -> None:
    """SEC-2 (S17, #1): the route builds its client from the connection it resolved, so
    a draft that keeps the saved source's id and names a new address is read with the
    draft's key only, never the saved one; a rotated key on the same address is read
    with the new key."""
    state = client.app.state.tlsoc
    assert client.post("/api/sources", json={
        "id": "corp", "source_type": "elasticsearch",
        "config": {"es_url": "https://es.corp:9200", "data_view_pattern": "x-*"}}).status_code == 200
    state.secrets.set_source_secret("corp", "es_api_key", "SAVED-K1")
    seen = _capture_clients(monkeypatch)
    moved = client.post("/api/connectors/test", json={
        "source_id": "corp", "config": {"es_url": "https://attacker.example:9200"},
        "secrets": {"es_api_key": "DRAFT-KEY"}})
    assert moved.status_code == 200, moved.text
    assert seen == [("https://attacker.example:9200", "DRAFT-KEY")]
    assert all(key != "SAVED-K1" for url, key in seen if "attacker" in url)
    seen.clear()
    rotated = client.post("/api/connectors/test", json={"source_id": "corp", "secrets": {"es_api_key": "K2"}})
    assert rotated.status_code == 200, rotated.text
    assert seen == [("https://es.corp:9200", "K2")]
    seen.clear()
    saved = client.post("/api/connectors/test", json={"source_id": "corp"})
    assert saved.status_code == 200, saved.text
    assert seen == [("https://es.corp:9200", "SAVED-K1")]
    assert "SAVED-K1" not in moved.text + rotated.text + saved.text

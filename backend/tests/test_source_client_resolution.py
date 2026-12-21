"""Round 19 SRC (S3, S17, S20): a source whose connection is refused never reads the
shared cluster.

Before Round 19 ``state.es_client_for_source`` returned the shared deployment client
whenever a per-source client could not be built, and a source with its own URL and
no key sent the deployment's key there. Now such a source gets an
``UnbuildableLogClient``: the poller records Error with the fixed sentence, and browse,
the unified logs fan-out (chat's ``search_logs``) and case events answer that the
source is unavailable. None of them reads the shared in-memory cluster.
"""

from __future__ import annotations

from typing import Any

import pytest

from app.config import SourceInstance
from app.constants import SourceType
from app.es.client import SourceConnectionError, UnbuildableLogClient
from app.state import AppState
from app.utils import now_utc, to_millis
from tests.conftest import make_log_event

asyncio = pytest.mark.asyncio


async def _configure(state: AppState, src: SourceInstance) -> None:
    prefs = state.prefs.model_copy(deep=True)
    prefs.sources = [src]
    await state.update_prefs(prefs)
    state.rebuild_log_source()


def _foreign(sid: str = "foreign", **cfg: Any) -> SourceInstance:
    return SourceInstance(
        id=sid, source_type=SourceType.ELASTICSEARCH, display_name=sid, enabled=True,
        is_primary=True,
        config={"es_url": "https://other-cluster.example:9200", "data_view_pattern": "shared-*", **cfg})


def _seed_shared(state: AppState) -> None:
    # The shared (deployment) cluster holds events a misrouted read would return.
    base = to_millis(now_utc()) - 30_000
    for i in range(3):
        state.es.add_log("shared-logs", make_log_event(ip="10.7.0.1", ts_millis=base + i),
                         doc_id=f"shared-{i}")


@asyncio
async def test_unbuildable_client_refuses_every_read() -> None:
    client = UnbuildableLogClient("credential_missing", "No key is saved for this address.")
    with pytest.raises(SourceConnectionError) as info:
        await client.search_logs("x-*", {"size": 1})
    assert info.value.kind == "credential_missing"
    assert await client.ping() is False
    await client.close()


@asyncio
async def test_resolver_problem_gives_an_unbuildable_client(app_state: AppState) -> None:
    src = _foreign()
    client, owned = app_state.es_client_for_source(src)
    assert isinstance(client, UnbuildableLogClient) and owned
    assert client.kind == "credential_missing"
    # A lost key is lost, never the deployment's key instead (S20).
    lost = _foreign(es_url="")
    lost = lost.model_copy(update={"config": {"data_view_pattern": "shared-*"},
                                   "configured_secrets": ["es_api_key"]})
    client2, _ = app_state.es_client_for_source(lost)
    assert isinstance(client2, UnbuildableLogClient) and client2.kind == "credential_lost"
    # A source with no URL of its own keeps the shared client (rule 2).
    plain = SourceInstance(id="plain", source_type=SourceType.ELASTICSEARCH,
                           config={"data_view_pattern": "shared-*"})
    shared, owned_shared = app_state.es_client_for_source(plain)
    assert shared is app_state.es and owned_shared is False


@asyncio
async def test_build_error_never_falls_back_to_the_shared_cluster(app_state: AppState) -> None:
    app_state.secrets.set_source_secret("pem", "es_api_key", "K")
    bad_pem = SourceInstance(
        id="pem", source_type=SourceType.ELASTICSEARCH, configured_secrets=["es_api_key"],
        config={"es_url": "https://es.corp:9200", "es_ca_cert":
                "-----BEGIN CERTIFICATE-----\nnope\n-----END CERTIFICATE-----"})
    client, owned = app_state.es_client_for_source(bad_pem)
    assert isinstance(client, UnbuildableLogClient) and owned
    assert client.kind == "settings_unusable"
    assert client.sentence.startswith("The connection settings cannot be used: The CA certificate")


@asyncio
async def test_poller_reads_error_not_the_shared_cluster(app_state: AppState) -> None:
    _seed_shared(app_state)
    await _configure(app_state, _foreign())
    with pytest.raises(SourceConnectionError):
        await app_state.poller.poll_once(app_state.prefs)
    snap = app_state.poller.last_tick_by_source().get("foreign")
    assert snap is not None and snap["ok"] is False
    assert "No key is saved for this address." in (snap["error"] or "")


def test_browse_and_unified_logs_answer_unavailable(client) -> None:
    state = client.app.state.tlsoc
    _seed_shared(state)
    assert client.post("/api/sources", json={
        "id": "foreign", "source_type": "elasticsearch", "is_primary": True,
        "config": {"es_url": "https://other-cluster.example:9200",
                   "data_view_pattern": "shared-*"}}).status_code == 200
    browse = client.get("/api/sources/foreign/logs")
    assert browse.status_code == 502
    assert "No key is saved for this address." in browse.text
    assert "10.7.0.1" not in browse.text
    unified = client.get("/api/logs").json()
    statuses = {row.get("source_id"): row for row in unified.get("sources", [])}
    assert statuses["foreign"]["ok"] is False
    assert not unified.get("logs")

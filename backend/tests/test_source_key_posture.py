"""Round 19 SRC (D9, D38, sources SPEC 4.6, 7.3 #5): a key with more access than
Agentic SOC allows is refused at create, update and rotation (``422
source_key_too_powerful``, one ``source.key_refused`` row, no source row and no secret
left); "not permitted to check" saves with ``unknown``; a saved source with such a key
keeps polling and its health row reads Error; the refresher is single flight, honours
its TTL and starts from health, startup and every rebuild.
"""

from __future__ import annotations

import asyncio
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import Secrets
from app.engine import source_posture
from app.engine import source_test as st
from app.es.fake import FakeHTTPError, InMemoryESClient
from tests.test_source_test_route import _build_app

SECRET = "TOO-POWERFUL-KEY-VALUE"


@pytest.fixture
def client(monkeypatch):
    source_posture.reset()
    st.REGISTRY.clear()
    secrets = Secrets(anthropic_api_key=None, openai_api_key=None, es_url="https://elasticsearch:9200",
                      es_api_key="DEPLOY-KEY")
    with TestClient(_build_app(secrets)) as c:
        yield c
    source_posture.reset()


def _source_client(monkeypatch, **attrs: Any) -> InMemoryESClient:
    es = InMemoryESClient()
    for key, value in attrs.items():
        setattr(es, key, value)
    monkeypatch.setattr(st, "CLIENT_FACTORY", lambda _s: es)
    return es


def _rows(client: TestClient, action: str) -> list[dict[str, Any]]:
    state = client.app.state.tlsoc

    async def read() -> list[dict[str, Any]]:
        return await state.control_audit.records(limit=500)

    return [r for r in client.portal.call(read) if r.get("action") == action]


def test_create_with_a_write_capable_key_is_refused(client, monkeypatch) -> None:
    _source_client(monkeypatch, log_privileges={"cluster": set(), "index": {"read", "view_index_metadata", "write"}})
    r = client.post("/api/sources", json={"id": "corp", "source_type": "elasticsearch",
                                          "config": {"es_url": "https://es.corp:9200", "data_view_pattern": "x-*"},
                                          "secrets": {"es_api_key": SECRET}})
    assert r.status_code == 422, r.text
    detail = r.json()["detail"]
    assert detail["code"] == "source_key_too_powerful"
    assert detail["message"] == "This key has more access than Agentic SOC allows."
    assert detail["findings"] == ["This key can write to 'x-*' ('write')."]
    state = client.app.state.tlsoc
    assert state.prefs.source_by_id("corp") is None
    assert state.secrets.source_secrets("corp") == {}
    refused = _rows(client, "source.key_refused")
    assert len(refused) == 1 and refused[0]["outcome"] == "denied"
    assert refused[0]["tool_input"]["endpoint"] == "https://es.corp:9200"
    assert SECRET not in str(refused[0])
    assert not _rows(client, "source.created")


def test_superuser_credential_is_refused_on_the_deployment(client) -> None:
    state = client.app.state.tlsoc
    state.es.log_security_identity = {"username": "elastic", "roles": ["superuser"], "authentication_type": "realm"}
    r = client.post("/api/sources", json={"id": "dep", "source_type": "elasticsearch",
                                          "config": {"data_view_pattern": "x-*"}})
    assert r.status_code == 422
    detail = r.json()["detail"]
    assert detail["findings"] == ["This credential is the elastic superuser."]
    assert "TLSOC_ES_API_KEY" in detail["remediation"]


def test_update_and_rotation_refused_and_nothing_changes(client, monkeypatch) -> None:
    es = _source_client(monkeypatch)
    ok = client.post("/api/sources", json={"id": "corp", "source_type": "elasticsearch",
                                           "config": {"es_url": "https://es.corp:9200", "data_view_pattern": "x-*"},
                                           "secrets": {"es_api_key": "GOOD"}})
    assert ok.status_code == 200 and ok.json()["key_check"]["status"] == "ok"
    state = client.app.state.tlsoc
    before = state.prefs.source_by_id("corp").model_dump()
    es.log_privileges = {"cluster": {"manage_security"}, "index": {"read", "view_index_metadata"}}
    upd = client.post("/api/sources", json={"id": "corp", "source_type": "elasticsearch",
                                            "config": {"es_url": "https://es.corp:9200", "data_view_pattern": "x-*"},
                                            "secrets": {"es_api_key": SECRET}})
    assert upd.status_code == 422
    assert state.prefs.source_by_id("corp").model_dump() == before
    assert state.secrets.source_secrets("corp") == {"es_api_key": "GOOD"}
    rot = client.post("/api/sources/corp/secrets", json={"es_api_key": SECRET})
    assert rot.status_code == 422 and rot.json()["detail"]["code"] == "source_key_too_powerful"
    assert state.secrets.source_secrets("corp") == {"es_api_key": "GOOD"}
    assert len(_rows(client, "source.key_refused")) == 2


def test_not_permitted_to_check_saves_unknown(client, monkeypatch) -> None:
    _source_client(monkeypatch, log_errors={"has_privileges": FakeHTTPError(403, "no")})
    r = client.post("/api/sources", json={"id": "corp", "source_type": "elasticsearch",
                                          "config": {"es_url": "https://es.corp:9200", "data_view_pattern": "x-*"},
                                          "secrets": {"es_api_key": "K"}})
    assert r.status_code == 200 and r.json()["key_check"]["status"] == "unknown"
    # An unchanged connection is not checked again.
    again = client.post("/api/sources", json={"id": "corp", "source_type": "elasticsearch",
                                              "config": {"es_url": "https://es.corp:9200", "data_view_pattern": "y-*"}})
    assert again.status_code == 200 and again.json()["key_check"] is None


def test_saved_source_with_such_a_key_reads_error_and_refresher(client, monkeypatch) -> None:
    es = _source_client(monkeypatch)
    assert client.post("/api/sources", json={"id": "corp", "source_type": "elasticsearch",
                                              "config": {"es_url": "https://es.corp:9200",
                                                         "data_view_pattern": "x-*"},
                                              "secrets": {"es_api_key": "K"}}).status_code == 200
    state = client.app.state.tlsoc
    # The key later gains write access (granted outside Agentic SOC): the refresher sees it.
    es.log_privileges = {"cluster": set(), "index": {"read", "view_index_metadata", "delete"}}
    # Seven hours later the posture the save proved is due again.
    from datetime import timedelta

    from app.utils import now_utc

    key = (source_posture._stack(state), "corp")
    source_posture.POSTURE_CACHE[key] = source_posture.POSTURE_CACHE[key].model_copy(
        update={"checked_at": (now_utc() - timedelta(hours=7)).isoformat()})
    source_posture._SEEDED.add(key[0])
    monkeypatch.setattr(source_posture, "FORCE_REFRESH", True)

    async def run() -> None:
        first = source_posture.schedule(state)
        second = source_posture.schedule(state)
        assert first is second  # single flight
        await first

    client.portal.call(run)
    checked = _rows(client, "source.key_checked")
    assert len(checked) == 1 and checked[0]["actor"] == "source_posture"
    assert checked[0]["tool_input"]["posture"] == "too_powerful"
    rows = client.get("/api/sources/health").json()["sources"]
    row = next(r for r in rows if r["source_id"] == "corp")
    assert row["key_posture"]["status"] == "too_powerful"
    assert {"level": "error", "code": "key_too_powerful",
            "sentence": "Its key has more access than Agentic SOC allows."} in row["findings"]
    # TTL: a second pass within six hours checks nothing.
    client.portal.call(lambda: source_posture.schedule(state))
    client.portal.call(asyncio.sleep, 0.05)
    assert len(_rows(client, "source.key_checked")) == 1


def test_refresher_starts_only_on_a_served_backend(client) -> None:
    state = client.app.state.tlsoc
    assert source_posture.refresher_enabled(state) is False
    assert client.portal.call(lambda: _schedule_none(state)) is None


async def _schedule_none(state: Any) -> Any:
    return source_posture.schedule(state)

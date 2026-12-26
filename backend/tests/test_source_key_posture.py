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


# --------------------------------------------------------------------------- #
# The refresher across event loops (INT, Round 19 merged suite): a refresher left on
# another loop, or on a loop that has closed, never breaks reset() or schedule().
# --------------------------------------------------------------------------- #
class _Store:
    """Any store object: the refresher keys its bookkeeping by the store."""


def _bare_state() -> Any:
    from types import SimpleNamespace

    return SimpleNamespace(kv=_Store(), prefs=SimpleNamespace(sources=[]), demo_active=False)


async def _start(state: Any, delay_s: float) -> Any:
    task = source_posture.schedule(state, delay_s=delay_s)
    await asyncio.sleep(0)  # the task starts and waits on its delay
    return task


def test_reset_never_touches_a_closed_loop(monkeypatch) -> None:
    """``RuntimeError: Event loop is closed`` at setup in the merged suite: reset() cancelled
    a refresher whose loop had closed. Now it forgets it."""
    source_posture.reset()
    monkeypatch.setattr(source_posture, "FORCE_REFRESH", True)
    state = _bare_state()
    loop = asyncio.new_event_loop()
    task = loop.run_until_complete(_start(state, 3600))
    task._log_destroy_pending = False  # the loop closes under it on purpose
    loop.close()
    assert not task.done()
    source_posture.reset()
    assert source_posture._TASKS == {}


def test_schedule_on_a_new_loop_replaces_one_left_on_another(monkeypatch) -> None:
    """A refresher left by an earlier server on another loop is cancelled there and a new
    one runs on this loop (before, schedule() handed back the stale task)."""
    source_posture.reset()
    monkeypatch.setattr(source_posture, "FORCE_REFRESH", True)
    state = _bare_state()
    first, second = asyncio.new_event_loop(), asyncio.new_event_loop()
    try:
        old = first.run_until_complete(_start(state, 3600))

        async def again() -> Any:
            new = source_posture.schedule(state)
            assert new is not old and new.get_loop() is asyncio.get_running_loop()
            await asyncio.wait({new}, timeout=5)
            return new

        new = second.run_until_complete(again())
        assert new.done() and not new.cancelled()
        first.run_until_complete(asyncio.sleep(0))  # the old loop runs once: its task ends
        assert old.cancelled()
        assert source_posture._TASKS == {}  # a finished refresher is not kept
    finally:
        first.close()
        second.close()
        source_posture.reset()


def test_reset_cancels_a_refresher_running_on_another_thread(
    earlier_heap_frozen, monkeypatch,
) -> None:
    """The test client serves on its own thread's loop: reset() from the test's thread
    cancels through that loop's thread-safe queue, at once."""
    import threading

    source_posture.reset()
    monkeypatch.setattr(source_posture, "FORCE_REFRESH", True)
    state = _bare_state()
    loop = asyncio.new_event_loop()
    started = threading.Event()
    holder: dict[str, Any] = {}

    def serve() -> None:
        async def main() -> None:
            holder["task"] = source_posture.schedule(state, delay_s=3600)
            started.set()
            await asyncio.wait({holder["task"]}, timeout=30)

        loop.run_until_complete(main())

    thread = threading.Thread(target=serve, daemon=True)
    thread.start()
    try:
        assert started.wait(5)
        source_posture.reset()
        thread.join(5)
        assert not thread.is_alive() and holder["task"].cancelled()
    finally:
        thread.join(30)
        loop.close()


def test_shutdown_stops_the_refresher(monkeypatch) -> None:
    """A server's shutdown cancels its refresher before its loop closes ("Task was
    destroyed but it is pending" in the merged suite)."""
    source_posture.reset()
    monkeypatch.setattr(source_posture, "FORCE_REFRESH", True)
    with TestClient(_build_app(Secrets(anthropic_api_key=None, openai_api_key=None))) as c:
        state = c.app.state.tlsoc

        async def start() -> Any:
            return source_posture.schedule(state, delay_s=3600)

        task = c.portal.call(start)
        assert not task.done()
    assert task.cancelled()
    assert source_posture._TASKS == {}


def test_a_store_under_a_reused_id_inherits_nothing() -> None:
    """The bookkeeping is keyed by the store's id, which Python reuses once a store is
    gone: a new store under that id starts with no posture, attempt or seed mark."""
    import weakref

    from app.models_sources import SourceKeyPosture

    source_posture.reset()
    state = _bare_state()
    stack = id(state.kv)
    gone = _Store()
    source_posture._STORES[stack] = weakref.ref(gone)  # the id named another store
    source_posture.POSTURE_CACHE[(stack, "corp")] = SourceKeyPosture(
        status="too_powerful", reasons=["x"], sentence="Its key has more access than Agentic SOC allows.",
        checked_at="2026-12-13T00:00:00+00:00", via="test")
    source_posture._ATTEMPTED[(stack, "corp")] = 1.0
    source_posture._SEEDED.add(stack)
    del gone  # that store is gone and the new one took its id
    assert source_posture.cached(state, "corp") is None
    assert (stack, "corp") not in source_posture._ATTEMPTED and stack not in source_posture._SEEDED
    # The new store's own entries stay its own.
    source_posture.POSTURE_CACHE[(stack, "corp")] = SourceKeyPosture(
        status="ok", checked_at="2026-12-13T00:00:00+00:00", via="test")
    assert source_posture.cached(state, "corp") is not None
    source_posture.reset()

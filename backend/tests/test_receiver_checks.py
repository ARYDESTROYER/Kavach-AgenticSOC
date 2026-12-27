"""Round 19 SRC (sources SPEC 4.5, 7.1): the push receivers' test and parse preview.

R1 to R6 (never "Connection failed" for "nothing received"); the syslog listener stays
bound after start and after a restart (S14); the UDP self-check datagram is dropped
and marked received; the TLS self-check is a plain TCP connect; the parse preview
writes no ring entry, case, counter or audit row, gives suggestions, and a top-level
webhook mapping changes its OCSF output.
"""

from __future__ import annotations

import asyncio
import socket
import time
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import Preferences, Secrets
from app.connectors.receivers.syslog import SyslogReceiver
from app.engine import receiver_status
from app.engine import receiver_test as rt
from tests.test_source_test_route import _build_app


@pytest.fixture(autouse=True)
def _reset() -> None:
    receiver_status.reset()


def _target(source_type: str, config: dict[str, Any], *, secrets: dict[str, str] | None = None,
            saved: bool = True, enabled: bool = True, configured: list[str] | None = None) -> rt.ReceiverTarget:
    return rt.ReceiverTarget(
        source_id="r1" if saved else None, source_name="R1", source_type=source_type, saved=object() if saved else None,
        config=config, secrets=secrets or {}, configured=configured or list((secrets or {}).keys()),
        enabled=enabled, draft=not saved, demo=False,
        endpoint="/api/ingest/r1" if saved else None, config_hash="0" * 16)


class _State:
    prefs = Preferences()
    _source_last_event: dict[str, Any] = {}
    kv = None
    _demo = None


async def test_http_receiver_checks() -> None:
    state = _State()
    none = await rt.run_receiver(state, _target("webhook", {"auth_mode": "none"}))
    by = {c.id: c for c in none.checks}
    assert by["R1"].summary == "Senders POST to /api/ingest/r1 on this Console's address."
    assert by["R2"].status == "warn" and by["R2"].summary == "Anyone who can reach this address can send events."
    assert by["R3"].status == "pass"
    # SRC-X13: with no authentication there is no credential to sign with.
    assert by["R3"].summary == "An unsigned test request is accepted and parses into 1 event."
    bearer = await rt.run_receiver(state, _target("webhook", {"auth_mode": "bearer"}, secrets={"token": "t0k"}))
    by = {c.id: c for c in bearer.checks}
    assert by["R2"].summary == "Senders send Authorization: Bearer and the saved token."
    assert by["R3"].summary == "A request signed with the saved credential is accepted and parses into 1 event."
    hec = await rt.run_receiver(state, _target("hec", {"auth_mode": "bearer"}, secrets={"token": "t0k"}))
    assert {c.id: c for c in hec.checks}["R2"].summary == "Senders send Authorization: Splunk and the saved token."
    hmac_t = await rt.run_receiver(state, _target("webhook", {"auth_mode": "hmac", "signature_header": "X-Sig"},
                                                  secrets={"shared_secret": "s3"}))
    by = {c.id: c for c in hmac_t.checks}
    assert by["R2"].summary == "Senders sign the body with HMAC SHA-256 in the 'X-Sig' header."
    assert by["R3"].status == "pass"
    missing = await rt.run_receiver(state, _target("webhook", {"auth_mode": "bearer"}))
    by = {c.id: c for c in missing.checks}
    assert by["R2"].status == "fail" and by["R2"].summary == "Bearer is chosen but no token is saved."
    assert by["R3"].status == "skipped"
    lost = await rt.run_receiver(state, _target("webhook", {"auth_mode": "bearer"}, configured=["token"]))
    assert {c.id: c for c in lost.checks}["R2"].summary == "Its key was lost when the backend restarted. Enter it again."
    draft = await rt.run_receiver(state, _target("webhook", {"auth_mode": "none"}, saved=False))
    assert {c.id: c for c in draft.checks}["R1"].summary == "The address works once you save the source."
    off = await rt.run_receiver(state, _target("webhook", {"auth_mode": "none"}, enabled=False))
    assert {c.id: c for c in off.checks}["R1"].status == "fail"
    for outcome in (none, bearer, missing, draft):
        assert not any("Connection failed" in c.summary for c in outcome.checks)


async def test_r6_deliveries_and_auth_failures() -> None:
    state = _State()
    quiet = await rt.run_receiver(state, _target("webhook", {"auth_mode": "none"}), only="R6")
    assert quiet.checks[0].summary == "Listening, nothing received yet."
    receiver_status.note_auth_failure("r1")
    receiver_status.note_auth_failure("r1")
    refused = await rt.run_receiver(state, _target("webhook", {"auth_mode": "bearer"}, secrets={"token": "t"}),
                                    only="R6")
    assert refused.checks[0].status == "warn"
    assert refused.checks[0].summary == "2 requests were refused for bad credentials since the backend started."


async def test_r5_library_and_file(tmp_path) -> None:
    state = _State()
    try:
        import confluent_kafka  # noqa: F401
        have_kafka = True
    except ImportError:
        have_kafka = False
    kafka = await rt.run_receiver(state, _target("kafka", {"bootstrap_servers": "k:9092"}), only="R5")
    if not have_kafka:
        assert kafka.checks[0].status == "fail"
        assert kafka.checks[0].summary == "The 'confluent-kafka' package is not installed in this backend image."
    missing = await rt.run_receiver(state, _target("file", {"path": str(tmp_path / "nope")}), only="R5")
    assert missing.checks[0].status == "fail" and "does not exist or is not readable" in missing.checks[0].summary
    (tmp_path / "a.log").write_text("x")
    ok = await rt.run_receiver(state, _target("file", {"path": str(tmp_path), "glob": "*.log"}), only="R5")
    assert ok.checks[0].status == "pass" and ok.checks[0].summary.startswith("1 matching files")
    receiver_status.mark_retrying("r1", RuntimeError("broker down password=hunter2"))
    retry = await rt.run_receiver(state, _target("rabbitmq", {"url": "amqp://x"}), only="R5")
    if retry.checks[0].summary.startswith("The consumer"):
        assert retry.checks[0].status == "fail" and "hunter2" not in str(retry.checks[0].evidence)


def _free_port(kind: int = socket.SOCK_DGRAM) -> int:
    sock = socket.socket(socket.AF_INET, kind)
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    return port


@pytest.mark.allow_network
async def test_syslog_listener_stays_bound_and_self_check() -> None:
    port = _free_port()
    received: list[Any] = []

    async def emit(events: list[Any]) -> None:
        received.extend(events)

    receiver = SyslogReceiver(config={"bind_host": "127.0.0.1", "port": port, "protocol": "udp"},
                              connector_id="r1")
    task = asyncio.create_task(receiver.start(emit, Preferences()))
    await asyncio.sleep(0.5)
    assert not task.done() and receiver._transport is not None  # S14: still bound
    assert receiver_status.get("r1")["state"] == "listening"
    check = await rt.run_receiver(_State(), _target("syslog", {"bind_host": "127.0.0.1", "port": port,
                                                                "protocol": "udp"}), only="R4")
    assert check.checks[0].status == "pass" and check.checks[0].summary.startswith("Listening on UDP 127.0.0.1")
    await asyncio.sleep(0.1)
    assert received == []  # the nonce datagram was dropped, never emitted
    await receiver.stop()
    await asyncio.wait_for(task, 1)
    # After a restart it binds again and stays bound.
    task2 = asyncio.create_task(receiver.start(emit, Preferences()))
    await asyncio.sleep(0.3)
    assert not task2.done() and receiver._transport is not None
    await receiver.stop()
    await asyncio.wait_for(task2, 1)


@pytest.mark.allow_network
@pytest.mark.parametrize("pause_at", ["after_the_send", "in_the_first_read"])
async def test_a_pause_after_the_send_still_finds_the_datagram(monkeypatch: pytest.MonkeyPatch,
                                                               pause_at: str) -> None:
    """I66: the UDP self check looks for its datagram once more after its 1 s passes.

    A pause of the whole process (a full garbage collection, a loaded host) longer than the
    wait, right after the send, used to report a datagram that had arrived as not received:
    the check tested its deadline before it looked. ``after_the_send`` holds the loop in the
    first callback after the send, ``in_the_first_read`` inside the first look."""
    port = _free_port()

    async def emit(events: list[Any]) -> None:
        raise AssertionError("the check datagram is never emitted")

    receiver = SyslogReceiver(config={"bind_host": "127.0.0.1", "port": port, "protocol": "udp"},
                              connector_id="r1")
    task = asyncio.create_task(receiver.start(emit, Preferences()))
    for _ in range(100):
        if (receiver_status.get("r1") or {}).get("state") == "listening":
            break
        await asyncio.sleep(0.01)
    assert receiver_status.get("r1")["state"] == "listening"
    pauses: list[str] = []

    def hold_the_process() -> None:
        pauses.append(pause_at)
        time.sleep(1.2)  # longer than the check's 1 s wait

    if pause_at == "after_the_send":
        real_nonce = receiver_status.nonce

        def nonce_then_pause() -> str:
            if not pauses:  # the send reads the nonce; the pause lands on the next pass
                asyncio.get_running_loop().call_soon(hold_the_process)
            return real_nonce()

        monkeypatch.setattr(receiver_status, "nonce", nonce_then_pause)
    else:
        real_read = receiver_status.check_seen_since

        def paused_read(source_id: str, since: float) -> bool:
            if not pauses:
                hold_the_process()
            return real_read(source_id, since)

        monkeypatch.setattr(receiver_status, "check_seen_since", paused_read)
    try:
        check = await rt.run_receiver(_State(), _target("syslog", {"bind_host": "127.0.0.1", "port": port,
                                                                    "protocol": "udp"}), only="R4")
    finally:
        await receiver.stop()
        await asyncio.wait_for(task, 1)
    assert pauses == [pause_at]
    assert check.checks[0].status == "pass", check.checks[0].summary


@pytest.mark.allow_network
async def test_an_unanswered_datagram_is_reported_after_the_one_second_wait() -> None:
    """I66: the wait for the datagram is still 1 s; nothing listening reads as not answered."""
    port = _free_port()
    receiver_status.mark_listening("r1", f"UDP 127.0.0.1:{port}")
    started = time.monotonic()
    out = await rt.run_receiver(_State(), _target("syslog", {"bind_host": "127.0.0.1", "port": port,
                                                              "protocol": "udp"}), only="R4")
    assert time.monotonic() - started >= 1.0
    assert out.checks[0].status == "fail"
    assert out.checks[0].summary == "The listener did not answer a test from this backend."


@pytest.mark.allow_network
async def test_tls_self_check_is_a_tcp_connect(earlier_heap_frozen) -> None:
    port = _free_port(socket.SOCK_STREAM)
    server = await asyncio.start_server(lambda r, w: w.close(), "127.0.0.1", port)
    receiver_status.mark_listening("r1", f"TLS 127.0.0.1:{port}")
    try:
        out = await rt.run_receiver(_State(), _target("syslog", {"bind_host": "127.0.0.1", "port": port,
                                                                  "protocol": "tls"}), only="R4")
        assert out.checks[0].status == "pass"
    finally:
        server.close()
        await server.wait_closed()
    receiver_status.mark_retrying("r1", OSError("[Errno 98] Address already in use"))
    failed = await rt.run_receiver(_State(), _target("syslog", {"port": 514}), only="R4")
    assert failed.checks[0].summary == "The listener could not start."
    assert failed.checks[0].remediation == "Another process uses port 514. Choose another port."


def test_parse_preview_works_for_every_demo_push_source() -> None:
    """SRC-C5 (SPEC section 6): each Demo push source parses a pasted payload with the
    receiver its simulator stands for, whatever its vendor type."""
    secrets = Secrets(anthropic_api_key=None, openai_api_key=None)
    with TestClient(_build_app(secrets)) as client:
        assert client.post("/api/demo/enable", json={"mode": "seeded"}).status_code in (200, 202)
        try:
            ids = [str(r["id"]) for r in client.get("/api/sources").json()["sources"]
                   if r.get("ingest_mode") != "pull"]
            assert sorted(ids) == ["demo-entra-id", "demo-qradar", "demo-splunk", "demo-syslog", "demo-wazuh"]
            for sid in ids:
                payload = ("<34>1 2026-12-13T07:00:00Z fw01 sshd - - - Failed password for bob"
                           if sid == "demo-syslog" else '{"message": "hi", "user": {"name": "bob"}}')
                r = client.post("/api/sources/parse-preview", json={"source_id": sid, "payload": payload})
                assert r.status_code == 200, (sid, r.text)
                assert r.json()["records"] == 1 and r.json()["error"] is None, (sid, r.json())
        finally:
            client.post("/api/demo/disable")


def test_parse_preview_never_ingests_and_mapping_changes_output() -> None:
    secrets = Secrets(anthropic_api_key=None, openai_api_key=None)
    with TestClient(_build_app(secrets)) as client:
        state = client.app.state.tlsoc
        assert client.post("/api/sources", json={"id": "wh", "source_type": "webhook",
                                                  "config": {"auth_mode": "none"}}).status_code == 200

        async def audit_count() -> int:
            return len(await state.audit.records(limit=500))

        before_rows = client.portal.call(audit_count)
        payload = '{"actor": {"login": "mallory"}, "src": "10.9.9.9", "msg": "hi", "user": {"name": "bob"}}'
        r = client.post("/api/sources/parse-preview", json={"source_id": "wh", "payload": payload})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["records"] == 1 and body["events"][0]["ocsf"]["user"] == "bob"
        filled = body["events"][0]["filled"]
        assert len(filled) == len(set(filled))
        assert isinstance(body["suggestions"], dict)
        mapped = client.post("/api/sources/parse-preview", json={
            "source_id": "wh", "payload": payload, "config": {"user_field": "actor.login"}})
        assert mapped.json()["events"][0]["ocsf"]["user"] == "mallory"
        assert state.ingest_service.recent_events_for_source("wh", 10) == []
        assert client.portal.call(audit_count) == before_rows
        not_push = client.post("/api/sources/parse-preview", json={"source_type": "elasticsearch", "payload": "x"})
        assert not_push.status_code == 422 and not_push.json()["detail"]["code"] == "source_not_receiver"
        test = client.post("/api/sources/test", json={"group": "receiver", "source_id": "wh"})
        assert test.status_code == 200, test.text
        assert [c["id"] for c in test.json()["checks"]] == ["R1", "R2", "R3", "R6"]

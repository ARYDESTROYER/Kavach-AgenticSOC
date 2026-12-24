"""Round 21 (SRC SPEC 4.7, SRC-D21): the parse preview for presets.

A draft has no stored source, so the preview takes the ceiling the draft would declare
(``severity_scale_max``), unwraps a records envelope before counting, and says where each
event's time came from (``time_source``). It stays a $0 read: never ingested, no ring,
no counter, no audit row and no model call.
"""

from __future__ import annotations

import json

from fastapi.testclient import TestClient

from app.config import Secrets
from app.connectors.presets import find_preset
from tests.test_source_test_route import _build_app

CEF8 = "<14>Dec 22 10:00:00 sensor1 CEF:0|Example|Sensor|1|100|Example rule|8|src=198.51.100.7"


def _client() -> TestClient:
    return TestClient(_build_app(Secrets(anthropic_api_key=None, openai_api_key=None)))


def _preview(client: TestClient, **body) -> dict:
    r = client.post("/api/sources/parse-preview", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def test_draft_preview_projects_with_requested_ceiling() -> None:
    with _client() as client:
        with_ceiling = _preview(client, source_type="syslog", config={"format_hint": "cef"}, payload=CEF8,
                                severity_scale_max=10)
        assert with_ceiling["events"][0]["ocsf"]["severity_id"] == 4        # 8 of 10 is High
        without = _preview(client, source_type="syslog", config={"format_hint": "cef"}, payload=CEF8)
        assert without["events"][0]["ocsf"]["severity_id"] == 1             # 8 of 100 is Informational
        bad = client.post("/api/sources/parse-preview", json={
            "source_type": "syslog", "payload": CEF8, "severity_scale_max": 0})
        assert bad.status_code == 422
        # The preview leaves the stored preferences as they were.
        assert all(s.id != "preview" for s in client.app.state.tlsoc.prefs.sources)


def test_time_source_record_message_received() -> None:
    with _client() as client:
        record = _preview(client, source_type="syslog", payload="<134>1 2026-12-22T10:00:00Z h app 1 - - text")
        assert record["events"][0]["time_source"] == "record"
        message = _preview(client, source_type="syslog", config={"format_hint": "cef"},
                           payload=CEF8 + " rt=1797933600000")
        assert message["events"][0]["time_source"] == "message"
        assert message["events"][0]["ocsf"]["time"] == 1_797_933_600_000
        received = _preview(client, source_type="syslog", payload="<13>Dec 22 10:00:00 h sshd: text")
        assert received["events"][0]["time_source"] == "received"
        assert received["events"][0]["ocsf"]["time"] > 0


def test_envelope_counts_records_after_unwrap() -> None:
    payload = json.dumps({"records": [{"time": "2026-12-22T10:00:00Z", "operationName": f"Op{i}"}
                                      for i in range(300)]})
    with _client() as client:
        body = _preview(client, source_type="azure_event_hub",
                        config={"records_path": "records", "format_hint": "json"}, payload=payload)
        assert body["records"] == 300 and body["truncated"] is True
        assert len(body["events"]) == 20
        assert "records" not in body["suggestions"].values()


def test_preset_samples_preview_as_their_presets_say() -> None:
    with _client() as client:
        suricata = find_preset("suricata-eve-http")
        body = _preview(client, source_type="webhook",
                        config={**suricata.config, "field_mappings_extra": suricata.field_mapping},
                        payload=suricata.sample, content_type=suricata.sample_content_type)
        # Suricata priority 2 is stored at 30 (OCSF 2) and reads Medium, as the queue shows it.
        assert body["events"][0]["ocsf"]["severity_id"] == 2
        assert body["events"][0]["level"] == "medium"
        fortigate = find_preset("fortinet-fortigate-cef")
        body = _preview(client, source_type="syslog", config=fortigate.config, payload=fortigate.sample,
                        severity_scale_max=fortigate.severity_scale_max)
        event = body["events"][0]
        assert event["ocsf"]["severity_id"] == 4 and event["time_source"] == "message"
        assert event["level"] == "critical"                                 # CEF 7 of 8 is stored at 75


def test_older_body_without_ceiling_still_works() -> None:
    with _client() as client:
        body = _preview(client, source_type="webhook", payload='{"message": "hi", "user": {"name": "bob"}}')
        assert body["records"] == 1 and body["events"][0]["ocsf"]["user"] == "bob"
        assert set(body["events"][0]) >= {"ocsf", "filled", "unmapped_keys", "time_source"}


def test_no_gateway_call(monkeypatch) -> None:
    from app.llm.gateway import LLMGateway

    calls: list[str] = []

    async def _refuse(*_a, **_kw):
        calls.append("complete")
        raise AssertionError("the parse preview never calls a model")

    monkeypatch.setattr(LLMGateway, "complete", _refuse)
    with _client() as client:
        _preview(client, source_type="syslog", config={"format_hint": "cef"}, payload=CEF8, severity_scale_max=10)
    assert calls == []


def test_preview_in_demo_mode_for_a_draft() -> None:
    with _client() as client:
        assert client.post("/api/demo/enable", json={"mode": "seeded"}).status_code in (200, 202)
        try:
            cloudtrail = find_preset("aws-cloudtrail-s3")
            body = _preview(client, source_type="s3", config=cloudtrail.config, payload=cloudtrail.sample)
            assert body["records"] == 2 and [e["time_source"] for e in body["events"]] == ["record", "record"]
        finally:
            client.post("/api/demo/disable")

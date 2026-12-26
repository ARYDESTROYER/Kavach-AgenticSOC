"""Round 21 (SRC SPEC 3.4, 4.8, SRC-D2, SRC-D16): source writes with presets.

``preset_id`` is set only at create, through ``POST /api/sources`` or as a source new to
a ``PUT /api/settings`` body, and must name a preset over the source's type; every later
save keeps the stored value. ``records_path`` and ``severity_value_map`` are checked on
both routes. The Windows Security preset seeds its evidence fields at create.
"""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import Secrets
from app.connectors.presets import WINDOWS_EVIDENCE_FIELDS
from tests.test_source_test_route import _build_app

FORTI = "fortinet-fortigate-cef"


@pytest.fixture
def client():
    with TestClient(_build_app(Secrets(anthropic_api_key=None, openai_api_key=None))) as c:
        yield c


def _post(client: TestClient, **body) -> Any:
    return client.post("/api/sources", json={"display_name": body.get("id", "s"), **body})


def _stored(client: TestClient, source_id: str) -> dict[str, Any]:
    src = client.app.state.tlsoc.prefs.source_by_id(source_id)
    assert src is not None
    return dict(src.config)


def _settings_sources(client: TestClient) -> list[dict[str, Any]]:
    return [s.model_dump(mode="json") for s in client.app.state.tlsoc.prefs.sources]


def _code(response) -> str:
    return response.json()["detail"]["code"]


def test_unknown_preset_422(client) -> None:
    r = _post(client, id="s1", source_type="syslog", config={"preset_id": "no-such-preset"})
    assert r.status_code == 422 and _code(r) == "source_preset_unknown"
    assert r.json()["detail"]["message"] == "This preset does not exist for this connector."
    assert client.app.state.tlsoc.prefs.source_by_id("s1") is None
    r = _post(client, id="s1", source_type="syslog", config={"preset_id": 7})
    assert r.status_code == 422 and _code(r) == "source_preset_unknown"


def test_preset_of_another_type_422(client) -> None:
    r = _post(client, id="s1", source_type="syslog", config={"preset_id": "suricata-eve-http"})
    assert r.status_code == 422 and _code(r) == "source_preset_unknown"


def test_preset_id_kept_on_update_and_request_value_ignored(client) -> None:
    assert _post(client, id="s1", source_type="syslog", config={"preset_id": FORTI, "port": 5515}).status_code == 200
    assert _stored(client, "s1")["preset_id"] == FORTI
    r = _post(client, id="s1", source_type="syslog", config={"preset_id": "generic-cef-syslog", "port": 5515})
    assert r.status_code == 200, r.text
    assert _stored(client, "s1")["preset_id"] == FORTI
    r = _post(client, id="s1", source_type="syslog", config={"port": 5520})
    assert r.status_code == 200 and _stored(client, "s1")["preset_id"] == FORTI
    r = _post(client, id="s1", source_type="syslog", config={"preset_id": "nonsense", "port": 5520})
    assert r.status_code == 200 and _stored(client, "s1")["preset_id"] == FORTI


def test_update_cannot_add_a_preset_id(client) -> None:
    assert _post(client, id="s1", source_type="syslog", config={"port": 5515}).status_code == 200
    r = _post(client, id="s1", source_type="syslog", config={"preset_id": FORTI, "port": 5515})
    assert r.status_code == 200 and "preset_id" not in _stored(client, "s1")


def test_type_change_drops_preset_id(client) -> None:
    assert _post(client, id="s1", source_type="syslog", config={"preset_id": FORTI}).status_code == 200
    r = _post(client, id="s1", source_type="webhook", config={"auth_mode": "none"})
    assert r.status_code == 200, r.text
    assert "preset_id" not in _stored(client, "s1")


def test_settings_write_cannot_set_preset_id_on_an_existing_source(client) -> None:
    assert _post(client, id="s1", source_type="syslog", config={"preset_id": FORTI}).status_code == 200
    assert _post(client, id="s2", source_type="syslog", config={"port": 5600}).status_code == 200
    sources = _settings_sources(client)
    for s in sources:
        s["config"]["preset_id"] = "generic-cef-syslog"
    r = client.put("/api/settings", json={"sources": sources})
    assert r.status_code == 200, r.text
    assert _stored(client, "s1")["preset_id"] == FORTI
    assert "preset_id" not in _stored(client, "s2")
    # A settings body that leaves the key out keeps it.
    sources = _settings_sources(client)
    for s in sources:
        s["config"].pop("preset_id", None)
    assert client.put("/api/settings", json={"sources": sources}).status_code == 200
    assert _stored(client, "s1")["preset_id"] == FORTI


def test_settings_write_new_source_preset_validated(client) -> None:
    sources = _settings_sources(client)
    bad = {"id": "new1", "source_type": "syslog", "ingest_mode": "push_syslog", "config": {"preset_id": "nope"}}
    r = client.put("/api/settings", json={"sources": [*sources, bad]})
    assert r.status_code == 422 and _code(r) == "source_preset_unknown"
    assert r.json()["detail"]["source_id"] == "new1"
    good = {**bad, "config": {"preset_id": FORTI}}
    r = client.put("/api/settings", json={"sources": [*sources, good]})
    assert r.status_code == 200, r.text
    assert _stored(client, "new1")["preset_id"] == FORTI


def test_settings_write_validates_records_path_and_map(client) -> None:
    assert _post(client, id="az", source_type="azure_event_hub", config={}).status_code == 200
    sources = _settings_sources(client)
    sources[-1]["config"]["records_path"] = "not a field"
    r = client.put("/api/settings", json={"sources": sources})
    assert r.status_code == 422 and _code(r) == "source_records_path_invalid"
    assert r.json()["detail"]["source_id"] == "az"
    sources[-1]["config"]["records_path"] = "records"
    sources[-1]["config"]["severity_value_map"] = {"High": "seventy"}
    r = client.put("/api/settings", json={"sources": sources})
    assert r.status_code == 422 and _code(r) == "source_severity_map_invalid"
    sources[-1]["config"]["severity_value_map"] = {"High": 75}
    assert client.put("/api/settings", json={"sources": sources}).status_code == 200
    stored = _stored(client, "az")
    assert stored["records_path"] == "records" and stored["severity_value_map"] == {"high": 75}


def test_records_path_refused_on_pull_and_syslog(client) -> None:
    r = _post(client, id="sys", source_type="syslog", config={"records_path": "Records"})
    assert r.status_code == 422 and _code(r) == "source_records_path_invalid"
    assert r.json()["detail"]["message"] == "Records list field applies only to receivers that take JSON payloads."
    r = _post(client, id="es", source_type="opensearch", config={"records_path": "Records"})
    assert r.status_code == 422 and _code(r) == "source_records_path_invalid"
    # An empty value removes the key on any source.
    r = _post(client, id="sys", source_type="syslog", config={"records_path": ""})
    assert r.status_code == 200 and "records_path" not in _stored(client, "sys")


def test_severity_map_refused_on_pull(client) -> None:
    r = _post(client, id="os", source_type="opensearch", config={"severity_value_map": {"high": 75}})
    assert r.status_code == 422 and _code(r) == "source_severity_map_invalid"
    assert r.json()["detail"]["message"] == "Severity values apply only to sources that receive events."


def test_type_change_checks_records_path_and_map_again(client) -> None:
    """A value equal to the stored one is exempt only while the type stays the same: a
    type change to a kind that refuses the key answers 422, on both write routes."""
    cfg = {"auth_mode": "none", "records_path": "Records", "severity_value_map": {"high": 75}}
    assert _post(client, id="wh", source_type="webhook", config=dict(cfg)).status_code == 200
    r = _post(client, id="wh", source_type="syslog", config=dict(cfg))
    assert r.status_code == 422 and _code(r) == "source_records_path_invalid"
    r = _post(client, id="wh", source_type="opensearch", config={"severity_value_map": {"high": 75}})
    assert r.status_code == 422 and _code(r) == "source_severity_map_invalid"
    stored = client.app.state.tlsoc.prefs.source_by_id("wh")
    assert stored.source_type.value == "webhook" and _stored(client, "wh") == cfg
    # The settings write holds the same rule.
    sources = _settings_sources(client)
    for s in sources:
        if s["id"] == "wh":
            s["source_type"], s["ingest_mode"] = "syslog", "push_syslog"
    r = client.put("/api/settings", json={"sources": sources})
    assert r.status_code == 422 and _code(r) == "source_records_path_invalid"
    assert r.json()["detail"]["source_id"] == "wh"
    # A type change to a kind that takes both keys keeps them.
    r = _post(client, id="wh", source_type="azure_event_hub", config=dict(cfg))
    assert r.status_code == 200, r.text
    assert _stored(client, "wh")["records_path"] == "Records"


def _store_config(client: TestClient, source_id: str, **extra: Any) -> None:
    """Write config keys straight into the stored source, as another release would."""
    state = client.app.state.tlsoc
    sources = [s.model_copy(update={"config": {**s.config, **extra}}) if s.id == source_id else s
               for s in state.prefs.sources]
    state.prefs = state.prefs.model_copy(update={"sources": sources})


def test_stored_invalid_value_survives_an_unrelated_save(client) -> None:
    assert _post(client, id="az", source_type="azure_event_hub", config={"format_hint": "json"}).status_code == 200
    _store_config(client, "az", records_path="not a field", severity_value_map={"High": "x"})
    stored = _stored(client, "az")
    r = _post(client, id="az", source_type="azure_event_hub", config={**stored, "format_hint": "auto"})
    assert r.status_code == 200, r.text
    after = _stored(client, "az")
    assert after["records_path"] == "not a field" and after["severity_value_map"] == {"High": "x"}
    assert after["format_hint"] == "auto"


def test_unknown_stored_preset_id_kept_on_same_type_dropped_on_type_change(client) -> None:
    assert _post(client, id="s1", source_type="syslog", config={"port": 5600}).status_code == 200
    _store_config(client, "s1", preset_id="a-preset-from-a-later-release")
    r = _post(client, id="s1", source_type="syslog", config={"port": 5601})
    assert r.status_code == 200, r.text
    assert _stored(client, "s1")["preset_id"] == "a-preset-from-a-later-release"
    r = _post(client, id="s1", source_type="webhook", config={"auth_mode": "none"})
    assert r.status_code == 200, r.text
    assert "preset_id" not in _stored(client, "s1")


def test_syslog_receiver_ignores_a_stored_records_path() -> None:
    from app.config import Preferences
    from app.connectors.receivers.syslog import SyslogReceiver

    receiver = SyslogReceiver(config={"records_path": "records"}, connector_id="sys")
    records = [{"records": [{"msg": "a"}, {"msg": "b"}], "message": "one line"}]
    assert receiver.prepare_records(records) == records
    line = '<14>1 2026-12-22T10:00:00Z h app - - - {"records": [{"msg": "a"}, {"msg": "b"}]}'
    assert len(receiver.parse(line, Preferences())) == 1


def _set_global_evidence(client: TestClient, fields: list[str]) -> None:
    r = client.put("/api/settings", json={"evidence_fields": fields})
    assert r.status_code == 200, r.text


def _windows(client: TestClient, source_id: str = "win", **config) -> Any:
    return _post(client, id=source_id, source_type="elasticsearch",
                 config={"preset_id": "windows-security-elastic",
                         "data_view_pattern": "logs-system.security-*,winlogbeat-*", **config})


def test_windows_preset_adds_evidence_fields_at_create(client) -> None:
    _set_global_evidence(client, ["source.ip", "user.name"])
    r = _windows(client)
    assert r.status_code == 200, r.text
    assert _stored(client, "win")["evidence_fields"] == [*WINDOWS_EVIDENCE_FIELDS, "source.ip", "user.name"]
    # A later save does not seed again, and a change to the global list does not reach it.
    _set_global_evidence(client, ["host.name"])
    r = _windows(client)
    assert r.status_code == 200
    assert "host.name" not in _stored(client, "win").get("evidence_fields", [])


def test_preset_fields_come_first_and_cut_falls_on_global_tail(client) -> None:
    global_fields = [f"custom.field_{i}" for i in range(60)]
    _set_global_evidence(client, global_fields)
    assert _windows(client).status_code == 200
    stored = _stored(client, "win")["evidence_fields"]
    assert len(stored) == 64
    assert stored[:12] == list(WINDOWS_EVIDENCE_FIELDS)
    assert stored[12:] == global_fields[:52]


def test_wildcard_global_list_is_left_alone(client) -> None:
    _set_global_evidence(client, ["*"])
    assert _windows(client).status_code == 200
    assert "evidence_fields" not in _stored(client, "win")


def test_explicit_evidence_fields_win(client) -> None:
    _set_global_evidence(client, ["source.ip"])
    assert _windows(client, evidence_fields=["event.code"]).status_code == 200
    assert _stored(client, "win")["evidence_fields"] == ["event.code"]


@pytest.mark.parametrize("value,ok", [
    ("Records", True), ("records", True), ("_x9", True), ("a" * 64, True),
    ("a" * 65, False), ("9abc", False), ("a.b", False), ("a b", False), (7, False), (["Records"], False),
])
def test_records_path_validation(client, value, ok) -> None:
    r = _post(client, id="wh", source_type="webhook", config={"records_path": value})
    if ok:
        assert r.status_code == 200, r.text
        assert _stored(client, "wh")["records_path"] == value
    else:
        assert r.status_code == 422 and _code(r) == "source_records_path_invalid"
        assert r.json()["detail"]["message"].startswith("Records list field must be one field name")


def test_severity_map_validation_and_lower_casing(client) -> None:
    r = _post(client, id="wh", source_type="webhook",
              config={"severity_value_map": {"High": 75, "LOW": 30.5, "*": 10}})
    assert r.status_code == 200, r.text
    assert _stored(client, "wh")["severity_value_map"] == {"high": 75, "low": 30.5, "*": 10}
    for bad in ({"high": True}, {"high": 1001}, {"high": -1}, {"bad key": 1}, {str(i): 1 for i in range(33)},
                {"High": 1, "high": 2}, "high=75"):
        r = _post(client, id="wh", source_type="webhook", config={"severity_value_map": bad})
        assert r.status_code == 422 and _code(r) == "source_severity_map_invalid", bad
        assert r.json()["detail"]["message"] == (
            "Severity values must map up to 32 values to numbers from 0 to 1000.")


def test_severity_value_too_large_for_a_float_is_refused_never_500(client) -> None:
    """Ruling I33 (VSRC1-3): a JSON integer too large for a float (here 400 digits) is a value
    outside 0 to 1000, refused like ``1e400``, on both write routes and in the parse preview's
    check beside a ladder maximum, never an ``OverflowError`` (500)."""
    from app.api import routes_source_test

    huge = int("1" + "0" * 399)
    assert len(str(huge)) == 400
    for value in (huge, -huge):
        r = _post(client, id="wh", source_type="webhook", config={"severity_value_map": {"high": value}})
        assert r.status_code == 422 and _code(r) == "source_severity_map_invalid", r.text
        assert r.json()["detail"]["message"] == (
            "Severity values must map up to 32 values to numbers from 0 to 1000.")
    assert client.app.state.tlsoc.prefs.source_by_id("wh") is None
    # The settings write holds the same check.
    assert _post(client, id="az", source_type="azure_event_hub", config={}).status_code == 200
    sources = _settings_sources(client)
    sources[-1]["config"]["severity_value_map"] = {"high": huge}
    r = client.put("/api/settings", json={"sources": sources})
    assert r.status_code == 422 and _code(r) == "source_severity_map_invalid", r.text
    assert "severity_value_map" not in _stored(client, "az")
    # Beside a ladder maximum such a map holds no usable value, so it is not "both": the preview
    # answers rather than raising.
    routes_source_test.LIMITER.reset()
    r = client.post("/api/sources/parse-preview", json={
        "source_type": "webhook", "config": {"auth_mode": "none", "severity_value_map": {"high": huge}},
        "severity_scale_max": 10, "payload": '{"message": "x", "severity": 5}'})
    assert r.status_code != 500, r.text
    routes_source_test.LIMITER.reset()


def test_null_removes_map(client) -> None:
    assert _post(client, id="wh", source_type="webhook", config={"severity_value_map": {"high": 75}}).status_code == 200
    assert _post(client, id="wh", source_type="webhook", config={"severity_value_map": None}).status_code == 200
    assert "severity_value_map" not in _stored(client, "wh")
    assert _post(client, id="wh", source_type="webhook", config={"severity_value_map": {}}).status_code == 200
    assert "severity_value_map" not in _stored(client, "wh")


def test_preset_keys_are_in_the_audited_changes(client) -> None:
    r = _post(client, id="az", source_type="azure_event_hub",
              config={"preset_id": "azure-resource-logs-eventhubs", "records_path": "records",
                      "severity_value_map": {"error": 75}, "role": "events"})
    assert r.status_code == 200, r.text
    state = client.app.state.tlsoc
    rows = client.portal.call(lambda: state.control_audit.records(limit=200))
    created = [row for row in rows if row.get("action") == "source.created"]
    assert len(created) == 1
    fields = {c["field"] for c in created[0]["changes"]}
    for key in ("preset_id", "records_path", "severity_value_map", "role"):
        assert any(f.startswith(f"sources[az].config.{key}") for f in fields), (key, sorted(fields))
    assert not any(c.get("secret") for c in created[0]["changes"]
                   if c["field"].startswith("sources[az].config.preset_id"))


def test_demo_overlay_write_still_refused(client) -> None:
    assert client.post("/api/demo/enable", json={"mode": "seeded"}).status_code in (200, 202)
    try:
        r = _post(client, id="demo-syslog", source_type="syslog", config={"preset_id": FORTI})
        assert r.status_code == 409 and _code(r) == "source_demo_readonly"
    finally:
        client.post("/api/demo/disable")


# --------------------------------------------------------------------------- #
# Integration ruling I1 (SAFE-1): never severity values and a ladder maximum on a source
# --------------------------------------------------------------------------- #
CHECKPOINT = "checkpoint-log-exporter-cef"
BOTH = ("Severity values already read on the 0 to 100 scale, so this source cannot also have a severity "
        "ladder maximum. Remove the severity values or clear the ladder maximum.")


def _checkpoint_config() -> dict[str, Any]:
    from app.connectors.presets import find_preset

    preset = find_preset(CHECKPOINT)
    return {**preset.config, "preset_id": CHECKPOINT, "role": preset.role}


def _refused_both(r) -> None:
    assert r.status_code == 422, r.text
    assert _code(r) == "source_severity_map_invalid"
    assert r.json()["detail"]["message"] == BOTH


def test_ladder_with_severity_values_refused_on_update(client) -> None:
    """SAFE-1's case: the Check Point preset saved, then a ladder of 10 entered beside its
    severity values. Every event would read Critical, so the save is refused and nothing
    changes."""
    assert _post(client, id="cp", source_type="syslog", config=_checkpoint_config()).status_code == 200
    stored = _stored(client, "cp")
    _refused_both(_post(client, id="cp", source_type="syslog", config=stored, severity_scale_max=10))
    src = client.app.state.tlsoc.prefs.source_by_id("cp")
    assert src.severity_scale_max is None and src.config["severity_value_map"] == stored["severity_value_map"]
    # Removing the values in the same save lets the ladder through.
    r = _post(client, id="cp", source_type="syslog", config={**stored, "severity_value_map": None},
              severity_scale_max=10)
    assert r.status_code == 200, r.text
    src = client.app.state.tlsoc.prefs.source_by_id("cp")
    assert src.severity_scale_max == 10.0 and "severity_value_map" not in src.config


def test_ladder_with_severity_values_refused_on_create(client) -> None:
    _refused_both(_post(client, id="cp", source_type="syslog", config=_checkpoint_config(), severity_scale_max=10))
    assert client.app.state.tlsoc.prefs.source_by_id("cp") is None


def test_severity_values_refused_beside_a_stored_ladder(client) -> None:
    """A body that leaves the ladder out keeps the stored one, so adding values to a source
    with a ladder is refused too; clearing the ladder with an explicit null lets them in."""
    assert _post(client, id="wh", source_type="webhook", config={"auth_mode": "none"},
                 severity_scale_max=3).status_code == 200
    values = {"1": 50, "2": 30, "*": 10}
    _refused_both(_post(client, id="wh", source_type="webhook",
                        config={"auth_mode": "none", "severity_value_map": values}))
    assert "severity_value_map" not in _stored(client, "wh")
    r = _post(client, id="wh", source_type="webhook", config={"auth_mode": "none", "severity_value_map": values},
              severity_scale_max=None)
    assert r.status_code == 200, r.text
    assert client.app.state.tlsoc.prefs.source_by_id("wh").severity_scale_max is None


def test_ladder_alone_and_values_alone_still_save(client) -> None:
    assert _post(client, id="cef", source_type="syslog", config={"format_hint": "cef"},
                 severity_scale_max=10).status_code == 200
    assert _post(client, id="cp", source_type="syslog", config=_checkpoint_config()).status_code == 200
    # A pull source's ladder is unaffected.
    assert _post(client, id="os", source_type="opensearch", config={}, severity_scale_max=16).status_code == 200


def test_settings_write_refuses_both(client) -> None:
    assert _post(client, id="cp", source_type="syslog", config=_checkpoint_config()).status_code == 200
    sources = _settings_sources(client)
    for s in sources:
        if s["id"] == "cp":
            s["severity_scale_max"] = 10
    r = client.put("/api/settings", json={"sources": sources})
    # The settings write carries every source, so its refusal names the one (NP-1).
    assert r.status_code == 422 and _code(r) == "source_severity_map_invalid"
    assert r.json()["detail"]["message"] == NAMED_BOTH
    assert r.json()["detail"]["source_id"] == "cp"
    assert client.app.state.tlsoc.prefs.source_by_id("cp").severity_scale_max is None


def test_parse_preview_refuses_both(client) -> None:
    from app.api import routes_source_test
    from app.connectors.presets import find_preset

    routes_source_test.LIMITER.reset()
    preset = find_preset(CHECKPOINT)
    body = {"source_type": "syslog", "config": _checkpoint_config(), "payload": preset.sample}
    r = client.post("/api/sources/parse-preview", json={**body, "severity_scale_max": 10})
    _refused_both(r)
    ok = client.post("/api/sources/parse-preview", json=body)
    assert ok.status_code == 200, ok.text
    assert ok.json()["events"][0]["level"] == "high"
    # A saved source's own ladder counts when the request names none.
    assert _post(client, id="cef", source_type="syslog", config={"format_hint": "cef"},
                 severity_scale_max=10).status_code == 200
    r = client.post("/api/sources/parse-preview", json={"source_id": "cef", "payload": preset.sample,
                                                        "config": {"severity_value_map": {"high": 50}}})
    _refused_both(r)
    routes_source_test.LIMITER.reset()


# --------------------------------------------------------------------------- #
# NP-1: a source an earlier build saved with both is left as it is until a save changes either
# --------------------------------------------------------------------------- #
NAMED_BOTH = ("Source 'cp' has severity values, which already read on the 0 to 100 scale, so it "
              "cannot also have a severity ladder maximum. Remove its severity values or clear its "
              "ladder maximum.")


def _hold_both(client: TestClient, ceiling: float = 10.0) -> dict[str, Any]:
    """The Check Point preset source with a ladder maximum written beside its severity values,
    as an earlier Round 21 build, or 0.2.0's source editor after a rollback, could leave it."""
    assert _post(client, id="cp", source_type="syslog", config=_checkpoint_config()).status_code == 200
    state = client.app.state.tlsoc
    state.prefs = state.prefs.model_copy(update={"sources": [
        s.model_copy(update={"severity_scale_max": ceiling}) if s.id == "cp" else s
        for s in state.prefs.sources]})
    return _stored(client, "cp")


def test_held_both_does_not_block_an_unrelated_settings_save(client) -> None:
    stored = _hold_both(client)
    r = client.put("/api/settings", json={"budget": {"daily_usd": 11}})
    assert r.status_code == 200, r.text
    prefs = client.app.state.tlsoc.prefs
    assert prefs.budget.daily_usd == 11
    src = prefs.source_by_id("cp")
    assert src.severity_scale_max == 10.0 and src.config["severity_value_map"] == stored["severity_value_map"]
    # The whole list sent back unchanged is not a change either.
    r = client.put("/api/settings", json={"sources": _settings_sources(client)})
    assert r.status_code == 200, r.text


def test_held_both_saves_unchanged_and_refuses_a_change(client) -> None:
    stored = _hold_both(client)
    # A toggle leaves the ladder out, and the editor sends it as stored: neither changes either.
    r = _post(client, id="cp", source_type="syslog", config=stored, enabled=False)
    assert r.status_code == 200, r.text
    r = _post(client, id="cp", source_type="syslog", config=stored, severity_scale_max=10)
    assert r.status_code == 200, r.text
    assert client.app.state.tlsoc.prefs.source_by_id("cp").severity_scale_max == 10.0
    # A new ladder maximum beside the values, or new values beside the ladder, is refused.
    _refused_both(_post(client, id="cp", source_type="syslog", config=stored, severity_scale_max=8))
    _refused_both(_post(client, id="cp", source_type="syslog",
                        config={**stored, "severity_value_map": {"high": 50, "*": 10}}))
    # So is a type change, which checks the source again.
    _refused_both(_post(client, id="cp", source_type="webhook", config={"auth_mode": "none", **stored}))
    assert client.app.state.tlsoc.prefs.source_by_id("cp").source_type.value == "syslog"
    # Clearing the ladder keeps the values.
    r = _post(client, id="cp", source_type="syslog", config=stored, severity_scale_max=None)
    assert r.status_code == 200, r.text
    src = client.app.state.tlsoc.prefs.source_by_id("cp")
    assert src.severity_scale_max is None and src.config["severity_value_map"] == stored["severity_value_map"]


def test_settings_write_changing_a_held_both_source_is_refused_by_name(client) -> None:
    _hold_both(client)
    sources = _settings_sources(client)
    for s in sources:
        if s["id"] == "cp":
            s["severity_scale_max"] = 8
    r = client.put("/api/settings", json={"sources": sources})
    assert r.status_code == 422 and _code(r) == "source_severity_map_invalid"
    assert r.json()["detail"]["message"] == NAMED_BOTH
    assert r.json()["detail"]["source_id"] == "cp"
    assert client.app.state.tlsoc.prefs.source_by_id("cp").severity_scale_max == 10.0


def test_parse_preview_reads_a_held_both_source_as_it_stands(client) -> None:
    """The preview refuses what a save would refuse: the saved source as it stands is read,
    and a draft that changes either is refused. Ruling I12: while the source holds usable
    severity values its ladder maximum is ignored, so the sample's High reads High, not the
    Critical the ladder applied after the values used to give."""
    from app.api import routes_source_test
    from app.connectors.presets import find_preset

    routes_source_test.LIMITER.reset()
    stored = _hold_both(client)
    sample = find_preset(CHECKPOINT).sample
    r = client.post("/api/sources/parse-preview", json={"source_id": "cp", "payload": sample, "config": stored})
    assert r.status_code == 200, r.text
    assert r.json()["events"][0]["level"] == "high"
    assert client.app.state.tlsoc.prefs.source_by_id("cp").severity_scale_max == 10.0
    _refused_both(client.post("/api/sources/parse-preview", json={
        "source_id": "cp", "payload": sample, "config": stored, "severity_scale_max": 8}))
    routes_source_test.LIMITER.reset()


def test_parse_preview_of_a_draft_removing_the_values_reads_as_its_save(client) -> None:
    """Verifier finding NEW-SEV-1: a draft that removes the severity values from a source holding
    both is read with the ladder maximum the source keeps, as the same source reads once that
    draft is saved. The stored source's values must not make the preview ignore the ladder for
    a draft that holds none (ruling I12 follows the values the draft holds)."""
    from app.api import routes_source_test
    from app.connectors.presets import find_preset

    routes_source_test.LIMITER.reset()
    stored = _hold_both(client)
    sample = find_preset(CHECKPOINT).sample
    draft = {**stored, "severity_value_map": None}

    def first(config: dict[str, Any]) -> tuple[str, int]:
        routes_source_test.LIMITER.reset()
        r = client.post("/api/sources/parse-preview", json={"source_id": "cp", "payload": sample, "config": config})
        assert r.status_code == 200, r.text
        event = r.json()["events"][0]
        return event["level"], event["ocsf"]["severity_id"]

    # The source as it stands reads by its values (I12), and the preview leaves it as it is.
    assert first(stored) == ("high", 3)
    previewed = first(draft)
    assert client.app.state.tlsoc.prefs.source_by_id("cp").config["severity_value_map"] == \
        stored["severity_value_map"]
    # Save that draft (the values cleared, the ladder of 10 kept, as the leave-it rule allows).
    r = _post(client, id="cp", source_type="syslog", config=draft, severity_scale_max=10)
    assert r.status_code == 200, r.text
    saved = client.app.state.tlsoc.prefs.source_by_id("cp")
    assert saved.severity_scale_max == 10.0 and not saved.config.get("severity_value_map")
    assert previewed == first(dict(saved.config)) == ("critical", 4)
    routes_source_test.LIMITER.reset()


def test_parse_preview_of_a_draft_changing_the_type_reads_the_draft_type(client) -> None:
    """Ruling I20: a preview by source id whose draft changes the source's type reads the draft's
    type and the ingest mode that type takes, as a transient source does and as the save of that
    draft reads. A saved pull source with a ladder of 10, previewed as a webhook, stores a raw 5 at
    50 on that ladder, which a source that receives events reads once (High); read with the saved
    pull type and mode, the preview read the stored 50 on the ladder again (Critical)."""
    from app.api import routes_source_test

    payload = '{"severity": 5, "src_ip": "198.51.100.7", "message": "hi"}'
    assert _post(client, id="os", source_type="opensearch", config={}, severity_scale_max=10).status_code == 200

    def first(**body: Any) -> tuple[str, int]:
        routes_source_test.LIMITER.reset()
        r = client.post("/api/sources/parse-preview", json={"payload": payload, **body})
        assert r.status_code == 200, r.text
        event = r.json()["events"][0]
        return event["level"], event["ocsf"]["severity_id"]

    previewed = first(source_id="os", source_type="webhook", config={"auth_mode": "none"})
    # The saved pull source is not changed by the preview.
    saved = client.app.state.tlsoc.prefs.source_by_id("os")
    assert saved.source_type.value == "opensearch" and saved.ingest_mode.value == "pull"
    # A transient webhook with the same ladder, and the draft once saved, read the same.
    assert previewed == first(source_type="webhook", config={"auth_mode": "none"}, severity_scale_max=10)
    r = _post(client, id="os", source_type="webhook", config={"auth_mode": "none"})
    assert r.status_code == 200, r.text
    saved = client.app.state.tlsoc.prefs.source_by_id("os")
    assert saved.source_type.value == "webhook" and saved.severity_scale_max == 10.0
    assert previewed == first(source_id="os", config={"auth_mode": "none"}) == ("high", 3)
    routes_source_test.LIMITER.reset()

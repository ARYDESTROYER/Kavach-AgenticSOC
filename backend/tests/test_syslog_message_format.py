"""Round 21 (SRC-D4, SRC-D5): the syslog Message format offers CEF, LEEF and key=value.

A CEF or LEEF preset pins the format, so a line in another format becomes a text record
with no severity (Informational), never another format's numbers read as severity.
"""

from __future__ import annotations

from app.config import Preferences, SourceInstance
from app.connectors.receivers.syslog import SyslogReceiver
from app.constants import IngestMode, SourceType


def _source(ceiling: float, hint: str = "cef") -> tuple[SyslogReceiver, Preferences]:
    src = SourceInstance(id="s", source_type=SourceType.SYSLOG, ingest_mode=IngestMode.PUSH_SYSLOG,
                         config={"format_hint": hint}, severity_scale_max=ceiling)
    return SyslogReceiver(config=dict(src.config), connector_id="s"), Preferences(sources=[src])


def test_format_options_include_cef_leef_kv() -> None:
    field = next(f for f in SyslogReceiver.manifest().config_fields if f.key == "format_hint")
    assert field.label == "Message format"
    assert field.options == ["auto", "syslog5424", "syslog3164", "cef", "leef", "kv"]
    assert field.default == "auto"
    assert "CEF, LEEF or key=value" in field.help


def test_non_cef_line_on_cef_source_is_a_text_record_at_informational() -> None:
    receiver, prefs = _source(10.0)
    [event] = receiver.parse("<14>1 2026-12-22T10:00:00Z host app 1 - - severity=9 a plain line", prefs)
    assert event.severity == 10.0                  # Informational, not 9 of 10
    assert event.source.get("_parse_error", "").startswith("cef")
    assert "a plain line" in event.source["message"]


def test_cef_ceiling_ten_reads_8_as_high() -> None:
    receiver, prefs = _source(10.0)
    [event] = receiver.parse("<14>Dec 22 10:00:00 h CEF:0|V|P|1|100|n|8|src=198.51.100.7", prefs)
    assert event.severity == 75.0                  # High


def test_fortigate_ceiling_eight() -> None:
    receiver, prefs = _source(8.0)
    line = "<189>Dec 22 10:00:00 fgt1 CEF: 0|Fortinet|Fortigate|v7.4.4|16384|x|{}|src=198.51.100.7"
    assert receiver.parse(line.format(8), prefs)[0].severity == 90.0      # Emergency, Critical
    assert receiver.parse(line.format(7), prefs)[0].severity == 75.0      # Alert, High
    assert receiver.parse(line.format(1), prefs)[0].severity == 10.0      # Debug, Informational


def test_kv_and_leef_hints_parse() -> None:
    receiver, prefs = _source(10.0, "kv")
    [event] = receiver.parse("src_ip=198.51.100.7 user=alice action=login", prefs)
    assert event.ip == "198.51.100.7" and event.user == "alice"
    receiver, prefs = _source(10.0, "leef")
    [event] = receiver.parse("<13>Dec 22 10:00:00 a LEEF:2.0|V|P|1|Ev|^|src=198.51.100.7^sev=6", prefs)
    assert event.ip == "198.51.100.7" and event.severity == 50.0

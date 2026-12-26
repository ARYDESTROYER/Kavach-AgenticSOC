"""Round 21 (SRC-D8): the severity value map, ``config.severity_value_map``.

A vendor's words or inverted ladder become numbers on the source's ladder inside
``generic_to_ocsf``; the declared ceiling, if any, applies after the map. The stored
record is never changed, so event ids do not move.

Integration ruling I1: a push event is stored at its OCSF level's score and read on the one
product ladder, so these tests name the product level a stored score reads as (10 Low, 30
Medium, 50 High, 75 and 90 Critical). A source cannot hold both a map and a ceiling
(``422 source_severity_map_invalid``); ``test_map_then_ceiling`` pins the normaliser alone.
"""

from __future__ import annotations

import copy
import json

import pytest

from app.config import Preferences, SourceInstance
from app.connectors.receivers.formats import (
    clean_severity_value_map,
    severity_key,
    validate_severity_value_map,
)
from app.connectors.receivers.queues import AzureEventHubReceiver, GcpPubSubReceiver
from app.connectors.receivers.webhook import WebhookReceiver
from app.connectors.presets import find_preset
from app.constants import IngestMode, SourceType
from app.engine.severity_levels import level_of_raw
from app.ocsf import generic_to_ocsf

SURICATA_MAP = dict(find_preset("suricata-eve-http").config["severity_value_map"])


def _suricata(severity) -> bytes:
    return json.dumps({"timestamp": "2026-12-22T10:00:00Z", "src_ip": "198.51.100.7",
                       "alert": {"signature_id": 1, "signature": "x", "severity": severity}}).encode()


def _webhook(config: dict) -> WebhookReceiver:
    return WebhookReceiver(config={"severity_field": "alert.severity", **config}, connector_id="sur")


@pytest.mark.parametrize("raw,expected", [(1, "high"), (2, "medium"), (3, "low"), (4, "low"), (255, "low")])
def test_suricata_priorities_read_high_medium_low(raw, expected) -> None:
    """The preset's map, read as the product reads a stored push score (ruling I1)."""
    receiver = _webhook({"severity_value_map": SURICATA_MAP})
    [event] = receiver.handle_request(_suricata(raw), {}, Preferences())
    assert level_of_raw(event.severity, 100.0) == expected


def test_star_maps_unlisted_values() -> None:
    receiver = _webhook({"severity_value_map": {"1": 75, "*": 30}})
    [event] = receiver.handle_request(_suricata("unheard of"), {}, Preferences())
    assert event.severity == 30.0


def test_without_star_unlisted_values_pass_through() -> None:
    receiver = _webhook({"severity_value_map": {"1": 75}})
    [event] = receiver.handle_request(_suricata(80), {}, Preferences())
    assert event.severity == 75.0          # 80 on an undeclared 0 to 100 ladder is stored at 75, Critical
    [event] = receiver.handle_request(_suricata("words"), {}, Preferences())
    assert event.severity == 10.0          # an unlisted word reads as 0, stored at 10, Low


def test_invalid_stored_entries_are_ignored() -> None:
    stored = {"1": 75, "TWO": 50, "bad key!": 10, "3": "thirty", "4": True, "5": -1, "6": 2000, 7: 1}
    assert clean_severity_value_map(stored) == {"1": 75.0, "two": 50.0}
    receiver = _webhook({"severity_value_map": stored})
    [event] = receiver.handle_request(_suricata(2), {}, Preferences())
    assert event.severity == 10.0          # "2" is not a key, so 2 of 100 is stored at 10, Low
    assert clean_severity_value_map("not a map") is None and clean_severity_value_map({}) is None


def test_word_keys_are_case_insensitive() -> None:
    record = {"time": "2026-12-22T10:00:00Z", "level": "  WARNING "}
    receiver = AzureEventHubReceiver(config={"severity_field": "level",
                                             "severity_value_map": {"Warning": 50}}, connector_id="az")
    [event] = receiver.parse(json.dumps(record), Preferences())
    assert event.severity == 50.0


def test_gcp_and_azure_words() -> None:
    from app.connectors.presets import find_preset

    gcp = find_preset("gcp-audit-pubsub")
    azure = find_preset("azure-resource-logs-eventhubs")
    receiver = GcpPubSubReceiver(config={**gcp.config, "field_mappings_extra": gcp.field_mapping},
                                 connector_id="gcp")
    # The stored score is the mapped value, and it reads as the band of the word's name.
    for word, score, level in (("ERROR", 50.0, "high"), ("NOTICE", 10.0, "low"), ("EMERGENCY", 90.0, "critical"),
                               ("WARNING", 30.0, "medium")):
        [event] = receiver.parse(json.dumps({"timestamp": "2026-12-22T10:00:00Z", "severity": word}),
                                 Preferences())
        assert event.severity == score and level_of_raw(event.severity, 100.0) == level, word
    receiver = AzureEventHubReceiver(config={**azure.config, "field_mappings_extra": azure.field_mapping},
                                     connector_id="az")
    for word, score, level in (("Error", 50.0, "high"), ("Critical", 90.0, "critical"),
                               ("Informational", 10.0, "low"), ("Warning", 30.0, "medium")):
        [event] = receiver.parse(json.dumps({"records": [{"time": "2026-12-22T10:00:00Z", "level": word}]}),
                                 Preferences())
        assert event.severity == score and level_of_raw(event.severity, 100.0) == level, word


def test_map_then_ceiling() -> None:
    """Normaliser arithmetic only: map values are numbers on the source's ladder, and a
    ceiling passed beside them applies after. A saved source cannot hold both (ruling I1:
    create, update, settings and the parse preview answer ``422 source_severity_map_invalid``),
    so this pins what ``generic_to_ocsf`` does with its inputs, not a reachable source."""
    src = SourceInstance(id="m", source_type=SourceType.WEBHOOK, ingest_mode=IngestMode.PUSH_HTTP,
                         severity_scale_max=10.0)
    prefs = Preferences(sources=[src])
    record = {"sev": "bad"}
    high = generic_to_ocsf(record, prefs.model_copy(update={"severity_field": "sev"}), connector_id="m",
                           severity_map={"bad": 8})
    assert high.severity_id == 4           # 8 of 10 is 80, High
    no_ceiling = generic_to_ocsf(record, Preferences(severity_field="sev"), connector_id="none",
                                 severity_map={"bad": 8})
    assert no_ceiling.severity_id == 1     # 8 of 100 is Informational


def test_no_map_is_byte_identical() -> None:
    record = {"severity": 7, "src_ip": "198.51.100.7", "time": "2026-12-22T10:00:00Z"}
    prefs = Preferences()
    plain = generic_to_ocsf(record, prefs, connector_id="w")
    none = generic_to_ocsf(record, prefs, connector_id="w", severity_map=None)
    empty = generic_to_ocsf(record, prefs, connector_id="w", severity_map={})
    assert plain.model_dump() == none.model_dump() == empty.model_dump()


def test_record_is_not_changed() -> None:
    receiver = _webhook({"severity_value_map": SURICATA_MAP})
    body = _suricata(1)
    [mapped] = receiver.handle_request(body, {}, Preferences())
    [unmapped] = _webhook({}).handle_request(body, {}, Preferences())
    assert mapped.source == unmapped.source == json.loads(body)
    assert mapped.id == unmapped.id


def test_severity_key_rules() -> None:
    assert severity_key(None) is None and severity_key(True) is None
    assert severity_key(3) == "3" and severity_key(3.0) == "3" and severity_key(3.5) == "3.5"
    assert severity_key(" Very-High ") == "very-high"
    assert severity_key([1]) is None and severity_key(float("nan")) is None


def test_validate_severity_value_map() -> None:
    assert validate_severity_value_map(None) is None and validate_severity_value_map({}) is None
    assert validate_severity_value_map({"High": 75, "*": 10.5}) == {"high": 75, "*": 10.5}
    for bad in ({"a": True}, {"a": "1"}, {"a": -1}, {"a": 1001}, {"a": float("inf")}, {"bad key": 1},
                {"High": 1, "high": 2}, {str(i): i for i in range(33)}, ["a"], {1: 1}, {"": 1}):
        with pytest.raises(ValueError):
            validate_severity_value_map(copy.deepcopy(bad))

"""Integration ruling I1 (CON-1, SAFE-1, REC-1): a preset's severity values read as the band
of the same name.

A push event is stored at its OCSF level's score (``RawEvent.from_ocsf``), and every product
reader bands that score on the one 74/48/22/8 ladder (``engine/priority.py``): the Logs level,
the case band, the noise funnel, the severity rail and the events routing severity signal.
After the OCSF rounding a mapped value below 15 is stored at 10 and reads Low, 15 to 39 at 30
(Medium), 40 to 69 at 50 (High) and 70 or more at 75 or 90 (Critical); nothing mapped reads
Info in this release. Each preset key is pinned end to end here: the receiver parses the
preset's own sample with the key substituted, the stored score is the mapped value, the Logs
level, the case band and the parse preview's level are the band the vendor's own word names,
and the default severity signal (``high``) fires only for High and Critical.

Nothing here reaches ``decide()`` (#3).
"""

from __future__ import annotations

import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import Preferences, Secrets, SourceInstance
from app.connectors.presets import PRESETS, find_preset
from app.connectors.registry import get_registry
from app.constants import EntityType, SourceSurface, Verdict
from app.engine import events_routing
from app.engine.log_rows import log_row
from app.engine.priority import severity_band_from_events
from app.engine.severity_levels import scale_max_for_source
from app.models import Case, Cluster, Entity, TriggerReason


def _cef_band(n: int) -> str:
    """The CEF specification's names for its integers: 0 to 3 Low, 4 to 6 Medium, 7 and 8
    High, 9 and 10 Very-High (the top of the ladder, which reads Critical)."""
    if n <= 3:
        return "low"
    if n <= 6:
        return "medium"
    if n <= 8:
        return "high"
    return "critical"


#: Preset id -> [(the vendor's value, the product band its name reads as)]. A vendor level
#: with no band of its own name (Verbose, Debug, Notice, Very-High, Alert) reads as the
#: nearest band; Informational and Info read Low, the lowest band a mapped value reaches.
INTENDED: dict[str, list[tuple[Any, str]]] = {
    "suricata-eve-http": [(1, "high"), (2, "medium"), (3, "low"), (4, "low"), (255, "low")],
    "gcp-audit-pubsub": [
        ("DEFAULT", "low"), ("DEBUG", "low"), ("INFO", "low"), ("NOTICE", "low"), ("WARNING", "medium"),
        ("ERROR", "high"), ("CRITICAL", "critical"), ("ALERT", "critical"), ("EMERGENCY", "critical"),
    ],
    "azure-resource-logs-eventhubs": [
        ("Verbose", "low"), ("Informational", "low"), ("Information", "low"), ("Warning", "medium"),
        ("Error", "high"), ("Critical", "critical"),
    ],
    "checkpoint-log-exporter-cef": [
        ("Unknown", "low"), ("Informational", "low"), ("Low", "low"), ("Medium", "medium"),
        ("High", "high"), ("Very-High", "critical"), ("Critical", "critical"),
        *[(str(n), _cef_band(n)) for n in range(11)],
    ],
}

_FIRES = {"critical", "high"}  # the default ``events_routing.severity_signal`` is ``high``


@pytest.fixture(autouse=True)
def _fresh_preview_limiter():
    """The parse preview shares the per-person test limiter (30 a minute); these tests read
    one preview per key, so each starts and ends with it empty."""
    from app.api import routes_source_test

    routes_source_test.LIMITER.reset()
    yield
    routes_source_test.LIMITER.reset()


def _build(preset_id: str):
    """The preset applied as the Console applies it (SRC SPEC 6.2), its receiver and the
    preferences that hold the source."""
    p = find_preset(preset_id)
    assert p is not None
    reg = get_registry()
    config = {**p.config, **p.field_mapping, "role": p.role, "preset_id": p.id}
    source = SourceInstance(id="preset-src", source_type=p.base_type,
                            ingest_mode=reg.manifest(p.base_type).ingest_modes[0],
                            config=config, severity_scale_max=p.severity_scale_max)
    receiver = reg.get(p.base_type)(config=config, connector_id=source.id)
    return p, receiver, source, Preferences(sources=[source])


def _sample_with(p, value: Any) -> str:
    """The preset's own sample with its severity replaced by ``value``."""
    if p.id == "checkpoint-log-exporter-cef":
        assert "|Drop|High|" in p.sample
        return p.sample.replace("|Drop|High|", f"|Drop|{value}|")
    doc = json.loads(p.sample)
    if p.id == "azure-resource-logs-eventhubs":
        doc["records"][0]["level"] = value
    elif p.id == "suricata-eve-http":
        doc["alert"]["severity"] = value
    else:
        doc["severity"] = value
    return json.dumps(doc)


def _parse(receiver, p, text: str, prefs: Preferences):
    from app.connectors.receivers.webhook import WebhookReceiver, _ctype_hint

    if isinstance(receiver, WebhookReceiver):
        hint = receiver._hint() or _ctype_hint({"content-type": p.sample_content_type or ""})
        records = receiver._records_with_hint(receiver._preprocess(text.encode("utf-8")), hint)
    else:
        records = receiver._records(text)
    [event] = receiver._normalise_records(records, prefs)
    event.source_id = receiver.connector_id
    return event


def _case(source_id: str, severity_max: float) -> Case:
    return Case(case_id="case-sev", cluster_signature="sig:sev", source_surface=SourceSurface.AUTOMATED_SCAN,
                entity=Entity(type=EntityType.IP, value="198.51.100.7"), source_id=source_id,
                risk_score=30.0, verdict=Verdict.TRUE_POSITIVE, confidence=0.8,
                trigger_reason=TriggerReason(severity_max=severity_max))


def _cluster(event, source_id: str) -> Cluster:
    return Cluster(signature="sig", entity=Entity(type=EntityType.IP, value="198.51.100.7"),
                   group_by=EntityType.IP, member_events=[event], source_id=source_id, count=1)


def test_every_preset_with_severity_values_is_pinned() -> None:
    mapped = {p.id for p in PRESETS if "severity_value_map" in p.config}
    assert mapped == set(INTENDED)
    for preset_id, rows in INTENDED.items():
        keys = set(find_preset(preset_id).config["severity_value_map"]) - {"*"}
        named = {str(value).lower() for value, _ in rows}
        assert keys <= named, f"{preset_id}: pin every key ({sorted(keys - named)})"


_ROWS = [(pid, value, band) for pid, rows in INTENDED.items() for value, band in rows]


@pytest.mark.parametrize(("preset_id", "value", "band"), _ROWS,
                         ids=[f"{pid}-{value}" for pid, value, _ in _ROWS])
def test_vendor_level_reads_its_own_band_everywhere(preset_id: str, value: Any, band: str) -> None:
    p, receiver, source, prefs = _build(preset_id)
    event = _parse(receiver, p, _sample_with(p, value), prefs)
    # The stored score is the mapped value itself, so the Severity section's sentence
    # ("1 reads as 50") names what is stored.
    severity_map = p.config["severity_value_map"]
    mapped = severity_map.get(str(value).lower(), severity_map.get("*"))
    assert event.severity == mapped
    # Logs (the row level) and Case Manager (the case band) read the same band.
    assert log_row(event, scale_max_for_source(source))["level"] == band
    reading = severity_band_from_events(_case(source.id, event.severity), prefs)
    assert reading["band"] == band and reading["source"] == "source_asserted"
    # The default routing severity signal fires only for High and Critical.
    assert prefs.events_routing.severity_signal == "high"
    state = events_routing._severity_signal(_cluster(event, source.id), prefs).state
    assert state == ("fired" if band in _FIRES else "not_fired")


def test_vendor_medium_does_not_fire_the_default_severity_signal() -> None:
    """The case CON-1 names: Suricata priority 2, Google Cloud and Azure Warning and Check
    Point Medium read Medium and are not routed on severity."""
    for preset_id, value in (("suricata-eve-http", 2), ("gcp-audit-pubsub", "WARNING"),
                             ("azure-resource-logs-eventhubs", "Warning"),
                             ("checkpoint-log-exporter-cef", "Medium"), ("checkpoint-log-exporter-cef", "5")):
        p, receiver, source, prefs = _build(preset_id)
        event = _parse(receiver, p, _sample_with(p, value), prefs)
        assert log_row(event, scale_max_for_source(source))["level"] == "medium", (preset_id, value)
        state = events_routing._severity_signal(_cluster(event, source.id), prefs)
        assert state.state == "not_fired", (preset_id, value, state.reason)


def test_no_mapped_value_reads_info() -> None:
    """In this release a push event is stored at its OCSF level's score, so even a mapped 0
    reads Low; the pages say so."""
    for preset_id, rows in INTENDED.items():
        assert all(band != "info" for _, band in rows), preset_id
    p, receiver, source, prefs = _build("checkpoint-log-exporter-cef")
    event = _parse(receiver, p, _sample_with(p, "0"), prefs)
    assert log_row(event, scale_max_for_source(source))["level"] == "low"


@pytest.mark.parametrize("preset_id", sorted(INTENDED))
def test_parse_preview_reads_the_same_band(preset_id: str) -> None:
    """The parse preview names the band from the score the event is stored at, so Check
    the mapping, Logs and Case Manager read one ladder (ruling I1 b)."""
    from tests.test_source_test_route import _build_app

    p = find_preset(preset_id)
    config = {**p.config, **p.field_mapping, "role": p.role, "preset_id": p.id}
    with TestClient(_build_app(Secrets(anthropic_api_key=None, openai_api_key=None))) as client:
        for value, band in INTENDED[preset_id]:
            body = {"source_type": p.base_type.value, "config": config, "payload": _sample_with(p, value)}
            if p.sample_content_type:
                body["content_type"] = p.sample_content_type
            r = client.post("/api/sources/parse-preview", json=body)
            assert r.status_code == 200, r.text
            [event] = r.json()["events"]
            assert event.get("level") == band, (preset_id, value, event)


def test_cef_numbers_name_their_own_scale_words() -> None:
    """NP-3: the CEF scale names 9 and 10 Very-High; only the product reads them as Critical.
    The Check Point warning and the presets page say which word is whose."""
    from pathlib import Path

    preset = find_preset("checkpoint-log-exporter-cef")
    numbers = [w for w in preset.warnings if "0 to 10" in w]
    assert len(numbers) == 1
    assert "as the CEF scale names them" not in numbers[0]
    assert "9 and 10, Very-High on the CEF scale, as Critical" in numbers[0]
    page = (Path(__file__).resolve().parents[2] / "docs" / "sources" / "presets.md").read_text(encoding="utf-8")
    flat = " ".join(page.split())
    assert "as the CEF scale names them" not in flat
    assert "9 and 10, Very-High on the CEF scale, Critical" in flat

"""Round 21 (SRC-D23, SIGNOFF S9): a push event's severity is projected once.

A push receiver projects a raw native severity onto 0 to 100 with the source's declared
ceiling when it normalises the record, and ``RawEvent.from_ocsf`` stores the OCSF
level's score. Every later reader of that stored score used to project it again with
the same ceiling, so a push source with a ceiling read every event as Critical. The
resolver now returns the identity for a push source; ``generic_to_ocsf`` alone uses the
declared ceiling. Pull sources are unchanged. Nothing here reaches ``decide()`` (#3).
"""

from __future__ import annotations

import hashlib
from pathlib import Path
from types import SimpleNamespace

from app.config import Preferences, SourceInstance
from app.connectors.receivers.syslog import SyslogReceiver
from app.constants import DEFAULT_SEVERITY_SCALE_MAX, EntityType, IngestMode, SourceSurface, SourceType, Verdict
from app.engine import events_routing
from app.engine.log_rows import log_row
from app.engine.noise_counters import band_for_severity, count_events_by_band, severity_scale_for_source
from app.engine.priority import (
    declared_severity_scale_max,
    is_push_source,
    severity_band_from_events,
    severity_scale_max_for_source,
)
from app.engine.severity_levels import scale_max_for_source, source_scale_max
from app.models import Case, Cluster, Entity, TriggerReason

APP = Path(__file__).resolve().parents[1] / "app"

#: SHA-256 of the three spine files at ``92ace0fe`` (the Round 19 merge into Testing),
#: which Round 21 never edits (the spine check: ``git diff 92ace0fe`` on them is empty).
SPINE_SHA256 = {
    "engine/case_manager.py": "df09001ff38d6e988d5210f1df99e5ff30943a766418fcdadadedcc8338bceb0",
    "engine/risk.py": "eedefbf740f5082c211c565b3774d49f553f43d513ed55bffed940a9db19b42d",
    "engine/signatures.py": "6176901285784adeaa882c48eb705bfdf757436247edcffd7960af77c48eab0a",
}


def _cef_source(ceiling: float | None = 10.0) -> SourceInstance:
    return SourceInstance(id="cef1", source_type=SourceType.SYSLOG, ingest_mode=IngestMode.PUSH_SYSLOG,
                          display_name="CEF", config={"format_hint": "cef"}, severity_scale_max=ceiling)


def _pull_source(ceiling: float | None = 10.0) -> SourceInstance:
    return SourceInstance(id="es1", source_type=SourceType.ELASTICSEARCH, ingest_mode=IngestMode.PULL,
                          display_name="ES", severity_scale_max=ceiling)


def _parse(src: SourceInstance, line: str):
    prefs = Preferences(sources=[src])
    receiver = SyslogReceiver(config=dict(src.config), connector_id=src.id)
    [event] = receiver.parse(line, prefs)
    event.source_id = src.id
    return event, prefs


def _cef_line(raw: int) -> str:
    return f"<14>Dec 22 10:00:00 sensor1 CEF:0|Example|Sensor|1|100|Example rule|{raw}|src=198.51.100.7"


def _case(case_id: str, source_id: str, severity_max: float) -> Case:
    return Case(case_id=case_id, cluster_signature=f"sig:{case_id}",
                source_surface=SourceSurface.AUTOMATED_SCAN,
                entity=Entity(type=EntityType.IP, value="198.51.100.7"), source_id=source_id,
                risk_score=30.0, verdict=Verdict.TRUE_POSITIVE, confidence=0.8,
                trigger_reason=TriggerReason(severity_max=severity_max))


def _cluster(events, source_id: str) -> Cluster:
    return Cluster(signature="sig", entity=Entity(type=EntityType.IP, value="198.51.100.7"),
                   group_by=EntityType.IP, member_events=list(events), source_id=source_id,
                   count=len(events))


def test_resolver_identity_for_push_declared_for_pull() -> None:
    push, pull = _cef_source(10.0), _pull_source(10.0)
    assert is_push_source(push) and not is_push_source(pull)
    assert severity_scale_max_for_source(push) == DEFAULT_SEVERITY_SCALE_MAX
    assert severity_scale_max_for_source(pull) == 10.0
    assert declared_severity_scale_max(push) == 10.0
    assert declared_severity_scale_max(pull) == 10.0
    # A receiver type stored with the default pull mode is still a push source.
    webhook = SourceInstance(id="w", source_type=SourceType.WEBHOOK, severity_scale_max=10.0)
    assert webhook.ingest_mode == IngestMode.PULL and is_push_source(webhook)
    assert severity_scale_max_for_source(webhook) == DEFAULT_SEVERITY_SCALE_MAX
    # Total: duck-typed and missing inputs degrade as before.
    assert severity_scale_max_for_source(None) == DEFAULT_SEVERITY_SCALE_MAX
    assert severity_scale_max_for_source(SimpleNamespace(severity_scale_max=10)) == 10.0
    assert not is_push_source(SimpleNamespace(source_type="no-such-type"))
    # Every reader that resolves through the one resolver agrees.
    assert scale_max_for_source(push) == DEFAULT_SEVERITY_SCALE_MAX
    assert source_scale_max(Preferences(sources=[push]), "cef1") == DEFAULT_SEVERITY_SCALE_MAX
    assert severity_scale_for_source(push) == DEFAULT_SEVERITY_SCALE_MAX


def test_generic_to_ocsf_uses_the_declared_ceiling() -> None:
    event, _ = _parse(_cef_source(10.0), _cef_line(8))
    assert event.severity == 75.0                       # 8 of 10 is High, stored as its score
    event, _ = _parse(_cef_source(None), _cef_line(8))
    assert event.severity == 10.0                       # 8 of an undeclared 100 is Informational


def test_push_band_matches_pull_band_except_ocsf_rounding() -> None:
    """With the ceiling applied once, a push event bands as a pull event of the same raw
    value would, except that the stored score is the OCSF level's (SPEC 1.3 item 13):
    raw 0, 2, 4 and 7 read one band higher."""
    push = _cef_source(10.0)
    differences: set[int] = set()
    for raw in range(11):
        event, _ = _parse(push, _cef_line(raw))
        push_band = band_for_severity(event.severity, severity_scale_for_source(push))
        pull_band = band_for_severity(float(raw), 10.0)
        if push_band != pull_band:
            differences.add(raw)
            order = ["info", "low", "medium", "high", "critical"]
            assert order.index(push_band) == order.index(pull_band) + 1, raw
    assert differences == {0, 2, 4, 7}
    one, _ = _parse(push, _cef_line(1))
    eight, _ = _parse(push, _cef_line(8))
    assert band_for_severity(one.severity, severity_scale_for_source(push)) == "low"
    assert band_for_severity(eight.severity, severity_scale_for_source(push)) == "critical"


def test_routing_signal_does_not_fire_on_informational() -> None:
    push = _cef_source(10.0)
    text, prefs = _parse(push, "<14>Dec 22 10:00:00 sensor1 a plain text line")
    low, _ = _parse(push, _cef_line(1))
    state = events_routing._severity_signal(_cluster([text, low], push.id), prefs)
    assert state.state == "not_fired"


def test_routing_signal_fires_on_cef_eight() -> None:
    push = _cef_source(10.0)
    eight, prefs = _parse(push, _cef_line(8))
    assert events_routing._severity_signal(_cluster([eight], push.id), prefs).state == "fired"
    three, _ = _parse(push, _cef_line(3))
    assert events_routing._severity_signal(_cluster([three], push.id), prefs).state == "not_fired"


def test_noise_counter_bands_once() -> None:
    push = _cef_source(10.0)
    events = [_parse(push, _cef_line(raw))[0] for raw in (1, 3, 8)]
    events.append(_parse(push, "<14>Dec 22 10:00:00 sensor1 a plain text line")[0])
    bands = count_events_by_band(events, severity_scale_for_source(push))
    assert bands.get("critical", 0) == 1
    assert bands.get("low", 0) == 2 and bands.get("medium", 0) == 1


def test_case_band_source_asserted_not_out_of_range() -> None:
    push = _cef_source(10.0)
    case = _case("case-1", push.id, 75.0)
    band = severity_band_from_events(case, Preferences(sources=[push]))
    assert band["source"] == "source_asserted"
    assert band["scale_max"] == DEFAULT_SEVERITY_SCALE_MAX
    assert band["band"] == "critical" and band["value"] == 75.0


def test_log_row_level_for_push_ring_row() -> None:
    push = _cef_source(10.0)
    text, _ = _parse(push, "<14>Dec 22 10:00:00 sensor1 a plain text line")
    eight, _ = _parse(push, _cef_line(8))
    assert log_row(text, scale_max_for_source(push))["level"] == "low"
    assert log_row(eight, scale_max_for_source(push))["level"] == "critical"


def test_pull_source_unchanged() -> None:
    pull = _pull_source(10.0)
    assert severity_scale_for_source(pull) == 10.0
    assert band_for_severity(8.0, severity_scale_for_source(pull)) == "critical"
    wazuh = SourceInstance(id="wz", source_type=SourceType.WAZUH, ingest_mode=IngestMode.PULL)
    assert severity_scale_for_source(wazuh) == 16.0
    case = _case("case-2", "es1", 8.0)
    band = severity_band_from_events(case, Preferences(sources=[pull]))
    assert band["scale_max"] == 10.0 and band["value"] == 80.0


def test_demo_push_sources_unchanged() -> None:
    """The Demo's push sources are overlay rows, not SourceInstances, so their readers
    resolve no instance and read the identity, as before."""
    from app.engine import demo_sources

    ids = {spec.source_id for spec in demo_sources.DEMO_SOURCE_SPECS.values()}
    assert ids
    prefs = Preferences()
    for sid in ids:
        assert prefs.source_by_id(sid) is None
        assert severity_scale_for_source(prefs.source_by_id(sid)) == DEFAULT_SEVERITY_SCALE_MAX


def test_decide_and_risk_untouched() -> None:
    for rel, digest in SPINE_SHA256.items():
        assert hashlib.sha256((APP / rel).read_bytes()).hexdigest() == digest, rel


def test_push_value_above_its_ceiling_is_clamped_at_ingest_without_a_notice(caplog) -> None:
    """A known limitation, pinned (SRC review T3): a push source's ceiling is applied once,
    at ingest, so a raw value above it is clamped there. The stored score never exceeds
    100, the case reads ``source_asserted`` (never ``source_out_of_range``) and no
    saturation line is logged; a pull source still gets both."""
    import logging

    from app.engine import priority

    priority._saturation_logged.clear()
    push = _cef_source(8.0)
    event, prefs = _parse(push, _cef_line(10))
    assert event.severity <= DEFAULT_SEVERITY_SCALE_MAX
    with caplog.at_level(logging.WARNING, logger=priority.logger.name):
        band = severity_band_from_events(_case("case-p", push.id, event.severity), prefs)
    assert band["source"] == "source_asserted" and band["band"] == "critical"
    assert "severity above declared ceiling" not in caplog.text
    pull = _pull_source(8.0)
    with caplog.at_level(logging.WARNING, logger=priority.logger.name):
        band = severity_band_from_events(_case("case-q", pull.id, 10.0), Preferences(sources=[pull]))
    assert band["source"] == "source_out_of_range"
    assert "severity above declared ceiling" in caplog.text
    priority._saturation_logged.clear()

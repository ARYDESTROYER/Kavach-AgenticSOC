"""Round 21 (SRC part 1): vendor presets as data (SRC SPEC 3.1 to 3.3, 5, 13.1).

Every rule a preset must hold is checked against the data itself, so a preset added,
changed or moved to held keeps every count, page and test in step with ``PRESETS``.
"""

from __future__ import annotations

import importlib.util
from types import SimpleNamespace
import ipaddress
import json
import re
from datetime import date
from pathlib import Path

import pytest

from app.connectors import presets as presets_mod
from app.connectors.presets import (
    EXTRA_CONFIG_KEYS,
    HELD_PRESETS,
    MAPPING_KEYS,
    PRESET_LINK_HOSTS,
    PRESETS,
    WINDOWS_EVIDENCE_FIELDS,
    PresetTextError,
    check_link,
    check_text,
    find_preset,
    presets_for,
    presets_json_size,
)
from app.connectors.registry import get_registry
from app.constants import SourceType

REPO = Path(__file__).resolve().parents[2]
APP = REPO / "backend" / "app"

_PULL_TYPES = {SourceType.ELASTICSEARCH, SourceType.OPENSEARCH, SourceType.WAZUH}
_DOC_NETS = [ipaddress.ip_network(n) for n in
             ("192.0.2.0/24", "198.51.100.0/24", "203.0.113.0/24", "10.0.0.0/8")]


def _is_receiver(st: SourceType) -> bool:
    return get_registry().is_receiver(st)


def test_ids_unique_and_well_formed() -> None:
    ids = [p.id for p in PRESETS]
    assert len(ids) == len(set(ids))
    for pid in ids:
        assert re.fullmatch(r"[a-z0-9][a-z0-9-]{2,62}", pid)
    assert PRESETS, "at least one preset ships"


def test_every_base_type_is_registered() -> None:
    reg = get_registry()
    for p in PRESETS:
        assert reg.get(p.base_type) is not None, p.id
        assert reg.manifest(p.base_type) is not None, p.id


def test_config_keys_are_manifest_fields_or_allowed_extras() -> None:
    reg = get_registry()
    for p in PRESETS:
        manifest = reg.manifest(p.base_type)
        fields = {f.key: f for f in (*manifest.auth_fields, *manifest.config_fields)}
        for key in p.config:
            assert key in fields or key in EXTRA_CONFIG_KEYS, (p.id, key)
        if "records_path" in p.config:
            assert _is_receiver(p.base_type) and p.base_type != SourceType.SYSLOG, p.id
        if "severity_value_map" in p.config:
            assert _is_receiver(p.base_type), p.id


def test_no_preset_seeds_a_secret_field() -> None:
    reg = get_registry()
    for p in PRESETS:
        manifest = reg.manifest(p.base_type)
        secret = {f.key for f in (*manifest.auth_fields, *manifest.config_fields) if f.secret}
        assert not secret & set(p.config), p.id
        assert "preset_id" not in p.config and "role" not in p.config, p.id
        blob = json.dumps(p.model_dump(mode="json")).lower()
        for word in ("password", "api_key", "secret_access_key", "connection_string"):
            assert f'"{word}"' not in blob, (p.id, word)


def test_ceiling_or_map_never_both() -> None:
    for p in PRESETS:
        assert not (p.severity_scale_max is not None and "severity_value_map" in p.config), p.id
    with pytest.raises(ValueError):
        PRESETS[0].model_validate({**PRESETS[0].model_dump(mode="python"),
                                   "severity_scale_max": 10.0,
                                   "config": {"severity_value_map": {"1": 10}}})


def test_mapping_keys_allowed() -> None:
    for p in PRESETS:
        assert set(p.field_mapping) <= set(MAPPING_KEYS), p.id
        assert all(isinstance(v, str) and 1 <= len(v) <= 256 for v in p.field_mapping.values())


def test_pull_only_fields_are_on_pull_presets() -> None:
    for p in PRESETS:
        if p.base_type not in _PULL_TYPES:
            assert p.data_view_pattern is None, p.id
            assert p.evidence_fields_extra == (), p.id
    windows = find_preset("windows-security-elastic")
    assert windows is not None and windows.evidence_fields_extra == WINDOWS_EVIDENCE_FIELDS
    assert len(WINDOWS_EVIDENCE_FIELDS) == 12


def _texts(p) -> list[str]:
    return [p.name, p.vendor, p.summary, p.unmapped_note, p.verified_against, *p.steps, *p.warnings,
            *(link.label for link in p.links), *(link.publisher for link in p.links)]


def test_text_rules() -> None:
    for p in PRESETS:
        for text in _texts(p):
            check_text(text, p.id)
            assert "\u2014" not in text and "\u2013" not in text
        assert p.summary.endswith(".")
        if p.capability != "fields_mapped":
            assert p.unmapped_note
    for held in HELD_PRESETS:
        for text in (held.name, held.reason, held.follow_up):
            check_text(text, held.name)
    bad = ["a <b>bold</b> step", "see https://example.com", "see http://example.com",
           "one \u2014 two", "one \u2013 two", "run the " + "play" + "book", "the " + "tl" + "soc prefix",
           "tab\there", "odd `backtick", "bell\x07"]
    for text in bad:
        with pytest.raises(PresetTextError):
            check_text(text, "probe")


def test_links_allowlisted() -> None:
    for p in PRESETS:
        assert 1 <= len(p.links) <= 3
        for link in p.links:
            assert check_link(link.href), (p.id, link.href)
            if link.href.startswith("https://"):
                assert link.href.split("/")[2] in PRESET_LINK_HOSTS


# The rule both link checks share (KGD SPEC 5.2, SRC-D29): https, no user info, no port,
# no query string, a fragment allowed, a host on the list; SRC adds ``help:`` articles.
_LINK_TABLE: list[tuple[str, bool]] = [
    ("https://learn.microsoft.com/en-us/defender-xdr/streaming-api-event-hub", True),
    ("https://learn.microsoft.com/en-us/page#section", True),
    ("https://www.elastic.co/docs/reference/integrations/system", True),
    ("https://docs.fluentbit.io/manual/pipeline/outputs/http", True),
    ("https://vector.dev/docs/reference/configuration/sinks/http/", True),
    ("http://learn.microsoft.com/en-us/page", False),
    ("https://user@learn.microsoft.com/en-us/page", False),
    ("https://learn.microsoft.com:443/en-us/page", False),
    ("https://learn.microsoft.com/en-us/page?view=1", False),
    ("https://LEARN.microsoft.com/en-us/page", False),
    ("https://learn.microsoft.com./en-us/page", False),
    ("https://evil.example.com/page", False),
    ("https://learn.microsoft.com.evil.example/page", False),
    ("javascript:alert(1)", False),
    ("https://learn.microsoft.com/a b", False),
    ("https://learn.microsoft.com/page#a/b", False),
    ("https://learn.microsoft.com/a'b", False),
    ('https://learn.microsoft.com/a"b', False),
    ("https://learn.microsoft.com/<x>", False),
    ("https://learn.microsoft.com/a\\b", False),
    ("https://learn.microsoft.com/a`b", False),
    ("https://learn.microsoft.com/caf\u00e9", False),
    ("https://learn.microsoft.com", True),
    ("help:sources/presets", True),
    ("help:sources/http-syslog#publish-the-port", True),
    ("help:../etc/passwd", False),
    ("help:sources/presets?x=1", False),
    ("", False),
]


def test_link_rule_matches_key_guides() -> None:
    for href, expected in _LINK_TABLE:
        assert check_link(href) is expected, href
    generator = REPO / "scripts" / "build_key_guides.py"
    # KGD part 1 has shipped: a moved generator fails here rather than skipping (TST-4).
    assert generator.exists(), "the key guides generator moved; update this path"
    spec = importlib.util.spec_from_file_location("_kgd_generator", generator)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    assert hasattr(module, "LINK_HOSTS"), "build_key_guides.py no longer exposes LINK_HOSTS"
    assert callable(getattr(module, "check_href", None)), "build_key_guides.py no longer exposes check_href"
    shared = {"www.elastic.co", "learn.microsoft.com", "docs.fluentbit.io", "vector.dev"}
    assert shared <= set(module.LINK_HOSTS) and shared <= PRESET_LINK_HOSTS
    for href, expected in _LINK_TABLE:
        if href.startswith("help:") or not href.startswith("https://"):
            continue
        try:
            got = module.check_href(href, file="presets", path="links") == href
        except module.GuideError:
            got = False
        assert got is expected, href


def test_samples_use_documentation_addresses() -> None:
    ip_re = re.compile(r"(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])")
    host_re = re.compile(r"[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?:com|net|org|io)\b")
    vendor_services = ("amazonaws.com", "googleapis.com")
    for p in PRESETS:
        assert 1 <= len(p.sample.encode("utf-8")) <= 2048, p.id
        for found in ip_re.findall(p.sample):
            addr = ipaddress.ip_address(found)
            assert any(addr in net for net in _DOC_NETS), (p.id, found)
        for host in host_re.findall(p.sample):
            host = host.lower()
            assert host == "example.com" or host.endswith(".example.com") or host.endswith(vendor_services), (p.id, host)
        for email_domain in re.findall(r"[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})", p.sample):
            assert email_domain == "example.com", (p.id, email_domain)


def test_verified_on_is_a_date_no_later_than_today() -> None:
    today = date.today()
    for p in PRESETS:
        assert date.fromisoformat(p.verified_on) <= today, p.id


def test_verified_against_continues_the_stamp_sentence() -> None:
    """The Console prints "Verified on {day} against {verified_against}." (SRC2 review X9)."""
    for p in PRESETS:
        assert p.verified_against.split()[0] not in {"A", "An", "Both", "The", "These", "This"}, p.id
    capitalised = PRESETS[0].model_copy().model_dump()
    capitalised["verified_against"] = "Both pages of the guide"
    with pytest.raises(ValueError, match="lower case"):
        type(PRESETS[0])(**capitalised)


def test_serialised_size_cap() -> None:
    assert presets_json_size() <= 49_152


def test_syslog_presets_step_one_names_their_port_and_protocol() -> None:
    ports: list[tuple[int, str]] = []
    for p in PRESETS:
        if p.base_type != SourceType.SYSLOG:
            continue
        port = int(p.config["port"])
        protocol = str(p.config["protocol"]).upper()
        assert 1024 < port < 65536, p.id
        assert f"publishes {protocol} port {port}" in p.steps[0], p.id
        ports.append((port, protocol))
    assert len({port for port, _ in ports}) == len(ports), "each syslog preset seeds its own port"


def test_asa_preset_is_udp_and_warns_about_permit_hostdown() -> None:
    asa = find_preset("cisco-asa-syslog")
    assert asa is not None
    assert asa.config["protocol"] == "udp"
    assert asa.capability == "message_only"
    assert any("`logging permit-hostdown`" in w for w in asa.warnings)


def test_cef_and_leef_presets_pin_their_format() -> None:
    for p in PRESETS:
        if "CEF" in p.name or "cef" in p.keywords:
            assert p.config.get("format_hint") == "cef", p.id
        if "LEEF" in p.name:
            assert p.config.get("format_hint") == "leef", p.id


def test_palo_alto_cef_is_held_and_not_shipped() -> None:
    """SIGNOFF S11 (SRC-D30): the vendor no longer supports CEF on current PAN-OS."""
    assert find_preset("paloalto-firewall-cef") is None
    assert any(h.name.startswith("Palo Alto Networks") for h in HELD_PRESETS)
    assert any(h.name.startswith("CrowdStrike Falcon SIEM") for h in HELD_PRESETS)


def test_presets_for_and_find_preset_return_copies() -> None:
    first = presets_for(SourceType.SYSLOG)
    second = presets_for("syslog")
    assert [p.id for p in first] == [p.id for p in second]
    first[0].config["port"] = 1
    assert presets_for(SourceType.SYSLOG)[0].config["port"] != 1
    found = find_preset(first[0].id)
    assert found is not None and found is not presets_mod._BY_ID[found.id]
    found.config.clear()
    assert presets_mod._BY_ID[found.id].config
    assert find_preset("no-such-preset") is None and find_preset(None) is None and find_preset(5) is None


def test_no_engine_module_reads_preset_id() -> None:
    """#3: a preset changes what a source is configured with, never a decision."""
    for folder in ("engine", "agents", "llm", "tools"):
        for path in (APP / folder).rglob("*.py"):
            assert "preset_id" not in path.read_text(encoding="utf-8"), path


# --------------------------------------------------------------------------- #
# Manifests (SRC SPEC 3.2)
# --------------------------------------------------------------------------- #
def test_manifests_carry_their_presets() -> None:
    reg = get_registry()
    listed = {m.source_type: [p.id for p in m.presets] for m in reg.manifests()}
    for st, ids in listed.items():
        assert ids == [p.id for p in PRESETS if p.base_type == st], st
    assert sum(len(ids) for ids in listed.values()) == len(PRESETS)
    one = reg.manifest(SourceType.SYSLOG)
    assert [p.id for p in one.presets] == [p.id for p in PRESETS if p.base_type == SourceType.SYSLOG]


def test_manifest_presets_are_copies() -> None:
    reg = get_registry()
    first = reg.manifest(SourceType.SYSLOG)
    second = reg.manifest(SourceType.SYSLOG)
    first.presets[0].config["port"] = 1
    first.presets[0].field_mapping["rule_field"] = "changed"
    assert second.presets[0].config["port"] != 1
    assert presets_mod._BY_ID[first.presets[0].id].config["port"] != 1
    assert "changed" not in presets_mod._BY_ID[first.presets[0].id].field_mapping.values()


def test_plugin_manifest_has_no_presets() -> None:
    from app.connectors.base import ConnectorManifest, PullConnector
    from app.connectors.registry import ConnectorRegistry

    class _PluginSyslog(PullConnector):
        source_type = SourceType.SYSLOG

        @classmethod
        def manifest(cls) -> ConnectorManifest:
            return ConnectorManifest(source_type=SourceType.SYSLOG, display_name="Plugin syslog")

    reg = ConnectorRegistry()
    reg.register(_PluginSyslog)
    assert reg.manifest(SourceType.SYSLOG).presets == []


def test_records_path_field_added_to_payload_receivers_not_syslog() -> None:
    from app.connectors.receivers.common import PayloadReceiver

    reg = get_registry()
    for m in reg.manifests():
        cls = reg.get(m.source_type)
        keys = [f.key for f in (*m.auth_fields, *m.config_fields)]
        if issubclass(cls, PayloadReceiver) and m.source_type != SourceType.SYSLOG:
            assert keys.count("records_path") == 1, m.source_type
            field = next(f for f in m.config_fields if f.key == "records_path")
            assert field.label == "Records list field" and field.group == "Format"
            assert field.default == "" and not field.secret
            check_text(field.help, "records path help")
        else:
            assert "records_path" not in keys, m.source_type


def test_get_connectors_lists_presets(client) -> None:
    body = client.get("/api/connectors").json()
    rows = body["connectors"] if isinstance(body, dict) else body
    by_type = {row["source_type"]: row for row in rows}
    assert [p["id"] for p in by_type["syslog"]["presets"]] == [
        p.id for p in PRESETS if p.base_type == SourceType.SYSLOG]
    assert by_type["hec"]["presets"] == []
    assert len(json.dumps([r["presets"] for r in rows])) <= 49_152


# --------------------------------------------------------------------------- #
# Samples parse as the preset says (SRC SPEC 13.1)
# --------------------------------------------------------------------------- #
T0 = 1_797_933_600_000  # 2026-12-22T10:00:00Z, every sample's own time

#: preset id -> [(ip, user, host, rule, rule name, severity id, time source)], one per event.
EXPECTED_PARSE: dict[str, list[tuple]] = {
    "fortinet-fortigate-cef": [("198.51.100.7", None, None, "16384", "utm:ips signature dropped", 4, "message")],
    "checkpoint-log-exporter-cef": [("198.51.100.7", "alice", "cp-gw1", "Log", "Drop", 3, "message")],
    "cisco-asa-syslog": [(None, None, None, None, None, 1, "received")],
    "defender-xdr-eventhubs": [("198.51.100.7", "alice", "ws-042.example.com",
                                "AdvancedHunting-DeviceNetworkEvents", "ConnectionSuccess", 1, "record")],
    "entra-id-eventhubs": [("198.51.100.7", "alice@example.com", None, "Sign-in activity",
                            "Sign-in activity", 1, "record")],
    "aws-guardduty-s3": [("198.51.100.7", None, "i-0abc123", "UnauthorizedAccess:EC2/SSHBruteForce",
                          "198.51.100.7 is performing SSH brute force attacks against i-0abc123.", 3, "record")],
    "aws-cloudtrail-s3": [
        ("198.51.100.7", "arn:aws:iam::111122223333:user/alice", None, "CreateAccessKey", "CreateAccessKey", 1, "record"),
        ("203.0.113.9", "arn:aws:iam::111122223333:user/bob", None, "ConsoleLogin", "ConsoleLogin", 1, "record"),
    ],
    "gcp-audit-pubsub": [("198.51.100.7", "alice@example.com", None, "google.iam.admin.v1.CreateServiceAccountKey",
                          "google.iam.admin.v1.CreateServiceAccountKey", 1, "record")],
    "azure-resource-logs-eventhubs": [("198.51.100.7", None, None, "VaultGet", "VaultGet", 1, "record")],
    "suricata-eve-http": [("198.51.100.7", None, "sensor-1", "2018358",
                           "ET HUNTING GENERIC SUSPICIOUS POST to Dotted Quad with Fake Browser 1", 2, "record")],
    "zeek-json-http": [("198.51.100.7", None, None, None, None, 1, "record")],
    "generic-cef-syslog": [("198.51.100.7", "alice", "sensor1", "1001", "Suspicious login", 4, "message")],
    "generic-leef-syslog": [("198.51.100.7", "alice", None, "LoginFailed", None, 3, "message")],
    "ecs-json-kafka": [("198.51.100.7", "alice", "ws-042", "R-1001", "Encoded PowerShell", 4, "record")],
    "log-shipper-http": [("198.51.100.7", "root", "web-1", None, None, 1, "record")],
}

_PUSH_PRESETS = [p for p in PRESETS if get_registry().is_receiver(p.base_type)]


def _preset_receiver(p):
    from app.config import Preferences, SourceInstance

    reg = get_registry()
    manifest = reg.manifest(p.base_type)
    # As the Console applies a preset (SRC SPEC 6.2): the mapping goes to the draft's
    # mappings, which ``saveDraft`` writes as top-level config keys (Round 19 S12), and a
    # push preset's role goes to ``config.role``.
    config = {**p.config, **p.field_mapping, "role": p.role}
    source = SourceInstance(id="preset-src", source_type=p.base_type, ingest_mode=manifest.ingest_modes[0],
                            config=config, severity_scale_max=p.severity_scale_max)
    receiver = reg.get(p.base_type)(config=config, connector_id="preset-src")
    return receiver, Preferences(sources=[source])


def _preset_records(receiver, p):
    from app.connectors.receivers.webhook import WebhookReceiver

    if isinstance(receiver, WebhookReceiver):
        from app.connectors.receivers.webhook import _ctype_hint

        hint = receiver._hint() or _ctype_hint({"content-type": p.sample_content_type or ""})
        return receiver._records_with_hint(receiver._preprocess(p.sample.encode("utf-8")), hint)
    return receiver._records(p.sample)


@pytest.mark.parametrize("preset", _PUSH_PRESETS, ids=[p.id for p in _PUSH_PRESETS])
def test_every_push_preset_sample_parses_as_expected(preset) -> None:
    assert preset.id in EXPECTED_PARSE, f"add {preset.id} to EXPECTED_PARSE"
    receiver, prefs = _preset_receiver(preset)
    out = receiver.normalise_ocsf(receiver.prepare_records(_preset_records(receiver, preset)), prefs)
    got = [(ev.ip, ev.user, ev.host, ev.rule_uid, ev.finding_title, ev.severity_id, source) for ev, source in out]
    assert got == EXPECTED_PARSE[preset.id]
    for ev, source in out:
        if source in ("record", "message"):
            assert T0 <= ev.time < T0 + 60_000, preset.id


def test_expected_parse_table_names_only_shipped_presets() -> None:
    assert set(EXPECTED_PARSE) == {p.id for p in _PUSH_PRESETS}


def test_preset_select_values_are_manifest_options() -> None:
    reg = get_registry()
    for p in PRESETS:
        manifest = reg.manifest(p.base_type)
        fields = {f.key: f for f in (*manifest.auth_fields, *manifest.config_fields)}
        for key, value in p.config.items():
            field = fields.get(key)
            if field is not None and field.type == "select":
                assert value in (field.options or []), (p.id, key, value)


def test_guardduty_update_is_the_same_event() -> None:
    from app.engine.case_members import merge_members
    from app.models import Cluster, Entity
    from app.constants import EntityType

    preset = find_preset("aws-guardduty-s3")
    receiver, prefs = _preset_receiver(preset)
    finding = json.loads(preset.sample)
    [first] = receiver.parse(json.dumps(finding), prefs)
    finding.update(updatedAt="2026-12-22T11:00:00.000Z")
    finding["service"]["count"] = 7
    [update] = receiver.parse(json.dumps(finding), prefs)
    assert update.id == first.id and update.event_key() == first.event_key()

    def _cluster(ev):
        return Cluster(signature="gd", entity=Entity(type=EntityType.IP, value="198.51.100.7"),
                       group_by=EntityType.IP, member_event_ids=[ev.id], member_event_keys=[ev.event_key()],
                       member_events=[ev], count=1)

    opened = merge_members(None, _cluster(first))
    assert opened.added == 1
    case = SimpleNamespace(member_event_keys=opened.keys, member_event_ids=opened.ids,
                           member_event_millis=opened.millis, member_floor_millis=0, member_count=opened.count)
    again = merge_members(case, _cluster(update))
    assert again.added == 0 and again.count == 1


def test_windows_sample_maps_through_ecs() -> None:
    from app.config import Preferences
    from app.models import RawEvent

    preset = find_preset("windows-security-elastic")
    prefs = Preferences().model_copy(update=dict(preset.field_mapping))
    event = RawEvent.from_hit({"_id": "w1", "_index": "logs-system.security-default",
                               "_source": json.loads(preset.sample)}, prefs)
    assert (event.rule, event.rule_name, event.ip, event.user, event.host) == (
        "4768", "kerberos-authentication-ticket-requested", "198.51.100.7", "alice", "dc-01")
    assert event.timestamp_millis == T0
    assert preset.data_view_pattern == "logs-system.security-*,winlogbeat-*"


# --------------------------------------------------------------------------- #
# The Help Center page lists every preset from the data (SRC SPEC 14)
# --------------------------------------------------------------------------- #
PRESETS_PAGE = REPO / "docs" / "sources" / "presets.md"
_TABLE_START = "<!-- Generated from backend/app/connectors/presets.py; test_connector_presets keeps it current. -->"
_TABLE_END = "<!-- End of the generated tables. -->"
_CAPABILITY_WORDS = {"fields_mapped": "Fields mapped", "partly_mapped": "Partly mapped", "message_only": "Message only"}
_ROLE_WORDS = {"alerts": "Alerts", "events": "Events"}


def _syslog_port(p) -> str:
    """``5515/tcp`` for a syslog preset, blank for any other."""
    if p.base_type != SourceType.SYSLOG:
        return ""
    return f"{p.config['port']}/{p.config['protocol']}"


def _day_text(iso_day: str) -> str:
    """``2026-12-22`` as ``22 December 2026``, the Help Center's date form."""
    day = date.fromisoformat(iso_day)
    return f"{day.day} {day.strftime('%B')} {day.year}"


def render_presets_tables() -> str:
    """The generated block of ``docs/sources/presets.md``, from :data:`PRESETS`."""
    reg = get_registry()
    lines = [_TABLE_START, "",
             "| Preset | Connector | Syslog port | Records are | Maps | Checked on | Vendor page |",
             "| --- | --- | --- | --- | --- | --- | --- |"]
    for p in PRESETS:
        link = p.links[0]
        page = "Your product's own guide" if link.href.startswith("help:") else f"[{link.label}]({link.href})"
        lines.append(f"| {p.name} | {reg.manifest(p.base_type).display_name} | {_syslog_port(p)} | "
                     f"{_ROLE_WORDS[p.role]} | {_CAPABILITY_WORDS[p.capability]} | "
                     f"{_day_text(p.verified_on)} | {page} |")
    lines += ["", f"{len(PRESETS)} presets ship in this release.", "", "### Held presets", "",
              "| Product | Why it is held | Follow-up |", "| --- | --- | --- |"]
    for held in HELD_PRESETS:
        lines.append(f"| {held.name} | {held.reason} | {held.follow_up} |")
    lines += ["", _TABLE_END]
    return "\n".join(lines)


def test_docs_presets_page_lists_every_preset() -> None:
    text = PRESETS_PAGE.read_text(encoding="utf-8")
    start = text.index(_TABLE_START)
    end = text.index(_TABLE_END) + len(_TABLE_END)
    assert text[start:end] == render_presets_tables(), (
        "docs/sources/presets.md is out of date; rewrite its generated block with "
        "`cd backend && python -m tests.test_connector_presets --write`")


def write_presets_page() -> None:
    """Rewrite the generated block of ``docs/sources/presets.md`` in place."""
    text = PRESETS_PAGE.read_text(encoding="utf-8")
    start = text.index(_TABLE_START)
    end = text.index(_TABLE_END) + len(_TABLE_END)
    PRESETS_PAGE.write_text(text[:start] + render_presets_tables() + text[end:], encoding="utf-8")


def _syslog_ports() -> dict[str, str]:
    return {p.id: _syslog_port(p) for p in PRESETS if p.base_type == SourceType.SYSLOG}


def test_written_syslog_ports_match_the_presets() -> None:
    """SRC-D18: the ports the prose repeats (DEPLOY.md 3.6, the presets page and the
    syslog page) are the ones the presets seed."""
    ports = _syslog_ports()
    assert ports, "no syslog presets"
    numbers = sorted(int(v.split("/")[0]) for v in ports.values())
    deploy = (REPO / "DEPLOY.md").read_text(encoding="utf-8")
    sentence = deploy[deploy.index("The syslog vendor presets"):]
    sentence = sentence[:sentence.index("Publish only the")]
    assert sorted(re.findall(r"\b(\d{4,5}/(?:tcp|udp))\b", sentence)) == sorted(ports.values())
    span = f"{numbers[0]} to {numbers[-1]}"
    assert numbers == list(range(numbers[0], numbers[-1] + 1)), "the ports are no longer one range"
    presets_page = PRESETS_PAGE.read_text(encoding="utf-8")
    assert f"({span})" in presets_page
    syslog_page = (REPO / "docs" / "sources" / "http-syslog.md").read_text(encoding="utf-8")
    assert f"ports {span}" in syslog_page
    forti = ports["fortinet-fortigate-cef"]
    number, protocol = forti.split("/")
    assert f"`{number}:{number}/{protocol}` for the FortiGate preset" in syslog_page
    assert f"FortiGate {forti}" in deploy


if __name__ == "__main__":  # pragma: no cover - a maintainer command
    import sys

    if sys.argv[1:] == ["--write"]:
        write_presets_page()
    else:
        print(render_presets_tables())

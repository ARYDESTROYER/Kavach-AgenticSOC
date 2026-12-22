"""Round 21 (SRC part 1): vendor presets as data (SRC SPEC 3.1 to 3.3, 5, 13.1).

Every rule a preset must hold is checked against the data itself, so a preset added,
changed or moved to held keeps every count, page and test in step with ``PRESETS``.
"""

from __future__ import annotations

import importlib.util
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
    if not generator.exists():
        pytest.skip("the key guides generator is not in this tree yet (KGD part 1)")
    spec = importlib.util.spec_from_file_location("_kgd_generator", generator)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    kgd_hosts = set(getattr(module, "LINK_HOSTS", ()) or ())
    shared = {"www.elastic.co", "learn.microsoft.com", "docs.fluentbit.io", "vector.dev"}
    assert shared <= kgd_hosts and shared <= PRESET_LINK_HOSTS
    rule = next((getattr(module, name) for name in ("check_link", "link_ok", "check_href", "valid_link")
                 if callable(getattr(module, name, None))), None)
    if rule is None:
        return
    for href, expected in _LINK_TABLE:
        if href.startswith("help:") or not href.startswith("https://"):
            continue
        try:
            got = bool(rule(href))
        except Exception:  # noqa: BLE001 - a raising rule refuses the link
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

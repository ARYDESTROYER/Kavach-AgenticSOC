"""Vendor presets: named starting points over connectors Agentic SOC already ships.

Round 21 (SRC part 1). A preset is static, trusted data authored here: a product name,
the connector it starts from, the non-secret config it seeds (format, port, records
list field, severity values), the field mapping, the severity ladder, the steps on the
vendor's side, a synthetic sample and the pages it was checked against. It is listed on
its base connector's manifest (``ConnectorManifest.presets``) and applied by the
Console to a draft the person sees and can change before saving; the server only
validates ``config.preset_id`` at create and applies one seed it alone can compute
(the Windows evidence fields, SRC-D16).

Nothing here is a secret, nothing here reaches a model, and no engine module reads a
``preset_id`` (#3): a preset changes what a source is configured with, never how a case
is decided. Text is validated at import (no markup, no URLs in text, no em or en
dashes, no retired word, no compatibility prefix), so a bad edit fails every test run.

This module imports only ``constants`` and Pydantic, so ``connectors/base.py`` can
import it without a cycle.
"""

from __future__ import annotations

import json
import re
from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from ..constants import SourceType

PresetCategory = Literal[
    "firewall", "endpoint", "identity", "cloud_audit", "threat_finding",
    "ids", "network_monitor", "host_events", "structured_log", "log_pipeline",
]
PresetCapability = Literal["fields_mapped", "partly_mapped", "message_only"]
PresetRole = Literal["alerts", "events"]

#: The field mapping keys a preset may seed (the push receivers' and the Elasticsearch
#: connector's mapping keys, in one order).
MAPPING_KEYS: tuple[str, ...] = (
    "time_field", "source_ip_field", "user_field", "host_field",
    "rule_field", "rule_name_field", "severity_field", "message_field",
)

#: Config keys a preset may seed beyond its base manifest's non-secret fields.
EXTRA_CONFIG_KEYS: frozenset[str] = frozenset({"records_path", "severity_value_map"})

#: Vendor documentation hosts a preset link may point at. A new host is a reviewed edit
#: here. The rule is KGD SPEC 5.2's (https, no user info, no port, no query string, a
#: fragment allowed); the host set is SRC's (SRC-D29).
PRESET_LINK_HOSTS: frozenset[str] = frozenset({
    "docs.paloaltonetworks.com", "docs.fortinet.com", "sc1.checkpoint.com",
    "www.cisco.com", "docs.aws.amazon.com", "docs.cloud.google.com",
    "learn.microsoft.com", "docs.suricata.io", "docs.zeek.org", "www.elastic.co",
    "docs.fluentbit.io", "vector.dev",
})

#: The Windows Security preset's evidence fields (SRC-D16), written ahead of the global
#: list when a source is created from that preset without its own list.
WINDOWS_EVIDENCE_FIELDS: tuple[str, ...] = (
    "event.code",
    "winlog.logon.type",
    "winlog.event_data.LogonType",
    "winlog.event_data.SubjectUserName",
    "winlog.event_data.TargetUserName",
    "winlog.event_data.TargetSid",
    "winlog.event_data.MemberName",
    "winlog.event_data.MemberSid",
    "winlog.event_data.ServiceName",
    "winlog.event_data.PreAuthType",
    "winlog.event_data.Status",
    "winlog.event_data.TicketEncryptionType",
)

_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{2,62}$")
_HELP_LINK_RE = re.compile(r"^help:[A-Za-z0-9_/-]+(?:#[A-Za-z0-9_/-]+)?$")
#: KGD SPEC 5.2 (``check_href`` in ``scripts/build_key_guides.py``), byte for byte:
#: https, an authority, an optional path with no query, an optional fragment of letters,
#: digits, dots, underscores and hyphens.
_HTTPS_LINK_RE = re.compile(r"https://([^/?#]+)(/[^?#\s]*)?(#[A-Za-z0-9._-]*)?")
_UNSAFE_LINK_CHARS = "<>\"'\\`"
_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_RETIRED_WORD = "play" + "book"
_COMPAT_PREFIX = "tl" + "soc"
_DASHES = ("\u2013", "\u2014")


class PresetTextError(ValueError):
    """A preset's trusted copy broke a text rule (a programming error)."""


def check_text(value: str, where: str) -> str:
    """Enforce the preset text rules on one piece of trusted copy; returns it unchanged.

    No ``<`` or ``>``, no ``http://`` or ``https://``, no em or en dash, no retired word,
    no compatibility prefix, no tab or other control character, and an even number of
    backticks (a backtick pair marks a code span and nothing else)."""
    if not isinstance(value, str):
        raise PresetTextError(f"{where}: not text")
    lowered = value.lower()
    problems: list[str] = []
    if "<" in value or ">" in value:
        problems.append("markup characters")
    if "http://" in lowered or "https://" in lowered:
        problems.append("a URL")
    if any(d in value for d in _DASHES):
        problems.append("an em or en dash")
    if _RETIRED_WORD in lowered:
        problems.append("the retired word")
    if _COMPAT_PREFIX in lowered:
        problems.append("the compatibility prefix")
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in value):
        problems.append("a control character")
    if value.count("`") % 2:
        problems.append("an odd number of backticks")
    if problems:
        raise PresetTextError(f"{where}: {', '.join(problems)}")
    return value


def check_link(href: Any) -> bool:
    """True when ``href`` may be shown as a preset link.

    Either an ``https://`` address under KGD SPEC 5.2's rule (no user info, no port, no
    query string, a fragment of letters, digits, ``.``, ``_`` and ``-``, printable ASCII
    only and none of ``< > " ' \\`` or a backtick) on a host in
    :data:`PRESET_LINK_HOSTS`, or ``help:`` followed by a Help Center article path
    (letters, digits, ``/``, ``-``, ``_`` and an optional ``#`` fragment of the same
    characters), which the Console resolves to the bundled Help Center. Total: never
    raises."""
    if not isinstance(href, str) or not href or len(href) > 400:
        return False
    if any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in href):
        return False
    if href.startswith("help:"):
        return bool(_HELP_LINK_RE.match(href))
    match = _HTTPS_LINK_RE.fullmatch(href)
    if match is None:
        return False
    authority = match.group(1)
    if "@" in authority or ":" in authority or authority not in PRESET_LINK_HOSTS:
        return False
    return all("!" <= ch <= "~" and ch not in _UNSAFE_LINK_CHARS for ch in href)


class PresetLink(BaseModel):
    """One page a preset was checked against, shown as a link beside its steps."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    label: str = Field(min_length=1, max_length=120)
    href: str
    publisher: str = Field(min_length=1, max_length=60)

    @model_validator(mode="after")
    def _rules(self) -> "PresetLink":
        check_text(self.label, "link label")
        check_text(self.publisher, "link publisher")
        if not check_link(self.href):
            raise ValueError(f"link {self.href!r} is not an allowed preset link")
        return self


# First words that would be capitalised mid-sentence after "Verified on {day} against".
_SENTENCE_STARTS = frozenset({"A", "An", "Both", "The", "These", "This"})


class ConnectorPreset(BaseModel):
    """A named starting point over one connector (SRC SPEC 3.1)."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str
    name: str = Field(min_length=1, max_length=80)
    vendor: str = Field(min_length=1, max_length=60)
    category: PresetCategory
    base_type: SourceType
    summary: str = Field(min_length=1, max_length=160)
    capability: PresetCapability
    unmapped_note: str = Field(default="", max_length=240)
    keywords: tuple[str, ...] = Field(default=(), max_length=12)
    config: dict[str, Any] = Field(default_factory=dict)
    field_mapping: dict[str, str] = Field(default_factory=dict)
    severity_scale_max: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    role: PresetRole
    data_view_pattern: str | None = None
    evidence_fields_extra: tuple[str, ...] = Field(default=(), max_length=20)
    steps: tuple[str, ...] = Field(min_length=1, max_length=8)
    warnings: tuple[str, ...] = Field(default=(), max_length=3)
    sample: str
    sample_content_type: str | None = None
    links: tuple[PresetLink, ...] = Field(min_length=1, max_length=3)
    verified_on: str
    verified_against: str = Field(min_length=1, max_length=160)

    @field_validator("id")
    @classmethod
    def _id(cls, value: str) -> str:
        if not _ID_RE.match(value):
            raise ValueError(f"preset id {value!r} is not well formed")
        return value

    @model_validator(mode="after")
    def _rules(self) -> "ConnectorPreset":
        where = f"preset {self.id}"
        for label, text in (("name", self.name), ("vendor", self.vendor),
                            ("summary", self.summary), ("unmapped note", self.unmapped_note),
                            ("verified against", self.verified_against)):
            check_text(text, f"{where} {label}")
        if not self.summary.endswith("."):
            raise ValueError(f"{where}: the summary ends with a full stop")
        # The Console prints "Verified on {day} against {verified_against}.", so the text goes on
        # the sentence: a common first word is lower case ("both pages", "the CEF parser").
        words = self.verified_against.split()
        if words and words[0] in _SENTENCE_STARTS:
            raise ValueError(f"{where}: verified_against continues a sentence, so it starts in lower case")
        for i, step in enumerate(self.steps, 1):
            if not 1 <= len(step) <= 400:
                raise ValueError(f"{where}: step {i} is 1 to 400 characters")
            check_text(step, f"{where} step {i}")
        for i, warning in enumerate(self.warnings, 1):
            if not 1 <= len(warning) <= 240:
                raise ValueError(f"{where}: warning {i} is 1 to 240 characters")
            check_text(warning, f"{where} warning {i}")
        if self.capability != "fields_mapped" and not self.unmapped_note:
            raise ValueError(f"{where}: a partly mapped or message only preset says what is not mapped")
        for word in self.keywords:
            if not 1 <= len(word) <= 40 or word != word.lower():
                raise ValueError(f"{where}: keyword {word!r} is 1 to 40 lower case characters")
            check_text(word, f"{where} keyword")
        for key, path in self.field_mapping.items():
            if key not in MAPPING_KEYS:
                raise ValueError(f"{where}: mapping key {key!r} is not allowed")
            if not isinstance(path, str) or not 1 <= len(path) <= 256:
                raise ValueError(f"{where}: mapping {key} is a field path of 1 to 256 characters")
        if "preset_id" in self.config or "role" in self.config:
            raise ValueError(f"{where}: preset_id and role are never in a preset's config")
        if self.severity_scale_max is not None and "severity_value_map" in self.config:
            raise ValueError(f"{where}: a preset seeds a ceiling or a severity map, never both")
        if not self.evidence_fields_extra == tuple(dict.fromkeys(self.evidence_fields_extra)):
            raise ValueError(f"{where}: evidence fields are unique")
        if not 1 <= len(self.sample.encode("utf-8")) <= 2048:
            raise ValueError(f"{where}: the sample is 1 to 2,048 bytes")
        if not _ISO_DATE_RE.match(self.verified_on):
            raise ValueError(f"{where}: verified_on is an ISO date")
        date.fromisoformat(self.verified_on)
        return self


class HeldPreset(BaseModel):
    """A preset not shipped this release, with its reason and the follow-up (SRC 5.4)."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str = Field(min_length=1, max_length=80)
    reason: str = Field(min_length=1, max_length=240)
    follow_up: str = Field(min_length=1, max_length=120)

    @model_validator(mode="after")
    def _rules(self) -> "HeldPreset":
        for label, text in (("name", self.name), ("reason", self.reason), ("follow-up", self.follow_up)):
            check_text(text, f"held preset {self.name} {label}")
        return self


_VERIFIED_ON = "2026-12-22"
_HTTP_TLS = "Turn TLS on when this source's address starts with https."


def _help_link() -> PresetLink:
    return PresetLink(label="Vendor presets", href="help:sources/presets",
                      publisher="Agentic SOC Help Center")


def _syslog_step_one(protocol: str, port: int) -> str:
    return (f"Make sure the Agentic SOC backend publishes {protocol} port {port}. "
            "The Help Center page HTTP and syslog sources shows how.")


def _fluent_bit_http() -> PresetLink:
    return PresetLink(label="HTTP output",
                      href="https://docs.fluentbit.io/manual/pipeline/outputs/http",
                      publisher="Fluent Bit documentation")


#: Severity values are written as the score a push event is stored at (integration ruling
#: I1). A push event keeps its OCSF level's score, so on the one product ladder
#: (``engine/priority.py``, 74/48/22/8) a value below 15 is stored at 10 and reads Low, 15 to
#: 39 at 30 (Medium), 40 to 69 at 50 (High) and 70 or more at 75 or 90 (Critical). No value
#: reads Info in this release. Each map sends a vendor's level to the band of its own name;
#: ``tests/test_preset_severity_bands.py`` pins every key from the receiver to the routing signal.
_LOW, _MEDIUM, _HIGH, _CRITICAL, _CRITICAL_TOP = 10.0, 30.0, 50.0, 75.0, 90.0


def _cef_number_score(n: int) -> float:
    """The CEF scale's names for its numbers: 0 to 3 Low, 4 to 6 Medium, 7 and 8 High, and
    9 and 10 Very-High, the top of the scale, which reads Critical."""
    if n <= 3:
        return _LOW
    if n <= 6:
        return _MEDIUM
    if n <= 8:
        return _HIGH
    return _CRITICAL


_CEF_NUMBERS: dict[str, float] = {str(n): _cef_number_score(n) for n in range(11)}

PRESETS: tuple[ConnectorPreset, ...] = (
    # ------------------------------------------------------------------ Firewalls
    ConnectorPreset(
        id="fortinet-fortigate-cef",
        name="Fortinet FortiGate (CEF)",
        vendor="Fortinet",
        category="firewall",
        base_type=SourceType.SYSLOG,
        summary="FortiGate logs in CEF over syslog, with the time read from each log.",
        capability="partly_mapped",
        unmapped_note=("The rule is the last five digits of the log ID and the rule name is the "
                       "log type and subtype. The user and host are set only when the log carries them."),
        keywords=("fortinet", "fortigate", "fortios", "firewall", "cef"),
        config={"protocol": "tcp", "port": 5515, "framing": "auto", "format_hint": "cef"},
        severity_scale_max=8.0,
        role="events",
        steps=(
            _syslog_step_one("TCP", 5515),
            "Open the FortiGate CLI and run `config log syslogd setting`.",
            ("Run `set status enable`, `set server` with this Agentic SOC host, `set port 5515`, "
             "`set mode reliable` (TCP), `set format cef`, then `end`."),
            "Choose the logs to send with `config log syslogd filter`, setting the severity and the log types.",
        ),
        warnings=("FortiOS 8.0 adds a custom log format. Keep CEF for this preset.",),
        sample=("<189>Dec 22 10:00:00 fgt1 CEF: 0|Fortinet|Fortigate|v7.4.4|16384|utm:ips signature dropped|7|"
                "deviceExternalId=FGT60F0000000000 FTNTFGTeventtime=1797933600000000000 FTNTFGTtz=+0000 "
                "FTNTFGTlogid=0419016384 cat=signature FTNTFGTsubtype=ips FTNTFGTlevel=alert "
                "src=198.51.100.7 dst=10.0.0.5 spt=50123 dpt=443 proto=6 act=dropped "
                "cs1=Example.Exploit.Test cs1Label=attack"),
        links=(PresetLink(label="config log syslogd setting (FortiOS 7.4.1 CLI reference)",
                          href=("https://docs.fortinet.com/document/fortigate/7.4.1/cli-reference/"
                                "409620/config-log-syslogd-setting"),
                          publisher="Fortinet documentation"),),
        verified_on=_VERIFIED_ON,
        verified_against=("FortiOS 7.4.1 CLI reference (format cef, mode reliable), CEF priority levels "
                          "(8 highest), CEF examples carrying FTNTFGTeventtime"),
    ),
    ConnectorPreset(
        id="checkpoint-log-exporter-cef",
        name="Check Point Log Exporter (CEF)",
        vendor="Check Point",
        category="firewall",
        base_type=SourceType.SYSLOG,
        summary="Check Point logs from Log Exporter in CEF over syslog, with the time read from each log.",
        capability="partly_mapped",
        unmapped_note=("The rule is the event class or action in the CEF header and the rule name is "
                       "the header name. The user and host are set only when the log carries them."),
        keywords=("check point", "checkpoint", "log exporter", "firewall", "cef"),
        config={
            "protocol": "tcp", "port": 5516, "framing": "auto", "format_hint": "cef",
            "severity_value_map": {
                **_CEF_NUMBERS,
                "unknown": _LOW, "informational": _LOW, "low": _LOW, "medium": _MEDIUM,
                "high": _HIGH, "very-high": _CRITICAL, "critical": _CRITICAL_TOP,
            },
        },
        role="events",
        steps=(
            _syslog_step_one("TCP", 5516),
            "On the Management Server or Log Server, open Expert mode.",
            ("Run `cp_log_export add name agentic-soc target-server` with this Agentic SOC host, "
             "then `target-port 5516 protocol tcp format cef`."),
            "Apply it with `cp_log_export restart name agentic-soc`, or add `--apply-now` to the add command.",
            ("For TLS, add `encrypted true` with `ca-cert` and `client-cert`, and set this listener's "
             "protocol to TLS with a client CA."),
        ),
        warnings=(
            ("Check Point sends its severity as a word, such as High or Very-High. Low, Medium and High "
             "read as those levels, Very-High and Critical as Critical, and Unknown and Informational as Low."),
            ("The numbers 0 to 10 read by the CEF scale's names: 0 to 3 as Low, 4 to 6 as Medium, "
             "7 and 8 as High, and 9 and 10, Very-High on the CEF scale, as Critical."),
        ),
        sample=("<134>1 2026-12-22T10:00:00Z cp-mgmt CheckPoint 1234 - - CEF:0|Check Point|"
                "VPN-1 & FireWall-1|Check Point|Log|Drop|High|act=Drop rt=1797933600000 "
                "src=198.51.100.7 dst=10.0.0.5 spt=50123 dpt=3389 proto=6 suser=alice dvchost=cp-gw1"),
        links=(PresetLink(label="Log Exporter Advanced Configuration in CLI (R81)",
                          href=("https://sc1.checkpoint.com/documents/R81/WebAdminGuides/EN/"
                                "CP_R81_LoggingAndMonitoring_AdminGuide/Topics-LMG/"
                                "Log-Exporter-Configuration-in-CLI-Advanced.htm"),
                          publisher="Check Point documentation"),),
        verified_on=_VERIFIED_ON,
        verified_against=("R81 Log Exporter Advanced Configuration in CLI (format and TLS options) and "
                          "Log Exporter CEF lines with word severities and rt in milliseconds"),
    ),
    ConnectorPreset(
        id="cisco-asa-syslog",
        name="Cisco ASA (syslog)",
        vendor="Cisco",
        category="firewall",
        base_type=SourceType.SYSLOG,
        summary="Cisco ASA syslog messages, stored and searchable as text.",
        capability="message_only",
        unmapped_note=("Stored and searchable as text. The ASA puts addresses inside the message, "
                       "so they are not extracted yet."),
        keywords=("cisco", "asa", "firepower", "firewall"),
        config={"protocol": "udp", "port": 5517, "format_hint": "auto"},
        role="events",
        steps=(
            _syslog_step_one("UDP", 5517),
            "Turn logging on with `logging enable`.",
            "Add this Agentic SOC host with `logging host`, naming the interface that reaches it and `udp/5517`.",
            "Set the level to send, for example `logging trap informational`.",
        ),
        warnings=(
            ("If you choose TCP instead, also run `logging permit-hostdown`. Without it the ASA blocks new "
             "connections through the firewall whenever it cannot reach Agentic SOC, for example while "
             "Agentic SOC restarts."),
            "UDP can lose messages while Agentic SOC restarts.",
        ),
        sample=("<166>Dec 22 2026 10:00:00: %ASA-6-302013: Built inbound TCP connection 1001 for "
                "outside:198.51.100.7/50123 (198.51.100.7/50123) to inside:10.0.0.5/443 (10.0.0.5/443)"),
        links=(PresetLink(label="ASA General Operations CLI Configuration Guide 9.22, Logging",
                          href=("https://www.cisco.com/c/en/us/td/docs/security/asa/asa922/configuration/"
                                "general/asa-922-general-config/monitor-syslog.html"),
                          publisher="Cisco documentation"),),
        verified_on=_VERIFIED_ON,
        verified_against=("ASA 9.22 general operations CLI guide, Logging (logging enable, logging host, "
                          "logging trap, logging permit-hostdown) and message 302013 at level 6"),
    ),
    # ------------------------------------------------------------------ Endpoint
    ConnectorPreset(
        id="defender-xdr-eventhubs",
        name="Microsoft Defender XDR events (Event Hubs)",
        vendor="Microsoft",
        category="endpoint",
        base_type=SourceType.AZURE_EVENT_HUB,
        summary="Defender XDR advanced hunting events streamed to an event hub.",
        capability="partly_mapped",
        unmapped_note=("Each event table names its fields differently; this mapping fits the device "
                       "network events table. Severity is only on alert tables."),
        keywords=("microsoft", "defender", "mde", "xdr", "endpoint", "streaming api"),
        config={"format_hint": "json", "records_path": "records"},
        field_mapping={
            "rule_field": "category",
            "rule_name_field": "properties.ActionType",
            "host_field": "properties.DeviceName",
            "user_field": "properties.InitiatingProcessAccountName",
            "source_ip_field": "properties.RemoteIP",
        },
        role="events",
        steps=(
            "Sign in to the Microsoft Defender portal as a Security Administrator or higher.",
            "Go to the Streaming API settings, choose Add, then Forward events to Azure Event Hub.",
            "Enter the event hub name and the namespace resource ID (on the namespace's Properties tab).",
            "Choose the event tables to stream and save.",
            "On the event hub, add a shared access policy with Listen only and copy its connection string.",
        ),
        warnings=("Microsoft marks parts of the streaming API as prerelease.",),
        sample=('{"records":[{"time":"2026-12-22T10:00:00Z","tenantId":"00000000-0000-0000-0000-000000000000",'
                '"category":"AdvancedHunting-DeviceNetworkEvents","properties":{"DeviceName":"ws-042.example.com",'
                '"ActionType":"ConnectionSuccess","RemoteIP":"198.51.100.7","RemotePort":443,'
                '"InitiatingProcessAccountName":"alice"}}]}'),
        links=(
            PresetLink(label="Stream Microsoft Defender XDR events to Azure Event Hubs",
                       href="https://learn.microsoft.com/en-us/defender-xdr/streaming-api-event-hub",
                       publisher="Microsoft Learn"),
            PresetLink(label="DeviceNetworkEvents table",
                       href="https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-devicenetworkevents-table",
                       publisher="Microsoft Learn"),
        ),
        verified_on=_VERIFIED_ON,
        verified_against=("both pages: the records envelope, category with the AdvancedHunting prefix, "
                          "DeviceName, ActionType, RemoteIP, InitiatingProcessAccountName"),
    ),
    # ------------------------------------------------------------------ Identity
    ConnectorPreset(
        id="entra-id-eventhubs",
        name="Microsoft Entra ID sign-in and audit logs (Event Hubs)",
        vendor="Microsoft",
        category="identity",
        base_type=SourceType.AZURE_EVENT_HUB,
        summary="Entra ID sign-in and audit logs streamed to an event hub by a diagnostic setting.",
        capability="partly_mapped",
        unmapped_note="Audit records keep the acting user under initiatedBy, so only sign-ins map the user.",
        keywords=("microsoft", "entra", "azure ad", "sign-in", "identity"),
        config={"format_hint": "json", "records_path": "records"},
        field_mapping={
            "rule_field": "operationName",
            "rule_name_field": "operationName",
            "source_ip_field": "callerIpAddress",
            "user_field": "properties.userPrincipalName",
            "message_field": "resultDescription",
        },
        role="events",
        steps=(
            "Sign in to the Microsoft Entra admin center as at least a Security Administrator.",
            "Go to Entra ID, Monitoring & health, Diagnostic settings, and choose Add diagnostic setting.",
            ("Select AuditLogs and SignInLogs. Non-interactive and service principal sign-ins can be "
             "5 to 10 times larger."),
            ("Select Stream to an event hub and choose the subscription, namespace and event hub. Both must "
             "belong to the tenant whose logs you stream."),
            "On the event hub, add a shared access policy with Listen only and copy its connection string.",
        ),
        warnings=(
            "If SignInLogs is not offered, check your tenant's Microsoft Entra licence. Audit logs stream either way.",
            "Logs can take a while to start arriving after you save the setting.",
        ),
        sample=('{"records":[{"time":"2026-12-22T10:00:00Z","operationName":"Sign-in activity",'
                '"category":"SignInLogs","resultType":"50126","resultDescription":"Invalid username or password.",'
                '"callerIpAddress":"198.51.100.7","properties":{"userPrincipalName":"alice@example.com",'
                '"appDisplayName":"Example App"}}]}'),
        links=(
            PresetLink(label="Stream Microsoft Entra logs to an event hub",
                       href="https://learn.microsoft.com/en-us/entra/identity/monitoring-health/howto-stream-logs-to-event-hub",
                       publisher="Microsoft Learn"),
            PresetLink(label="How to configure Microsoft Entra diagnostic settings",
                       href=("https://learn.microsoft.com/en-us/entra/identity/monitoring-health/"
                             "howto-configure-diagnostic-settings"),
                       publisher="Microsoft Learn"),
        ),
        verified_on=_VERIFIED_ON,
        verified_against=("both pages (role, menu path, categories, tenant) and a streamed SignInLogs record "
                          "(callerIpAddress, resultDescription, properties.userPrincipalName)"),
    ),
    # ------------------------------------------------------------------ Cloud
    ConnectorPreset(
        id="aws-guardduty-s3",
        name="Amazon GuardDuty findings (S3 export)",
        vendor="Amazon Web Services",
        category="threat_finding",
        base_type=SourceType.S3,
        summary="GuardDuty findings exported to an S3 bucket, read through the bucket's notification queue.",
        capability="partly_mapped",
        unmapped_note=("The address is mapped for network connection findings only. Port probe and API "
                       "call findings keep it elsewhere. The host and user are set only on findings "
                       "about instances or access keys."),
        keywords=("aws", "amazon", "guardduty", "findings", "s3"),
        config={"mode": "sqs-notification", "format_hint": "auto"},
        field_mapping={
            "rule_field": "type",
            "rule_name_field": "title",
            "severity_field": "severity",
            "source_ip_field": "service.action.networkConnectionAction.remoteIpDetails.ipAddressV4",
            "host_field": "resource.instanceDetails.instanceId",
            "user_field": "resource.accessKeyDetails.userName",
            "time_field": "updatedAt",
            "message_field": "description",
        },
        severity_scale_max=10.0,
        role="alerts",
        steps=(
            ("Create or choose an S3 bucket and a KMS key in the same Region, and attach the key policy and "
             "bucket policy from the GuardDuty guide."),
            ("In the GuardDuty console, go to Settings, Findings export options, S3 bucket, Configure now, and "
             "enter the bucket ARN and the KMS key ARN."),
            "Set Frequency for updated findings. The default is every 6 hours; 15 minutes or 1 hour is quicker.",
            ("On the bucket, add an event notification for object created events on the path GuardDuty writes "
             "to, sent straight to an SQS queue (not through SNS)."),
            ("Give Agentic SOC an IAM identity with `sqs:ReceiveMessage` and `sqs:DeleteMessage` on the queue, "
             "`s3:GetObject` on the findings path and `kms:Decrypt` on the key."),
        ),
        warnings=(
            ("Keep the discovery mode on the notification queue. GuardDuty names its files at random, so list "
             "mode would miss files."),
            ("GuardDuty sends an updated finding again with the same ID. Agentic SOC keeps the first copy, so a "
             "case does not show a finding's later activity. Open the finding in GuardDuty for its latest count."),
        ),
        sample=('{"schemaVersion":"2.0","accountId":"111122223333","region":"eu-west-1",'
                '"id":"a1b2c3d4e5f60718293a4b5c6d7e8f90","type":"UnauthorizedAccess:EC2/SSHBruteForce",'
                '"title":"198.51.100.7 is performing SSH brute force attacks against i-0abc123.",'
                '"description":"198.51.100.7 is performing SSH brute force attacks against i-0abc123. Brute force '
                'attacks are used to gain unauthorized access to your instance by guessing the SSH password.",'
                '"severity":5.0,"createdAt":"2026-12-22T09:55:00.000Z","updatedAt":"2026-12-22T10:00:00.000Z",'
                '"resource":{"resourceType":"Instance","instanceDetails":{"instanceId":"i-0abc123"}},'
                '"service":{"action":{"actionType":"NETWORK_CONNECTION","networkConnectionAction":'
                '{"connectionDirection":"INBOUND","protocol":"TCP","localPortDetails":{"port":22},'
                '"remoteIpDetails":{"ipAddressV4":"198.51.100.7"}}},"count":1}}'),
        links=(
            PresetLink(label="Exporting generated GuardDuty findings to Amazon S3 buckets",
                       href="https://docs.aws.amazon.com/guardduty/latest/ug/guardduty_exportfindings.html",
                       publisher="AWS documentation"),
            PresetLink(label="Severity levels of GuardDuty findings",
                       href="https://docs.aws.amazon.com/guardduty/latest/ug/guardduty_findings-severity.html",
                       publisher="AWS documentation"),
            PresetLink(label="Event message structure (Amazon S3)",
                       href="https://docs.aws.amazon.com/AmazonS3/latest/userguide/notification-content-structure.html",
                       publisher="AWS documentation"),
        ),
        verified_on=_VERIFIED_ON,
        verified_against=("the three AWS pages (random object names, SSE-KMS, export frequencies, severity "
                          "1.0 to 10.0, URL-encoded keys) and the GuardDuty Action reference"),
    ),
    ConnectorPreset(
        id="aws-cloudtrail-s3",
        name="AWS CloudTrail (S3)",
        vendor="Amazon Web Services",
        category="cloud_audit",
        base_type=SourceType.S3,
        summary="CloudTrail log files delivered to an S3 bucket, one event per CloudTrail record.",
        capability="partly_mapped",
        unmapped_note=("CloudTrail records have no host or severity. The address is sometimes a service "
                       "name, such as an AWS service acting for you."),
        keywords=("aws", "amazon", "cloudtrail", "audit", "s3"),
        config={"mode": "sqs-notification", "format_hint": "auto", "records_path": "Records"},
        field_mapping={
            "rule_field": "eventName",
            "rule_name_field": "eventName",
            "user_field": "userIdentity.arn",
            "source_ip_field": "sourceIPAddress",
            "message_field": "eventSource",
        },
        role="events",
        steps=(
            "Use a trail that delivers its log files to an S3 bucket.",
            ("On the bucket, add an event notification for object created events, sent straight to an SQS "
             "queue, with the prefix your trail writes under: the trail's own prefix if it has one, then "
             "`AWSLogs/`, then the organisation ID for an organisation trail, then your account ID and "
             "`/CloudTrail/`. The prefix leaves out digest and Insights files."),
            ("Give Agentic SOC an IAM identity with `sqs:ReceiveMessage` and `sqs:DeleteMessage` on the queue, "
             "`s3:GetObject` on the trail's objects, and `kms:Decrypt` when the trail uses a KMS key."),
            "Keep Records list field set to Records.",
        ),
        warnings=(
            ("Keep the discovery mode on the notification queue. CloudTrail can deliver a file after a later "
             "one, and list mode would skip it."),
            ("An organisation trail needs one notification per member account's prefix, or one on the "
             "organisation's prefix."),
        ),
        sample=('{"Records":[{"eventVersion":"1.08","userIdentity":{"type":"IAMUser",'
                '"arn":"arn:aws:iam::111122223333:user/alice","userName":"alice"},'
                '"eventTime":"2026-12-22T10:00:00Z","eventSource":"iam.amazonaws.com",'
                '"eventName":"CreateAccessKey","awsRegion":"eu-west-1","sourceIPAddress":"198.51.100.7",'
                '"eventID":"0f1e2d3c-4b5a-6978-8091-a2b3c4d5e6f7","eventType":"AwsApiCall"},'
                '{"eventVersion":"1.08","userIdentity":{"type":"IAMUser",'
                '"arn":"arn:aws:iam::111122223333:user/bob","userName":"bob"},'
                '"eventTime":"2026-12-22T10:00:05Z","eventSource":"signin.amazonaws.com",'
                '"eventName":"ConsoleLogin","awsRegion":"eu-west-1","sourceIPAddress":"203.0.113.9",'
                '"eventID":"1a2b3c4d-5e6f-7081-92a3-b4c5d6e7f809","eventType":"AwsConsoleSignIn"}]}'),
        links=(
            PresetLink(label="Getting and viewing your CloudTrail log files",
                       href="https://docs.aws.amazon.com/awscloudtrail/latest/userguide/get-and-view-cloudtrail-log-files.html",
                       publisher="AWS documentation"),
            PresetLink(label="Event message structure (Amazon S3)",
                       href="https://docs.aws.amazon.com/AmazonS3/latest/userguide/notification-content-structure.html",
                       publisher="AWS documentation"),
        ),
        verified_on=_VERIFIED_ON,
        verified_against=("Getting and viewing your CloudTrail log files (object layout, prefixes, gzip, "
                          "eventID) and the Amazon S3 event message structure"),
    ),
    ConnectorPreset(
        id="gcp-audit-pubsub",
        name="Google Cloud audit logs (Pub/Sub)",
        vendor="Google Cloud",
        category="cloud_audit",
        base_type=SourceType.GCP_PUBSUB,
        summary="Cloud Audit Logs routed to a Pub/Sub topic by a Logs Router sink.",
        capability="partly_mapped",
        unmapped_note="Audit entries have no host field.",
        keywords=("google", "gcp", "google cloud", "audit", "pub/sub"),
        config={
            "format_hint": "json",
            "severity_value_map": {
                "default": _LOW, "debug": _LOW, "info": _LOW, "notice": _LOW, "warning": _MEDIUM,
                "error": _HIGH, "critical": _CRITICAL, "alert": _CRITICAL_TOP, "emergency": _CRITICAL_TOP,
            },
        },
        field_mapping={
            "user_field": "protoPayload.authenticationInfo.principalEmail",
            "source_ip_field": "protoPayload.requestMetadata.callerIp",
            "rule_field": "protoPayload.methodName",
            "rule_name_field": "protoPayload.methodName",
            "severity_field": "severity",
            "message_field": "logName",
        },
        role="events",
        steps=(
            "Create a Pub/Sub topic and a pull subscription for Agentic SOC.",
            ("In Logs Router, choose Create sink, select Cloud Pub/Sub topic and your topic, and include the "
             'audit logs with the filter `logName:"cloudaudit.googleapis.com"`.'),
            "Grant the sink's writer identity the Pub/Sub Publisher role on the topic.",
            "Give Agentic SOC a service account with the Pub/Sub Subscriber role on the subscription.",
        ),
        warnings=("Data Access audit logs are off by default for most services. The sink carries only the "
                  "audit logs your projects write.",),
        sample=('{"protoPayload":{"@type":"type.googleapis.com/google.cloud.audit.AuditLog",'
                '"authenticationInfo":{"principalEmail":"alice@example.com"},'
                '"requestMetadata":{"callerIp":"198.51.100.7"},"serviceName":"iam.googleapis.com",'
                '"methodName":"google.iam.admin.v1.CreateServiceAccountKey"},"insertId":"abc123",'
                '"resource":{"type":"service_account"},"timestamp":"2026-12-22T10:00:00Z","severity":"NOTICE",'
                '"logName":"projects/example-project/logs/cloudaudit.googleapis.com%2Factivity"}'),
        links=(
            PresetLink(label="Route logs to supported destinations",
                       href="https://docs.cloud.google.com/logging/docs/export/configure_export_v2",
                       publisher="Google Cloud documentation"),
            PresetLink(label="Enable Data Access audit logs",
                       href="https://docs.cloud.google.com/logging/docs/audit/configure-data-access",
                       publisher="Google Cloud documentation"),
        ),
        verified_on=_VERIFIED_ON,
        verified_against=("both pages (one LogEntry per message, Create sink, the publisher role, Data Access "
                          "off by default) and the audit log filter on the Cloud Audit Logs page"),
    ),
    ConnectorPreset(
        id="azure-resource-logs-eventhubs",
        name="Azure resource and activity logs (Event Hubs)",
        vendor="Microsoft",
        category="cloud_audit",
        base_type=SourceType.AZURE_EVENT_HUB,
        summary="Azure resource logs and the activity log streamed to an event hub by a diagnostic setting.",
        capability="partly_mapped",
        unmapped_note="The caller is in an identity object that differs by service, so the user is not mapped.",
        keywords=("azure", "microsoft", "activity log", "diagnostic settings", "event hubs"),
        config={
            "format_hint": "json",
            "records_path": "records",
            "severity_value_map": {
                "verbose": _LOW, "informational": _LOW, "information": _LOW, "warning": _MEDIUM,
                "error": _HIGH, "critical": _CRITICAL_TOP,
            },
        },
        field_mapping={
            "rule_field": "operationName",
            "rule_name_field": "operationName",
            "source_ip_field": "callerIpAddress",
            "severity_field": "level",
            "message_field": "resultType",
        },
        role="events",
        steps=(
            "Create an Event Hubs namespace and an event hub.",
            ("On the resource, or in Monitor, Activity log, Export Activity Logs, add a diagnostic setting "
             "with Stream to an event hub."),
            "On the event hub, add a shared access policy with Listen only and copy its connection string.",
            "Keep Records list field set to records.",
        ),
        sample=('{"records":[{"time":"2026-12-22T10:00:00.0000000Z","resourceId":"/SUBSCRIPTIONS/'
                '00000000-0000-0000-0000-000000000000/RESOURCEGROUPS/RG-1/PROVIDERS/MICROSOFT.KEYVAULT/VAULTS/KV-1",'
                '"operationName":"VaultGet","category":"AuditEvent","resultType":"Success",'
                '"callerIpAddress":"198.51.100.7","level":"Informational"}]}'),
        links=(
            PresetLink(label="Stream Azure monitoring data to an event hub",
                       href=("https://learn.microsoft.com/en-us/azure/azure-monitor/data-collection/"
                             "stream-monitoring-data-event-hubs"),
                       publisher="Microsoft Learn"),
            PresetLink(label="Common and service-specific schemas for Azure resource logs",
                       href="https://learn.microsoft.com/en-us/azure/azure-monitor/logs/resource-logs-schema",
                       publisher="Microsoft Learn"),
        ),
        verified_on=_VERIFIED_ON,
        verified_against=("both pages (the records envelope, the common schema with level one of "
                          "Informational, Warning, Error, Critical)"),
    ),
    # ------------------------------------------------------------------ Network monitoring
    ConnectorPreset(
        id="suricata-eve-http",
        name="Suricata alerts (EVE JSON over HTTP)",
        vendor="OISF",
        category="ids",
        base_type=SourceType.WEBHOOK,
        summary="Suricata EVE alert records sent by a Fluent Bit shipper on the sensor.",
        capability="fields_mapped",
        keywords=("suricata", "eve", "ids", "ips", "nids"),
        config={
            "auth_mode": "bearer",
            "format_hint": "ndjson",
            "severity_value_map": {"1": _HIGH, "2": _MEDIUM, "3": _LOW, "*": _LOW},
        },
        field_mapping={
            "rule_field": "alert.signature_id",
            "rule_name_field": "alert.signature",
            "severity_field": "alert.severity",
            "host_field": "host",
        },
        role="events",
        steps=(
            "Keep the eve-log output turned on in suricata.yaml, and list only `alert` under its `types`.",
            ("On the sensor, run Fluent Bit with a tail input on eve.json and the json parser. If eve.json "
             "also holds other types, add a `grep` filter with `Regex event_type ^alert$`."),
            ("Add a Fluent Bit http output with this Agentic SOC host and port, uri set to the address this "
             "source shows after you save, format `json_lines`, and a header `Authorization Bearer` followed "
             "by this source's token. " + _HTTP_TLS),
        ),
        warnings=(
            ("Suricata priority 1 is the highest. This preset reads 1 as High, 2 as Medium, and 3 or "
             "anything else as Low."),
            ("Without the types list or the grep filter, flow, DNS and other records also arrive and are "
             "stored as events without a rule."),
        ),
        sample=('{"timestamp":"2026-12-22T10:00:00.000000+0000","flow_id":1234567890,"event_type":"alert",'
                '"src_ip":"198.51.100.7","src_port":50123,"dest_ip":"10.0.0.5","dest_port":80,"proto":"TCP",'
                '"host":"sensor-1","alert":{"action":"allowed","gid":1,"signature_id":2018358,"rev":10,'
                '"signature":"ET HUNTING GENERIC SUSPICIOUS POST to Dotted Quad with Fake Browser 1",'
                '"category":"Potentially Bad Traffic","severity":2}}'),
        sample_content_type="application/x-ndjson",
        links=(
            PresetLink(label="EVE JSON format",
                       href="https://docs.suricata.io/en/latest/output/eve/eve-json-format.html",
                       publisher="Suricata documentation"),
            PresetLink(label="Meta keywords (priority)",
                       href="https://docs.suricata.io/en/latest/rules/meta.html",
                       publisher="Suricata documentation"),
            _fluent_bit_http(),
        ),
        verified_on=_VERIFIED_ON,
        verified_against=("EVE JSON format, Meta keywords (priority 1 highest), Suricata's alert output "
                          "(severity is the rule priority), Fluent Bit http output and grep filter"),
    ),
    ConnectorPreset(
        id="zeek-json-http",
        name="Zeek logs (JSON over HTTP)",
        vendor="Zeek",
        category="network_monitor",
        base_type=SourceType.WEBHOOK,
        summary="Zeek JSON logs sent by a Fluent Bit shipper on the sensor.",
        capability="partly_mapped",
        unmapped_note=("Connection logs have no rule or severity. Notice log entries map their note as "
                       "the rule."),
        keywords=("zeek", "bro", "network", "conn.log", "nsm"),
        config={"auth_mode": "bearer", "format_hint": "ndjson"},
        field_mapping={
            "time_field": "ts",
            "source_ip_field": "id.orig_h",
            "rule_field": "note",
            "message_field": "msg",
        },
        role="events",
        steps=(
            "Load the `policy/tuning/json-logs` script in local.zeek so Zeek writes JSON logs.",
            "On the sensor, run Fluent Bit with a tail input on the Zeek log files and the json parser.",
            ("Add a Fluent Bit http output as for Suricata: this host and port, uri set to this source's "
             "address, format `json_lines` and the bearer header. " + _HTTP_TLS),
        ),
        sample=('{"ts":1797933600.123456,"uid":"CHhAvVGS1DHFjwGM9","id.orig_h":"198.51.100.7",'
                '"id.orig_p":50123,"id.resp_h":"10.0.0.5","id.resp_p":443,"proto":"tcp","service":"ssl",'
                '"duration":1.2}'),
        sample_content_type="application/x-ndjson",
        links=(
            PresetLink(label="Zeek log formats",
                       href="https://docs.zeek.org/en/master/tutorial/logs.html#zeek-log-formats",
                       publisher="Zeek documentation"),
            _fluent_bit_http(),
        ),
        verified_on=_VERIFIED_ON,
        verified_against="both pages (policy/tuning/json-logs, ts as an epoch number, id.orig_h)",
    ),
    # ------------------------------------------------------------------ Operating systems
    ConnectorPreset(
        id="windows-security-elastic",
        name="Windows Security events (Elastic Agent or Winlogbeat)",
        vendor="Microsoft",
        category="host_events",
        base_type=SourceType.ELASTICSEARCH,
        summary="Windows Security channel events already in Elasticsearch from Elastic Agent or Winlogbeat.",
        capability="partly_mapped",
        unmapped_note=("Windows Security events have no severity. The rule is the event ID, such as 4624 "
                       "for a sign-in."),
        keywords=("windows", "security log", "winlogbeat", "elastic agent", "active directory",
                  "kerberos", "4624", "4768"),
        field_mapping={"rule_field": "event.code", "rule_name_field": "event.action"},
        role="events",
        data_view_pattern="logs-system.security-*,winlogbeat-*",
        evidence_fields_extra=WINDOWS_EVIDENCE_FIELDS,
        steps=(
            ("Collect the Windows Security channel with Elastic Agent's System integration or with "
             "Winlogbeat's security module."),
            ("Create a read-only API key limited to the indices `logs-system.security-*` and `winlogbeat-*`, "
             "as the API key field's help describes."),
            "Keep the feed role Events: a cluster goes to an investigation on a signal.",
        ),
        warnings=("Microsoft changed the layout of event 4768 in January 2025. Check the fields after your "
                  "first test.",),
        sample=('{"@timestamp":"2026-12-22T10:00:00Z","event":{"code":"4768",'
                '"action":"kerberos-authentication-ticket-requested","outcome":"success"},'
                '"host":{"name":"dc-01"},"source":{"ip":"198.51.100.7"},"user":{"name":"alice"},'
                '"winlog":{"channel":"Security","event_data":{"TargetUserName":"alice","PreAuthType":"0",'
                '"TicketEncryptionType":"0x17","Status":"0x0"}}}'),
        links=(
            PresetLink(label="Winlogbeat exported fields, security module",
                       href="https://www.elastic.co/docs/reference/beats/winlogbeat/exported-fields-security",
                       publisher="Elastic documentation"),
            PresetLink(label="System integration",
                       href="https://www.elastic.co/docs/reference/integrations/system",
                       publisher="Elastic documentation"),
        ),
        verified_on=_VERIFIED_ON,
        verified_against=("both pages, the System integration's security data stream and its winlog fields, "
                          "and the event 4768 update of January 2025"),
    ),
    # ------------------------------------------------------------------ Standard formats
    ConnectorPreset(
        id="generic-cef-syslog",
        name="Any CEF sender over syslog",
        vendor="Any",
        category="structured_log",
        base_type=SourceType.SYSLOG,
        summary="Any product that sends Common Event Format over syslog, on a CEF severity ladder of 0 to 10.",
        capability="partly_mapped",
        unmapped_note=("The time comes from rt or the syslog header when either carries a time zone; "
                       "otherwise it is when the event arrived."),
        keywords=("cef", "arcsight", "common event format", "crowdstrike siem connector", "syslog"),
        config={"protocol": "tcp", "port": 5518, "framing": "auto", "format_hint": "cef"},
        severity_scale_max=10.0,
        role="events",
        steps=(
            _syslog_step_one("TCP", 5518),
            "Set your product's syslog output to CEF.",
            "Point it at this Agentic SOC host, TCP port 5518.",
            ("If your product sends CEF severity on a ladder other than 0 to 10, set the severity ladder "
             "maximum after saving."),
        ),
        warnings=("Send only CEF to this source. A message in another format is kept as text without fields.",),
        sample=("<14>Dec 22 10:00:00 sensor1 CEF:0|Example Corp|Example Sensor|2.1|1001|Suspicious login|7|"
                "rt=1797933600000 src=198.51.100.7 dst=10.0.0.5 suser=alice dvchost=sensor1 "
                "msg=Login from a new country"),
        links=(_help_link(),),
        verified_on=_VERIFIED_ON,
        verified_against="the CEF parser of this release",
    ),
    ConnectorPreset(
        id="generic-leef-syslog",
        name="Any LEEF sender over syslog",
        vendor="Any",
        category="structured_log",
        base_type=SourceType.SYSLOG,
        summary="Any product that sends Log Event Extended Format over syslog.",
        capability="partly_mapped",
        unmapped_note=("LEEF has no standard rule name, so the rule is the header event ID. Host is mapped "
                       "only when the sender adds it."),
        keywords=("leef", "qradar", "log event extended format", "syslog"),
        config={"protocol": "tcp", "port": 5519, "framing": "auto", "format_hint": "leef"},
        field_mapping={"rule_field": "event_id", "severity_field": "sev"},
        severity_scale_max=10.0,
        role="events",
        steps=(
            _syslog_step_one("TCP", 5519),
            "Set your product's syslog output to LEEF 1.0 or 2.0.",
            "Point it at this Agentic SOC host, TCP port 5519.",
        ),
        warnings=("Send only LEEF to this source. A message in another format is kept as text without fields.",),
        sample=("<13>Dec 22 10:00:00 app1 LEEF:2.0|Example Corp|Example App|1.0|LoginFailed|^|"
                "src=198.51.100.7^dst=10.0.0.5^usrName=alice^sev=6^devTime=Dec 22 2026 10:00:00 UTC"),
        links=(_help_link(),),
        verified_on=_VERIFIED_ON,
        verified_against="the LEEF parser of this release",
    ),
    # ------------------------------------------------------------------ Log pipelines
    ConnectorPreset(
        id="ecs-json-kafka",
        name="ECS JSON on Kafka (Logstash, Beats, Vector)",
        vendor="Any",
        category="log_pipeline",
        base_type=SourceType.KAFKA,
        summary="Elastic Common Schema documents on a Kafka topic, one document per message.",
        capability="fields_mapped",
        keywords=("ecs", "kafka", "logstash", "beats", "vector", "elastic common schema"),
        config={"format_hint": "json"},
        role="events",
        steps=(
            "Point your pipeline's Kafka output at a topic, one ECS JSON document per message.",
            "Enter the brokers, the topic and a consumer group in this source.",
            "After saving, set the severity ladder maximum to the scale your events use.",
        ),
        sample=('{"@timestamp":"2026-12-22T10:00:00Z","event":{"kind":"alert","severity":73,'
                '"action":"process-started"},"rule":{"id":"R-1001","name":"Encoded PowerShell"},'
                '"source":{"ip":"198.51.100.7"},"user":{"name":"alice"},"host":{"name":"ws-042"},'
                '"message":"powershell.exe -enc ..."}'),
        links=(_help_link(),),
        verified_on=_VERIFIED_ON,
        verified_against="the ECS alias list of this release",
    ),
    ConnectorPreset(
        id="log-shipper-http",
        name="Log shippers over HTTP (Fluent Bit, Vector)",
        vendor="Any",
        category="log_pipeline",
        base_type=SourceType.WEBHOOK,
        summary="Newline-delimited JSON records sent by Fluent Bit or Vector.",
        capability="partly_mapped",
        unmapped_note=("What maps depends on your records. ECS-shaped records map through the default "
                       "fields."),
        keywords=("fluent bit", "fluentbit", "vector", "http", "shipper", "ndjson"),
        config={"auth_mode": "bearer", "format_hint": "ndjson"},
        role="events",
        steps=(
            ("Fluent Bit: add an http output with this host and port, uri set to this source's address, "
             "format `json_lines`, `json_date_key timestamp`, `json_date_format iso8601`, and a header "
             "`Authorization Bearer` followed by this source's token. " + _HTTP_TLS),
            ("Vector: add an http sink with uri set to this source's full address, `encoding.codec json`, "
             "`framing.method newline_delimited`, and `auth.strategy bearer` with this source's token."),
        ),
        sample=('{"timestamp":"2026-12-22T10:00:00Z","host":"web-1",'
                '"message":"Failed password for root from 198.51.100.7","source":{"ip":"198.51.100.7"},'
                '"user":{"name":"root"}}'),
        sample_content_type="application/x-ndjson",
        links=(
            _fluent_bit_http(),
            PresetLink(label="HTTP sink",
                       href="https://vector.dev/docs/reference/configuration/sinks/http/",
                       publisher="Vector documentation"),
        ),
        verified_on=_VERIFIED_ON,
        verified_against="both pages (json_lines, json_date_key, json_date_format; codec, framing, bearer auth)",
    ),
)

#: Presets held this release, with the reason and the follow-up (SRC SPEC 5.4, SIGNOFF S11).
HELD_PRESETS: tuple[HeldPreset, ...] = (
    HeldPreset(name="Palo Alto Networks firewall (CEF)",
               reason=("Palo Alto Networks publishes CEF formats only up to PAN-OS 10.0 and does not support "
                       "them on current releases."),
               follow_up="Delimited parser or a key=value custom format"),
    HeldPreset(name="CrowdStrike Falcon SIEM Connector",
               reason=("Its setup documentation needs a customer sign-in to check. The generic CEF preset "
                       "covers its CEF output."),
               follow_up="Revisit with a tenant"),
    HeldPreset(name="GitHub audit log streaming",
               reason="It posts to an HTTP Event Collector path that Agentic SOC does not serve.",
               follow_up="HTTP Event Collector alias path"),
    HeldPreset(name="Stock HTTP Event Collector senders",
               reason=("Fluent Bit's splunk output and Splunk forwarders post to an HTTP Event Collector path "
                       "that Agentic SOC does not serve."),
               follow_up="HTTP Event Collector alias path"),
    HeldPreset(name="OpenTelemetry Collector",
               reason="Its HTTP exporter sends OTLP, one nested document per request, which needs an OTLP unwrap.",
               follow_up="OTLP envelope"),
    HeldPreset(name="AWS VPC Flow Logs",
               reason="Space-delimited text with a header line, which needs a delimited parser.",
               follow_up="Delimited parser"),
    HeldPreset(name="PAN-OS default CSV",
               reason="Comma-separated fields per log type, which needs a delimited parser.",
               follow_up="Delimited parser or a key=value custom format"),
    HeldPreset(name="CrowdStrike Falcon Data Replicator",
               reason="Its SQS message is not an S3 object created notification.",
               follow_up="Data Replicator message shape"),
    HeldPreset(name="Okta event hooks",
               reason="Okta asks for a one-time verification handshake that the webhook receiver does not answer.",
               follow_up="Webhook verification"),
    HeldPreset(name="Cisco ASA with fields",
               reason="The ASA puts addresses inside the message text, which needs a message ID parser.",
               follow_up="ASA message ID parser"),
)


def _check_unique_ids() -> None:
    ids = [p.id for p in PRESETS]
    duplicates = sorted({i for i in ids if ids.count(i) > 1})
    if duplicates:
        raise ValueError(f"preset ids are unique: {duplicates}")


_check_unique_ids()

_BY_ID: dict[str, ConnectorPreset] = {p.id: p for p in PRESETS}


def _type_value(source_type: Any) -> str:
    return str(getattr(source_type, "value", source_type) or "")


def presets_for(source_type: Any) -> list[ConnectorPreset]:
    """Deep copies of the presets over ``source_type``, in :data:`PRESETS` order.

    The models are frozen, their dicts are not, so every caller (each manifest) gets its
    own copies and none can change a preset for the process."""
    wanted = _type_value(source_type)
    return [p.model_copy(deep=True) for p in PRESETS if p.base_type.value == wanted]


def find_preset(preset_id: Any) -> ConnectorPreset | None:
    """A deep copy of the preset ``preset_id``, or ``None`` (never raises)."""
    if not isinstance(preset_id, str):
        return None
    found = _BY_ID.get(preset_id)
    return found.model_copy(deep=True) if found is not None else None


def presets_json_size() -> int:
    """The serialised size of every preset, the figure the 48 KiB cap applies to."""
    return len(json.dumps([p.model_dump(mode="json") for p in PRESETS]))


__all__ = [
    "EXTRA_CONFIG_KEYS",
    "HELD_PRESETS",
    "MAPPING_KEYS",
    "PRESETS",
    "PRESET_LINK_HOSTS",
    "WINDOWS_EVIDENCE_FIELDS",
    "ConnectorPreset",
    "HeldPreset",
    "PresetCapability",
    "PresetCategory",
    "PresetLink",
    "PresetRole",
    "PresetTextError",
    "check_link",
    "check_text",
    "find_preset",
    "presets_for",
    "presets_json_size",
]

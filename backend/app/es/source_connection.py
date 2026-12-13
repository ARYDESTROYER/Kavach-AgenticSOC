"""Which address and which key a source's log reads use (Round 19 SRC, sources SPEC 4.1).

One pure table decides, for a saved source or a draft of one, whether its reads go to
the Demo copy, the deployment's shared read-only client, or a client of its own, and
with which key. The source test, the poller and browse (``state.es_client_for_source``),
the legacy ``POST /api/connectors/test`` route and the key posture check all call it,
so they can never disagree about where a key goes.

The rule that matters (S17, #1): **a key only ever goes to the address it was saved
for.** A saved key merges into a draft only when the draft's endpoint (scheme, host
and port) equals the saved one; the deployment's read key goes only to the
deployment's own endpoint; a key lost at restart is never replaced by another key
(S20). An ``http`` address drops the TLS settings, which the driver would refuse (S21).
The address compared is the address the client connects to: a URL the driver could
read as another host is refused, and a client is built from the parts compared, never
from the text as typed.

Nothing here reads the network or a secret store: the caller passes what it holds.
"""

from __future__ import annotations

import ipaddress
import socket
from dataclasses import dataclass, field
from typing import Any, Literal, Mapping
from urllib.parse import urlsplit

__all__ = [
    "KEY_FIELD",
    "RESERVED_NETWORKS",
    "SourceConnection",
    "endpoint_of",
    "parse_url",
    "reserved_address",
    "resolve_source_connection",
    "url_problem",
]

#: The one connection secret an Elasticsearch-family source carries.
KEY_FIELD = "es_api_key"
#: Link-local ranges cloud metadata services answer on: never contacted (SRC-CR-38).
RESERVED_NETWORKS = ("169.254.0.0/16", "fd00:ec2::254/128")
_RESERVED = tuple(ipaddress.ip_network(n) for n in RESERVED_NETWORKS)

ConnectionKind = Literal["demo", "deployment", "own"]
KeyOrigin = Literal["draft", "saved", "deployment", "none"]

#: Problem kinds the classifier and the checks read (``SourceConnectionError.kind``).
PROBLEM_URL_MISSING = "url_missing"
PROBLEM_URL_INVALID = "settings_unusable"
PROBLEM_ADDRESS_CHANGED = "address_changed"
PROBLEM_CREDENTIAL_MISSING = "credential_missing"
PROBLEM_CREDENTIAL_LOST = "credential_lost"
PROBLEM_ADDRESS_RESERVED = "address_reserved"


@dataclass(frozen=True)
class ParsedUrl:
    """A URL's parts as the checks read them (``port_defaulted`` when none was given)."""

    scheme: str
    host: str
    port: int
    port_defaulted: bool
    path: str = ""

    @property
    def endpoint(self) -> str:
        host = f"[{self.host}]" if ":" in self.host else self.host
        return f"{self.scheme}://{host}:{self.port}"

    @property
    def driver_url(self) -> str:
        """The URL a client is built from, rebuilt from these parts (no userinfo), so
        the address the driver connects to is the one the checks compared. A port that
        was not given stays out, as the driver reads that itself."""
        host = f"[{self.host}]" if ":" in self.host else self.host
        port = "" if self.port_defaulted else f":{self.port}"
        return f"{self.scheme}://{host}{port}{self.path}"


@dataclass(frozen=True)
class SourceConnection:
    """The resolved connection of one source or draft (see the module docstring)."""

    kind: ConnectionKind
    #: ``Secrets.model_copy(update=...)`` for an ``own`` client (always with
    #: ``es_mgmt_api_key=None``); empty for ``demo`` and ``deployment``.
    overrides: dict[str, Any] = field(default_factory=dict)
    #: ``scheme://host:port`` the reads go to (None for Demo or when it cannot parse).
    endpoint: str | None = None
    key_origin: KeyOrigin = "none"
    #: A CA certificate was set on an ``http`` address, so it is not used (C1 warns).
    tls_ignored: bool = False
    #: ``(kind, sentence)`` when no client may be built; nothing is sent then.
    problem: tuple[str, str] | None = None
    #: The URL that applies (blank means the deployment's), never with a credential.
    url: str = ""
    #: The source has no URL of its own and uses the deployment's (rule 2).
    inherited: bool = False
    #: Names of saved secrets whose values the secret tier no longer holds.
    lost_secrets: tuple[str, ...] = ()

    @property
    def sends_key(self) -> bool:
        return self.problem is None and self.key_origin != "none" and self.kind != "demo"


def _ambiguous(text: str) -> bool:
    """A backslash, whitespace or a control character: parsers disagree on where such a
    URL's address ends (``https://a.example\\@b.corp`` is ``b.corp`` to ``urlsplit``
    and ``a.example`` to the driver), so it is never used."""
    return any(ch == "\\" or ch.isspace() or ord(ch) < 0x20 or ord(ch) == 0x7F for ch in text)


def _driver_agrees(text: str, scheme: str, host: str, port: int) -> bool:
    """Whether the driver's URL parser (``urllib3``, which ``elastic_transport`` uses)
    reads the same scheme, host and port as ``urlsplit`` does."""
    try:
        from urllib3.util import parse_url as driver_parse
    except ImportError:  # pragma: no cover (no driver, so no client is ever built)
        return True
    try:
        other = driver_parse(text)
    except Exception:  # noqa: BLE001 (a URL the driver cannot read is not used)
        return False
    other_scheme = (other.scheme or "").lower()
    other_host = (other.host or "").strip("[]").lower()
    other_port = other.port if other.port is not None else (443 if other_scheme == "https" else 80)
    return other_scheme == scheme and other_host == host and other_port == port


_NUMERIC_CHARS = frozenset("0123456789abcdefx.")


def _numeric_ipv4(host: str) -> ipaddress.IPv4Address | None:
    """The IPv4 address the system resolver reads ``host`` as when it is a number in
    any form it accepts (``2852039166``, ``0xa9fea9fe``, ``0251.0376.0251.0376``,
    ``169.254.43518``), a trailing dot included; ``None`` for a name."""
    text = host.strip().strip("[]").lower().rstrip(".")
    if not text or not set(text) <= _NUMERIC_CHARS:
        return None
    try:
        return ipaddress.IPv4Address(socket.inet_aton(text))
    except (OSError, ValueError):
        return None


def _unusual_number(host: str) -> bool:
    """A numeric address not written as the usual four decimal numbers: the checks
    would read it as a name while the system resolver connects to the number (SEC-4)."""
    try:
        ipaddress.ip_address(host.strip("[]"))
    except ValueError:
        return _numeric_ipv4(host) is not None
    return False


def parse_url(url: str) -> ParsedUrl | None:
    """``scheme``, lower-cased ``host`` and ``port`` (443 or 80 by default) of ``url``,
    without its userinfo; ``None`` when it is not an ``http``/``https`` URL with a host,
    or when its address could be read more than one way (SEC-1): a backslash, a space
    or a control character, any URL the driver would read as another address, or a
    numeric address in an unusual form the system resolver reads as a number (SEC-4)."""
    text = (url or "").strip()
    if not text or _ambiguous(text):
        return None
    try:
        parts = urlsplit(text)
        scheme = (parts.scheme or "").lower()
        host = (parts.hostname or "").lower()
        port = parts.port
    except ValueError:
        return None
    if scheme not in ("http", "https") or not host or _unusual_number(host):
        return None
    defaulted = port is None
    effective_port = int(port if port is not None else (443 if scheme == "https" else 80))
    if not _driver_agrees(text, scheme, host, effective_port):
        return None
    return ParsedUrl(scheme=scheme, host=host, port=effective_port, port_defaulted=defaulted,
                     path=parts.path or "")


def url_problem(url: str) -> str:
    """The sentence for a URL :func:`parse_url` refuses."""
    text = (url or "").strip()
    if not text.lower().startswith(("https://", "http://")):
        return "The URL cannot be used: it must start with https:// or http://."
    if _ambiguous(text):
        return _AMBIGUOUS_SENTENCE
    try:
        parts = urlsplit(text)
        host = parts.hostname
        _ = parts.port
    except ValueError:
        return "The URL cannot be used: its host or port is not valid."
    if not host:
        return "The URL cannot be used: it has no host name."
    if _unusual_number(host):
        return _NUMBER_SENTENCE
    return _AMBIGUOUS_SENTENCE


_AMBIGUOUS_SENTENCE = ("The URL cannot be used: its address can be read more than one way. "
                       "Remove any backslash, space or unusual character from it.")
_NUMBER_SENTENCE = ("The URL cannot be used: its address is a number in an unusual form. "
                    "Write an IPv4 address as four numbers separated by dots, for example 10.0.0.5.")


def endpoint_of(url: str | None, *, deployment_url: str | None = None) -> str | None:
    """``scheme://host:port`` of ``url`` (userinfo dropped, host lower-cased, the port
    defaulted); a blank URL's endpoint is the deployment's. ``None`` when unparseable."""
    text = (url or "").strip()
    if not text:
        text = (deployment_url or "").strip()
    parsed = parse_url(text)
    return parsed.endpoint if parsed is not None else None


def reserved_address(host: str) -> bool:
    """True when ``host`` is a literal address in a reserved link-local range, an IPv4
    address written as IPv4-mapped IPv6 (``::ffff:169.254.169.254``) or as a number in
    another form the system resolver accepts (``2852039166``) included (SEC-4)."""
    addr: ipaddress.IPv4Address | ipaddress.IPv6Address | None
    try:
        addr = ipaddress.ip_address(host.strip("[]"))
    except ValueError:
        addr = _numeric_ipv4(host)
    if addr is None:
        return False
    mapped = getattr(addr, "ipv4_mapped", None)
    if mapped is not None:
        addr = mapped
    return any(addr in net for net in _RESERVED)


def _same_address(url: str, saved_url: str, deployment_url: str) -> bool:
    """Whether two URLs name one endpoint (a blank URL names the deployment's)."""
    a = endpoint_of(url, deployment_url=deployment_url)
    b = endpoint_of(saved_url, deployment_url=deployment_url)
    if a is None or b is None:
        return (url or "").strip().lower() == (saved_url or "").strip().lower()
    return a == b


def _coerce_bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    return str(value).strip().lower() not in ("false", "0", "no", "off", "")


def _key_label(source_type: str | None) -> str:
    return {
        "opensearch": "Credential (read-only)",
        "wazuh": "API key / token (read-only)",
    }.get(str(source_type or ""), "API key (read-only)")


def _url_label(source_type: str | None) -> str:
    return {
        "opensearch": "OpenSearch URL",
        "wazuh": "Wazuh indexer URL",
    }.get(str(source_type or ""), "Elasticsearch URL")


def resolve_source_connection(
    *,
    deployment: Any,
    config: Mapping[str, Any] | None = None,
    draft_secrets: Mapping[str, Any] | None = None,
    saved: Any = None,
    saved_secrets: Mapping[str, Any] | None = None,
    use_deployment: bool = False,
    demo: bool = False,
    source_type: str | None = None,
) -> SourceConnection:
    """Resolve one source's (or draft's) connection by the SPEC 4.1 table.

    ``deployment`` holds the deployment's ``es_url``, ``es_api_key``,
    ``es_verify_certs`` and ``es_ca_cert`` (the ``Secrets``); ``config`` is the draft's
    config (empty for a saved source read as saved), overlaid on ``saved.config``;
    ``draft_secrets`` the draft's secrets (``None`` or ``""`` mean "not given");
    ``saved`` the stored ``SourceInstance`` (or ``None`` for a new source) and
    ``saved_secrets`` its values in the in-memory tier. ``use_deployment`` is a draft's
    "This deployment's Elasticsearch connection" choice; ``demo`` is True for the Demo
    Elasticsearch source while Demo mode is on (rule 0)."""
    if demo:
        return SourceConnection(kind="demo", endpoint=None, key_origin="none")

    saved_config: Mapping[str, Any] = (getattr(saved, "config", None) or {}) if saved is not None else {}
    draft_config: Mapping[str, Any] = config or {}
    effective: dict[str, Any] = {**saved_config, **draft_config}
    stype = source_type or (getattr(getattr(saved, "source_type", None), "value", None)
                            if saved is not None else None)
    url_label, key_label = _url_label(stype), _key_label(stype)

    deployment_url = str(getattr(deployment, "es_url", "") or "")
    deployment_key = getattr(deployment, "es_api_key", None) or None

    url = str(effective.get("es_url") or "").strip()
    saved_url = str(saved_config.get("es_url") or "").strip()
    same_as_saved = saved is not None and _same_address(url, saved_url, deployment_url)

    given = {k: v for k, v in (draft_secrets or {}).items() if v not in (None, "")}
    draft_key = given.get(KEY_FIELD) or (draft_config.get(KEY_FIELD) or None)
    saved_values = dict(saved_secrets or {})
    saved_key = saved_values.get(KEY_FIELD) or (saved_config.get(KEY_FIELD) or None)
    configured = list(getattr(saved, "configured_secrets", None) or []) if saved is not None else []
    lost = tuple(sorted(n for n in configured if n not in saved_values))
    key_lost = KEY_FIELD in configured and KEY_FIELD not in saved_values and not saved_config.get(KEY_FIELD)

    verify_given = "es_verify_certs" in effective
    ca = str(effective.get("es_ca_cert") or "").strip()
    own_tls = verify_given or bool(ca)

    # Rule 1: a saved key's value was lost at restart and the draft does not replace
    # it on the same address: never another key instead (S20).
    if key_lost and not draft_key and same_as_saved:
        return SourceConnection(
            kind="own", endpoint=endpoint_of(url, deployment_url=deployment_url),
            key_origin="none", url=url, inherited=not url, lost_secrets=lost,
            problem=(PROBLEM_CREDENTIAL_LOST,
                     "Its key was lost when the backend restarted. Enter it again."))

    # A key of its own for this address: the draft's, else the saved one when the
    # address is unchanged. A saved key never follows a draft to a new address (S17).
    own_key: str | None = None
    origin: KeyOrigin = "none"
    if draft_key:
        own_key, origin = str(draft_key), "draft"
    elif saved_key and same_as_saved:
        own_key, origin = str(saved_key), "saved"

    if not url:
        stored_blank = saved is not None and not saved_url
        if not (stored_blank or use_deployment):
            # Rule 3: a draft with no URL and no deployment choice: nothing is contacted.
            return SourceConnection(
                kind="own", endpoint=None, key_origin="none", url="", lost_secrets=lost,
                problem=(PROBLEM_URL_MISSING, f"No {url_label} is set."))
        if not own_key and not own_tls:
            # Rule 2: the shared client's read side.
            return SourceConnection(
                kind="deployment", endpoint=endpoint_of(deployment_url), url="",
                inherited=True, key_origin="deployment" if deployment_key else "none",
                lost_secrets=lost)
        # Rule 4: the deployment's address with the source's own key (else the
        # deployment's key: the same address) and its own TLS settings.
        target_url = deployment_url
    else:
        target_url = url

    parsed = parse_url(target_url)
    if parsed is None:
        return SourceConnection(
            kind="own", endpoint=None, key_origin="none", url=url, lost_secrets=lost,
            problem=(PROBLEM_URL_INVALID, url_problem(target_url)))
    if reserved_address(parsed.host):
        return SourceConnection(
            kind="own", endpoint=parsed.endpoint, key_origin="none", url=url, lost_secrets=lost,
            problem=(PROBLEM_ADDRESS_RESERVED,
                     "This address is link-local, the range cloud metadata services use, "
                     "so it is not contacted."))
    if not own_key and deployment_key and parsed.endpoint == endpoint_of(deployment_url):
        # Rule 5 (and 4): the deployment's key goes only to the deployment's address.
        own_key, origin = str(deployment_key), "deployment"
    if not own_key:
        if saved_key and not same_as_saved:
            return SourceConnection(
                kind="own", endpoint=parsed.endpoint, key_origin="none", url=url,
                lost_secrets=lost,
                problem=(PROBLEM_ADDRESS_CHANGED,
                         f"Enter the {key_label} for this address. A saved key is never "
                         "sent to a new address."))
        return SourceConnection(
            kind="own", endpoint=parsed.endpoint, key_origin="none", url=url, lost_secrets=lost,
            problem=(PROBLEM_CREDENTIAL_MISSING, "No key is saved for this address."))

    overrides: dict[str, Any] = {
        # Rebuilt from the parts compared above, never the text as typed (SEC-1).
        "es_url": parsed.driver_url,
        "es_api_key": own_key,
        "es_mgmt_api_key": None,
    }
    tls_ignored = False
    if parsed.scheme == "https":
        if verify_given:
            overrides["es_verify_certs"] = _coerce_bool(effective.get("es_verify_certs"))
        if ca:
            overrides["es_ca_cert"] = ca
    else:
        # S21: the driver refuses TLS options on an http address; they are not used.
        overrides["es_ca_cert"] = None
        tls_ignored = bool(ca)
    return SourceConnection(
        kind="own", overrides=overrides, endpoint=parsed.endpoint, key_origin=origin,
        tls_ignored=tls_ignored, url=url, inherited=not url, lost_secrets=lost)

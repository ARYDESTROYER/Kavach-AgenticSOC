"""Entity matching: one value searched on every field where an event can carry it.

Round 18 (LOGQ SPEC §2). "Investigate all logs from 203.0.113.7" must find the events
where the address is the source, the destination, a client, a server, a host or only a
member of ECS ``related.ip``. A single-field ``ip`` filter (the source IP field) finds
one of them. This module is the ONE definition of:

* the kinds an entity can be (``ip``, ``user``, ``host``, ``domain``, ``hash``,
  ``url``), how a value of each kind is validated and normalised, and which kind a
  value is when the caller did not say (:func:`validate_entity`, :func:`infer_kind`);
* the role fields searched per kind, each with the "matched as" label it reports and
  its direction (:data:`ENTITY_ROLE_FIELDS`, :func:`entity_fields_for`), plus the
  source's own mapped field and its per-source overlay;
* the native Elasticsearch-family clause for those fields, typed by the field
  capabilities a source reports (:func:`entity_clause`), so an IP is never sent to a
  field that cannot hold it and a non-IP value never reaches an ``ip`` field (a real
  cluster answers 400 for the whole search);
* the Python form of the same match over an event document
  (:func:`event_entity_roles`), for every source that cannot compile the clause (a
  push source's live-tail ring, the Demo adapters, a third-party connector) and as the
  re-check of a native read.

Pure: no I/O, no import of a connector, a store or the engine, so connectors, the
engine and the chat tools can all import it. The value is untrusted (#9): it is bound
as a query value, never parsed as query syntax, and the KQL rendering escapes it.
"""

from __future__ import annotations

import ipaddress
import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any, Iterable, Literal, Mapping, NamedTuple, Sequence

from pydantic import BaseModel, ConfigDict

EntityKind = Literal["ip", "user", "host", "domain", "hash", "url"]
EntityRole = Literal["any", "source", "destination"]
ENTITY_KINDS: tuple[str, ...] = ("ip", "user", "host", "domain", "hash", "url")
ENTITY_ROLES: tuple[str, ...] = ("any", "source", "destination")
#: The kinds a direction (``source`` / ``destination``) means something for.
DIRECTED_KINDS: frozenset[str] = frozenset({"ip", "user", "domain"})
#: The most fields one entity clause searches (a bound on the clause and its KQL).
MAX_ENTITY_FIELDS = 16
#: Input bounds per kind (characters).
MAX_ENTITY_VALUE_CHARS = 2_048
_SHORT_VALUE_CHARS = 256
_DOMAIN_CHARS = 253

#: The exact-value sub-field Elasticsearch's default dynamic mapping adds beside every
#: string field (``text`` plus ``<field>.keyword``, OpenSearch alike).
KEYWORD_SUBFIELD = "keyword"


def _exact(kind: str, field_name: str, value: str, case_insensitive: bool) -> dict[str, Any]:
    """One ``term``/``prefix`` clause; ``case_insensitive`` uses the option keyword
    fields have had since Elasticsearch 7.10 (OpenSearch alike)."""
    if case_insensitive:
        return {kind: {field_name: {"value": value, "case_insensitive": True}}}
    return {kind: {field_name: value}}


def exact_value_clause(
    field_name: str, value: str, *, kind: str = "term", case_insensitive: bool = False,
) -> dict[str, Any]:
    """An EXACT ``term`` (or ``prefix``) match of ``value`` on ``field_name``, whatever
    the field's mapping (Round 14 SPEC §4.6.1; moved here in Round 18 so the entity
    clause and the rule clause share it, re-exported by ``connectors.elastic``).

    A ``term`` query is not analysed while a ``text`` field is indexed as lower-cased
    tokens, and the default dynamic mapping makes every string field ``text`` with a
    ``.keyword`` sub-field. So the clause matches the exact-value sub-field whenever a
    document has one, and the field itself only on a document without it (a
    ``keyword``-mapped index, where the field already holds exact values):

    ``(field.keyword = value) or (field = value and field.keyword does not exist)``

    A field that already names its ``.keyword`` sub-field is matched as it is. The value
    is bound as a query value, never parsed as query syntax (#9). ``case_insensitive``
    (Round 18: a domain or a hash, which the Python match compares without case) asks
    the keyword comparison to ignore ASCII case."""
    if kind not in ("term", "prefix"):
        raise ValueError(f"unsupported exact clause kind {kind!r}")
    if field_name.endswith(f".{KEYWORD_SUBFIELD}"):
        return _exact(kind, field_name, value, case_insensitive)
    sub = f"{field_name}.{KEYWORD_SUBFIELD}"
    return {"bool": {
        "should": [
            _exact(kind, sub, value, case_insensitive),
            {"bool": {"filter": [_exact(kind, field_name, value, case_insensitive)],
                      "must_not": [{"exists": {"field": sub}}]}},
        ],
        "minimum_should_match": 1,
    }}


def kql_text(value: Any) -> str:
    """A value inside a KQL double-quoted string (quotes and backslashes escaped)."""
    return str(value).replace("\\", "\\\\").replace('"', '\\"')


# --------------------------------------------------------------------------- #
# The match
# --------------------------------------------------------------------------- #
class EntityMatch(BaseModel):
    """One validated entity: its kind, its normalised value and the role asked for.

    ``network`` is set for a CIDR (an ``ip`` value with a prefix length): it matches
    every address inside it, on ``ip``-typed fields only."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    kind: EntityKind
    value: str
    role: EntityRole = "any"

    @property
    def is_network(self) -> bool:
        return self.kind == "ip" and "/" in self.value

    def ip_network(self) -> ipaddress.IPv4Network | ipaddress.IPv6Network | None:
        if self.kind != "ip":
            return None
        try:
            return ipaddress.ip_network(self.value, strict=False)
        except ValueError:
            return None


class EntityField(NamedTuple):
    """One field an entity is searched on: the "matched as" ``label`` an event that
    holds the value there reports, the field ``path`` and its ``direction``
    (``source``, ``destination`` or ``None`` for a field with no direction)."""

    label: str
    path: str
    direction: str | None = None


_F = EntityField
#: The ECS role fields per kind, in reporting order (LOGQ SPEC §2). ``related.*``
#: exists in ECS exactly for pivoting on a value whatever its role.
ENTITY_ROLE_FIELDS: dict[str, tuple[EntityField, ...]] = {
    "ip": (
        _F("source", "source.ip", "source"), _F("destination", "destination.ip", "destination"),
        _F("client", "client.ip", "source"), _F("server", "server.ip", "destination"),
        _F("host", "host.ip"), _F("related", "related.ip"),
    ),
    "user": (
        _F("user", "user.name", "source"), _F("source", "source.user.name", "source"),
        _F("destination", "destination.user.name", "destination"),
        _F("target", "user.target.name", "destination"), _F("related", "related.user"),
    ),
    "host": (
        _F("host", "host.name"), _F("host", "host.hostname"), _F("related", "related.hosts"),
    ),
    "domain": (
        _F("url", "url.domain", "destination"), _F("destination", "destination.domain", "destination"),
        _F("dns", "dns.question.name", "destination"), _F("source", "source.domain", "source"),
        _F("related", "related.hosts"),
    ),
    "hash": (
        _F("file", "file.hash.sha256"), _F("file", "file.hash.sha1"), _F("file", "file.hash.md5"),
        _F("process", "process.hash.sha256"), _F("related", "related.hash"),
    ),
    "url": (
        _F("url", "url.full"), _F("url", "url.original"),
    ),
}

#: The source's own mapped field per kind (a ``Preferences`` attribute) and the label
#: it reports. A Wazuh source maps ``source_ip_field`` to ``data.srcip``.
MAPPED_FIELD_ATTRS: dict[str, tuple[str, str, str | None]] = {
    "ip": ("source_ip_field", "source", "source"),
    "user": ("user_field", "user", "source"),
    "host": ("host_field", "host", None),
}

#: Native (non-ECS) paths the PYTHON matcher also reads, for sources whose events keep
#: their native shape (a push source's ring, the Demo adapters). Never compiled into a
#: native clause: the field list a native search uses is the ECS list, the mapped field
#: and the operator's overlay, all of which the operator can see and change.
NATIVE_FALLBACK_FIELDS: dict[str, tuple[EntityField, ...]] = {
    "ip": (
        _F("source", "src_ip", "source"), _F("source", "srcip", "source"), _F("source", "src", "source"),
        _F("source", "data.srcip", "source"), _F("source", "src_endpoint.ip", "source"),
        _F("source", "ipAddress", "source"),
        _F("destination", "dest_ip", "destination"), _F("destination", "dst_ip", "destination"),
        _F("destination", "dstip", "destination"), _F("destination", "dst", "destination"),
        _F("destination", "data.dstip", "destination"), _F("destination", "dst_endpoint.ip", "destination"),
    ),
    "user": (
        _F("user", "user", "source"), _F("user", "src_user", "source"), _F("user", "usrName", "source"),
        _F("user", "userPrincipalName", "source"), _F("user", "data.srcuser", "source"),
        _F("destination", "dest_user", "destination"), _F("destination", "data.dstuser", "destination"),
    ),
    "host": (
        _F("host", "dest_host"), _F("host", "hostname"), _F("host", "agent.name"),
        _F("host", "device.hostname"),
    ),
    "domain": (_F("dns", "query", "destination"), _F("url", "domain", "destination")),
    "hash": (_F("file", "sha256"), _F("file", "md5"), _F("file", "data.sha256")),
    "url": (_F("url", "url"),),
}

#: The order a row's "matched as" labels are listed in; ``related`` is reported only
#: when no specific role matched ("related only").
LABEL_ORDER: tuple[str, ...] = (
    "source", "destination", "client", "server", "user", "target", "host", "url", "dns",
    "file", "process", "other", "related",
)
RELATED_LABEL = "related"
RELATED_ONLY_LABEL = "related_only"
#: Words the Console and the model read for a label.
LABEL_WORDS: dict[str, str] = {
    "source": "Source", "destination": "Destination", "client": "Client", "server": "Server",
    "user": "User", "target": "Target user", "host": "Host", "url": "URL", "dns": "DNS query",
    "file": "File", "process": "Process", "other": "Other field", "related": "Related",
    RELATED_ONLY_LABEL: "Related only",
}

_FIELD_PATH_RE = re.compile(r"^[A-Za-z0-9_@][A-Za-z0-9_@.\-]{0,199}$")
_HASH_RE = re.compile(r"^(?:[A-Fa-f0-9]{32}|[A-Fa-f0-9]{40}|[A-Fa-f0-9]{64})$")
_LABEL_RE = re.compile(r"^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$")


def valid_field_path(value: Any) -> bool:
    """A field path an operator may name: dotted letters, digits, ``_``, ``@``, ``-``."""
    return isinstance(value, str) and bool(_FIELD_PATH_RE.match(value)) and ".." not in value


def _one_line(value: str) -> bool:
    return not any(ch in "  " or unicodedata.category(ch).startswith("C") for ch in value)


def infer_kind(value: str) -> str | None:
    """The kind of ``value`` when it is unambiguous: an IP or CIDR, a hash, a URL
    (``://``). A user, a host and a domain can look alike, so they are never guessed."""
    text = (value or "").strip()
    if not text:
        return None
    try:
        if "/" in text:
            ipaddress.ip_network(text, strict=False)
        else:
            ipaddress.ip_address(text)
        return "ip"
    except ValueError:
        pass
    if _HASH_RE.match(text):
        return "hash"
    if "://" in text:
        return "url"
    return None


def validate_entity(kind: str | None, value: Any, role: str | None = "any") -> EntityMatch | str:
    """An :class:`EntityMatch`, or an engine-template error naming the accepted forms.

    No taint rule applies: this is a read inside the deployment, never an egress."""
    if not isinstance(value, str) or not value.strip():
        return "Invalid input: entity needs a value"
    text = value.strip()
    if len(text) > MAX_ENTITY_VALUE_CHARS or not _one_line(text):
        return "Invalid input: entity must be one line of at most 2048 characters"
    chosen = (kind or "").strip().lower() or None
    if chosen is None:
        chosen = infer_kind(text)
        if chosen is None:
            return ("Invalid input: give entity_kind (user, host or domain) for this value; "
                    "an IP, CIDR, hash or URL is recognised on its own")
    if chosen not in ENTITY_KINDS:
        return "Invalid input: entity_kind must be one of ip, user, host, domain, hash, url"
    wanted_role = (role or "any").strip().lower() or "any"
    if wanted_role not in ENTITY_ROLES:
        return "Invalid input: entity_role must be any, source or destination"
    if wanted_role != "any" and chosen not in DIRECTED_KINDS:
        return "Invalid input: entity_role source or destination applies to an ip, user or domain"
    normalised: str
    if chosen == "ip":
        try:
            if "/" in text:
                net = ipaddress.ip_network(text, strict=False)
                normalised = net.with_prefixlen if net.prefixlen != net.max_prefixlen else str(net.network_address)
            else:
                normalised = str(ipaddress.ip_address(text))
        except ValueError:
            return "Invalid input: entity is not an IP address or CIDR network"
    elif chosen == "hash":
        if not _HASH_RE.match(text):
            return "Invalid input: a hash is 32, 40 or 64 hexadecimal characters"
        normalised = text.lower()
    elif chosen == "domain":
        domain = text.lower().rstrip(".")
        labels = domain.split(".")
        if (len(domain) > _DOMAIN_CHARS or len(labels) < 2
                or not all(_LABEL_RE.match(label) for label in labels)):
            return "Invalid input: entity is not a domain name"
        normalised = domain
    elif chosen == "url":
        if any(ch.isspace() for ch in text):
            return "Invalid input: a URL has no spaces"
        normalised = text
    else:  # user, host
        if len(text) > _SHORT_VALUE_CHARS:
            return "Invalid input: a user or host is at most 256 characters"
        normalised = text
    return EntityMatch(kind=chosen, value=normalised, role=wanted_role)  # type: ignore[arg-type]


# --------------------------------------------------------------------------- #
# Fields
# --------------------------------------------------------------------------- #
#: The direction a label implies when an overlay entry does not state one.
_LABEL_DIRECTIONS: dict[str, str] = {
    "source": "source", "client": "source", "user": "source",
    "destination": "destination", "server": "destination", "target": "destination",
}


def _overlay_fields(raw: Any) -> list[EntityField]:
    """``config.entity_fields.<kind>``: paths, or ``{"field", "role"}`` objects whose
    role is a known label (anything else reads ``other``); invalid entries are skipped."""
    items = raw if isinstance(raw, (list, tuple)) else ([raw] if raw else [])
    out: list[EntityField] = []
    for item in items:
        if isinstance(item, str):
            path, label, direction = item, "other", None
        elif isinstance(item, Mapping):
            path = item.get("field") or item.get("path")
            label = str(item.get("role") or "other").strip().lower()
            if label not in LABEL_WORDS or label == RELATED_ONLY_LABEL:
                label = "other"
            stated = str(item.get("direction") or "").strip().lower()
            direction = stated if stated in ("source", "destination") else _LABEL_DIRECTIONS.get(label)
        else:
            continue
        if valid_field_path(path):
            out.append(EntityField(label, str(path), direction))
    return out


def entity_fields_for(
    kind: str, *, prefs: Any = None, source_config: Mapping[str, Any] | None = None,
    defaults: Mapping[str, Sequence[Any]] | None = None, role: str = "any",
    python: bool = False,
) -> list[EntityField]:
    """The fields ``kind`` is searched on for one source, in reporting order: the ECS
    role fields, the source's own mapped field (``prefs``, already the source's effective
    preferences), the connector's defaults (``defaults``, e.g. Wazuh's ``data.dstip``)
    and the operator's overlay (``source_config["entity_fields"][kind]``); duplicates
    removed, at most :data:`MAX_ENTITY_FIELDS`. ``role`` keeps the fields of one
    direction. ``python`` adds the native fallback paths the Python matcher reads."""
    fields: list[EntityField] = list(ENTITY_ROLE_FIELDS.get(kind, ()))
    mapped = MAPPED_FIELD_ATTRS.get(kind)
    if mapped is not None and prefs is not None:
        path = getattr(prefs, mapped[0], None)
        if valid_field_path(path):
            fields.append(EntityField(mapped[1], str(path), mapped[2]))
    if defaults:
        fields.extend(_overlay_fields(defaults.get(kind)))
    config = source_config if isinstance(source_config, Mapping) else {}
    overlay = config.get("entity_fields")
    if isinstance(overlay, Mapping):
        fields.extend(_overlay_fields(overlay.get(kind)))
    if python:
        fields.extend(NATIVE_FALLBACK_FIELDS.get(kind, ()))
    if role in ("source", "destination"):
        fields = [f for f in fields if f.direction == role]
    seen: set[str] = set()
    out: list[EntityField] = []
    for item in fields:
        if item.path in seen:
            continue
        seen.add(item.path)
        out.append(item)
    limit = MAX_ENTITY_FIELDS * (2 if python else 1)
    return out[:limit]


def candidate_paths(fields: Iterable[EntityField]) -> list[str]:
    """Every path a capability read must cover for ``fields``: each path and its
    ``.keyword`` sub-field (so a ``text`` field's exact-value twin is known)."""
    out: list[str] = []
    for item in fields:
        for path in (item.path, f"{item.path}.{KEYWORD_SUBFIELD}"):
            if path not in out:
                out.append(path)
    return out


# --------------------------------------------------------------------------- #
# Field capabilities
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class FieldCap:
    """What a source's data view says about one field: the mapping ``types`` across
    its indices (more than one is a conflict), and whether it is searchable and
    aggregatable in every index."""

    types: frozenset[str]
    searchable: bool = True
    aggregatable: bool = True

    @property
    def family(self) -> str:
        """One word for the type: ip, keyword, text, number, date, boolean, mixed, other."""
        if len(self.types) != 1:
            return "mixed"
        only = next(iter(self.types))
        if only in _KEYWORD_TYPES:
            return "keyword"
        if only in _NUMBER_TYPES:
            return "number"
        if only in ("date", "date_nanos"):
            return "date"
        if only in ("ip", "text", "boolean"):
            return only
        if only in ("match_only_text",):
            return "text"
        return "other"


_KEYWORD_TYPES = frozenset({"keyword", "constant_keyword", "wildcard"})
_TEXT_TYPES = frozenset({"text", "match_only_text"})
_NUMBER_TYPES = frozenset({
    "long", "integer", "short", "byte", "double", "float", "half_float", "scaled_float",
    "unsigned_long",
})


def parse_field_caps(response: Any) -> dict[str, FieldCap]:
    """The ``fields`` of a ``_field_caps`` response as ``{path: FieldCap}``. Object and
    nested containers and metadata fields (``_id``) are left out; a malformed entry is
    skipped. Never raises."""
    out: dict[str, FieldCap] = {}
    fields = response.get("fields") if isinstance(response, Mapping) else None
    if not isinstance(fields, Mapping):
        return out
    for path, per_type in fields.items():
        if not isinstance(path, str) or not isinstance(per_type, Mapping) or path.startswith("_"):
            continue
        types: set[str] = set()
        searchable = aggregatable = True
        for type_name, info in per_type.items():
            if type_name in ("object", "nested") or not isinstance(type_name, str):
                continue
            types.add(type_name)
            if isinstance(info, Mapping):
                searchable = searchable and bool(info.get("searchable", True))
                aggregatable = aggregatable and bool(info.get("aggregatable", True))
        if types:
            out[path] = FieldCap(frozenset(types), searchable, aggregatable)
    return out


# --------------------------------------------------------------------------- #
# The native clause
# --------------------------------------------------------------------------- #
@dataclass
class EntityClause:
    """The compiled entity filter of one source: the ``clause`` (one ``bool.should``,
    or a clause that matches nothing), its escaped ``kql``, the paths actually
    ``searched`` (with their labels) and the paths ``skipped`` with a reason."""

    clause: dict[str, Any]
    kql: str
    searched: list[EntityField] = field(default_factory=list)
    skipped: list[tuple[str, str]] = field(default_factory=list)
    caps_known: bool = False

    @property
    def fields_searched(self) -> list[str]:
        return [f.path for f in self.searched]

    @property
    def matches_nothing(self) -> bool:
        return not self.searched


MATCH_NOTHING: dict[str, Any] = {"bool": {"must_not": [{"match_all": {}}]}}
#: The kinds compared without case, natively and in Python (Round 18).
CASELESS_KINDS: frozenset[str] = frozenset({"domain", "hash"})
SKIP_ABSENT = "not in this data view"
SKIP_TYPE = "type cannot hold this value"
SKIP_CIDR = "a network matches ip fields only"
SKIP_NOT_SEARCHABLE = "not searchable"


def _is_ip_path(path: str) -> bool:
    return path == "ip" or path.endswith(".ip")


def _field_clause(
    item: EntityField, match: EntityMatch, caps: Mapping[str, FieldCap] | None,
) -> tuple[dict[str, Any], str, str] | str:
    """One field's ``(clause, path queried, kql)``, or the reason it is skipped."""
    path, value = item.path, match.value
    is_ip = match.kind == "ip"
    # A domain or a hash is compared without case, as the Python match compares it
    # (``value_matches``): a SHA-256 or a DNS name stored in upper case still matches.
    folded = match.kind in CASELESS_KINDS
    if caps is None:
        if not is_ip and (_is_ip_path(path) or path == "related.ip"):
            return SKIP_TYPE
        # The Round 14 keyword-aware exact form: safe on ip, keyword and text fields for
        # an address or a network, and on keyword and text fields for any other value.
        return (exact_value_clause(path, value, case_insensitive=folded), path,
                f'{path} : "{kql_text(value)}"')
    cap = caps.get(path)
    if cap is None:
        return SKIP_ABSENT
    if not cap.searchable:
        return SKIP_NOT_SEARCHABLE
    types = cap.types
    if "ip" in types:
        if not is_ip:
            return SKIP_TYPE
        # A term on an ip field matches an address or every address of a network; an
        # index where the same field is keyword compares the text (a network then
        # matches nothing there, never an error).
        return {"term": {path: value}}, path, f'{path} : "{kql_text(value)}"'
    if types & (_NUMBER_TYPES | {"date", "date_nanos", "boolean", "geo_point", "binary"}):
        return SKIP_TYPE
    if match.is_network:
        return SKIP_CIDR
    if types <= _KEYWORD_TYPES:
        return _exact("term", path, value, folded), path, f'{path} : "{kql_text(value)}"'
    keyword = f"{path}.{KEYWORD_SUBFIELD}"
    keyword_cap = caps.get(keyword)
    if types <= _TEXT_TYPES:
        if keyword_cap is not None and keyword_cap.types <= _KEYWORD_TYPES:
            return _exact("term", keyword, value, folded), keyword, f'{keyword} : "{kql_text(value)}"'
        return {"match_phrase": {path: value}}, path, f'{path} : "{kql_text(value)}"'
    if types <= (_KEYWORD_TYPES | _TEXT_TYPES):
        # keyword in some indices, text in others: the keyword-aware exact form.
        return (exact_value_clause(path, value, case_insensitive=folded), path,
                f'{path} : "{kql_text(value)}"')
    return SKIP_TYPE


def entity_clause(
    fields: Sequence[EntityField], match: EntityMatch, caps: Mapping[str, FieldCap] | None = None,
) -> EntityClause:
    """The native Elasticsearch-family clause of ``match`` over ``fields`` (LOGQ SPEC
    §2.1): one exact clause per field the capabilities allow, inside one ``bool.should``
    with ``minimum_should_match: 1``. ``caps`` ``None`` means unknown (the capability read
    failed): every field gets the keyword-aware exact form, except that a non-IP value is
    never sent to an ``.ip`` path. When no field remains the clause matches nothing and
    says why through ``skipped``."""
    should: list[dict[str, Any]] = []
    kql: list[str] = []
    searched: list[EntityField] = []
    skipped: list[tuple[str, str]] = []
    for item in fields[:MAX_ENTITY_FIELDS]:
        built = _field_clause(item, match, caps)
        if isinstance(built, str):
            skipped.append((item.path, built))
            continue
        clause, queried, text = built
        should.append(clause)
        kql.append(text)
        searched.append(EntityField(item.label, queried, item.direction))
    if not should:
        return EntityClause(dict(MATCH_NOTHING), "not *", [], skipped, caps is not None)
    rendered = f"({' or '.join(kql)})" if len(kql) > 1 else kql[0]
    return EntityClause(
        {"bool": {"should": should, "minimum_should_match": 1}}, rendered, searched, skipped,
        caps is not None,
    )


def role_clauses(clause: EntityClause) -> dict[str, dict[str, Any]]:
    """One clause per "matched as" label of a compiled entity clause (the ``filters``
    buckets of a role split): each label's fields OR-ed, plus ``related_only`` (the
    ``related`` fields AND NOT any other label). Overlapping by nature: one event can
    hold the value as a source and a host."""
    by_label: dict[str, list[dict[str, Any]]] = {}
    shoulds = (clause.clause.get("bool") or {}).get("should") or []
    for item, sub in zip(clause.searched, shoulds):
        by_label.setdefault(item.label, []).append(sub)
    out: dict[str, dict[str, Any]] = {}
    for label in LABEL_ORDER:
        subs = by_label.get(label)
        if not subs:
            continue
        out[label] = subs[0] if len(subs) == 1 else {"bool": {"should": subs, "minimum_should_match": 1}}
    related = out.get(RELATED_LABEL)
    others = [c for label, c in out.items() if label != RELATED_LABEL]
    if related is not None and others:
        out[RELATED_ONLY_LABEL] = {"bool": {"filter": [related], "must_not": others}}
        out.pop(RELATED_LABEL)
    elif related is not None:
        out[RELATED_ONLY_LABEL] = out.pop(RELATED_LABEL)
    return out


# --------------------------------------------------------------------------- #
# The Python form
# --------------------------------------------------------------------------- #
def _dotted(doc: Mapping[str, Any], path: str) -> Any:
    if path in doc:
        return doc[path]
    cur: Any = doc
    for part in path.split("."):
        if isinstance(cur, Mapping) and part in cur:
            cur = cur[part]
        else:
            return None
    return cur


def _values(raw: Any) -> list[Any]:
    if raw is None:
        return []
    items = raw if isinstance(raw, (list, tuple)) else [raw]
    return [v for v in items if v is not None and not isinstance(v, (dict, list, tuple))]


def value_matches(match: EntityMatch, candidate: Any) -> bool:
    """Does one document value equal the entity (an address equal in any spelling, or
    inside the network; a domain or hash compared without case; anything else exactly,
    as a native ``term`` compares)?"""
    if match.kind == "ip":
        try:
            address = ipaddress.ip_address(str(candidate).strip())
        except ValueError:
            return False
        network = match.ip_network()
        if network is None:
            return False
        if match.is_network:
            return address.version == network.version and address in network
        return address == network.network_address
    text = str(candidate)
    if match.kind in ("domain", "hash"):
        return text.strip().lower().rstrip(".") == match.value
    return text == match.value


#: The direction of an identity label (the values a connector extracted through its
#: own mapping: the source IP, the user, the host).
IDENTITY_DIRECTIONS: dict[str, str | None] = {"source": "source", "user": "source", "host": None}


def identity_for(kind: str, ip: Any = None, user: Any = None, host: Any = None) -> dict[str, Any]:
    """The identity values of one event that can hold a ``kind`` value, by label."""
    if kind == "ip":
        return {"source": ip} if ip else {}
    if kind == "user":
        return {"user": user} if user else {}
    if kind == "host":
        return {"host": host} if host else {}
    return {}


def event_entity_roles(
    doc: Mapping[str, Any] | None, match: EntityMatch, fields: Sequence[EntityField],
    identity: Mapping[str, Any] | None = None,
) -> list[str]:
    """The "matched as" labels of one event (in :data:`LABEL_ORDER`), empty when the
    event does not carry the value: each field of ``fields`` read from ``doc``, plus the
    event's own identity values (``identity``: ``{label: value}``, such as the source
    IP a connector extracted through its mapping). ``related`` is kept only when no
    specific role matched."""
    found: set[str] = set()
    source = doc if isinstance(doc, Mapping) else {}
    for item in fields:
        if any(value_matches(match, v) for v in _values(_dotted(source, item.path))):
            found.add(item.label)
    for label, value in (identity or {}).items():
        if any(value_matches(match, v) for v in _values(value)):
            found.add(label)
    if match.role in ("source", "destination"):
        allowed = {f.label for f in fields if f.direction == match.role}
        allowed |= {label for label in (identity or {}) if IDENTITY_DIRECTIONS.get(label) == match.role}
        found &= allowed
    if len(found) > 1:
        found.discard(RELATED_LABEL)
    return [label for label in LABEL_ORDER if label in found]


def matched_as_text(labels: Sequence[str]) -> str | None:
    """A row's "matched as" cell: the labels in words, ``related only`` for a value held
    only in a ``related`` field."""
    if not labels:
        return None
    if list(labels) == [RELATED_LABEL]:
        return LABEL_WORDS[RELATED_ONLY_LABEL]
    return ", ".join(LABEL_WORDS.get(label, label) for label in labels)


__all__ = [
    "DIRECTED_KINDS",
    "ENTITY_KINDS",
    "ENTITY_ROLES",
    "CASELESS_KINDS",
    "ENTITY_ROLE_FIELDS",
    "EntityClause",
    "EntityField",
    "EntityKind",
    "EntityMatch",
    "EntityRole",
    "FieldCap",
    "IDENTITY_DIRECTIONS",
    "KEYWORD_SUBFIELD",
    "LABEL_ORDER",
    "LABEL_WORDS",
    "MATCH_NOTHING",
    "MAX_ENTITY_FIELDS",
    "NATIVE_FALLBACK_FIELDS",
    "RELATED_LABEL",
    "RELATED_ONLY_LABEL",
    "candidate_paths",
    "entity_clause",
    "entity_fields_for",
    "event_entity_roles",
    "exact_value_clause",
    "identity_for",
    "infer_kind",
    "kql_text",
    "matched_as_text",
    "parse_field_caps",
    "role_clauses",
    "valid_field_path",
    "validate_entity",
    "value_matches",
]

"""In-memory Elasticsearch fake for tests and key-less local runs.

It implements exactly the query/aggregation shapes the suite emits (see
``querybuilder.py``): bool(filter/must/should/must_not), term/terms/range/ids/
exists/match/match_phrase/wildcard/prefix/match_all, sort, size/from, an integer
``track_total_hits`` (a lower bound past it, as Elasticsearch reports), the standup
aggregations (terms/cardinality/value_count/date_histogram with calendar intervals in
a ``time_zone``), the ``composite`` aggregation the exact case aggregate push-down
pages through and the query-based ``filters`` aggregation (the audit read API's
per-run totals). Fields named ``ip`` or ``*.ip`` compare as Elasticsearch ``ip``
fields do: by address, and a ``term`` value in CIDR form matches its network. Round 18
adds ``min``/``max`` (first and last seen), a ``filters`` bucket's sub-aggregations and a
``_field_caps`` answer inferred from the documents (``field_caps_logs``). It deliberately
does NOT compute the other metric aggregations (``sum``/``avg``):
callers detect their absence and fall back to an exact scan (``stores/usage``). It is
NOT a general ES emulator; it is a faithful stand-in for the structures this codebase
actually issues.
"""

from __future__ import annotations

import copy
import fnmatch
import functools
import ipaddress
import itertools
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Callable, Union

from ..constants import AUDIT_INDEX, AUDIT_READ_PATTERN, USAGE_INDEX
from ..utils import coerce_float, dotted_get, new_id, parse_es_timestamp
from .base import BaseESClient


# A string is a NUMBER only when the whole string is one. ``coerce_float`` deliberately
# regex-MINES the first digit run out of anything ("sev 7" -> 7.0), which is right for
# heterogeneous severity fields and wrong for a comparison axis — see _to_comparable.
_WHOLLY_NUMERIC = re.compile(r"[-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?")


def _to_comparable(value: Any) -> float | None:
    """See :func:`_to_comparable_uncached`; strings are memoised (a pure function of
    the string), which keeps repeated range/sort/histogram scans over the same
    in-memory documents fast."""
    if isinstance(value, str):
        return _str_comparable(value)
    return _to_comparable_uncached(value)


@functools.lru_cache(maxsize=262_144)
def _str_comparable(value: str) -> float | None:
    return _to_comparable_uncached(value)


def _to_comparable_uncached(value: Any) -> float | None:
    """Best-effort conversion of a field value to a sortable/range-comparable
    number (timestamps become epoch millis), or ``None`` for "cannot be placed on
    the axis at all".

    ``None`` is a load-bearing answer, not a fallback. :func:`_range_match` turns it
    into "this clause does not match", which is how a ``must_not`` complement KEEPS a
    document whose field is unreadable — the shape ``CaseStore.list_window`` relies on
    to satisfy the never-drop contract (#4).

    Which is why a string that is neither a readable timestamp nor a number must NOT
    be run through ``coerce_float``: that helper mines the first digit run out of any
    string, so ``'garbage-2026'`` became ``-2026.0`` and ``'2026-13-45Tnonsense'``
    became ``2026.0``. Those are definite points far below any epoch-millis bound, so
    a range clause matched them, and the complement then silently DROPPED the record
    from every historical window — the exact failure never-drop exists to prevent.
    A bare severity WORD ("high") is still comparable and is preserved.
    """
    if value is None:
        return None
    if isinstance(value, bool):
        return float(value)
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        dt = parse_es_timestamp(value)
        if dt is not None and any(c in value for c in (":", "-", "T")):
            return dt.timestamp() * 1000.0
        s = value.strip()
        if _WHOLLY_NUMERIC.fullmatch(s) or s.isalpha():
            return coerce_float(s, None)  # type: ignore[arg-type]
        return None
    return None


#: Read patterns of append-only ledgers (#2: an audit row is never changed or
#: removed once written). A point-in-time over one of them needs no copy.
_APPEND_ONLY_PATTERNS = frozenset({AUDIT_READ_PATTERN})


@dataclass(frozen=True)
class _HighWaterSnapshot:
    """A point-in-time over an append-only ledger: each backing index's row count when
    it opened. The rows before each mark are the snapshot (a row is never changed, and
    the in-memory index keeps insertion order); rows appended later lie past it. Memory
    is one integer per index, not a copy of every row."""

    marks: dict[str, int]

    def rows(self, docs: dict[str, dict[str, dict[str, Any]]]) -> list[tuple[str, str, dict[str, Any]]]:
        out: list[tuple[str, str, dict[str, Any]]] = []
        for name, count in self.marks.items():
            bucket = docs.get(name)
            if bucket:
                out.extend((name, did, src) for did, src in itertools.islice(bucket.items(), count))
        return out


_StateSnapshot = Union[list[tuple[str, str, dict[str, Any]]], _HighWaterSnapshot]


class FakeHTTPError(RuntimeError):
    """An Elasticsearch-style HTTP error from the fake (Round 19): ``status_code`` and
    ``meta.status`` carry the status, as the driver's ``ApiError`` does."""

    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(f"ApiError({status_code}, '{message}')")
        self.status_code = int(status_code)
        self.message = message

        class _Meta:
            status = int(status_code)

        self.meta = _Meta()


#: The fake's default read-only identity: an API key owned by a reader (Round 19).
DEFAULT_LOG_IDENTITY: dict[str, Any] = {
    "username": "agentic-soc-reader",
    "roles": [],
    "authentication_type": "api_key",
    "api_key": {"id": "fake-key", "name": "agentic-soc-read"},
    "authentication_realm": {"name": "_es_api_key", "type": "_es_api_key"},
}
#: The OpenSearch form of the same identity (``authinfo``).
DEFAULT_OPENSEARCH_IDENTITY: dict[str, Any] = {
    "user_name": "agentic-soc-reader", "roles": ["readall"], "backend_roles": [],
}
_UNKNOWN_PRIVILEGE_MESSAGES = {
    "index": "unknown index privilege [{name}]",
    "cluster": "unknown cluster privilege [{name}]",
}


class InMemoryESClient(BaseESClient):
    storage_lifecycle_backend = "memory"

    # ----- Round 19 (SRC SPEC 4.2): what the read-only source checks see. Plain
    # attributes; the defaults keep every existing test unchanged. -----
    #: ``"elasticsearch"`` or ``"opensearch"`` (``authenticate_logs`` then answers 404).
    log_flavour: str = "elasticsearch"
    #: ``info_logs`` answers only with cluster ``monitor`` (else a 403-status error).
    log_cluster_monitor: bool = False

    def __init__(self) -> None:
        self.docs: dict[str, dict[str, dict[str, Any]]] = {}
        self.alias_to_index: dict[str, str] = {}
        self.templates: dict[str, dict[str, Any]] = {}
        #: Each concrete index's mapping: the explicit one it was created with, else
        #: the matching template's (as Elasticsearch applies it at creation), then
        #: whatever :meth:`put_index_mapping` added.
        self.index_mappings: dict[str, dict[str, Any]] = {}
        self.lifecycle_policies: dict[str, dict[str, Any]] = {}
        self.index_settings: dict[str, dict[str, Any]] = {}
        self._state_pits: dict[str, _StateSnapshot] = {}
        self.lifecycle_capabilities: dict[str, Any] = {
            "supported": True,
            "can_manage": True,
            "privileged": True,
            "index_privileged": True,
            "hot_ready": True,
            "warm_ready": True,
            "roles": ["data"],
            "ilm_mode": "RUNNING",
            "reason": "In-memory lifecycle capability for deterministic tests.",
        }

    # ----- Round 19: the source checks' answers (SRC SPEC 4.2) -----
    def _log_attr(self, name: str, default: Any) -> Any:
        if name not in self.__dict__:
            self.__dict__[name] = copy.deepcopy(default)
        return self.__dict__[name]

    @property
    def log_security_identity(self) -> dict[str, Any]:
        if "_log_security_identity" in self.__dict__:
            return self.__dict__["_log_security_identity"]
        # The default follows the flavour (never cached, so a flavour change applies).
        return DEFAULT_OPENSEARCH_IDENTITY if self.log_flavour == "opensearch" else DEFAULT_LOG_IDENTITY

    @log_security_identity.setter
    def log_security_identity(self, value: dict[str, Any]) -> None:
        self.__dict__["_log_security_identity"] = value

    @property
    def log_privileges(self) -> dict[str, Any]:
        """``{"cluster": {names}, "index": {names}}`` the key holds on every pattern, or
        ``"index_by_pattern": {pattern: {names}}`` for one pattern."""
        return self._log_attr("_log_privileges", {"cluster": set(), "index": {"read", "view_index_metadata"}})

    @log_privileges.setter
    def log_privileges(self, value: dict[str, Any]) -> None:
        self.__dict__["_log_privileges"] = value

    @property
    def log_unknown_privileges(self) -> set[str]:
        return self._log_attr("_log_unknown_privileges", set())

    @log_unknown_privileges.setter
    def log_unknown_privileges(self, value: set[str]) -> None:
        self.__dict__["_log_unknown_privileges"] = set(value)

    @property
    def log_date_fields(self) -> set[str]:
        """Paths whose ISO-8601 string values ``field_caps_logs`` reports as ``date``."""
        return self._log_attr("_log_date_fields", set())

    @log_date_fields.setter
    def log_date_fields(self, value: set[str]) -> None:
        self.__dict__["_log_date_fields"] = set(value)

    @property
    def closed_log_indices(self) -> set[str]:
        return self._log_attr("_closed_log_indices", set())

    @closed_log_indices.setter
    def closed_log_indices(self, value: set[str]) -> None:
        self.__dict__["_closed_log_indices"] = set(value)

    @property
    def log_settings(self) -> dict[str, dict[str, Any]]:
        """``{index: {setting: value}}`` (``index.max_result_window`` defaults to 10000)."""
        return self._log_attr("_log_settings", {})

    @log_settings.setter
    def log_settings(self, value: dict[str, dict[str, Any]]) -> None:
        self.__dict__["_log_settings"] = value

    @property
    def log_errors(self) -> dict[str, Exception]:
        """An error to raise per read: ``info``, ``authenticate``, ``authinfo``,
        ``has_privileges``, ``resolve``, ``settings``, ``field_caps``, ``search``, ``pit``."""
        return self._log_attr("_log_errors", {})

    @log_errors.setter
    def log_errors(self, value: dict[str, Exception]) -> None:
        self.__dict__["_log_errors"] = value

    def _maybe_fail(self, name: str) -> None:
        error = self.log_errors.get(name)
        if error is not None:
            raise error

    async def info_logs(self) -> dict[str, Any] | None:
        self._maybe_fail("info")
        if not self.log_cluster_monitor:
            raise FakeHTTPError(403, "action [cluster:monitor/main] is unauthorized for API key")
        if self.log_flavour == "opensearch":
            return {"cluster_name": "fake", "version": {"distribution": "opensearch", "number": "2.11.0"}}
        return {"cluster_name": "fake", "version": {"number": "8.19.12"}}

    async def authenticate_logs(self) -> dict[str, Any] | None:
        self._maybe_fail("authenticate")
        if self.log_flavour == "opensearch":
            raise FakeHTTPError(404, "no handler found for uri [/_security/_authenticate]")
        return copy.deepcopy(self.log_security_identity)

    async def authinfo_logs(self) -> dict[str, Any] | None:
        self._maybe_fail("authinfo")
        if self.log_flavour != "opensearch":
            raise FakeHTTPError(404, "no handler found for uri [/_plugins/_security/authinfo]")
        return copy.deepcopy(self.log_security_identity)

    async def has_privileges_logs(self, cluster: list[str], index: list[dict[str, Any]]) -> dict[str, Any] | None:
        """The real ``_has_privileges`` shape: per cluster privilege and per pattern."""
        self._maybe_fail("has_privileges")
        unknown = self.log_unknown_privileges
        for name in cluster:
            if name in unknown:
                raise FakeHTTPError(400, _UNKNOWN_PRIVILEGE_MESSAGES["cluster"].format(name=name))
        for entry in index:
            for name in entry.get("privileges") or []:
                if name in unknown:
                    raise FakeHTTPError(400, _UNKNOWN_PRIVILEGE_MESSAGES["index"].format(name=name))
        held = self.log_privileges
        held_cluster = set(held.get("cluster") or set())
        by_pattern = held.get("index_by_pattern") or {}
        out_index: dict[str, dict[str, bool]] = {}
        all_true = True
        for entry in index:
            for pattern in entry.get("names") or []:
                names = set(by_pattern.get(pattern, held.get("index") or set()))
                granted = {p: (p in names or "all" in names) for p in entry.get("privileges") or []}
                out_index[pattern] = granted
                all_true = all_true and all(granted.values())
        out_cluster = {p: (p in held_cluster or "all" in held_cluster) for p in cluster}
        all_true = all_true and all(out_cluster.values())
        return {"username": self.log_security_identity.get("username", ""),
                "has_all_requested": all_true, "cluster": out_cluster,
                "index": out_index, "application": {}}

    async def resolve_index_logs(self, pattern: str) -> dict[str, Any] | None:
        """``_resolve/index`` over the seeded log indices (every wildcard state): open
        and closed indices, ``hidden`` for a leading dot, a data stream for ``.ds-``."""
        self._maybe_fail("resolve")
        indices: list[dict[str, Any]] = []
        streams: dict[str, list[str]] = {}
        names = list(self.docs) + [n for n in self.closed_log_indices if n not in self.docs]
        for part in pattern.split(","):
            part = part.strip()
            for name in names:
                if not fnmatch.fnmatch(name, part) or any(i["name"] == name for i in indices):
                    continue
                attrs = ["closed" if name in self.closed_log_indices else "open"]
                if name.startswith("."):
                    attrs.append("hidden")
                row: dict[str, Any] = {"name": name, "attributes": attrs}
                if name.startswith(".ds-"):
                    stream = re.sub(r"-\d{4}\.\d{2}\.\d{2}-\d+$", "", name[4:])
                    row["data_stream"] = stream
                    streams.setdefault(stream, []).append(name)
                indices.append(row)
        aliases = [{"name": alias, "indices": [target]} for alias, target in self.alias_to_index.items()
                   if any(fnmatch.fnmatch(alias, p.strip()) for p in pattern.split(","))]
        return {"indices": indices, "aliases": aliases,
                "data_streams": [{"name": n, "backing_indices": b, "timestamp_field": "@timestamp"}
                                 for n, b in streams.items()]}

    async def index_settings_logs(self, pattern: str, names: list[str]) -> dict[str, Any] | None:
        self._maybe_fail("settings")
        out: dict[str, Any] = {}
        for index in self._matching_indices(pattern):
            own = self.log_settings.get(index) or {}
            values = {n: own.get(n, 10000 if n == "index.max_result_window" else None) for n in names}
            out[index] = {"settings": {k: v for k, v in values.items() if k in own},
                          "defaults": {k: v for k, v in values.items() if k not in own}}
        return out

    # ----- test helpers -----
    def add_log(self, index: str, source: dict[str, Any], doc_id: str | None = None) -> str:
        """Seed a log-surface document (what upstream would have written)."""
        return self._store(index, source, doc_id)

    def _resolve(self, index: str) -> str:
        return self.alias_to_index.get(index, index)

    def _store(self, index: str, source: dict[str, Any], doc_id: str | None) -> str:
        target = self._resolve(index)
        self.docs.setdefault(target, {})
        did = doc_id or new_id()
        self.docs[target][did] = source
        return did

    def _matching_indices(self, pattern: str) -> list[str]:
        names: list[str] = []
        for part in pattern.split(","):
            part = self.alias_to_index.get(part.strip(), part.strip())
            for name in self.docs:
                if fnmatch.fnmatch(name, part) and name not in names:
                    names.append(name)
        return names

    # ----- BaseESClient -----
    async def ping(self) -> bool:
        return True

    async def search_logs(self, index: str, body: dict[str, Any]) -> dict[str, Any]:
        errors = self.__dict__.get("_log_errors") or {}
        if errors.get("search") is not None:
            raise errors["search"]
        return self._evaluate(index, body, skip=self.__dict__.get("_closed_log_indices") or None)

    # ----- Round 18: field capabilities of the log surface -----
    def set_log_field_types(self, index: str, types: dict[str, Any]) -> None:
        """Pin the mapping types of log fields for ``index`` (a test's stand-in for a
        real mapping): ``{"source.ip": "ip", "user.name": ["text", "keyword"]}``. A
        field listed here is reported with these types; every other field is inferred
        from the documents (:meth:`field_caps_logs`)."""
        pinned = self.__dict__.setdefault("_log_field_types", {})
        pinned.setdefault(index, {}).update(
            {path: ({t} if isinstance(t, str) else set(t)) for path, t in types.items()})

    def log_identity(self) -> str:
        token = self.__dict__.get("_identity_token")
        if token is None:
            token = self.__dict__["_identity_token"] = new_id()
        return f"fake:{token}"

    async def field_caps_logs(self, index: str, fields: list[str] | None = None,
                              include_unmapped: bool = False) -> dict[str, Any] | None:
        """A ``_field_caps`` answer from the seeded documents: a pinned type
        (:meth:`set_log_field_types`) wins; otherwise a value under a path ending ``.ip``
        that parses as an address is ``ip``, a number ``long``, a boolean ``boolean``,
        a string under a path in ``log_date_fields`` that parses as ISO-8601 ``date``
        (Round 19), any other string ``keyword``. A field no matching document holds is
        absent. ``self.field_caps_error`` (an exception) makes the read fail. Round 19:
        a type held by only some indices lists them (``indices``), and
        ``include_unmapped`` adds an ``unmapped`` type for the indices without it."""
        error = self.__dict__.get("field_caps_error") or (self.__dict__.get("_log_errors") or {}).get("field_caps")
        if error is not None:
            raise error
        self.__dict__["field_caps_calls"] = self.__dict__.get("field_caps_calls", 0) + 1
        pinned_all: dict[str, dict[str, set[str]]] = self.__dict__.get("_log_field_types", {})
        dates: set[str] = self.__dict__.get("_log_date_fields") or set()
        closed: set[str] = self.__dict__.get("_closed_log_indices") or set()
        matched = [n for n in self._matching_indices(index) if n not in closed]
        types: dict[str, dict[str, set[str]]] = {}
        for name in matched:
            for path, kinds in (pinned_all.get(name) or {}).items():
                for kind in kinds:
                    types.setdefault(path, {}).setdefault(kind, set()).add(name)
            for src in self.docs[name].values():
                for path, value in _flatten(src):
                    if path in (pinned_all.get(name) or {}):
                        continue
                    kind = _infer_type(path, value)
                    if kind == "keyword" and path in dates and isinstance(value, str) \
                            and parse_es_timestamp(value) is not None:
                        kind = "date"
                    types.setdefault(path, {}).setdefault(kind, set()).add(name)
        wanted = None if not fields or fields == ["*"] else set(fields)
        out: dict[str, Any] = {}
        for path, kinds in types.items():
            if wanted is not None and path not in wanted:
                continue
            entry: dict[str, Any] = {}
            holders: set[str] = set()
            for kind in sorted(kinds):
                held = kinds[kind]
                holders |= held
                cap: dict[str, Any] = {"type": kind, "searchable": True,
                                       "aggregatable": kind not in ("text", "match_only_text")}
                if len(kinds) > 1 or (include_unmapped and len(held) < len(matched)):
                    cap["indices"] = sorted(held)
                entry[kind] = cap
            if include_unmapped and len(holders) < len(matched):
                entry["unmapped"] = {"type": "unmapped", "searchable": False, "aggregatable": False,
                                     "indices": sorted(set(matched) - holders)}
            out[path] = entry
        if include_unmapped and wanted:
            for path in wanted:
                if path not in out and matched:
                    out[path] = {"unmapped": {"type": "unmapped", "searchable": False,
                                              "aggregatable": False, "indices": sorted(matched)}}
        return {"indices": matched, "fields": out}

    async def open_log_pit(self, index: str, keep_alive: str = "1m") -> str | None:
        errors = self.__dict__.get("_log_errors") or {}
        if errors.get("pit") is not None:
            raise errors["pit"]
        # The in-memory store is deterministic for the duration of a synchronous
        # test search.  A token exercises the same search_after/PIT connector path;
        # no independent snapshot object is needed for the offline tests.
        return f"fake-pit:{index}"

    async def close_log_pit(self, pit_id: str) -> None:
        return None

    async def open_state_pit(self, index: str, keep_alive: str = "10m") -> str | None:
        del keep_alive
        pit_id = f"fake-state-pit:{new_id()}"
        if index in _APPEND_ONLY_PATTERNS:
            self._state_pits[pit_id] = _HighWaterSnapshot(
                {name: len(self.docs[name]) for name in self._matching_indices(index)}
            )
            return pit_id
        # Deep-copy the source payloads: case documents are mutable, so retaining
        # references would not model Elasticsearch PIT snapshot semantics. The
        # type-preserving tree copy is several times faster than ``copy.deepcopy`` on
        # these JSON-shaped documents (full-population scans open one per scan).
        self._state_pits[pit_id] = [
            (idx, did, _tree_copy(src)) for idx, did, src in self._all_hits(index)
        ]
        return pit_id

    async def close_state_pit(self, pit_id: str) -> None:
        self._state_pits.pop(pit_id, None)

    async def index_template_exists(self, name: str) -> bool:
        return name in self.templates

    async def put_index_template(self, name: str, body: dict[str, Any]) -> None:
        self.templates[name] = body

    async def index_exists(self, name: str) -> bool:
        return self._resolve(name) in self.docs

    async def create_index(self, name: str, body: dict[str, Any] | None = None) -> None:
        if name not in self.docs:
            mapping = (body or {}).get("mappings")
            if not isinstance(mapping, dict):
                mapping = self._template_mapping(name)
            if mapping is not None:
                self.index_mappings[name] = copy.deepcopy(mapping)
        self.docs.setdefault(name, {})
        for alias in (body or {}).get("aliases", {}):
            self.alias_to_index[alias] = name

    def _template_mapping(self, name: str) -> dict[str, Any] | None:
        """The mapping of the highest-priority template whose patterns match ``name``."""
        best: tuple[int, dict[str, Any]] | None = None
        for body in self.templates.values():
            patterns = body.get("index_patterns") or []
            if isinstance(patterns, str):
                patterns = [patterns]
            if not any(fnmatch.fnmatchcase(name, str(pattern)) for pattern in patterns):
                continue
            mapping = ((body.get("template") or {}).get("mappings"))
            priority = int(body.get("priority") or 0)
            if isinstance(mapping, dict) and (best is None or priority > best[0]):
                best = (priority, mapping)
        return best[1] if best is not None else None

    # ----- templates and mappings (the audit contract's additive upgrade) -----
    async def get_index_template(self, name: str) -> dict[str, Any] | None:
        """The stored composable template body, or ``None`` (Elasticsearch's
        ``GET _index_template/<name>``, unwrapped from ``index_templates``)."""
        body = self.templates.get(name)
        return copy.deepcopy(body) if body is not None else None

    async def get_index_mapping(self, index: str) -> dict[str, dict[str, Any]]:
        """``{concrete index: {"mappings": ...}}`` for every index ``index`` names (a
        name, an alias, or a comma list of patterns), as ``GET <index>/_mapping``
        answers with ``ignore_unavailable``; an index created without a mapping
        answers an empty one."""
        return {
            name: {"mappings": copy.deepcopy(self.index_mappings.get(name, {}))}
            for name in self._matching_indices(index)
        }

    async def put_index_mapping(self, index: str, body: dict[str, Any]) -> None:
        """Add to the mapping of every index ``index`` names, as ``PUT
        <index>/_mapping`` does: new properties are added, a top-level parameter such
        as ``date_detection`` is set, and a property that exists with another type is
        refused (Elasticsearch never changes a field's type in place)."""
        names = self._matching_indices(index)
        if not names:
            raise RuntimeError(f"index_not_found_exception: no such index [{index}]")
        for name in names:
            # All or nothing per index, as Elasticsearch applies one mapping update.
            merged = copy.deepcopy(self.index_mappings.get(name, {}))
            _merge_mapping(merged, body, prefix="")
            self.index_mappings[name] = merged

    async def index_doc(
        self, index: str, doc: dict[str, Any], doc_id: str | None = None, refresh: bool = False
    ) -> str:
        # Production code writes to the contract write *aliases* (e.g.
        # ``tlsoc-agent-usage``) and reads back via the date-rolling pattern
        # ``<base>-*``. In a real cluster the alias points at a backing index
        # such as ``<base>-000001`` (created by bootstrap_indices), so the read
        # pattern resolves it. If the suite writes through such an alias without
        # having bootstrapped, auto-provision the backing index + alias exactly
        # like bootstrap_indices would, so the alias write lands somewhere the
        # ``<base>-*`` read pattern matches.
        if index not in self.alias_to_index and index not in self.docs:
            backing = f"{index}-000001"
            self.docs.setdefault(backing, {})
            self.alias_to_index[index] = backing
        return self._store(index, doc, doc_id)

    async def create_doc_strict(
        self,
        index: str,
        doc_id: str,
        doc: dict[str, Any],
        refresh: bool = False,
    ) -> bool:
        """Atomic event-loop create used by strict ledger regressions."""

        if index not in self.alias_to_index and index not in self.docs:
            backing = f"{index}-000001"
            self.docs.setdefault(backing, {})
            self.alias_to_index[index] = backing
        target = self._resolve(index)
        bucket = self.docs.setdefault(target, {})
        if doc_id in bucket:
            return False
        # Route the mutation through ``index_doc`` so fault-injection fakes which
        # model an unavailable ledger keep exercising the same persistence seam.
        # The bundled implementation contains no await before storing, so the
        # preceding check + this create remain one atomic event-loop turn.
        await self.index_doc(index, doc, doc_id=doc_id, refresh=refresh)
        return True

    async def delete_index(self, name: str) -> None:
        targets = set(self._matching_indices(name))
        target = self._resolve(name)
        if target in self.docs:
            targets.add(target)
        for concrete in targets:
            self.docs.pop(concrete, None)
            self.index_mappings.pop(concrete, None)
        for alias, backing in list(self.alias_to_index.items()):
            if backing in targets or alias == name:
                self.alias_to_index.pop(alias, None)

    async def delete_index_strict(self, name: str) -> bool:
        """Strict management-index delete; absence is the only false result."""
        targets = set(self._matching_indices(name))
        target = self._resolve(name)
        if target in self.docs:
            targets.add(target)
        existed = bool(targets or name in self.alias_to_index)
        await self.delete_index(name)
        return existed

    async def delete_doc(self, index: str, doc_id: str, refresh: bool = False) -> bool:
        """Delete a single document by id (used by RAG document management).
        Missing index/id is benign (returns False)."""
        target = self._resolve(index)
        bucket = self.docs.get(target)
        if bucket is not None and doc_id in bucket:
            del bucket[doc_id]
            return True
        return False

    async def delete_doc_strict(
        self, index: str, doc_id: str, refresh: bool = False
    ) -> bool:
        """Strict fake seam matching the real management-only delete contract."""
        return await self.delete_doc(index, doc_id, refresh=refresh)

    async def get_doc(self, index: str, doc_id: str) -> dict[str, Any] | None:
        target = self._resolve(index)
        return self.docs.get(target, {}).get(doc_id)

    async def compare_and_set_doc(
        self,
        index: str,
        doc_id: str,
        doc: dict[str, Any],
        expected_rev: int,
        refresh: bool = False,
    ) -> bool:
        """Atomic event-loop CAS used by offline multi-store concurrency tests."""
        del refresh
        target = self._resolve(index)
        bucket = self.docs.setdefault(target, {})
        current = bucket.get(doc_id)
        try:
            current_rev = int((current or {}).get("_rev", 0) or 0)
        except (TypeError, ValueError):
            current_rev = 0
        if current_rev != int(expected_rev):
            return False
        # No await occurs between the comparison and replacement, so two tasks
        # sharing this fake observe the same all-or-nothing transition.
        bucket[doc_id] = doc
        return True

    async def update_doc(
        self, index: str, doc_id: str, doc: dict[str, Any], refresh: bool = False
    ) -> None:
        target = self._resolve(index)
        self.docs.setdefault(target, {})
        existing = self.docs[target].get(doc_id, {})
        merged = {**existing, **doc}
        self.docs[target][doc_id] = merged

    async def search(self, index: str, body: dict[str, Any]) -> dict[str, Any]:
        return self._evaluate(index, body)

    async def count(self, index: str, body: dict[str, Any]) -> int:
        result = self._evaluate(index, {"query": body.get("query", {"match_all": {}}), "size": 0})
        return int(result["hits"]["total"]["value"])

    async def index_lifecycle_capabilities(self) -> dict[str, Any]:
        return dict(self.lifecycle_capabilities)

    async def put_index_lifecycle_policy(self, name: str, body: dict[str, Any]) -> None:
        self.lifecycle_policies[name] = body

    async def get_index_lifecycle_policy(self, name: str) -> dict[str, Any] | None:
        policy = self.lifecycle_policies.get(name)
        return dict(policy) if policy is not None else None

    async def get_owned_index_lifecycle_attachment(
        self, base: str, policy_name: str
    ) -> dict[str, Any]:
        if base not in {AUDIT_INDEX, USAGE_INDEX}:
            raise ValueError("lifecycle attachment inspection is limited to owned ledgers")
        template = self.templates.get(f"{base}-template") or {}
        template_settings = (
            template.get("template", {}).get("settings", {})
            if isinstance(template, dict)
            else {}
        )
        template_attached = bool(
            template_settings.get("index.lifecycle.name") == policy_name
            and template_settings.get("index.lifecycle.rollover_alias") == base
        )
        matching_indices = [
            name for name in self.docs if fnmatch.fnmatch(name, f"{base}-*")
        ]
        wildcard_settings = self.index_settings.get(f"{base}-*", {})
        attached_count = 0
        for name in matching_indices:
            settings = self.index_settings.get(name, wildcard_settings)
            if (
                settings.get("index.lifecycle.name") == policy_name
                and settings.get("index.lifecycle.rollover_alias") == base
            ):
                attached_count += 1
        all_existing_attached = attached_count == len(matching_indices)
        return {
            "verified": True,
            "template_attached": template_attached,
            "indices_total": len(matching_indices),
            "indices_attached": attached_count,
            "all_existing_indices_attached": all_existing_attached,
            "attached": bool(template_attached and all_existing_attached),
            "reason": (
                "Template and existing indices carry the expected lifecycle settings."
                if template_attached and all_existing_attached
                else "Template or existing-index lifecycle settings are missing or drifted."
            ),
        }

    async def index_lifecycle_policy_exists(self, name: str) -> bool:
        return await self.get_index_lifecycle_policy(name) is not None

    async def delete_index_lifecycle_policy(self, name: str) -> None:
        self.lifecycle_policies.pop(name, None)

    async def put_index_settings(self, index: str, settings: dict[str, Any]) -> None:
        self.index_settings[index] = dict(settings)

    async def remove_index_lifecycle(self, index: str) -> None:
        self.index_settings.pop(index, None)

    async def close(self) -> None:
        return None

    # ----- query engine -----
    def _all_hits(self, pattern: str) -> list[tuple[str, str, dict[str, Any]]]:
        hits: list[tuple[str, str, dict[str, Any]]] = []
        for name in self._matching_indices(pattern):
            for did, src in self.docs[name].items():
                hits.append((name, did, src))
        return hits

    def _evaluate(self, pattern: str, body: dict[str, Any], *, skip: set[str] | None = None) -> dict[str, Any]:
        query = body.get("query", {"match_all": {}})
        pit = body.get("pit") or {}
        pit_id = pit.get("id") if isinstance(pit, dict) else None
        if pit_id and str(pit_id).startswith("fake-state-pit:"):
            if str(pit_id) not in self._state_pits:
                raise RuntimeError("point-in-time snapshot was not found or has expired")
            snapshot = self._state_pits[str(pit_id)]
            candidates = snapshot.rows(self.docs) if isinstance(snapshot, _HighWaterSnapshot) else snapshot
        else:
            candidates = self._all_hits(pattern)
            if skip:
                # Round 19: a search does not read closed indices (as Elasticsearch).
                candidates = [row for row in candidates if row[0] not in skip]
        matched = [
            (idx, did, src)
            for (idx, did, src) in candidates
            if _matches(query, did, src, idx)
        ]

        # Sorting
        sort = body.get("sort")
        if sort:
            missing = _sort_missing(sort)
            for clause in reversed(_normalise_sort(sort)):
                field, order = clause
                reverse = order == "desc"
                matched.sort(
                    key=lambda t, f=field: _sort_key(t[1], t[2], f),
                    reverse=reverse,
                )
                # An explicit ``missing`` places the documents without the field as
                # Elasticsearch does, whatever the order (a stable second pass).
                if missing.get(field) in ("_last", "_first"):
                    last = missing[field] == "_last"
                    matched.sort(key=lambda t, f=field, last=last: (
                        (dotted_get(t[2], f) is None) == last))

        total = len(matched)
        relation = "eq"
        track = body.get("track_total_hits")
        if isinstance(track, int) and not isinstance(track, bool) and track >= 0 and total > track:
            # Elasticsearch counts accurately up to the integer, then reports it as a
            # lower bound.
            total, relation = track, "gte"
        normalised_sort = _normalise_sort(sort)
        search_after = body.get("search_after")
        if search_after is not None and normalised_sort:
            matched = [
                row
                for row in matched
                if _is_after(
                    _sort_values(row[1], row[2], normalised_sort),
                    list(search_after),
                    normalised_sort,
                )
            ]
        frm = int(body.get("from", 0) or 0)
        size = int(body.get("size", 10))
        window = matched[frm: frm + size] if size > 0 else []
        projector = _source_projector(body.get("_source"))
        hits = [
            {
                "_index": idx,
                "_id": did,
                "_score": None,
                "_source": projector(src) if projector is not None and isinstance(src, dict) else src,
                "sort": _sort_values(did, src, _normalise_sort(sort)) if sort else None,
            }
            for (idx, did, src) in window
        ]
        result: dict[str, Any] = {
            "hits": {"total": {"value": total, "relation": relation}, "hits": hits},
        }
        if pit_id:
            # A point-in-time search answers with the (possibly refreshed) PIT id.
            result["pit_id"] = str(pit_id)
        aggs = body.get("aggs") or body.get("aggregations")
        if aggs:
            sources = [src for (_i, _d, src) in matched]
            if "_index" in repr(aggs):
                # Round 19: only an aggregation that reads ``_index`` needs the indices
                # (keeps the two-argument form that tests wrap).
                result["aggregations"] = _aggregate(aggs, sources, [idx for (idx, _d, _s) in matched])
            else:
                result["aggregations"] = _aggregate(aggs, sources)
        return result


def _flatten(src: Any, prefix: str = "") -> list[tuple[str, Any]]:
    """Every leaf ``(dotted path, value)`` of a document (a list's items share its
    path; a flattened dotted key is kept as it is)."""
    out: list[tuple[str, Any]] = []
    if isinstance(src, dict):
        for key, value in src.items():
            path = f"{prefix}{key}"
            if isinstance(value, dict):
                out.extend(_flatten(value, path + "."))
            elif isinstance(value, list):
                for item in value:
                    if isinstance(item, dict):
                        out.extend(_flatten(item, path + "."))
                    elif item is not None:
                        out.append((path, item))
            elif value is not None:
                out.append((path, value))
    return out


def _infer_type(path: str, value: Any) -> str:
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "long" if isinstance(value, int) else "double"
    if _is_ip_field(path):
        try:
            ipaddress.ip_address(str(value).strip())
            return "ip"
        except ValueError:
            return "keyword"
    return "keyword"


def _project_source(src: Any, spec: Any) -> Any:
    """Elasticsearch ``_source`` filtering for a hit: a field list (or one field, or
    ``{"includes": [...], "excludes": [...]}``) returns only the matching fields
    (wildcards and dotted paths into objects allowed). Boolean and absent specs return
    the document unchanged, as before (callers asking for ``_source: false`` never read
    it)."""
    projector = _source_projector(spec)
    return src if projector is None or not isinstance(src, dict) else projector(src)


def _source_projector(spec: Any) -> Callable[[dict[str, Any]], dict[str, Any]] | None:
    """:func:`_project_source` compiled once for a search (``None``: the identity), so
    a projected full-population scan does not re-parse the spec for every hit."""
    if spec is None or isinstance(spec, bool):
        return None
    if isinstance(spec, str):
        includes, excludes = [spec], []
    elif isinstance(spec, (list, tuple)):
        includes, excludes = [str(x) for x in spec], []
    elif isinstance(spec, dict):
        raw_in = spec.get("includes", spec.get("include"))
        raw_ex = spec.get("excludes", spec.get("exclude"))
        includes = [raw_in] if isinstance(raw_in, str) else [str(x) for x in raw_in or []]
        excludes = [raw_ex] if isinstance(raw_ex, str) else [str(x) for x in raw_ex or []]
    else:
        return None

    # Literal patterns are matched by set membership and only wildcard ones through
    # ``fnmatch``, with exactly the semantics of matching every pattern with ``fnmatch``.
    in_exact, in_wild = _split_patterns(includes)
    ex_exact, ex_wild = _split_patterns(excludes)
    # ``pat.startswith(path + ".")`` for some include ⇔ ``path`` is one of the dotted
    # prefixes of an include; a leading ``*`` may match below any object.
    in_prefixes = {pat[:i] for pat in includes for i, ch in enumerate(pat) if ch == "."}
    star_prefix = any(pat.startswith("*") for pat in includes)

    def matched(path: str, exact: set[str], wild: list[str]) -> bool:
        return path in exact or any(fnmatch.fnmatchcase(path, pat) for pat in wild)

    def pick(node: dict[str, Any], prefix: str) -> dict[str, Any]:
        out: dict[str, Any] = {}
        for key, value in node.items():
            path = f"{prefix}{key}"
            if (ex_exact or ex_wild) and matched(path, ex_exact, ex_wild):
                continue
            if not includes or matched(path, in_exact, in_wild):
                out[key] = _tree_copy(value)
            elif isinstance(value, dict) and (star_prefix or path in in_prefixes):
                inner = pick(value, path + ".")
                if inner:
                    out[key] = inner
        return out

    return lambda src: pick(src, "")


_GLOB_CHARS = frozenset("*?[")


def _split_patterns(patterns: list[str]) -> tuple[set[str], list[str]]:
    """``(literal patterns, wildcard patterns)``: a literal ``fnmatch`` pattern matches
    exactly itself, so it is checked by set membership."""
    exact = {pat for pat in patterns if not (_GLOB_CHARS & set(pat))}
    return exact, [pat for pat in patterns if pat not in exact]


def _merge_mapping(current: dict[str, Any], update: dict[str, Any], *, prefix: str) -> None:
    """Merge a ``PUT _mapping`` body into ``current`` (see
    :meth:`InMemoryESClient.put_index_mapping`)."""
    for key, value in update.items():
        if key != "properties":
            current[key] = copy.deepcopy(value)
            continue
        properties = current.setdefault("properties", {})
        for name, spec in (value or {}).items():
            existing = properties.get(name)
            if not isinstance(existing, dict):
                properties[name] = copy.deepcopy(spec)
                continue
            old_type, new_type = existing.get("type", "object"), spec.get("type", "object")
            if old_type != new_type:
                raise RuntimeError(
                    f"illegal_argument_exception: mapper [{prefix}{name}] cannot be changed "
                    f"from type [{old_type}] to [{new_type}]"
                )
            if isinstance(spec.get("properties"), dict):
                _merge_mapping(existing, {"properties": spec["properties"]}, prefix=f"{prefix}{name}.")


_ATOMIC_TYPES = (str, int, float, bool, type(None))


def _tree_copy(value: Any) -> Any:
    """A deep copy of a JSON-shaped document (dict/list/tuple/scalars) that preserves
    every type; anything exotic falls back to :func:`copy.deepcopy`."""
    kind = type(value)
    if kind is dict:
        return {k: (v if type(v) in _ATOMIC_TYPES else _tree_copy(v)) for k, v in value.items()}
    if kind is list:
        return [v if type(v) in _ATOMIC_TYPES else _tree_copy(v) for v in value]
    if kind in _ATOMIC_TYPES:
        return value
    if kind is tuple:
        return tuple(_tree_copy(v) for v in value)
    return copy.deepcopy(value)


# --------------------------------------------------------------------------- #
# Query matching
# --------------------------------------------------------------------------- #
def _matches(
    query: dict[str, Any], doc_id: str, src: dict[str, Any], index: str = ""
) -> bool:
    if not query or "match_all" in query:
        return True
    if "bool" in query:
        return _matches_bool(query["bool"], doc_id, src, index)
    if "term" in query:
        (field, value), = query["term"].items()
        insensitive = False
        if isinstance(value, dict):
            # The long form: ``{"value": ..., "case_insensitive": true}``.
            insensitive = bool(value.get("case_insensitive", False))
            value = value.get("value")
        if insensitive:
            return _term_match(src, field, value, index=index, insensitive=True)
        return _term_match(src, field, value, index=index)
    if "terms" in query:
        (field, values), = query["terms"].items()
        if _is_ip_field(field):
            return any(_term_match(src, field, v, index=index) for v in values)
        actual = index if field == "_index" else dotted_get(src, field)
        actual_list = actual if isinstance(actual, list) else [actual]
        return any(str(a) in {str(v) for v in values} for a in actual_list)
    if "range" in query:
        (field, bounds), = query["range"].items()
        return _range_match(src, field, bounds)
    if "ids" in query:
        return doc_id in {str(v) for v in query["ids"].get("values", [])}
    if "exists" in query:
        return dotted_get(src, query["exists"]["field"]) is not None
    if "match" in query:
        (field, value), = query["match"].items()
        actual = dotted_get(src, field)
        return actual is not None and str(value).lower() in str(actual).lower()
    if "match_phrase" in query:
        # A stand-in for an analysed phrase: a case-insensitive substring.
        (field, value), = query["match_phrase"].items()
        if isinstance(value, dict):
            value = value.get("query", "")
        actual = dotted_get(src, field)
        values = actual if isinstance(actual, list) else [actual]
        needle = str(value).lower()
        return any(v is not None and needle in str(v).lower() for v in values)
    if "wildcard" in query:
        (field, spec), = query["wildcard"].items()
        if isinstance(spec, dict):
            pattern = str(spec.get("value", spec.get("wildcard", "")))
            insensitive = bool(spec.get("case_insensitive", False))
        else:
            pattern, insensitive = str(spec), False
        regex = _wildcard_regex(pattern, insensitive)
        actual = dotted_get(src, field)
        values = actual if isinstance(actual, list) else [actual]
        return any(isinstance(v, str) and regex.fullmatch(v) is not None for v in values)
    if "prefix" in query:
        (field, spec), = query["prefix"].items()
        prefix = str(spec.get("value", "")) if isinstance(spec, dict) else str(spec)
        actual = dotted_get(src, field)
        values = actual if isinstance(actual, list) else [actual]
        return any(isinstance(v, str) and v.startswith(prefix) for v in values)
    if "multi_match" in query:
        mm = query["multi_match"]
        needle = str(mm.get("query", "")).lower()
        return any(
            needle in str(dotted_get(src, f)).lower()
            for f in mm.get("fields", [])
            if dotted_get(src, f) is not None
        )
    if "query_string" in query:
        # Minimal offline support for the operator-authored per-feed query (Wave 6):
        # space/AND-separated ``field:value`` clauses (ALL must match). Enough to
        # exercise a feed-scoping filter without a real Lucene parser. A clause with
        # no ``:`` is treated as a free-text substring over the ``message`` field.
        qs = str(query["query_string"].get("query", "")).strip()
        if not qs:
            return True
        clauses = [c for c in re.split(r"\s+(?:and|AND)\s+|\s+", qs) if c]
        for clause in clauses:
            if ":" in clause:
                field, _, value = clause.partition(":")
                if not _term_match(src, field.strip(), value.strip(), index=index):
                    return False
            else:
                msg = dotted_get(src, "message")
                if msg is None or clause.lower() not in str(msg).lower():
                    return False
        return True
    return False


def _matches_bool(
    b: dict[str, Any], doc_id: str, src: dict[str, Any], index: str = ""
) -> bool:
    for clause in b.get("filter", []) + b.get("must", []):
        if not _matches(clause, doc_id, src, index):
            return False
    for clause in b.get("must_not", []):
        if _matches(clause, doc_id, src, index):
            return False
    should = b.get("should", [])
    if should:
        has_hard = bool(b.get("filter") or b.get("must"))
        min_should = int(b.get("minimum_should_match", 0 if has_hard else 1))
        if min_should <= 0:
            return True
        # Stop at the first ``min_should`` matching clauses (a query never reads the
        # rest, and a large ``should`` list is evaluated once per document).
        hits = 0
        for clause in should:
            if _matches(clause, doc_id, src, index):
                hits += 1
                if hits >= min_should:
                    return True
        return False
    return True


def _term_match(
    src: dict[str, Any], field: str, value: Any, *, index: str = "", insensitive: bool = False,
) -> bool:
    actual = index if field == "_index" else dotted_get(src, field)
    if actual is None:
        return False
    if _is_ip_field(field):
        return _ip_match(actual, value)
    if insensitive:
        wanted = str(value).lower()
        return any(str(a).lower() == wanted for a in (actual if isinstance(actual, list) else [actual]))
    if isinstance(actual, list):
        return str(value) in {str(a) for a in actual}
    return str(actual) == str(value)


def _is_ip_field(field: str) -> bool:
    """Fields Elasticsearch maps as ``ip`` here and in ECS (``client.ip``,
    ``source.ip``): their last path segment is ``ip``."""
    return field == "ip" or field.endswith(".ip")


def _ip_match(actual: Any, value: Any) -> bool:
    """An ``ip`` field term: equal addresses (in any spelling), or an address inside
    a CIDR value. A value that is not an address falls back to text equality."""
    values = actual if isinstance(actual, list) else [actual]
    text = str(value).strip()
    try:
        network = ipaddress.ip_network(text, strict=False) if "/" in text else None
        address = None if network is not None else ipaddress.ip_address(text)
    except ValueError:
        return any(str(a) == text for a in values)
    for item in values:
        try:
            candidate = ipaddress.ip_address(str(item).strip())
        except ValueError:
            continue
        if network is not None and candidate.version == network.version and candidate in network:
            return True
        if address is not None and candidate == address:
            return True
    return False


@functools.lru_cache(maxsize=1024)
def _wildcard_regex(pattern: str, insensitive: bool) -> "re.Pattern[str]":
    """An Elasticsearch ``wildcard`` pattern (``*`` any run, ``?`` one character,
    ``\\`` escapes the next) as an anchored regular expression."""
    out: list[str] = []
    i = 0
    while i < len(pattern):
        ch = pattern[i]
        if ch == "\\" and i + 1 < len(pattern):
            out.append(re.escape(pattern[i + 1]))
            i += 2
            continue
        out.append(".*" if ch == "*" else "." if ch == "?" else re.escape(ch))
        i += 1
    flags = re.DOTALL | (re.IGNORECASE if insensitive else 0)
    return re.compile("".join(out), flags)


def _range_match(src: dict[str, Any], field: str, bounds: dict[str, Any]) -> bool:
    actual = _to_comparable(dotted_get(src, field))
    if actual is None:
        return False
    for op in ("gte", "gt", "lte", "lt"):
        if op in bounds:
            bound = _to_comparable(bounds[op])
            if bound is None:
                continue
            if op == "gte" and not actual >= bound:
                return False
            if op == "gt" and not actual > bound:
                return False
            if op == "lte" and not actual <= bound:
                return False
            if op == "lt" and not actual < bound:
                return False
    return True


# --------------------------------------------------------------------------- #
# Sorting
# --------------------------------------------------------------------------- #
def _normalise_sort(sort: Any) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    for item in sort or []:
        if isinstance(item, str):
            out.append((item, "asc"))
        elif isinstance(item, dict):
            for field, spec in item.items():
                order = spec.get("order", "asc") if isinstance(spec, dict) else str(spec)
                out.append((field, order))
    return out


def _sort_missing(sort: Any) -> dict[str, str]:
    """``{field: "_last" | "_first"}`` for each sort clause that states ``missing``."""
    out: dict[str, str] = {}
    for item in sort if isinstance(sort, list) else [sort]:
        if isinstance(item, dict):
            for field, spec in item.items():
                if isinstance(spec, dict) and isinstance(spec.get("missing"), str):
                    out[field] = spec["missing"]
    return out


def _sort_key(doc_id: str, src: dict[str, Any], field: str) -> Any:
    if field in ("_id", "_doc", "_shard_doc"):
        return doc_id
    val = _to_comparable(dotted_get(src, field))
    return val if val is not None else float("-inf")


def _sort_values(doc_id: str, src: dict[str, Any], sort: list[tuple[str, str]]) -> list[Any]:
    return [_sort_key(doc_id, src, f) for (f, _o) in sort]


def _is_after(
    values: list[Any], marker: list[Any], sort: list[tuple[str, str]]
) -> bool:
    """Lexicographic ``search_after`` comparison for the emitted fake sort values."""
    if len(values) != len(marker):
        return False
    for value, prior, (_field, order) in zip(values, marker, sort):
        if value == prior:
            continue
        try:
            return value > prior if order == "asc" else value < prior
        except TypeError:
            left, right = str(value), str(prior)
            return left > right if order == "asc" else left < right
    return False


# --------------------------------------------------------------------------- #
# Aggregations
# --------------------------------------------------------------------------- #
def _aggregate(aggs: dict[str, Any], sources: list[dict[str, Any]],
               indices: list[str] | None = None) -> dict[str, Any]:
    """The aggregations of ``aggs`` over ``sources``. ``indices`` (parallel to
    ``sources``, Round 19) names each document's index, so ``terms`` on ``_index`` and
    ``_index`` clauses inside ``filters`` answer as Elasticsearch does."""
    idx_of = indices if indices is not None and len(indices) == len(sources) else [""] * len(sources)
    out: dict[str, Any] = {}
    for name, body in aggs.items():
        if "terms" in body:
            field = body["terms"]["field"]
            size = int(body["terms"].get("size", 10))
            sub = body.get("aggs") or body.get("aggregations")
            counts: dict[str, int] = {}
            members: dict[str, list[int]] = {}
            for pos, src in enumerate(sources):
                val = idx_of[pos] if field == "_index" else dotted_get(src, field)
                if val is None or val == "":
                    continue
                for v in dict.fromkeys(str(x) for x in (val if isinstance(val, list) else [val])):
                    counts[v] = counts.get(v, 0) + 1
                    members.setdefault(v, []).append(pos)
            buckets = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[:size]
            rows: list[dict[str, Any]] = []
            for k, c in buckets:
                row: dict[str, Any] = {"key": k, "doc_count": c}
                if sub:
                    # Round 19: a sub-aggregation per terms bucket (the per-index ages).
                    picked = members.get(k, [])
                    row.update(_aggregate(sub, [sources[i] for i in picked], [idx_of[i] for i in picked]))
                rows.append(row)
            out[name] = {"buckets": rows}
        elif "cardinality" in body:
            field = body["cardinality"]["field"]
            distinct = {
                str(v)
                for src in sources
                for v in ([dotted_get(src, field)] if not isinstance(dotted_get(src, field), list)
                          else dotted_get(src, field))
                if v is not None
            }
            out[name] = {"value": len(distinct)}
        elif "value_count" in body:
            field = body["value_count"]["field"]
            out[name] = {"value": sum(1 for src in sources if dotted_get(src, field) is not None)}
        elif "date_histogram" in body:
            dh = body["date_histogram"]
            field = dh["field"]
            keyer = _histogram_keyer(dh)
            buckets_map: dict[int, int] = {}
            for src in sources:
                ts = _to_comparable(dotted_get(src, field))
                if ts is None:
                    continue
                bucket = keyer(ts)
                buckets_map[bucket] = buckets_map.get(bucket, 0) + 1
            out[name] = {
                "buckets": [
                    {"key": k, "doc_count": c} for k, c in sorted(buckets_map.items())
                ]
            }
        elif "composite" in body:
            out[name] = _composite(body, sources)
        elif "filters" in body:
            named = (body["filters"] or {}).get("filters") or {}
            sub = body.get("aggs") or body.get("aggregations")
            buckets: dict[str, Any] = {}
            for key, query in named.items():
                picked = [pos for pos, src in enumerate(sources) if _matches(query, "", src, idx_of[pos])]
                held = [sources[pos] for pos in picked]
                bucket: dict[str, Any] = {"doc_count": len(held)}
                if sub:
                    # Round 18: a sub-aggregation per bucket (the entity role timeline).
                    bucket.update(_aggregate(sub, held, [idx_of[pos] for pos in picked]))
                buckets[key] = bucket
            out[name] = {"buckets": buckets}
        elif "min" in body or "max" in body:
            # Round 18: the earliest / latest value (first and last seen).
            op = "min" if "min" in body else "max"
            field = body[op]["field"]
            values = [v for v in (_to_comparable(dotted_get(src, field)) for src in sources) if v is not None]
            out[name] = {"value": (min(values) if op == "min" else max(values)) if values else None}
    return out


# Elasticsearch ``calendar_interval`` spellings → the calendar unit they bucket by.
# Calendar intervals only accept ONE unit (``1M``, never ``2M``); anything else falls
# through to fixed-width arithmetic, exactly as before.
_CALENDAR_UNITS = {
    "minute": "minute", "1m": "minute",
    "hour": "hour", "1h": "hour",
    "day": "day", "1d": "day",
    "week": "week", "1w": "week",
    "month": "month", "1M": "month",
    "quarter": "quarter", "1q": "quarter",
    "year": "year", "1y": "year",
}


def _histogram_keyer(dh: dict[str, Any]) -> Any:
    """``epoch millis → bucket key (epoch millis of the bucket start)`` for one
    ``date_histogram`` spec.

    ``calendar_interval`` buckets are whole calendar periods in ``time_zone`` (default
    UTC; ISO weeks start on Monday, as in Elasticsearch), so a month bucket starts on
    the 1st at local midnight. The previous fake parsed ``"1M"`` as one HOUR and
    ``"month"``/``"week"`` as the one-hour fallback, silently returning hourly buckets
    for every calendar request (Round 12 diagnosis E8). ``fixed_interval`` keeps its
    fixed-width UTC arithmetic."""
    calendar = dh.get("calendar_interval")
    if calendar is not None and str(calendar) in _CALENDAR_UNITS:
        unit = _CALENDAR_UNITS[str(calendar)]
        if unit == "minute":
            return lambda ts: int(ts // 60_000) * 60_000
        from ..engine.time_windows import period_start, zone_for

        zone, _name = zone_for(dh.get("time_zone") or "UTC")

        def calendar_key(ts: float) -> int:
            instant = datetime.fromtimestamp(ts / 1000.0, tz=timezone.utc)
            return int(period_start(instant, unit, zone).timestamp() * 1000)

        return calendar_key
    interval_ms = _interval_to_ms(str(dh.get("fixed_interval", calendar or "1h")))
    return lambda ts: int(ts // interval_ms) * interval_ms


def _composite_values(src: dict[str, Any], spec: dict[str, Any]) -> list[Any] | None:
    """The value list one composite SOURCE yields for one document (``None`` = the
    document produces no bucket for this source)."""
    if "terms" in spec:
        terms = spec["terms"]
        raw = dotted_get(src, terms["field"])
        values = raw if isinstance(raw, list) else ([] if raw is None else [raw])
        keys: list[Any] = []
        for value in values:
            if value is None:
                continue
            key = value if isinstance(value, (bool, int, float)) else str(value)
            if key not in keys:
                keys.append(key)
        if keys:
            return keys
        return [None] if terms.get("missing_bucket") else None
    if "date_histogram" in spec:
        dh = spec["date_histogram"]
        ts = _to_comparable(dotted_get(src, dh["field"]))
        if ts is None:
            return [None] if dh.get("missing_bucket") else None
        return [_histogram_keyer(dh)(ts)]
    raise ValueError(f"unsupported composite source {spec!r}")


def _composite_order(value: Any) -> tuple:
    # Elasticsearch's default ``missing_order`` for an ascending source is FIRST.
    if value is None:
        return (0, 0, "")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return (1, float(value), "")
    return (2, 0, str(value))


def _composite(body: dict[str, Any], sources: list[dict[str, Any]]) -> dict[str, Any]:
    """A faithful-enough ``composite`` aggregation: terms + date_histogram sources,
    ``missing_bucket``, ``size``, ``after`` paging and an ``after_key`` (present whenever
    the page holds buckets, as in Elasticsearch). A multi-valued field emits one bucket
    combination per distinct value; each document counts once per combination.
    Sub-aggregations run per bucket through the same evaluator."""
    comp = body["composite"]
    size = int(comp.get("size", 10))
    spec_sources: list[tuple[str, dict[str, Any]]] = []
    for item in comp.get("sources") or []:
        (name, spec), = item.items()
        spec_sources.append((name, spec))
    members: dict[tuple, list[dict[str, Any]]] = {}
    for src in sources:
        per_source: list[list[Any]] = []
        skip = False
        for _name, spec in spec_sources:
            values = _composite_values(src, spec)
            if values is None:
                skip = True
                break
            per_source.append(values)
        if skip:
            continue
        combos: list[tuple] = [()]
        for values in per_source:
            combos = [combo + (value,) for combo in combos for value in values]
        for combo in dict.fromkeys(combos):
            members.setdefault(combo, []).append(src)
    ordered = sorted(members, key=lambda k: tuple(_composite_order(v) for v in k))
    after = comp.get("after")
    if isinstance(after, dict):
        marker = tuple(_composite_order(after.get(name)) for name, _ in spec_sources)
        ordered = [k for k in ordered if tuple(_composite_order(v) for v in k) > marker]
    page = ordered[: max(0, size)]
    sub_aggs = body.get("aggs") or body.get("aggregations")
    buckets = []
    for combo in page:
        bucket: dict[str, Any] = {
            "key": {name: value for (name, _spec), value in zip(spec_sources, combo)},
            "doc_count": len(members[combo]),
        }
        if sub_aggs:
            bucket.update(_aggregate(sub_aggs, members[combo]))
        buckets.append(bucket)
    out: dict[str, Any] = {"buckets": buckets}
    if buckets:
        out["after_key"] = dict(buckets[-1]["key"])
    return out


def _interval_to_ms(interval: str) -> int:
    """Fixed-width interval in millis (``ms``/``s``/``m``/``h``/``d``); an unreadable
    spelling keeps the historical one-hour fallback."""
    text = str(interval).strip()
    if text.endswith("ms"):
        try:
            return max(1, int(text[:-2]))
        except ValueError:
            return 3_600_000
    units = {"s": 1000, "m": 60_000, "h": 3_600_000, "d": 86_400_000}
    try:
        return max(1, int(text[:-1]) * units.get(text[-1], 3_600_000))
    except (ValueError, IndexError):
        return 3_600_000

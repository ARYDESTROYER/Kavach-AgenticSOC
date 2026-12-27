"""Elasticsearch / ELK pull connector.

A faithful wrapper of the suite's existing read-only Elasticsearch access. It
implements the :class:`PullConnector` SPI by REUSING the centralised query
builders (:mod:`app.es.querybuilder`) and reproducing — byte-for-byte — the
search body and KQL rendering the legacy ``es_query`` tool emits, so a later
rewire of ``app/tools/es_query.py`` and ``app/engine/poller.py`` onto this
connector is behaviour-preserving (every existing test stays green).

The connector NEVER sees source-native records leaking into the engine: it
normalises every hit to OCSF via :func:`app.ocsf.ecs_to_ocsf`, and the engine
consumes :class:`app.models.RawEvent` projections produced by
``RawEvent.from_hit`` (the same extraction path the legacy code uses).

All ES access flows through :class:`app.es.base.BaseESClient.search_logs`, which
is backed exclusively by the scoped, read-only API key (Non-negotiable #1).
"""

from __future__ import annotations

import asyncio
import copy
import logging
import re
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from pydantic import Field

from ..config import IndexPattern, Preferences
from ..constants import (
    DATA_STREAM_BACKING_INDEX_PATTERN, DEFAULT_SEVERITY_SCALE_MAX, IndexRole, IngestMode, SourceType,
)
from ..es.base import BaseESClient
from ..es.querybuilder import future_dated_query, ids_query, late_arrival_query, poll_query
from ..models import Cursor, RawEvent, make_cursor_event_key, split_cursor_event_key
from ..ocsf import OCSFEvent, ecs_to_ocsf, score_to_severity_id
from ..utils import dotted_get, now_utc, parse_es_timestamp, relative_to_millis, to_millis
from . import future_dated
from .base import (
    AGGREGATE_INTERVALS,
    MATCHED_AS_FIELD,
    AggregateBucket,
    AggregateResult,
    AuthField,
    ConnectionTest,
    ConnectorManifest,
    PullConnector,
    QueryRendering,
    SearchResult,
    StructuredQuery,
    RECORD_KIND_FIELD,
    AuditWriteFailed,
    ReadNotScoped,
    aggregate_field,
    announce_send,
    is_extended_group_field,
)
from .entity_fields import (
    KEYWORD_SUBFIELD,
    EntityClause,
    EntityMatch,
    FieldCap,
    candidate_paths,
    entity_clause,
    entity_fields_for,
    exact_value_clause,
    kql_text,
    parse_field_caps,
    role_clauses,
)

# Parity constants with ``app/tools/es_query.py`` (keep these in lock-step).
_MAX_SIZE = 200
_DEFAULT_SIZE = 50
_POLL_PIT_KEEP_ALIVE = "1m"
_MAX_FRONTIER_PAGES = 64
_MAX_LATE_PAGES = 32
# ES/OpenSearch default index.max_result_window — offset (from+size) pagination cannot
# cross it without the engine rejecting the search. The non-PIT fallback caps the drain
# here and defers the remainder to the next tick (audit #6).
_MAX_RESULT_WINDOW = 10_000

logger = logging.getLogger("tlsoc.connectors.elastic")


@dataclass
class FeedScan:
    """One feed's poll result + the watermark of EVERY hit it READ (#4 no-skip).

    ``events`` are the KEPT events (this feed's most-specific owns) — the ones the
    poller correlates/registers. ``scan_max_ts`` / ``scan_boundary_ids`` describe the
    full SCANNED window (kept AND dropped hits): the broad feed reads hits owned by a
    narrower overlapping feed and DROPS them (longest-pattern-wins), but it must still
    advance ITS OWN cursor over the whole window it scanned — otherwise the dropped
    hits' time window is passed over and the broad feed's own newer events beyond it are
    SKIPPED forever (#4). The dropped hits are independently owned + processed by the
    narrower feed via that feed's own cursor, so nothing is lost or duplicated.

    ``scan_recent_event_millis`` carries the exact identities observed in the
    bounded late-arrival window; ``overlap_backfill_complete`` prevents an upgraded
    cursor from replaying history before that ledger has been filled.  A
    ``scan_max_ts`` of zero means the feed read no hits this tick."""

    events: list[RawEvent] = field(default_factory=list)
    scan_max_ts: int = 0
    scan_boundary_ids: list[str] = field(default_factory=list)
    scan_recent_event_millis: dict[str, int] = field(default_factory=dict)
    overlap_backfill_complete: bool = False


def _http_status(exc: Exception) -> int | None:
    """Best-effort HTTP status from an ES driver exception (401/403/...), else None
    (network/TLS errors have no status). Works without importing the driver."""
    status = getattr(exc, "status_code", None)
    if status is None:
        status = getattr(getattr(exc, "meta", None), "status", None)
    try:
        return int(status) if status is not None else None
    except (TypeError, ValueError):
        return None


_BRACKETED_RE = re.compile(r"\[([^\[\]\s]{1,256})\]")
# Round 20 (LOGS-D26): a data stream's backing index names its stream.
_DATA_STREAM_BACKING_RE = re.compile(DATA_STREAM_BACKING_INDEX_PATTERN)
# Round 12 (SPEC P0-5): calendar bucket widths the chat ``log_stats`` tool may ask for,
# mapped to the ``calendar_interval`` unit (Elasticsearch and OpenSearch spell them the
# same way). Everything in ``AGGREGATE_INTERVALS`` except ``1w`` stays a fixed width.
CALENDAR_INTERVALS: dict[str, str] = {"1w": "week", "1M": "month", "1q": "quarter", "1y": "year"}
# An IANA timezone name for ``date_histogram.time_zone`` (never free text).
_TZ_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_+/-]{0,63}$")


class IncompleteSearchError(RuntimeError):
    """An Elasticsearch-family search answered HTTP 200 from only part of its data (a
    failed shard or a timed-out search), so no count it carries is exact."""


def response_is_complete(resp: Any) -> bool:
    """Did a native search answer from ALL of its data?

    ``False`` when the response says it timed out or that a shard failed: with the
    default ``allow_partial_search_results`` a cluster answers HTTP 200 with the failed
    shards' hits (and their share of every total and aggregation) missing, so the
    figures are lower bounds at best. A shard the cluster SKIPPED (no document could
    match) is not a failure. A response without ``_shards`` (the in-memory backend, a
    mocked client) carries no such evidence and is complete. The rule
    ``stores.cases.check_complete_response`` applies to the suite's own state, restated
    here because a connector never imports the stores."""
    if not isinstance(resp, dict):
        return True
    if resp.get("timed_out") is True:
        return False
    shards = resp.get("_shards")
    if isinstance(shards, dict):
        try:
            failed = int(shards.get("failed") or 0)
        except (TypeError, ValueError):
            return False
        if failed > 0:
            return False
    return True


def _fields_named_in(exc: Exception, fields: Any) -> set[str]:
    """The given field names an ES 400 names in brackets ("fielddata is disabled on
    [user.name]"), searched in the message and the structured error body."""
    wanted = set(fields)
    texts = [str(exc)]
    for attr in ("info", "body"):
        value = getattr(exc, attr, None)
        if value is not None:
            texts.append(str(value))
    found: set[str] = set()
    for blob in texts:
        found.update(m for m in _BRACKETED_RE.findall(blob) if m in wanted)
    return found


# --------------------------------------------------------------------------- #
# Round 14 (SPEC §4.6.1): the exact Logs filters
# --------------------------------------------------------------------------- #
class LogFilterQuery(StructuredQuery):
    """A :class:`StructuredQuery` with the exact Logs filters of Round 14.

    The bundled Elastic-family connectors (Elasticsearch, OpenSearch, Wazuh) compile
    these natively in :meth:`ElasticConnector.search`, :meth:`ElasticConnector.aggregate`
    and :meth:`ElasticConnector.aggregate_composite`, so a filtered count and the events
    a filtered search returns describe one population. Any other connector receives an
    ordinary ``StructuredQuery`` and the caller filters its rows itself.

    * ``rule_any``: an exact (equality) match against ANY rule identity of an event: the
      source's rule field, its rule name field, or the suite rule the event is classified
      as (``Preferences.rule_catalog``, first enabled match in priority order, the
      classification :meth:`app.models.RawEvent.from_hit` applies). The Console shows a
      row's rule as one of these, a case records the classified one, and the chat's exact
      aggregation groups by the rule field, so a value taken from any of them filters to
      the events that carry it. Never a substring or analysed match.
    * ``severity_lt``: an exclusive upper bound on the raw severity field, beside the
      inherited inclusive ``severity_gte`` (both already projected through the source's
      own ceiling by :func:`app.engine.severity_levels.raw_range`).
    * ``severity_missing``: an event with no severity value also matches (it reads as
      ``0.0``, so Info). Only meaningful with ``severity_lt`` and no ``severity_gte``.

    Every read through these connectors, of this query or a plain ``StructuredQuery``
    (Round 21, FIX-D9), also leaves out, natively, the events a search would drop after the
    fact: those whose most specific feed is an IGNORE carve-out of a broader live feed
    (:meth:`ElasticConnector.carve_out_clauses`), so a total counts only events the rows
    can show and a page is never emptied by muted events.

    * ``entity_any`` (Round 18): an entity (an IP or network, a user, a host, a domain, a
      hash, a URL) matched on every role field of its kind that the source has, each
      clause typed by the field's capabilities (:func:`app.connectors.entity_fields.entity_clause`).

    The rule value is untrusted log-derived text (#9): it is bound as a ``term`` value,
    never parsed as query syntax. Every rule clause is an exact-value match whatever the
    field's mapping (:func:`exact_value_clause`), never an analysed one."""

    rule_any: str | None = None
    severity_lt: float | None = None
    severity_missing: bool = False
    # Round 18 (LOGQ SPEC §2.2): one entity searched on every role field of its kind,
    # typed by the source's field capabilities (:mod:`app.connectors.entity_fields`).
    entity_any: EntityMatch | None = None
    # ``True`` (the Round 14 default, an exact total) or a bound: the chat entity table
    # search tracks hits to 10,000 and takes its exact total from an aggregate, so a
    # busy address never has to be counted inside the browse timeout.
    track_total_hits: bool | int | None = None
    # Round 20 (LOGS SPEC 4.8): the concrete indices a record kind filter reads (from
    # ``engine.record_kind.source_kind_indices``). ``None``: no clause; ``[]``: matches nothing.
    index_any: list[str] | None = None
    # Round 20 (HUNT-D27): a model's ``where`` condition in the filter grammar, already checked
    # under ``FieldPolicy.MODEL`` and compiled for this source with bound values (never query
    # text, ``engine.hunt_grammar``), and its KQL rendering. ``None``: no clause.
    where_clause: dict[str, Any] | None = None
    where_kql: str | None = None


def _num(value: float) -> str:
    """A bound as the KQL rendering prints it: integral floats without ``.0``, every
    other value exactly (``repr``), so the rendering describes the query that ran."""
    if float(value).is_integer():
        return str(int(value))
    return repr(float(value))


#: The longest server-side deadline a read asks for (Round 18): ten minutes.
_MAX_TIMEOUT_MS = 600_000


def _apply_timeout(body: dict[str, Any], query: StructuredQuery) -> None:
    """Write ``query.timeout_ms`` as the body's ``timeout`` (Round 18, LOGQ SPEC §5): a
    shard that cannot answer in time then answers HTTP 200 with what it read, which
    :func:`response_is_complete` reports, so the figures become a lower bound instead
    of the whole read timing out. No deadline asked: the body is unchanged."""
    timeout = getattr(query, "timeout_ms", None)
    if isinstance(timeout, int) and not isinstance(timeout, bool) and timeout > 0:
        body["timeout"] = f"{min(timeout, _MAX_TIMEOUT_MS)}ms"


def _entity_rendering(body: dict[str, Any] | None, entity: EntityClause | None) -> dict[str, Any]:
    """The Round 18 ``QueryRendering`` extras: the request body (a deep copy, the Query
    DSL an analyst copies) and the entity's searched and skipped fields."""
    out: dict[str, Any] = {}
    if body is not None:
        out["dsl"] = copy.deepcopy(body)
    if entity is not None:
        out["entity_fields"] = list(entity.fields_searched)
        out["entity_skipped"] = [{"field": path, "reason": reason} for path, reason in entity.skipped]
    return out


def index_terms_kql(names: list[str]) -> str:
    """Round 20: the KQL rendering of an ``_index`` terms clause (``_index : ("a" or "b")``);
    an empty list matches nothing and reads ``not _index : *``."""
    if not names:
        return "not _index : *"
    return "_index : (" + " or ".join(f'"{_kql_text(name)}"' for name in names) + ")"


def _kql_text(value: Any) -> str:
    """A value inside a KQL double-quoted string (quotes and backslashes escaped)."""
    return kql_text(value)


def _kql_ids(ids: Any) -> str:
    """The KQL rendering of an id read, ``_id in ("a", "b")``, each id escaped: an id
    can come from a model call, and the rendering is the audited ``query_text`` (#2)."""
    return "_id in (%s)" % ", ".join(f'"{_kql_text(i)}"' for i in ids)


# ``KEYWORD_SUBFIELD`` and ``exact_value_clause`` live in ``connectors.entity_fields``
# since Round 18 (the entity clause shares them) and are re-exported here unchanged.


def _catalog_match_clause(match: Any) -> tuple[dict[str, Any], str] | None:
    """One suite rule's ``RuleMatch`` as a native clause and its KQL, or ``None`` when
    the operator is unknown. ``equals`` and ``tag`` are an exact ``term`` (an exact
    value, or a member of a list field), ``prefix`` an exact-value ``prefix`` query,
    ``exists`` a present, non-empty value (:func:`exact_value_clause`, so an analysed
    ``text`` field is matched on its ``.keyword`` sub-field as ``RuleMatch.matches``
    compares whole values)."""
    field_name = str(getattr(match, "field", "") or "")
    op = getattr(match, "op", None)
    value = getattr(match, "value", None)
    if not field_name:
        return None
    if op == "exists":
        return (
            {"bool": {"filter": [{"exists": {"field": field_name}}],
                      "must_not": [exact_value_clause(field_name, "")]}},
            f"{field_name} : *",
        )
    if value is None:
        return None
    if op in ("equals", "tag"):
        return exact_value_clause(field_name, str(value)), f'{field_name} : "{_kql_text(value)}"'
    if op == "prefix":
        return (
            exact_value_clause(field_name, str(value), kind="prefix"),
            f"{field_name} : {_kql_text(value)}*",
        )
    return None


def rule_identity_clause(
    prefs: Preferences, value: str, *, feed_scopes: Sequence[FeedRuleScope] = (),
) -> tuple[dict[str, Any], str]:
    """The native clause and KQL of "this event's rule is ``value``" (see
    :class:`LogFilterQuery`): an exact ``term`` on the rule field, an exact ``term`` on
    the rule name field (each through :func:`exact_value_clause`, so an analysed field
    is compared on its exact-value sub-field), and for each ENABLED suite rule named
    ``value`` its match with every rule that classifies first (lower priority, then
    catalog order) excluded, which is exactly the first-match classification
    ``RawEvent.from_hit`` applies. The KQL renders the comparison the Console and
    Discover show (``field : "value"``).

    Round 21 (FIX-D10): each ``feed_scopes`` entry adds its feed's own rule field (and rule
    name field) matched on that feed's concrete indices only, beside the source-level
    clauses (no existing match is removed). The body names the indices; the KQL names the
    feed by its pattern (:func:`_scope_index_kql`), so the audited text stays short. No
    scopes: byte-identical to before."""
    should: list[dict[str, Any]] = [exact_value_clause(prefs.rule_field, value)]
    kql: list[str] = [f'{prefs.rule_field} : "{_kql_text(value)}"']
    name_field = getattr(prefs, "rule_name_field", None)
    if name_field and name_field != prefs.rule_field:
        should.append(exact_value_clause(name_field, value))
        kql.append(f'{name_field} : "{_kql_text(value)}"')
    catalog = list(getattr(prefs, "rule_catalog", None) or [])
    ordered = sorted((rd for rd in catalog if getattr(rd, "enabled", True)),
                     key=lambda rd: getattr(rd, "priority", 100))
    for position, rd in enumerate(ordered):
        if getattr(rd, "name", None) != value:
            continue
        own = _catalog_match_clause(getattr(rd, "match", None))
        if own is None:
            continue
        earlier = [c for c in (_catalog_match_clause(getattr(o, "match", None))
                               for o in ordered[:position]) if c is not None]
        if earlier:
            should.append({"bool": {"filter": [own[0]], "must_not": [c[0] for c in earlier]}})
            kql.append(f"({own[1]} and not ({' or '.join(c[1] for c in earlier)}))")
        else:
            should.append(own[0])
            kql.append(own[1])
    for scope in feed_scopes:
        own_should = [exact_value_clause(scope.rule_field, value)]
        own_kql = f'{scope.rule_field} : "{_kql_text(value)}"'
        if scope.rule_name_field:
            own_should.append(exact_value_clause(scope.rule_name_field, value))
            own_kql += f' or {scope.rule_name_field} : "{_kql_text(value)}"'
        should.append({"bool": {"filter": [
            {"terms": {"_index": list(scope.indices)}},
            {"bool": {"should": own_should, "minimum_should_match": 1}},
        ]}})
        kql.append(f"({_scope_index_kql(scope)} and ({own_kql}))")
    return {"bool": {"should": should, "minimum_should_match": 1}}, f"({' or '.join(kql)})"


def _rule_term(
    prefs: Preferences, value: Any, scopes: Sequence[FeedRuleScope] = (),
) -> tuple[dict[str, Any], str]:
    """Round 21 (FIX-D10): the plain ``rule`` filter of a :class:`StructuredQuery`: a
    ``term`` on the source's rule field, as before, and for each scope whose own rule
    field differs, that field on the feed's own indices. A scope that differs only in its
    rule name field adds nothing (a plain rule term matches the rule field only)."""
    term = {"term": {prefs.rule_field: value}}
    text = f'{prefs.rule_field} : "{_kql_text(value)}"'
    own = [scope for scope in scopes if scope.rule_field != prefs.rule_field]
    if not own:
        return term, text
    should: list[dict[str, Any]] = [term]
    kql = [text]
    for scope in own:
        should.append({"bool": {"filter": [
            {"terms": {"_index": list(scope.indices)}},
            {"term": {scope.rule_field: value}},
        ]}})
        kql.append(f'({_scope_index_kql(scope)} and {scope.rule_field} : "{_kql_text(value)}")')
    return {"bool": {"should": should, "minimum_should_match": 1}}, f"({' or '.join(kql)})"


def severity_upper_clause(
    field_name: str, lt: float, *, include_missing: bool,
) -> tuple[dict[str, Any], str]:
    """``field < lt`` (exclusive), optionally also an event with no value at all."""
    bounded = {"range": {field_name: {"lt": lt}}}
    kql = f"{field_name} < {_num(lt)}"
    if not include_missing:
        return bounded, kql
    missing = {"bool": {"must_not": [{"exists": {"field": field_name}}]}}
    return (
        {"bool": {"should": [bounded, missing], "minimum_should_match": 1}},
        f"({kql} or not {field_name} : *)",
    )


#: A feed pattern an ``_index`` wildcard reads exactly as ``fnmatch`` (the feed
#: attribution of :meth:`ElasticConnector._feed_for_index`) does: index-name characters
#: plus ``*`` and ``?``. A character class (``[``), an escape (``\``), a list (``,``),
#: date math (``<``) or a leading exclusion (``-``, ``+``) is read differently by the two.
_INDEX_WILDCARD_RE = re.compile(r"^[A-Za-z0-9_.:*?][A-Za-z0-9_.:*?+-]*$")


def _index_wildcard(pattern: str) -> tuple[dict[str, Any], str]:
    """An ``_index`` wildcard clause and its KQL (a ``:`` escaped, ``*`` left a wildcard)."""
    escaped = pattern.replace(":", "\\:")
    return {"wildcard": {"_index": {"value": pattern}}}, f"_index : {escaped}"


#: Elasticsearch's default ``index.max_terms_count`` is 65,536; a scope naming more indices
#: than this is left out (such a data view is outside the supported range).
_MAX_SCOPE_INDICES = 60_000


@dataclass(frozen=True)
class FeedRuleScope:
    """Round 21 (FIX-D10): one feed's own rule fields, matched on that feed's own indices.

    ``indices`` (concrete, sorted, at least one) is what the query body names; ``pattern``
    minus ``winners`` (the other feeds' patterns that win part of it) is what the KQL
    rendering names, so the audited text stays short whatever the index count."""

    feed_id: str
    pattern: str
    winners: tuple[str, ...]
    indices: tuple[str, ...]
    rule_field: str
    rule_name_field: str | None

    @property
    def backing(self) -> bool:
        """True when the scope holds a data stream's backing index."""
        return any(_DATA_STREAM_BACKING_RE.match(i) for i in self.indices)


def _scope_index_kql(scope: FeedRuleScope) -> str:
    """Where a scope applies, in KQL: the feed's pattern as an ``_index`` wildcard minus the
    patterns that win part of it (the carve-out mute's rule), each in its data stream backing
    form too when the scope holds a backing index. A pattern an index wildcard cannot express
    (a character class or a list) names the concrete indices instead (a known limitation)."""
    patterns = (scope.pattern, *scope.winners)
    if not all(_INDEX_WILDCARD_RE.match(p) for p in patterns):
        return index_terms_kql(list(scope.indices))

    def one(pattern: str) -> str:
        text = _index_wildcard(pattern)[1]
        if scope.backing:
            return f"({text} or {_index_wildcard(f'.ds-{pattern}-*')[1]})"
        return text

    out = one(scope.pattern)
    if scope.winners:
        out = f"{out} and not ({' or '.join(one(w) for w in dict.fromkeys(scope.winners))})"
    return out


def _may_overlap(a: str, b: str) -> bool:
    """Whether two index patterns can match a common index name: false only when their
    literal prefixes (up to the first wildcard) differ, which no name can satisfy. A sound,
    conservative test (Round 21, FIX-D10: the winners a scope's KQL names)."""
    def prefix(p: str) -> str:
        cut = min((i for i, ch in enumerate(p) if ch in "*?["), default=len(p))
        return p[:cut]

    pa, pb = prefix(a), prefix(b)
    return pa.startswith(pb) or pb.startswith(pa)


def _poll_until_ms() -> int:
    """Round 21 (FIX-D3): the bound of one poll read, this server's present, read once per
    read (a seam the tests freeze)."""
    return to_millis(now_utc())


def _log_filter_clauses(
    prefs: Preferences, query: StructuredQuery, *, entity: EntityClause | None = None,
    rule_scopes: Sequence[FeedRuleScope] = (),
) -> tuple[list[dict[str, Any]], list[str]]:
    """The native clauses (and KQL) of :class:`LogFilterQuery`'s extra filters; an
    ordinary ``StructuredQuery`` yields none, so every existing body is unchanged.

    ``entity`` is the entity clause the connector compiled with the source's field
    capabilities (:meth:`ElasticConnector.compile_entity`); without it an ``entity_any``
    is compiled here over the ECS role fields and the mapped field, untyped (the
    keyword-aware exact form, LOGQ SPEC §2.1). ``rule_scopes`` (Round 21, FIX-D10) are the
    feeds' own rule fields a ``rule_any`` also matches."""
    clauses: list[dict[str, Any]] = []
    kql: list[str] = []
    match = getattr(query, "entity_any", None)
    if isinstance(match, EntityMatch):
        compiled = entity if entity is not None else entity_clause(
            entity_fields_for(match.kind, prefs=prefs, role=match.role), match,
        )
        clauses.append(compiled.clause)
        kql.append(compiled.kql)
    rule_any = getattr(query, "rule_any", None)
    if isinstance(rule_any, str) and rule_any != "":
        clause, text = rule_identity_clause(prefs, rule_any, feed_scopes=rule_scopes)
        clauses.append(clause)
        kql.append(text)
    index_any = getattr(query, "index_any", None)
    if isinstance(index_any, (list, tuple)):
        # Round 20 (LOGS SPEC 4.8): a record kind filter, as the concrete indices of that kind.
        names = [str(name) for name in index_any if isinstance(name, str) and name]
        clauses.append({"terms": {"_index": names}})
        kql.append(index_terms_kql(names))
    where = getattr(query, "where_clause", None)
    if isinstance(where, dict) and where:
        # Round 20 (HUNT-D27): the compiled ``where`` condition (bound values, typed by caps).
        clauses.append(where)
        kql.append(str(getattr(query, "where_kql", None) or "*"))
    lt = getattr(query, "severity_lt", None)
    if lt is not None:
        clause, text = severity_upper_clause(
            prefs.severity_field, float(lt),
            include_missing=bool(getattr(query, "severity_missing", False))
            and getattr(query, "severity_gte", None) in (None, ""),
        )
        clauses.append(clause)
        kql.append(text)
    return clauses, kql


# Round 18 (LOGQ SPEC §3): the field capability cache. Process local, bounded, 10
# minutes per (source, data view, client, field list); a failed read is never cached.
FIELD_CAPS_TTL_S = 600.0
_FIELD_CAPS_MAX = 256
_FIELD_CAPS: "dict[tuple[Any, ...], tuple[float, dict[str, FieldCap]]]" = {}


def _caps_cached(key: tuple[Any, ...]) -> dict[str, FieldCap] | None:
    held = _FIELD_CAPS.get(key)
    if held is None:
        return None
    stamp, caps = held
    if time.monotonic() - stamp > FIELD_CAPS_TTL_S:
        _FIELD_CAPS.pop(key, None)
        return None
    return caps


def _caps_store(key: tuple[Any, ...], caps: dict[str, FieldCap]) -> None:
    if len(_FIELD_CAPS) >= _FIELD_CAPS_MAX:
        oldest = min(_FIELD_CAPS, key=lambda k: _FIELD_CAPS[k][0])
        _FIELD_CAPS.pop(oldest, None)
    _FIELD_CAPS[key] = (time.monotonic(), caps)


#: Why a Round 18 group field has no buckets (``AggregateResult.unavailable``).
_NOT_IN_SOURCE = "not in this source"
_NO_VALUE = "no value in the matching events"
#: Round 20 (LOGS SPEC 4.8): a record kind split without the source's indices by kind.
_KINDS_NOT_KNOWN = "record kinds not known for this source"


def clear_field_caps_cache() -> None:
    """Forget every cached field capability (tests; an operator remap)."""
    _FIELD_CAPS.clear()


def cached_field_names(connector_id: str | None) -> frozenset[str] | None:
    """Round 20 (LOGS-D9): every field name the cache holds for ``connector_id`` (unexpired
    entries only), or ``None`` when nothing is cached for it. A cache read only: never a
    request, so the investigator's opening read can skip a source that holds no field for an
    entity's kind without spending a read on it."""
    names: set[str] = set()
    found = False
    for key in list(_FIELD_CAPS):
        if not key or key[0] != connector_id:
            continue
        caps = _caps_cached(key)
        if caps is None:
            continue
        found = True
        names.update(caps)
    return frozenset(names) if found else None


def _aggregatable_path(caps: dict[str, FieldCap], path: str) -> str | None:
    """The path a ``terms`` aggregation can count for ``path`` under ``caps``: the
    field itself when it is aggregatable and not analysed text, else its ``.keyword``
    sub-field when that is, else ``None`` (not in this source)."""
    cap = caps.get(path)
    if cap is None:
        return None
    text_only = cap.types <= {"text", "match_only_text"}
    if cap.aggregatable and not text_only:
        return path
    keyword = caps.get(f"{path}.{KEYWORD_SUBFIELD}")
    if keyword is not None and keyword.aggregatable:
        return f"{path}.{KEYWORD_SUBFIELD}"
    return None


class RankedAggregateResult(AggregateResult):
    """An :class:`AggregateResult` that also says how far a top list's counts can be off.

    A ``terms`` aggregation over more than one shard (``all-logs-*`` daily indices, so
    any window longer than a day) asks each shard for its own top values and adds up
    what came back. A value outside one shard's top list misses that shard's share, so
    a listed count can be low and an unlisted value can outrank the last listed row.
    ``error_bound`` maps each group to the backend's ``doc_count_error_upper_bound``:
    ``0`` means every listed count is exact and nothing left off can outrank the last
    row; anything else (a positive bound, or ``-1`` for "not computed") means neither
    is proven. A group the backend reported no bound for is absent (unknown), never 0.
    A list with no remainder (``other == 0``) is exact whatever its bound."""

    error_bound: dict[str, int] = Field(default_factory=dict)


# Composite aggregation (the exact two-level breakdowns of SPEC §4.7.2): page size and
# the most combinations one call collects before it stops and says so (``complete``).
COMPOSITE_PAGE_SIZE = 1000
COMPOSITE_MAX_BUCKETS = 10_000
# A fixed bucket width for ``aggregate_composite`` beside the shared vocabulary: a
# whole number of minutes, hours or days (``12h``, ``3h``, ``2d``).
_FIXED_INTERVAL_RE = re.compile(r"^[1-9][0-9]{0,3}[mhd]$")


@dataclass
class CompositeAggregate:
    """What :meth:`ElasticConnector.aggregate_composite` returns.

    ``total`` is the EXACT number of matching events. ``rows`` holds one entry per
    distinct combination: ``(keys, count)``, where ``keys`` follows the requested order
    (the time bucket first, as an ISO-8601 UTC start, when an interval was asked for).
    A ``None`` key is an event with no value for that field (``missing_bucket``), so the
    counts of a single-valued field add up to ``total``. ``complete`` is ``False`` when
    the bucket cap stopped the paging; the rows are then a lower bound and a caller must
    not present them as exact."""

    total: int = 0
    fields: list[str] = field(default_factory=list)
    interval: str | None = None
    rows: list[tuple[tuple[Any, ...], int]] = field(default_factory=list)
    complete: bool = True
    rendering: QueryRendering | None = None


#: Round 21 (KGD-D5): the one read-only key request the Console, the manifest and the key guide
#: show. It grants read and view_index_metadata on the log patterns and nothing else (#1). It
#: names the default pattern (``data_view_pattern``'s default); the Console writes a source's own
#: patterns in when it knows them.
READ_ONLY_KEY_REQUEST = (
    "POST /_security/api_key\n"
    "{\n"
    '  "name": "agentic-soc-read",\n'
    '  "role_descriptors": {\n'
    '    "agentic_soc_read": {\n'
    '      "cluster": [],\n'
    '      "indices": [\n'
    "        {\n"
    '          "names": ["all-logs-*"],\n'
    '          "privileges": ["read", "view_index_metadata"]\n'
    "        }\n"
    "      ]\n"
    "    }\n"
    "  }\n"
    "}"
)


class ElasticConnector(PullConnector):
    """Pull connector for Elasticsearch / the Elastic (ELK) stack.

    Wraps a :class:`BaseESClient` whose ``search_logs`` is the suite's single,
    read-only path to the log surface. Every method delegates to the existing
    query builders / OCSF mapper so behaviour is identical to the pre-connector
    code path.
    """

    source_type = SourceType.ELASTICSEARCH
    #: Round 20 (LOGS-D5): every agent-reachable read announces itself before the send
    #: (inherited by OpenSearch and Wazuh). A connector without it is not read by v2.
    announces_sends = True
    #: Round 21 (FIX-D6): count held-back events after a poll read (the Demo Elasticsearch
    #: source sets False, so turning Demo Mode on starts no count).
    count_held_back: bool = True

    def __init__(
        self,
        es: BaseESClient,
        config: dict[str, Any] | None = None,
        connector_id: str | None = None,
    ) -> None:
        """Store the (already credential-scoped) ES client and init identity.

        ``es`` is constructed elsewhere from ``Secrets``/``Preferences`` (the
        connector does not own credentials); ``config``/``connector_id`` are the
        standard :class:`Connector` identity fields.
        """
        self._es = es
        super().__init__(config, connector_id)
        #: Whether the last poll read's frontier stopped at its page bound (Round 19 S1,
        #: read by the poller as the tick's ``window_truncated``): ``None`` until a read.
        #: A multi-feed ``poll`` reports True when any feed's frontier was cut.
        self.last_poll_window_truncated: bool | None = None

    # Per-source field-mapping/scope keys that this connector's ``config`` may
    # override on top of the global Preferences (so a source whose schema differs
    # from ECS — e.g. Wazuh — reads correctly without changing global prefs).
    _OVERLAY_KEYS = (
        "data_view_pattern", "time_field", "source_ip_field", "user_field",
        "host_field", "rule_field", "rule_name_field", "severity_field",
        "severity_threshold", "in_scope_rules", "excluded_rules",
        # Deep customisability: the message column field + the entity-resolution
        # strategy can be configured per source (default = ECS / global prefs).
        "message_field", "entity_strategy",
        # The raw-record paths this source's events expose to the agent and to
        # free-text search, plus the per-event size budget for them. A source whose
        # alerts carry decision-relevant fields the ECS default does not name can
        # pin them here. An explicit ``[]`` is an operator choosing the narrow
        # identity-only projection; omitting the key inherits the global list.
        "evidence_fields", "evidence_max_chars_per_event",
    )

    # Per-source field-mapping override keys (Wave 5 / F9). Operators can pin a
    # source's schema explicitly under ``config["field_mappings_extra"]`` (a focused,
    # discoverable subset of the overlay keys — typically suggested by analyze-sample).
    # These take precedence over the top-level config keys above; both fall back to
    # the global Preferences when unset.
    _FIELD_MAPPING_EXTRA_KEYS = (
        "source_ip_field", "user_field", "host_field",
        "message_field", "severity_field", "rule_field", "rule_name_field",
        "time_field",
    )

    def _base_overrides(self) -> dict[str, Any]:
        """Source-level field-mapping/scope overrides (excludes the per-feed split).

        Precedence (highest first): ``config["field_mappings_extra"][k]`` (F9 explicit
        per-source override) → ``config[k]`` (top-level overlay) → global ``prefs``.
        This is the SOURCE layer of the effective mapping; a per-feed override
        (``feed.field_mapping`` / ``feed.message_field``) is layered ON TOP in
        :meth:`_feed_prefs`."""
        overrides = {
            k: self.config[k] for k in self._OVERLAY_KEYS
            if k in self.config and self.config[k] is not None
        }
        extra = self.config.get("field_mappings_extra")
        if isinstance(extra, dict):
            for k in self._FIELD_MAPPING_EXTRA_KEYS:
                v = extra.get(k)
                if v is not None and v != "":
                    overrides[k] = v
        return overrides

    def _effective_prefs(self, prefs: Preferences) -> Preferences:
        """Overlay this source's ``config`` field-mapping/scope keys onto ``prefs``.

        With an empty ``config`` (the default primary Elastic source) this returns
        ``prefs`` unchanged — behaviour is byte-identical to before. With a Wazuh /
        non-ECS source it yields a prefs whose field mapping + index pattern match
        that source, so poll/search/normalisation extract the right fields.

        When the source configures multiple feeds the effective ``data_view_pattern``
        becomes the comma-joined union of all NON-IGNORE feed patterns (ignore feeds
        are EXCLUDED — they are muted), so a single union search reads across every
        live feed; per-feed role/floor tagging happens on the resulting events. This
        union form backs ``search``/``fetch_by_ids``/``test_connection`` + the legacy
        ``data_view_pattern`` fallback; ``poll`` uses per-feed sub-queries (so a
        per-feed ``query``/``severity_floor`` applies)."""
        overrides = self._base_overrides()
        feeds = self._index_patterns()
        live = [f for f in feeds if f.role != IndexRole.IGNORE and f.enabled]
        if live:
            joined = ",".join(f.pattern for f in live)
            if joined:
                overrides["data_view_pattern"] = joined
        return prefs.model_copy(update=overrides) if overrides else prefs

    def _index_patterns(self) -> list[IndexPattern]:
        """The source's configured feeds (canonical, role-coerced).

        Reads ``config["index_patterns"]`` via the shared :class:`IndexPattern`
        parser so the TWO parsers (here + ``SourceInstance.index_patterns``) stay in
        lock-step. Accepts richer Feed dicts, legacy ``{pattern, role,
        auto_correlate}`` dicts and bare strings; an unknown role coerces to ``events``
        (NOT silently — the IndexRole allowlist now includes ``ignore``). Empty when
        not configured (caller uses the single ``data_view_pattern`` with role
        ``events`` — full back-compat)."""
        raw = self.config.get("index_patterns")
        out: list[IndexPattern] = []
        if isinstance(raw, list):
            for item in raw:
                try:
                    if isinstance(item, dict) and item.get("pattern"):
                        out.append(IndexPattern.model_validate(item))
                    elif isinstance(item, str) and item:
                        out.append(IndexPattern(pattern=item))
                except Exception:  # noqa: BLE001 — skip a malformed entry
                    continue
        return out

    def _poll_feeds(self) -> list[IndexPattern]:
        """The feeds ``poll`` reads — enabled, NON-ignore. Empty when the source has
        no feeds configured; ``poll`` then takes the legacy single-union path over
        ``_effective_prefs(prefs).data_view_pattern`` (byte-identical to before)."""
        return [f for f in self._index_patterns()
                if f.enabled and f.role != IndexRole.IGNORE]

    def _feed_prefs(self, prefs: Preferences, feed: IndexPattern) -> Preferences:
        """Per-feed effective prefs: source overrides + the feed's own pattern, field
        mapping and message field.

        Effective mapping = ``{**global, **source.field_mapping, **feed.field_mapping}``;
        effective message_field = ``feed.message_field or source.message_field or
        global`` — so a feed can pin its own schema while inheriting the rest."""
        overrides = self._base_overrides()
        if feed.field_mapping:
            for k, v in feed.field_mapping.items():
                if v is not None and v != "":
                    overrides[k] = v
        if feed.message_field:
            overrides["message_field"] = feed.message_field
        overrides["data_view_pattern"] = feed.pattern
        return prefs.model_copy(update=overrides)

    def _role_for_index(self, index: str) -> str:
        """Role of the configured feed an event's ``_index`` belongs to.

        Matches the event's index against each configured feed pattern (``*`` glob);
        the FIRST alerts-role feed that matches wins (so an alerts feed is honoured
        even if an events feed also matches). Ignore feeds are never read so they do
        not appear here. Defaults to ``events``."""
        import fnmatch

        feeds = self._index_patterns()
        if not feeds:
            return "events"
        for f in feeds:
            if f.role == IndexRole.ALERTS and fnmatch.fnmatch(index, f.pattern):
                return "alerts"
        return "events"

    def _feed_for_index(self, index: str) -> IndexPattern | None:
        """The most-specific configured feed an event's ``_index`` matches.

        Longest-pattern-wins precedence (a narrow ``host-secure-*`` feed beats a broad
        ``host-*`` feed) so an IGNORE sub-index carved out of a broad events feed is
        attributed to the IGNORE feed, and a per-feed ``severity_floor`` is applied
        from the right feed. Returns None when nothing matches (back-compat)."""
        import fnmatch

        best: IndexPattern | None = None
        best_len = -1
        for f in self._index_patterns():
            if f.pattern and fnmatch.fnmatch(index, f.pattern) and len(f.pattern) > best_len:
                best, best_len = f, len(f.pattern)
        return best

    async def _send_logs(self, pattern: str, body: dict[str, Any], kql: str | None) -> dict[str, Any]:
        """Round 20 (LOGS SPEC 4.5): every log read a chat tool, the investigator or the daily
        review can reach sends through here: :func:`announce_send` first (the query noted, a
        metered read outside ``read_scope`` refused, the caller's audit row written BEFORE the
        send, R20-D5), then the search on the read-only log client (#1). The poll paths and
        ``test_connection`` keep calling the client directly."""
        await announce_send(kql, source_id=self.connector_id)
        return await self._es.search_logs(pattern, body)

    def _feed_for_read_index(self, index: str) -> IndexPattern | None:
        """Round 20 (LOGS-D26): :meth:`_feed_for_index`, else, when ``index`` is a data stream's
        backing index (``.ds-<stream>-<yyyy.mm.dd>-<nnnnnn>``), the feed its stream name matches.

        Used on READ paths only (search, the id reads, the Logs explorer's role filing and
        ``engine.record_kind.source_kind_indices``), so a record a feed pattern such as
        ``logs-*`` names by its stream carries that feed's role and kind. The poll paths keep
        :meth:`_feed_for_index`, so ingestion, its per-feed partitions and events routing are
        unchanged (#4)."""
        feed = self._feed_for_index(index)
        if feed is not None:
            return feed
        match = _DATA_STREAM_BACKING_RE.match(index or "")
        if match is None:
            return None
        return self._feed_for_index(match.group("stream"))

    def _severity_scale_max(self, prefs: Preferences | None) -> float:
        """This source's DECLARED severity-ladder ceiling, for the floor comparison.

        Resolves THIS connector's :class:`app.config.SourceInstance` out of ``prefs`` and
        returns its declared ceiling — the same one-number resolution
        :func:`app.ocsf.ecs._severity_scale` uses when it normalises the very same hit,
        so the floor gate below and the event's own OCSF ``severity_id`` are computed on
        one ladder instead of two. An unresolvable/unconfigured source resolves to the
        default ceiling (the identity projection on the canonical OCSF score), never to
        the retired ``raw <= 10 ? raw*10`` magnitude guess.

        Lazy import (``engine`` is a higher layer than ``connectors``); fail-open — a
        lookup problem degrades to the default ceiling and never breaks a poll."""
        try:
            from ..engine.priority import severity_scale_max_for_source

            source = prefs.source_by_id(self.connector_id) if prefs is not None else None
            return severity_scale_max_for_source(source)
        except Exception:  # noqa: BLE001 — a scale lookup must never break ingest
            return DEFAULT_SEVERITY_SCALE_MAX

    def _tag_events(
        self,
        events: list[RawEvent],
        feed: IndexPattern | None = None,
        prefs: Preferences | None = None,
        *,
        read_path: bool = False,
    ) -> list[RawEvent]:
        """Stamp source/feed provenance + per-feed role + severity_floor onto events.

        ``source_id``/``source_name`` identify the originating source (UI filter).
        When ``feed`` is given (the per-feed poll path) the event is attributed to
        THAT feed; otherwise (the union search/poll path) the matching feed is resolved
        by index (longest-pattern-wins) AND an event whose most-specific feed is an
        IGNORE feed is DROPPED (a broad pattern reading an ignore carve-out is muted).
        ``index_role`` drives alerts auto-forward; ``feed_id`` records the feed;
        ``auto_investigate_eligible`` is FALSE when the event is below the feed's
        ``severity_floor`` — such an event is STILL returned (so it registers a
        candidate + live-tail) but its cluster will not auto-forward (#4, never
        dropped). All no-ops when nothing is configured.

        ``prefs`` is OPTIONAL (default ``None``) and is used only to resolve this
        source's DECLARED severity ceiling for that floor comparison — see
        :meth:`_severity_scale_max`.

        ``read_path`` (Round 20, LOGS-D26): a read (search, the id reads) resolves the feed with
        :meth:`_feed_for_read_index`, so a data stream's backing index is attributed to its
        stream's feed; a poll keeps :meth:`_feed_for_index`."""
        name = self.config.get("display_name") or self.connector_id
        scale_max = self._severity_scale_max(prefs)
        feed_of = self._feed_for_read_index if read_path else self._feed_for_index
        out: list[RawEvent] = []
        for ev in events:
            ev.source_id = self.connector_id
            ev.source_name = name
            f = feed if feed is not None else feed_of(ev.index)
            if f is not None:
                # Union path: drop an event owned by an ignore feed (carve-out mute).
                if feed is None and f.role == IndexRole.IGNORE:
                    continue
                ev.feed_id = f.id
                ev.index_role = f.role.value if f.role != IndexRole.IGNORE else "events"
                # Round 19 (EVR, D41): only a stored feed entry with an explicit role declares it.
                ev.role_declared = "role" in f.model_fields_set
                floor = f.severity_floor
                # ``severity_floor`` is advertised as OCSF severity_id (1-6), so map the
                # RAW source severity to its OCSF severity_id before comparing (a 0..100
                # or 0..10 native severity must not be compared against a 1-6 floor).
                # The mapping goes through the source's DECLARED ceiling: without it this
                # call fell back to the retired magnitude guess, so a genuinely LOW 0..100
                # severity was x10'd over the floor (and a high native rating on a
                # declared narrow ladder was under-read) — the last unscaled
                # ``score_to_severity_id`` caller in the backend.
                # #4 preserved: below-floor only marks the event auto_investigate
                # INELIGIBLE — it is NEVER dropped (still correlated + live-tailed).
                if floor is not None and score_to_severity_id(ev.severity, scale_max) < int(floor):
                    ev.auto_investigate_eligible = False
            else:
                ev.index_role = self._role_for_index(ev.index)
            out.append(ev)
        return out

    def carve_out_clauses(self) -> tuple[list[dict[str, Any]], list[str], bool]:
        """The native clauses (and KQL) that leave out every event the union search path
        drops after the fact (:meth:`_tag_events`): an event whose most specific feed
        (:meth:`_feed_for_index`: the longest matching pattern, the earlier feed on a tie,
        enabled or not) is an IGNORE feed.

        For each IGNORE feed ``F`` the clause is "not (``_index`` matches ``F`` and no
        feed that would win over ``F`` matches)", where a winner is a longer pattern or
        an equally long one listed earlier. A muted winner has its own clause, so the
        union excludes exactly the events whose best feed is muted, and a filtered total
        counts only events the rows can show.

        The third value is ``False`` when a pattern involved is not one an ``_index``
        wildcard reads as ``fnmatch`` does (:data:`_INDEX_WILDCARD_RE`); no clause is
        built then, and a caller must not present a native total as exact. No IGNORE
        feed: no clause, exact."""
        feeds = [f for f in self._index_patterns() if f.pattern]
        clauses: list[dict[str, Any]] = []
        kql: list[str] = []
        for position, feed in enumerate(feeds):
            if feed.role != IndexRole.IGNORE:
                continue
            winners = self._winning_patterns(feed, feeds=feeds, position=position)
            if not all(_INDEX_WILDCARD_RE.match(p) for p in (feed.pattern, *winners)):
                return [], [], False
            owned, owned_kql = _index_wildcard(feed.pattern)
            if winners:
                kept = [_index_wildcard(p) for p in dict.fromkeys(winners)]
                clauses.append({"bool": {"must_not": [{"bool": {
                    "filter": [owned], "must_not": [clause for clause, _text in kept],
                }}]}})
                kql.append(f"not ({owned_kql} and not ({' or '.join(text for _clause, text in kept)}))")
            else:
                clauses.append({"bool": {"must_not": [owned]}})
                kql.append(f"not {owned_kql}")
        return clauses, kql, True

    def _winning_patterns(
        self, feed: IndexPattern, *, feeds: list[IndexPattern] | None = None,
        position: int | None = None,
    ) -> list[str]:
        """The patterns of the feeds that would win an index from ``feed`` in
        :meth:`_feed_for_index`: a longer pattern, or an equally long one listed earlier,
        enabled or not. :meth:`carve_out_clauses` and the feed rule scopes (Round 21,
        FIX-D10) use it."""
        if feeds is None:
            feeds = [f for f in self._index_patterns() if f.pattern]
        if position is None:
            position = next((i for i, f in enumerate(feeds) if f is feed), None)
            if position is None:
                position = next((i for i, f in enumerate(feeds)
                                 if f.id == feed.id and f.pattern == feed.pattern), len(feeds))
        return [
            other.pattern for index, other in enumerate(feeds)
            if index != position and (
                len(other.pattern) > len(feed.pattern)
                or (len(other.pattern) == len(feed.pattern) and index < position))
        ]

    def carve_outs_native(self) -> bool:
        """Every IGNORE carve-out of this source is left out natively by a filtered read
        (:meth:`carve_out_clauses`), so its native totals count only events it shows."""
        return self.carve_out_clauses()[2]

    def _log_filter_extra(
        self, prefs: Preferences, query: StructuredQuery, *, entity: EntityClause | None = None,
        rule_scopes: Sequence[FeedRuleScope] = (),
    ) -> tuple[list[dict[str, Any]], list[str]]:
        """A :class:`LogFilterQuery`'s native clauses (its rule, level and entity filters)
        and, for every query type (Round 21, FIX-D9), the carve-out mute, so a plain read is
        never emptied by muted events. A source with no IGNORE feed adds no clause, so its
        bodies are unchanged; when a carve-out cannot be expressed natively the
        :meth:`_tag_events` post-filter stays the only drop, as before."""
        clauses, kql = _log_filter_clauses(prefs, query, entity=entity, rule_scopes=rule_scopes)
        mute, mute_kql, _native = self.carve_out_clauses()
        clauses.extend(mute)
        kql.extend(mute_kql)
        return clauses, kql

    # --------------------------------------------------------------------- #
    # Round 21 (FIX-D10): a feed's own rule fields in rule filters
    # --------------------------------------------------------------------- #
    @staticmethod
    def _scope_name_field(eff: Preferences, fp: Preferences) -> str | None:
        """A feed's rule name field as its scope needs it: ``None`` when it is the feed's own
        rule field or a field the source already matches on every index (its rule field or rule
        name field), since a clause on it would repeat one (Round 21, review FIX-R3)."""
        name_field = fp.rule_name_field or None
        if name_field in (fp.rule_field, eff.rule_field, eff.rule_name_field or None):
            return None
        return name_field

    def _rule_override_feeds(self, prefs: Preferences, *, rule_field_only: bool = False) -> list[IndexPattern]:
        """Enabled, non-IGNORE feeds whose :meth:`_feed_prefs` rule field differs from the
        source's (:meth:`_effective_prefs`), or, unless ``rule_field_only``, whose rule name
        field adds a field the source does not already match (:meth:`_scope_name_field`). No
        read."""
        eff = self._effective_prefs(prefs)
        out: list[IndexPattern] = []
        for feed in self._index_patterns():
            if not feed.pattern or not feed.enabled or feed.role == IndexRole.IGNORE:
                continue
            fp = self._feed_prefs(eff, feed)
            if fp.rule_field != eff.rule_field:
                out.append(feed)
            elif not rule_field_only and self._scope_name_field(eff, fp) is not None:
                out.append(feed)
        return out

    def rule_scopes_from(
        self, prefs: Preferences, feed_indices: Mapping[str, Sequence[str]], *,
        rule_field_only: bool = False,
    ) -> tuple[FeedRuleScope, ...]:
        """Pure: one scope per override feed holding at least one index in ``feed_indices``
        (feed id to indices, filed by :meth:`_feed_for_read_index`)."""
        eff = self._effective_prefs(prefs)
        feeds = [f for f in self._index_patterns() if f.pattern]
        scopes: list[FeedRuleScope] = []
        for feed in self._rule_override_feeds(eff, rule_field_only=rule_field_only):
            indices = tuple(sorted({str(i) for i in feed_indices.get(feed.id, ()) if i}))
            if not indices or len(indices) > _MAX_SCOPE_INDICES:
                continue
            fp = self._feed_prefs(eff, feed)
            # A rule name field the source already matches on every index (its own rule or
            # rule name field) adds nothing to the scope.
            name_field = self._scope_name_field(eff, fp)
            if fp.rule_field == eff.rule_field and name_field is None:
                continue
            # Only a winner that can share an index with this feed changes where it applies.
            winners = tuple(w for w in self._winning_patterns(feed, feeds=feeds) if _may_overlap(w, feed.pattern))
            scopes.append(FeedRuleScope(
                feed_id=feed.id, pattern=feed.pattern, winners=winners,
                indices=indices, rule_field=fp.rule_field, rule_name_field=name_field,
            ))
        return tuple(scopes)

    async def feed_rule_scopes(
        self, prefs: Preferences, *, rule_field_only: bool = False, fresh_after_ms: int | None = None,
    ) -> tuple[FeedRuleScope, ...] | None:
        """``()`` with no override feed (no read). Otherwise the source's index list
        (``engine.log_explore.index_list_with_time``: one ``_field_caps`` metadata call on
        the read-only log client, cached, read again when it was fetched before
        ``fresh_after_ms`` or in its millisecond), filed by :meth:`_feed_for_read_index`,
        then :meth:`rule_scopes_from`.
        ``None`` when the list cannot be read (counted as the skipped step
        ``rule_scope_read``)."""
        eff = self._effective_prefs(prefs)
        if not self._rule_override_feeds(eff, rule_field_only=rule_field_only):
            return ()
        try:
            from ..engine.log_explore import index_list_with_time

            indices, _fetched = await index_list_with_time(
                self, eff, self.connector_id, fresh_after_ms=fresh_after_ms)
            if indices is None:
                raise LookupError("the index list cannot be read on this client")
        except Exception as exc:  # noqa: BLE001 (fail-open: the rule filter matches as before)
            from ..engine import fail_open

            fail_open.note("rule_scope_read")
            logger.info("rule filter index list for %s failed (%s)", self.connector_id, type(exc).__name__)
            return None
        filed: dict[str, list[str]] = {}
        for index in indices:
            feed = self._feed_for_read_index(index)
            if feed is not None and feed.role != IndexRole.IGNORE:
                filed.setdefault(feed.id, []).append(index)
        return self.rule_scopes_from(eff, filed, rule_field_only=rule_field_only)

    async def _rule_scopes_for(self, prefs: Preferences, query: StructuredQuery) -> tuple[FeedRuleScope, ...]:
        """The scopes a read's rule filter needs: ``()`` unless ``query.rule_any`` or
        ``query.rule`` is a non-empty string; a plain ``rule`` alone asks only for feeds whose
        rule field differs. The index list is read fresh for a window ending after it was
        fetched (the record kind filter's rule, LOGS-D27)."""
        rule_any = getattr(query, "rule_any", None)
        want_any = isinstance(rule_any, str) and rule_any != ""
        want_rule = isinstance(query.rule, str) and query.rule != ""
        if not (want_any or want_rule):
            return ()
        from ..engine.log_rows import window_end_ms

        scopes = await self.feed_rule_scopes(
            prefs, rule_field_only=not want_any, fresh_after_ms=window_end_ms(query))
        return scopes or ()

    # --------------------------------------------------------------------- #
    # Round 18 (LOGQ SPEC §2, §3, §4): entities and field capabilities
    # --------------------------------------------------------------------- #
    #: Connector defaults for the entity role fields beside ECS (Wazuh names its own).
    ENTITY_FIELD_DEFAULTS: dict[str, list[Any]] = {}
    #: Connector defaults for the Round 18 group fields (Wazuh: ``data.dstip``, ...).
    AGGREGATE_FIELD_DEFAULTS: dict[str, str] = {}

    def aggregate_overlay(self) -> dict[str, str]:
        """``{logical group field: path}`` for this source: the connector defaults, then
        the operator's ``config.aggregate_fields`` (invalid entries ignored at use)."""
        overlay = dict(self.AGGREGATE_FIELD_DEFAULTS)
        configured = self.config.get("aggregate_fields")
        if isinstance(configured, dict):
            overlay.update({str(k): v for k, v in configured.items() if isinstance(v, str)})
        return overlay

    def entity_fields(self, prefs: Preferences, kind: str, role: str = "any", *, python: bool = False):
        """The role fields ``kind`` is searched on in this source (``prefs`` already the
        source's effective preferences): ECS, the mapped field, the connector defaults
        and the operator's ``config.entity_fields`` overlay."""
        return entity_fields_for(kind, prefs=prefs, source_config=self.config,
                                 defaults=self.ENTITY_FIELD_DEFAULTS, role=role, python=python)

    def capability_paths(self, prefs: Preferences) -> list[str]:
        """Every path one capability read covers for this source: each entity kind's
        role fields and each Round 18 group field, with their ``.keyword`` sub-fields.
        One fixed list per source, so one cached read serves every entity and group."""
        from .base import group_field_paths
        from .entity_fields import ENTITY_KINDS, EntityField

        fields = []
        for kind in ENTITY_KINDS:
            fields.extend(self.entity_fields(prefs, kind))
        fields.extend(EntityField("other", p) for p in group_field_paths(prefs, self.aggregate_overlay()))
        return candidate_paths(fields)

    def _client_identity(self) -> str:
        identity = getattr(self._es, "log_identity", None)
        if callable(identity):
            try:
                return str(identity())
            except Exception:  # noqa: BLE001 (an identity is only a cache key)
                pass
        return f"{type(self._es).__name__}:{id(self._es)}"

    async def field_capabilities(
        self, prefs: Preferences, fields: list[str] | tuple[str, ...] | None = None,
    ) -> dict[str, FieldCap] | None:
        """This source's field capabilities over its data view (``_field_caps`` on the
        read-only log client, #1): ``{path: FieldCap}`` for ``fields`` (every field when
        ``None``). Cached per source, data view, client and field list for 10 minutes;
        ``None`` (not cached) when the client cannot read capabilities or the read
        failed, so the caller compiles the keyword-aware exact form instead."""
        prefs = self._effective_prefs(prefs)
        read = getattr(self._es, "field_caps_logs", None)
        if not callable(read):
            return None
        wanted = tuple(sorted(set(fields))) if fields is not None else ("*",)
        key = (self.connector_id, prefs.data_view_pattern, self._client_identity(), wanted)
        cached = _caps_cached(key)
        if cached is not None:
            return cached
        try:
            resp = await read(prefs.data_view_pattern, None if fields is None else list(wanted))
        except Exception as exc:  # noqa: BLE001 (the untyped exact form stands in)
            logger.info("field capabilities on %s failed: %s", self.connector_id, type(exc).__name__)
            return None
        if not isinstance(resp, dict):
            return None
        caps = parse_field_caps(resp)
        _caps_store(key, caps)
        return caps

    async def compile_entity(self, prefs: Preferences, match: EntityMatch) -> EntityClause:
        """``match`` as this source's native clause (``prefs`` already effective): its
        role fields typed by the cached field capabilities (LOGQ SPEC §2.1)."""
        fields = self.entity_fields(prefs, match.kind, match.role)
        caps = await self.field_capabilities(prefs, self.capability_paths(prefs))
        return entity_clause(fields, match, caps)

    async def _entity_for(self, prefs: Preferences, query: StructuredQuery) -> EntityClause | None:
        match = getattr(query, "entity_any", None)
        if not isinstance(match, EntityMatch):
            return None
        return await self.compile_entity(prefs, match)

    async def field_presence(
        self, prefs: Preferences, query: StructuredQuery, fields: list[str],
    ) -> tuple[int, dict[str, int], bool] | None:
        """``(matching events, {field: events with a value}, complete)`` in ``query``'s
        window and filters for at most 20 ``fields``: one ``size: 0`` read on the
        read-only log key (#1) with one ``exists`` bucket per field. ``complete`` is
        False when the search answered from part of its data (every figure is then a
        lower bound). ``None`` on any failure. Never raises, except (Round 20) the send seam's
        ``AuditWriteFailed`` and ``ReadNotScoped``, when nothing was sent."""
        if query.ids:
            return None
        try:
            prefs = self._effective_prefs(prefs)
            names = [f for f in dict.fromkeys(fields) if isinstance(f, str) and f][:20]
            entity = await self._entity_for(prefs, query)
            filters, presence_kql, _f, _t = self._aggregate_filters(
                prefs, query, entity=entity, rule_scopes=await self._rule_scopes_for(prefs, query))
            body: dict[str, Any] = {
                "size": 0, "track_total_hits": True, "query": {"bool": {"filter": filters}},
                "aggs": {"present": {"filters": {"filters": {
                    name: {"exists": {"field": name}} for name in names}}}},
            }
            if getattr(query, "timeout_ms", None):
                body["timeout"] = f"{int(query.timeout_ms)}ms"
            resp = await self._send_logs(prefs.data_view_pattern, body, presence_kql)
            hits_total = (resp.get("hits") or {}).get("total")
            total = int(hits_total.get("value") or 0) if isinstance(hits_total, dict) else int(hits_total or 0)
            buckets = ((resp.get("aggregations") or {}).get("present") or {}).get("buckets") or {}
            counts = {name: int((buckets.get(name) or {}).get("doc_count") or 0) for name in names}
            return total, counts, response_is_complete(resp)
        except (AuditWriteFailed, ReadNotScoped):
            # Round 20 (LOGS-D5): nothing was sent; the caller reports it.
            raise
        except Exception as exc:  # noqa: BLE001
            logger.info("field presence on %s failed: %s", self.connector_id, type(exc).__name__)
            return None

    # --------------------------------------------------------------------- #
    # Wizard-facing self-description
    # --------------------------------------------------------------------- #
    @classmethod
    def manifest(cls) -> ConnectorManifest:
        """Static, credential-free self-description driving discovery + wizard.

        Exposes EVERY field the first-run wizard needs to configure an Elastic
        source: connection/auth in ``auth_fields`` (secrets flagged so the UI
        only ever shows ``configured ✓``), and the operator field mapping in
        ``config_fields`` (all defaulting to ECS so a stock ELK deployment needs
        no field edits).
        """
        return ConnectorManifest(
            source_type=cls.source_type,
            display_name="Elasticsearch / ELK",
            category="siem",
            description=(
                "Poll a read-only, scoped Elasticsearch log index pattern on a "
                "durable cursor and run ad-hoc structured searches. Reads only; "
                "the upstream pipeline is never modified."
            ),
            ingest_modes=[IngestMode.PULL],
            query_language="kuery",
            capabilities=["poll", "search", "fetch_by_ids", "test", "browse"],
            docs_url="https://www.elastic.co/docs/deploy-manage/api-keys/elasticsearch-api-keys",
            # Round 21 (KGD-D7): plain numbered steps (connector E of the KGD SPEC).
            setup_help=(
                "1. **Elasticsearch URL**: the address of the Elasticsearch HTTP API, for "
                "example `https://elasticsearch:9200` on the deployment's network. For "
                "Elastic Cloud, the deployment's Elasticsearch endpoint, not its Cloud ID.\n"
                "2. **API key (read-only)**: a key that can only read the log indices. Never "
                "use `kibana_system` or the `elastic` superuser. The guide **Create a "
                "read-only Elasticsearch API key** shows how to create one.\n"
                "3. **CA certificate (PEM)**: paste the PEM text, or a path mounted into the "
                "backend, when the cluster uses a private CA.\n"
                "4. Select **Test connection**. A key with more access than reading is "
                "refused."
            ),
            auth_fields=[
                AuthField(
                    key="es_url",
                    label="Elasticsearch URL",
                    type="string",
                    required=True,
                    placeholder="https://elasticsearch:9200",
                    help=(
                        "The address of the Elasticsearch HTTP API, for example "
                        "https://elasticsearch:9200 on the deployment's network. For "
                        "Elastic Cloud, use the deployment's Elasticsearch endpoint, not "
                        "its Cloud ID."
                    ),
                    help_link="https://www.elastic.co/guide/en/elasticsearch/reference/current/rest-apis.html",
                    group="Connection",
                ),
                AuthField(
                    key="es_api_key",
                    label="API key (read-only)",
                    type="password",
                    secret=True,
                    help=(
                        "A key that can only read the log indices. Never use "
                        "kibana_system or the elastic superuser. Stored write-only."
                    ),
                    help_link="https://www.elastic.co/docs/deploy-manage/api-keys/elasticsearch-api-keys",
                    help_code=READ_ONLY_KEY_REQUEST,
                    help_code_language="json",
                    group="Connection",
                ),
                AuthField(
                    key="es_ca_cert",
                    label="CA certificate (PEM)",
                    type="textarea",
                    help=(
                        "PEM-encoded CA certificate (or a path mounted into the "
                        "container, e.g. /certs/ca/ca.crt) used to verify the TLS "
                        "connection to Elasticsearch. Leave blank for a public CA."
                    ),
                    group="Connection",
                ),
                AuthField(
                    key="es_verify_certs",
                    label="Verify TLS certificates",
                    type="bool",
                    default=True,
                    help=(
                        "Verify the Elasticsearch server certificate against the CA. "
                        "Disable ONLY for a throwaway lab with self-signed certs."
                    ),
                    group="Connection",
                ),
            ],
            config_fields=[
                AuthField(
                    key="data_view_pattern",
                    label="Log index pattern",
                    type="string",
                    required=True,
                    default="all-logs-*",
                    placeholder="all-logs-*",
                    help=(
                        "The index pattern or data view the agent reads, read-only. "
                        "Separate several patterns with commas, for example "
                        "logs-*,all-logs-*."
                    ),
                    help_link="https://www.elastic.co/guide/en/kibana/current/data-views.html",
                    group="Field mapping",
                ),
                AuthField(
                    key="time_field",
                    label="Timestamp field",
                    type="string",
                    default="@timestamp",
                    help="Event time field. Drives the durable cursor and sorting.",
                    group="Field mapping",
                ),
                AuthField(
                    key="source_ip_field",
                    label="Source IP field",
                    type="string",
                    default="source.ip",
                    help="Field holding the source/client IP used for correlation.",
                    group="Field mapping",
                ),
                AuthField(
                    key="user_field",
                    label="User field",
                    type="string",
                    default="user.name",
                    help="Field holding the acting user/account name.",
                    group="Field mapping",
                ),
                AuthField(
                    key="host_field",
                    label="Host field",
                    type="string",
                    default="host.name",
                    help="Field holding the affected host/asset name.",
                    group="Field mapping",
                ),
                AuthField(
                    key="rule_field",
                    label="Rule / module field",
                    type="string",
                    default="event.module",
                    help=(
                        "Per-event rule identity used for scope, correlation and "
                        "the auto-forward allowlist (e.g. event.module)."
                    ),
                    group="Field mapping",
                ),
                AuthField(
                    key="rule_name_field",
                    label="Rule name field",
                    type="string",
                    default="rule.name",
                    help="Human-readable detection/rule name shown in findings.",
                    group="Field mapping",
                ),
                AuthField(
                    key="severity_field",
                    label="Severity field",
                    type="string",
                    default="event.severity",
                    help=(
                        "Numeric severity field. Layer-1 of the cost gate filters "
                        "below-threshold events at query time."
                    ),
                    group="Field mapping",
                ),
            ],
        )

    # --------------------------------------------------------------------- #
    # PullConnector SPI
    # --------------------------------------------------------------------- #
    async def ping(self) -> bool:
        """Health probe — delegates to the underlying ES client."""
        return await self._es.ping()

    async def _drain_pages(
        self,
        index: str,
        base_body: dict[str, Any],
        *,
        time_field: str,
        max_pages: int,
        raise_on_first_page: bool = False,
    ) -> tuple[list[dict[str, Any]], bool]:
        """Drain a bounded search window, preferring PIT + ``search_after``.

        ``raise_on_first_page`` (Round 19 S1, the frontier read only): when the offset
        fallback fails on its first page (``from=0``, the point in time already failed
        or was unavailable) the error propagates, so the poller records a feed failure,
        leaves the cursor untouched and the source reads Error, instead of a silent
        empty, truncated read. After progress the truncation stays (the audit #6 intent).

        PIT supplies the stable per-document ``_shard_doc`` tie-breaker required
        when many records share one timestamp.  Older OpenSearch/Wazuh-compatible
        endpoints can decline/fail PIT; those use bounded offset pagination and the
        final result is sorted deterministically client-side.  The compatibility
        path is intentionally not described as exactly-once under concurrent index
        refreshes; the durable inclusive cursor and case idempotency remain the
        recovery backstops.
        """
        size = max(1, int(base_body.get("size", 1) or 1))
        open_pit = getattr(self._es, "open_log_pit", None)
        pit_id: str | None = None
        if open_pit is not None:
            try:
                pit_id = await open_pit(index, _POLL_PIT_KEEP_ALIVE)
            except Exception as exc:  # noqa: BLE001 — compatibility fallback
                logger.debug("PIT unavailable for %s; using bounded paging: %s", index, exc)

        if pit_id:
            current_pit = pit_id
            try:
                hits: list[dict[str, Any]] = []
                search_after: list[Any] | None = None
                for _page in range(max_pages):
                    body = copy.deepcopy(base_body)
                    body.pop("from", None)
                    body["pit"] = {"id": current_pit, "keep_alive": _POLL_PIT_KEEP_ALIVE}
                    body["sort"] = [
                        {time_field: {"order": "asc"}},
                        {"_shard_doc": {"order": "asc"}},
                    ]
                    if search_after is not None:
                        body["search_after"] = search_after
                    resp = await self._es.search_logs(index, body)
                    page_hits = list(resp.get("hits", {}).get("hits", []) or [])
                    hits.extend(page_hits)
                    refreshed_pit = resp.get("pit_id")
                    if refreshed_pit:
                        current_pit = str(refreshed_pit)
                    if len(page_hits) < size:
                        return self._stable_hits(hits, time_field), False
                    marker = page_hits[-1].get("sort")
                    if not isinstance(marker, list) or marker == search_after:
                        raise RuntimeError("PIT search did not return a progressing sort token")
                    search_after = list(marker)
                return self._stable_hits(hits, time_field), True
            except Exception as exc:  # noqa: BLE001 — older compatible engines
                logger.warning("PIT pagination failed for %s; retrying compatibly: %s", index, exc)
            finally:
                close_pit = getattr(self._es, "close_log_pit", None)
                if close_pit is not None:
                    try:
                        await close_pit(current_pit)
                    except Exception as exc:  # noqa: BLE001 — best-effort cleanup
                        logger.debug("PIT close failed for %s: %s", index, exc)

        # Compatibility fallback: a bounded, oldest-first offset drain.  This path
        # is used only when PIT is unavailable; it still fixes single-page loss and
        # equal-timestamp starvation for a quiescent search view.
        #
        # ``from + size`` must stay <= the engine's ``max_result_window`` (default
        # 10_000) or ES/OpenSearch REJECTS the search — which, un-handled, would raise
        # out of the poll and permanently STALL a busy Wazuh/OpenSearch feed (audit #6).
        # So we cap the offset before crossing the window, and wrap each page so a
        # result-window / transient error TRUNCATES gracefully: we return what we read
        # (``truncated=True``) and the caller advances the durable inclusive cursor over
        # those hits, backfilling the remainder on the next tick — progress, never a stall.
        hits = []
        for page in range(max_pages):
            frm = page * size
            if frm + size > _MAX_RESULT_WINDOW:
                logger.debug(
                    "offset paging for %s stops at from=%d (max_result_window=%d); "
                    "remainder backfills next tick", index, frm, _MAX_RESULT_WINDOW,
                )
                return self._stable_hits(hits, time_field), True
            body = copy.deepcopy(base_body)
            body.pop("pit", None)
            body.pop("search_after", None)
            body["from"] = frm
            try:
                resp = await self._es.search_logs(index, body)
            except Exception as exc:  # noqa: BLE001 — window/transient error → truncate, don't stall
                if raise_on_first_page and frm == 0:
                    # Nothing was read: a broken source must fail the feed, not pass
                    # as an empty window (S1).
                    raise
                logger.warning(
                    "offset paging for %s stopped at from=%d (%s); truncating this tick",
                    index, frm, exc,
                )
                return self._stable_hits(hits, time_field), True
            page_hits = list(resp.get("hits", {}).get("hits", []) or [])
            hits.extend(page_hits)
            if len(page_hits) < size:
                return self._stable_hits(hits, time_field), False
        return self._stable_hits(hits, time_field), True

    @staticmethod
    def _stable_hits(hits: list[dict[str, Any]], time_field: str) -> list[dict[str, Any]]:
        """Deduplicate and deterministically order hits by time, index and id."""
        unique: dict[str, dict[str, Any]] = {}
        for hit in hits:
            key = make_cursor_event_key(str(hit.get("_index", "")), str(hit.get("_id", "")))
            unique.setdefault(key, hit)

        def key(hit: dict[str, Any]) -> tuple[int, str, str]:
            ts = parse_es_timestamp(dotted_get(hit.get("_source", {}) or {}, time_field))
            return (
                to_millis(ts) if ts else 0,
                str(hit.get("_index", "")),
                str(hit.get("_id", "")),
            )

        return sorted(unique.values(), key=key)

    async def _collect_poll_hits(
        self,
        prefs: Preferences,
        cursor: Cursor,
        from_millis: int,
        *,
        feed: IndexPattern | None = None,
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]], bool]:
        """Return frontier hits, late-window hits, and late backfill completeness.

        Round 21 (FIX-D3): the frontier is bounded at this read's own start time ``U`` by
        this server's clock, read once here, so every page of the read shares it and a
        feed's cursor never passes the present; an event dated after ``U`` waits for a later
        read (delayed, never skipped). After the read a held-back count may start in the
        background (FIX-D6); the poll never waits for it."""
        until = _poll_until_ms()
        frontier_body = poll_query(prefs, cursor, from_millis, until_millis=until)
        if feed is not None:
            self._apply_feed_query(frontier_body, feed)
        frontier, frontier_truncated = await self._drain_pages(
            prefs.data_view_pattern,
            frontier_body,
            time_field=prefs.time_field,
            max_pages=_MAX_FRONTIER_PAGES,
            raise_on_first_page=True,
        )
        self.last_poll_window_truncated = bool(frontier_truncated)

        late: list[dict[str, Any]] = []
        late_complete = True
        late_body = late_arrival_query(prefs, cursor)
        if late_body is not None:
            if feed is not None:
                self._apply_feed_query(late_body, feed)
            late, late_truncated = await self._drain_pages(
                prefs.data_view_pattern,
                late_body,
                time_field=prefs.time_field,
                max_pages=_MAX_LATE_PAGES,
            )
            late_complete = not late_truncated
        self._schedule_held_back_count(prefs, feed, until, bool(frontier_truncated))
        return frontier, late, late_complete

    def _schedule_held_back_count(
        self, prefs: Preferences, feed: IndexPattern | None, until: int, truncated: bool,
    ) -> None:
        """Round 21 (FIX-D6): start the held-back count in the background; the poll never
        waits for it. Skipped after a truncated read (the feed has a backlog below the bound),
        on a connector that does not count (the Demo), while the source has a count in flight
        (the feed stays due for a later tick) and within five minutes of the feed's last
        attempt."""
        try:
            if not future_dated.COUNT_ON_POLL or truncated or not self.count_held_back:
                return
            feed_id = feed.id if feed is not None else ""
            if future_dated.busy(self.connector_id) or not future_dated.due(self.connector_id, feed_id):
                return
            body = future_dated_query(prefs, until + future_dated.FUTURE_SLACK_MS)
            if feed is not None:
                self._apply_feed_query(body, feed)
            if future_dated.start(self.connector_id, self._count_future(prefs, body, feed, until)):
                future_dated.mark_attempt(self.connector_id, feed_id)
        except Exception:  # noqa: BLE001 (a count never reaches the poll)
            logger.debug("held-back count for %s was not started", self.connector_id, exc_info=True)

    async def _count_future(
        self, prefs: Preferences, body: dict[str, Any], feed: IndexPattern | None, until: int,
    ) -> None:
        """The held-back count itself (fail-open): one ``size: 0`` read on the read-only log
        client (#1), a polling read and not an agent read, so no pre-send audit row.

        Only the indices the feed owns under the poll's own rule are summed
        (:meth:`_counts_index`, on the concrete ``_index`` name, as :meth:`poll_feed_scan`
        keeps its hits), so the count is what this feed's poll reads once the time arrives.
        On plain indices one event is never counted under two feeds and an IGNORE carve-out
        never reads as held back. A data stream's backing index matches no feed pattern by
        that name, so there, as in the poll (Round 20 LOGS-D26 kept the poll path on the
        concrete name), each feed counts every backing index its pattern reads, a carve-out's
        included (integration finding SEAM-1, refuted: the count follows the poll)."""
        feed_id = feed.id if feed is not None else ""
        try:
            resp = await asyncio.wait_for(
                self._es.search_logs(prefs.data_view_pattern, body), future_dated.COUNT_TIMEOUT_S)
            agg = ((resp or {}).get("aggregations") or {}).get("by_index") or {}
            count = 0
            latest: int | None = None
            for bucket in agg.get("buckets") or []:
                if not self._counts_index(feed, str(bucket.get("key") or "")):
                    continue
                count += int(bucket.get("doc_count") or 0)
                value = (bucket.get("latest") or {}).get("value")
                if value is not None:
                    latest = max(latest or 0, int(float(value)))
            at_least = int(agg.get("sum_other_doc_count") or 0) > 0
        except Exception as exc:  # noqa: BLE001 (fail-open: the poll is long gone)
            task = asyncio.current_task()
            if task is not None and getattr(task, "cancelling", lambda: 0)():
                # Review FIX-R2: a count cancelled while its client closed is not a skipped step.
                raise asyncio.CancelledError from None
            from ..engine import fail_open

            fail_open.note("future_count_read")
            logger.info("held-back count for %s failed (%s)", self.connector_id, type(exc).__name__)
            return
        future_dated.record(self.connector_id, feed_id, future_dated.FutureReading(
            count=count, at_least=at_least, latest_ms=latest if count else None, checked_at_ms=int(until),
        ))

    def _counts_index(self, feed: IndexPattern | None, index: str) -> bool:
        """A feed counts the indices it owns (:meth:`_owns_index`); the union read counts the
        indices whose most specific feed is not an IGNORE feed (the :meth:`_tag_events`
        drop rule)."""
        if not index:
            return False
        if feed is not None:
            return self._owns_index(feed, index)
        owner = self._feed_for_index(index)
        return owner is None or owner.role != IndexRole.IGNORE

    async def poll_scan(
        self, prefs: Preferences, cursor: Cursor, from_millis: int
    ) -> FeedScan:
        """Drain the legacy/un-fed source and return cursor bookkeeping metadata."""
        fp = self._effective_prefs(prefs)
        frontier, late, late_complete = await self._collect_poll_hits(
            fp, cursor, from_millis
        )
        observed = self._stable_hits(frontier + late, fp.time_field)
        emitted = frontier + (late if cursor.overlap_initialized else [])
        events = self._tag_events([RawEvent.from_hit(h, fp) for h in emitted], prefs=fp)
        events.sort(key=lambda event: (event.timestamp_millis, event.index, event.id))
        scan_max_ts, scan_boundary = self._scan_watermark(observed, fp)
        return FeedScan(
            events=events,
            scan_max_ts=scan_max_ts,
            scan_boundary_ids=scan_boundary,
            scan_recent_event_millis=self._scan_recent_event_millis(observed, fp),
            overlap_backfill_complete=late_complete,
        )

    async def poll(
        self, prefs: Preferences, cursor: Cursor, from_millis: int
    ) -> list[RawEvent]:
        """Fetch bounded in-scope polling pages at/after the cursor (oldest first).

        Splits the read into PER-FEED sub-queries (Wave 6) so each feed's own
        ``query`` (a connector-native, operator-TRUSTED filter) and ``severity_floor``
        apply, and each event is attributed to its feed. For a legacy/un-fed source
        this is ONE sub-query over ``data_view_pattern`` — byte-identical to before
        (same ``poll_query`` body, same ``from_hit`` projection, same oldest-first
        sort). IGNORE feeds are excluded (muted); a below-floor event is still
        returned (NEVER dropped) but flagged ``auto_investigate_eligible=False``.

        The poller owns cursor advancement + dedup — the connector only fetches. The
        ``cursor``/``from_millis`` lower bound is applied IDENTICALLY to every feed's
        body so a single shared cursor (a feed group of equal interval) never skips."""
        feeds = self._poll_feeds()
        if not feeds:
            return (await self.poll_scan(prefs, cursor, from_millis)).events
        out: list[RawEvent] = []
        truncated_any = False
        for feed in feeds:
            out.extend(await self.poll_feed(prefs, feed, cursor, from_millis))
            truncated_any = truncated_any or bool(self.last_poll_window_truncated)
        self.last_poll_window_truncated = truncated_any
        return sorted(out, key=lambda event: (event.timestamp_millis, event.index, event.id))

    def feeds(self) -> list[IndexPattern]:
        """The enabled, NON-ignore feeds this connector polls (Wave 6).

        The poller iterates these to drive a PER-FEED durable cursor (so a fast alerts
        feed and a slow events feed never share/skip a cursor, #4). Empty for a
        legacy/un-fed source — the poller then takes the single-cursor union path,
        byte-identical to before."""
        return self._poll_feeds()

    async def poll_feed(
        self, prefs: Preferences, feed: IndexPattern, cursor: Cursor, from_millis: int
    ) -> list[RawEvent]:
        """Fetch one in-scope polling batch FOR A SINGLE FEED (oldest first).

        Returns only the KEPT events (this feed's most-specific owns). Backs ``poll``
        (the union wrapper). The poller uses :meth:`poll_feed_scan` instead so it can
        advance the cursor over the FULL scanned window (#4 — see :class:`FeedScan`)."""
        return (await self.poll_feed_scan(prefs, feed, cursor, from_millis)).events

    async def poll_feed_scan(
        self, prefs: Preferences, feed: IndexPattern, cursor: Cursor, from_millis: int
    ) -> FeedScan:
        """Fetch one in-scope polling batch FOR A SINGLE FEED (oldest first) + the
        full-scan watermark.

        The feed's own pattern + field mapping + message field + ``query`` +
        ``severity_floor`` apply; each KEPT event is attributed to ``feed``. Backs the
        poller's per-feed cursor loop.

        A hit is KEPT only when THIS feed is its longest-pattern ("most specific")
        owner — so when a broad events feed (``logs-host-*``) overlaps a narrower
        IGNORE/ALERTS feed (``logs-host-noise*`` / ``logs-host-alerts*``), the sub-index
        is read by the broad feed but DROPPED here (it belongs to the narrower feed),
        and no event is ever read/processed twice. With a single feed (or no overlap)
        every hit is kept.

        CRITICAL (#4 no-skip): the returned :class:`FeedScan` also carries the watermark
        of EVERY hit READ (kept AND dropped), so the poller advances THIS feed's cursor
        over the whole window it scanned — never passing over (skipping) the dropped
        hits' window. The dropped hits remain owned + independently processed by the
        narrower feed via that feed's own cursor (no skip, no dup)."""
        fp = self._feed_prefs(prefs, feed)
        frontier, late, late_complete = await self._collect_poll_hits(
            fp, cursor, from_millis, feed=feed
        )
        hits = self._stable_hits(frontier + late, fp.time_field)
        # Watermark over ALL scanned hits (kept + dropped) using the feed's own time
        # field (same projection ``from_hit`` uses), so a dropped narrower-feed hit at
        # the trailing edge still moves THIS feed's cursor and is never skipped.
        scan_max_ts, scan_boundary = self._scan_watermark(hits, fp)
        emitted = frontier + (late if cursor.overlap_initialized else [])
        kept = [h for h in emitted if self._owns_index(feed, str(h.get("_index", "")))]
        events = self._tag_events([RawEvent.from_hit(h, fp) for h in kept], feed=feed, prefs=fp)
        events.sort(key=lambda event: (event.timestamp_millis, event.index, event.id))
        return FeedScan(
            events=events,
            scan_max_ts=scan_max_ts,
            scan_boundary_ids=scan_boundary,
            scan_recent_event_millis=self._scan_recent_event_millis(hits, fp),
            overlap_backfill_complete=late_complete,
        )

    @staticmethod
    def _scan_watermark(hits: list[dict[str, Any]], fp: Preferences) -> tuple[int, list[str]]:
        """Max timestamp + the ids of EVERY hit at that timestamp, over ALL scanned
        hits (kept or dropped). Mirrors the cursor's ``(max_ts, boundary_ids)`` shape
        and ``advance_cursor`` tiebreaker so the poller can advance the feed's cursor
        without skipping a same-millisecond tie. Returns ``(0, [])`` for no hits."""
        max_ts = 0
        ts_by_id: list[tuple[int, str]] = []
        for h in hits:
            ts = parse_es_timestamp(dotted_get(h.get("_source", {}) or {}, fp.time_field))
            tms = to_millis(ts) if ts else 0
            if tms <= 0:
                continue
            ts_by_id.append(
                (
                    tms,
                    make_cursor_event_key(
                        str(h.get("_index", "")), str(h.get("_id", ""))
                    ),
                )
            )
            if tms > max_ts:
                max_ts = tms
        if max_ts <= 0:
            return 0, []
        boundary = list(dict.fromkeys(i for t, i in ts_by_id if t == max_ts))
        return max_ts, boundary

    @staticmethod
    def _scan_recent_event_millis(
        hits: list[dict[str, Any]], fp: Preferences
    ) -> dict[str, int]:
        """Stable cursor-key → timestamp map for every hit observed in the scan."""
        recent: dict[str, int] = {}
        for hit in hits:
            ts = parse_es_timestamp(dotted_get(hit.get("_source", {}) or {}, fp.time_field))
            tms = to_millis(ts) if ts else 0
            if tms <= 0:
                continue
            key = make_cursor_event_key(
                str(hit.get("_index", "")), str(hit.get("_id", ""))
            )
            recent[key] = tms
        return recent

    def _owns_index(self, feed: IndexPattern, index: str) -> bool:
        """True when ``feed`` is the most-specific (longest-pattern) feed matching
        ``index`` — i.e. this feed OWNS the index (longest-pattern-wins). Used to
        partition overlapping feed reads so an index is read exactly once and an
        IGNORE carve-out of a broad pattern is attributed to (and dropped by) the
        ignore feed. True when no other feed matches (single-feed / no overlap)."""
        owner = self._feed_for_index(index)
        return owner is None or owner.id == feed.id

    @staticmethod
    def _apply_feed_query(body: dict[str, Any], feed: IndexPattern) -> None:
        """Append the feed's operator-authored ``query`` as a connector-native filter.

        The query is OPERATOR config (TRUSTED, #9 — not log-derived; still never
        interpolated into a prompt). It is added as a ``query_string`` filter so a
        broad feed pattern can be narrowed per feed (e.g. ``event.category:network``).
        Best-effort: a blank query is a no-op (the body is unchanged)."""
        q = (feed.query or "").strip()
        if not q:
            return
        flt = body.setdefault("query", {}).setdefault("bool", {}).setdefault("filter", [])
        flt.append({"query_string": {"query": q}})

    async def search(self, prefs: Preferences, query: StructuredQuery) -> SearchResult:
        """Run a structured ad-hoc search (backs the ``es_query`` tool).

        Builds the SAME ES body and KQL rendering as ``app/tools/es_query.py``:
        term filters for ip/user/host/rule via the configured field names, a
        ``severity_field >= severity_gte`` range, a lenient ``contains``
        ``multi_match`` over ``prefs.free_text_search_fields()`` (the four original
        fields — ``[rule_name_field, message, event.original, event.action]`` — plus
        the configured message field and every searchable case-evidence path, so a
        field the agent is SHOWN is a field it can then SEARCH for; see
        ``app/evidence_fields.py``), and a time range (``gte``/``lte`` epoch millis),
        sorted descending on the time field, size capped at 200 (default 50). An
        ``ids`` query short-circuits to ``fetch_by_ids`` parity. The empty-filter
        case renders KQL ``"*"``; the rendering otherwise names every field the
        ``multi_match`` covered, and that same list is reported on the result as
        ``QueryRendering.fields_searched``.
        """
        prefs = self._effective_prefs(prefs)
        size = min(int(query.size or _DEFAULT_SIZE), _MAX_SIZE)

        # ids short-circuit — identical to es_query's `if ids:` branch.
        if query.ids:
            return await self.fetch_by_ids(prefs, list(query.ids), size=size)

        filters: list[dict[str, Any]] = []
        kql_parts: list[str] = []
        # Round 21 (FIX-D10): the feeds' own rule fields a rule filter also matches (no read
        # without a rule filter and an overriding feed).
        rule_scopes = await self._rule_scopes_for(prefs, query)
        for val, field in (
            (query.ip, prefs.source_ip_field),
            (query.user, prefs.user_field),
            (query.host, prefs.host_field),
        ):
            if val not in (None, ""):
                filters.append({"term": {field: val}})
                # Round 18: the value is escaped, so the audited rendering and "Copy
                # query" describe the query that ran even for a value with a quote.
                kql_parts.append(f'{field} : "{_kql_text(val)}"')
        if query.rule not in (None, ""):
            clause, text = _rule_term(prefs, query.rule, rule_scopes)
            filters.append(clause)
            kql_parts.append(text)

        sev = query.severity_gte
        if sev not in (None, ""):
            filters.append({"range": {prefs.severity_field: {"gte": sev}}})
            kql_parts.append(f"{prefs.severity_field} >= {sev}")
        # Round 14 (SPEC §4.6.1): the exact rule and severity-level filters of a
        # ``LogFilterQuery`` and its carve-out mute (none for an ordinary query).
        # Round 18: and its entity, typed by the source's field capabilities.
        entity = await self._entity_for(prefs, query)
        extra_filters, extra_kql = self._log_filter_extra(
            prefs, query, entity=entity, rule_scopes=rule_scopes)
        filters.extend(extra_filters)
        kql_parts.extend(extra_kql)

        contains = query.contains
        searched: list[str] = []
        if contains:
            # The free-text field list is the SAME shared definition that decides what
            # the model is shown per event (``app/evidence_fields.py``). It used to be
            # four hardcoded fields that no evidence field was ever added to, so an
            # agent that suspected a missing URL ran ``contains:"http"``, got zero hits
            # from fields that could not have matched, and recorded that zero as
            # evidence the context did not exist. The four originals stay first and in
            # order, so an existing deployment's result set only ever grows.
            searched = prefs.free_text_search_fields()
            # ``lenient`` is REQUIRED, not a nicety. The evidence field list carries
            # typed ECS fields — ``http.response.status_code`` is a ``long`` and
            # ``destination.ip`` is an ``ip`` — and a non-lenient ``multi_match``
            # asks every listed field to parse the free text. On a real cluster the
            # shard then raises ``number_format_exception`` and the WHOLE search
            # fails, so widening the list without this would turn every free-text
            # query into a hard error. With it, a field that cannot parse the text
            # simply does not match. (The in-memory fake stringifies every value, so
            # it cannot reproduce that failure — the flag is asserted structurally in
            # tests/test_evidence_fields.py instead.)
            filters.append(
                {"multi_match": {"query": contains, "fields": searched, "lenient": True}}
            )
            # Render every field the multi_match actually covers rather than naming
            # ``message`` alone: this string is the operator's Discover deep-link and
            # the audited ``query_text``, and a rendering that describes a different
            # query from the one that ran is how an agent's result and a human's
            # verification silently disagree.
            #
            # No ``*`` wildcards, deliberately. The old rendering said
            # ``message : "*carol*"`` while the executed query was an ANALYSED
            # ``multi_match`` — a term match, never a substring scan. KQL
            # ``field : "value"`` compiles to exactly that match, so dropping the
            # wildcards makes the rendering a faithful description of what ran for
            # the first time, instead of promising a substring search nothing performs.
            clause = " or ".join(f'{field} : "{_kql_text(contains)}"' for field in searched)
            kql_parts.append(f"({clause})" if len(searched) > 1 else clause)

        time_from = query.time_from if query.time_from is not None else "now-24h"
        time_to = query.time_to if query.time_to is not None else "now"
        from_millis = relative_to_millis(time_from)
        to_millis = relative_to_millis(time_to)
        filters.append(
            {"range": {prefs.time_field: {"gte": from_millis, "lte": to_millis, "format": "epoch_millis"}}}
        )

        order = "desc" if query.sort_desc else "asc"
        body: dict[str, Any] = {
            "size": size,
            "sort": [{prefs.time_field: {"order": order}}],
            "query": {"bool": {"filter": filters}},
        }
        if isinstance(query, LogFilterQuery):
            # Round 14 (SPEC §4.6.6): a filtered Logs read states its match total, so
            # the total must be exact past the default 10,000-hit tracking bound (the
            # rule summary's composite count is), never a capped "gte" figure. Round 18:
            # a caller that counts through an aggregate may bound it instead.
            track = query.track_total_hits
            body["track_total_hits"] = True if track is None else track
        _apply_timeout(body, query)
        kql = " and ".join(kql_parts) if kql_parts else "*"
        # Round 18 (LOGQ SPEC §7): a read that never answers is still audited with it.
        # Round 20 (LOGS-D5): announced first (the audit row written before the send).
        resp = await self._send_logs(prefs.data_view_pattern, body, kql)
        return self._to_result(resp, prefs, kql, time_from, time_to, fields_searched=searched,
                               body=body if (entity is not None or query.timeout_ms) else None,
                               entity=entity)

    async def fetch_by_ids(
        self, prefs: Preferences, ids: list[str], size: int
    ) -> SearchResult:
        """Fetch specific events by document id (Surface-2 row click).

        Mirrors ``es_query``'s ids branch: an ``ids_query`` body and the KQL
        rendering ``_id in ("a", "b")`` with no time bounds. Each id is escaped
        (:func:`_kql_text`): it can come from a model call, and the rendering is the
        audited ``query_text`` (#2), so it must read as the read that ran.
        """
        prefs = self._effective_prefs(prefs)
        body = ids_query(list(ids), size=size)
        kql = _kql_ids(ids)
        resp = await self._send_logs(prefs.data_view_pattern, body, kql)
        return self._to_result(resp, prefs, kql, None, None)

    async def fetch_by_keys(
        self, prefs: Preferences, keys: list[str], size: int
    ) -> SearchResult:
        """Fetch specific events by source-index-qualified key (``RawEvent.event_key``).

        OPTIONAL capability beside :meth:`fetch_by_ids`; a caller checks for it and
        falls back to ``fetch_by_ids`` on a source without it. An ``_id`` is unique
        only within one index and a data view spans many, so an ``ids`` query over
        the pattern also answers copies of the id in other indices, and three or
        more copies can fill ``size`` before the wanted index answers. Here a
        qualified key matches its own index and id together (a ``term`` on
        ``_index`` beside an ``ids`` filter, one clause per index), so a copy
        elsewhere never takes a place. A bare key (a legacy entry with no index)
        matches its id in any index, as ``fetch_by_ids`` does; its copies can still
        fill ``size``, so a caller that must find every qualified key reads bare keys
        apart (``GET /api/cases/{id}/events`` does).

        Read-only like ``fetch_by_ids``: the same read-only log client and the same
        data view, with no time bounds. The ``_index`` term only narrows that data
        view and never reaches an index outside it. No key asks nothing.
        """
        prefs = self._effective_prefs(prefs)
        by_index: dict[str, list[str]] = {}
        bare: list[str] = []
        for key in dict.fromkeys(str(k) for k in keys if k):
            index, event_id = split_cursor_event_key(key)
            if not event_id:
                continue
            if index:
                by_index.setdefault(index, []).append(event_id)
            else:
                bare.append(event_id)

        should: list[dict[str, Any]] = [
            {"bool": {"filter": [{"term": {"_index": index}}, {"ids": {"values": event_ids}}]}}
            for index, event_ids in by_index.items()
        ]
        rendered = [
            f'(_index : "{_kql_text(index)}" and {_kql_ids(event_ids)})' for index, event_ids in by_index.items()
        ]
        if bare:
            should.append({"ids": {"values": bare}})
            rendered.append(_kql_ids(bare))
        kql = " or ".join(rendered) or _kql_ids([])
        if not should:
            return self._to_result({"hits": {"hits": [], "total": {"value": 0}}}, prefs, kql, None, None)
        count = sum(len(v) for v in by_index.values()) + len(bare)
        body = {
            "size": size or max(1, count),
            "query": {"bool": {"should": should, "minimum_should_match": 1}},
        }
        resp = await self._send_logs(prefs.data_view_pattern, body, kql)
        return self._to_result(resp, prefs, kql, None, None)

    # --------------------------------------------------------------------- #
    # Exact aggregation (chat revamp SPEC §5.3; inherited by OpenSearch + Wazuh)
    # --------------------------------------------------------------------- #
    def _aggregate_filters(
        self, prefs: Preferences, query: StructuredQuery, *, entity: EntityClause | None = None,
        rule_scopes: Sequence[FeedRuleScope] = (),
    ) -> tuple[list[dict[str, Any]], str, str, str]:
        """The filter list + KQL rendering for an aggregation over ``query``.

        Deliberately the SAME clauses :meth:`search` builds (term filters on the
        mapped fields, the ``severity_gte`` range, the Round 14 rule and level filters
        and carve-out mute of a :class:`LogFilterQuery`, the lenient free-text
        ``multi_match`` over
        ``prefs.free_text_search_fields()`` and the epoch-millis time range), so an
        exact count and the events a search returns describe one population.
        ``tests/test_chat_tools_aggregate.py`` and ``tests/test_logs_rule_filter.py``
        pin the two against each other; change them together. ``rule_scopes`` (Round 21,
        FIX-D10) are the ones :meth:`search` reads for the same query."""
        filters: list[dict[str, Any]] = []
        kql_parts: list[str] = []
        for val, fld in (
            (query.ip, prefs.source_ip_field),
            (query.user, prefs.user_field),
            (query.host, prefs.host_field),
        ):
            if val not in (None, ""):
                filters.append({"term": {fld: val}})
                kql_parts.append(f'{fld} : "{_kql_text(val)}"')
        if query.rule not in (None, ""):
            clause, text = _rule_term(prefs, query.rule, rule_scopes)
            filters.append(clause)
            kql_parts.append(text)
        sev = query.severity_gte
        if sev not in (None, ""):
            filters.append({"range": {prefs.severity_field: {"gte": sev}}})
            kql_parts.append(f"{prefs.severity_field} >= {sev}")
        extra_filters, extra_kql = self._log_filter_extra(
            prefs, query, entity=entity, rule_scopes=rule_scopes)
        filters.extend(extra_filters)
        kql_parts.extend(extra_kql)
        if query.contains:
            searched = prefs.free_text_search_fields()
            filters.append(
                {"multi_match": {"query": query.contains, "fields": searched, "lenient": True}}
            )
            clause = " or ".join(f'{fld} : "{_kql_text(query.contains)}"' for fld in searched)
            kql_parts.append(f"({clause})" if len(searched) > 1 else clause)
        time_from = query.time_from if query.time_from is not None else "now-24h"
        time_to = query.time_to if query.time_to is not None else "now"
        filters.append({
            "range": {prefs.time_field: {
                "gte": relative_to_millis(time_from),
                "lte": relative_to_millis(time_to),
                "format": "epoch_millis",
            }}
        })
        kql = " and ".join(kql_parts) if kql_parts else "*"
        return filters, kql, time_from, time_to

    @staticmethod
    def _histogram(time_field: str, interval: str, time_zone: str | None) -> dict[str, Any]:
        """The ``date_histogram`` for one bucket width: a CALENDAR week, month,
        quarter or year (``1w``/``1M``/``1q``/``1y``, Round 12 SPEC P0-5) is a
        ``calendar_interval`` cut in ``time_zone`` (the operator timezone; ISO weeks
        start on Monday), so "March" means the local month; anything shorter is a
        ``fixed_interval`` in UTC, as before. A DAY (``1d``) in a zone other than UTC
        is a calendar day in that zone too (local midnight to midnight, DST-safe), so a
        daily series sums into the zone's weeks and months; in UTC the fixed and the
        calendar day are the same, so the body is unchanged. OpenSearch (and Wazuh,
        through it) accepts the same body."""
        unit = CALENDAR_INTERVALS.get(interval)
        if unit is None and interval == "1d" and time_zone and time_zone != "UTC":
            unit = "day"
        if unit is not None:
            spec: dict[str, Any] = {"field": time_field, "calendar_interval": unit}
            if time_zone and time_zone != "UTC":
                spec["time_zone"] = time_zone
            return spec
        return {"field": time_field, "fixed_interval": interval}

    @staticmethod
    def _aggregate_body(
        filters: list[dict[str, Any]],
        fields: dict[str, str],
        *,
        time_field: str,
        interval: str | None,
        top_n: int,
        time_zone: str | None = None,
        roles: dict[str, dict[str, Any]] | None = None,
        bounds: bool = False,
        kinds: dict[str, dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """``size: 0`` body: one ``terms`` + ``cardinality`` per group field, an
        optional ``date_histogram``, and the over-time split of the FIRST group's top
        values (the heatmap matrix) as a sub-aggregation.

        Round 18 (LOGQ SPEC §4): the ``matched_as`` group (``fields`` maps it to ``""``)
        is a ``filters`` aggregation over ``roles``, one bucket per "matched as" label
        (overlapping, no distinct count); ``bounds`` adds the earliest and latest
        matching event (``min``/``max`` on the time field)."""
        aggs: dict[str, Any] = {}
        histogram: dict[str, Any] | None = None
        if interval:
            histogram = ElasticConnector._histogram(time_field, interval, time_zone)
            aggs["over_time"] = {"date_histogram": {**histogram, "min_doc_count": 0}}
        for index, (logical, physical) in enumerate(fields.items()):
            if logical in (MATCHED_AS_FIELD, RECORD_KIND_FIELD):
                # Round 20 (LOGS SPEC 4.8): ``record_kind`` is a ``filters`` split too, one
                # bucket per kind over that kind's concrete indices (exact, not overlapping).
                buckets = roles if logical == MATCHED_AS_FIELD else kinds
                split: dict[str, Any] = {"filters": {"filters": copy.deepcopy(buckets or {})}}
                if index == 0 and histogram:
                    split["aggs"] = {"over_time": {"date_histogram": dict(histogram)}}
                aggs[f"g_{logical}"] = split
                continue
            terms: dict[str, Any] = {"terms": {"field": physical, "size": top_n}}
            if index == 0 and histogram:
                terms["aggs"] = {"over_time": {"date_histogram": dict(histogram)}}
            aggs[f"g_{logical}"] = terms
            aggs[f"d_{logical}"] = {"cardinality": {"field": physical}}
        if bounds:
            aggs["first_seen"] = {"min": {"field": time_field}}
            aggs["last_seen"] = {"max": {"field": time_field}}
        return {
            "size": 0,
            "track_total_hits": True,
            "query": {"bool": {"filter": filters}},
            "aggs": aggs,
        }

    @staticmethod
    def _bucket_time(key: Any) -> str:
        """A date_histogram key (epoch millis) as an ISO-8601 UTC string."""
        import datetime as _dt

        try:
            millis = int(float(key))
        except (TypeError, ValueError):
            return str(key)
        return _dt.datetime.fromtimestamp(millis / 1000, tz=_dt.timezone.utc).isoformat()

    async def aggregate(
        self,
        prefs: Preferences,
        query: StructuredQuery,
        group_by: list[str] | tuple[str, ...] = (),
        interval: str | None = None,
        top_n: int = 10,
        *,
        time_zone: str | None = None,
        bounds: bool = False,
        record_kind_indices: Any = None,
    ) -> AggregateResult | None:
        """Exact counts through ONE ``size: 0`` search on the read-only log key (#1).

        Round 20 (LOGS SPEC 4.8): a ``record_kind`` group is a ``filters`` aggregation named
        ``record_kind`` with one bucket per kind that has indices in ``record_kind_indices``
        (an ``engine.record_kind.KindIndices``), exact; without it the group is ``unavailable``
        ("record kinds not known for this source").

        Round 18 (LOGQ SPEC §4): an ``entity_any`` query is compiled with the source's
        field capabilities; ``matched_as`` is the entity's role split (overlapping
        buckets); a Round 18 group field the source does not have (absent from its
        capabilities, or with no value in any matching event) is listed in
        ``unavailable`` instead of reading as an empty exact list; ``bounds`` adds the
        earliest and latest matching event.

        ``interval`` is a fixed width (``1m`` … ``1d``) or a calendar ``1w``/``1M``/
        ``1q``/``1y`` bucketed in ``time_zone`` (an IANA name; default UTC).

        Logical ``group_by`` names map through the source's effective field mapping
        (:func:`app.connectors.base.aggregate_field`). A ``terms`` aggregation on an
        analysed ``text`` field is a 400 on a real cluster ("fielddata is disabled"),
        so a 400 is retried ONCE with ``<field>.keyword`` (the default dynamic
        mapping's exact-value sub-field) on the fields the error names, or on every
        string group field when it names none of them. A field that was already
        ``keyword``/``ip`` typed has no ``.keyword`` sub-field and comes back as an
        EMPTY group, which would read as "exact, no values"; when a retried group is
        empty while events matched, the result is not trusted and ``None`` is
        returned. A search answered from part of its data (a failed shard, a timeout:
        :func:`response_is_complete`), any other failure, or an id lookup (not a
        population) returns ``None`` so the caller falls back to the newest-N sample
        path. Never raises."""
        if query.ids:
            return None
        try:
            prefs = self._effective_prefs(prefs)
            entity = await self._entity_for(prefs, query)
            wanted = [str(g) for g in dict.fromkeys(group_by or ())]
            caps: dict[str, FieldCap] | None = None
            if any(is_extended_group_field(g) for g in wanted):
                caps = await self.field_capabilities(prefs, self.capability_paths(prefs))
            overlay = self.aggregate_overlay()
            fields: dict[str, str] = {}
            unavailable: dict[str, str] = {}
            roles: dict[str, dict[str, Any]] | None = None
            kinds: dict[str, dict[str, Any]] | None = None
            for logical in wanted:
                if logical == RECORD_KIND_FIELD:
                    kind_list = (record_kind_indices.kinds()
                                 if record_kind_indices is not None and callable(
                                     getattr(record_kind_indices, "kinds", None)) else ())
                    if not kind_list:
                        unavailable[logical] = _KINDS_NOT_KNOWN
                        continue
                    kinds = {kind: {"terms": {"_index": list(record_kind_indices.indices(kind))}}
                             for kind in kind_list}
                    fields[logical] = ""
                    continue
                if logical == MATCHED_AS_FIELD:
                    if entity is None or entity.matches_nothing:
                        unavailable[logical] = _NOT_IN_SOURCE
                        continue
                    roles = role_clauses(entity)
                    fields[logical] = ""
                    continue
                physical = aggregate_field(prefs, logical, overlay)
                if not physical:
                    continue
                if caps is not None and is_extended_group_field(logical):
                    resolved = _aggregatable_path(caps, physical)
                    if resolved is None:
                        unavailable[logical] = _NOT_IN_SOURCE
                        continue
                    physical = resolved
                fields[logical] = physical
            iv = interval if interval in AGGREGATE_INTERVALS or interval in CALENDAR_INTERVALS else None
            zone = time_zone if isinstance(time_zone, str) and _TZ_NAME_RE.match(time_zone) else None
            top = max(1, min(int(top_n or 10), 50))
            filters, kql, time_from, time_to = self._aggregate_filters(
                prefs, query, entity=entity, rule_scopes=await self._rule_scopes_for(prefs, query))
            body = self._aggregate_body(
                filters, fields, time_field=prefs.time_field, interval=iv, top_n=top, time_zone=zone,
                roles=roles, bounds=bounds, kinds=kinds,
            )
            _apply_timeout(body, query)
            retried: list[str] = []
            try:
                resp = await self._send_logs(prefs.data_view_pattern, body, kql)
            except Exception as exc:  # noqa: BLE001 — classified below
                if _http_status(exc) != 400 or not fields:
                    raise
                candidates = {
                    logical: physical for logical, physical in fields.items()
                    if logical not in ("severity", MATCHED_AS_FIELD, RECORD_KIND_FIELD)
                    and not physical.endswith(".keyword")
                }
                named = _fields_named_in(exc, candidates.values())
                retried = [logical for logical, physical in candidates.items()
                           if not named or physical in named]
                keyword_fields = {
                    logical: (f"{physical}.keyword" if logical in retried else physical)
                    for logical, physical in fields.items()
                }
                body = self._aggregate_body(
                    filters, keyword_fields, time_field=prefs.time_field, interval=iv, top_n=top,
                    time_zone=zone, roles=roles, bounds=bounds, kinds=kinds,
                )
                _apply_timeout(body, query)
                resp = await self._send_logs(prefs.data_view_pattern, body, kql)
            if not response_is_complete(resp):
                # A failed shard or a timeout: every count and top list is missing that
                # shard's share, so nothing here is exact; the caller samples instead.
                logger.info("aggregate on %s: the search answered from part of its data; sampling instead",
                            self.connector_id)
                return None
            result = self._aggregate_result(
                resp, list(fields), interval=iv,
                rendering=QueryRendering(
                    # The same KQL rendering ``search`` reports (``_to_result``).
                    query=kql, language="kuery",
                    data_view=prefs.data_view_pattern,
                    time_from=time_from, time_to=time_to,
                    **_entity_rendering(body if (entity is not None or query.timeout_ms) else None, entity),
                ),
            )
            old_retried = [g for g in retried if not is_extended_group_field(g)]
            if result.total > 0 and any(not result.groups.get(logical) for logical in old_retried):
                # A ``.keyword`` guess hit a field with no such sub-field: an empty
                # group here is a mapping miss, not "no values" (G3).
                logger.info("aggregate on %s: a .keyword retry found no buckets; sampling instead",
                            self.connector_id)
                return None
            for logical in fields:
                if (is_extended_group_field(logical) and logical != RECORD_KIND_FIELD and result.total > 0
                        and not result.groups.get(logical)):
                    # Round 18: no value in any matching event (or a field the source
                    # does not have when its capabilities are unknown): never an empty
                    # exact list (LOGQ SPEC §4).
                    unavailable.setdefault(
                        logical, _NOT_IN_SOURCE if caps is None and logical != MATCHED_AS_FIELD
                        else _NO_VALUE,
                    )
                    result.groups.pop(logical, None)
                    result.other.pop(logical, None)
                    result.distinct.pop(logical, None)
            result.unavailable = unavailable
            if MATCHED_AS_FIELD in fields:
                result.overlapping = [MATCHED_AS_FIELD]
            return result
        except (AuditWriteFailed, ReadNotScoped):
            # Round 20 (LOGS-D5): nothing was sent; the caller reports it, never a sample.
            raise
        except Exception as exc:  # noqa: BLE001 — degrade to the sample path
            logger.warning("aggregate failed for %s: %s", self.connector_id, exc)
            return None

    async def aggregate_composite(
        self,
        prefs: Preferences,
        query: StructuredQuery,
        fields: list[str] | tuple[str, ...],
        *,
        interval: str | None = None,
        time_zone: str | None = None,
        page_size: int = COMPOSITE_PAGE_SIZE,
        max_buckets: int = COMPOSITE_MAX_BUCKETS,
    ) -> CompositeAggregate | None:
        """Exact counts per COMBINATION of ``fields`` (Round 14 SPEC §4.7.2: severity
        then rule, severity then time), through a paged ``composite`` aggregation on
        the read-only log key (#1).

        A two-level ``terms`` aggregation would keep only the top N children of each
        parent; a composite aggregation pages through every combination, so a level's
        rule count and its number of rules are exact. Every source carries
        ``missing_bucket`` so an event without the field is counted (a ``None`` key)
        rather than dropped. ``interval`` adds a leading ``date_histogram`` source
        (a shared ``AGGREGATE_INTERVALS`` or calendar width, or a whole number of
        minutes, hours or days such as ``12h``), bucketed in ``time_zone`` for a
        calendar width and in UTC otherwise.

        The filters are :meth:`_aggregate_filters`, the same clauses :meth:`search`
        builds, so the combinations describe the events a search returns. Paging stops
        at ``max_buckets`` combinations and reports ``complete=False``; a page answered
        from part of the data (a failed shard, a timeout: :func:`response_is_complete`)
        returns ``None``, never a partial count. A ``terms``
        source on an analysed ``text`` field is a 400 on a real cluster; it is retried
        ONCE on ``<field>.keyword`` as :meth:`aggregate` does, and a retried field
        whose every key comes back missing while events matched is a mapping miss:
        ``None`` is returned. An unknown field name, an id lookup or any failure
        returns ``None`` so the caller falls back to a stated sample. Never raises."""
        if query.ids:
            return None
        try:
            prefs = self._effective_prefs(prefs)
            physical: dict[str, str] = {}
            for logical in dict.fromkeys(str(f) for f in (fields or ())):
                path = aggregate_field(prefs, logical, self.aggregate_overlay())
                if not path:
                    return None
                physical[logical] = path
            iv: str | None = None
            if interval:
                if not (interval in AGGREGATE_INTERVALS or interval in CALENDAR_INTERVALS
                        or _FIXED_INTERVAL_RE.match(str(interval))):
                    return None
                iv = str(interval)
            if not physical and iv is None:
                return None
            zone = time_zone if isinstance(time_zone, str) and _TZ_NAME_RE.match(time_zone) else None
            size = max(1, min(int(page_size or COMPOSITE_PAGE_SIZE), COMPOSITE_PAGE_SIZE))
            cap = max(1, int(max_buckets or COMPOSITE_MAX_BUCKETS))
            filters, kql, time_from, time_to = self._aggregate_filters(
                prefs, query, entity=await self._entity_for(prefs, query),
                rule_scopes=await self._rule_scopes_for(prefs, query))
            try:
                total, rows, complete = await self._composite_pages(
                    prefs, filters, physical, iv, zone, size, cap, kql=kql,
                )
                retried: list[str] = []
            except Exception as exc:  # noqa: BLE001 (classified below)
                if _http_status(exc) != 400 or not physical:
                    raise
                candidates = {
                    logical: path for logical, path in physical.items()
                    if logical != "severity" and not path.endswith(".keyword")
                }
                named = _fields_named_in(exc, candidates.values())
                retried = [logical for logical, path in candidates.items()
                           if not named or path in named]
                keyword_paths = {
                    logical: (f"{path}.keyword" if logical in retried else path)
                    for logical, path in physical.items()
                }
                total, rows, complete = await self._composite_pages(
                    prefs, filters, keyword_paths, iv, zone, size, cap, kql=kql,
                )
            offset = 1 if iv is not None else 0
            names = list(physical)
            for logical in retried:
                index = offset + names.index(logical)
                if total > 0 and all(keys[index] is None for keys, _count in rows):
                    # A ``.keyword`` guess hit a field with no such sub-field: every key
                    # missing is a mapping miss, not "no values" (the ``aggregate`` rule).
                    logger.info("composite on %s: a .keyword retry found no values; sampling instead",
                                self.connector_id)
                    return None
            return CompositeAggregate(
                total=total, fields=names, interval=iv, rows=rows, complete=complete,
                rendering=QueryRendering(
                    query=kql, language="kuery", data_view=prefs.data_view_pattern,
                    time_from=time_from, time_to=time_to,
                ),
            )
        except Exception as exc:  # noqa: BLE001 (degrade to the sample path)
            logger.warning("composite aggregate failed for %s: %s", self.connector_id, exc)
            return None

    async def aggregate_level_series(
        self,
        prefs: Preferences,
        query: StructuredQuery,
        ranges: dict[str, tuple[float | None, float | None]],
        *,
        interval: str,
        rest: str = "info",
        time_zone: str | None = None,
        page_size: int = COMPOSITE_PAGE_SIZE,
        max_buckets: int = COMPOSITE_MAX_BUCKETS,
    ) -> CompositeAggregate | None:
        """Exact event counts per (time bucket, named level) whatever the severity
        values are (Round 14 SPEC §4.6.2: the rule summary's series).

        :meth:`aggregate_composite` over ``(time, severity)`` pages one combination per
        distinct raw value, so a source whose severity is a continuous number can reach
        the bucket cap. This read pages the time buckets alone and counts each level
        inside them with one ``filters`` sub-aggregation of the levels' raw
        ``[gte, lt)`` ranges on the severity field (``ranges``, already projected
        through the source's own ceiling: :func:`app.engine.severity_levels.level_ranges`),
        so it costs one bucket per time bucket. An event in none of the ranges (a
        missing value, a value below the lowest bound) is counted under ``rest``. A
        ``range`` compares numbers, so a caller uses this only for a numeric severity
        field. ``rows`` are ``((bucket start, level), count)`` with zero counts left
        out; the filters are :meth:`_aggregate_filters` (the population a search
        returns). An id lookup, an unbounded or overlapping range (a bucket counted more
        than once), a page answered from part of the data or any failure returns
        ``None``. Never raises."""
        if query.ids:
            return None
        try:
            prefs = self._effective_prefs(prefs)
            if not (interval in AGGREGATE_INTERVALS or interval in CALENDAR_INTERVALS
                    or _FIXED_INTERVAL_RE.match(str(interval))):
                return None
            named: dict[str, dict[str, Any]] = {}
            for level, (gte, lt) in ranges.items():
                bound: dict[str, float] = {}
                if gte is not None:
                    bound["gte"] = float(gte)
                if lt is not None:
                    bound["lt"] = float(lt)
                if not bound or str(level) == rest:
                    return None
                named[str(level)] = {"range": {prefs.severity_field: bound}}
            if not named:
                return None
            zone = time_zone if isinstance(time_zone, str) and _TZ_NAME_RE.match(time_zone) else None
            size = max(1, min(int(page_size or COMPOSITE_PAGE_SIZE), COMPOSITE_PAGE_SIZE))
            cap = max(1, int(max_buckets or COMPOSITE_MAX_BUCKETS))
            filters, kql, time_from, time_to = self._aggregate_filters(
                prefs, query, entity=await self._entity_for(prefs, query),
                rule_scopes=await self._rule_scopes_for(prefs, query))
            rows: list[tuple[tuple[Any, ...], int]] = []
            overlapping = False

            def collect(keys: tuple[Any, ...], bucket: dict[str, Any]) -> None:
                nonlocal overlapping
                when = keys[0]
                counts = ((bucket.get("levels") or {}).get("buckets") or {})
                counted = 0
                for level in named:
                    n = int((counts.get(level) or {}).get("doc_count") or 0)
                    counted += n
                    if n:
                        rows.append(((when, level), n))
                remainder = int(bucket.get("doc_count") or 0) - counted
                if remainder < 0:
                    overlapping = True
                elif remainder:
                    rows.append(((when, rest), remainder))

            total, _times, complete = await self._composite_pages(
                prefs, filters, {}, str(interval), zone, size, cap,
                sub_aggs={"levels": {"filters": {"filters": named}}}, visit=collect, kql=kql,
            )
            if overlapping:
                logger.info("level series on %s: an event fell in two level ranges; not exact",
                            self.connector_id)
                return None
            return CompositeAggregate(
                total=total, fields=["level"], interval=str(interval), rows=rows, complete=complete,
                rendering=QueryRendering(
                    query=kql, language="kuery", data_view=prefs.data_view_pattern,
                    time_from=time_from, time_to=time_to,
                ),
            )
        except Exception as exc:  # noqa: BLE001 (the caller keeps what it has)
            logger.warning("level series failed for %s: %s", self.connector_id, exc)
            return None

    async def _composite_pages(
        self,
        prefs: Preferences,
        filters: list[dict[str, Any]],
        paths: dict[str, str],
        interval: str | None,
        time_zone: str | None,
        size: int,
        cap: int,
        *,
        sub_aggs: dict[str, Any] | None = None,
        visit: Callable[[tuple[Any, ...], dict[str, Any]], None] | None = None,
        kql: str | None = None,
    ) -> tuple[int, list[tuple[tuple[Any, ...], int]], bool]:
        """Page one composite aggregation to its end or to ``cap`` combinations:
        ``(exact total, rows, complete)``. ``sub_aggs`` run inside every bucket and
        ``visit(keys, bucket)`` sees each raw bucket (its sub-aggregation results).
        Raises what the search raises, and :class:`IncompleteSearchError` for a page
        answered from part of the data."""
        sources: list[dict[str, Any]] = []
        if interval is not None:
            sources.append({"t": {"date_histogram": self._histogram(prefs.time_field, interval, time_zone)}})
        for logical, path in paths.items():
            sources.append({f"f_{logical}": {"terms": {"field": path, "missing_bucket": True}}})
        rows: list[tuple[tuple[Any, ...], int]] = []
        total: int | None = None
        after: dict[str, Any] | None = None
        complete = True
        while True:
            composite: dict[str, Any] = {"size": size, "sources": copy.deepcopy(sources)}
            if after is not None:
                composite["after"] = after
            pairs_agg: dict[str, Any] = {"composite": composite}
            if sub_aggs:
                pairs_agg["aggs"] = copy.deepcopy(sub_aggs)
            body = {
                "size": 0,
                "track_total_hits": True,
                "query": {"bool": {"filter": copy.deepcopy(filters)}},
                "aggs": {"pairs": pairs_agg},
            }
            # Round 20 (LOGS-D5): every page is announced; the read's one pre-send row rides
            # on the first (the record's ``_announced`` mark).
            resp = await self._send_logs(prefs.data_view_pattern, body, kql)
            if not response_is_complete(resp):
                # One partial page (a failed shard, a timeout) makes the whole set a
                # lower bound: the caller's ``None`` path states a sample instead.
                raise IncompleteSearchError("a composite page answered from part of its data")
            if total is None:
                hits_total = (resp.get("hits") or {}).get("total")
                if isinstance(hits_total, dict):
                    total = int(hits_total.get("value") or 0)
                else:
                    total = int(hits_total or 0)
            pairs = (resp.get("aggregations") or {}).get("pairs") or {}
            buckets = [b for b in pairs.get("buckets") or [] if isinstance(b, dict)]
            for bucket in buckets:
                key = bucket.get("key") or {}
                keys: list[Any] = []
                if interval is not None:
                    t = key.get("t")
                    keys.append(None if t is None else self._bucket_time(t))
                for logical in paths:
                    keys.append(key.get(f"f_{logical}"))
                rows.append((tuple(keys), int(bucket.get("doc_count") or 0)))
                if visit is not None:
                    visit(tuple(keys), bucket)
            after_key = pairs.get("after_key")
            if not buckets or len(buckets) < size or not isinstance(after_key, dict):
                break
            if len(rows) >= cap:
                complete = False
                break
            after = after_key
        return int(total or 0), rows, complete

    def _aggregate_result(
        self,
        resp: dict[str, Any],
        logical_fields: list[str],
        *,
        interval: str | None,
        rendering: QueryRendering,
    ) -> RankedAggregateResult:
        """Parse the aggregation response. A missing aggregation degrades to an empty
        group rather than failing the whole result. Each group's count error bound is
        kept (:class:`RankedAggregateResult`), so a caller can tell an exact top list
        from one a multi-shard read only approximated."""
        hits_total = (resp.get("hits") or {}).get("total")
        if isinstance(hits_total, dict):
            total = int(hits_total.get("value") or 0)
        else:
            total = int(hits_total or 0)
        aggs = resp.get("aggregations") or {}
        groups: dict[str, list[AggregateBucket]] = {}
        other: dict[str, int] = {}
        error_bound: dict[str, int] = {}
        distinct: dict[str, int] = {}
        matrix: dict[str, list[AggregateBucket]] | None = None
        for index, logical in enumerate(logical_fields):
            terms = aggs.get(f"g_{logical}") or {}
            if logical in (MATCHED_AS_FIELD, RECORD_KIND_FIELD):
                # Round 18: a ``filters`` split keyed by label; overlapping buckets, so
                # no remainder and no distinct count (LOGQ SPEC §4). Round 20: the record
                # kind split reads the same way (its buckets do not overlap).
                split = terms.get("buckets") if isinstance(terms.get("buckets"), dict) else {}
                ranked = sorted(
                    ((str(label), b) for label, b in split.items() if isinstance(b, dict)
                     and int(b.get("doc_count") or 0) > 0),
                    key=lambda kv: (-int(kv[1].get("doc_count") or 0), kv[0]),
                )
                groups[logical] = [AggregateBucket(key=label, count=int(b.get("doc_count") or 0))
                                   for label, b in ranked]
                other[logical] = 0
                error_bound[logical] = 0
                if index == 0:
                    matrix = {
                        label: [
                            AggregateBucket(key=self._bucket_time(t.get("key")), count=int(t.get("doc_count") or 0))
                            for t in ((b.get("over_time") or {}).get("buckets") or []) if isinstance(t, dict)
                        ]
                        for label, b in ranked if isinstance(b.get("over_time"), dict)
                    } or None
                continue
            buckets = [b for b in terms.get("buckets") or [] if isinstance(b, dict)]
            groups[logical] = [
                AggregateBucket(key=str(b.get("key")), count=int(b.get("doc_count") or 0))
                for b in buckets
            ]
            card = (aggs.get(f"d_{logical}") or {}).get("value")
            if "sum_other_doc_count" in terms:
                other[logical] = int(terms.get("sum_other_doc_count") or 0)
            elif isinstance(card, (int, float)) and not isinstance(card, bool) and int(card) <= len(buckets):
                # Every distinct value is listed: nothing else exists, whatever the
                # events without the field add to the total (Round 18).
                other[logical] = 0
            else:
                # Backends (and the offline fake) that omit it: the remainder of the
                # exact total. A multi-valued field can make this a lower bound only.
                other[logical] = max(0, total - sum(g.count for g in groups[logical]))
            bound = terms.get("doc_count_error_upper_bound")
            if isinstance(bound, (int, float)) and not isinstance(bound, bool):
                error_bound[logical] = int(bound)
            elif "buckets" in terms and "sum_other_doc_count" not in terms and bound is None:
                # A backend that reports neither figure (the offline fake) answers from
                # one shard with exact counts: the assumption the remainder above makes.
                error_bound[logical] = 0
            if isinstance(card, (int, float)):
                distinct[logical] = int(card)
            if index == 0:
                sub = {
                    str(b.get("key")): [
                        AggregateBucket(key=self._bucket_time(t.get("key")), count=int(t.get("doc_count") or 0))
                        for t in ((b.get("over_time") or {}).get("buckets") or [])
                        if isinstance(t, dict)
                    ]
                    for b in buckets
                    if isinstance(b.get("over_time"), dict)
                }
                matrix = sub or None
        over_time = [
            AggregateBucket(key=self._bucket_time(b.get("key")), count=int(b.get("doc_count") or 0))
            for b in ((aggs.get("over_time") or {}).get("buckets") or [])
            if isinstance(b, dict)
        ]
        return RankedAggregateResult(
            total=total, groups=groups, other=other, distinct=distinct,
            over_time=over_time, interval=interval, matrix=matrix, rendering=rendering,
            error_bound=error_bound,
            first_seen=self._bound_time(aggs.get("first_seen")),
            last_seen=self._bound_time(aggs.get("last_seen")),
        )

    @classmethod
    def _bound_time(cls, agg: Any) -> str | None:
        """A ``min``/``max`` aggregation on the time field as an ISO-8601 UTC string,
        ``None`` when absent or empty (no matching event)."""
        if not isinstance(agg, dict):
            return None
        value = agg.get("value")
        if value is None or isinstance(value, bool):
            return None
        return cls._bucket_time(value)

    # --------------------------------------------------------------------- #
    # Normalisation + helpers
    # --------------------------------------------------------------------- #
    def to_ocsf(self, raw: dict[str, Any], prefs: Preferences) -> OCSFEvent:
        """Map one ES hit (``{_id,_index,_source}``) to a canonical OCSFEvent.

        Delegates to the existing ECS→OCSF mapper, stamping this connector's
        ``source_type`` and ``connector_id`` for provenance.
        """
        prefs = self._effective_prefs(prefs)
        return ecs_to_ocsf(
            raw, prefs, source_type=self.source_type, connector_id=self.connector_id
        )

    async def test_connection(self, prefs: Preferences) -> ConnectionTest:
        """Validate a READ-ONLY, log-scoped key the right way (the legacy one-shot test,
        kept for ``POST /api/connectors/test``; the stepped test is
        :mod:`app.engine.source_test`).

        The authoritative check is a cheap scoped read that COUNTS (``track_total_hits:
        10000``, Round 19 S5): zero matching events is said, never reported as logs
        "ingesting successfully" (S6). Cluster ``monitor`` is read from the READ-ONLY
        client's ``info_logs`` (S7), never from ``ping`` (which used the management key).
        A failure is described by the shared classifier (S9), which never echoes the raw
        error and never names the deployment's environment variable for a source key."""
        prefs = self._effective_prefs(prefs)
        pattern = prefs.data_view_pattern
        quoted = "'" + "".join(ch for ch in str(pattern) if ch.isprintable())[:120] + "'"
        try:
            body = poll_query(prefs, Cursor(), 0, batch_size=1)
            body["track_total_hits"] = 10_000
            resp = await self._es.search_logs(pattern, body)
        except Exception as exc:  # noqa: BLE001
            from ..engine.source_test import classify_error

            kind, sentence = classify_error(exc, source_type=self.source_type.value)
            return ConnectionTest(ok=False, message=sentence,
                                  detail={"data_view": pattern, "error_kind": kind})
        total = resp.get("hits", {}).get("total", {})
        count = total.get("value") if isinstance(total, dict) else (
            total if isinstance(total, int) else None)
        at_least = bool(isinstance(total, dict) and total.get("relation") == "gte") or (count or 0) > 10_000
        n = min(int(count or 0), 10_000) if at_least else int(count or 0)
        cluster_monitor = False
        info = getattr(self._es, "info_logs", None)
        if callable(info):
            try:
                cluster_monitor = (await info()) is not None
            except Exception:  # noqa: BLE001 (a read-only key without monitor: expected)
                cluster_monitor = False
        if n == 0:
            message = f"Read access verified, but {quoted} holds no events."
        else:
            words = "at least 10,000" if at_least else f"{n:,}"
            message = f"Read access verified: {words} events readable in {quoted}."
        return ConnectionTest(ok=True, message=message, mode="full" if cluster_monitor else "read_only",
                              sample_count=count, cluster_monitor=cluster_monitor,
                              detail={"data_view": pattern, "at_least": at_least})

    def _to_result(
        self,
        resp: dict[str, Any],
        prefs: Preferences,
        kql: str,
        time_from: str | None,
        time_to: str | None,
        *,
        fields_searched: list[str] | None = None,
        body: dict[str, Any] | None = None,
        entity: EntityClause | None = None,
    ) -> SearchResult:
        """Wrap a native ES response in a :class:`SearchResult` with provenance.

        ``fields_searched`` records which fields a free-text ``contains`` was matched
        against, so a zero-hit result can be reported as "no match in THESE fields"
        rather than as proof the data is absent. It defaults to empty for every
        caller that ran no free-text filter. Round 18: ``body`` is the request sent
        (the Query DSL an analyst copies) and ``entity`` the compiled entity clause,
        whose searched and skipped fields the rendering names.
        """
        hits = resp.get("hits", {}).get("hits", [])
        total = resp.get("hits", {}).get("total", {})
        total_val = total.get("value", len(hits)) if isinstance(total, dict) else len(hits)
        events = self._tag_events([RawEvent.from_hit(h, prefs) for h in hits], prefs=prefs, read_path=True)
        rendering = QueryRendering(
            query=kql,
            language="kuery",
            data_view=prefs.data_view_pattern,
            time_from=time_from,
            time_to=time_to,
            fields_searched=list(fields_searched or []),
            **_entity_rendering(body, entity),
        )
        return SearchResult(events=events, total=total_val, rendering=rendering, raw=resp)

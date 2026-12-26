"""The Logs explorer engine (Round 19 EVT SPEC 4.3 to 4.7).

Targets, per-source reads, the merge, the signed paging cursor, compact rows, the
volume histogram, field statistics, the field catalog, value suggestions and the
surrounding events of one event. The query is the HUNT-04 filter grammar
(``connectors/filter_grammar.py``); this module resolves what its compile needs (field
capabilities, entity clauses, the index lists of feeds) and reads.

Read-only throughout (#1, #12): a pull source is read on its own scoped read-only client
(``log_rows.open_pull_connector``), its body built from the connector's own filter list
(``ElasticConnector._aggregate_filters``, so the window and the IGNORE carve-outs are the
ones ``search`` applies) plus the compiled clause; a push source's live-tail ring and a
Demo adapter's held events are matched in Python. No index or id condition is ever put in
a ``filters`` aggregation bucket (the in-memory client evaluates buckets without the
document's index); every index or id condition sits in the top-level query. Nothing here
calls a model (#6, #7) or writes anything; every value is untrusted data (#9).
"""

from __future__ import annotations

import asyncio
import base64
import bisect
import contextlib
import hashlib
import hmac
import json
import logging
import math
import time
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from ..connectors import filter_grammar as fg
from ..connectors.entity_fields import (
    LABEL_ORDER,
    LABEL_WORDS,
    RELATED_ONLY_LABEL,
    EntityMatch,
    FieldCap,
    entity_fields_for,
    event_entity_roles,
    exact_value_clause,
    identity_for,
    role_clauses,
    valid_field_path,
)
from ..constants import DEFAULT_SEVERITY_SCALE_MAX
from ..models import make_cursor_event_key
from .log_rows import BUFFER_FILTER_SCAN, log_message, open_pull_connector, source_can_browse
from .record_kind import feed_record_kind, record_kind_of
from .severity_levels import level_of_raw, scale_max_for_source

logger = logging.getLogger("tlsoc.engine.log_explore")

# --------------------------------------------------------------------------- #
# Bounds (EVT SPEC 4.8): module constants, no setting
# --------------------------------------------------------------------------- #
EXPLORE_PAGE_MAX = 200
EXPLORE_ROWS_MAX = 2_000
EXPLORE_WINDOW_MAX_DAYS = 90
TOTAL_TRACK = 10_000
SAMPLE_OVER = 1_000_000
SAMPLE_TARGET = 100_000
SAMPLE_SEED = 1919
INDEX_LIST_TTL_S = 60
PER_VIEWER_READS = 12
PROCESS_READS = 32
RETRY_AFTER_S = 2
CURSOR_MAX_CHARS = 16_000
CURSOR_TTL_S = 86_400
DSL_MAX_BYTES = 32_768
MESSAGE_MAX_CHARS = 512
FIELD_TEXT_MAX_CHARS = 256
CATALOG_MAX_FIELDS = 3_000
CONTEXT_MAX = 100
HISTOGRAM_MAX_BUCKETS = 120
DEFAULT_TIMEOUTS: dict[str, float] = {
    "search": 8.0, "histogram": 10.0, "fields": 10.0, "values": 5.0, "context": 8.0, "catalog": 8.0,
    "parse": 8.0,
}
#: The ECS fields the field sidebar lists first (then each source's mapped fields).
COMMON_FIELDS: tuple[str, ...] = (
    "source.ip", "destination.ip", "destination.port", "user.name", "host.name", "event.action",
    "event.outcome", "event.module", "event.category", "process.name", "url.domain", "dns.question.name",
    "rule.name",
)
#: Histogram intervals, smallest first: ``(name, milliseconds, calendar unit or None)``.
INTERVALS: tuple[tuple[str, int, str | None], ...] = (
    ("1s", 1_000, None), ("2s", 2_000, None), ("5s", 5_000, None), ("10s", 10_000, None),
    ("30s", 30_000, None), ("1m", 60_000, None), ("2m", 120_000, None), ("5m", 300_000, None),
    ("10m", 600_000, None), ("15m", 900_000, None), ("30m", 1_800_000, None), ("1h", 3_600_000, None),
    ("2h", 7_200_000, None), ("3h", 10_800_000, None), ("6h", 21_600_000, None), ("12h", 43_200_000, None),
    ("1d", 86_400_000, "day"), ("1w", 604_800_000, "week"),
)
LEVEL_SERIES: tuple[tuple[str, str], ...] = (
    ("info", "Info"), ("low", "Low"), ("medium", "Medium"), ("high", "High"), ("critical", "Critical"),
)
#: The Kind split (wire value ``role``). Round 20 review CX-6 (R20-D4): records whose feed or
#: source declares no role are their own series, ``undeclared``, never counted as events.
ROLE_SERIES: tuple[tuple[str, str], ...] = (
    ("events", "Events"), ("alerts", "Alerts"), ("undeclared", "Undeclared"),
)
#: A record kind (``engine/record_kind``) to its series key in the Kind split.
_KIND_SERIES: dict[str, str] = {"alert": "alerts", "event": "events", "undeclared": "undeclared"}
REFUSED_SENTENCE = "This source does not allow patterns, so it was not searched with this query."


class ExploreError(Exception):
    """A request the explorer refuses: ``status`` with ``{code, message, ...}``."""

    def __init__(self, status: int, code: str, message: str, **extra: Any) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.extra = extra

    def detail(self) -> dict[str, Any]:
        return {"code": self.code, "message": self.message, **self.extra}


# --------------------------------------------------------------------------- #
# The window
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class Window:
    from_ms: int
    to_ms: int
    now_ms: int

    def as_dict(self) -> dict[str, Any]:
        return {"from_ms": self.from_ms, "to_ms": self.to_ms, "from_iso": iso_ms(self.from_ms),
                "to_iso": iso_ms(self.to_ms), "now_ms": self.now_ms}


def iso_ms(ms: int) -> str:
    """Epoch milliseconds as ISO-8601 UTC with milliseconds (``...T09:30:00.123Z``)."""
    dt = datetime.fromtimestamp(ms / 1000.0, tz=UTC)
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{int(ms) % 1000:03d}Z"


def server_now_ms() -> int:
    return int(time.time() * 1000)


def resolve_window(frm: str, to: str, now_ms: int | None) -> Window:
    """``from`` and ``to`` (date math or ISO-8601) against one clock: the request's
    ``now_ms`` when it is not later than the server's, else the server's."""
    from ..utils import relative_to_millis_strict

    clock = server_now_ms()
    now = clock if now_ms is None or int(now_ms) > clock or int(now_ms) <= 0 else int(now_ms)
    now_dt = datetime.fromtimestamp(now / 1000.0, tz=UTC)
    start = relative_to_millis_strict(frm, now=now_dt)
    end = relative_to_millis_strict(to, now=now_dt)
    if start is None or end is None or start >= end:
        raise ExploreError(400, "logs_window_invalid", "The time range is not valid.")
    if end - start > EXPLORE_WINDOW_MAX_DAYS * 86_400_000:
        raise ExploreError(400, "logs_window_too_wide",
                           "Logs reads at most 90 days at a time. Narrow the time range.")
    return Window(int(start), int(end), now)


def clamp_timeout(value: Any, route: str) -> float:
    try:
        number = float(value) if value is not None else DEFAULT_TIMEOUTS.get(route, 8.0)
    except (TypeError, ValueError):
        number = DEFAULT_TIMEOUTS.get(route, 8.0)
    if not math.isfinite(number):
        number = DEFAULT_TIMEOUTS.get(route, 8.0)
    return max(0.5, min(number, 30.0))


def body_timeout(timeout_s: float) -> str:
    """The body ``timeout``: the read's deadline less half a second, at least 250 ms, so
    a slow shard answers part of its data instead of the whole read timing out."""
    return f"{max(250, int(timeout_s * 1000) - 500)}ms"


# --------------------------------------------------------------------------- #
# Targets
# --------------------------------------------------------------------------- #
@dataclass
class ExploreTarget:
    """One searchable source: native (Elasticsearch family) or ring (matched in Python)."""

    source_id: str
    source_name: str
    mode: str                                   # native | ring
    source_type: str = ""
    scale_max: float = DEFAULT_SEVERITY_SCALE_MAX
    push_role: str | None = None
    ring_relation: str = "gte"                  # a push ring holds only recent events
    opener: Callable[[], Any] | None = None     # native: an async context manager of the connector
    held: Callable[[int | None, int | None], Awaitable[list[Any]]] | None = None   # ring: events in a window
    order: int = 0
    # Round 20 (LOGS-D20): a Demo simulator, whose records are declared by construction.
    simulated: bool = False


def explore_targets(state: Any, named: Sequence[str] = ()) -> list[ExploreTarget]:
    """The sources visible in the active view, as ``GET /api/logs`` lists them. A
    configured source that is turned off joins only when ``named`` holds its id or
    name (a query that requires it with ``@source``, as a source's Events tab sends),
    so the Events tab keeps reading a turned-off source as the Round 18 source logs
    route did."""
    from ..connectors.registry import get_registry

    targets: list[ExploreTarget] = []
    if state.demo_active:
        for row in state.demo_sources_overlay():
            sid = str(row.get("id") or "")
            conn = state.demo_source_connector(sid) if sid else None
            if conn is None:
                continue
            name = str(row.get("display_name") or sid)
            if callable(getattr(conn, "carve_outs_native", None)) and hasattr(conn, "_es"):
                targets.append(ExploreTarget(sid, name, "native", source_type=str(row.get("source_type") or ""),
                                             opener=_static_opener(conn), order=len(targets)))
                continue
            matching = getattr(conn, "search_matching", None)
            if not callable(matching):
                continue
            targets.append(ExploreTarget(
                sid, name, "ring", source_type=str(row.get("source_type") or ""), ring_relation="eq",
                held=_demo_held(conn, state), order=len(targets), simulated=True))
        return targets
    registry = get_registry()
    wanted = {str(n) for n in named}
    wanted_names = {n.casefold() for n in wanted}
    for src in state.prefs.sources:
        asked = src.id in wanted or bool(src.display_name and src.display_name.casefold() in wanted_names)
        if (not src.enabled and not asked) or not source_can_browse(registry, src) \
                or registry.get(src.source_type) is None:
            continue
        name = src.display_name or src.id
        stype = getattr(src.source_type, "value", str(src.source_type))
        if registry.is_receiver(src.source_type):
            from .ingest import _push_source_role

            targets.append(ExploreTarget(
                src.id, name, "ring", source_type=stype, push_role=_push_source_role(src),
                held=_push_held(state, src.id), order=len(targets)))
        elif registry.is_pull(src.source_type):
            targets.append(ExploreTarget(
                src.id, name, "native", source_type=stype, scale_max=scale_max_for_source(src),
                opener=_pull_opener(src, state.es_client_for_source), order=len(targets)))
    return targets


def _static_opener(conn: Any) -> Callable[[], Any]:
    @contextlib.asynccontextmanager
    async def _open() -> AsyncIterator[Any]:
        yield conn

    return _open


def _pull_opener(src: Any, es_client_for_source: Any) -> Callable[[], Any]:
    return lambda: open_pull_connector(src, es_client_for_source)


def _in_window(ev: Any, start: int | None, end: int | None) -> bool:
    ts = int(getattr(ev, "timestamp_millis", 0) or 0)
    return (start is None or ts >= start) and (end is None or ts <= end)


def _push_held(state: Any, source_id: str) -> Callable[[int | None, int | None], Awaitable[list[Any]]]:
    async def _held(start: int | None, end: int | None) -> list[Any]:
        events = state.ingest_service.recent_events_for_source(source_id, BUFFER_FILTER_SCAN)
        return [ev for ev in events if _in_window(ev, start, end)]

    return _held


def _demo_held(conn: Any, state: Any) -> Callable[[int | None, int | None], Awaitable[list[Any]]]:
    """A Demo adapter's held events, through ``search_matching`` (the adapter's only seam
    that sees every event it holds, before its row cap)."""
    from ..connectors.base import StructuredQuery

    async def _held(start: int | None, end: int | None) -> list[Any]:
        kept: list[Any] = []

        def keep(ev: Any) -> bool:
            kept.append(ev)
            return False

        query = StructuredQuery(time_from=iso_ms(start) if start is not None else None,
                                time_to=iso_ms(end) if end is not None else None, size=1)
        await conn.search_matching(state.execution_prefs, query, keep)
        return kept

    return _held


# --------------------------------------------------------------------------- #
# Ring capabilities (a ring has no mapping; types are inferred from held values)
# --------------------------------------------------------------------------- #
_INFERRED_TYPE = {"number_int": "long", "number_float": "double", "boolean": "boolean", "ip": "ip",
                  "keyword": "keyword"}


def _flatten(src: Any, prefix: str = "") -> list[tuple[str, Any]]:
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


def _type_of(path: str, value: Any) -> str:
    family = fg.infer_family(value, path)
    if family == "number":
        return "long" if isinstance(value, int) else "double"
    return {"boolean": "boolean", "ip": "ip"}.get(family, "keyword")


def ring_caps(events: Sequence[Any]) -> dict[str, FieldCap] | None:
    """Field capabilities inferred from held events (``None`` when there are none)."""
    if not events:
        return None
    types: dict[str, set[str]] = {}
    for ev in events:
        for path, value in _flatten(getattr(ev, "source", None) or {}):
            if not valid_field_path(path):
                continue
            types.setdefault(path, set()).add(_type_of(path, value))
    return {path: FieldCap(frozenset(kinds)) for path, kinds in types.items()}


# --------------------------------------------------------------------------- #
# Preparing a request: capabilities, validation and compile per source
# --------------------------------------------------------------------------- #
#: (source id, data view, client identity) -> (monotonic fetch time, wall clock ms, indices).
_INDEX_LISTS: dict[tuple[str, str, str], tuple[float, int, list[str]]] = {}


@dataclass
class Prepared:
    """One target ready to read: its connector (native) or held events (ring), its
    effective preferences, capabilities, compile context and compiled query."""

    target: ExploreTarget
    conn: Any = None
    prefs: Any = None
    caps: Mapping[str, FieldCap] | None = None
    feeds: list[Any] = field(default_factory=list)
    ctx: fg.CompileContext | None = None
    compiled: fg.Compiled | None = None
    events: list[Any] | None = None             # ring: matched events in the window
    held_all: list[Any] | None = None           # ring: every held event in the window
    error: str | None = None                    # preparation failed (the source is reported, not read)
    took_ms: int = 0

    @property
    def skipped(self) -> bool:
        return self.compiled is not None and self.compiled.matches_nothing

    @property
    def feed_labels(self) -> dict[str, str]:
        return {f.id: str(getattr(f, "label", "") or f.id) for f in self.feeds}


@dataclass
class Request:
    """Everything a data route resolved: the parse, the window, every prepared source."""

    parsed: fg.ParsedQuery
    window: Window
    prepared: list[Prepared]
    issues: list[fg.Issue]
    timeout_s: float
    entity: EntityMatch | None = None

    @property
    def warnings(self) -> list[fg.Issue]:
        return [i for i in self.issues if i.severity == "warning"]

    def query_parse(self) -> dict[str, Any]:
        out = self.parsed.as_dict()
        out["issues"] = [i.as_dict() for i in self.issues]
        out["ok"] = not any(i.severity == "error" for i in self.issues)
        return out


def _feed_info(conn: Any) -> list[Any]:
    reader = getattr(conn, "_index_patterns", None)
    if not callable(reader):
        return []
    try:
        return [f for f in reader() if getattr(f.role, "value", str(f.role)) != "ignore"]
    except Exception:  # noqa: BLE001
        return []


async def _index_list(conn: Any, prefs: Any, source_id: str, *, force: bool = False) -> list[str]:
    """The concrete indices of a source's data view (``_field_caps`` ``indices``),
    cached for :data:`INDEX_LIST_TTL_S` seconds. ``force`` (Round 20, LOGS-D27) reads the
    list again whatever the cache holds."""
    indices, _fetched = await _index_list_timed(conn, prefs, source_id, force=force)
    return list(indices or [])


def _index_list_key(conn: Any, prefs: Any, source_id: str) -> tuple[str, str, str]:
    identity = getattr(conn, "_client_identity", None)
    return (source_id, str(prefs.data_view_pattern), identity() if callable(identity) else "")


def _held_index_list(key: tuple[str, str, str]) -> tuple[float, int, list[str]] | None:
    """The cached list for ``key`` while it is inside :data:`INDEX_LIST_TTL_S`, else ``None``."""
    held = _INDEX_LISTS.get(key)
    if held is not None and time.monotonic() - held[0] < INDEX_LIST_TTL_S:
        return held
    return None


async def _index_list_timed(conn: Any, prefs: Any, source_id: str, *,
                            force: bool = False) -> tuple[list[str] | None, int]:
    """:func:`_index_list` with the wall clock (epoch ms) the list was fetched at. ``None``
    when the client cannot list indices."""
    key = _index_list_key(conn, prefs, source_id)
    held = None if force else _held_index_list(key)
    if held is not None:
        return list(held[2]), held[1]
    read = getattr(conn._es, "field_caps_logs", None)
    if not callable(read):
        return None, 0
    fetched_ms = int(time.time() * 1000)
    resp = await read(prefs.data_view_pattern, [prefs.time_field])
    indices = [str(i) for i in (resp or {}).get("indices") or [] if isinstance(i, str)]
    if len(_INDEX_LISTS) > 256:
        _INDEX_LISTS.clear()
    _INDEX_LISTS[key] = (time.monotonic(), fetched_ms, indices)
    return indices, fetched_ms


async def index_list_with_time(conn: Any, prefs: Any, source_id: str, *,
                               fresh_after_ms: int | None = None) -> tuple[list[str] | None, int]:
    """Round 20 (LOGS-D27): the cached index list, read again (one ``_field_caps`` metadata call,
    not a log read) when it was fetched before ``fresh_after_ms`` (a read window's end, capped at
    now by the caller), so an index created after a rollover is not missed. Returns the list
    (``None`` when it cannot be listed) and the wall clock it was fetched at.

    Round 21 (I24): a cached list answers only when it was fetched in a later millisecond
    than ``fresh_after_ms``. In the same millisecond the cache cannot tell whether the list
    was read before the window ended, so it is read again rather than missing an index created
    in between. A list this call reads answers at once: the caller took the window's end,
    capped at now, before the call."""
    held = _held_index_list(_index_list_key(conn, prefs, source_id))
    if held is not None and (fresh_after_ms is None or held[1] > int(fresh_after_ms)):
        return list(held[2]), held[1]
    return await _index_list_timed(conn, prefs, source_id, force=True)


def clear_index_lists() -> None:
    _INDEX_LISTS.clear()


async def _role_feed_indices(conn: Any, prefs: Any, source_id: str, *,
                             fresh_after_ms: int | None = None) -> tuple[dict[str, list[str]],
                                                                       dict[str, list[str]]]:
    """A source's indices filed by role and by feed. ``fresh_after_ms`` (Round 21, FIX-D10:
    the window's end when ``@rule`` needs the feed rule scopes) reads the list again when it
    was fetched before then, the record kind filter's rule (LOGS-D27)."""
    if fresh_after_ms is None:
        indices = await _index_list(conn, prefs, source_id)
    else:
        listed, _fetched = await index_list_with_time(conn, prefs, source_id, fresh_after_ms=fresh_after_ms)
        indices = list(listed or [])
    roles: dict[str, list[str]] = {"events": [], "alerts": []}
    feeds: dict[str, list[str]] = {}
    # Round 20 (LOGS-D26): a data stream's backing index is filed by its stream's feed.
    feed_of = getattr(conn, "_feed_for_read_index", None) or conn._feed_for_index
    for index in indices:
        feed = feed_of(index)
        if feed is None:
            roles["events"].append(index)
            continue
        role = getattr(feed.role, "value", str(feed.role))
        if role == "ignore":
            continue
        roles.setdefault(role, []).append(index)
        feeds.setdefault(feed.id, []).append(index)
    return roles, feeds


async def _kind_series_indices(conn: Any, prefs: Any, source_id: str) -> dict[str, list[str]]:
    """Round 20 review CX-6: a source's indices filed by the Kind split's series, by the same
    rule as each row's ``record_kind`` (:func:`record_kind.feed_record_kind`): an index no feed
    covers, or whose feed names no role, is ``undeclared``; an ``ignore`` feed is left out."""
    indices = await _index_list(conn, prefs, source_id)
    out: dict[str, list[str]] = {key: [] for key, _label in ROLE_SERIES}
    feed_of = getattr(conn, "_feed_for_read_index", None) or conn._feed_for_index
    for index in indices:
        feed = feed_of(index)
        if feed is None:
            out["undeclared"].append(index)
            continue
        try:
            kind = feed_record_kind(feed)
        except ValueError:
            continue
        out[_KIND_SERIES[kind]].append(index)
    return out


async def _prepare_native(p: Prepared, base_prefs: Any, parsed: fg.ParsedQuery, window: Window,
                          *, need_indices: bool) -> None:
    conn = p.conn
    eff = conn._effective_prefs(base_prefs)
    p.prefs = eff
    p.feeds = _feed_info(conn)
    p.caps = await conn.field_capabilities(base_prefs, None)
    role_indices = feed_indices = None
    # Round 21 (FIX-D10): ``@rule`` also matches a feed's own rule fields on its own indices,
    # built from the same index list ``@role`` and ``@feed`` read (no second read).
    overrides = getattr(conn, "_rule_override_feeds", None)
    want_scopes = bool(fg.names_virtual(parsed.ast, "@rule") and callable(overrides) and overrides(eff))
    fresh = min(window.to_ms, window.now_ms) if want_scopes else None
    rule_scopes: tuple[Any, ...] = ()
    if need_indices and p.feeds:
        role_indices, feed_indices = await _role_feed_indices(
            conn, eff, p.target.source_id, fresh_after_ms=fresh)
        if want_scopes:
            rule_scopes = conn.rule_scopes_from(eff, feed_indices)
    elif want_scopes:
        try:
            _roles, scope_indices = await _role_feed_indices(
                conn, eff, p.target.source_id, fresh_after_ms=fresh)
            rule_scopes = conn.rule_scopes_from(eff, scope_indices)
        except Exception as exc:  # noqa: BLE001 (fail-open: @rule matches as before)
            from . import fail_open

            fail_open.note("rule_scope_read")
            logger.info("rule filter index list for %s failed (%s)", p.target.source_id, type(exc).__name__)
    entities: dict[EntityMatch, Any] = {}
    for match in fg.entity_matches(parsed.ast):
        entities[match] = await conn.compile_entity(eff, match)
    p.ctx = fg.CompileContext(
        source_id=p.target.source_id, source_name=p.target.source_name, caps=p.caps, prefs=eff,
        scale_max=p.target.scale_max, role_indices=role_indices, feed_indices=feed_indices,
        entities=entities, free_text_fields=list(eff.free_text_search_fields()), now_ms=window.now_ms,
        has_feeds=bool(p.feeds), feed_roles={f.id: getattr(f.role, "value", str(f.role)) for f in p.feeds},
        rule_scopes=tuple(rule_scopes),
    )


async def _prepare_ring(p: Prepared, base_prefs: Any, window: Window | None) -> None:
    p.prefs = base_prefs
    held = await p.target.held(window.from_ms if window else None, window.to_ms if window else None)
    p.held_all = list(held)
    p.caps = ring_caps(p.held_all)
    p.ctx = fg.CompileContext(
        source_id=p.target.source_id, source_name=p.target.source_name, caps=p.caps, prefs=base_prefs,
        scale_max=p.target.scale_max, push_role=p.target.push_role,
        free_text_fields=list(base_prefs.free_text_search_fields()), now_ms=window.now_ms if window else 0,
        python_eval=True,
    )


def source_infos(prepared: Sequence[Prepared]) -> list[fg.SourceInfo]:
    out: list[fg.SourceInfo] = []
    for p in prepared:
        out.append(fg.SourceInfo(
            p.target.source_id, p.target.source_name, p.caps, p.target.mode, bool(p.feeds),
            {f.id: getattr(f.role, "value", str(f.role)) for f in p.feeds},
        ))
    return out


async def prepare(
    state: Any, stack: contextlib.AsyncExitStack, *, q: str, window: Window, timeout_s: float,
    targets: list[ExploreTarget] | None = None, need_indices: bool = False, compile_query: bool = True,
) -> Request:
    """Parse ``q``, open every target, read what the compile needs, validate the query
    against every source and compile it per source. Raises :class:`ExploreError` for a
    query with an error (400 ``logs_query_invalid``, before any event is read) or when
    no source can be searched (503 ``logs_no_sources``)."""
    parsed = fg.parse(q)
    if not parsed.ok:
        raise ExploreError(400, "logs_query_invalid", "The query has a problem. See the marked part.",
                           issues=[i.as_dict() for i in parsed.issues])
    targets = explore_targets(state, fg.named_sources(parsed.ast)) if targets is None else targets
    if not targets:
        raise ExploreError(503, "logs_no_sources", "No source can be searched yet. Add a source in Sources.")
    prepared = await open_all(state, stack, parsed, window=window, timeout_s=timeout_s, targets=targets,
                              need_indices=need_indices)
    issues = list(parsed.issues) + fg.check_query(parsed, source_infos(prepared), now_ms=window.now_ms)
    errors = [i for i in issues if i.severity == "error"]
    if errors:
        raise ExploreError(400, "logs_query_invalid", "The query has a problem. See the marked part.",
                           issues=[i.as_dict() for i in issues])
    request = Request(parsed, window, prepared, issues, timeout_s, fg.entity_match_of(parsed))
    if compile_query:
        compile_all(request)
    request.issues = python_match_read(request.issues, prepared, parsed)
    return request


def python_match_read(issues: list[fg.Issue], prepared: Sequence[Prepared], parsed: fg.ParsedQuery) -> list[fg.Issue]:
    """The ``python_match`` note names only the ring sources the query actually reads:
    one the query skips (it names other sources, lacks a field, has no alerts feed) or
    that failed to open is not "searched in Agentic SOC". No such source, no note."""
    if not any(i.code == "python_match" for i in issues):
        return issues
    read: list[Prepared] = []
    for p in prepared:
        if p.target.mode != "ring" or p.error is not None or p.ctx is None:
            continue
        compiled = p.compiled if p.compiled is not None else fg.compile_dsl(parsed.ast, p.ctx)
        if not compiled.matches_nothing:
            read.append(p)
    out = [i for i in issues if i.code != "python_match"]
    if read:
        out.append(fg.make_issue("python_match", 0, 0, names=fg.names_text([p.target.source_name for p in read]),
                                 source_ids=[p.target.source_id for p in read]))
    return out


async def open_all(
    state: Any, stack: contextlib.AsyncExitStack, parsed: fg.ParsedQuery, *, window: Window, timeout_s: float,
    targets: list[ExploreTarget], need_indices: bool = False,
) -> list[Prepared]:
    """Open every target and read what validation and the compile need (each source
    degrades alone: a failure or a timeout is recorded on it, never raised)."""
    base_prefs = state.execution_prefs
    need_indices = need_indices or fg.names_virtual(parsed.ast, "@role") or fg.names_virtual(parsed.ast, "@feed")
    prepared = [Prepared(t) for t in targets]

    async def _one(p: Prepared) -> None:
        started = time.monotonic()
        try:
            if p.target.mode == "native":
                p.conn = await stack.enter_async_context(p.target.opener())  # type: ignore[misc]
                await asyncio.wait_for(_prepare_native(p, base_prefs, parsed, window, need_indices=need_indices),
                                       timeout=timeout_s)
            else:
                await asyncio.wait_for(_prepare_ring(p, base_prefs, window), timeout=timeout_s)
        except TimeoutError:
            p.error = "timeout"
        except Exception as exc:  # noqa: BLE001 (one source degrades alone, #11)
            logger.info("log explorer: preparing %s failed: %s", p.target.source_id, type(exc).__name__)
            p.error = "error"
        p.took_ms = int((time.monotonic() - started) * 1000)

    await asyncio.gather(*(_one(p) for p in prepared))
    return prepared


def compile_all(request: Request) -> None:
    """Compile the query for every prepared source; a native body over
    :data:`filter_grammar.MAX_COMPILED_CLAUSES` leaf clauses refuses the whole query."""
    too_complex: list[Prepared] = []
    for p in request.prepared:
        if p.error is not None or p.ctx is None:
            continue
        p.compiled = fg.compile_dsl(request.parsed.ast, p.ctx)
        if p.target.mode == "native" and p.compiled.clause_count > fg.MAX_COMPILED_CLAUSES:
            too_complex.append(p)
        if p.target.mode == "ring" and not p.compiled.matches_nothing:
            p.events = [ev for ev in (p.held_all or []) if fg.evaluate(request.parsed.ast, p.ctx, ev)]
    if too_complex:
        issue = fg.make_issue("too_complex", 0, request.parsed.to_utf16(len(request.parsed.q)),
                              names=fg.names_text([p.target.source_name for p in too_complex]),
                              source_ids=[p.target.source_id for p in too_complex])
        raise ExploreError(400, "logs_query_invalid", "The query has a problem. See the marked part.",
                           issues=[*[i.as_dict() for i in request.issues], issue.as_dict()])


async def open_target(state: Any, stack: contextlib.AsyncExitStack, target: ExploreTarget,
                      timeout_s: float) -> Prepared:
    """One target opened without a query (surrounding events): its connector, effective
    preferences and feeds (native) or every event it holds (ring)."""
    p = Prepared(target)
    base_prefs = state.execution_prefs
    if target.mode == "native":
        p.conn = await stack.enter_async_context(target.opener())  # type: ignore[misc]
        p.prefs = p.conn._effective_prefs(base_prefs)
        p.feeds = _feed_info(p.conn)
    else:
        p.prefs = base_prefs
        p.held_all = list(await asyncio.wait_for(target.held(None, None), timeout=timeout_s))  # type: ignore[misc]
    return p


# --------------------------------------------------------------------------- #
# Source status
# --------------------------------------------------------------------------- #
def _issues_for(request: Request, source_id: str) -> list[dict[str, Any]]:
    return [i.as_dict() for i in request.warnings if source_id in i.source_ids]


def base_status(request: Request, p: Prepared) -> dict[str, Any]:
    status: dict[str, Any] = {
        "source_id": p.target.source_id, "source_name": p.target.source_name, "ok": True, "error": None,
        "mode": p.target.mode, "has_feeds": bool(p.feeds), "skipped": False, "skipped_reason": None,
        "left_out_after": None, "returned": 0, "total": None, "scale_max": float(p.target.scale_max),
        "took_ms": p.took_ms, "warnings": _issues_for(request, p.target.source_id), "kql": None, "dsl": None,
    }
    if p.error is not None:
        status.update(ok=False, error=p.error if p.error in ("timeout", "refused") else "error")
    elif p.skipped:
        status.update(skipped=True, skipped_reason=p.compiled.skipped_reason)  # type: ignore[union-attr]
    elif p.target.mode == "native" and p.compiled is not None:
        status["kql"] = p.compiled.kql
    return status


def _classify(exc: BaseException) -> str:
    from ..connectors.elastic import _http_status

    if isinstance(exc, asyncio.TimeoutError):
        return "timeout"
    if isinstance(exc, Exception) and _http_status(exc) == 400 and "allow_expensive_queries" in str(exc):
        return "refused"
    return "error"


def _dsl_or_none(body: dict[str, Any]) -> dict[str, Any] | None:
    try:
        size = len(json.dumps(body, default=str))
    except (TypeError, ValueError):
        return None
    return body if size <= DSL_MAX_BYTES else None


# --------------------------------------------------------------------------- #
# Compact rows (EVT SPEC 4.3)
# --------------------------------------------------------------------------- #
def _scalars(raw: Any) -> list[Any]:
    if raw is None:
        return []
    items = raw if isinstance(raw, (list, tuple)) else [raw]
    return [v for v in items if v is not None and not isinstance(v, (dict, list, tuple))]


def _dotted(doc: Any, path: str) -> Any:
    return fg._dotted(doc if isinstance(doc, Mapping) else {}, path)


def _first_text(doc: Any, path: str) -> str | None:
    values = _scalars(_dotted(doc, path))
    return str(values[0]) if values else None


def _cut(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[:limit]


def compact_row(
    ev: Any, *, source_id: str, source_name: str, scale_max: float, columns: Sequence[str] = (),
    match: EntityMatch | None = None, entity_fields: Any = None, feed_labels: Mapping[str, str] | None = None,
    native: bool = True, rule_field: str | None = None, simulated: bool = False,
) -> dict[str, Any]:
    """The explorer row of one event, made after every filter ran (never with ``_raw``).
    Absent values are left out rather than written as null.

    ``rule_kind`` says where ``rule`` came from: ``name`` (the event's own rule name),
    ``module`` (a native source whose rule field is the default ``event.module``, so the
    value names the module that logged the event, not a detection rule) or ``field``
    (the source's own rule field). The Console draws a ``module`` value on an events
    row as no rule.

    ``rule_id`` (review DEMO-8) is the rule identity cases and the rule sheet count by
    (``RawEvent.rule``: the suite rule it matched, else the rule field), present when
    ``rule`` shows the event's own rule name and the identity differs and is not the
    module: the Console shows the name and opens the rule sheet on the identity."""
    doc = getattr(ev, "source", None) or {}
    ts_ms = int(getattr(ev, "timestamp_millis", 0) or 0)
    row: dict[str, Any] = {"id": str(ev.id)}
    index = getattr(ev, "index", "") or ""
    if native and index:
        row["index"] = index
    row["ts"] = datetime.fromtimestamp(ts_ms / 1000.0, tz=UTC).isoformat() if ts_ms else ""
    row["ts_ms"] = ts_ms
    row["source_id"], row["source_name"] = source_id, source_name
    row["role"] = getattr(ev, "index_role", None) or "events"
    # Round 20 (LOGS SPEC 4.8): the record's kind from its feed's declared role (``role`` reads
    # ``events`` for an undeclared record; this does not).
    row["record_kind"] = record_kind_of(ev, simulated=simulated)
    feed_id = getattr(ev, "feed_id", None) or ""
    row["feed_id"] = feed_id
    if feed_id and feed_labels and feed_id in feed_labels:
        row["feed_label"] = feed_labels[feed_id]
    severity = getattr(ev, "severity", None)
    row["level"] = level_of_raw(severity, scale_max)
    if severity is not None:
        row["severity"] = severity
    # The rule name first (a detection's own name), else the rule field's value.
    rule_name = getattr(ev, "rule_name", None)
    for key, value in (("rule", rule_name or getattr(ev, "rule", None)),
                       ("source_ip", getattr(ev, "ip", None)), ("dest_ip", _first_text(doc, "destination.ip"))):
        if value not in (None, ""):
            row[key] = str(value)
    if "rule" in row:
        row["rule_kind"] = ("name" if rule_name not in (None, "")
                            else "module" if native and rule_field == DEFAULT_RULE_FIELD else "field")
    identity = getattr(ev, "rule", None)
    if row.get("rule_kind") == "name" and identity not in (None, "") and str(identity) != row["rule"]:
        module = native and rule_field == DEFAULT_RULE_FIELD and str(identity) in {
            str(v) for v in _scalars(_dotted(doc, DEFAULT_RULE_FIELD))}
        if not module:
            row["rule_id"] = str(identity)
    port = _scalars(_dotted(doc, "destination.port"))
    if port:
        row["dest_port"] = port[0] if isinstance(port[0], (int, float)) else str(port[0])
    for key, value in (("user", getattr(ev, "user", None)), ("host", getattr(ev, "host", None)),
                       ("action", _first_text(doc, "event.action")),
                       ("outcome", _first_text(doc, "event.outcome"))):
        if value not in (None, ""):
            row[key] = str(value)
    message = log_message(doc)
    if message:
        row["message"] = _cut(message, MESSAGE_MAX_CHARS)
    if match is not None:
        identity = identity_for(match.kind, getattr(ev, "ip", None), getattr(ev, "user", None),
                                getattr(ev, "host", None))
        fields = entity_fields if entity_fields is not None else entity_fields_for(
            match.kind, role=match.role, python=True)
        labels = event_entity_roles(doc, match, fields, identity)
        if labels:
            if labels == ["related"]:
                labels = [RELATED_ONLY_LABEL]
            row["matched_as"] = [LABEL_WORDS.get(label, label) for label in labels]
    if columns:
        out: dict[str, str] = {}
        for path in columns:
            values = _scalars(_dotted(doc, path))
            if values:
                out[path] = _cut(", ".join(str(v) for v in values), FIELD_TEXT_MAX_CHARS)
        if out:
            row["fields"] = out
    return row


#: The rule field a source reads when its mapping names none (``Preferences.rule_field``).
DEFAULT_RULE_FIELD = "event.module"


def _rule_field(p: Prepared) -> str | None:
    value = getattr(p.prefs, "rule_field", None)
    return value if isinstance(value, str) else None


def source_includes(prefs: Any, columns: Sequence[str], match: EntityMatch | None, conn: Any) -> list[str]:
    """The ``_source`` paths a native rows read asks for (EVT SPEC 4.3)."""
    paths: list[str] = []
    for name in ("time_field", "source_ip_field", "user_field", "host_field", "rule_field", "rule_name_field",
                 "severity_field", "message_field"):
        value = getattr(prefs, name, None)
        if isinstance(value, str) and value:
            paths.append(value)
    paths += list(fg.MESSAGE_FIELDS)
    paths += ["destination.ip", "destination.port", "event.action", "event.outcome"]
    paths += [c for c in columns if valid_field_path(c)]
    for rd in getattr(prefs, "rule_catalog", None) or []:
        match_spec = getattr(rd, "match", None)
        path = getattr(match_spec, "field", None)
        if isinstance(path, str) and valid_field_path(path):
            paths.append(path)
    if match is not None:
        try:
            fields = conn.entity_fields(prefs, match.kind, match.role, python=True)
        except Exception:  # noqa: BLE001
            fields = entity_fields_for(match.kind, prefs=prefs, role=match.role, python=True)
        paths += [f.path for f in fields]
    return list(dict.fromkeys(paths))


def _entity_fields_for_row(p: Prepared, match: EntityMatch | None) -> Any:
    if match is None:
        return None
    if p.conn is not None and callable(getattr(p.conn, "entity_fields", None)):
        try:
            return p.conn.entity_fields(p.prefs, match.kind, match.role, python=True)
        except Exception:  # noqa: BLE001
            return None
    return entity_fields_for(match.kind, prefs=p.prefs, role=match.role, python=True)


# --------------------------------------------------------------------------- #
# The cursor (EVT SPEC 4.6)
# --------------------------------------------------------------------------- #
@dataclass
class Position:
    b: int | None = None          # the last contributed row's ts_ms
    k: list[str] = field(default_factory=list)   # keys contributed at b
    x: bool = False               # keys overflowed: the next read skips b
    d: bool = False               # done (exhausted or left out)
    o: int | None = None          # left the paging after this row number
    e: str | None = None          # why it left (timeout, error, refused)

    def as_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {"b": self.b, "k": list(self.k), "x": self.x, "d": self.d}
        if self.o is not None:
            out["o"] = self.o
        if self.e is not None:
            out["e"] = self.e
        return out

    @classmethod
    def from_dict(cls, raw: Any) -> Position:
        if not isinstance(raw, dict):
            raise ValueError("position")
        b = raw.get("b")
        return cls(b=int(b) if b is not None else None, k=[str(k) for k in raw.get("k") or []][:5_000],
                   x=bool(raw.get("x")), d=bool(raw.get("d")),
                   o=int(raw["o"]) if raw.get("o") is not None else None,
                   e=str(raw["e"]) if raw.get("e") is not None else None)


def _cursor_key(signing_key: bytes) -> bytes:
    return hashlib.sha256(b"agentic-soc:logs-explore-cursor:v1\x00" + bytes(signing_key)).digest()


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def encode_cursor(payload: dict[str, Any], signing_key: bytes) -> str:
    body = _b64(json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8"))
    sig = _b64(hmac.new(_cursor_key(signing_key), body.encode("ascii"), hashlib.sha256).digest())
    return f"{body}.{sig}"


def decode_cursor(cursor: str, signing_key: bytes, *, now_s: float | None = None) -> dict[str, Any]:
    """The cursor's payload; :class:`ExploreError` ``logs_cursor_invalid`` with
    ``reason`` ``expired`` (older than a day) or ``mismatch`` (anything else)."""
    mismatch = ExploreError(400, "logs_cursor_invalid", "This page cannot continue. Search again.",
                            reason="mismatch")
    try:
        body, sig = cursor.split(".", 1)
        expected = _b64(hmac.new(_cursor_key(signing_key), body.encode("ascii"), hashlib.sha256).digest())
        if not hmac.compare_digest(expected, sig):
            raise mismatch
        payload = json.loads(_unb64(body))
    except ExploreError:
        raise
    except Exception:  # noqa: BLE001
        raise mismatch from None
    if not isinstance(payload, dict) or payload.get("v") != 1:
        raise mismatch
    now = time.time() if now_s is None else now_s
    if now - float(payload.get("iat") or 0) > CURSOR_TTL_S:
        raise ExploreError(400, "logs_cursor_invalid", "This page is older than a day. Search again.",
                           reason="expired")
    return payload


# --------------------------------------------------------------------------- #
# Rows: one source's read
# --------------------------------------------------------------------------- #
def _exclusion(keys: Sequence[str]) -> list[dict[str, Any]]:
    """``NOT`` any of these index-qualified keys, grouped per index as ``fetch_by_keys``
    groups them (a ``term`` on ``_index`` beside ``ids``), in the top-level query."""
    from ..models import split_cursor_event_key

    by_index: dict[str, list[str]] = {}
    bare: list[str] = []
    for key in keys:
        index, event_id = split_cursor_event_key(key)
        if index:
            by_index.setdefault(index, []).append(event_id)
        else:
            bare.append(event_id)
    clauses: list[dict[str, Any]] = [
        {"bool": {"filter": [{"term": {"_index": index}}, {"ids": {"values": ids}}]}}
        for index, ids in by_index.items()
    ]
    if bare:
        clauses.append({"ids": {"values": bare}})
    return clauses


def _time_bounds(window: Window, position: Position | None, sort: str) -> tuple[int, int, dict[str, Any] | None]:
    """The read's window and the paging clause past ``position``."""
    if position is None or position.b is None:
        return window.from_ms, window.to_ms, None
    b = int(position.b)
    if sort == "desc":
        bound = {"lt": b} if position.x else {"lt": b + 1}
    else:
        bound = {"gte": b + 1} if position.x else {"gte": b}
    return window.from_ms, window.to_ms, bound


def native_filters(p: Prepared, start_ms: int, end_ms: int, *, extra: Sequence[dict[str, Any]] = ()) -> list[
        dict[str, Any]]:
    """The connector's own filter list for the window (time and carve-outs, as ``search``
    builds it) plus the compiled clause."""
    from ..connectors.elastic import LogFilterQuery

    lfq = LogFilterQuery(time_from=iso_ms(start_ms), time_to=iso_ms(end_ms))
    filters, _kql, _f, _t = p.conn._aggregate_filters(p.prefs, lfq)
    if p.compiled is not None and p.compiled.clause is not None:
        filters.append(p.compiled.clause)
    filters.extend(extra)
    return filters


@dataclass
class SourceRead:
    events: list[Any]
    total: int | None
    relation: str
    asked: int
    body: dict[str, Any] | None = None
    complete: bool = True


async def read_rows(
    p: Prepared, request: Request, *, sort: str, size: int, position: Position | None,
    columns: Sequence[str], start_ms: int | None = None,
) -> SourceRead:
    window = request.window
    lo, hi, bound = _time_bounds(window, position, sort)
    if start_ms is not None:
        lo = max(lo, start_ms)
    keys = list(position.k) if position is not None and not position.x else []
    if p.target.mode == "ring":
        events = [ev for ev in (p.events or []) if lo <= int(ev.timestamp_millis or 0) <= hi]
        if bound is not None:
            op, b = next(iter(bound.items()))
            events = [ev for ev in events if (int(ev.timestamp_millis or 0) < b if op == "lt"
                                              else int(ev.timestamp_millis or 0) >= b)]
        if keys:
            excluded = set(keys)
            events = [ev for ev in events if ev.event_key() not in excluded]
        events.sort(key=lambda ev: (int(ev.timestamp_millis or 0), str(ev.index), str(ev.id)),
                    reverse=(sort == "desc"))
        total = len(events)
        return SourceRead(events[:size], total, "eq" if p.target.ring_relation == "eq" else "gte", size)
    from ..connectors.elastic import response_is_complete

    extra: list[dict[str, Any]] = []
    if bound is not None:
        extra.append({"range": {p.prefs.time_field: {**bound, "format": "epoch_millis"}}})
    body: dict[str, Any] = {
        "size": size,
        "sort": [{p.prefs.time_field: {"order": sort}}],
        "query": {"bool": {"filter": native_filters(p, lo, hi, extra=extra)}},
        "_source": {"includes": source_includes(p.prefs, columns, request.entity, p.conn)},
        "track_total_hits": TOTAL_TRACK,
        "timeout": body_timeout(request.timeout_s),
    }
    if keys:
        body["query"]["bool"]["must_not"] = _exclusion(keys)
    resp = await p.conn._es.search_logs(p.prefs.data_view_pattern, body)
    result = p.conn._to_result(resp, p.prefs, p.compiled.kql if p.compiled else "*", iso_ms(lo), iso_ms(hi))
    hits_total = ((resp or {}).get("hits") or {}).get("total")
    if isinstance(hits_total, dict):
        total = int(hits_total.get("value") or 0)
        relation = "gte" if str(hits_total.get("relation") or "eq") == "gte" else "eq"
    else:
        total, relation = int(hits_total or len(result.events)), "eq"
    complete = response_is_complete(resp)
    if not complete:
        relation = "gte"
    return SourceRead(list(result.events), total, relation, size, body, complete)


def _guarded(coro: Awaitable[Any], timeout_s: float, p: Prepared | None = None) -> Awaitable[Any]:
    """``coro`` under the read deadline; with ``p``, its time is added to the source's
    ``took_ms`` whether it answers or fails."""
    if p is None:
        return asyncio.wait_for(coro, timeout=timeout_s)

    async def _timed() -> Any:
        started = time.monotonic()
        try:
            return await asyncio.wait_for(coro, timeout=timeout_s)
        finally:
            p.took_ms += int((time.monotonic() - started) * 1000)

    return _timed()


async def search(
    request: Request, *, sort: str, size: int, columns: Sequence[str], cursor: dict[str, Any] | None,
    since_ms: int | None, cursor_base: dict[str, Any], signing_key: bytes,
) -> dict[str, Any]:
    """One page of merged rows (``LogExploreResult``)."""
    size = max(1, min(int(size or EXPLORE_PAGE_MAX), EXPLORE_PAGE_MAX))
    positions: dict[str, Position] = {}
    shown = 0
    carried_total: tuple[int, str] | None = None
    if cursor is not None:
        positions = {sid: Position.from_dict(raw) for sid, raw in (cursor.get("p") or {}).items()}
        shown = int(cursor.get("n") or 0)
        carried_total = (int(cursor.get("t") or 0), str(cursor.get("tr") or "eq"))
    live = since_ms is not None
    remaining = EXPLORE_ROWS_MAX - shown
    statuses: dict[str, dict[str, Any]] = {}
    reads: list[tuple[Prepared, Awaitable[SourceRead]]] = []
    in_run = set(cursor.get("src") or []) if cursor is not None else None
    for p in request.prepared:
        sid = p.target.source_id
        status = base_status(request, p)
        statuses[sid] = status
        pos = positions.get(sid)
        if in_run is not None and sid not in in_run:
            status.update(skipped=True, skipped_reason="This source was added after this search started.")
            continue
        if pos is not None and pos.e is not None:
            status.update(ok=False, error=pos.e if pos.e in ("timeout", "refused") else "error")
            if pos.o:
                status["left_out_after"] = pos.o
            continue
        if cursor is not None and pos is not None and not pos.d and p.error is not None:
            # Failed after the first page: it leaves the paging at the last row shown.
            positions[sid] = Position(b=pos.b, k=pos.k, x=pos.x, d=True, o=shown, e=p.error)
            status["left_out_after"] = shown
            continue
        if p.error is not None or p.skipped or (pos is not None and pos.d) or remaining <= 0:
            continue
        reads.append((p, _guarded(read_rows(p, request, sort=sort, size=size, position=pos, columns=columns,
                                            start_ms=since_ms), request.timeout_s, p)))
    outcomes = await asyncio.gather(*(coro for _p, coro in reads), return_exceptions=True)
    candidates: list[tuple[int, int, str, str, Any, Prepared]] = []
    source_reads: dict[str, SourceRead] = {}
    partial = False
    for (p, _coro), outcome in zip(reads, outcomes):
        sid = p.target.source_id
        status = statuses[sid]
        status["took_ms"] = p.took_ms
        if isinstance(outcome, BaseException):
            kind = _classify(outcome)
            logger.info("log explorer: reading %s failed: %s", sid, type(outcome).__name__)
            status.update(ok=False, error=kind)
            prior = positions.get(sid)
            if cursor is not None and prior is not None:
                positions[sid] = Position(b=prior.b, k=prior.k, x=prior.x, d=True, o=shown, e=kind)
                status["left_out_after"] = shown
            else:
                positions[sid] = Position(d=True, o=0, e=kind)
            partial = True
            continue
        source_reads[sid] = outcome
        status["total"] = {"count": int(outcome.total or 0), "relation": outcome.relation}
        if outcome.body is not None:
            status["dsl"] = _dsl_or_none(outcome.body)
        if not outcome.complete:
            partial = True
        for ev in outcome.events:
            ts = int(getattr(ev, "timestamp_millis", 0) or 0)
            candidates.append((ts, p.target.order, str(getattr(ev, "index", "") or ""), str(ev.id), ev, p))
    for p in request.prepared:
        if p.error is not None:
            partial = True
    if sort == "desc":
        candidates.sort(key=lambda c: (-c[0], c[1], c[2], c[3]))
    else:
        candidates.sort(key=lambda c: (c[0], c[1], c[2], c[3]))
    page = candidates[: max(0, min(size, remaining))]
    rows: list[dict[str, Any]] = []
    contributed: dict[str, list[tuple[int, str]]] = {}
    for ts, _order, _index, _id, ev, p in page:
        rows.append(compact_row(
            ev, source_id=p.target.source_id, source_name=p.target.source_name, scale_max=p.target.scale_max,
            columns=columns, match=request.entity, entity_fields=_entity_fields_for_row(p, request.entity),
            feed_labels=p.feed_labels, native=p.target.mode == "native", rule_field=_rule_field(p),
            simulated=p.target.simulated))
        contributed.setdefault(p.target.source_id, []).append((ts, ev.event_key()))
    for sid, read in source_reads.items():
        mine = contributed.get(sid, [])
        statuses[sid]["returned"] = len(mine)
        prior = positions.get(sid) or Position()
        if mine:
            last_ts = mine[-1][0]
            keys_now = [key for ts, key in mine if ts == last_ts]
            keys = (list(prior.k) + keys_now) if (prior.b == last_ts and not prior.x) else keys_now
            pos = Position(b=last_ts, k=keys, x=prior.x and prior.b == last_ts)
        else:
            pos = Position(b=prior.b, k=list(prior.k), x=prior.x)
        pos.d = len(read.events) < read.asked and len(mine) == len(read.events)
        positions[sid] = pos
    new_shown = shown + len(rows)
    if carried_total is not None:
        total_count, total_rel = carried_total
    else:
        total_count = sum(int(r.total or 0) for r in source_reads.values())
        exact = all(r.relation == "eq" for r in source_reads.values()) and not any(
            s.get("ok") is False for s in statuses.values())
        total_rel = "eq" if exact else "gte"
    more = new_shown < EXPLORE_ROWS_MAX and any(not pos.d for pos in positions.values())
    result: dict[str, Any] = {
        "rows": rows,
        "sources": [statuses[p.target.source_id] for p in request.prepared],
        "total": {"count": total_count, "relation": total_rel},
        "first": shown + 1 if rows else 0,
        "last": new_shown if rows else 0,
        "more": False if live else bool(more),
        "cursor": None,
        "position_approximate": any(pos.x for pos in positions.values()),
        "newer": None,
        "window": request.window.as_dict(),
        "query": request.query_parse(),
        "partial": partial or any(s.get("ok") is False for s in statuses.values()),
    }
    if live:
        result["newer"] = {"count": total_count, "relation": total_rel}
        result["first"], result["last"] = (1, len(rows)) if rows else (0, 0)
        return result
    if result["more"]:
        run_sources = (cursor.get("src") if cursor is not None
                       else [p.target.source_id for p in request.prepared])
        payload = {**cursor_base, "s": sort, "src": run_sources, "n": new_shown, "t": total_count,
                   "tr": total_rel, "iat": int(cursor.get("iat")) if cursor is not None else int(time.time()),
                   "p": {}}
        result["cursor"], approximate = _fit_cursor(payload, positions, signing_key)
        result["position_approximate"] = result["position_approximate"] or approximate
    return result


def _fit_cursor(payload: dict[str, Any], positions: dict[str, Position], signing_key: bytes) -> tuple[str, bool]:
    """Encode the cursor within :data:`CURSOR_MAX_CHARS`: while it is too long, the
    source with the most keys drops them and pages past its boundary millisecond."""
    approximate = False
    while True:
        payload["p"] = {sid: pos.as_dict() for sid, pos in positions.items()}
        encoded = encode_cursor(payload, signing_key)
        if len(encoded) <= CURSOR_MAX_CHARS:
            return encoded, approximate
        heaviest = max(positions.values(), key=lambda pos: len(pos.k))
        if not heaviest.k:
            return encoded, approximate
        heaviest.k = []
        heaviest.x = True
        approximate = True


# --------------------------------------------------------------------------- #
# Histogram (EVT SPEC 4.7)
# --------------------------------------------------------------------------- #
def choose_interval(window: Window, zone: str = "UTC") -> tuple[str, int, str | None]:
    """The smallest interval giving at most 120 buckets over the window."""
    for name, ms, unit in INTERVALS:
        if unit is None:
            count = window.to_ms // ms - window.from_ms // ms + 1
        else:
            count = len(_calendar_starts(window, unit, zone))
        if count <= HISTOGRAM_MAX_BUCKETS:
            return name, ms, unit
    return INTERVALS[-1]


def _calendar_starts(window: Window, unit: str, zone: str) -> list[int]:
    from .time_windows import next_period_start, period_start, zone_for

    tz, _name = zone_for(zone)
    start = period_start(datetime.fromtimestamp(window.from_ms / 1000.0, tz=UTC), unit, tz)
    end = datetime.fromtimestamp(window.to_ms / 1000.0, tz=UTC)
    out: list[int] = []
    while start <= end and len(out) < 400:
        out.append(int(start.timestamp() * 1000))
        start = next_period_start(start, unit, tz)
    return out


def bucket_starts(window: Window, interval_ms: int, unit: str | None, zone: str) -> list[int]:
    if unit is not None and not (unit == "day" and zone in ("UTC", "")):
        return _calendar_starts(window, unit, zone)
    first = window.from_ms // interval_ms * interval_ms
    return list(range(first, window.to_ms // interval_ms * interval_ms + 1, interval_ms))


def _bucket_of(starts: list[int], ts: int) -> int | None:
    index = bisect.bisect_right(starts, ts) - 1
    return starts[index] if index >= 0 else None


def _zone_name(zone: str) -> str:
    from .time_windows import zone_for

    return zone_for(zone)[1]


def _date_histogram(p: Prepared, interval: str, zone: str) -> dict[str, Any]:
    spec = p.conn._histogram(p.prefs.time_field, interval, zone if zone != "UTC" else None)
    return {"date_histogram": spec}


def _hist_body(p: Prepared, request: Request, aggs: dict[str, Any], extra: Sequence[dict[str, Any]] = ()) -> dict:
    window = request.window
    time_field = p.prefs.time_field
    return {
        "size": 0, "track_total_hits": True,
        "query": {"bool": {"filter": native_filters(p, window.from_ms, window.to_ms, extra=extra)}},
        "aggs": {"first": {"min": {"field": time_field}}, "last": {"max": {"field": time_field}}, **aggs},
        "timeout": body_timeout(request.timeout_s),
    }


def _hist_buckets(agg: Any) -> list[tuple[int, int]]:
    out: list[tuple[int, int]] = []
    for bucket in (agg or {}).get("buckets") or []:
        try:
            out.append((int(float(bucket.get("key"))), int(bucket.get("doc_count") or 0)))
        except (TypeError, ValueError):
            continue
    return out


def _minmax(resp: Any) -> tuple[int | None, int | None]:
    aggs = (resp or {}).get("aggregations") or {}
    lo = (aggs.get("first") or {}).get("value")
    hi = (aggs.get("last") or {}).get("value")
    return (int(lo) if lo is not None else None, int(hi) if hi is not None else None)


async def _native_histogram(p: Prepared, request: Request, split: str, interval: str, zone: str) -> tuple[
        dict[str, list[tuple[int, int]]], int, int | None, int | None, bool]:
    """``(series -> [(bucket start, count)], total, first_ms, last_ms, complete)``."""
    from ..connectors.elastic import response_is_complete

    search = p.conn._es.search_logs
    view = p.prefs.data_view_pattern
    dh = _date_histogram(p, interval, zone)
    if split == "level":
        buckets: dict[str, Any] = {}
        for level, _label in LEVEL_SERIES:
            out = fg.level_clause({level}, p.prefs.severity_field, p.target.scale_max)
            buckets[level] = out.clause if isinstance(out.clause, dict) else {"match_all": {}}
        resp = await search(view, _hist_body(p, request, {"split": {"filters": {"filters": buckets},
                                                                       "aggs": {"t": dh}}}))
        per = ((resp.get("aggregations") or {}).get("split") or {}).get("buckets") or {}
        series = {level: _hist_buckets((per.get(level) or {}).get("t")) for level, _l in LEVEL_SERIES}
        lo, hi = _minmax(resp)
        return series, _hits_total(resp), lo, hi, response_is_complete(resp)
    if split == "role":
        if not p.feeds:
            # No feed declares a role, so every record is undeclared (review CX-6, R20-D4).
            resp = await search(view, _hist_body(p, request, {"t": dh}))
            lo, hi = _minmax(resp)
            return ({"undeclared": _hist_buckets((resp.get("aggregations") or {}).get("t"))}, _hits_total(resp), lo,
                    hi, response_is_complete(resp))
        roles = await _kind_series_indices(p.conn, p.prefs, p.target.source_id)
        series = {}
        total = 0
        lo_all: list[int] = []
        hi_all: list[int] = []
        complete = True
        for role, _label in ROLE_SERIES:
            indices = roles.get(role) or []
            if not indices:
                series[role] = []
                continue
            resp = await search(view, _hist_body(p, request, {"t": dh}, extra=[{"terms": {"_index": indices}}]))
            series[role] = _hist_buckets((resp.get("aggregations") or {}).get("t"))
            total += _hits_total(resp)
            lo, hi = _minmax(resp)
            lo_all += [lo] if lo is not None else []
            hi_all += [hi] if hi is not None else []
            complete = complete and response_is_complete(resp)
        return series, total, (min(lo_all) if lo_all else None), (max(hi_all) if hi_all else None), complete
    if split == "matched_as":
        match = request.entity
        clause = await p.conn.compile_entity(p.prefs, match) if match is not None else None
        labels = role_clauses(clause) if clause is not None and not clause.matches_nothing else {}
        if not labels:
            resp = await search(view, _hist_body(p, request, {}))
            lo, hi = _minmax(resp)
            return {}, _hits_total(resp), lo, hi, response_is_complete(resp)
        resp = await search(view, _hist_body(p, request, {"split": {"filters": {"filters": labels},
                                                                       "aggs": {"t": dh}}}))
        per = ((resp.get("aggregations") or {}).get("split") or {}).get("buckets") or {}
        series = {label: _hist_buckets((per.get(label) or {}).get("t")) for label in labels}
        lo, hi = _minmax(resp)
        return series, _hits_total(resp), lo, hi, response_is_complete(resp)
    resp = await search(view, _hist_body(p, request, {"t": dh}))
    lo, hi = _minmax(resp)
    return ({p.target.source_id: _hist_buckets((resp.get("aggregations") or {}).get("t"))}, _hits_total(resp), lo,
            hi, response_is_complete(resp))


def _hits_total(resp: Any) -> int:
    total = ((resp or {}).get("hits") or {}).get("total")
    if isinstance(total, dict):
        return int(total.get("value") or 0)
    return int(total or 0)


def _ring_histogram(p: Prepared, request: Request, split: str, starts: list[int]) -> tuple[
        dict[str, list[tuple[int, int]]], int, int | None, int | None, bool]:
    events = p.events or []
    counts: dict[str, dict[int, int]] = {}
    match = request.entity
    for ev in events:
        ts = int(ev.timestamp_millis or 0)
        bucket = _bucket_of(starts, ts)
        if bucket is None:
            continue
        if split == "level":
            keys = [level_of_raw(getattr(ev, "severity", None), p.target.scale_max)]
        elif split == "role":
            # The row's kind (review CX-6): a record nothing declares is undeclared, not an event.
            kind = "alert" if p.target.push_role == "alerts" else record_kind_of(ev, simulated=p.target.simulated)
            keys = [_KIND_SERIES[kind]]
        elif split == "matched_as":
            if match is None:
                keys = []
            else:
                identity = identity_for(match.kind, ev.ip, ev.user, ev.host)
                labels = event_entity_roles(ev.source or {}, match, entity_fields_for(
                    match.kind, prefs=p.prefs, role=match.role, python=True), identity)
                keys = [RELATED_ONLY_LABEL if label == "related" else label for label in labels]
        else:
            keys = [p.target.source_id]
        for key in keys:
            counts.setdefault(key, {})
            counts[key][bucket] = counts[key].get(bucket, 0) + 1
    series = {key: sorted(by.items()) for key, by in counts.items()}
    stamps = [int(ev.timestamp_millis or 0) for ev in events]
    return series, len(events), (min(stamps) if stamps else None), (max(stamps) if stamps else None), True


async def histogram(request: Request, *, split: str, zone: str) -> dict[str, Any]:
    """The volume chart (``LogHistogramResult``): zero-filled buckets over the window."""
    window = request.window
    zone_name = _zone_name(zone)
    name, interval_ms, unit = choose_interval(window, zone_name)
    starts = bucket_starts(window, interval_ms, unit, zone_name)
    calendar = unit is not None and not (unit == "day" and zone_name == "UTC")
    if split == "matched_as" and request.entity is None:
        raise ExploreError(400, "logs_split_unavailable",
                           "Matched as needs exactly one entity condition, such as @ip:10.0.0.1.")
    statuses: dict[str, dict[str, Any]] = {}
    jobs: list[tuple[Prepared, Awaitable[Any]]] = []
    for p in request.prepared:
        statuses[p.target.source_id] = base_status(request, p)
        if p.error is not None or p.skipped:
            continue
        if p.target.mode == "native":
            jobs.append((p, _guarded(_native_histogram(p, request, split, name, zone_name), request.timeout_s, p)))
        else:
            jobs.append((p, _completed(_ring_histogram(p, request, split, starts))))
    outcomes = await asyncio.gather(*(job for _p, job in jobs), return_exceptions=True)
    merged: dict[str, dict[int, int]] = {}
    total = 0
    firsts: list[int] = []
    lasts: list[int] = []
    partial = False
    exact = True
    plain_total = 0
    for (p, _job), outcome in zip(jobs, outcomes):
        status = statuses[p.target.source_id]
        status["took_ms"] = p.took_ms
        if isinstance(outcome, BaseException):
            status.update(ok=False, error=_classify(outcome))
            partial = True
            continue
        series, hits, lo, hi, complete = outcome
        plain_total += hits
        status["total"] = {"count": hits, "relation": "eq" if complete and (p.target.mode == "native" or
                                                                           p.target.ring_relation == "eq")
                           else "gte"}
        if not complete:
            partial = True
        if p.target.mode == "ring" and p.target.ring_relation != "eq":
            exact = False
        if lo is not None:
            firsts.append(lo)
        if hi is not None:
            lasts.append(hi)
        for key, buckets in series.items():
            target = merged.setdefault(key, {})
            for start, count in buckets:
                bucket = _bucket_of(starts, start)
                if bucket is None:
                    continue
                target[bucket] = target.get(bucket, 0) + count
    if any(p.error is not None for p in request.prepared):
        partial = True
    series_list = _series_list(split, request, merged)
    buckets = [{"start_ms": start, "counts": {s["key"]: merged.get(s["key"], {}).get(start, 0) for s in series_list}}
               for start in starts]
    if split == "matched_as":
        total = plain_total
    else:
        total = sum(sum(b["counts"].values()) for b in buckets)
    relation = "eq" if exact and not partial else "gte"
    return {
        "interval": name, "interval_ms": interval_ms, "calendar": calendar, "series": series_list,
        "buckets": buckets, "total": {"count": total, "relation": relation},
        "first_ms": min(firsts) if firsts else None, "last_ms": max(lasts) if lasts else None,
        "sources": [statuses[p.target.source_id] for p in request.prepared], "window": window.as_dict(),
        "partial": partial,
    }


async def _completed(value: Any) -> Any:
    return value


def _series_list(split: str, request: Request, merged: Mapping[str, Any]) -> list[dict[str, str]]:
    if split == "level":
        return [{"key": k, "label": label} for k, label in LEVEL_SERIES]
    if split == "role":
        return [{"key": k, "label": label} for k, label in ROLE_SERIES]
    if split == "source":
        return [{"key": p.target.source_id, "label": p.target.source_name} for p in request.prepared]
    keys = [label for label in (*LABEL_ORDER, RELATED_ONLY_LABEL)
            if label in merged and label != "related" and sum(merged[label].values()) > 0]
    return [{"key": k, "label": LABEL_WORDS.get(k, k)} for k in dict.fromkeys(keys)]


# --------------------------------------------------------------------------- #
# Field statistics (EVT SPEC 4.7)
# --------------------------------------------------------------------------- #
def _aggregatable(caps: Mapping[str, FieldCap] | None, path: str) -> str | None:
    from ..connectors.elastic import _aggregatable_path

    if caps is None:
        return path
    return _aggregatable_path(dict(caps), path)


def sampler_probability(total: int) -> float:
    return max(0.0001, min(0.49, SAMPLE_TARGET / max(1, total)))


async def _native_fields(p: Prepared, request: Request, paths: Sequence[str], top: Sequence[str]) -> dict[str, Any]:
    from ..connectors.elastic import _http_status, response_is_complete

    search = p.conn._es.search_logs
    view = p.prefs.data_view_pattern
    window = request.window
    filters = native_filters(p, window.from_ms, window.to_ms)
    wanted = list(dict.fromkeys([*paths, *top]))
    presence_body = {
        "size": 0, "track_total_hits": True, "query": {"bool": {"filter": filters}},
        "aggs": {"present": {"filters": {"filters": {path: {"exists": {"field": path}} for path in wanted}}}},
        "timeout": body_timeout(request.timeout_s),
    }
    resp = await search(view, presence_body)
    total = _hits_total(resp)
    complete = response_is_complete(resp)
    buckets = ((resp.get("aggregations") or {}).get("present") or {}).get("buckets") or {}
    present = {path: int((buckets.get(path) or {}).get("doc_count") or 0) for path in wanted}
    stats: dict[str, dict[str, Any]] = {path: {"present": present[path], "basis": "exact" if complete else "partial"}
                                        for path in wanted}
    if top:
        aggs: dict[str, Any] = {}
        for i, path in enumerate(top):
            target = _aggregatable(p.caps, path)
            if target is None:
                continue
            aggs[f"v{i}"] = {"terms": {"field": target, "size": 5}}
            aggs[f"d{i}"] = {"cardinality": {"field": target}}
        if aggs:
            sampled = total > SAMPLE_OVER and p.target.source_type == "elasticsearch"
            body = {"size": 0, "query": {"bool": {"filter": filters}}, "timeout": body_timeout(request.timeout_s)}
            if sampled:
                body["aggs"] = {"sample": {"random_sampler": {"probability": sampler_probability(total),
                                                              "seed": SAMPLE_SEED}, "aggs": aggs}}
            else:
                body["aggs"] = aggs
            try:
                tresp = await search(view, body)
            except Exception as exc:
                if not sampled or _http_status(exc) != 400:
                    raise
                sampled = False
                tresp = await search(view, {**body, "aggs": aggs})
            tcomplete = response_is_complete(tresp)
            found = (tresp.get("aggregations") or {})
            sample_size = None
            if sampled:
                found = found.get("sample") or {}
                sample_size = int(found.get("doc_count") or 0)
            for i, path in enumerate(top):
                terms = found.get(f"v{i}")
                if terms is None:
                    continue
                entry = stats[path]
                entry["top"] = [{"value": str(b.get("key_as_string", b.get("key"))), "count": int(b.get("doc_count")
                                                                                                    or 0)}
                                for b in (terms.get("buckets") or [])][:5]
                other = terms.get("sum_other_doc_count")
                entry["other_count"] = int(other) if other is not None else None
                distinct = (found.get(f"d{i}") or {}).get("value")
                entry["distinct"] = int(distinct) if distinct is not None else None
                if sampled:
                    entry["basis"] = "sample"
                    entry["sample_size"] = sample_size
                elif not tcomplete:
                    entry["basis"] = "partial"
    return {"total": total, "complete": complete, "stats": stats}


def _ring_fields(p: Prepared, paths: Sequence[str], top: Sequence[str]) -> dict[str, Any]:
    events = p.events or []
    stats: dict[str, dict[str, Any]] = {}
    for path in dict.fromkeys([*paths, *top]):
        values_per_event = [_scalars(_dotted(ev.source or {}, path)) for ev in events]
        entry: dict[str, Any] = {"present": sum(1 for v in values_per_event if v), "basis": "ring"}
        if path in top:
            counts: dict[str, int] = {}
            for values in values_per_event:
                for value in dict.fromkeys(str(v) for v in values):
                    counts[value] = counts.get(value, 0) + 1
            ranked = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))
            entry["top"] = [{"value": k, "count": c} for k, c in ranked[:5]]
            entry["other_count"] = sum(c for _k, c in ranked[5:])
            entry["distinct"] = len(counts)
        stats[path] = entry
    return {"total": len(events), "complete": True, "stats": stats}


_BASIS_RANK = {"exact": 0, "ring": 1, "sample": 2, "partial": 3}


async def field_stats(request: Request, *, paths: Sequence[str], top: Sequence[str]) -> dict[str, Any]:
    """Presence for ``paths`` and ``top``, top values and distinct counts for ``top``
    (``LogFieldsResult``), merged over the sources."""
    paths = [p for p in dict.fromkeys(paths) if valid_field_path(p)][:40]
    top = [p for p in dict.fromkeys(top) if valid_field_path(p)][:12]
    statuses: dict[str, dict[str, Any]] = {}
    jobs: list[tuple[Prepared, Awaitable[Any]]] = []
    for p in request.prepared:
        statuses[p.target.source_id] = base_status(request, p)
        if p.error is not None or p.skipped:
            continue
        if p.target.mode == "native":
            jobs.append((p, _guarded(_native_fields(p, request, paths, top), request.timeout_s, p)))
        else:
            jobs.append((p, _completed(_ring_fields(p, paths, top))))
    outcomes = await asyncio.gather(*(job for _p, job in jobs), return_exceptions=True)
    total = 0
    total_exact = True
    merged: dict[str, dict[str, Any]] = {}
    for (p, _job), outcome in zip(jobs, outcomes):
        status = statuses[p.target.source_id]
        if isinstance(outcome, BaseException):
            status.update(ok=False, error=_classify(outcome))
            total_exact = False
            continue
        total += int(outcome["total"])
        status["total"] = {"count": int(outcome["total"]), "relation": "eq" if outcome["complete"] else "gte"}
        if not outcome["complete"] or (p.target.mode == "ring" and p.target.ring_relation != "eq"):
            total_exact = False
        for path, entry in outcome["stats"].items():
            into = merged.setdefault(path, {"present": 0, "basis": "exact", "top": {}, "other": None,
                                            "distinct": None, "sample_size": None, "sources": [],
                                            "family": None, "families": set()})
            into["present"] += int(entry.get("present") or 0)
            if entry.get("present"):
                into["sources"].append(p.target.source_id)
                # The basis of a field is the weakest of the sources that hold it.
                basis = entry.get("basis") or "exact"
                if _BASIS_RANK[basis] > _BASIS_RANK[into["basis"]]:
                    into["basis"] = basis
            for item in entry.get("top") or []:
                into["top"][item["value"]] = into["top"].get(item["value"], 0) + int(item["count"])
            if entry.get("other_count") is not None:
                into["other"] = (into["other"] or 0) + int(entry["other_count"])
            if entry.get("distinct") is not None:
                into["distinct"] = (into["distinct"] or 0) + int(entry["distinct"])
            if entry.get("sample_size") is not None:
                into["sample_size"] = (into["sample_size"] or 0) + int(entry["sample_size"])
            cap = (p.caps or {}).get(path)
            fam = fg.grammar_family(cap)
            if fam:
                into["families"].add(fam)
    if any(p.error is not None for p in request.prepared):
        total_exact = False
    fields: list[dict[str, Any]] = []
    for path in dict.fromkeys([*paths, *top]):
        entry = merged.get(path)
        if entry is None:
            fields.append({"path": path, "family": "other", "present": 0, "present_relation": "gte" if not
                           total_exact else "eq", "top": [], "other_count": None, "distinct": None,
                           "basis": "exact", "sample_size": None, "sources": []})
            continue
        families = entry["families"]
        family = next(iter(families)) if len(families) == 1 else ("conflict" if families else "other")
        ranked = sorted(entry["top"].items(), key=lambda kv: (-kv[1], kv[0]))
        fields.append({
            "path": path, "family": family, "present": entry["present"],
            "present_relation": "eq" if total_exact and entry["basis"] != "partial" else "gte",
            "top": [{"value": k, "count": c} for k, c in ranked[:5]] if path in top else [],
            "other_count": entry["other"], "distinct": entry["distinct"], "basis": entry["basis"],
            "sample_size": entry["sample_size"], "sources": entry["sources"],
        })
    return {"total": {"count": total, "relation": "eq" if total_exact else "gte"}, "fields": fields,
            "sources": [statuses[p.target.source_id] for p in request.prepared],
            "window": request.window.as_dict()}


# --------------------------------------------------------------------------- #
# The field catalog
# --------------------------------------------------------------------------- #
async def catalog(state: Any, stack: contextlib.AsyncExitStack, *, timeout_s: float,
                  targets: list[ExploreTarget] | None = None) -> dict[str, Any]:
    """Every real field of every target (``LogFieldCatalog``): names and types only."""
    targets = explore_targets(state) if targets is None else targets
    if not targets:
        raise ExploreError(503, "logs_no_sources", "No source can be searched yet. Add a source in Sources.")
    base_prefs = state.execution_prefs
    prepared = [Prepared(t) for t in targets]

    async def _one(p: Prepared) -> None:
        try:
            if p.target.mode == "native":
                p.conn = await stack.enter_async_context(p.target.opener())  # type: ignore[misc]
                p.prefs = p.conn._effective_prefs(base_prefs)
                p.caps = await asyncio.wait_for(p.conn.field_capabilities(base_prefs, None), timeout=timeout_s)
            else:
                p.prefs = base_prefs
                held = await asyncio.wait_for(p.target.held(None, None), timeout=timeout_s)  # type: ignore[misc]
                p.caps = ring_caps(held)
        except Exception as exc:  # noqa: BLE001
            logger.info("log explorer catalog: %s failed: %s", p.target.source_id, type(exc).__name__)
            p.error = "error"

    await asyncio.gather(*(_one(p) for p in prepared))
    by_path: dict[str, dict[str, Any]] = {}
    for p in prepared:
        for path, cap in (p.caps or {}).items():
            if not valid_field_path(path):
                continue
            entry = by_path.setdefault(path, {"path": path, "families": set(), "searchable": True,
                                              "aggregatable": True, "sources": []})
            fam = fg.grammar_family(cap)
            if fam:
                entry["families"].add(fam)
            entry["searchable"] = entry["searchable"] and cap.searchable
            entry["aggregatable"] = entry["aggregatable"] and cap.aggregatable
            entry["sources"].append(p.target.source_id)
    paths = sorted(by_path)
    truncated = len(paths) > CATALOG_MAX_FIELDS
    fields = []
    for path in paths[:CATALOG_MAX_FIELDS]:
        entry = by_path[path]
        families = entry["families"]
        conflict = len(families) > 1 or "conflict" in families
        family = "conflict" if conflict else (next(iter(families)) if families else "other")
        fields.append({"path": path, "family": family, "searchable": entry["searchable"],
                       "aggregatable": entry["aggregatable"], "conflict": conflict, "sources": entry["sources"]})
    unknown = any(p.caps is None for p in prepared)
    common: list[str] = []
    for path in COMMON_FIELDS:
        if path in by_path or (unknown and not by_path):
            common.append(path)
    for p in prepared:
        prefs = p.prefs or base_prefs
        for name in ("source_ip_field", "user_field", "host_field", "rule_field", "rule_name_field",
                     "message_field"):
            path = getattr(prefs, name, None)
            if isinstance(path, str) and path and p.caps is not None and path in p.caps and path not in common:
                common.append(path)
    return {"fields": fields, "virtual": [{"name": n, "hint": h} for n, h in fg.VIRTUAL_HINTS.items()],
            "truncated": truncated, "common": common}


# --------------------------------------------------------------------------- #
# Value suggestions
# --------------------------------------------------------------------------- #
def fixed_values(field_name: str, targets: Sequence[ExploreTarget], feeds: Mapping[str, Sequence[str]],
                 prefix: str) -> list[dict[str, Any]] | None:
    """The answer for a virtual field with a fixed list (``None`` when it reads data)."""
    low = prefix.lower()
    if field_name == "@level":
        values = list(fg.LEVELS)
    elif field_name == "@role":
        values = list(fg.ROLES)
    elif field_name == "@feed":
        values = sorted({f for ids in feeds.values() for f in ids})
    elif field_name == "@source":
        values = list(dict.fromkeys([*(t.source_id for t in targets), *(t.source_name for t in targets)]))
    else:
        return None
    return [{"value": v, "count": 0} for v in values if v.lower().startswith(low)][:10]


#: The field a data-backed virtual field suggests values from.
VIRTUAL_VALUE_FIELDS = {"@ip": "source_ip_field", "@user": "user_field", "@host": "host_field",
                        "@rule": "rule_field"}
_VIRTUAL_VALUE_PATHS = {"@domain": "url.domain", "@hash": "file.hash.sha256", "@url": "url.full"}


def value_path(field_name: str, prefs: Any) -> str:
    base = field_name.split(".")[0] if field_name.startswith("@") else field_name
    if base in VIRTUAL_VALUE_FIELDS:
        return str(getattr(prefs, VIRTUAL_VALUE_FIELDS[base]))
    if base in _VIRTUAL_VALUE_PATHS:
        return _VIRTUAL_VALUE_PATHS[base]
    return field_name


def _prefix_ok(value: str, prefix: str) -> bool:
    return not prefix or value.lower().startswith(prefix.lower())


async def _native_values(p: Prepared, request: Request, path: str, prefix: str) -> dict[str, Any]:
    from ..connectors.elastic import response_is_complete

    target = _aggregatable(p.caps, path)
    if target is None:
        return {"values": {}, "complete": True}
    extra: list[dict[str, Any]] = []
    family = fg.grammar_family((p.caps or {}).get(path))
    if prefix and family in ("keyword", "string", "text", None):
        escaped = prefix.replace("\\", "\\\\").replace("*", "\\*").replace("?", "\\?")
        extra.append({"wildcard": {target: {"value": f"{escaped}*", "case_insensitive": True}}})
    window = request.window
    body = {"size": 0, "query": {"bool": {"filter": native_filters(p, window.from_ms, window.to_ms, extra=extra)}},
            "aggs": {"v": {"terms": {"field": target, "size": 50}}}, "timeout": body_timeout(request.timeout_s)}
    resp = await p.conn._es.search_logs(p.prefs.data_view_pattern, body)
    counts: dict[str, int] = {}
    for bucket in ((resp.get("aggregations") or {}).get("v") or {}).get("buckets") or []:
        value = str(bucket.get("key_as_string", bucket.get("key")))
        if _prefix_ok(value, prefix):
            counts[value] = counts.get(value, 0) + int(bucket.get("doc_count") or 0)
    return {"values": counts, "complete": response_is_complete(resp)}


def _ring_values(p: Prepared, path: str, prefix: str) -> dict[str, Any]:
    counts: dict[str, int] = {}
    for ev in p.events or []:
        for value in dict.fromkeys(str(v) for v in _scalars(_dotted(ev.source or {}, path))):
            if _prefix_ok(value, prefix):
                counts[value] = counts.get(value, 0) + 1
    return {"values": counts, "complete": True}


async def values(request: Request, *, field_name: str, prefix: str) -> dict[str, Any]:
    """Up to 10 values of a field in the window that start with ``prefix``."""
    jobs: list[tuple[Prepared, Awaitable[Any]]] = []
    for p in request.prepared:
        if p.error is not None or p.skipped:
            continue
        path = value_path(field_name, p.prefs)
        if p.target.mode == "native":
            jobs.append((p, _guarded(_native_values(p, request, path, prefix), request.timeout_s)))
        else:
            jobs.append((p, _completed(_ring_values(p, path, prefix))))
    outcomes = await asyncio.gather(*(job for _p, job in jobs), return_exceptions=True)
    merged: dict[str, int] = {}
    basis = "exact"
    any_ring = False
    for (p, _job), outcome in zip(jobs, outcomes):
        if isinstance(outcome, BaseException):
            basis = "partial"
            continue
        if p.target.mode == "ring" and outcome["values"]:
            any_ring = True
        if not outcome["complete"]:
            basis = "partial"
        for value, count in outcome["values"].items():
            merged[value] = merged.get(value, 0) + count
    if basis == "exact" and any_ring:
        basis = "ring"
    ranked = sorted(merged.items(), key=lambda kv: (-kv[1], kv[0]))[:10]
    return {"values": [{"value": v, "count": c} for v, c in ranked], "basis": basis,
            "read": [p.target.source_id for p, _j in jobs]}


# --------------------------------------------------------------------------- #
# Surrounding events
# --------------------------------------------------------------------------- #
async def context(
    p: Prepared, *, event_id: str, index: str | None, before: int, after: int, same: str, timeout_s: float,
) -> dict[str, Any]:
    """The events around one event (``LogContextResult``)."""
    sid, name = p.target.source_id, p.target.source_name
    out: dict[str, Any] = {"source_id": sid, "source_name": name, "available": False, "reason": None,
                           "anchor": None, "before": [], "after": [], "before_more": False, "after_more": False,
                           "same": same, "same_value": None, "same_unavailable": False}
    match_none = None

    def row(ev: Any) -> dict[str, Any]:
        return compact_row(ev, source_id=sid, source_name=name, scale_max=p.target.scale_max, match=match_none,
                           feed_labels=p.feed_labels, native=p.target.mode == "native", rule_field=_rule_field(p),
                           simulated=p.target.simulated)

    if p.target.mode == "ring":
        held = p.held_all or []
        anchor = next((ev for ev in held if str(ev.id) == event_id and (index is None or not ev.index
                                                                         or ev.index == index)), None)
        if anchor is None:
            out["reason"] = "aged_out"
            return out
        value = _same_value(anchor, same)
        if same != "source" and value is None:
            out["same_unavailable"] = True
        pool = [ev for ev in held if ev.event_key() != anchor.event_key()]
        if value is not None:
            attr = "host" if same == "host" else "user"
            pool = [ev for ev in pool if getattr(ev, attr, None) == value]
        ts = int(anchor.timestamp_millis or 0)
        earlier = sorted((ev for ev in pool if int(ev.timestamp_millis or 0) <= ts),
                         key=lambda ev: (int(ev.timestamp_millis or 0), str(ev.id)), reverse=True)
        later = sorted((ev for ev in pool if int(ev.timestamp_millis or 0) >= ts),
                       key=lambda ev: (int(ev.timestamp_millis or 0), str(ev.id)))
        out.update(available=True, anchor=row(anchor), same_value=value,
                   before=[row(ev) for ev in earlier[:before]], after=[row(ev) for ev in later[:after]],
                   before_more=len(earlier) > before, after_more=len(later) > after)
        return out

    async def _read() -> dict[str, Any]:
        conn, prefs = p.conn, p.prefs
        keyed = getattr(conn, "fetch_by_keys", None)
        if index is not None and callable(keyed):
            result = await keyed(prefs, [make_cursor_event_key(index, event_id)], size=2)
        else:
            result = await conn.fetch_by_ids(prefs, [event_id], size=4)
        anchor = next((ev for ev in result.events if str(ev.id) == event_id
                       and (index is None or not ev.index or ev.index == index)), None)
        if anchor is None:
            out["reason"] = "not_found"
            return out
        value = _same_value(anchor, same)
        extra: list[dict[str, Any]] = []
        if same != "source":
            if value is None:
                out["same_unavailable"] = True
            else:
                field_name = prefs.host_field if same == "host" else prefs.user_field
                extra.append(exact_value_clause(field_name, value))
        ts = int(anchor.timestamp_millis or 0)
        from ..connectors.elastic import LogFilterQuery

        lfq = LogFilterQuery(time_from=iso_ms(max(0, ts - EXPLORE_WINDOW_MAX_DAYS * 86_400_000)),
                             time_to=iso_ms(ts + EXPLORE_WINDOW_MAX_DAYS * 86_400_000))
        filters, _kql, _f, _t = conn._aggregate_filters(prefs, lfq)
        filters = [*filters, *extra]
        excluded = _exclusion([anchor.event_key()])

        async def side(order: str, bound: dict[str, Any], size: int) -> list[Any]:
            if size <= 0:
                return []
            body = {"size": size + 1, "sort": [{prefs.time_field: {"order": order}}],
                    "query": {"bool": {"filter": [*filters, {"range": {prefs.time_field: {**bound,
                                                                                         "format": "epoch_millis"}}}],
                                       "must_not": excluded}},
                    "_source": {"includes": source_includes(prefs, (), None, conn)},
                    "timeout": body_timeout(timeout_s)}
            resp = await conn._es.search_logs(prefs.data_view_pattern, body)
            return list(conn._to_result(resp, prefs, "*", None, None).events)

        earlier, later = await asyncio.gather(side("desc", {"lte": ts}, before), side("asc", {"gte": ts}, after))
        out.update(available=True, anchor=row(anchor), same_value=value,
                   before=[row(ev) for ev in earlier[:before]], after=[row(ev) for ev in later[:after]],
                   before_more=len(earlier) > before, after_more=len(later) > after)
        return out

    try:
        return await asyncio.wait_for(_read(), timeout=timeout_s)
    except Exception as exc:  # noqa: BLE001 (a failed source is reported, never raised)
        logger.info("log explorer context on %s failed: %s", sid, type(exc).__name__)
        out.update(available=False, reason="source_unavailable", anchor=None, before=[], after=[])
        return out


def _same_value(ev: Any, same: str) -> str | None:
    if same == "host":
        return str(ev.host) if getattr(ev, "host", None) else None
    if same == "user":
        return str(ev.user) if getattr(ev, "user", None) else None
    return None


__all__ = [
    "CURSOR_MAX_CHARS",
    "CURSOR_TTL_S",
    "EXPLORE_PAGE_MAX",
    "EXPLORE_ROWS_MAX",
    "PER_VIEWER_READS",
    "PROCESS_READS",
    "RETRY_AFTER_S",
    "TOTAL_TRACK",
    "ExploreError",
    "ExploreTarget",
    "Position",
    "Prepared",
    "Request",
    "Window",
    "catalog",
    "choose_interval",
    "clamp_timeout",
    "compact_row",
    "context",
    "decode_cursor",
    "encode_cursor",
    "explore_targets",
    "field_stats",
    "fixed_values",
    "histogram",
    "iso_ms",
    "prepare",
    "resolve_window",
    "ring_caps",
    "search",
    "sha",
    "values",
]


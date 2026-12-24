"""Which sources a hunt reads, and how (Round 20, HUNT SPEC 4.12.3, HUNT-D3, HUNT-D37).

Hunting reads two kinds of source (HUNT-D37):

* an Elasticsearch source (``source_type`` ``elasticsearch``, the Demo Elasticsearch source
  included) natively, through the real ``ElasticConnector`` on its read-only client (#1);
* a push source from its in-memory ring (its newest 500 events), matched in Python.

OpenSearch and Wazuh sources (subclasses of the Elasticsearch connector) are not read:
"Hunting reads Elasticsearch sources and push sources only in this version." Nor are the Demo
simulators, which say so in their own words (:data:`DEMO_SIMULATOR_CHAT`). The chat hunt tools read any record kind and say which (HUNT-D3); the daily
review reads declared event records only, leaves out ``event.kind`` alert and signal
documents inside an events index, and never falls back to undeclared records.

A record's kind is LOGS' rule (``engine/record_kind.py``), with no copy here (HUNT-D15).
Reading a source's index list and field capabilities is metadata on the read-only client
(``_field_caps``), never a log read: nothing here is metered or audited. Every log read
goes through ``engine/hunt_reader.py``.
"""

from __future__ import annotations

import contextlib
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from ..connectors import filter_grammar as fg
from ..constants import SourceType
from .hunt_primitives import HeldEvent
from .record_kind import KindIndices, push_source_kind, record_kind_of

# --------------------------------------------------------------------------- #
# Sentences (code-built; the hunt tools' ``not_searchable`` reasons, the review's skips)
# --------------------------------------------------------------------------- #
NOT_ELASTICSEARCH_CHAT = "Hunting reads Elasticsearch sources and push sources only in this version."
#: A Demo simulator (review of the Round 20 integration, DEMO-3, DOC-10): its own sentence, never
#: the one above, which names push sources as read while the simulators are push sources.
DEMO_SIMULATOR_CHAT = ("Demo simulators are not hunted; in the Demo, hunting reads the Elasticsearch (ECS logs) "
                       "source.")
NOT_ELASTICSEARCH_REVIEW = ("Not reviewed: the daily event review reads Elasticsearch sources and push "
                            "sources only in this version.")
NO_EVENT_FEED_REVIEW = ("Not reviewed: this source does not say which feeds hold event logs. Declare an "
                        "Events feed on its Feeds tab.")
ALERTS_ONLY_REVIEW = "Not reviewed: this source declares alert feeds only."
INDICES_UNLISTED_REVIEW = "Not reviewed: its indices could not be listed."
RING_KEEPS = "keeps only its newest 500 events, so it cannot be reviewed or browsed after that"
NOT_BROWSABLE = "this source cannot be read by agents"
FIELD_ABSENT = "this source has no field {fields}"
FALLBACK_SENTENCE = "No source declares event logs, so this hunt read records whose feed declares no role."
EVENT_ONLY_SENTENCE = "This hunt read event logs only."
NO_EVENT_SOURCE_GAP = "no source declares event logs"
# --------------------------------------------------------------------------- #
# Source readiness (PUSH-01; HUNT SPEC 6.5, HUNT-D19, HUNT-D37): the one wording the
# Console's source rows, the enable dialog, the report, the hunt tools and the Help Center
# page ``sources/event-logs-by-push.md`` use for a source a hunt or the review cannot read
# in full. Parts 2 and 3 read these; nobody writes new wording for the same three cases.
# --------------------------------------------------------------------------- #
#: A push source: its newest 500 events only (``engine/ingest.py`` ``_recent_max``).
READINESS_PUSH = "{source} " + RING_KEEPS + "."
#: An OpenSearch, Wazuh or any other non-Elasticsearch pull source.
READINESS_NOT_ELASTICSEARCH = NOT_ELASTICSEARCH_REVIEW
#: A pull source none of whose feeds is declared as Events.
READINESS_NO_EVENT_FEED = ("{source} declares no Events feed, so the review does not read it. Declare one on "
                           "its Feeds tab.")
READINESS_SENTENCES: dict[str, str] = {
    "push_ring": READINESS_PUSH, "not_elasticsearch": READINESS_NOT_ELASTICSEARCH,
    "no_event_feed": READINESS_NO_EVENT_FEED,
}
#: The Help Center guide a push or a no-Events-feed readiness line points to.
PUSH_GUIDE_PATH = "sources/event-logs-by-push/"
#: A hunt read of a push ring none of whose held events falls in the window (a data gap).
RING_EMPTY_WINDOW_SENTENCE = ("Not read: this push source keeps only its newest 500 events, and none of them "
                              "falls in this window.")
#: A hunt read of a push ring whose events in the window lack a field the read needs.
RING_FIELD_SENTENCE = "this source has no field {fields} in the events it holds for this window"


def readiness_sentence(reason: str, source: str) -> str | None:
    """The readiness sentence for ``reason`` (a key of :data:`READINESS_SENTENCES`) about the
    source named ``source`` (plain text, never markup), or ``None`` for another reason."""
    template = READINESS_SENTENCES.get(reason)
    return template.format(source=str(source).strip() or "This source") if template else None


#: The review's skip reasons (``HuntSourceScope.skipped_reason``, HUNT SPEC 4.4).
SKIP_REASONS: tuple[str, ...] = ("no_event_feed", "alerts_only", "health_error", "not_permitted", "deleted",
                                 "breaker", "not_browsable", "not_elasticsearch")
#: What the review leaves out of an events index (HUNT-D3): alert documents of the newer and
#: the older Elastic rule engines.
ALERT_KIND_EXCLUSION: tuple[dict[str, Any], ...] = ({"terms": {"event.kind": ["alert", "signal"]}},)

RingReader = Callable[[int, int], Awaitable[list[HeldEvent]]]


@dataclass
class HuntSource:
    """One source a hunt may read: ``mode`` ``native`` (a connector) or ``ring`` (held
    events); ``status`` ``ready``, ``not_searchable`` (with ``reason``: no count, never a zero)
    or ``zero`` (a record kind filter answered an exact zero without a read)."""

    source_id: str
    name: str
    mode: str
    status: str = "ready"
    reason: str | None = None
    skipped_reason: str | None = None
    conn: Any = None
    prefs: Any = None
    caps: Mapping[str, Any] | None = None
    kind_indices: KindIndices | None = None
    read_indices: list[str] | None = None
    read_kind: str | None = None
    carve_outs: list[dict[str, Any]] = field(default_factory=list)
    #: Round 21 (FIX-D10): the feeds' own rule fields ``@rule`` also matches on each feed's
    #: own indices (``connectors.elastic.FeedRuleScope``), read in :func:`prepare_native`.
    rule_scopes: tuple[Any, ...] = ()
    ring_reader: RingReader | None = None
    ring_kind: str = "undeclared"
    feeds: list[Any] = field(default_factory=list)
    exclude_alert_kinds: bool = False

    @property
    def ready(self) -> bool:
        return self.status == "ready"

    def mark(self, status: str, reason: str | None, skipped: str | None = None) -> None:
        self.status, self.reason = status, reason
        if skipped:
            self.skipped_reason = skipped

    def info(self) -> fg.SourceInfo:
        """What the grammar check knows about this source (a ring's types are not known
        before it is read: its values are compared exactly as text)."""
        roles = {getattr(f, "id", ""): getattr(getattr(f, "role", None), "value", str(getattr(f, "role", "")))
                 for f in self.feeds}
        return fg.SourceInfo(self.source_id, self.name, self.caps if self.mode == "native" else None,
                             "native" if self.mode == "native" else "ring", bool(self.feeds), roles)

    def has_field(self, path: str) -> bool | None:
        """Whether the source holds ``path`` (``None``: not known, a ring or unread caps)."""
        if self.mode != "native" or self.caps is None:
            return None
        return path in self.caps

    def missing(self, paths: Sequence[str]) -> list[str]:
        return [p for p in dict.fromkeys(paths) if self.has_field(p) is False]

    def declares(self, kind: str) -> bool:
        """Whether this source declares records of ``kind`` (a native source's feeds, a push
        source's role)."""
        if self.mode == "ring":
            return self.ring_kind == kind
        return bool(self.kind_indices is not None and self.kind_indices.indices(kind))

    def kind_of_index(self, index: str) -> str:
        if self.mode == "ring":
            return self.ring_kind
        if self.kind_indices is None:
            return "undeclared"
        return self.kind_indices.kind_of_index(index) or "undeclared"

    def feed_of(self, index: str) -> str:
        reader = getattr(self.conn, "_feed_for_read_index", None)
        if not callable(reader):
            return "other"
        try:
            feed = reader(index)
        except Exception:  # noqa: BLE001 - an unreadable feed is other
            return "other"
        return str(getattr(feed, "id", "") or "other") if feed is not None else "other"

    def kind_split(self) -> dict[str, list[str]] | None:
        """``kind -> indices`` of the population this read covers (``read_indices`` when a
        kind filter applies), for the first window request's count by kind."""
        if self.kind_indices is None:
            return None
        if self.read_kind is not None:
            return {self.read_kind: list(self.read_indices or [])}
        return {k: list(self.kind_indices.indices(k)) for k in ("alert", "event", "undeclared")
                if self.kind_indices.indices(k)}

    def base_filters(self) -> list[dict[str, Any]]:
        """The read's own filters: the record kind's indices and the source's carve-outs."""
        out: list[dict[str, Any]] = []
        if self.read_indices is not None:
            out.append({"terms": {"_index": list(self.read_indices)}})
        out.extend(self.carve_outs)
        return out

    def must_not(self) -> list[dict[str, Any]]:
        return list(ALERT_KIND_EXCLUSION) if self.exclude_alert_kinds else []

    def kql_filters(self) -> list[str]:
        out: list[str] = []
        if self.read_indices is not None:
            from ..connectors.elastic import index_terms_kql

            out.append(index_terms_kql(list(self.read_indices)))
        if self.exclude_alert_kinds:
            out.append('not event.kind : ("alert" or "signal")')
        return out


# --------------------------------------------------------------------------- #
# Held events
# --------------------------------------------------------------------------- #
def held_from_raw(ev: Any, *, simulated: bool = False) -> HeldEvent:
    """A ``RawEvent`` (a push ring's) as a :class:`HeldEvent`."""
    return HeldEvent(
        source=getattr(ev, "source", None) or {}, timestamp_millis=int(getattr(ev, "timestamp_millis", 0) or 0),
        index=str(getattr(ev, "index", "") or ""), id=str(getattr(ev, "id", "") or ""),
        record_kind=record_kind_of(ev, simulated=simulated), index_role=getattr(ev, "index_role", None),
        feed_id=str(getattr(ev, "feed_id", "") or ""), severity=getattr(ev, "severity", None),
        ip=getattr(ev, "ip", None), user=getattr(ev, "user", None), host=getattr(ev, "host", None),
    )


def held_from_row(row: Mapping[str, Any]) -> HeldEvent:
    """A browse row (``engine.log_rows.log_row``: ``_raw`` is the document) as a held event."""
    ts = 0
    text = row.get("ts")
    if isinstance(text, str) and text:
        try:
            ts = int(datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp() * 1000)
        except ValueError:
            ts = 0
    return HeldEvent(
        source=row.get("_raw") if isinstance(row.get("_raw"), Mapping) else {}, timestamp_millis=ts,
        index=str(row.get("index") or ""), id=str(row.get("id") or ""),
        record_kind=str(row.get("record_kind") or "undeclared"), index_role=row.get("role"),
        feed_id=str(row.get("feed_id") or ""), severity=row.get("severity"), ip=row.get("source_ip"),
        user=row.get("user"), host=row.get("host"),
    )


def is_elasticsearch(conn: Any) -> bool:
    """A native hunting source: the Elasticsearch connector itself, never OpenSearch or Wazuh
    (HUNT-D37), with the send seam (``_send_logs``) and a client."""
    from ..connectors.elastic import ElasticConnector

    return (isinstance(conn, ElasticConnector) and getattr(conn, "source_type", None) == SourceType.ELASTICSEARCH
            and callable(getattr(conn, "_send_logs", None)) and getattr(conn, "_es", None) is not None)


# --------------------------------------------------------------------------- #
# Preparing a native source (metadata only)
# --------------------------------------------------------------------------- #
async def prepare_native(source: HuntSource, base_prefs: Any, *, window_end_ms: int | None = None) -> None:
    """Read what a native read needs: the effective preferences, the feeds, the field
    capabilities (every field, cached ten minutes), the indices by kind (``None`` when they
    cannot be listed) and the carve-outs. Metadata on the read-only client, never a log read."""
    from .record_kind import source_kind_indices

    conn = source.conn
    source.prefs = conn._effective_prefs(base_prefs)
    reader = getattr(conn, "_index_patterns", None)
    try:
        source.feeds = [f for f in (reader() if callable(reader) else [])
                        if getattr(getattr(f, "role", None), "value", str(getattr(f, "role", ""))) != "ignore"]
    except Exception:  # noqa: BLE001
        source.feeds = []
    try:
        source.caps = await conn.field_capabilities(base_prefs, None)
    except Exception:  # noqa: BLE001 - unknown types: values compare exactly as text
        source.caps = None
    try:
        source.kind_indices = await source_kind_indices(conn, base_prefs, source.source_id,
                                                        fresh_after_ms=window_end_ms)
    except Exception:  # noqa: BLE001
        source.kind_indices = None
    try:
        clauses, _kql, native = conn.carve_out_clauses()
        source.carve_outs = list(clauses) if native else []
    except Exception:  # noqa: BLE001
        source.carve_outs = []
    # Round 21 (FIX-D10): no read without a feed overriding the source's rule fields; with
    # one, the index list ``source_kind_indices`` has just read answers from the cache, unless
    # it was fetched in the window end's millisecond (I24: then it is read again).
    try:
        scopes_of = getattr(conn, "feed_rule_scopes", None)
        source.rule_scopes = tuple(await scopes_of(base_prefs, fresh_after_ms=window_end_ms) or ()) \
            if callable(scopes_of) else ()
    except Exception:  # noqa: BLE001 (``@rule`` then matches as before)
        source.rule_scopes = ()


def apply_kind(source: HuntSource, kind: str | None) -> None:
    """Restrict a source to one record kind (``None``: every kind). A native source reads
    that kind's indices; a source holding none of it answers an exact zero without a read;
    one whose feeds declare no role, or whose indices cannot be listed, is
    ``not_searchable`` (never a zero). A ring is filtered in Python by its declared kind."""
    from .log_rows import KIND_FEEDS_UNDECLARED, KIND_INDICES_UNLISTED, kind_absent_reason

    source.read_kind = kind
    if kind is None or not source.ready:
        source.read_indices = None
        return
    if source.mode == "ring":
        if source.ring_kind != kind:
            source.mark("zero", kind_absent_reason(kind))
        return
    if source.kind_indices is None:
        source.mark("not_searchable", KIND_INDICES_UNLISTED)
        return
    wanted = list(source.kind_indices.indices(kind))
    if wanted:
        source.read_indices = wanted
        return
    if kind in ("alert", "event") and source.kind_indices.kinds() == ("undeclared",):
        source.mark("not_searchable", KIND_FEEDS_UNDECLARED)
        return
    source.mark("zero", kind_absent_reason(kind))


def compile_context(source: HuntSource, entities: Mapping[Any, Any], now_ms: int,
                    *, ring_caps: Mapping[str, Any] | None = None) -> fg.CompileContext:
    """The grammar's compile context for this source (``python_eval`` for a ring)."""
    prefs = source.prefs
    free = list(prefs.free_text_search_fields()) if prefs is not None and hasattr(prefs, "free_text_search_fields") \
        else []
    if source.mode == "ring":
        return fg.CompileContext(source_id=source.source_id, source_name=source.name, caps=ring_caps, prefs=prefs,
                                 free_text_fields=free, now_ms=now_ms, python_eval=True,
                                 push_role="alerts" if source.ring_kind == "alert" else "events")
    info = source.info()
    return fg.CompileContext(source_id=source.source_id, source_name=source.name, caps=source.caps, prefs=prefs,
                             entities=dict(entities), free_text_fields=free, now_ms=now_ms,
                             has_feeds=info.has_feeds, feed_roles=dict(info.feed_roles),
                             rule_scopes=tuple(source.rule_scopes))


async def entity_clauses(source: HuntSource, matches: Sequence[Any]) -> dict[Any, Any]:
    """Each entity a filter names (``@ip`` and the like) as this source's typed clause."""
    out: dict[Any, Any] = {}
    if source.mode != "native":
        return out
    for match in matches:
        if match in out:
            continue
        try:
            out[match] = await source.conn.compile_entity(source.prefs, match)
        except Exception:  # noqa: BLE001 - an entity that cannot be compiled matches nothing
            continue
    return out


# --------------------------------------------------------------------------- #
# The chat targets
# --------------------------------------------------------------------------- #
@dataclass
class ChatSources:
    """The sources one chat hunt call may read, and the closers of their clients."""

    sources: list[HuntSource]
    name: str
    notes: list[str] = field(default_factory=list)
    closers: list[Any] = field(default_factory=list)

    async def close(self) -> None:
        for closer in self.closers:
            with contextlib.suppress(Exception):
                result = closer()
                if hasattr(result, "__await__"):
                    await result


def _ring_reader_of(target: Any) -> RingReader:
    """A ring browse target's held events in a window, through its filtered reader (which
    announces the read before it touches the ring, LOGS-D5)."""
    from ..connectors.base import StructuredQuery
    from .hunt_primitives import iso_ms
    from .log_rows import BUFFER_FILTER_SCAN, LogFilter

    async def read(from_ms: int, to_ms: int) -> list[HeldEvent]:
        sq = StructuredQuery(time_from=iso_ms(from_ms), time_to=iso_ms(to_ms - 1), size=BUFFER_FILTER_SCAN)
        if target.filtered is not None:
            result = await target.filtered(sq, LogFilter())
            rows = list(result.rows)
        else:
            rows, _total = await target.read(sq)
        return [held_from_row(r) for r in rows if isinstance(r, Mapping)]

    return read


async def chat_sources(ctx: Any, source_id: str | None, all_sources: bool | None) -> ChatSources | Any:
    """The sources a chat hunt call reads, through LOGS' planning (a request's selected
    source is never widened): a native Elasticsearch source by its connector, a push source
    by its ring, anything else ``not_searchable`` with the HUNT-D37 sentence. Returns a
    failure ``ToolOutcome`` when nothing is configured."""
    from ..agents.chat_tools.logs import _maybe_await, plan_sources, resolve_source

    plan = await plan_sources(ctx, source_id, all_sources)
    if not hasattr(plan, "mode"):
        return plan
    out = ChatSources(sources=[], name=plan.name, notes=list(plan.notes))
    if plan.close is not None:
        out.closers.append(plan.close)
    if plan.mode == "single":
        conn = plan.connector
        sid = str(plan.source_id or getattr(conn, "connector_id", "") or "")
        src = HuntSource(sid, plan.name, "native" if is_elasticsearch(conn) else "none", conn=conn)
        if src.mode == "none":
            src.mark("not_searchable", NOT_ELASTICSEARCH_CHAT, "not_elasticsearch")
        out.sources.append(src)
        return out
    for target in plan.targets:
        if target.mode == "buffer":
            instance = ctx.prefs.source_by_id(target.source_id) if hasattr(ctx.prefs, "source_by_id") else None
            out.sources.append(HuntSource(target.source_id, target.source_name, "ring",
                                          ring_reader=_ring_reader_of(target), ring_kind=push_source_kind(instance)))
            continue
        if target.simulated:
            src = HuntSource(target.source_id, target.source_name, "none")
            src.mark("not_searchable", DEMO_SIMULATOR_CHAT, "demo_simulator")
            out.sources.append(src)
            continue
        resolved = await resolve_source(ctx, target.source_id) if ctx.source_resolver is not None else None
        if resolved is None:
            src = HuntSource(target.source_id, target.source_name, "none")
            src.mark("not_searchable", NOT_BROWSABLE, "not_browsable")
            out.sources.append(src)
            continue
        conn, _name, closer = resolved
        if closer is not None:
            out.closers.append(lambda closer=closer: _maybe_await(closer()))
        src = HuntSource(target.source_id, target.source_name, "native" if is_elasticsearch(conn) else "none",
                         conn=conn)
        if src.mode == "none":
            src.mark("not_searchable", NOT_ELASTICSEARCH_CHAT, "not_elasticsearch")
        out.sources.append(src)
    return out


# --------------------------------------------------------------------------- #
# The review's targets (HUNT SPEC 4.12.3; the run is HUNT part 2)
# --------------------------------------------------------------------------- #
async def review_sources(
    prefs: Any, source_ids: Sequence[str], *, stack: contextlib.AsyncExitStack,
    es_client_for_source: Callable[[Any], tuple[Any, bool]], ingest_service: Any = None,
    window_end_ms: int | None = None, health_errors: Sequence[str] = (), not_permitted: Sequence[str] = (),
) -> list[HuntSource]:
    """The review's targets: per selected source its mode, its declared event indices (the
    review reads declared event records only, HUNT-D3) and, when it cannot be read, its skip
    reason (``no_event_feed``, ``alerts_only``, ``not_elasticsearch``, ``health_error``,
    ``not_permitted``, ``deleted``, ``not_browsable``). Every native read also leaves out
    ``event.kind`` alert and signal. Connectors are opened on ``stack`` (closed by the caller)."""
    from ..connectors.registry import get_registry
    from .log_rows import BUFFER_FILTER_SCAN, open_pull_connector, source_can_browse

    registry = get_registry()
    out: list[HuntSource] = []
    for sid in source_ids:
        src = prefs.source_by_id(sid) if hasattr(prefs, "source_by_id") else None
        if src is None:
            gone = HuntSource(str(sid), str(sid), "none")
            gone.mark("not_searchable", "Not reviewed: this source was deleted.", "deleted")
            out.append(gone)
            continue
        name = src.display_name or src.id
        if src.id in health_errors:
            bad = HuntSource(src.id, name, "none")
            bad.mark("not_searchable", "Not reviewed: its health was Error when the run started.", "health_error")
            out.append(bad)
            continue
        if src.id in not_permitted:
            denied = HuntSource(src.id, name, "none")
            denied.mark("not_searchable", "Not reviewed: the review's owner cannot read this source.", "not_permitted")
            out.append(denied)
            continue
        if not source_can_browse(registry, src):
            blocked = HuntSource(src.id, name, "none")
            blocked.mark("not_searchable", "Not reviewed: " + NOT_BROWSABLE + ".", "not_browsable")
            out.append(blocked)
            continue
        if registry.is_receiver(src.source_type):
            kind = push_source_kind(src)
            ring = HuntSource(src.id, name, "ring", ring_kind=kind, exclude_alert_kinds=True)
            if kind != "event":
                ring.mark("not_searchable", ALERTS_ONLY_REVIEW if kind == "alert" else NO_EVENT_FEED_REVIEW,
                          "alerts_only" if kind == "alert" else "no_event_feed")
            elif ingest_service is not None:
                def _reader(sid: str = src.id) -> RingReader:
                    async def read(from_ms: int, to_ms: int) -> list[HeldEvent]:
                        held = ingest_service.recent_events_for_source(sid, BUFFER_FILTER_SCAN)
                        return [held_from_raw(ev) for ev in held
                                if from_ms <= int(getattr(ev, "timestamp_millis", 0) or 0) < to_ms]
                    return read
                ring.ring_reader = _reader()
            ring.read_kind = "event"
            out.append(ring)
            continue
        if getattr(src.source_type, "value", str(src.source_type)) != SourceType.ELASTICSEARCH.value:
            other = HuntSource(src.id, name, "none")
            other.mark("not_searchable", NOT_ELASTICSEARCH_REVIEW, "not_elasticsearch")
            out.append(other)
            continue
        conn = await stack.enter_async_context(open_pull_connector(src, es_client_for_source))
        native = HuntSource(src.id, name, "native", conn=conn, exclude_alert_kinds=True)
        await prepare_native(native, prefs, window_end_ms=window_end_ms)
        if native.kind_indices is None:
            native.mark("not_searchable", INDICES_UNLISTED_REVIEW, "no_event_feed")
        elif not native.kind_indices.indices("event"):
            alerts_only = bool(native.kind_indices.indices("alert")) and not native.kind_indices.indices("undeclared")
            native.mark("not_searchable", ALERTS_ONLY_REVIEW if alerts_only else NO_EVENT_FEED_REVIEW,
                        "alerts_only" if alerts_only else "no_event_feed")
        else:
            native.read_kind = "event"
            native.read_indices = list(native.kind_indices.indices("event"))
        out.append(native)
    return out


__all__ = [
    "ALERTS_ONLY_REVIEW", "ALERT_KIND_EXCLUSION", "ChatSources", "EVENT_ONLY_SENTENCE", "FALLBACK_SENTENCE",
    "DEMO_SIMULATOR_CHAT", "FIELD_ABSENT", "HuntSource", "INDICES_UNLISTED_REVIEW", "NOT_BROWSABLE",
    "NOT_ELASTICSEARCH_CHAT",
    "NOT_ELASTICSEARCH_REVIEW", "NO_EVENT_FEED_REVIEW", "NO_EVENT_SOURCE_GAP", "PUSH_GUIDE_PATH", "READINESS_NO_EVENT_FEED",
    "READINESS_NOT_ELASTICSEARCH", "READINESS_PUSH", "READINESS_SENTENCES", "RING_EMPTY_WINDOW_SENTENCE",
    "RING_FIELD_SENTENCE", "RING_KEEPS", "SKIP_REASONS", "readiness_sentence",
    "apply_kind", "chat_sources", "compile_context", "entity_clauses", "held_from_raw", "held_from_row",
    "is_elasticsearch", "prepare_native", "review_sources",
]

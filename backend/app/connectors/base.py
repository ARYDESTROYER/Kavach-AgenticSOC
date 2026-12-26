"""The connector SPI — one contract every log source plugs into.

A *connector* turns some external system into a stream of normalised
:class:`OCSFEvent` / :class:`RawEvent`. There are two physical shapes, sharing a
common base so the registry, the wizard and the engine treat them uniformly:

  * :class:`PullConnector` — we drive it (poll a search API on a durable cursor,
    or run an ad-hoc structured search). Elasticsearch, OpenSearch, Splunk,
    Sentinel, QRadar, Chronicle, SentinelOne, Wazuh-indexer, Defender-hunting.
  * :class:`PushReceiver` — it drives us (we run a listener / consume a broker /
    poll an object store and events arrive asynchronously). Webhook, syslog,
    Kafka, Event Hub, Pub/Sub, SQS, Kinesis, S3, OTLP, MQTT, …

Both expose a :class:`ConnectorManifest` describing their identity, the ingest
modes they support, and — crucially — the **auth/config fields** the first-run
wizard renders so an operator can "add the SIEM they wish" with no code change.
Every connector normalises to OCSF via :meth:`Connector.to_ocsf`.

The agents/engine NEVER see source-native records — only OCSF/RawEvent.
"""

from __future__ import annotations

import logging
from abc import ABC, abstractmethod
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any, Awaitable, Callable, Iterator, Literal

from pydantic import BaseModel, Field

from ..config import Preferences
from ..constants import IngestMode, SourceType
from ..models import Cursor, RawEvent
from ..ocsf import OCSFEvent, generic_to_ocsf
from .presets import ConnectorPreset

logger = logging.getLogger("tlsoc.connectors.base")


# --------------------------------------------------------------------------- #
# Wizard-facing metadata
# --------------------------------------------------------------------------- #
class AuthField(BaseModel):
    """One input the first-run wizard renders for a connector.

    ``secret`` fields are written to the secret store and surfaced in the UI as
    ``configured ✓`` only (never echoed back) — non-negotiable #10.

    CONTEXTUAL HELP (Wave 5 / F9; all additive/optional): besides the short ``help``
    tooltip text, a field may ship a ``help_link`` (a doc URL the wizard renders as a
    "Learn more" affordance), a ``help_code`` snippet (a copy-pasteable example —
    e.g. the exact ``POST /_security/api_key`` body to mint a scoped read-only key)
    and the ``help_code_language`` for that snippet. The frontend auto-chooses a
    popover over a tooltip when ``help`` is long OR a link/code is present.
    """

    key: str
    label: str
    type: str = "string"          # string|password|number|bool|select|textarea|multiselect
    required: bool = False
    secret: bool = False
    default: Any = None
    options: list[str] | None = None
    help: str = ""
    help_link: str = ""           # doc URL ("Learn more"), or ""
    help_code: str = ""           # copy-pasteable example snippet, or ""
    help_code_language: str = "yaml"  # language hint for help_code (yaml|json|bash|...)
    placeholder: str = ""
    group: str = "Connection"     # wizard section grouping
    # Round 21 (KGD-D11): the Console may offer to generate this secret ("token": 32 random
    # bytes, base64url). "" offers nothing. Additive; plugin manifests leave it unset.
    generate: Literal["", "token"] = ""


class ConnectorManifest(BaseModel):
    """Self-description of a connector (drives discovery + the wizard)."""

    source_type: SourceType
    display_name: str
    category: str = "siem"        # siem|edr_xdr|transport|queue|object_store|file
    version: str = "1.0.0"
    description: str = ""
    ingest_modes: list[IngestMode] = Field(default_factory=list)
    query_language: str = "kuery"  # native query language for provenance/deep-links
    capabilities: list[str] = Field(default_factory=list)  # poll|search|fetch_by_ids|subscribe|aggregate|test|browse
    # "browse" advertises operator log browsing (GET /api/sources/{id}/logs and the
    # /api/logs fan-out); the registry auto-augments push receivers with it.
    auth_fields: list[AuthField] = Field(default_factory=list)
    config_fields: list[AuthField] = Field(default_factory=list)
    docs_url: str | None = None
    requires_pip: list[str] = Field(default_factory=list)   # optional deps for this connector
    # A concise Markdown "how to add this source" guide (Wave 5 / F9), rendered in the
    # wizard alongside the field form. Step list: where to find the URL/credential,
    # how to scope a READ-ONLY key (never kibana_system / the elastic superuser, #1),
    # which index/topic/endpoint to point at. Additive/optional — empty by default.
    # Round 21 (KGD-D7): plain numbered text, one ``N. `` step per line, with only
    # ``**UI name**`` and `` `code` `` marks; the Console renders it as text, never markup.
    setup_help: str = ""
    # Round 21 (KGD-D6): whether this backend can read the source. "not_yet": the connector is
    # registered but its reads fail (OpenSearch and the Wazuh indexer speak a different key
    # scheme). The Console says so on the connection form and in the catalogue.
    read_support: Literal["supported", "not_yet"] = "supported"
    # Round 21 (SRC part 1): vendor presets over this connector, attached by the
    # registry (``connectors/presets.py``; each manifest holds its own copies). Empty
    # for a plugin connector and on a server older than 0.2.2.
    presets: list[ConnectorPreset] = Field(default_factory=list)


class ConnectionTest(BaseModel):
    """Result of a wizard 'Test connection' click."""

    ok: bool
    message: str = ""
    mode: str | None = None              # "read_only" | "full" | None
    sample_count: int | None = None
    cluster_monitor: bool | None = None  # optional extra signal — NEVER the pass/fail gate
    detail: dict[str, Any] = Field(default_factory=dict)


# --------------------------------------------------------------------------- #
# Query IR + results (the seam that replaces pass-through ES DSL)
# --------------------------------------------------------------------------- #
class StructuredQuery(BaseModel):
    """Source-neutral query the agent's es_query tool emits.

    Each connector compiles this to its dialect (ES/OpenSearch DSL, SPL, KQL,
    AQL, UDM). The LLM never emits raw DSL — only this structured shape.
    """

    ip: str | None = None
    user: str | None = None
    host: str | None = None
    rule: str | None = None
    severity_gte: float | None = None
    contains: str | None = None
    ids: list[str] = Field(default_factory=list)
    time_from: str | None = None      # "now-24h" or ISO
    time_to: str | None = None        # "now" or ISO
    size: int = 50
    sort_desc: bool = True            # newest first for ad-hoc search
    # Round 18 (LOGQ SPEC §5): a server-side deadline for an ad-hoc read, written by the
    # Elasticsearch family as the body ``timeout`` so a slow shard answers part of its
    # data (a lower bound) instead of the whole read timing out. ``None`` (the default)
    # leaves every existing body unchanged; other connectors ignore it.
    timeout_ms: int | None = None


class QueryRendering(BaseModel):
    """Provenance: the native query a connector ran (for audit + UI deep-links)."""

    query: str
    language: str = "kuery"
    data_view: str = ""
    time_from: str | None = None
    time_to: str | None = None
    deep_link: str | None = None       # link into the source's own UI (optional)
    # The fields a free-text ``contains`` filter was actually matched against.
    # Empty means "not a field-scoped search" — either no free text was supplied, or
    # the connector matches the whole record (the demo adapters do). It exists so a
    # zero-hit free-text query can never be read back as proof the data is absent:
    # the agent is told WHICH fields could have matched, and therefore which could
    # not. See ``app/evidence_fields.py`` for how the list is derived.
    fields_searched: list[str] = Field(default_factory=list)
    # Round 18 (LOGQ SPEC §2, §5): the native request body a connector sent (the Query
    # DSL an analyst can copy), the role fields an entity was matched on, and the fields
    # it could not be matched on with the reason (absent, a type that cannot hold it).
    # Never sent to a model; empty for a connector that does not report them.
    dsl: dict[str, Any] | None = None
    entity_fields: list[str] = Field(default_factory=list)
    entity_skipped: list[dict[str, str]] = Field(default_factory=list)


class SearchResult(BaseModel):
    events: list[RawEvent] = Field(default_factory=list)
    total: int = 0
    rendering: QueryRendering | None = None
    raw: dict[str, Any] | None = None  # native response, for debugging only


# --------------------------------------------------------------------------- #
# Round 18 (LOGQ SPEC §7): the query a read SENT, recorded before the send
# --------------------------------------------------------------------------- #
# A chat log tool audits one row per source read with the query it ran. A source that
# times out or fails never returns its ``QueryRendering``, so a connector notes the
# query it is about to send into the read record the caller is watching (a no-op when
# nobody watches). Reads run in their own tasks, which copy this context, so each read
# fills its own record.
_SENT_QUERY: ContextVar[dict[str, Any] | None] = ContextVar("connector_sent_query", default=None)
_SENT_QUERY_CHARS = 4_000


@contextmanager
def watch_sent_query(record: dict[str, Any]) -> Iterator[dict[str, Any]]:
    """Let the connector calls inside the block note the query they send into
    ``record`` (its ``query`` and ``language`` keys; the first query noted stays)."""
    token = _SENT_QUERY.set(record)
    try:
        yield record
    finally:
        _SENT_QUERY.reset(token)


def note_sent_query(query: Any, language: str = "kuery") -> None:
    """Record the query a connector is about to send (bounded) in the watched read
    record, unless the record already holds one. Never raises."""
    record = _SENT_QUERY.get()
    if record is None or record.get("query") or not query:
        return
    try:
        record["query"] = str(query)[:_SENT_QUERY_CHARS]
        record["language"] = "kql" if str(language).lower() in ("kuery", "kql") else str(language)[:16]
    except Exception:  # noqa: BLE001 (an audit convenience never fails a read)
        return


def watched_read_record() -> dict[str, Any] | None:
    """The read record the current task watches (:func:`watch_sent_query`), if any."""
    return _SENT_QUERY.get()


# --------------------------------------------------------------------------- #
# Round 20 (LOGS SPEC 4.5, LOGS-D5): the send seam. Every log read an agent can make
# announces itself here before the request leaves (``announce_send``): the query is noted
# (as above), a metered send under a read class outside ``read_scope`` is refused
# (``ReadNotScoped``, fail closed), and the caller's ``before_send`` callback (the audit row
# written BEFORE the send, R20-D5) runs once per read record. People's own reads and the
# poller set no read class and no callback, so for them this is ``note_sent_query``.
# --------------------------------------------------------------------------- #
#: ``(source_id, read record, query, language)``: awaited before the first request of a read.
BeforeSend = Callable[[str | None, dict[str, Any], str | None, str], Awaitable[None]]


class ReadNotScoped(Exception):
    """A metered send under a read class whose source holds no permit (a programming error:
    every agent read enters ``engine.source_read_limiter.read_scope`` first). Nothing is sent."""


class AuditWriteFailed(Exception):
    """The audit row a read writes before its send could not be written: the read is not sent."""

    sentence = "Not read: the audit log could not be written."


_BEFORE_SEND: ContextVar[BeforeSend | None] = ContextVar("connector_before_send", default=None)
#: The read class of the running task (``chat``, ``investigation``, ``review``) and its optional
#: monotonic deadline; ``None`` for an unclassed read (people's reads, the poller).
_READ_CLASS: ContextVar[tuple[str, float | None] | None] = ContextVar("connector_read_class", default=None)
#: The source ids the running task holds a read permit for (``read_scope``).
_PERMITTED: ContextVar[frozenset[str] | None] = ContextVar("connector_read_permitted", default=None)


@contextmanager
def before_send_scope(callback: BeforeSend) -> Iterator[None]:
    """Run ``callback`` before the first request of every read inside the block."""
    token = _BEFORE_SEND.set(callback)
    try:
        yield
    finally:
        _BEFORE_SEND.reset(token)


def current_before_send() -> BeforeSend | None:
    return _BEFORE_SEND.get()


@contextmanager
def read_class_context(cls: str, deadline: float | None = None) -> Iterator[None]:
    """Set the task's read class (the limiter's ``read_class_scope`` is the public name)."""
    token = _READ_CLASS.set((str(cls), deadline))
    try:
        yield
    finally:
        _READ_CLASS.reset(token)


def current_read_class_info() -> tuple[str, float | None] | None:
    return _READ_CLASS.get()


@contextmanager
def permitted_source(source_id: str | None) -> Iterator[None]:
    """Mark ``source_id`` as holding a read permit for the code inside the block."""
    held = _PERMITTED.get() or frozenset()
    token = _PERMITTED.set(held | {str(source_id or "")})
    try:
        yield
    finally:
        _PERMITTED.reset(token)


def source_permitted(source_id: str | None) -> bool:
    return str(source_id or "") in (_PERMITTED.get() or frozenset())


async def announce_send(query: Any, language: str = "kuery", *, source_id: str | None,
                        metered: bool = True) -> None:
    """Announce one request a connector is about to send (Round 20, LOGS-D5).

    1. note the query in the watched read record (:func:`note_sent_query`, as before);
    2. a ``metered`` send while a read class is set, for a source that holds no permit from
       ``read_scope``, raises :class:`ReadNotScoped` (nothing is sent);
    3. when a ``before_send`` callback is set, await it once per watched read record (the
       record's ``_announced`` key marks it), so paging, the aggregate retry, composite pages
       and an exact recount ride on the read's one row; without a watched record it runs for
       this send alone.

    :class:`AuditWriteFailed` (and anything else the callback raises) propagates: the
    request is not sent."""
    note_sent_query(query, language)
    if metered and _READ_CLASS.get() is not None and not source_permitted(source_id):
        raise ReadNotScoped(f"a metered read of {source_id!r} was sent outside read_scope")
    callback = _BEFORE_SEND.get()
    if callback is None:
        return
    record = _SENT_QUERY.get()
    text = str(query)[:_SENT_QUERY_CHARS] if query else None
    lang = "kql" if str(language).lower() in ("kuery", "kql") else str(language)[:16]
    if record is None:
        await callback(source_id, {}, text, lang)
        return
    if record.get("_announced"):
        return
    await callback(source_id, record, text, lang)
    record["_announced"] = True


# --------------------------------------------------------------------------- #
# Optional EXACT aggregation (chat revamp SPEC §5.3, the ``log_stats`` tool).
#
# Facets computed over a bounded newest-N page describe that page, not the whole
# result (see ``app/tools/es_query.py``). A connector whose backend can count natively
# implements :meth:`PullConnector.aggregate` and the chat tool labels its numbers
# ``basis: exact``; every other connector inherits the ``None`` default and the tool
# falls back to a newest-N sample that states its coverage.
# --------------------------------------------------------------------------- #
# Logical group-by fields the chat ``log_stats`` tool may ask for → the Preferences
# attribute holding the source's physical field name (``None`` = a fixed ECS path).
AGGREGATE_FIELDS: dict[str, str | None] = {
    "ip": "source_ip_field",
    "user": "user_field",
    "host": "host_field",
    "rule": "rule_field",
    "rule_name": "rule_name_field",
    "severity": "severity_field",
    "action": None,
}
# Fields with a fixed physical path whatever the field mapping says. Round 18 (LOGQ
# SPEC §4) adds fixed logical names for the chat tools, each a fixed ECS path (or the
# source's own ``config.aggregate_fields`` overlay), never a model-chosen path. They are
# NOT in :data:`AGGREGATE_FIELDS`, whose keys are the runbook lookups' logical names.
_FIXED_AGGREGATE_PATHS: dict[str, str] = {
    "action": "event.action",
    "dest_ip": "destination.ip",
    "src_ip_any": "source.ip",
    "dest_port": "destination.port",
    "domain": "url.domain",
    "dns": "dns.question.name",
    "url_path": "url.path",
    "process": "process.name",
    "parent_process": "process.parent.name",
    "hash": "file.hash.sha256",
    "outcome": "event.outcome",
    "category": "event.category",
    "country": "source.geo.country_iso_code",
    "user_agent": "user_agent.original",
}
#: The Round 18 group fields (beside the seven historical ones). A call that uses one
#: reads the source's field capabilities so a field it lacks reads "not available in
#: this source" instead of an empty exact list (LOGQ SPEC §4).
EXTENDED_GROUP_FIELDS: tuple[str, ...] = (
    "dest_ip", "src_ip_any", "dest_port", "domain", "dns", "url_path", "process",
    "parent_process", "hash", "outcome", "category", "country", "user_agent",
)
#: The entity role split (a ``filters`` aggregation, one bucket per "matched as"
#: label; an entity call only, LOGQ SPEC §4). Its buckets overlap.
MATCHED_AS_FIELD = "matched_as"
# Time-bucket widths the tool may request (block ``TimeBucket`` vocabulary).
AGGREGATE_INTERVALS: tuple[str, ...] = ("1m", "5m", "15m", "1h", "6h", "1d", "1w")


#: Round 20 (LOGS SPEC 4.8): the record kind split (a ``filters`` aggregation over each kind's
#: concrete indices, ``engine.record_kind.KindIndices``); its buckets do not overlap.
RECORD_KIND_FIELD = "record_kind"


def is_extended_group_field(logical: str) -> bool:
    return logical in EXTENDED_GROUP_FIELDS or logical in (MATCHED_AS_FIELD, RECORD_KIND_FIELD)


def aggregate_field(prefs: Preferences, logical: str, overlay: Any = None) -> str | None:
    """The physical field for a logical group-by name under ``prefs`` (already the
    source's effective prefs), or ``None`` for an unknown name. ``overlay`` is the
    source's ``{logical: path}`` override for the Round 18 fixed fields (a Wazuh
    source's ``dest_ip`` is ``data.dstip``); an invalid path in it is ignored."""
    if logical in _FIXED_AGGREGATE_PATHS:
        if isinstance(overlay, dict) and logical in EXTENDED_GROUP_FIELDS:
            from .entity_fields import valid_field_path

            path = overlay.get(logical)
            if valid_field_path(path):
                return str(path)
        return _FIXED_AGGREGATE_PATHS[logical]
    attr = AGGREGATE_FIELDS.get(logical)
    if not attr:
        return None
    value = getattr(prefs, attr, None)
    return str(value) if isinstance(value, str) and value else None


def group_field_paths(prefs: Preferences, overlay: Any = None) -> list[str]:
    """Every physical path of the Round 18 group fields under ``prefs`` (a capability
    read covers them and their ``.keyword`` sub-fields)."""
    out: list[str] = []
    for logical in EXTENDED_GROUP_FIELDS:
        path = aggregate_field(prefs, logical, overlay)
        if path and path not in out:
            out.append(path)
    return out


class AggregateBucket(BaseModel):
    """One bucket: a group value (or an ISO-8601 UTC bucket start) and its count."""

    key: str
    count: int = 0


class AggregateResult(BaseModel):
    """What :meth:`PullConnector.aggregate` returns.

    ``total`` is the EXACT number of events matching the query. ``groups`` maps each
    requested logical field to its top-N buckets (count descending) and ``other`` to
    the matching events outside those buckets. ``distinct`` is the backend's distinct
    count, which Elasticsearch/OpenSearch approximate above a few thousand values
    (HyperLogLog), so a caller labels it approximate. ``over_time`` holds the time
    buckets (ascending, empty buckets included where the backend supplies them) and
    ``matrix`` optionally the over-time buckets per top value of the FIRST group-by
    field. ``rendering`` is the native query, for audit and the UI."""

    total: int = 0
    groups: dict[str, list[AggregateBucket]] = Field(default_factory=dict)
    other: dict[str, int] = Field(default_factory=dict)
    distinct: dict[str, int] = Field(default_factory=dict)
    over_time: list[AggregateBucket] = Field(default_factory=list)
    interval: str | None = None
    matrix: dict[str, list[AggregateBucket]] | None = None
    rendering: QueryRendering | None = None
    # Round 18 (LOGQ SPEC §4): the earliest and latest matching event (ISO-8601 UTC,
    # when asked for), the group fields this source does not have (never an empty
    # exact list) and the groups whose buckets overlap (``matched_as``: one event can
    # hold a value as a source and as a host).
    first_seen: str | None = None
    last_seen: str | None = None
    #: ``{logical field: reason}``: ``not in this source`` (the data view has no such
    #: field, or none it can count) or ``no value in the matching events``.
    unavailable: dict[str, str] = Field(default_factory=dict)
    overlapping: list[str] = Field(default_factory=list)


# Async callback a PushReceiver invokes for each batch of normalised events.
EmitFn = Callable[[list[RawEvent]], Awaitable[None]]


# --------------------------------------------------------------------------- #
# The connector hierarchy
# --------------------------------------------------------------------------- #
class Connector(ABC):
    """Common base: identity + normalisation. Never instantiated directly."""

    source_type: SourceType

    def __init__(self, config: dict[str, Any] | None = None, connector_id: str | None = None) -> None:
        self.config = config or {}
        self.connector_id = connector_id or self.source_type.value

    @classmethod
    @abstractmethod
    def manifest(cls) -> ConnectorManifest:
        """Static self-description (does NOT require an instance/credentials)."""

    def to_ocsf(self, raw: dict[str, Any], prefs: Preferences) -> OCSFEvent:
        """Normalise one source-native record to OCSF.

        Default: best-effort generic mapping. Source-specific connectors override
        with a precise mapper (e.g. the Elastic connector uses ``ecs_to_ocsf``).
        """
        return generic_to_ocsf(raw, prefs, source_type=self.source_type, connector_id=self.connector_id)

    async def test_connection(self, prefs: Preferences) -> ConnectionTest:
        """Validate auth/reachability for the wizard. Default: best-effort ping."""
        try:
            ok = await self.ping()  # type: ignore[attr-defined]
            return ConnectionTest(ok=bool(ok), message="OK" if ok else "unreachable")
        except Exception as exc:  # noqa: BLE001
            return ConnectionTest(ok=False, message=str(exc))

    async def close(self) -> None:  # noqa: D401 — optional resource cleanup
        return None


class PullConnector(Connector):
    """A source we POLL on a durable cursor and run ad-hoc structured searches on."""

    @abstractmethod
    async def ping(self) -> bool: ...

    @abstractmethod
    async def poll(self, prefs: Preferences, cursor: Cursor, from_millis: int) -> list[RawEvent]:
        """Return in-scope events at/after ``from_millis`` (inclusive lower bound),
        time-ascending. The poller advances the cursor and dedups; the connector
        only fetches. ``cursor`` is provided for connectors whose API needs an
        opaque continuation token (timestamp connectors can ignore it)."""

    @abstractmethod
    async def search(self, prefs: Preferences, query: StructuredQuery) -> SearchResult:
        """Run a structured ad-hoc search (backs the es_query tool)."""

    @abstractmethod
    async def fetch_by_ids(self, prefs: Preferences, ids: list[str], size: int) -> SearchResult:
        """Fetch specific events by source-native id (Surface-2 row click)."""

    async def aggregate(
        self,
        prefs: Preferences,
        query: StructuredQuery,
        group_by: list[str] | tuple[str, ...] = (),
        interval: str | None = None,
        top_n: int = 10,
    ) -> AggregateResult | None:
        """OPTIONAL exact counts for ``query`` (chat revamp SPEC §5.3): top-``top_n``
        values per logical ``group_by`` field (:data:`AGGREGATE_FIELDS`), distinct
        counts and a time histogram at ``interval``. Read-only, like ``search``.

        The default returns ``None`` — "this source cannot count natively" — and the
        caller falls back to a newest-N sample that says so. An implementation must
        also return ``None`` (never raise) on any failure, so a broken aggregation
        degrades to the sample path rather than failing the lookup."""
        return None


class PushReceiver(Connector):
    """A source that PUSHES to us: an HTTP/syslog listener, a broker consumer, or
    an object-store poller. ``start`` runs until ``stop``; each normalised batch is
    delivered via the ``emit`` callback (which feeds the same correlate→risk→LLM
    pipeline the poller feeds)."""

    #: Optional durable-cursor IO, injected by AppState from the CursorStore keyed by
    #: this receiver's connector_id. Object-store / stream receivers use it to persist
    #: their last-processed marker so a restart resumes instead of losing data or
    #: re-processing from the configured start (audit #7). None → no persistence
    #: (unit tests, route-driven receivers).
    _cursor_load: Callable[[], Awaitable[Cursor]] | None = None
    _cursor_save: Callable[[Cursor], Awaitable[None]] | None = None

    def attach_cursor_io(
        self,
        *,
        load: Callable[[], Awaitable[Cursor]],
        save: Callable[[Cursor], Awaitable[None]],
    ) -> None:
        """Wire durable cursor persistence for this receiver instance."""
        self._cursor_load = load
        self._cursor_save = save

    async def load_cursor(self) -> Cursor | None:
        """Load this receiver's durable cursor (None if no IO is attached). Never raises."""
        if self._cursor_load is None:
            return None
        try:
            return await self._cursor_load()
        except Exception as exc:  # noqa: BLE001 — degrade to cold start, never crash
            logger.warning("cursor load failed for %s: %s", self.connector_id, exc)
            return None

    async def save_cursor(self, cursor: Cursor) -> None:
        """Persist this receiver's durable cursor (no-op if no IO is attached). Never raises."""
        if self._cursor_save is None:
            return
        try:
            await self._cursor_save(cursor)
        except Exception as exc:  # noqa: BLE001 — best-effort; a persist glitch must not stall
            logger.warning("cursor save failed for %s: %s", self.connector_id, exc)

    @abstractmethod
    async def start(self, emit: EmitFn, prefs: Preferences) -> None: ...

    @abstractmethod
    async def stop(self) -> None: ...

    def parse(self, payload: bytes | str | dict[str, Any], prefs: Preferences) -> list[RawEvent]:
        """Parse a raw pushed payload into normalised RawEvents.

        Concrete receivers override this with their transport's framing/format
        handling; the engine and tests can call it directly (no socket needed),
        which is how receivers stay unit-testable. Default: treat the payload as a
        single JSON object/record."""
        raise NotImplementedError

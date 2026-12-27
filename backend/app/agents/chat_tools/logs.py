"""Log tools: ``search_logs`` and ``log_stats`` (chat revamp SPEC §5.3).

Both read the log surface through the connector layer only (read-only key, #1) and
hand a model AGGREGATES: counts, top-N values and at most five sample rows of nine
identity keys, with the basis and coverage stated (#7). The full row table, the
native query and the charts are deterministic artifacts the model never receives.

Source selection never widens the request (§4.8.4): a source the request selected
is the only one read (a different ``source_id`` from the model is ignored and the
observation says so); otherwise the model may name one source, or read every
browse-capable source at once (``all_sources``, the default when more than one
exists) through the shared scatter-gather in :mod:`app.engine.log_rows` with
per-source timeouts and partial success reported in ``coverage``.

``log_stats`` counts EXACTLY through ``PullConnector.aggregate`` where a source
supports it (Elasticsearch, OpenSearch, Wazuh) and otherwise falls back to the
newest 200 events per source, labelled ``basis: newest_n`` with its coverage. Push
sources' live-tail rings (mode ``buffer``) ignore query filters, so their rows are
filtered here and the coverage says the ring only holds recent events.

A search's match total is only exact when the backend says so: Elasticsearch and
OpenSearch stop counting at 10,000 by default (``hits.total.relation == "gte"``).
Such a total is presented as "at least 10,000" (G4) unless one ``size: 0`` count
through ``aggregate()`` (``track_total_hits: true``) can make it exact.

Round 14 (SPEC §4.6, §4.7):

* A ``rule`` filter matches ANY rule identity of an event (its rule field, its rule
  name, the suite rule it is classified as), exactly as the Logs page's "Rule is"
  filter does: the Elastic-family connectors compile it natively
  (``connectors.elastic.LogFilterQuery``), every other source reads it through its
  own filtered reader (:class:`app.engine.log_rows.BrowseTarget.filtered`). A
  rule-filtered answer can therefore carry its exact "Open in Logs" view.
* A rule or rule name value in ``log_stats`` carries a ``drill`` ref built here to the
  rule sheet (``{"page": "rule"}``), never by the model.
* ``group_by`` severity is a severity BREAKDOWN (``categories`` with ``kind:
  "severity"``): every raw value is projected through its OWN source's ceiling before
  sources are merged, into the five named levels in fixed order (zeros included), each
  with its share, trend, rules (exact through a composite aggregation where the source
  can count, else the newest 200 per source, said so) and a Logs drill per level.
"""

from __future__ import annotations

import asyncio
import contextlib
import inspect
import json
import logging
import math
import re
import time
from collections import Counter
from contextvars import ContextVar
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, AsyncIterator, ClassVar, Iterator, Literal, Mapping, Sequence

from pydantic import Field, field_validator

from ...config import ChatAgentConfig
from ...connectors.base import (
    EXTENDED_GROUP_FIELDS,
    MATCHED_AS_FIELD,
    RECORD_KIND_FIELD,
    AuditWriteFailed,
    StructuredQuery,
    announce_send,
    watch_sent_query,
)
from ...connectors.entity_fields import (
    LABEL_WORDS,
    SKIP_ABSENT,
    SKIP_CIDR,
    EntityMatch,
    entity_fields_for,
    event_entity_roles,
    identity_for,
    matched_as_text,
    validate_entity,
)
from ...constants import DEFAULT_SEVERITY_SCALE_MAX
from ...engine.log_rows import (
    MODULE_RULE_FIELD,
    FilteredRead,
    is_module_rule,
    is_simulator,
    kind_indices_for,
    module_rule,
)
from ...engine.log_rows import (
    BrowseTarget,
    LogFilter,
    capture_renderings,
    clamp_per_source_timeout,
    event_rule_identities,
    fan_out,
    feed_rule_fields,
    log_message,
)
from ...engine.severity_levels import SeverityTally, level_of_raw, level_ranges, source_scale_max
from ...engine.record_kind import kind_label, kinds_sentence, normalise_kind_filter, record_kind_of
from ...engine.source_read_limiter import SourceBusy, read_scope
from ...utils import dotted_get
from .base import Artifact, ChatTool, ChatToolContext, ToolOutcome
from .common import (
    EMPTY_VALUE_LABEL,
    LOGS_UNEXPRESSIBLE_FILTERS,
    SEVERITY_LEVELS,
    answered_by_kind,
    SeverityLevelCounts,
    ToolInput,
    Window,
    align_to_bucket,
    coarsen_counts,
    column,
    current_call,
    entity_log_opts,
    finite,
    fmt_int,
    kpi,
    millis_to_iso,
    none_if_blank,
    parse_input,
    resolve_window,
    rule_drill,
    severity_categories,
    severity_drill,
    severity_sample_caption,
    text,
    visible_text,
    window_input,
)
from .periods import (
    Period,
    comparison_caption,
    comparison_data,
    comparison_observation,
    comparison_row,
    normalise_compare,
    resolve_periods,
)

from .stats import AGGREGATE_TOOL_TIMEOUT_S

logger = logging.getLogger("tlsoc.agents.chat_tools.logs")

GroupField = Literal[
    "ip", "user", "host", "rule", "rule_name", "severity", "action",
    # Round 18 (LOGQ SPEC §4): fixed logical names, never a model-chosen path.
    "dest_ip", "src_ip_any", "dest_port", "domain", "dns", "url_path", "process", "parent_process",
    "hash", "outcome", "category", "country", "user_agent", "matched_as",
    # Round 20 (LOGS SPEC 4.8): the record kind split (alert, event, undeclared).
    "record_kind",
]
GROUP_FIELDS: tuple[str, ...] = (
    "ip", "user", "host", "rule", "rule_name", "severity", "action", *EXTENDED_GROUP_FIELDS, MATCHED_AS_FIELD,
    RECORD_KIND_FIELD,
)
# Engine labels for the categories artifacts (fixed per field, so header-safe). A title that
# names what it counts ("Records by severity") is the default for a count that may span kinds;
# :func:`group_title` names alerts or events instead when every counted record is of that kind
# (Round 20, CHATUI review X6, R20-D4).
GROUP_TITLES: dict[str, str] = {
    "ip": "Top source IPs", "user": "Top users", "host": "Top hosts",
    "rule": "Top rules", "rule_name": "Top rule names", "severity": "Records by severity",
    "action": "Top actions",
    "dest_ip": "Top destination IPs", "src_ip_any": "Top source IPs (ECS)", "dest_port": "Top destination ports",
    "domain": "Top domains", "dns": "Top DNS queries", "url_path": "Top URL paths", "process": "Top processes",
    "parent_process": "Top parent processes", "hash": "Top file hashes", "outcome": "Records by outcome",
    "category": "Records by category", "country": "Top source countries", "user_agent": "Top user agents",
    "matched_as": "Matched as", "record_kind": "Records by kind",
}
#: The group fields whose title names the counted records ("Alerts by severity").
_COUNTED_TITLE_FIELDS: dict[str, str] = {"severity": "severity", "outcome": "outcome", "category": "category"}


def group_title(field: str, noun: str = "records") -> str:
    """Round 20 (CHATUI review X6): the categories title of ``field`` in the noun of what was
    counted (``noun`` from :func:`observation_noun`): "Alerts by severity", "Records by outcome";
    every other field keeps its fixed title ("Top hosts")."""
    by = _COUNTED_TITLE_FIELDS.get(field)
    if by is None:
        return GROUP_TITLES.get(field, field)
    return f"{noun[:1].upper()}{noun[1:]} by {by}"
DISTINCT_LABELS: dict[str, str] = {
    "ip": "Distinct source IPs", "user": "Distinct users", "host": "Distinct hosts",
    "rule": "Distinct rules", "rule_name": "Distinct rule names",
    "severity": "Distinct severities", "action": "Distinct actions",
    "dest_ip": "Distinct destination IPs", "src_ip_any": "Distinct source IPs (ECS)",
    "dest_port": "Distinct destination ports", "domain": "Distinct domains", "dns": "Distinct DNS queries",
    "url_path": "Distinct URL paths", "process": "Distinct processes", "parent_process": "Distinct parent processes",
    "hash": "Distinct file hashes", "outcome": "Distinct outcomes", "category": "Distinct categories",
    "country": "Distinct countries", "user_agent": "Distinct user agents", "matched_as": "Roles matched",
    "record_kind": "Record kinds",
}
#: Round 18: where a sampled row reads each extended group field (the source's own
#: ECS path first, then native shapes a push ring or a Demo adapter keeps).
_EXTENDED_ROW_PATHS: dict[str, tuple[str, ...]] = {
    "dest_ip": ("destination.ip", "dest_ip", "dst_ip", "data.dstip", "dst_endpoint.ip"),
    "src_ip_any": ("source.ip", "src_ip", "data.srcip", "src_endpoint.ip"),
    "dest_port": ("destination.port", "dest_port", "dst_port", "dstport", "data.dstport", "dst_endpoint.port"),
    "domain": ("url.domain", "destination.domain", "domain"),
    "dns": ("dns.question.name", "query"),
    "url_path": ("url.path", "uri_path", "url"),
    "process": ("process.name", "process_name"),
    "parent_process": ("process.parent.name", "parent_process_name"),
    "hash": ("file.hash.sha256", "sha256", "data.sha256"),
    "outcome": ("event.outcome", "outcome", "result"),
    "category": ("event.category", "category"),
    "country": ("source.geo.country_iso_code", "country"),
    "user_agent": ("user_agent.original", "http_user_agent", "useragent"),
}
#: The reason a field without values is "not available" in a sampled source.
_NO_SAMPLED_VALUE = "no value in the sampled events"
#: Round 18: an entity call reads the last 7 days unless asked (LOGQ SPEC §5), and a
#: default window that matched nothing widens once to 30 days.
ENTITY_DEFAULT_WINDOW = "now-7d"
ENTITY_WIDE_WINDOW = "now-30d"
#: The entity table search tracks hits to this bound; exact totals come from an
#: aggregate (long budget), so a busy address is never counted inside the browse timeout.
ENTITY_TRACK_TOTAL_HITS = 10_000
#: An entity search on a source that cannot match it natively reads this many of the
#: newest events in the window, then keeps the matching ones (a stated sample).
_ENTITY_SCAN = 200
INTERVAL_SECONDS: dict[str, int] = {
    "1m": 60, "5m": 300, "15m": 900, "1h": 3_600, "6h": 21_600, "1d": 86_400, "1w": 604_800,
    # Calendar periods (nominal widths, for the point budget only): their real bounds
    # are cut by ``engine.time_windows`` in the operator timezone (Round 12, P0-5).
    "1M": 2_629_746, "1q": 7_889_238, "1y": 31_556_952,
}
#: Calendar bucket widths → the ``engine.time_windows`` unit (ISO weeks on Monday).
CALENDAR_UNITS: dict[str, str] = {"1w": "week", "1M": "month", "1q": "quarter", "1y": "year"}
INTERVAL_CHOICES = ("auto", "5m", "15m", "1h", "6h", "1d", "1w", "1M", "1q", "1y")
_INTERVAL_ALIASES = {
    "hourly": "1h", "hour": "1h", "daily": "1d", "day": "1d", "weekly": "1w", "week": "1w",
    "monthly": "1M", "month": "1M", "quarterly": "1q", "quarter": "1q", "yearly": "1y", "year": "1y",
    "annual": "1y", "1mo": "1M",
}
_FILTER_KEYS = ("entity", "entity_kind", "entity_role", "ip", "user", "host", "rule", "severity_gte", "contains",
                "record_kind", "where")
# Round 20 (LOGS-D11, chat-revamp SPEC amendment A75): every sample row names its
# ``record_kind`` (alert, event, undeclared), so a sample row has ten keys.
_SAMPLE_KEYS = ("ts", "source", "ip", "user", "host", "rule", "rule_name", "severity", "action", "record_kind")
# Round 18 (chat-revamp SPEC amendment A74): an entity call's sample rows carry
# "matched as" and the counterpart instead of the source and the rule name; Round 20 adds
# ``record_kind`` (ten keys; ``kind`` stays the entity's kind).
_ENTITY_SAMPLE_KEYS = ("ts", "matched_as", "counterpart", "ip", "user", "host", "rule", "severity", "action",
                       "record_kind")
_SAMPLE_ROWS = 5
_TOP_FACETS = 5
_STATS_SAMPLE = 200
_MAX_SERIES_POINTS = 200
_MAX_HEATMAP_X = 48
_MAX_HEATMAP_Y = 10
_DEFAULT_SOURCE_TIMEOUT = 8.0
# The chat lookup budget when no ``chat_agent`` block is configured: the model's own
# default (45 s since Round 14), never a stale literal.
_DEFAULT_TOOL_TIMEOUT_S = float(ChatAgentConfig.model_fields["tool_timeout_s"].default)
# The sparkline widths a severity trend is cut in (SPEC §4.7.2: at most 24 points over
# the window), fixed and epoch-aligned in UTC like the connectors' fixed intervals.
_TREND_WIDTHS: tuple[tuple[str, int], ...] = (
    ("5m", 300), ("15m", 900), ("30m", 1_800), ("1h", 3_600), ("3h", 10_800), ("6h", 21_600),
    ("12h", 43_200), ("1d", 86_400), ("2d", 172_800), ("7d", 604_800), ("14d", 1_209_600),
    ("30d", 2_592_000), ("90d", 7_776_000), ("365d", 31_536_000),
)
_TREND_POINTS = 24
# Elasticsearch/OpenSearch count hits exactly only up to this many by default; past
# it ``hits.total`` is ``{"value": 10000, "relation": "gte"}``.
ES_TOTAL_CAP = 10_000


# --------------------------------------------------------------------------- #
# Inputs.
# --------------------------------------------------------------------------- #
class _LogFilters(ToolInput):
    # Round 18 (LOGQ SPEC §5): one entity on every role field of its kind. ``ip``,
    # ``user`` and ``host`` keep their one-field meaning (the source's mapped field).
    entity: str | None = Field(default=None, max_length=2048)
    entity_kind: str | None = Field(default=None, max_length=16)
    entity_role: str | None = Field(default=None, max_length=16)
    ip: str | None = Field(default=None, max_length=128)
    user: str | None = Field(default=None, max_length=256)
    host: str | None = Field(default=None, max_length=256)
    rule: str | None = Field(default=None, max_length=256)
    severity_gte: float | None = Field(default=None, ge=0, le=1000)
    contains: str | None = Field(default=None, max_length=200)
    time_from: str | None = Field(default=None, max_length=40)
    time_to: str | None = Field(default=None, max_length=40)
    # Round 12 (SPEC D7): all time, now-90d, now-6M, calendar periods, ISO ranges.
    window: str | dict[str, Any] | None = None
    source_id: str | None = Field(default=None, max_length=128)
    all_sources: bool | None = None
    # Round 20 (LOGS SPEC 4.8, R20-D4): read only alerts, only event logs, or only records whose
    # feed declares no role. ``any`` is no filter.
    record_kind: Literal["alert", "event", "undeclared"] | None = None
    # Round 20 (HUNT-D27): conditions in the filter grammar over the model field list (``@role``,
    # ``@source`` and ``@feed`` refused), compiled for one Elasticsearch source with bound values.
    where: str | None = Field(default=None, max_length=2048)

    @field_validator("ip", "user", "host", "rule", "contains", "time_from", "time_to", "source_id",
                     "entity", "entity_kind", "entity_role", "where", mode="before")
    @classmethod
    def _blank(cls, value: Any) -> Any:
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            value = str(value)
        return none_if_blank(value)

    @field_validator("record_kind", mode="before")
    @classmethod
    def _record_kind(cls, value: Any) -> Any:
        return normalise_kind_filter(none_if_blank(value))

    def entity_match(self) -> EntityMatch | str | None:
        """The validated entity, an engine-template error, or ``None`` (no entity)."""
        if self.entity is None:
            if self.entity_kind is not None or self.entity_role is not None:
                return "Invalid input: entity_kind and entity_role need an entity"
            return None
        return validate_entity(self.entity_kind, self.entity, self.entity_role or "any")

    @field_validator("window", mode="before")
    @classmethod
    def _window(cls, value: Any) -> Any:
        return window_input(value)

    @field_validator("severity_gte", "all_sources", mode="before")
    @classmethod
    def _blank_scalar(cls, value: Any) -> Any:
        return none_if_blank(value)

    def filters(self) -> dict[str, Any]:
        return {k: getattr(self, k) for k in _FILTER_KEYS if getattr(self, k) is not None}


class SearchLogsInput(_LogFilters):
    ids: list[str] = Field(default_factory=list, max_length=50)
    size: int = Field(default=50, ge=1, le=200)

    @field_validator("ids", mode="before")
    @classmethod
    def _ids(cls, value: Any) -> Any:
        if value in (None, ""):
            return []
        if isinstance(value, str):
            value = [value]
        if isinstance(value, list):
            return [str(v)[:256] for v in value if isinstance(v, (str, int)) and str(v).strip()]
        return value


class LogStatsInput(_LogFilters):
    group_by: list[GroupField] = Field(default_factory=lambda: ["rule"], max_length=3)
    top_n: int = Field(default=10, ge=1, le=50)
    interval: Literal[INTERVAL_CHOICES] = "auto"  # type: ignore[valid-type]
    include_heatmap: bool = False
    compare: Any = None

    @field_validator("interval", mode="before")
    @classmethod
    def _interval(cls, value: Any) -> Any:
        if value in (None, ""):
            return "auto"
        if isinstance(value, str):
            raw = value.strip()
            if raw in INTERVAL_CHOICES:
                return raw
            return _INTERVAL_ALIASES.get(raw.lower(), raw)
        return value

    @field_validator("compare", mode="before")
    @classmethod
    def _compare(cls, value: Any) -> Any:
        return normalise_compare(value)

    @field_validator("group_by", mode="before")
    @classmethod
    def _group_by(cls, value: Any) -> Any:
        if value in (None, "", []):
            return ["rule"]
        if isinstance(value, str):
            value = [value]
        if isinstance(value, list):
            aliases = {"source_ip": "ip", "src_ip": "ip", "source.ip": "ip", "user.name": "user",
                       "host.name": "host", "rule_id": "rule", "event.action": "action",
                       # Round 18: the extended fields' ECS spellings.
                       "destination.ip": "dest_ip", "destination_ip": "dest_ip", "dst_ip": "dest_ip",
                       "destination.port": "dest_port", "port": "dest_port", "dst_port": "dest_port",
                       "url.domain": "domain", "dns.question.name": "dns", "url.path": "url_path",
                       "process.name": "process", "process.parent.name": "parent_process",
                       "file.hash.sha256": "hash", "event.outcome": "outcome",
                       "event.category": "category", "source.geo.country_iso_code": "country",
                       "user_agent.original": "user_agent", "role": "matched_as",
                       # Round 20: the record kind split.
                       "kind": "record_kind", "record_kinds": "record_kind"}
            out: list[str] = []
            for item in value:
                key = aliases.get(str(item).strip().lower(), str(item).strip().lower())
                if key not in out:
                    out.append(key)
            return out
        return value


# --------------------------------------------------------------------------- #
# Source planning.
# --------------------------------------------------------------------------- #
@dataclass
class _Plan:
    mode: Literal["single", "fanout"]
    name: str
    source_id: str | None = None
    connector: Any = None
    targets: list[BrowseTarget] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    close: Any = None
    # Round 20 (LOGS SPEC 4.8): sources a record kind filter answered without a read (never
    # claimed, sent or audited): ``{name, source_id, status, total, basis, reason}``.
    kind_skipped: list[dict[str, Any]] = field(default_factory=list)


async def _maybe_await(value: Any) -> Any:
    return await value if inspect.isawaitable(value) else value


async def browse_targets(ctx: ChatToolContext) -> list[BrowseTarget]:
    """``ctx.browse_sources()`` (sync or async), ``[]`` when absent or failing."""
    if ctx.browse_sources is None:
        return []
    try:
        targets = await _maybe_await(ctx.browse_sources())
    except Exception as exc:  # noqa: BLE001 — no browse targets is a valid answer
        logger.warning("chat browse targets unavailable: %s", exc)
        return []
    return [t for t in (targets or []) if isinstance(t, BrowseTarget)]


async def resolve_source(ctx: ChatToolContext, source_id: str) -> tuple[Any, str | None, Any] | None:
    """Resolve one source id through ``ctx.source_resolver``.

    Accepted resolver results (sync or awaitable): a connector; ``(connector,
    name)``; or the chat route's ``(connector, owned_client, id, name)`` tuple, in
    which case the owned client is closed after use. Returns ``(connector, name,
    closer)`` or ``None`` (unknown, disabled, or the resolver raised)."""
    resolver = ctx.source_resolver
    if resolver is None:
        return None
    try:
        result = await _maybe_await(resolver(source_id))
    except Exception as exc:  # noqa: BLE001 — an unusable source is "unavailable"
        logger.info("chat source %s unavailable: %s", source_id, exc)
        return None
    closer = None
    name: str | None = None
    conn = result
    if isinstance(result, tuple):
        if len(result) == 4:
            conn, owned, _sid, name = result
            closer = getattr(owned, "close", None) if owned is not None else None
        elif len(result) == 2:
            conn, name = result
        else:
            return None
    if conn is None or not hasattr(conn, "search"):
        return None
    return conn, (str(name) if name else None), closer


def connector_name(conn: Any, fallback: str | None = None) -> str:
    """A display name: the connector's configured name, the caller's fallback, its
    connector id — unless that is only the default (the source type), which says
    nothing to an analyst — else "Primary source"."""
    config = getattr(conn, "config", None)
    if isinstance(config, dict) and config.get("display_name"):
        return str(config["display_name"])
    if fallback:
        return str(fallback)
    cid = str(getattr(conn, "connector_id", "") or "")
    source_type = getattr(getattr(conn, "source_type", None), "value", None)
    return cid if cid and cid != source_type else "Primary source"


def _primary_name(ctx: ChatToolContext) -> str | None:
    try:
        primary = ctx.prefs.primary_source()
    except Exception:  # noqa: BLE001
        return None
    return (primary.display_name or primary.id) if primary is not None else None


async def plan_sources(
    ctx: ChatToolContext, source_id: str | None, all_sources: bool | None,
) -> _Plan | ToolOutcome:
    """Which source(s) this call reads (module docstring). Never widens a request
    selection; returns a failure outcome when nothing is readable."""
    targets = await browse_targets(ctx)
    names = {t.source_id: t.source_name for t in targets}
    if ctx.source_id:
        notes = []
        if source_id and source_id != ctx.source_id:
            notes.append("source fixed by the request; the requested source_id was not used")
        if all_sources:
            notes.append("source fixed by the request; all_sources was not used")
        if ctx.log_source is not None:
            return _Plan("single", connector_name(ctx.log_source, names.get(ctx.source_id) or ctx.source_id),
                         ctx.source_id, ctx.log_source, notes=notes)
        selected = [t for t in targets if t.source_id == ctx.source_id]
        if selected:
            return _Plan("fanout", selected[0].source_name, ctx.source_id, targets=selected, notes=notes)
        return ToolOutcome.failure("The selected log source is not available")
    if source_id:
        resolved = await resolve_source(ctx, source_id)
        if resolved is not None:
            conn, name, closer = resolved
            return _Plan("single", name or names.get(source_id) or connector_name(conn, source_id),
                         source_id, conn, close=closer)
        selected = [t for t in targets if t.source_id == source_id]
        if selected:
            return _Plan("fanout", selected[0].source_name, source_id, targets=selected)
        # Not an id: a source's display name (a starter fences a source by its display
        # name when that passes the grammar, SPEC-chat §3.8.1). Only one name match is
        # taken; a name two sources share stays ambiguous.
        named = [t for t in targets if t.source_name == source_id]
        if len(named) == 1:
            sid = named[0].source_id
            resolved = await resolve_source(ctx, sid)
            if resolved is not None:
                conn, name, closer = resolved
                return _Plan("single", name or named[0].source_name or connector_name(conn, sid), sid, conn,
                             close=closer)
            return _Plan("fanout", named[0].source_name, sid, targets=named)
        return ToolOutcome.failure("Unknown or unavailable log source")
    if targets and (all_sources is True or (all_sources is None and len(targets) > 1)):
        return _Plan("fanout", f"{len(targets)} sources", None, targets=targets)
    if ctx.log_source is not None:
        sid = getattr(ctx.log_source, "connector_id", None)
        fallback = names.get(sid or "") or _primary_name(ctx)
        return _Plan("single", connector_name(ctx.log_source, fallback), None, ctx.log_source)
    if targets:
        return _Plan("fanout", f"{len(targets)} sources", None, targets=targets)
    return ToolOutcome.failure("No log source is configured")


async def _kind_answer(ctx: ChatToolContext, conn: Any, source_id: str, kind: str,
                       window: Window) -> FilteredRead | None:
    """A native source's answer to a record kind filter without a read (``None``: read it)."""
    if not compiles_rule_identity(conn):
        return None
    sq = StructuredQuery(time_from=window.time_from, time_to=window.time_to)
    _indices, answered = await kind_indices_for(conn, ctx.prefs, source_id, kind, sq)
    return answered


def _skipped_entry(name: Any, source_id: Any, answered: FilteredRead) -> dict[str, Any]:
    if answered.not_searchable:
        return {"name": text(name or "", 120), "source_id": source_id, "status": "not_searchable",
                "total": None, "basis": None, "reason": answered.reason}
    return {"name": text(name or "", 120), "source_id": source_id, "status": "ok", "total": 0,
            "basis": "exact", "reason": answered.reason}


async def plan_record_kinds(ctx: ChatToolContext, plan: _Plan, kind: str | None,
                            window: Window) -> ToolOutcome | None:
    """Round 20 (LOGS SPEC 4.8): before any read is claimed, a source whose feeds hold no
    records of ``kind`` (an exact zero) or whose feeds declare no role (``not_searchable``) is
    taken out of the plan, so it is never claimed, sent or audited; it is listed in
    ``plan.kind_skipped``. A ring and a Demo simulator stay (their rows are filtered in Python).
    Returns an outcome when nothing is left to read."""
    if kind is None:
        return None
    if plan.mode == "single":
        sid = str(plan.source_id or getattr(plan.connector, "connector_id", "") or "")
        answered = await _kind_answer(ctx, plan.connector, sid, kind, window)
        if answered is None:
            return None
        plan.kind_skipped.append(_skipped_entry(plan.name, plan.source_id, answered))
        return kind_only_outcome(plan, kind, window)
    kept: list[BrowseTarget] = []
    for target in plan.targets:
        answered = None
        if target.mode == "search" and not target.simulated and ctx.source_resolver is not None:
            resolved = await resolve_source(ctx, target.source_id)
            if resolved is not None:
                conn, _name, closer = resolved
                try:
                    answered = await _kind_answer(ctx, conn, target.source_id, kind, window)
                finally:
                    if closer is not None:
                        try:
                            await _maybe_await(closer())
                        except Exception:  # noqa: BLE001
                            pass
        if answered is None:
            kept.append(target)
        else:
            plan.kind_skipped.append(_skipped_entry(target.source_name, target.source_id, answered))
    plan.targets = kept
    if not kept:
        return kind_only_outcome(plan, kind, window)
    return None


def add_record_kinds(observation: dict[str, Any], rows: list[dict[str, Any]], args: Any, *, total: int,
                     total_known: bool, plan: _Plan) -> None:
    """Round 20 (LOGS SPEC 4.8, R20-D4): the kinds of the records a call read. With a record kind
    filter and a known total the count is exact for that kind; otherwise the kinds are counted
    over the rows read (``record_kinds_basis: rows``). Per source in a fan-out too, and the
    sources a kind filter answered without a read are listed."""
    kind = getattr(args, "record_kind", None)
    counts: Counter[str] = Counter(str(r.get("record_kind") or "undeclared") for r in rows)
    if kind is not None and total_known:
        observation["record_kinds"] = {kind: int(total)}
        observation["record_kinds_basis"] = "exact"
    else:
        observation["record_kinds"] = {k: counts.get(k, 0) for k in RECORD_KIND_WORDS if counts.get(k)}
        observation["record_kinds_basis"] = "rows"
    observation["record_kinds_sentence"] = kinds_sentence(observation["record_kinds"])
    if kind is not None:
        observation["record_kind"] = kind
    sources = observation.get("sources")
    if isinstance(sources, list):
        by_source: dict[str, Counter[str]] = {}
        for row in rows:
            by_source.setdefault(str(row.get("source") or ""), Counter())[str(row.get("record_kind") or "undeclared")] += 1
        for entry in sources:
            held = by_source.get(str(entry.get("name") or ""))
            if held:
                entry["record_kinds"] = {k: held[k] for k in RECORD_KIND_WORDS if held.get(k)}
                entry["record_kinds_basis"] = "rows"
        sources.extend(dict(e) for e in plan.kind_skipped)
    elif plan.kind_skipped:
        observation["sources"] = [dict(e) for e in plan.kind_skipped]
    if kind is None and len([k for k in RECORD_KIND_WORDS if counts.get(k)]) > 1:
        plan.notes.append("these rows hold more than one record kind; for exact counts by kind use log_stats "
                          "with group_by record_kind")


def kind_only_outcome(plan: _Plan, kind: str, window: Window) -> ToolOutcome:
    """Every source answered a record kind filter without a read: an exact zero when each holds
    no such kind, else ``Not searched`` with the reason (never a zero)."""
    entries = plan.kind_skipped
    searchable = [e for e in entries if e["status"] == "ok"]
    if not searchable:
        reasons = sorted({str(e["reason"]) for e in entries if e.get("reason")})
        failed = ToolOutcome.failure(f"Not searched: {reasons[0]}" if len(reasons) == 1
                                     else "Not searched: no source can tell these records apart")
        failed.observation = {"record_kind": kind, "sources": entries}
        return failed
    word = {"alert": "alerts", "event": "events", "undeclared": "records whose feed declares no role"}[kind]
    observation = {"window": window.label, "record_kind": kind, "total": 0, "total_is_lower_bound": False,
                   "returned": 0, "basis": "exact", "sources": entries,
                   "record_kinds": {kind: 0}, "record_kinds_sentence": "no records"}
    return ToolOutcome(ok=True, summary=f"0 {word} ({window.label}): " + "; ".join(
        f"{e['name']}: {e['reason']}" for e in entries if e.get("reason")), observation=observation,
        rows=0, basis="exact", sources=[str(e["name"]) for e in entries])


async def _close(plan: _Plan) -> None:
    if plan.close is not None:
        try:
            await _maybe_await(plan.close())
        except Exception:  # noqa: BLE001
            pass


# --------------------------------------------------------------------------- #
# Row projections (the nine identity keys; never ``_raw`` / ``raw_data``).
# --------------------------------------------------------------------------- #
def _action_of(source: Any) -> str | None:
    if not isinstance(source, dict):
        return None
    value = dotted_get(source, "event.action")
    if value in (None, ""):
        value = source.get("action")
    return text(value, 120) or None if value not in (None, "") else None


def _raw_identity(value: Any) -> str | None:
    """A stored rule value exactly as the source holds it (never trimmed, cut or folded),
    or ``None`` when there is none. Grouping and drill refs read it; display goes through
    :func:`text`/:func:`visible_text`."""
    return value if isinstance(value, str) and value != "" else None


#: Private row keys: the raw rule identity a grouping and a drill read (the public
#: ``rule``/``rule_name`` are bounded display copies) and the message free text is
#: matched on. Never sent to the model or shown (:func:`_public_row`, :func:`_strip_private`).
_PRIVATE_ROW_KEYS = ("_message", "_rule_raw", "_rule_alt_raw", "_rule_name_raw", "_event_ref", "_ext", "_matched")


def _strip_private(rows: list[dict[str, Any]]) -> None:
    for row in rows:
        for key in _PRIVATE_ROW_KEYS:
            row.pop(key, None)


def raw_value(row: dict[str, Any], field: str) -> Any:
    """``row[field]`` as stored: the raw rule identity for ``rule``/``rule_name`` (a drill
    names exactly the value events carry, SPEC §4.6.3), the extended group values
    (Round 18) and the "matched as" labels (a list), else the row's own value."""
    if field in ("rule", "rule_name"):
        raw = row.get(f"_{field}_raw")
        if raw is not None:
            return raw
    if field == MATCHED_AS_FIELD:
        return list(row.get("_matched") or [])
    if field in EXTENDED_GROUP_FIELDS:
        return (row.get("_ext") or {}).get(field)
    return row.get(field)


def group_values(row: dict[str, Any], field: str) -> list[str]:
    """Every value ``row`` counts under ``field`` (one, none, or several "matched as"
    labels: an event can hold the value in two roles)."""
    value = raw_value(row, field)
    if isinstance(value, (list, tuple)):
        return [str(v) for v in value if v not in (None, "")]
    return [str(value)] if value not in (None, "") else []


def _first_value(doc: Any, paths: tuple[str, ...]) -> Any:
    if not isinstance(doc, dict):
        return None
    for path in paths:
        value = dotted_get(doc, path)
        if isinstance(value, list):
            value = next((v for v in value if v not in (None, "") and not isinstance(v, (dict, list))), None)
        if value not in (None, "") and not isinstance(value, (dict, list)):
            return value
    return None


def _extended_values(doc: Any, overlay: dict[str, str] | None = None) -> dict[str, Any]:
    """The Round 18 group values one event document holds (bounded display copies),
    read at the source's overlay path first (a Wazuh ``data.dstip``)."""
    out: dict[str, Any] = {}
    for logical, paths in _EXTENDED_ROW_PATHS.items():
        first = (overlay or {}).get(logical)
        value = _first_value(doc, ((first,) if isinstance(first, str) and first else ()) + paths)
        if value is not None:
            out[logical] = value if isinstance(value, (int, float)) and not isinstance(value, bool) else text(value, 300)
    return out


def _entity_fields_of(conn: Any, prefs: Any, match: EntityMatch) -> list[Any]:
    """The fields ``match`` is searched on for one connector (its overlay and defaults
    when it has them), with the native fallbacks the Python matcher also reads."""
    reader = getattr(conn, "entity_fields", None)
    if callable(reader):
        try:
            return list(reader(prefs, match.kind, match.role, python=True))
        except Exception:  # noqa: BLE001 (the ECS list stands in)
            pass
    return entity_fields_for(match.kind, prefs=prefs, role=match.role, python=True)


def _counterpart(row: dict[str, Any], labels: list[str]) -> str | None:
    """The other side of an IP entity's flow: the destination when it was the source,
    the source when it was the destination, else nothing."""
    if "source" in labels or "client" in labels:
        value = (row.get("_ext") or {}).get("dest_ip")
        return text(value, 128) or None if value not in (None, "") else None
    if "destination" in labels or "server" in labels:
        value = row.get("ip") or (row.get("_ext") or {}).get("src_ip_any")
        return text(value, 128) or None if value not in (None, "") else None
    return None


def _add_entity_view(row: dict[str, Any], doc: Any, match: EntityMatch | None, fields: Any,
                     identity: dict[str, Any] | None = None) -> None:
    """Fill a row's "matched as" labels and counterpart for ``match`` (none: nothing)."""
    if match is None:
        return
    labels = event_entity_roles(doc if isinstance(doc, dict) else {}, match, fields, identity)
    row["_matched"] = labels
    row["matched_as"] = matched_as_text(labels)
    row["counterpart"] = _counterpart(row, labels) if match.kind == "ip" else None


def _ext_columns(row: dict[str, Any]) -> None:
    """Copy the table's extra columns (destination, port, outcome) out of ``_ext``."""
    ext = row.get("_ext") or {}
    row["dest_ip"] = ext.get("dest_ip")
    port = ext.get("dest_port")
    row["dest_port"] = finite(port) if isinstance(port, (int, float)) else (text(port, 16) or None if port else None)
    row["outcome"] = ext.get("outcome")


def event_row(event: Any, source_name: str, *, match: EntityMatch | None = None, fields: Any = None,
              source_id: str | None = None, overlay: dict[str, str] | None = None,
              message_field: str | None = None, simulated: bool = False) -> dict[str, Any]:
    """A ``RawEvent`` as the identity row (model samples + table). Round 18 adds the
    table's destination, port, outcome and message (untrusted, analyst only), the
    entity's "matched as" labels and counterpart, and the private event reference the
    analyst's "View event" opens."""
    doc = getattr(event, "source", None)
    # Review of the Round 20 integration (DEMO-9): a rule that is the event's own module names
    # no detection rule; its rule name does, as the Logs explorer shows it.
    rule = event.rule_name if module_rule(event) else event.rule
    row: dict[str, Any] = {
        "ts": millis_to_iso(getattr(event, "timestamp_millis", 0)),
        "source": text(source_name, 120),
        "ip": text(event.ip, 128) or None if event.ip else None,
        "user": text(event.user, 160) or None if event.user else None,
        "host": text(event.host, 160) or None if event.host else None,
        "rule": text(rule, 160) or None if rule else None,
        "rule_name": text(event.rule_name, 200) or None if event.rule_name else None,
        "severity": finite(event.severity),
        "action": _action_of(doc),
        # Round 20 (LOGS SPEC 4.8): the record's kind (code-built, trusted).
        "record_kind": record_kind_of(event, simulated=simulated),
        "_rule_raw": _raw_identity(rule),
        "_rule_name_raw": _raw_identity(event.rule_name),
        "_ext": _extended_values(doc, overlay),
    }
    message = dotted_get(doc, message_field) if (message_field and isinstance(doc, dict)) else None
    row["message"] = str(message if message not in (None, "") else log_message(doc if isinstance(doc, dict) else {}))[:2000] or None
    _ext_columns(row)
    sid = getattr(event, "source_id", None) or source_id
    if sid and getattr(event, "id", None):
        row["_event_ref"] = {"source_id": str(sid), "id": str(event.id),
                             **({"index": str(event.index)} if getattr(event, "index", "") else {})}
    if match is not None:
        _add_entity_view(row, doc, match, fields,
                         identity_for(match.kind, event.ip, event.user, event.host))
    return row


def browse_row(row: dict[str, Any], *, match: EntityMatch | None = None) -> dict[str, Any]:
    """A ``log_rows.log_row`` (+ provenance) as the identity row. ``_raw`` is read for
    ``event.action`` and the Round 18 table columns only and never copied.

    Review of the Round 20 integration (NP-2): a rule that is the event's own ``event.module``
    names no detection rule, so the row names the event's rule name instead, as
    :func:`event_row` and the Logs explorer do; its raw identity (a grouping and a drill read it)
    is that name, and a rule filter checked here still matches the module (``_rule_alt_raw``)."""
    raw = row.get("_raw")
    rule = row.get("rule")
    module = rule if is_module_rule(rule, row.get("rule_name"), raw) else None
    if module is not None:
        rule = row.get("rule_name")
    out: dict[str, Any] = {
        "ts": row.get("ts") or None,
        "source": text(row.get("source_name") or row.get("source_id") or "", 120),
        "ip": text(row.get("source_ip"), 128) or None if row.get("source_ip") else None,
        "user": text(row.get("user"), 160) or None if row.get("user") else None,
        "host": text(row.get("host"), 160) or None if row.get("host") else None,
        "rule": text(rule, 160) or None if rule else None,
        "rule_name": None,
        "severity": finite(row.get("severity")),
        "action": _action_of(raw),
        "record_kind": row.get("record_kind") if row.get("record_kind") in RECORD_KIND_WORDS else "undeclared",
        "_message": str(row.get("message") or "")[:2000],
        "_rule_raw": _raw_identity(rule),
        "_rule_alt_raw": _raw_identity(module),
        "_rule_name_raw": None,
        "_ext": _extended_values(raw),
    }
    out["message"] = str(row.get("message") or "")[:2000] or None
    _ext_columns(out)
    if row.get("source_id") and row.get("id"):
        out["_event_ref"] = {"source_id": str(row["source_id"]), "id": str(row["id"]),
                             **({"index": str(row["index"])} if row.get("index") else {})}
    if match is not None:
        _add_entity_view(out, raw, match, entity_fields_for(match.kind, role=match.role, python=True),
                         identity_for(match.kind, row.get("source_ip"), row.get("user"), row.get("host")))
    return out


def _matches_buffer(row: dict[str, Any], args: _LogFilters, window: Window, *, rule_applied: bool = False,
                    match: EntityMatch | None = None) -> bool:
    """Apply the filters a live-tail ring ignored (mode ``buffer``). ``rule_applied``:
    the ring's own filtered reader already matched the rule on every rule identity of
    the event (the row shows only one of them), so it is not checked again here.
    ``match`` (Round 18): the row must hold the entity (``browse_row(match=...)``
    filled its "matched as" labels)."""
    ts = _parse_ts(row.get("ts"))
    if ts is not None and not (window.start <= ts <= window.end):
        return False
    if match is not None and not row.get("_matched"):
        return False
    for key in ("ip", "user", "host") if rule_applied else ("ip", "user", "host", "rule"):
        wanted = getattr(args, key)
        # The rule is compared on the stored value (exact, never the bounded display copy), the
        # module a row names by its rule name included (NP-2).
        if wanted is not None and str(raw_value(row, key) or "") != wanted and not (
                key == "rule" and row.get("_rule_alt_raw") == wanted):
            return False
    if args.severity_gte is not None and (finite(row.get("severity")) or 0.0) < args.severity_gte:
        return False
    if args.contains:
        needle = args.contains.lower()
        hay = " ".join(str(row.get(k) or "") for k in ("rule", "user", "host", "ip", "action", "_message"))
        if needle not in hay.lower():
            return False
    return True


def _parse_ts(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _public_row(row: dict[str, Any], *, entity: bool = False) -> dict[str, Any]:
    return {k: row.get(k) for k in (_ENTITY_SAMPLE_KEYS if entity else _SAMPLE_KEYS)}


#: The record kinds a row can carry.
RECORD_KIND_WORDS = ("alert", "event", "undeclared")


def records_noun(kind: str | None, kinds_seen: Any = (), *, complete: bool = True) -> str:
    """Round 20 (CHATUI Q9, review X6, R20-D4): what a block counts, in one plural noun:
    ``alerts`` or ``events`` for a kind filter or when every counted record is of that kind,
    ``records`` otherwise: when they mix kinds, include records whose feed declares no role
    (never called events), or when no kind is known (a count that may span kinds is never
    called events). ``complete`` false says the kinds were counted on part of the records only
    (the rows read), so one kind seen there says nothing certain about the rest."""
    if kind in ("alert", "event", "undeclared"):
        return {"alert": "alerts", "event": "events", "undeclared": "records"}[kind]
    seen = {str(k) for k in (kinds_seen or ()) if k}
    if complete and seen == {"event"}:
        return "events"
    if complete and seen == {"alert"}:
        return "alerts"
    return "records"


def kinds_complete(observation: Mapping[str, Any]) -> bool:
    """Round 20 (CHATUI review X6): whether an observation's counts by kind cover every record
    it counted (an exact total that the counts by kind add up to)."""
    kinds = observation.get("record_kinds")
    total = observation.get("total")
    if not isinstance(kinds, Mapping) or not isinstance(total, int) or observation.get("total_is_lower_bound"):
        return False
    return sum(v for v in kinds.values() if isinstance(v, int)) == total


def observation_noun(observation: Mapping[str, Any], kind: str | None = None) -> str:
    """The plural noun of what an observation counted (:func:`records_noun` over its counts by
    kind, certain only when they cover the whole total)."""
    kind = kind if kind is not None else observation.get("record_kind")
    return records_noun(kind if isinstance(kind, str) else None, _kinds_of(observation),
                        complete=kinds_complete(observation))


def count_phrase(n: int, noun: str, *, exact: bool = True) -> str:
    """Round 20 (CHATUI review X6): a count with its plural noun from :func:`records_noun`
    ("12 records", "at least 10,000 events"), singular for exactly one ("1 alert")."""
    if not exact:
        return f"at least {fmt_int(n)} {noun}"
    return f"{fmt_int(n)} {noun[:-1] if n == 1 and noun.endswith('s') else noun}"


#: Round 20 (CHATUI request 4): the dimension of a by-kind breakdown.
RECORD_KIND_DIMENSION = "Record kind"


def record_kind_pairs(pairs: Any) -> list[tuple[str, int]]:
    """Counts by record kind as ``(kind, count)`` in the fixed order Alert, Event, Undeclared,
    zero counts and unknown keys left out (CHATUI request 4, LOGS SPEC 4.8)."""
    counts: dict[str, int] = {}
    for key, value in (pairs.items() if isinstance(pairs, Mapping) else pairs or ()):
        if key in RECORD_KIND_WORDS:
            try:
                counts[str(key)] = counts.get(str(key), 0) + int(value or 0)
            except (TypeError, ValueError):
                continue
    return [(k, counts[k]) for k in RECORD_KIND_WORDS if counts.get(k)]


def record_kind_categories(counts: Any, *, artifact_id: str, basis: str | None, window: str | None,
                           basis_caption: str | None = None) -> Artifact | None:
    """The "Records by kind" categories artifact (CHATUI requests 4 and 5): code-built words,
    ``ordered`` in the fixed order. ``basis_caption`` is an engine template saying what was
    counted when the counts do not cover every matching record. ``None`` when no kind has a
    record."""
    pairs = record_kind_pairs(counts)
    if not pairs:
        return None
    data: dict[str, Any] = {"labels": [kind_label(k) for k, _v in pairs], "values": [v for _k, v in pairs],
                            "unit": "count", "dimension": RECORD_KIND_DIMENSION, "other": 0, "ordered": True}
    if basis_caption:
        data["basis_caption"] = basis_caption
    return Artifact(
        id=artifact_id, kind="categories", title=GROUP_TITLES[RECORD_KIND_FIELD], title_trusted=True,
        data=data, provenance="source", untrusted_labels=False, basis=basis, window=window,
    )


def _kinds_of(observation: dict[str, Any]) -> list[str]:
    kinds = observation.get("record_kinds")
    return [k for k, v in kinds.items() if v] if isinstance(kinds, dict) else []


def _cell(value: Any) -> Any:
    """A table cell for the analyst: log text with invisible characters written as
    visible escapes (two lookalike accounts never render as the same name)."""
    return visible_text(value, 300) if isinstance(value, str) else value


def table_cell(row: dict[str, Any], key: str) -> Any:
    """One table cell; the Kind column reads the code-built word (Alert, Event, Undeclared)."""
    if key == "record_kind":
        return kind_label(row.get("record_kind")) or "Undeclared"
    return _cell(row.get(key))


def _top(rows: list[dict[str, Any]], key: str, n: int = _TOP_FACETS) -> list[dict[str, Any]]:
    counter: Counter[str] = Counter(
        str(r.get(key)) for r in rows if r.get(key) not in (None, "")
    )
    ranked = sorted(counter.items(), key=lambda kv: (-kv[1], kv[0]))[:n]
    return [{"value": value, "count": count} for value, count in ranked]


def compiles_rule_identity(conn: Any) -> bool:
    """Does ``conn`` compile a rule-identity filter natively (``LogFilterQuery``)? The
    bundled Elastic-family connectors do; any other connector reads ``StructuredQuery.rule``
    its own way (the Demo adapters already match a rule on its rule and rule name)."""
    return callable(getattr(conn, "carve_outs_native", None))


def module_rule_alias(conn: Any, prefs: Any, record_kind: str | None) -> str | None:
    """Review of the Round 20 integration (DEMO-9): ``rule_name`` when an alert count on a native
    source whose rule field is the default ``event.module`` (a module, not a detection rule) can
    count by the source's separate rule name field instead, as the Logs explorer names an alert's
    rule (``log_explore.compact_row``). ``None`` otherwise: other kinds keep the rule field."""
    if record_kind != "alert" or not compiles_rule_identity(conn):
        return None
    effective = _effective(conn, prefs)
    rule_field = getattr(effective, "rule_field", None)
    name_field = getattr(effective, "rule_name_field", None)
    if rule_field == MODULE_RULE_FIELD and isinstance(name_field, str) and name_field and name_field != rule_field:
        return "rule_name"
    return None


#: Round 20 (HUNT-D27): the ``where`` condition of the running call, compiled for its one source
#: (``(clause, kql)``; the clause ``None`` matches everything). Set by :func:`where_scope`.
_WHERE: ContextVar[tuple[dict[str, Any] | None, str | None] | None] = ContextVar("chat_log_where", default=None)
WHERE_ONE_SOURCE = ("Invalid input: where reads one Elasticsearch source; name it with source_id "
                    "(hunt_analyze applies conditions across sources)")


async def compile_where(ctx: ChatToolContext, args: _LogFilters, plan: "_Plan",
                        window: Window) -> tuple[dict[str, Any] | None, str | None] | str | None:
    """A call's ``where`` checked under ``FieldPolicy.MODEL`` against its one source's field
    capabilities and compiled with bound values (``engine.hunt_grammar``): ``(clause, kql)``, an
    engine sentence when it cannot be used, or ``None`` without a ``where``."""
    if args.where is None:
        return None
    from ...connectors import filter_grammar as fg
    from ...engine import hunt_grammar
    from ...engine.log_rows import window_end_ms

    conn = plan.connector
    if plan.mode != "single" or conn is None or not compiles_rule_identity(conn) \
            or not callable(getattr(conn, "field_capabilities", None)):
        return WHERE_ONE_SOURCE
    try:
        caps = await conn.field_capabilities(ctx.prefs, None)
    except Exception:  # noqa: BLE001 - unknown types: values compare exactly as text
        caps = None
    sid = str(plan.source_id or getattr(conn, "connector_id", "") or "")
    now_ms = window_end_ms(StructuredQuery(time_from=window.time_from, time_to=window.time_to))
    info = fg.SourceInfo(sid, plan.name, caps, "native", False, {})
    checked = hunt_grammar.model_where(args.where, [info], now_ms)
    if isinstance(checked, list):
        return hunt_grammar.issues_sentence(checked, "where")
    if checked is None:
        return None
    entities: dict[Any, Any] = {}
    for m in checked.entity_matches():
        try:
            entities[m] = await conn.compile_entity(ctx.prefs, m)
        except Exception:  # noqa: BLE001 - an entity that cannot be compiled matches nothing
            continue
    prefs = _effective(conn, ctx.prefs)
    free = list(prefs.free_text_search_fields()) if hasattr(prefs, "free_text_search_fields") else []
    # Round 21 (FIX-D10): ``@rule`` also matches a feed's own rule fields on its own indices
    # (no read unless a feed overrides the source's rule fields).
    rule_scopes: tuple[Any, ...] = ()
    scopes_of = getattr(conn, "feed_rule_scopes", None)
    if fg.names_virtual(checked.parsed.ast, "@rule") and callable(scopes_of):
        rule_scopes = tuple(await scopes_of(ctx.prefs, fresh_after_ms=now_ms) or ())
    compiled = checked.compile(fg.CompileContext(source_id=sid, source_name=plan.name, caps=caps, prefs=prefs,
                                                 entities=entities, free_text_fields=free, now_ms=now_ms,
                                                 rule_scopes=rule_scopes))
    if compiled.matches_nothing:
        return (compiled.clause or {"bool": {"must_not": [{"match_all": {}}]}}, compiled.kql)
    return compiled.clause, compiled.kql


@contextlib.contextmanager
def where_scope(compiled: tuple[dict[str, Any] | None, str | None] | None) -> Iterator[None]:
    """The call's compiled ``where`` for :func:`_structured_query` (HUNT-D27)."""
    token = _WHERE.set(compiled)
    try:
        yield
    finally:
        _WHERE.reset(token)


def _structured_query(
    args: _LogFilters, window: Window, *, size: int, ids: list[str] | None = None, conn: Any = None,
    rule: bool = True, match: EntityMatch | None = None, timeout_ms: int | None = None,
    track_total_hits: bool | int | None = None, index_any: list[str] | None = None,
) -> StructuredQuery:
    """The read of one call. A ``rule`` filter on a connector that compiles rule
    identities becomes a ``LogFilterQuery`` (any rule identity, the Logs page's exact
    "Rule is"); ``rule=False`` leaves the rule out (a filtered reader applies it).
    Round 18: an entity (``match``) on such a connector is compiled natively too (any
    other connector gets an ordinary query and the caller matches its rows), with the
    table search's bounded hit tracking; ``timeout_ms`` is the server-side deadline."""
    fields = dict(
        ip=args.ip, user=args.user, host=args.host, rule=args.rule if rule else None,
        severity_gte=args.severity_gte, contains=args.contains, ids=list(ids or []),
        time_from=window.time_from, time_to=window.time_to, size=size, sort_desc=True,
        timeout_ms=timeout_ms,
    )
    native = conn is not None and compiles_rule_identity(conn)
    rule_native = rule and args.rule is not None and native
    kind_native = index_any is not None and native
    where = _WHERE.get() if getattr(args, "where", None) and native else None
    if rule_native or (match is not None and native) or kind_native or where is not None:
        from ...connectors.elastic import LogFilterQuery

        extra: dict[str, Any] = {"rule_any": args.rule if rule_native else None}
        if where is not None and where[0] is not None:
            # Round 20 (HUNT-D27): the call's compiled ``where`` (bound values, typed by caps).
            extra["where_clause"], extra["where_kql"] = where[0], where[1]
        if match is not None:
            extra["entity_any"] = match
            if track_total_hits is not None:
                extra["track_total_hits"] = track_total_hits
        if kind_native:
            # Round 20 (LOGS SPEC 4.8): a record kind as that kind's concrete indices.
            extra["index_any"] = list(index_any or [])
        return LogFilterQuery(**extra, **{**fields, "rule": None if rule_native else fields["rule"]})
    return StructuredQuery(**fields)


async def kinds_for_group(ctx: ChatToolContext, conn: Any, group_by: Any, window: Window) -> Any:
    """Round 20: the source's indices by kind when a count groups by ``record_kind`` (else
    ``None``; an index list fetched before the window's end is read again, LOGS-D27)."""
    if RECORD_KIND_FIELD not in (group_by or ()) or not compiles_rule_identity(conn):
        return None
    from ...engine.record_kind import source_kind_indices
    from ...engine.log_rows import window_end_ms

    sq = StructuredQuery(time_from=window.time_from, time_to=window.time_to)
    return await source_kind_indices(conn, ctx.prefs, str(getattr(conn, "connector_id", "") or ""),
                                      fresh_after_ms=window_end_ms(sq))


async def kind_index_any(ctx: ChatToolContext, conn: Any, args: Any, window: Window) -> list[str] | None:
    """Round 20 (LOGS SPEC 4.8): the concrete indices a record kind filter reads on a native
    source (``None``: no filter, or a source that filters rows in Python). A source whose
    feeds hold no such kind gets ``[]`` (matches nothing): the plan left it out before any
    claim (:func:`plan_record_kinds`), so this is a guard."""
    kind = getattr(args, "record_kind", None)
    if kind is None or not compiles_rule_identity(conn):
        return None
    sq = StructuredQuery(time_from=window.time_from, time_to=window.time_to)
    sid = str(getattr(conn, "connector_id", "") or "")
    indices, answered = await kind_indices_for(conn, ctx.prefs, sid, kind, sq)
    if answered is not None:
        return []
    return indices


def _rule_rechecked(ctx: ChatToolContext, conn: Any, args: _LogFilters, events: list[Any]) -> tuple[list[Any], bool]:
    """``(events, agreed)``: the events a native rule-identity read returned, re-checked
    with the Python form of the same match; ``agreed`` is False when the native clause
    let through an event whose identities do not carry the rule (its total then counts
    something the rows do not show, so it is no longer exact)."""
    if args.rule is None or not compiles_rule_identity(conn):
        return events, True
    try:
        prefs = conn._effective_prefs(ctx.prefs)
    except Exception:  # noqa: BLE001 -- the shared prefs still name the rule fields
        prefs = ctx.prefs
    # Round 21 (review FIX-R1): the feeds' own rule fields the native read matched.
    feed_fields = feed_rule_fields(conn, ctx.prefs)
    kept = [ev for ev in events if args.rule in event_rule_identities(ev, prefs, feed_fields=feed_fields)]
    return kept, len(kept) == len(events)


@dataclass
class _Searched:
    """One connector search with the call's filters (:func:`_rule_search`)."""

    result: Any
    events: list[Any]
    total: int
    total_exact: bool
    #: False when a native rule match let through an event the rule identity does not
    #: carry, or the cluster refused the rule clause: only the kept rows are known, and a
    #: recount through ``aggregate()`` would count (or be refused) the same way.
    recountable: bool = True


def _effective(conn: Any, prefs: Any) -> Any:
    try:
        return conn._effective_prefs(prefs)
    except Exception:  # noqa: BLE001 (a connector without an overlay reads the shared prefs)
        return prefs


def _entity_rechecked(
    ctx: ChatToolContext, conn: Any, match: EntityMatch | None, events: list[Any],
) -> tuple[list[Any], bool]:
    """``(events, agreed)``: the events that hold the entity in one of its fields (the
    Python form of the native clause, :mod:`app.connectors.entity_fields`); ``agreed`` is
    False when a native read let through one that does not."""
    if match is None:
        return events, True
    prefs = _effective(conn, ctx.prefs)
    fields = _entity_fields_of(conn, prefs, match)
    kept = [ev for ev in events
            if event_entity_roles(getattr(ev, "source", None) or {}, match, fields,
                                  identity_for(match.kind, ev.ip, ev.user, ev.host))]
    return kept, len(kept) == len(events)


async def _rule_search(
    ctx: ChatToolContext, conn: Any, args: _LogFilters, window: Window, *, size: int, name: str,
    ids: list[str] | None = None, match: EntityMatch | None = None, timeout_ms: int | None = None,
) -> _Searched:
    """``conn.search`` with the call's filters, a rule matched on every rule identity of
    an event (the Logs page's "Rule is") and re-checked in Python.

    A cluster can refuse a suite rule's catalog clause (a ``prefix`` on a numeric field is
    a 400). The read is then retried ONCE with the rule left to the Python match, as the
    Logs page's own reader does (``log_rows.pull_filtered_reader``): the newest events of
    the window, kept when they carry the rule; their total is exact only when that read
    held every event the window has, else it is a floor.

    Round 18: an entity is compiled natively where the connector can (bounded hit
    tracking: an exact total is recounted through an aggregate) and re-checked in
    Python; a connector that cannot reads the newest :data:`_ENTITY_SCAN` events of the
    window and keeps the ones holding the entity (exact only when that read held the
    whole window)."""
    native = compiles_rule_identity(conn)
    entity_native = match is not None and native and not ids
    kind = getattr(args, "record_kind", None)
    # Round 20 (LOGS SPEC 4.8): a record kind is read natively as that kind's indices; a source
    # that cannot (a Demo simulator) keeps the kind's rows of its newest events, like an entity.
    index_any = await kind_index_any(ctx, conn, args, window) if not ids else None
    kind_python = kind is not None and index_any is None and not ids
    python_scan = (match is not None and not entity_native and not ids) or kind_python
    read_size = max(size, _ENTITY_SCAN) if python_scan else size
    track = ENTITY_TRACK_TOTAL_HITS if entity_native else None
    try:
        result = await conn.search(ctx.prefs, _structured_query(
            args, window, size=read_size, ids=ids, conn=conn, match=match if not ids else None,
            timeout_ms=timeout_ms, track_total_hits=track, index_any=index_any))
    except Exception as exc:
        from ...connectors.elastic import _http_status

        if args.rule is None or not native or _http_status(exc) != 400:
            raise
        logger.warning("chat log read on %s: the rule clause was refused (%s); filtering the newest "
                       "events instead", name, type(exc).__name__)
        result = await conn.search(ctx.prefs, _structured_query(
            args, window, size=read_size, ids=ids, rule=False, conn=conn if (entity_native or index_any is not None)
            else None, match=match if entity_native else None, timeout_ms=timeout_ms, track_total_hits=track,
            index_any=index_any))
        events, _agreed = _rule_rechecked(ctx, conn, args, list(result.events))
        events, _entity_agreed = _entity_rechecked(ctx, conn, match, events)
        events, _kind_agreed = _kind_rechecked(conn, kind, events)
        total, total_exact = reported_total(result)
        whole = total_exact and total <= len(result.events)
        return _Searched(result, events[:size], len(events), whole, recountable=False)
    events, agreed = _rule_rechecked(ctx, conn, args, list(result.events))
    events, entity_agreed = _entity_rechecked(ctx, conn, match, events)
    events, kind_agreed = _kind_rechecked(conn, kind if not ids else None, events)
    total, total_exact = reported_total(result)
    if python_scan:
        # Matched here over the newest events of the window: exact only when that read
        # held every event the window has.
        whole = total_exact and total <= len(result.events)
        return _Searched(result, events[:size], len(events), whole, recountable=False)
    if not agreed or not entity_agreed or (not kind_agreed and index_any is not None):
        # The native rule match let through an event the rule identity does not carry:
        # only the rows kept are known, as a floor.
        return _Searched(result, events, len(events), False, recountable=False)
    return _Searched(result, events, total, total_exact)


def _kind_rechecked(conn: Any, kind: str | None, events: list[Any]) -> tuple[list[Any], bool]:
    """Round 20: ``(events of that kind, agreed)``; a Demo simulator's records are declared by
    construction."""
    if kind is None:
        return events, True
    simulated = is_simulator(conn)
    kept = [ev for ev in events if record_kind_of(ev, simulated=simulated) == kind]
    return kept, len(kept) == len(events)


async def _target_read(
    target: BrowseTarget, args: _LogFilters, window: Window, *, size: int,
    match: EntityMatch | None = None, timeout_ms: int | None = None,
) -> tuple[list[dict[str, Any]], int | None, bool]:
    """One fan-out source's bounded read: ``(rows, total, exact)``. A ``rule`` filter
    (or, Round 18, an entity) goes through the source's filtered reader (the Logs page's
    exact "Rule is" and entity filters: natively on a pull source, in Python elsewhere);
    otherwise the ordinary read. ``exact`` is False when the total is only a lower bound
    (a partial answer, a live-tail ring)."""
    kind = getattr(args, "record_kind", None)
    if (args.rule is not None or match is not None or kind is not None) and target.filtered is not None:
        read = await target.filtered(
            _structured_query(args, window, size=size, rule=False, timeout_ms=timeout_ms),
            LogFilter(rule=args.rule, entity=match, record_kind=kind),
        )
        if read.total is None:
            return list(read.rows), None, False
        return list(read.rows), int(read.total), read.relation == "eq"
    rows, total = await target.read(_structured_query(args, window, size=size, timeout_ms=timeout_ms))
    if match is not None:
        # A target without a filtered reader: its ordinary bounded read, matched here,
        # a lower bound unless that read held the whole window.
        flt = LogFilter(entity=match)
        whole = target.mode == "search" and total is not None and int(total) <= len(rows)
        rows = [row for row in rows if flt.entity_ok_row(row)]
        return rows, (len(rows) if whole else None), whole
    return rows, total, True


def _read_timeouts(ctx: ChatToolContext) -> tuple[float, float] | None:
    """Round 20 (LOGS-D31): the investigator adapter's ``(browse, aggregate)`` seconds, when
    its context carries them (``ChatToolContext.read_timeouts``), else ``None``."""
    held = getattr(ctx, "read_timeouts", None)
    if (isinstance(held, tuple) and len(held) == 2
            and all(isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0 for v in held)):
        return float(held[0]), float(held[1])
    return None


def _per_source_timeout(ctx: ChatToolContext) -> float:
    held = _read_timeouts(ctx)
    if held is not None:
        return clamp_per_source_timeout(max(0.5, min(_DEFAULT_SOURCE_TIMEOUT, held[0])))
    configured = getattr(getattr(ctx.prefs, "chat_agent", None), "tool_timeout_s", None)
    tool_timeout = float(configured or _DEFAULT_TOOL_TIMEOUT_S)
    # Leave the tool's own deadline a margin so a slow source degrades to a per-source
    # error instead of timing out the whole lookup.
    return clamp_per_source_timeout(min(_DEFAULT_SOURCE_TIMEOUT, max(0.5, tool_timeout - 2.0)))


#: The margin an aggregate source read leaves inside the tool's long budget, so a stuck
#: source is reported as a per-source timeout instead of timing out the whole lookup.
_AGGREGATE_SOURCE_MARGIN_S = 10.0


def _aggregate_source_timeout(ctx: ChatToolContext) -> float:
    """The per-source timeout of an AGGREGATE log read (``log_stats``, SPEC P0-4): all
    time and year-long counts take seconds per source on a real cluster, so it comes
    from the tool's long budget (``chat_agent.aggregate_tool_timeout_s``, default
    600 s) less a margin, never from the 8 s browse timeout (and never below it). Round 20
    (LOGS-D31): the investigator adapter's own aggregate time, when its context carries one."""
    held = _read_timeouts(ctx)
    if held is not None:
        return max(_per_source_timeout(ctx), held[1])
    configured = getattr(getattr(ctx.prefs, "chat_agent", None), "aggregate_tool_timeout_s", None)
    budget = float(configured) if (isinstance(configured, (int, float)) and not isinstance(configured, bool)
                                   and configured > 0) else float(AGGREGATE_TOOL_TIMEOUT_S)
    return max(_per_source_timeout(ctx), budget - _AGGREGATE_SOURCE_MARGIN_S)


def search_timeout_ms(ctx: ChatToolContext) -> int:
    """The server-side deadline of one source's search (Round 18, LOGQ SPEC §5): the
    per-source browse timeout less one second, so a slow shard answers what it read
    (a lower bound) before the read itself times out."""
    return max(500, int((_per_source_timeout(ctx) - 1.0) * 1000))


def aggregate_timeout_ms(ctx: ChatToolContext) -> int:
    """The server-side deadline of one source's aggregate (Round 18): the per-source
    aggregate wait less the time the table search after it may take and a second, so a
    slow shard answers what it read, and the caller can still read its newest events,
    before the source's own wait runs out (equal deadlines would make the partial
    answer arrive exactly when the read is abandoned)."""
    return max(1_000, int((_aggregate_source_timeout(ctx) - _per_source_timeout(ctx) - 1.0) * 1000))


def reported_total(result: Any) -> tuple[int, bool]:
    """``(total, exact)`` for a connector ``SearchResult``.

    The native response's ``hits.total.relation`` decides when present (``gte`` is a
    lower bound). Without it (an older backend, or a reader that passes on only the
    number) a total of exactly :data:`ES_TOTAL_CAP` is treated as a lower bound:
    "at least 10,000" is true either way, and the cap is never presented as a
    count."""
    total = int(getattr(result, "total", 0) or 0)
    raw = getattr(result, "raw", None)
    from ...connectors.elastic import response_is_complete

    if isinstance(raw, dict) and not response_is_complete(raw):
        # Round 18 (LOGQ SPEC §5): a search answered from part of its data (a failed
        # shard, the body ``timeout``): its total misses that part, a lower bound.
        return total, False
    hits_total = (raw.get("hits") or {}).get("total") if isinstance(raw, dict) else None
    if isinstance(hits_total, dict) and hits_total.get("relation") in ("eq", "gte"):
        return total, hits_total.get("relation") == "eq"
    return total, total != ES_TOTAL_CAP


async def exact_total(ctx: ChatToolContext, conn: Any, args: _LogFilters, window: Window,
                      match: EntityMatch | None = None, *, timeout_ms: int | None = None) -> int | None:
    """One ``size: 0`` count with ``track_total_hits`` through ``aggregate()`` (same
    filters as ``search``, the entity included), or ``None`` when the connector cannot
    count (or answered from part of its data). ``timeout_ms`` is the server deadline
    (default: the aggregate one)."""
    aggregate = getattr(conn, "aggregate", None)
    if not callable(aggregate):
        return None
    deadline_ms = timeout_ms if timeout_ms is not None else aggregate_timeout_ms(ctx)
    try:
        index_any = await kind_index_any(ctx, conn, args, window)
        if getattr(args, "record_kind", None) is not None and index_any is None:
            return None  # a kind filtered in Python has no native count
        agg = await aggregate(ctx.prefs, _structured_query(args, window, size=0, conn=conn, match=match,
                                                           timeout_ms=deadline_ms, index_any=index_any), (), None, 1)
    except Exception as exc:  # noqa: BLE001 — the lower bound stands
        logger.info("exact count failed: %s", exc)
        return None
    total = getattr(agg, "total", None) if agg is not None else None
    return int(total) if isinstance(total, int) and not isinstance(total, bool) else None


#: What a lookup leaves itself after an exact recount: the answer must still be built
#: (and a widened read may follow) inside the lookup's own time.
_RECOUNT_MARGIN_S = 3.0
#: The note a capped total carries when its exact recount did not finish in time.
RECOUNT_UNFINISHED = ("the exact count did not finish within this lookup's time, so the total is a lower "
                      "bound; log_stats or investigate_entity count it exactly with a longer time")


def recount_budget(ctx: ChatToolContext) -> float | None:
    """How long an exact recount inside ``search_logs`` may take (Round 18): the time the
    lookup has left (``ToolCall.deadline``, else the configured lookup time as if it had
    just started) less :data:`_RECOUNT_MARGIN_S`, never more than the aggregate wait.
    ``None`` when too little is left to try: the lower bound then stands."""
    call = current_call()
    deadline = getattr(call, "deadline", None) if call is not None else None
    if isinstance(deadline, (int, float)) and not isinstance(deadline, bool):
        left = float(deadline) - time.monotonic()
    else:
        configured = getattr(getattr(ctx.prefs, "chat_agent", None), "tool_timeout_s", None)
        left = float(configured or _DEFAULT_TOOL_TIMEOUT_S)
    budget = min(left - _RECOUNT_MARGIN_S, _aggregate_source_timeout(ctx))
    return budget if budget >= 1.0 else None


async def bounded_exact_total(ctx: ChatToolContext, conn: Any, args: _LogFilters, window: Window,
                              match: EntityMatch | None = None) -> int | None:
    """:func:`exact_total` inside :func:`recount_budget`: a count the cluster cannot
    finish in time answers part of its data (the body ``timeout``) or is abandoned,
    and either way the lower bound stands (``None``), never the whole lookup timing
    out on it."""
    budget = recount_budget(ctx)
    if budget is None:
        return None
    try:
        return await asyncio.wait_for(
            exact_total(ctx, conn, args, window, match, timeout_ms=max(500, int((budget - 1.0) * 1000))),
            timeout=budget,
        )
    except asyncio.TimeoutError:
        return None


async def _exact_source_total(
    ctx: ChatToolContext, source_id: str, args: _LogFilters, window: Window,
    match: EntityMatch | None = None, *, record: dict[str, Any] | None = None,
) -> int | None:
    """:func:`bounded_exact_total` for one fan-out source, resolved through the context.
    Round 20 (LOGS SPEC 4.4, S70): the recount re-enters the read's own record
    (``read_scope(..., record=...)``), so it takes no second permit and writes no second
    pre-send row."""
    if ctx.source_resolver is None:
        return None
    resolved = await resolve_source(ctx, source_id)
    if resolved is None:
        return None
    conn, _name, closer = resolved
    try:
        async with read_scope(getattr(conn, "connector_id", None) or source_id, record=record,
                              metered=connector_metered(conn)):
            return await bounded_exact_total(ctx, conn, args, window, match)
    except (SourceBusy, AuditWriteFailed):
        return None
    finally:
        if closer is not None:
            try:
                await _maybe_await(closer())
            except Exception:  # noqa: BLE001
                pass


def connector_metered(conn: Any) -> bool:
    """Whether an agent's read of ``conn`` takes a limiter permit (Round 20): every pull
    connector does; a Demo simulator (a memory read) does not."""
    from ...engine.log_rows import is_simulator

    return not is_simulator(conn)


def connector_announces(conn: Any) -> bool:
    """Whether ``conn`` announces each send itself (``announces_sends``, LOGS-D5). A chat read of
    a connector that does not (a third-party pull connector) is announced for once, before the
    read (:func:`scoped_read`), so its pre-send audit row is still written before the send."""
    return bool(getattr(conn, "announces_sends", False))


def target_scope(window: Window | None, sink: dict[str, dict[str, Any]]):
    """The ``fan_out`` scope of a chat read (Round 20): each target's read record and permit,
    opened before its per-source timer starts (LOGS-D31)."""
    def scope(target: BrowseTarget):
        return scoped_read(target.source_id, target.source_name, window,
                           metered=target.metered, sink=sink, announces=target.announces)
    return scope


def read_error_state(error: Any) -> str:
    """A failed fan-out source's read status: ``timeout``, ``busy``, ``audit_failed`` or
    ``error``."""
    if error in ("timeout", "busy", "audit_failed"):
        return str(error)
    return "error"


def _query_language(language: str | None) -> str:
    lang = (language or "").lower()
    if lang in ("kuery", "kql"):
        return "kql"
    if lang in ("lucene", "esql", "sql", "dsl"):
        return lang
    return "dsl"


# --------------------------------------------------------------------------- #
# Interval + bucketing helpers.
# --------------------------------------------------------------------------- #
def auto_interval(window: Window) -> str:
    """The bucket width for a window: fixed widths up to two weeks, calendar days up to
    200 days, then ISO weeks, months and years, so a series stays at or under 200
    points. All time (whose first event is unknown before the count) is monthly."""
    if window.all_time:
        return "1M"
    span_h = (window.end - window.start).total_seconds() / 3600
    if span_h <= 2:
        return "5m"
    if span_h <= 12:
        return "15m"
    if span_h <= 48:
        return "1h"
    if span_h <= 24 * 14:
        return "6h"
    if span_h <= 24 * 200:
        return "1d"
    if span_h <= 24 * 7 * 200:
        return "1w"
    if span_h <= 24 * 30.44 * 200:
        return "1M"
    return "1y"


def pick_interval(requested: str, window: Window) -> str:
    """The requested interval unless it would exceed the point limit."""
    if requested in INTERVAL_SECONDS:
        if window.all_time:
            return requested if requested in CALENDAR_UNITS else auto_interval(window)
        span = (window.end - window.start).total_seconds()
        if span / INTERVAL_SECONDS[requested] <= _MAX_SERIES_POINTS:
            return requested
    return auto_interval(window)


def calendar_unit(interval: str | None, tz: str = "UTC") -> str | None:
    """The ``engine.time_windows`` unit a log bucket of ``interval`` is cut by in
    ``tz``, or ``None`` for an epoch-aligned fixed width (UTC). Weeks, months,
    quarters and years are calendar periods in the operator timezone; so is a DAY in
    a zone other than UTC (the bundled connectors ask for ``calendar_interval: day``
    with the ``time_zone`` there), so a daily series nests in that zone's weeks and
    months. In UTC a fixed day IS the calendar day, and hours stay fixed (UTC)."""
    unit = CALENDAR_UNITS.get(interval or "")
    if unit is None and interval == "1d" and tz != "UTC":
        return "day"
    return unit


#: The log intervals whose window is aligned to whole periods (``align_to_bucket``):
#: a day or longer. Shorter fixed widths keep the exact trailing window.
_ALIGNED_INTERVALS: dict[str, str] = {"1d": "day", "1w": "week", "1M": "month", "1q": "quarter", "1y": "year"}


def aligned_log_window(window: Window, requested: str) -> tuple[Window, str]:
    """``(window, interval)`` a ``log_stats`` call counts and draws: the interval
    (:func:`pick_interval`) and, for a series in days or longer, the window aligned to
    whole periods exactly like the case and cost lookups ("alerts by month for the
    last 12 months" is twelve months, the last in progress, never thirteen with a cut
    first month), so the total equals the sum of the series and no bucket is cut. A
    day is a local day (:func:`calendar_unit`), so it aligns to local midnight."""
    interval = pick_interval(requested, window)
    unit = _ALIGNED_INTERVALS.get(interval)
    if unit is None:
        return window, interval
    return align_to_bucket(window, unit), interval


def bucket_start(ts: datetime, interval: str, tz: str = "UTC") -> datetime:
    """The start of the bucket holding ``ts``: a calendar period (in ``tz``) for
    ``1w``/``1M``/``1q``/``1y`` (and ``1d`` outside UTC, :func:`calendar_unit`), else
    an epoch-aligned fixed width (UTC)."""
    unit = calendar_unit(interval, tz)
    if unit is not None:
        from ...engine.time_windows import period_start

        return period_start(ts, unit, tz).astimezone(timezone.utc)
    step = INTERVAL_SECONDS[interval]
    epoch = int(ts.timestamp())
    return datetime.fromtimestamp(epoch - epoch % step, tz=timezone.utc)


def _next_start(start: datetime, interval: str, tz: str) -> datetime:
    unit = calendar_unit(interval, tz)
    if unit is not None:
        from ...engine.time_windows import next_period_start

        return next_period_start(start, unit, tz).astimezone(timezone.utc)
    return start + timedelta(seconds=INTERVAL_SECONDS[interval])


def bucket_axis(window: Window, interval: str, observed: Any = ()) -> list[str]:
    """Bucket starts covering the window ``[start, end)`` (zero-filled axis), at most
    200. A bucket starting AT the end is outside the window (a Q3 question by month is
    Jul, Aug and Sep, never an extra empty October). An all-time window has no lower
    bound, so its axis runs from the earliest OBSERVED bucket."""
    if window.all_time:
        keys = sorted(_parse_ts(k) for k in observed if _parse_ts(k) is not None)
        if not keys:
            return []
        cursor = bucket_start(keys[0], interval, window.tz)
    else:
        cursor = bucket_start(window.start, interval, window.tz)
    out: list[str] = []
    while cursor < window.end and len(out) < _MAX_SERIES_POINTS:
        out.append(cursor.isoformat())
        cursor = _next_start(cursor, interval, window.tz)
    return out


def bucket_labels(axis: list[str], interval: str, tz: str) -> list[str] | None:
    """Calendar labels ("Mar 2026", "W14 2026", "10 Oct 2026") for a calendar axis, else
    ``None``."""
    unit = calendar_unit(interval, tz)
    if unit is None:
        return None
    from ...engine.time_windows import period_label

    out = []
    for start in axis:
        moment = _parse_ts(start)
        out.append(period_label(moment, unit, tz) if moment is not None else start)
    return out


def _bucket_key(value: str, interval: str, tz: str = "UTC") -> str | None:
    ts = _parse_ts(value)
    return bucket_start(ts, interval, tz).isoformat() if ts is not None else None


#: The chat-facing words of an entity kind (the summary names the kind, never the value).
ENTITY_WORDS: dict[str, str] = {
    "ip": "the IP", "user": "the user", "host": "the host", "domain": "the domain",
    "hash": "the hash", "url": "the URL",
}


def claim_log_reads(count: int) -> ToolOutcome | None:
    """Hold ``count`` log source reads on this turn's ledger (Round 18, LOGQ SPEC §5),
    or the ``skipped`` notice that the per-question limit is reached. A call outside a
    chat turn (no ledger) is never limited."""
    call = current_call()
    ledger = getattr(call, "taint", None) if call is not None else None
    claim = getattr(ledger, "claim_log_reads", None)
    if not callable(claim) or count <= 0:
        return None
    if claim(count):
        return None
    limit = getattr(ledger, "max_log_reads", None)
    return ToolOutcome.failure(
        f"Not read: this question reached its limit of {fmt_int(limit)} log source reads",
        status="skipped",
    )


def entity_window(ctx: ChatToolContext, args: Any, match: EntityMatch | None) -> Window | str:
    """The call's window: an entity call reads the last 7 days unless a window was asked
    for or selected (LOGQ SPEC §5)."""
    return resolve_window(
        ctx, window=getattr(args, "window", None), time_from=getattr(args, "time_from", None),
        time_to=getattr(args, "time_to", None), default=ENTITY_DEFAULT_WINDOW if match is not None else None,
    )


def may_widen(window: Window, match: EntityMatch | None) -> bool:
    """Only a default entity window widens (never one the analyst or the model chose)."""
    return match is not None and window.source == "default"


def widened_note(narrow: Window, wide: Window) -> str:
    return f"nothing matched in the {narrow.label}; widened once to the {wide.label}"


def _dsl_text(rendering: Any) -> str | None:
    """The native request body as JSON text for the analyst (bounded by the query block;
    a body that does not fit is left out rather than cut into invalid JSON)."""
    body = getattr(rendering, "dsl", None)
    if not isinstance(body, dict):
        return None
    for indent in (2, None):
        try:
            rendered = json.dumps(body, indent=indent, sort_keys=False, default=str,
                                  separators=None if indent else (",", ":"))
        except (TypeError, ValueError):
            return None
        if len(rendered) <= QUERY_TEXT_CHARS:
            return rendered
    return None


#: The longest query text a query artifact carries (the query block's bound).
QUERY_TEXT_CHARS = 4_000


def read_record(
    source_id: Any, source_name: Any, rendering: Any, hits: Any, exact: bool, *,
    window: Window | None = None, status: str = "ok", sent: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """One source read for the audit (``ToolOutcome.reads``, one ``ES_QUERY`` row each):
    the source, the query it ran (its rendering, else the query the connector noted
    before the send in ``sent``, :func:`source_read`), the window read, how it ended
    (``ok``, ``timeout``, ``error``, ``not_searchable``) and, when it answered, its
    hits."""
    query = text(getattr(rendering, "query", None) or "", QUERY_TEXT_CHARS) or None
    language = _query_language(getattr(rendering, "language", None)) if rendering is not None else None
    if query is None and isinstance(sent, dict) and sent.get("query"):
        query = text(sent.get("query"), QUERY_TEXT_CHARS) or None
        language = _query_language(sent.get("language")) if query else None
    if isinstance(sent, dict) and sent.get("status") in REFUSED_READ_STATUSES and status in ("error", "sent"):
        # Round 20 (LOGS SPEC 5.14): refused before any send (the limiter, the audit write).
        status = str(sent["status"])
    answered = status in ("ok", "not_searchable")
    out = {
        "source_id": str(source_id) if source_id else None,
        "source_name": text(source_name or source_id or "", 120),
        "query": query,
        "language": language,
        "hits": int(hits) if answered and isinstance(hits, int) and not isinstance(hits, bool) else None,
        "exact": bool(exact) and answered,
        "status": status,
        "window": window.label if window is not None else None,
        "time_from": text(window.time_from, 40) or None if window is not None else None,
        "time_to": text(window.time_to, 40) or None if window is not None else None,
    }
    if isinstance(sent, dict) and sent.get("read_id"):
        # Round 20 (LOGS-D7): the pre-send row's read id, so the end row names it too.
        out["read_id"] = str(sent["read_id"])
    return out


#: Round 20 (LOGS SPEC 4.4, 4.5): read statuses of a read refused before any send.
REFUSED_READ_STATUSES = ("busy", "audit_failed")
#: The sentence a refused read answers with (to the model and in the run log).
BUSY_SENTENCE = "Not read: the source is busy."


def refusal_status(exc: BaseException) -> str | None:
    """``busy`` (the limiter refused) or ``audit_failed`` (the pre-send row could not be
    written), else ``None``."""
    if isinstance(exc, SourceBusy):
        return "busy"
    if isinstance(exc, AuditWriteFailed):
        return "audit_failed"
    return None


def refused_read_outcome(exc: BaseException, source_id: Any, source_name: Any,
                         window: Window | None) -> ToolOutcome:
    """The outcome of a single-source read refused before its send (Round 20): the busy or
    audit sentence, ``skipped`` (nothing reached the source), and the read's end row."""
    status = refusal_status(exc) or "error"
    sentence = BUSY_SENTENCE if status == "busy" else AuditWriteFailed.sentence
    failed = ToolOutcome.failure(sentence, status="skipped")
    failed.reads = [read_record(source_id, source_name, None, None, False, window=window, status=status)]
    return failed


@contextlib.asynccontextmanager
async def scoped_read(source_id: Any, source_name: Any, window: Window | None, *, metered: bool = True,
                      announce_id: Any = None, sink: dict[str, dict[str, Any]] | None = None,
                      announces: bool = True) -> AsyncIterator[dict[str, Any]]:
    """Round 20 (LOGS SPEC 4.4, 4.5): one chat source read: its read record
    (:func:`source_read`, begun before the send) and its read limiter permit
    (``engine.source_read_limiter.read_scope``, taken before the read's own timer), so the
    connector's ``announce_send`` writes the read's one pre-send row. ``announce_id`` is the id
    the connector announces with (its ``connector_id``) when it differs from ``source_id``;
    ``metered=False`` for a memory read (a push ring, a Demo simulator). ``sink`` collects the
    record by source id. ``SourceBusy`` propagates (the record reads ``busy``).

    ``announces=False`` (a connector or target that does not announce its sends, LOGS-D5): the
    read is announced here once, after the permit and before the read, so the pre-send row is
    written before the send all the same (it names no query: the connector never said it), as
    v1's ``run_v1_es_query`` does for such a source. ``AuditWriteFailed`` propagates."""
    sid = str(announce_id or source_id or "")
    with source_read(source_id, source_name, window) as record:
        if sink is not None:
            sink[str(source_id)] = record
        async with read_scope(sid, record=record, metered=metered):
            if not announces:
                await announce_send(None, "other", source_id=sid, metered=metered)
            yield record


@contextlib.contextmanager
def source_read(source_id: Any, source_name: Any, window: Window | None) -> Iterator[dict[str, Any]]:
    """Begin one source read (Round 18, LOGQ SPEC §7): a ``sent`` record on the running
    call (``ToolCall.sent_reads``) that the connector fills with the query it sends
    (``connectors.base.note_sent_query``) before any answer. A read that never answers
    (a timeout, an error) is then still audited with its source, window and query; one
    that answers is completed with :func:`read_record` (``sent=`` the record)."""
    record = read_record(source_id, source_name, None, None, False, window=window, status="sent")
    call = current_call()
    journal = getattr(call, "sent_reads", None) if call is not None else None
    if isinstance(journal, list):
        journal.append(record)
    with watch_sent_query(record):
        yield record
    if record.get("status") in REFUSED_READ_STATUSES:
        return
    # The block ended without an error: the source answered (a read that raised, or that
    # the lookup's own time cancelled, stays ``sent``).
    record["status"] = "ok"


def mark_widened(reads: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The reads of a widened window, marked so their audit rows say so."""
    for read in reads:
        if isinstance(read, dict):
            read["widened"] = True
    return reads


def query_artifact(aid: str, read: dict[str, Any], rendering: Any, window: Window, *,
                   record_kind: str | None = None) -> Artifact:
    """One source's query block: the KQL rendering, its native Query DSL body and the
    source that ran it (analyst only; the model sees the artifact's id). Round 20: a read
    filtered by kind names it (its KQL shows the ``_index`` clause)."""
    data: dict[str, Any] = {
        "language": _query_language(getattr(rendering, "language", None)),
        "query": text(getattr(rendering, "query", None), QUERY_TEXT_CHARS) or "*",
        "source_name": text(read.get("source_name") or "", 120),
        "hits": read.get("hits") if read.get("exact") else None,
    }
    dsl = _dsl_text(rendering)
    if dsl:
        data["dsl"] = dsl
    sid = read.get("source_id")
    if isinstance(sid, str) and _SOURCE_ID_RE.match(sid):
        data["source_id"] = sid
    if record_kind in RECORD_KIND_WORDS:
        data["record_kind"] = record_kind
    return Artifact(id=aid, kind="query", title="Query", title_trusted=True, data=data,
                    provenance="source", untrusted_labels=True, window=window.label)


_SOURCE_ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,128}$")


def shows_query(rendering: Any, match: EntityMatch | None) -> bool:
    """Whether a source's query block expresses the search it answers (Round 18): any
    rendering of a call without an entity, and of an entity call only a native clause
    that searched the value (its ``entity_fields``). A source that matched the value here
    in its newest events ran no query holding it, so it gets no Copy query block; its
    observation line says "matched in the newest events read"."""
    return match is None or bool(getattr(rendering, "entity_fields", None))


def event_columns(*, multi: bool, entity: bool) -> list[dict[str, Any]]:
    """The matching-events table (Round 18, LOGQ SPEC §5): at most 12 columns, so a
    fan-out entity table leaves Severity out (``log_stats`` breaks severity down). Round 20
    (LOGS SPEC 4.8) adds Kind after Time; a fan-out or an entity table then leaves Outcome
    out."""
    columns = [column("ts", "Time", "time"), column("record_kind", "Kind")]
    if multi:
        columns.append(column("source", "Source", untrusted=True))
    if entity:
        columns.append(column("matched_as", "Matched as"))
    columns += [
        column("ip", "Source IP", "entity", untrusted=True),
        column("dest_ip", "Dest IP", "entity", untrusted=True),
        column("dest_port", "Port", untrusted=True, align="right"),
        column("user", "User", "entity", untrusted=True),
        column("host", "Host", "entity", untrusted=True),
        column("rule", "Rule", untrusted=True),
    ]
    if not (multi and entity):
        columns.append(column("severity", "Severity", "number", align="right"))
    columns.append(column("action", "Action", untrusted=True))
    if not (multi or entity):
        # Round 20: with the Kind column, a fan-out or an entity table leaves Outcome out to
        # stay at 12 columns (``log_stats`` groups by outcome).
        columns.append(column("outcome", "Outcome", untrusted=True))
    columns.append(column("message", "Message", untrusted=True))
    return columns


def entity_observation(match: EntityMatch) -> dict[str, Any]:
    return {"kind": match.kind, "value": match.value, "role_asked": match.role}


def entity_source_entry(name: Any, rendering: Any, *, native: bool,
                        match: EntityMatch | None = None) -> dict[str, Any]:
    """What one source searched the entity on (the observation's per-source line): the
    fields of its native clause and each field it could not search with the reason
    (absent, a type that cannot hold the value, a network on a text field), or "newest
    events, matched here" for a source that cannot compile it. A source that could
    search no field at all says so (``searchable: false`` and why), so "no data" never
    reads as "no hits"."""
    if native and rendering is not None:
        skipped = [s for s in (getattr(rendering, "entity_skipped", None) or []) if isinstance(s, dict)]
        entry: dict[str, Any] = {
            "name": text(name or "", 120),
            "fields_searched": [text(f, 120) for f in (getattr(rendering, "entity_fields", None) or [])][:16],
            "fields_not_in_source": len([s for s in skipped if s.get("reason") == SKIP_ABSENT]),
        }
        others = [{"field": text(s.get("field"), 120), "reason": text(s.get("reason"), 80)}
                  for s in skipped if s.get("reason") != SKIP_ABSENT][:16]
        if others:
            entry["fields_not_searched"] = others
        reason = entity_unsearchable(rendering, match)
        if reason:
            entry["searchable"] = False
            entry["reason"] = reason
        return entry
    return {"name": text(name or "", 120), "fields_searched": "matched in the newest events read"}


def entity_unsearchable(rendering: Any, match: EntityMatch | None) -> str | None:
    """Why a source could not be searched for this value at all (Round 18, LOGQ SPEC
    §2.1), or ``None``: its native clause searched no field and skipped at least one.
    Such a source has no count for the value (never an exact zero, and no widening)."""
    if match is None or rendering is None:
        return None
    if getattr(rendering, "entity_fields", None):
        return None
    skipped = [s for s in (getattr(rendering, "entity_skipped", None) or []) if isinstance(s, dict)]
    if not skipped:
        return None
    reasons = {str(s.get("reason")) for s in skipped}
    if SKIP_CIDR in reasons:
        return ("a network (CIDR) matches ip-typed fields only, and this source maps its address fields as "
                "text or keyword; search a single address instead")
    if reasons <= {SKIP_ABSENT}:
        return f"this source has none of the fields {ENTITY_WORDS.get(match.kind, 'the value')} is searched in"
    return (f"none of this source's fields for {ENTITY_WORDS.get(match.kind, 'the value')} can hold this value "
            "(their type, or they are not searchable)")


def _matched_counts(rows: list[dict[str, Any]]) -> dict[str, int]:
    counts: Counter[str] = Counter()
    for row in rows:
        for label in row.get("_matched") or []:
            counts[label] += 1
    return {LABEL_WORDS.get(k, k): v for k, v in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))}


# --------------------------------------------------------------------------- #
# search_logs
# --------------------------------------------------------------------------- #
class SearchLogsTool(ChatTool):
    name: ClassVar[str] = "search_logs"
    label: ClassVar[str] = "Searched logs"
    running_label: ClassVar[str] = "Searching logs"
    scope: ClassVar[str] = "logs"
    requires: ClassVar[tuple[tuple[str, str], ...]] = (("sources", "read"),)
    data_source: ClassVar[str] = "Connected log sources"
    signature: ClassVar[str] = (
        "search_logs(entity?, entity_kind?, entity_role?=any|source|destination, ip?, user?, host?, rule?, "
        "severity_gte?, contains?, record_kind?=alert|event|undeclared, where? (filter grammar, one source), ids?, "
        "window? or time_from?/time_to? (default 24 hours; 7 days with entity), "
        "source_id?, all_sources?, size?=50 (<=200)) -- matching log events: the count, top values and up to 5 "
        "sample rows (the analyst sees the full table)"
    )
    display_keys: ClassVar[tuple[str, ...]] = (
        "entity", "entity_kind", "entity_role", "ip", "user", "host", "rule", "severity_gte", "contains",
        "record_kind", "window", "time_from", "time_to", "source_id", "all_sources", "size",
    )

    def display_params(self, inp: dict[str, Any]) -> dict[str, Any]:
        params = dict(inp) if isinstance(inp, dict) else {}
        if isinstance(params.get("window"), dict):
            params["window"] = "..".join(str(v) for v in params["window"].values())[:80]
        return super().display_params(params)

    async def run(self, ctx: ChatToolContext, **inp: Any) -> ToolOutcome:
        args, error = parse_input(SearchLogsInput, inp)
        if error is not None:
            return error
        match = args.entity_match()
        if isinstance(match, str):
            return ToolOutcome.failure(match)
        window = entity_window(ctx, args, match)
        if isinstance(window, str):
            return ToolOutcome.failure(window)
        plan = await plan_sources(ctx, args.source_id, args.all_sources)
        if isinstance(plan, ToolOutcome):
            return plan
        try:
            answered = await plan_record_kinds(ctx, plan, args.record_kind, window)
            if answered is not None:
                return answered
            where = await compile_where(ctx, args, plan, window)
            if isinstance(where, str):
                return ToolOutcome.failure(where)
            reads = 1 if plan.mode == "single" else len(plan.targets)
            refused = claim_log_reads(reads)
            if refused is not None:
                return refused
            with where_scope(where):
                outcome = await self._read(ctx, args, window, plan, match)
            if (outcome.ok and may_widen(window, match) and not args.ids
                    and outcome.observation.get("total") == 0
                    and not outcome.observation.get("total_is_lower_bound")):
                outcome = await self._widen(ctx, args, window, plan, match, outcome, reads)
            return outcome
        finally:
            await _close(plan)

    async def _read(self, ctx: ChatToolContext, args: SearchLogsInput, window: Window, plan: _Plan,
                    match: EntityMatch | None) -> ToolOutcome:
        if plan.mode == "single":
            return await self._single(ctx, args, window, plan, match)
        return await self._fanout(ctx, args, window, plan, match)

    async def _widen(self, ctx: ChatToolContext, args: SearchLogsInput, window: Window, plan: _Plan,
                     match: EntityMatch | None, outcome: ToolOutcome, reads: int) -> ToolOutcome:
        """A default 7-day entity read that matched nothing reads the last 30 days once
        (LOGQ SPEC §5), within the per-question read limit, and says so."""
        if claim_log_reads(reads) is not None:
            outcome.observation.setdefault("notes", []).append(
                "not widened to the last 30 days: the per-question read limit is reached")
            return outcome
        wide = resolve_window(ctx, window=ENTITY_WIDE_WINDOW)
        if isinstance(wide, str):
            return outcome
        where = await compile_where(ctx, args, plan, wide)
        if isinstance(where, str):
            return outcome
        with where_scope(where):
            widened = await self._read(ctx, args, wide, plan, match)
        if not widened.ok:
            # The wider read failed: the narrow answer stands, and both reads are audited.
            outcome.reads = list(outcome.reads) + mark_widened(list(widened.reads))
            return outcome
        widened.observation["widened"] = widened_note(window, wide)
        widened.summary += "; widened from the last 7 days"
        widened.reads = list(outcome.reads) + mark_widened(list(widened.reads))
        return widened

    async def _single(self, ctx: ChatToolContext, args: SearchLogsInput, window: Window, plan: _Plan,
                      match: EntityMatch | None = None) -> ToolOutcome:
        conn = plan.connector
        source_id = plan.source_id or getattr(conn, "connector_id", None)
        recount_note: str | None = None
        try:
            async with scoped_read(source_id, plan.name, window, metered=connector_metered(conn),
                                   announce_id=getattr(conn, "connector_id", None) or source_id,
                                   announces=connector_announces(conn)) as sent:
                try:
                    searched = await _rule_search(ctx, conn, args, window, size=args.size, ids=args.ids,
                                                  name=plan.name, match=match, timeout_ms=search_timeout_ms(ctx))
                except (SourceBusy, AuditWriteFailed):
                    raise
                except Exception as exc:  # noqa: BLE001 -- engine template only (§5.2)
                    logger.warning("search_logs failed on %s: %s", plan.name, exc)
                    failed = ToolOutcome.failure("The log source did not answer the search")
                    failed.reads = [read_record(source_id, plan.name, None, None, False, window=window,
                                                status="error", sent=sent)]
                    return failed
                total, total_exact = searched.total, searched.total_exact
                if not total_exact and not args.ids and searched.recountable:
                    counted = await bounded_exact_total(ctx, conn, args, window, match)
                    if counted is not None:
                        total, total_exact = counted, True
                    elif callable(getattr(conn, "aggregate", None)):
                        recount_note = RECOUNT_UNFINISHED
        except (SourceBusy, AuditWriteFailed) as exc:
            return refused_read_outcome(exc, source_id, plan.name, window)
        result = searched.result
        prefs = _effective(conn, ctx.prefs)
        fields = _entity_fields_of(conn, prefs, match) if match is not None else None
        overlay_of = getattr(conn, "aggregate_overlay", None)
        overlay = overlay_of() if callable(overlay_of) else None
        rows = [event_row(ev, plan.name, match=match, fields=fields, source_id=source_id, overlay=overlay,
                          message_field=getattr(prefs, "message_field", None), simulated=is_simulator(conn))
                for ev in searched.events]
        rendering = result.rendering
        status = [{
            "name": plan.name, "status": "ok", "mode": "search", "returned": len(rows),
            "total": total, "total_is_lower_bound": not total_exact, "truncated": total > len(rows),
        }]
        free_text = None
        if args.contains:
            free_text = {
                "contains": args.contains,
                "applied": not args.ids,
                "fields_searched": list(rendering.fields_searched) if rendering and not args.ids else [],
                "matching": "analysed term match (not a substring scan)" if not args.ids else "not applied",
            }
        native = match is not None and compiles_rule_identity(conn) and not args.ids
        unsearchable = entity_unsearchable(rendering, match) if native else None
        read = read_record(source_id, plan.name, rendering, total, total_exact, window=window, sent=sent,
                           status="not_searchable" if unsearchable else "ok")
        if unsearchable:
            # Round 18: no field of this source can hold the value (a network on text
            # IP fields, a type that cannot hold it): no count at all, never a zero.
            failed = ToolOutcome.failure(f"Not searched: {unsearchable}")
            failed.reads = [read]
            return failed
        if recount_note:
            plan.notes.append(recount_note)
        return self._outcome(
            args, window, plan, rows, status, total=total, total_known=total_exact,
            query=rendering.query if rendering else None,
            language=rendering.language if rendering else None,
            free_text=free_text, match=match if not args.ids else None,
            renderings=[(read, rendering)] if rendering is not None else [],
            reads=[read],
            entity_sources=([entity_source_entry(plan.name, rendering, native=native, match=match)]
                            if match is not None else []),
        )

    async def _fanout(self, ctx: ChatToolContext, args: SearchLogsInput, window: Window, plan: _Plan,
                      match: EntityMatch | None = None) -> ToolOutcome:
        totals: dict[str, int | None] = {}
        lower: set[str] = set()
        entity = match if not args.ids else None
        timeout_ms = search_timeout_ms(ctx)
        sent: dict[str, dict[str, Any]] = {}

        def wrap(target: BrowseTarget) -> BrowseTarget:
            async def read(sq: StructuredQuery) -> tuple[list[dict[str, Any]], int | None]:
                # Round 20: the read record and the permit are opened by ``scope`` (below),
                # around this read's own timer.
                return await read_target(sq)

            async def read_target(sq: StructuredQuery) -> tuple[list[dict[str, Any]], int | None]:
                if args.ids:
                    rows, total = await target.read(sq)
                    exact = True
                else:
                    # A rule or an entity reads through the source's own filtered reader
                    # (the Logs page's exact filters); a lower-bound total is remembered.
                    rows, total, exact = await _target_read(target, args, window, size=sq.size,
                                                            match=entity, timeout_ms=timeout_ms)
                if target.mode == "buffer":
                    # A live-tail ring ignores the query: filter its rows HERE, before
                    # the merge caps the result, so non-matching ring rows can never
                    # crowd matching rows of the other sources out of the page.
                    applied = (args.rule is not None or entity is not None) and target.filtered is not None
                    rows = [r for r in rows
                            if _matches_buffer(browse_row(r, match=None if applied else entity), args, window,
                                               rule_applied=applied, match=None if applied else entity)]
                if not exact:
                    lower.add(target.source_id)
                totals[target.source_id] = total
                return rows, total
            return BrowseTarget(target.source_id, target.source_name, target.mode, read,
                                announces=target.announces, simulated=target.simulated)

        sq = _structured_query(args, window, size=args.size, ids=args.ids, timeout_ms=timeout_ms)
        try:
            with capture_renderings() as captured:
                env = await fan_out(
                    [wrap(t) for t in plan.targets], sq,
                    per_source_timeout=_per_source_timeout(ctx), raw_errors=False,
                    scope=target_scope(window, sent),
                )
        except Exception as exc:  # noqa: BLE001
            logger.warning("search_logs fan-out failed: %s", exc)
            return ToolOutcome.failure("The log sources did not answer the search")
        sources = list(env.get("sources", []))
        dropped = {str(src.get("source_id")) for src in sources if src.get("ok") and entity is not None
                   and entity_unsearchable((captured.get(str(src.get("source_id"))) or {}).get("rendering"),
                                           entity)}
        rows = [browse_row(raw_row, match=entity) for raw_row in env.get("logs", [])
                if str(raw_row.get("source_id")) not in dropped]
        # A reader passes on only the number: a total at the 10,000 cap is a lower
        # bound unless one exact count can replace it (concurrently, each bounded by
        # the per-source timeout, so several capped sources cannot add up).
        capped = [
            s["source_id"] for s in sources
            if s.get("ok") and s.get("mode") == "search" and totals.get(s["source_id"]) == ES_TOTAL_CAP
        ]
        recounts = dict(zip(capped, await asyncio.gather(
            *(_exact_source_total(ctx, sid, args, window, entity, record=sent.get(str(sid))) for sid in capped)
        ))) if capped else {}
        if ctx.source_resolver is not None and any(recounts.get(sid) is None for sid in capped):
            plan.notes.append(RECOUNT_UNFINISHED)
        status: list[dict[str, Any]] = []
        total_known = True
        total = 0
        renderings: list[tuple[dict[str, Any], Any]] = []
        reads: list[dict[str, Any]] = []
        entity_sources: list[dict[str, Any]] = []
        for s in sources:
            held = captured.get(str(s.get("source_id")))
            rendering = held.get("rendering") if held else None
            native = entity is not None and rendering is not None and bool(
                getattr(rendering, "entity_fields", None) or getattr(rendering, "entity_skipped", None))
            unsearchable = entity_unsearchable(rendering, entity) if (native and s.get("ok")) else None
            if unsearchable:
                # Round 18: this source holds no field the value can be in: it is not
                # counted (never an exact zero) and says why.
                s = {**s, "ok": False, "unsearchable": unsearchable, "count": 0}
            src_total = totals.get(s["source_id"]) if s.get("ok") else None
            returned = int(s.get("count") or 0)
            src_exact = False
            if s.get("ok") and s.get("mode") == "search" and src_total is not None:
                src_total = int(src_total)
                src_exact = src_total != ES_TOTAL_CAP and s["source_id"] not in lower
                if recounts.get(s["source_id"]) is not None:
                    src_total, src_exact = int(recounts[s["source_id"]]), True
                total += max(src_total, returned)
            elif s.get("ok"):
                total += returned  # a live-tail ring has no total: its rows are a floor
            if s.get("ok") and not src_exact:
                total_known = False
            if s.get("unsearchable"):
                state = "not_searchable"
            elif s.get("ok"):
                state = "ok"
            else:
                state = read_error_state(s.get("error"))
            entry = {
                "name": s.get("source_name"),
                "status": state,
                "mode": s.get("mode"),
                "returned": returned,
                "total": src_total if s.get("mode") == "search" else None,
                "total_is_lower_bound": bool(s.get("ok")) and not src_exact,
                "truncated": bool(s.get("truncated")),
            }
            if s.get("unsearchable"):
                entry["reason"] = s["unsearchable"]
            elif state in REFUSED_READ_STATUSES:
                entry["reason"] = BUSY_SENTENCE if state == "busy" else AuditWriteFailed.sentence
            status.append(entry)
            # Every source the call sent a read to is audited, answered or not (#2).
            read = read_record(s.get("source_id"), s.get("source_name"), rendering,
                               src_total if s.get("mode") == "search" else returned, src_exact,
                               window=window, status=state, sent=sent.get(str(s.get("source_id"))))
            reads.append(read)
            if s.get("ok") and rendering is not None:
                renderings.append((read, rendering))
            if entity is not None:
                entity_sources.append(entity_source_entry(s.get("source_name"), rendering, native=native,
                                                          match=entity))
        notes = list(plan.notes)
        if any(s["mode"] == "buffer" for s in status):
            notes.append("live-tail sources hold only recent events; their rows were filtered here")
        plan.notes = notes
        return self._outcome(args, window, plan, rows, status, total=total, total_known=total_known,
                             match=entity, renderings=renderings, reads=reads, entity_sources=entity_sources)

    def _outcome(
        self,
        args: SearchLogsInput,
        window: Window,
        plan: _Plan,
        rows: list[dict[str, Any]],
        status: list[dict[str, Any]],
        *,
        total: int,
        total_known: bool,
        query: str | None = None,
        language: str | None = None,
        free_text: dict[str, Any] | None = None,
        match: EntityMatch | None = None,
        renderings: list[tuple[dict[str, Any], Any]] | None = None,
        reads: list[dict[str, Any]] | None = None,
        entity_sources: list[dict[str, Any]] | None = None,
    ) -> ToolOutcome:
        event_refs = [r.get("_event_ref") for r in rows]
        matched = _matched_counts(rows) if match is not None else {}
        _strip_private(rows)
        answered = [s for s in status if s["status"] == "ok"]
        if status and not answered:
            reasons = sorted({str(s["reason"]) for s in status if s.get("reason")})
            failed = ToolOutcome.failure(
                f"Not searched: {reasons[0]}" if reasons and len(reasons) == 1
                and all(s["status"] == "not_searchable" for s in status)
                else "No log source answered the search")
            failed.reads = list(reads or [])
            return failed
        returned = len(rows)
        # ``total`` is the exact match count when ``total_known``, else a lower bound
        # (the 10,000 cap, or the rows a ring returned); never below what was returned.
        total = max(int(total or 0), returned)
        complete = total_known and total == returned and not any(s["truncated"] for s in status)
        basis = "exact" if complete else "newest_n"
        coverage_parts = []
        if not complete:
            if total_known:
                coverage_parts.append(f"newest {fmt_int(returned)} of {fmt_int(total)}")
            elif total > returned:
                coverage_parts.append(f"newest {fmt_int(returned)} of at least {fmt_int(total)}")
            else:
                coverage_parts.append(f"newest {fmt_int(returned)} (total unknown)")
        if len(status) > 1 or (status and status[0]["status"] != "ok"):
            coverage_parts.append(f"{len(answered)} of {len(status)} sources answered")
        coverage = "; ".join(coverage_parts) or None
        timestamps = sorted(r["ts"] for r in rows if r.get("ts"))
        multi = plan.mode == "fanout" and len(status) > 1
        top_keys = ("rule", "user", "host", "ip") + (("dest_ip",) if match is not None else ())
        observation: dict[str, Any] = {
            "window": window.label,
            "window_clamped_to_request": window.clamped,
            "filters": args.filters() | ({"ids": len(args.ids)} if args.ids else {}),
            "total": total,
            "total_is_lower_bound": not total_known,
            "returned": returned,
            "basis": basis,
            "time_span": {"earliest": timestamps[0] if timestamps else None,
                          "latest": timestamps[-1] if timestamps else None},
            "top_values": {
                key: _top(rows, key) for key in top_keys
            },
            "sample_rows": [_public_row(r, entity=match is not None) for r in rows[:_SAMPLE_ROWS]],
        }
        if match is not None:
            observation["entity"] = entity_observation(match)
            observation["matched_as_in_returned_rows"] = matched
            observation["entity_note"] = ("matched on every role field listed per source; ip, user and host "
                                          "filter one mapped field only")
            if entity_sources:
                observation["entity_sources"] = entity_sources
        if multi or plan.mode == "fanout":
            observation["sources"] = [
                {k: s.get(k) for k in ("name", "status", "mode", "returned", "total", "total_is_lower_bound",
                                       "truncated", "reason") if k != "reason" or s.get("reason")}
                for s in status
            ]
        else:
            observation["source"] = plan.name
        add_record_kinds(observation, rows, args, total=total, total_known=total_known, plan=plan)
        if free_text:
            observation["free_text"] = free_text
        if plan.notes:
            observation["notes"] = list(plan.notes)
        if total == 0:
            observation["suggestions"] = zero_log_suggestions("search_logs", args, window, plan)

        columns = event_columns(multi=multi, entity=match is not None)
        keys = [c["key"] for c in columns]
        table_data: dict[str, Any] = {"columns": columns, "rows": [[table_cell(r, k) for k in keys] for r in rows]}
        if any(ref is not None for ref in event_refs):
            table_data["event_refs"] = event_refs
        noun = observation_noun(observation, args.record_kind)
        artifacts = [Artifact(
            id="a1", kind="table", title=f"Matching {noun}", title_trusted=True,
            data=table_data,
            provenance="source", untrusted_labels=True, basis=basis,
            total=total if total_known else None, truncated=not complete, window=window.label,
        )]
        for read, rendering in renderings or []:
            if shows_query(rendering, match):
                artifacts.append(query_artifact(f"a{len(artifacts) + 1}", read, rendering, window,
                                                record_kind=args.record_kind))
        if not renderings and query and match is None:
            artifacts.append(Artifact(
                id=f"a{len(artifacts) + 1}", kind="query", title="Query", title_trusted=True,
                data={"language": _query_language(language), "query": text(query, 4000) or "*",
                      "source_name": text(plan.name, 120), "hits": total if total_known else None},
                provenance="source", untrusted_labels=True, window=window.label,
            ))
        if complete and returned >= 2:
            interval = auto_interval(window)
            observed = [r["ts"] for r in rows if r.get("ts")]
            axis = bucket_axis(window, interval, observed)
            counts = Counter(_bucket_key(t, interval, window.tz) for t in observed)
            if len(axis) >= 2:
                artifacts.append(Artifact(
                    id=f"a{len(artifacts) + 1}", kind="series", title=f"{noun.capitalize()} over time",
                    title_trusted=True,
                    data={"x": axis, "unit": "count", "bucket": interval,
                          "series": [{"key": "events", "label": noun.capitalize(),
                                      "values": [counts.get(t, 0) for t in axis]}],
                          "last_in_progress": window.time_to == "now",
                          **_calendar_axis_data(axis, interval, window)},
                    provenance="source", basis="exact", total=total, window=window.label,
                ))

        if multi or plan.mode == "fanout":
            where = f"across {len(answered)} of {len(status)} sources"
        else:
            where = "in 1 source"
        subject = f" {ENTITY_WORDS[match.kind]}" if match is not None else ""
        # Round 20 (CHATUI review X6): the noun of what was counted ("records" when the kinds mix).
        summary = f"{count_phrase(total, noun, exact=total_known)} matched{subject} {where}"
        summary += f" ({window.label})"
        if not complete:
            summary += f"; showing the newest {fmt_int(returned)}"
        if window.clamped:
            summary += "; window limited to the selected range"
        untrusted = {k: str(v) for k, v in args.filters().items() if isinstance(v, (str, int, float))}
        query_text = query
        if renderings and len(renderings) == 1:
            query_text = getattr(renderings[0][1], "query", None) or query
        elif renderings:
            query_text = None
        return ToolOutcome(
            ok=True,
            summary=summary,
            untrusted_params=untrusted,
            observation=observation,
            artifacts=artifacts,
            query=query_text,
            rows=returned,
            basis=basis,
            coverage=coverage,
            sources=[str(s["name"]) for s in status if s.get("name")],
            reads=list(reads or []),
        )


# --------------------------------------------------------------------------- #
# log_stats
# --------------------------------------------------------------------------- #
@dataclass
class _SeverityFold:
    """One source's events folded into the five named levels (Round 14 SPEC §4.7.2).

    ``tally`` holds each level's count, raw values, rules and source; ``trend`` each
    level's counts per sparkline bucket (bucket index, ``None`` when the source could
    not bucket them); ``exact`` says the fold counted every matching event (a complete
    composite aggregation, or a sample that held the whole population), else it is the
    newest events read (``counted`` of them)."""

    tally: SeverityTally
    trend: dict[str, Counter] | None
    exact: bool
    counted: int


@dataclass
class _SourceStats:
    name: str
    status: str = "ok"                   # ok | error | timeout
    mode: str = "search"
    exact: bool = False
    total: int | None = None
    # False when ``total`` is only a lower bound (the backend's 10,000 cap).
    total_exact: bool = True
    sampled: int = 0
    groups: dict[str, Counter] = field(default_factory=dict)
    other: dict[str, int] = field(default_factory=dict)
    distinct: dict[str, int] = field(default_factory=dict)
    # True only when ``distinct`` counts every value of the population exactly (a
    # sample that holds every match). A backend's distinct count is an approximation
    # (``AggregateResult.distinct``), and a partial sample's is only its own.
    distinct_exact: bool = False
    over_time: Counter = field(default_factory=Counter)
    matrix: dict[str, Counter] = field(default_factory=dict)
    query: str | None = None
    # False when the source counted exactly but could not bucket by a CALENDAR period
    # (a third-party aggregate without ``time_zone``): no series is drawn from it.
    over_time_ok: bool = True
    # Round 14: the source's id (a drill names it) and the ceiling its raw severity
    # values are projected through; the severity breakdown when one was asked for.
    source_id: str | None = None
    scale_max: float = DEFAULT_SEVERITY_SCALE_MAX
    severity: _SeverityFold | None = None
    # Round 18 (LOGQ SPEC §4, §7): the native query (KQL rendering and its Query DSL
    # body), the group fields this source does not have (with the reason), and the
    # earliest and latest matching event when the source counted them.
    rendering: Any = None
    unavailable: dict[str, str] = field(default_factory=dict)
    first_seen: str | None = None
    last_seen: str | None = None
    #: How this source matched an entity: natively (its fields) or over the newest events.
    entity_native: bool = False
    #: The read record begun before the send (``source_read``: the query the connector
    #: sent), and why a source that could not search the entity at all was left out.
    sent: dict[str, Any] | None = None
    reason: str | None = None


def trend_width(window: Window) -> tuple[str, int] | None:
    """The sparkline bucket of a severity trend: the narrowest fixed width that cuts the
    window into at most 24 epoch-aligned buckets, or ``None`` for all time (no start)."""
    if window.all_time:
        return None
    span = max(1.0, (window.end - window.start).total_seconds())
    for token, seconds in _TREND_WIDTHS:
        if math.ceil(span / seconds) + 1 <= _TREND_POINTS:
            return token, seconds
    return _TREND_WIDTHS[-1]


def _trend_index(value: Any, seconds: int) -> int | None:
    moment = value if isinstance(value, datetime) else _parse_ts(value)
    if moment is None:
        return None
    return int(moment.timestamp()) // seconds


def trend_axis(window: Window, seconds: int) -> list[int]:
    """The bucket indexes covering ``[start, end)``, oldest first (at most 24)."""
    first = int(window.start.timestamp()) // seconds
    last = int((window.end - timedelta(microseconds=1)).timestamp()) // seconds
    return list(range(first, last + 1))[-_TREND_POINTS:]


def _fold_rows(rows: list[dict[str, Any]], scale_max: float, source: str, width: tuple[str, int] | None,
               *, exact: bool) -> _SeverityFold:
    """Fold sampled identity rows (their own ``severity`` and ``rule``) into levels."""
    tally = SeverityTally()
    trend: dict[str, Counter] | None = {level: Counter() for level in SEVERITY_LEVELS} if width else None
    for row in rows:
        rule = raw_value(row, "rule")  # the stored value, as the rule table groups it
        level = tally.add(row.get("severity"), scale_max=scale_max, count=1,
                          rule=str(rule) if rule not in (None, "") else None, source=source)
        if trend is not None and width is not None:
            index = _trend_index(row.get("ts"), width[1])
            if index is not None:
                trend[level][index] += 1
    return _SeverityFold(tally=tally, trend=trend, exact=exact, counted=tally.total)


async def _fold_composite(
    conn: Any, prefs: Any, query: StructuredQuery, scale_max: float, source: str, width: tuple[str, int] | None,
    *, rule_alias: str | None = None,
) -> _SeverityFold | None:
    """An EXACT fold through the connector's composite aggregation (severity then rule,
    every combination paged), and the trend through a second one (severity per time
    bucket, or each level's raw range per bucket when the values are a continuous
    score). ``None`` when the source cannot count every combination (no composite, a
    cap reached, a partial answer): the caller then states a sample instead."""
    composite = getattr(conn, "aggregate_composite", None)
    if not callable(composite):
        return None
    try:
        result = await composite(prefs, query, ["severity", rule_alias or "rule"])
    except Exception as exc:  # noqa: BLE001 -- the stated sample stands in
        logger.info("severity composite on %s failed: %s", source, exc)
        return None
    if result is None or not getattr(result, "complete", False):
        return None
    tally = SeverityTally()
    for keys, count in result.rows:
        raw = keys[0] if keys else None
        rule = keys[1] if len(keys) > 1 else None
        tally.add(raw, scale_max=scale_max, count=int(count),
                  rule=str(rule) if rule not in (None, "") else None, source=source)
    if tally.total != int(result.total or 0):
        # A multi-valued rule field counted an event more than once: not one per event.
        return None
    trend: dict[str, Counter] | None = None
    if width is not None:
        trend = await _composite_trend(conn, prefs, query, scale_max, width)
    return _SeverityFold(tally=tally, trend=trend, exact=True, counted=tally.total)


async def _composite_trend(
    conn: Any, prefs: Any, query: StructuredQuery, scale_max: float, width: tuple[str, int],
) -> dict[str, Counter] | None:
    token, seconds = width
    trend: dict[str, Counter] = {level: Counter() for level in SEVERITY_LEVELS}
    try:
        series = await conn.aggregate_composite(prefs, query, ["severity"], interval=token)
    except Exception:  # noqa: BLE001 -- no trend rather than a wrong one
        series = None
    if series is not None and getattr(series, "complete", False):
        for keys, count in series.rows:
            index = _trend_index(keys[0] if keys else None, seconds)
            if index is not None:
                trend[level_of_raw(keys[1] if len(keys) > 1 else None, scale_max)][index] += int(count)
        return trend
    levels = getattr(conn, "aggregate_level_series", None)
    if not callable(levels):
        return None
    try:
        ranged = await levels(prefs, query, level_ranges(scale_max), interval=token)
    except Exception:  # noqa: BLE001
        ranged = None
    if ranged is None or not getattr(ranged, "complete", False):
        return None
    for keys, count in ranged.rows:
        index = _trend_index(keys[0] if keys else None, seconds)
        level = keys[1] if len(keys) > 1 else None
        if index is not None and level in trend:
            trend[level][index] += int(count)
    return trend


async def call_aggregate(
    conn: Any, prefs: Any, query: StructuredQuery, group_by: list[str], interval: str | None, top_n: int,
    tz: str, *, record_kind_indices: Any = None, rule_alias: str | None = None,
) -> tuple[Any, bool]:
    """:func:`_call_aggregate`, with ``rule_alias`` (:func:`module_rule_alias`) counting the
    ``rule`` group by that field and reporting it under ``rule`` again."""
    if not rule_alias or "rule" not in group_by or rule_alias in group_by:
        return await _call_aggregate(conn, prefs, query, group_by, interval, top_n, tz,
                                     record_kind_indices=record_kind_indices)
    aliased = [rule_alias if g == "rule" else g for g in group_by]
    agg, bucketed = await _call_aggregate(conn, prefs, query, aliased, interval, top_n, tz,
                                          record_kind_indices=record_kind_indices)
    if agg is not None:
        for name in ("groups", "other", "distinct", "unavailable"):
            values = getattr(agg, name, None)
            if isinstance(values, dict) and rule_alias in values:
                values["rule"] = values.pop(rule_alias)
        overlapping = getattr(agg, "overlapping", None)
        if isinstance(overlapping, list):
            agg.overlapping = ["rule" if g == rule_alias else g for g in overlapping]
    return agg, bucketed


async def _call_aggregate(
    conn: Any, prefs: Any, query: StructuredQuery, group_by: list[str], interval: str | None, top_n: int,
    tz: str, *, record_kind_indices: Any = None,
) -> tuple[Any, bool]:
    """``conn.aggregate`` with the operator timezone when the connector takes one (the
    bundled Elastic/OpenSearch/Wazuh connectors bucket CALENDAR periods in it). A
    connector without ``time_zone`` is asked for no histogram at all for a calendar
    interval (its exact counts still stand; its series would be cut differently), so
    the second value says whether ``over_time`` holds this interval's buckets."""
    aggregate = conn.aggregate
    try:
        parameters = inspect.signature(aggregate).parameters
    except (TypeError, ValueError):
        parameters = {}
    takes_zone = "time_zone" in parameters
    # Round 18: an entity count also asks for the first and last matching event.
    extra: dict[str, Any] = (
        {"bounds": True} if "bounds" in parameters and getattr(query, "entity_any", None) is not None else {})
    if RECORD_KIND_FIELD in group_by:
        # Round 20 (LOGS SPEC 4.8): the record kind split needs the source's indices by kind.
        if "record_kind_indices" in parameters:
            extra["record_kind_indices"] = record_kind_indices
        else:
            group_by = [g for g in group_by if g != RECORD_KIND_FIELD]
    if takes_zone:
        return await aggregate(prefs, query, group_by, interval, top_n, time_zone=tz, **extra), True
    if calendar_unit(interval, tz) is not None:
        return await aggregate(prefs, query, group_by, None, top_n), False
    return await aggregate(prefs, query, group_by, interval, top_n), True


def stats_record_kinds(stats: Any, args: Any) -> dict[str, Any]:
    """Round 20 (LOGS SPEC 4.8): one source's ``record_kinds`` in a count: exact from the
    ``record_kind`` group (or the kind filter with an exact total), else over the rows read."""
    if getattr(stats, "status", "ok") != "ok":
        return {}
    kind = getattr(args, "record_kind", None)
    group = (getattr(stats, "groups", None) or {}).get(RECORD_KIND_FIELD)
    if group:
        exact = bool(getattr(stats, "exact", False))
        return {"record_kinds": {k: int(group.get(k, 0)) for k in RECORD_KIND_WORDS if group.get(k)},
                "record_kinds_basis": "exact" if exact else "rows"}
    if kind is not None and getattr(stats, "total", None) is not None:
        exact = bool(getattr(stats, "exact", False)) and bool(getattr(stats, "total_exact", True))
        return {"record_kinds": {kind: int(stats.total)}, "record_kinds_basis": "exact" if exact else "rows"}
    return {}


def stats_kind_totals(observation: dict[str, Any], answered: list[Any], args: Any) -> None:
    """The call's ``record_kinds`` (summed over the sources that report them) and its sentence."""
    total: Counter[str] = Counter()
    exact = True
    reported = False
    for stats in answered:
        entry = stats_record_kinds(stats, args)
        if not entry:
            continue
        reported = True
        total.update(entry["record_kinds"])
        exact = exact and entry["record_kinds_basis"] == "exact"
    if getattr(args, "record_kind", None) is not None:
        observation["record_kind"] = args.record_kind
    if not reported:
        return
    observation["record_kinds"] = {k: total[k] for k in RECORD_KIND_WORDS if total.get(k)}
    observation["record_kinds_basis"] = "exact" if exact else "rows"
    observation["record_kinds_sentence"] = kinds_sentence(observation["record_kinds"])


def _stats_from_aggregate(name: str, agg: Any, group_by: list[str]) -> _SourceStats:
    stats = _SourceStats(name=name, exact=True, total=int(agg.total or 0))
    unavailable = dict(getattr(agg, "unavailable", None) or {})
    for fld in group_by:
        if fld in unavailable:
            continue
        stats.groups[fld] = Counter({b.key: int(b.count) for b in agg.groups.get(fld, [])})
        stats.other[fld] = int(agg.other.get(fld, 0) or 0)
        if fld in agg.distinct:
            stats.distinct[fld] = int(agg.distinct[fld])
    stats.over_time = Counter({b.key: int(b.count) for b in agg.over_time})
    if agg.matrix:
        stats.matrix = {k: Counter({b.key: int(b.count) for b in v}) for k, v in agg.matrix.items()}
    stats.query = agg.rendering.query if agg.rendering else None
    stats.rendering = agg.rendering
    stats.unavailable = unavailable
    stats.first_seen = getattr(agg, "first_seen", None)
    stats.last_seen = getattr(agg, "last_seen", None)
    return stats


def _stats_from_rows(
    name: str, rows: list[dict[str, Any]], total: int | None, group_by: list[str], interval: str,
    *, mode: str = "search", top_n: int, total_exact: bool = True, tz: str = "UTC",
) -> _SourceStats:
    # A sample that holds every matching event (the source's exact match total) IS
    # the population, so its counts are exact.
    complete = total is not None and total_exact and len(rows) >= total
    stats = _SourceStats(name=name, mode=mode, exact=complete, total=total, total_exact=total_exact,
                         sampled=len(rows), distinct_exact=complete)
    first = group_by[0] if group_by else None
    # A rule is grouped by its STORED value (never the bounded display copy), so a drill
    # built from the group key names exactly what events carry (SPEC §4.6.3), as the
    # aggregate path's raw terms keys do. Round 18: "matched as" counts every label of
    # an event (overlapping), and an extended field no sampled event carries reads "not
    # available in this source", never an empty list.
    for fld in group_by:
        counter: Counter[str] = Counter(v for r in rows for v in group_values(r, fld))
        if not counter and rows and (fld in EXTENDED_GROUP_FIELDS or fld == MATCHED_AS_FIELD):
            stats.unavailable[fld] = _NO_SAMPLED_VALUE
            continue
        ranked = dict(sorted(counter.items(), key=lambda kv: (-kv[1], kv[0]))[:top_n])
        stats.groups[fld] = Counter(ranked)
        stats.other[fld] = 0 if fld == MATCHED_AS_FIELD else max(0, sum(counter.values()) - sum(ranked.values()))
        stats.distinct[fld] = len(counter)
    for r in rows:
        key = _bucket_key(r.get("ts") or "", interval, tz)
        if key is None:
            continue
        stats.over_time[key] += 1
        if first:
            for value in group_values(r, first):
                stats.matrix.setdefault(value, Counter())[key] += 1
    stamps = sorted(r["ts"] for r in rows if r.get("ts"))
    if stamps:
        stats.first_seen, stats.last_seen = stamps[0], stamps[-1]
    return stats


def _named_source(plan: _Plan, ctx: ChatToolContext) -> str | None:
    """The one source a call read BY NAME (the request's selection, the call's own
    ``source_id``, a one-source fan-out), else ``None`` (every source, or the implicit
    primary source whose id is not known here)."""
    if ctx.source_id:
        return ctx.source_id
    if plan.source_id:
        return plan.source_id
    return None


class LogStatsTool(ChatTool):
    name: ClassVar[str] = "log_stats"
    # Round 20 (CHATUI review X6): a count may span alerts and event logs, so it counts records.
    label: ClassVar[str] = "Counted log records"
    running_label: ClassVar[str] = "Counting log records"
    scope: ClassVar[str] = "logs"
    requires: ClassVar[tuple[tuple[str, str], ...]] = (("sources", "read"),)
    data_source: ClassVar[str] = "Connected log sources"
    # An aggregate (all-time and year-long counts, compared periods): the long budget
    # of SPEC P0-4, never the shorter per-lookup budget (``chat_agent.tool_timeout_s``).
    # Stop still cancels it at once.
    timeout_s: ClassVar[float] = AGGREGATE_TOOL_TIMEOUT_S
    signature: ClassVar[str] = (
        "log_stats(group_by?=[rule] (<=3 of ip|user|host|rule|rule_name|severity|action|dest_ip|src_ip_any|"
        "dest_port|domain|dns|url_path|process|parent_process|hash|outcome|category|country|user_agent|"
        "matched_as|record_kind), top_n?=10 (<=50), interval?=auto|5m|15m|1h|6h|1d|1w|1M|1q|1y, window? or "
        "time_from?/time_to? (default 24 hours; 7 days with entity), compare?, entity?, entity_kind?, "
        "entity_role?, ip?, user?, host?, rule?, severity_gte?, contains?, record_kind?=alert|event|undeclared, "
        "where? (filter grammar, one source), source_id?, all_sources?, "
        "include_heatmap?) -- event counts, top values and events over time; exact where the source can "
        "count, else the newest 200 per source"
    )
    display_keys: ClassVar[tuple[str, ...]] = (
        "group_by", "top_n", "interval", "entity", "entity_kind", "entity_role", "ip", "user", "host", "rule",
        "severity_gte", "contains", "record_kind", "window", "time_from", "time_to", "compare", "source_id",
        "all_sources",
    )

    def display_params(self, inp: dict[str, Any]) -> dict[str, Any]:
        params = dict(inp) if isinstance(inp, dict) else {}
        group_by = params.get("group_by")
        if isinstance(group_by, list):
            params["group_by"] = ",".join(str(g) for g in group_by[:3])
        for key in ("window", "compare"):
            if isinstance(params.get(key), (dict, list)):
                params[key] = str(params[key])[:80]
        return super().display_params(params)

    async def run(self, ctx: ChatToolContext, **inp: Any) -> ToolOutcome:
        args, error = parse_input(LogStatsInput, inp)
        if error is not None:
            return error
        match = args.entity_match()
        if isinstance(match, str):
            return ToolOutcome.failure(match)
        if match is None and MATCHED_AS_FIELD in args.group_by:
            return ToolOutcome.failure("Invalid input: group_by matched_as needs an entity")
        window = entity_window(ctx, args, match)
        if isinstance(window, str):
            return ToolOutcome.failure(window)
        # One window for the total, the series and the compared periods: aligned to
        # whole periods for a series in days or longer (P0-5).
        window, interval = aligned_log_window(window, args.interval)
        periods = resolve_periods(ctx, window, args.compare)
        if isinstance(periods, str):
            return ToolOutcome.failure(periods)
        plan = await plan_sources(ctx, args.source_id, args.all_sources)
        if isinstance(plan, ToolOutcome):
            return plan
        group_by = list(args.group_by)
        try:
            answered = await plan_record_kinds(ctx, plan, args.record_kind, window)
            if answered is not None:
                return answered
            where = await compile_where(ctx, args, plan, window)
            if isinstance(where, str):
                return ToolOutcome.failure(where)
            with where_scope(where):
                outcome = await self._count(ctx, args, window, interval, periods, plan, group_by, match)
            if (outcome.ok and may_widen(window, match) and len(periods) <= 1
                    and outcome.observation.get("total") == 0
                    and not outcome.observation.get("total_is_lower_bound")):
                sources = 1 if plan.mode == "single" else len(plan.targets)
                if claim_log_reads(sources) is not None:
                    outcome.observation.setdefault("notes", []).append(
                        "not widened to the last 30 days: the per-question read limit is reached")
                    return outcome
                wide = resolve_window(ctx, window=ENTITY_WIDE_WINDOW)
                if not isinstance(wide, str):
                    wide, wide_interval = aligned_log_window(wide, args.interval)
                    wide_periods = resolve_periods(ctx, wide, None)
                    if not isinstance(wide_periods, str):
                        with where_scope(where):
                            widened = await self._count(ctx, args, wide, wide_interval, wide_periods, plan,
                                                        group_by, match, claimed=True)
                        if widened.ok:
                            widened.observation["widened"] = widened_note(window, wide)
                            widened.summary += "; widened from the last 7 days"
                            widened.reads = list(outcome.reads) + mark_widened(list(widened.reads))
                            outcome = widened
                        else:
                            # The wider read failed: the narrow count stands; both are audited.
                            outcome.reads = list(outcome.reads) + mark_widened(list(widened.reads))
            return outcome
        finally:
            await _close(plan)

    async def _count(
        self, ctx: ChatToolContext, args: LogStatsInput, window: Window, interval: str, periods: Any,
        plan: _Plan, group_by: list[str], match: EntityMatch | None, *, claimed: bool = False,
    ) -> ToolOutcome:
        """One counted window (and its compared periods), within the read limit."""
        compared: list[list[_SourceStats]] = []
        # The window and every compared period are read at the same time: a
        # comparison costs the slowest period, not the sum of them (P0-4). Only the
        # asked window reads a severity breakdown; a compared period counts levels
        # only as its top values.
        others = [p.window for p in periods if p.window is not window] if len(periods) > 1 else []
        if not claimed:
            sources = 1 if plan.mode == "single" else len(plan.targets)
            refused = claim_log_reads(sources * (1 + len(others)))
            if refused is not None:
                return refused
        reads = await asyncio.gather(*(self._read(ctx, args, w, plan, group_by, interval,
                                                  severity=w is window and "severity" in group_by, match=match)
                                       for w in [window, *others]))
        per_source = reads[0]
        if others:
            by_window = dict(zip((id(w) for w in others), reads[1:]))
            compared = [per_source if p.window is window else by_window[id(p.window)] for p in periods]
        outcome = self._outcome(ctx, args, window, plan, per_source, group_by, interval, match=match)
        if outcome.ok and compared:
            # Round 20 (CHATUI review X6): every period counts the same filter, so a kind filter
            # names the noun of each; without one the periods' kinds are not known (an earlier
            # period may hold another kind), so they compare records.
            _add_log_comparison(outcome, window, periods, compared, group_by,
                                noun=records_noun(args.record_kind))
        if others:
            for other_window, per in zip(others, reads[1:]):
                outcome.reads.extend(_stats_reads(per, other_window))
        return outcome

    async def _read(
        self, ctx: ChatToolContext, args: LogStatsInput, window: Window, plan: _Plan,
        group_by: list[str], interval: str, *, severity: bool = False, match: EntityMatch | None = None,
    ) -> list[_SourceStats]:
        if plan.mode == "single":
            return [await self._single(ctx, args, window, plan, group_by, interval, severity=severity, match=match)]
        return await self._fanout(ctx, args, window, plan, group_by, interval, severity=severity, match=match)

    async def _single(
        self, ctx: ChatToolContext, args: LogStatsInput, window: Window, plan: _Plan,
        group_by: list[str], interval: str, *, severity: bool = False, match: EntityMatch | None = None,
    ) -> _SourceStats:
        source_id = plan.source_id or getattr(plan.connector, "connector_id", None)
        sink: dict[str, dict[str, Any]] = {}
        try:
            async with scoped_read(source_id, plan.name, window, metered=connector_metered(plan.connector),
                                   announce_id=getattr(plan.connector, "connector_id", None) or source_id,
                                   sink=sink, announces=connector_announces(plan.connector)):
                try:
                    stats = await self._read_connector(ctx, plan.connector, plan.name, args, window, group_by,
                                                       interval, scale_max=source_scale_max(ctx.prefs, source_id),
                                                       severity=severity, match=match)
                except (SourceBusy, AuditWriteFailed):
                    raise
                except Exception as exc:  # noqa: BLE001 (stated as a failed source, and audited)
                    logger.warning("log_stats read failed on %s: %s", plan.name, exc)
                    stats = _SourceStats(name=plan.name, status="error")
        except (SourceBusy, AuditWriteFailed) as exc:
            stats = _SourceStats(name=plan.name, status=refusal_status(exc) or "error")
            stats.reason = BUSY_SENTENCE if stats.status == "busy" else AuditWriteFailed.sentence
        sent = sink.get(str(source_id))
        stats.source_id = plan.source_id or (str(source_id) if source_id else None)
        stats.sent = sent
        _mark_unsearchable(stats, match)
        return stats

    async def _read_connector(
        self, ctx: ChatToolContext, conn: Any, name: str, args: LogStatsInput, window: Window,
        group_by: list[str], interval: str, *, scale_max: float = DEFAULT_SEVERITY_SCALE_MAX,
        severity: bool = False, match: EntityMatch | None = None,
    ) -> _SourceStats:
        width = trend_width(window) if severity else None
        native = match is None or compiles_rule_identity(conn)
        kind_python = args.record_kind is not None and not compiles_rule_identity(conn)
        if callable(getattr(conn, "aggregate", None)) and native and not kind_python:
            index_any = await kind_index_any(ctx, conn, args, window)
            query = _structured_query(args, window, size=0, conn=conn, match=match,
                                      timeout_ms=aggregate_timeout_ms(ctx), index_any=index_any)
            try:
                alias = module_rule_alias(conn, ctx.prefs, args.record_kind)
                agg, bucketed = await call_aggregate(
                    conn, ctx.prefs, query, group_by, interval, args.top_n, window.tz,
                    record_kind_indices=await kinds_for_group(ctx, conn, group_by, window), rule_alias=alias,
                )
            except (SourceBusy, AuditWriteFailed):
                raise
            except Exception as exc:  # noqa: BLE001 — degrade to the sample path
                logger.info("aggregate on %s failed: %s", name, exc)
                agg, bucketed = None, False
            if agg is not None:
                stats = _stats_from_aggregate(name, agg, group_by)
                stats.over_time_ok = bucketed
                stats.scale_max = scale_max
                stats.entity_native = match is not None
                if severity:
                    stats.severity = await _fold_composite(conn, ctx.prefs, query, scale_max, name, width,
                                                           rule_alias=alias)
                    if stats.severity is None:
                        stats.severity = await self._sampled_fold(ctx, conn, name, args, window, scale_max, width,
                                                                  match=match)
                return stats
        try:
            searched = await _rule_search(ctx, conn, args, window, size=_STATS_SAMPLE, name=name, match=match,
                                          timeout_ms=search_timeout_ms(ctx))
        except (SourceBusy, AuditWriteFailed):
            raise
        except Exception as exc:  # noqa: BLE001 -- engine template only
            logger.warning("log_stats sample search failed on %s: %s", name, exc)
            return _SourceStats(name=name, status="error")
        prefs = _effective(conn, ctx.prefs)
        fields = _entity_fields_of(conn, prefs, match) if match is not None else None
        overlay_of = getattr(conn, "aggregate_overlay", None)
        rows = [event_row(ev, name, match=match, fields=fields, overlay=overlay_of() if callable(overlay_of) else None,
                          simulated=is_simulator(conn))
                for ev in searched.events]
        stats = _stats_from_rows(name, rows, searched.total, group_by, interval, top_n=args.top_n,
                                 total_exact=searched.total_exact, tz=window.tz)
        rendering = searched.result.rendering
        stats.query = rendering.query if rendering else None
        stats.rendering = rendering
        stats.scale_max = scale_max
        stats.entity_native = match is not None and compiles_rule_identity(conn)
        if severity:
            stats.severity = _fold_rows(rows, scale_max, name, width, exact=stats.exact)
        return stats

    async def _sampled_fold(
        self, ctx: ChatToolContext, conn: Any, name: str, args: LogStatsInput, window: Window,
        scale_max: float, width: tuple[str, int] | None, *, match: EntityMatch | None = None,
    ) -> _SeverityFold | None:
        """The newest :data:`_STATS_SAMPLE` events of a source whose counts were exact
        but whose severity by rule could not be counted exactly (stated as a sample)."""
        try:
            searched = await _rule_search(ctx, conn, args, window, size=_STATS_SAMPLE, name=name, match=match,
                                          timeout_ms=search_timeout_ms(ctx))
        except Exception as exc:  # noqa: BLE001 -- no breakdown for this source
            logger.info("severity sample on %s failed: %s", name, exc)
            return None
        rows = [event_row(ev, name, simulated=is_simulator(conn)) for ev in searched.events]
        whole = searched.total_exact and len(rows) >= searched.total
        return _fold_rows(rows, scale_max, name, width, exact=whole)

    async def _fanout(
        self, ctx: ChatToolContext, args: LogStatsInput, window: Window, plan: _Plan,
        group_by: list[str], interval: str, *, severity: bool = False, match: EntityMatch | None = None,
    ) -> list[_SourceStats]:
        timeout = _aggregate_source_timeout(ctx)
        width = trend_width(window) if severity else None

        async def one(target: BrowseTarget) -> _SourceStats:
            scale = float(getattr(target, "scale_max", DEFAULT_SEVERITY_SCALE_MAX) or DEFAULT_SEVERITY_SCALE_MAX)
            if target.mode == "search" and ctx.source_resolver is not None:
                resolved = await resolve_source(ctx, target.source_id)
                if resolved is not None:
                    conn, _name, closer = resolved
                    agg, bucketed = None, False
                    fold: _SeverityFold | None = None
                    try:
                        if callable(getattr(conn, "aggregate", None)) and (
                                (match is None and args.record_kind is None) or compiles_rule_identity(conn)):
                            index_any = await kind_index_any(ctx, conn, args, window)
                            query = _structured_query(args, window, size=0, conn=conn, match=match,
                                                      timeout_ms=aggregate_timeout_ms(ctx), index_any=index_any)
                            alias = module_rule_alias(conn, ctx.prefs, args.record_kind)
                            agg, bucketed = await call_aggregate(
                                conn, ctx.prefs, query, group_by, interval, args.top_n, window.tz,
                                record_kind_indices=await kinds_for_group(ctx, conn, group_by, window),
                                rule_alias=alias,
                            )
                            if agg is not None and severity:
                                fold = await _fold_composite(conn, ctx.prefs, query, scale, target.source_name, width,
                                                             rule_alias=alias)
                                if fold is None:
                                    fold = await self._sampled_fold(ctx, conn, target.source_name, args, window,
                                                                    scale, width, match=match)
                    except (SourceBusy, AuditWriteFailed):
                        raise
                    except Exception:  # noqa: BLE001 — degrade to the sample read
                        agg = None
                    finally:
                        if closer is not None:
                            try:
                                await _maybe_await(closer())
                            except Exception:  # noqa: BLE001
                                pass
                    if agg is not None:
                        stats = _stats_from_aggregate(target.source_name, agg, group_by)
                        stats.over_time_ok = bucketed
                        stats.source_id, stats.scale_max, stats.severity = target.source_id, scale, fold
                        stats.entity_native = match is not None
                        return stats
            raw_rows, total, total_exact = await _target_read(target, args, window, size=_STATS_SAMPLE,
                                                              match=match, timeout_ms=search_timeout_ms(ctx))
            rows = [browse_row(r, match=match) for r in raw_rows]
            if target.mode == "buffer":
                applied = target.filtered is not None
                rows = [r for r in rows if _matches_buffer(r, args, window,
                                                           rule_applied=args.rule is not None and applied,
                                                           match=None if applied else match)]
                total = None
            stats = _stats_from_rows(
                target.source_name, rows, total, group_by, interval, mode=target.mode, top_n=args.top_n,
                total_exact=total is None or (total_exact and int(total) != ES_TOTAL_CAP), tz=window.tz,
            )
            stats.source_id, stats.scale_max = target.source_id, scale
            if severity:
                stats.severity = _fold_rows(rows, scale, target.source_name, width, exact=stats.exact)
            return stats

        sent: dict[str, dict[str, Any]] = {}

        async def started(target: BrowseTarget) -> _SourceStats:
            # Begun before the send, so a source that never answers is audited too; the read
            # record and its permit (Round 20) are opened before the source's own timer.
            async with scoped_read(target.source_id, target.source_name, window, metered=target.metered,
                                   sink=sent, announces=target.announces):
                return await asyncio.wait_for(one(target), timeout=timeout)

        async def guarded(target: BrowseTarget) -> _SourceStats:
            try:
                return await started(target)
            except (SourceBusy, AuditWriteFailed) as exc:
                refused = _SourceStats(name=target.source_name, status=refusal_status(exc) or "error",
                                       mode=target.mode, source_id=target.source_id)
                refused.reason = BUSY_SENTENCE if refused.status == "busy" else AuditWriteFailed.sentence
                return refused
            except asyncio.TimeoutError:
                return _SourceStats(name=target.source_name, status="timeout", mode=target.mode,
                                    source_id=target.source_id)
            except Exception as exc:  # noqa: BLE001 — partial success (#11)
                logger.warning("log_stats read failed for %s: %s", target.source_id, exc)
                return _SourceStats(name=target.source_name, status="error", mode=target.mode,
                                    source_id=target.source_id)

        with capture_renderings() as captured:
            per_source = list(await asyncio.gather(*(guarded(t) for t in plan.targets)))
        for stats in per_source:
            held = captured.get(str(stats.source_id or ""))
            if stats.rendering is None and held is not None:
                stats.rendering = held.get("rendering")
                stats.query = stats.query or getattr(stats.rendering, "query", None)
            stats.sent = sent.get(str(stats.source_id or ""))
            _mark_unsearchable(stats, match)
        return per_source

    def _outcome(
        self, ctx: ChatToolContext, args: LogStatsInput, window: Window, plan: _Plan,
        per_source: list[_SourceStats], group_by: list[str], interval: str, *,
        match: EntityMatch | None = None,
    ) -> ToolOutcome:
        answered = [s for s in per_source if s.status == "ok"]
        if not answered:
            reasons = sorted({s.reason for s in per_source if s.reason})
            failed = ToolOutcome.failure(
                f"Not searched: {reasons[0]}"
                if len(reasons) == 1 and all(s.status == "not_searchable" for s in per_source)
                else "No log source answered the count")
            failed.reads = _stats_reads(per_source, window)
            return failed
        # Round 18 (LOGQ SPEC §4): a group field no answering source has reads "not
        # available in this source", never an empty exact list; one some sources lack
        # is counted from the others and the observation names who lacks it.
        missing_everywhere = {f for f in group_by
                              if answered and all(f in s.unavailable for s in answered)}
        group_by_shown = [f for f in group_by if f not in missing_everywhere]
        all_exact = all(s.exact for s in answered)
        total_known = all(s.total is not None and s.total_exact for s in answered)
        # Exact when ``total_known``; otherwise a lower bound (a capped total, or the
        # rows a live-tail ring held).
        total = sum(max(int(s.total), s.sampled) if s.total is not None else s.sampled for s in answered)
        merged_remainder = len(answered) > 1 and any(
            any(v > 0 for v in s.other.values()) for s in answered
        )
        # Totals, the series and the KPIs stay exact when every source counted
        # exactly; only top values merged from per-source top-N lists are partial,
        # and those artifacts say so themselves (``basis: sample``, truncated).
        basis = "exact" if all_exact else "newest_n"
        coverage_parts: list[str] = []
        sampled = [s for s in answered if not s.exact]
        if sampled:
            if all(s.total is not None and s.total_exact for s in sampled):
                of = fmt_int(sum(int(s.total or 0) for s in sampled))
            elif all(s.total is not None for s in sampled):
                of = f"at least {fmt_int(sum(int(s.total or 0) for s in sampled))}"
            else:
                of = "an unknown total"
            coverage_parts.append(f"newest {fmt_int(sum(s.sampled for s in sampled))} sampled of {of}")
        if all_exact and merged_remainder:
            coverage_parts.append("per-source top values merged; counts are lower bounds")
        if len(per_source) > 1 or per_source[0].status != "ok":
            coverage_parts.append(f"{len(answered)} of {len(per_source)} sources answered")
        if any(s.mode == "buffer" for s in answered):
            coverage_parts.append("live-tail sources hold only recent events")
        coverage = "; ".join(coverage_parts) or None

        groups: dict[str, Counter] = {f: Counter() for f in group_by}
        other: dict[str, int] = {f: 0 for f in group_by}
        distinct: dict[str, int] = {}
        over_time: Counter = Counter()
        matrix: dict[str, Counter] = {}
        for s in answered:
            for f in group_by:
                groups[f].update(s.groups.get(f, Counter()))
                other[f] += int(s.other.get(f, 0))
            over_time.update(s.over_time)
            for k, v in s.matrix.items():
                matrix.setdefault(k, Counter()).update(v)
        # One source PLANNED (not one that happened to answer): when a fan-out loses a
        # source, the survivor's distinct count is not the field's population, since the
        # missing source may hold any number of other values.
        single = len(per_source) == 1 and len(answered) == 1
        for f in group_by:
            if single and f in answered[0].distinct:
                distinct[f] = answered[0].distinct[f]
        # "Top N of M" counts values: M is how many distinct values the field has, and
        # only when that is known exactly; otherwise the caption reads "Top N shown".
        # The event count is never M (it stays in the window caption and the KPIs).
        population = {f: distinct[f] for f in distinct if single and answered[0].distinct_exact}
        top: dict[str, list[tuple[str, int]]] = {}
        for f in group_by:
            ranked = sorted(groups[f].items(), key=lambda kv: (-kv[1], kv[0]))
            kept = ranked[: args.top_n]
            other[f] += sum(v for _k, v in ranked[args.top_n:])
            top[f] = kept

        bucketed = all(s.over_time_ok for s in answered)
        axis = bucket_axis(window, interval, list(over_time)) if bucketed else []
        series_values = [int(over_time.get(t, 0)) for t in axis]
        labels = bucket_labels(axis, interval, window.tz)
        named = _named_source(plan, ctx)
        # Round 20 (CHATUI review X6): the noun of what was counted ("records" when the kinds mix
        # or are not known), for every title, label, series, KPI and step summary of this count.
        counted: dict[str, Any] = {"total": total, "total_is_lower_bound": not total_known}
        stats_kind_totals(counted, answered, args)
        noun = observation_noun(counted, args.record_kind)
        breakdown = (_severity_breakdown(answered, window, named, args, all_sources=plan.mode == "fanout" and not named,
                                         noun=noun, kind_skipped=plan.kind_skipped)
                     if "severity" in group_by else None)
        observation: dict[str, Any] = {
            "window": window.label,
            "window_clamped_to_request": window.clamped,
            "filters": args.filters(),
            "group_by": group_by,
            "basis": basis,
            "total": total,
            "total_is_lower_bound": not total_known,
            "top_values_are_lower_bounds": merged_remainder or not all_exact,
            # Raw values (bounded, invisible characters kept for the fence to escape):
            # a lookalike value is its own bucket, never merged into the real one.
            "top": {f: [{"value": text(k, 200), "count": v} for k, v in top[f]] for f in group_by_shown
                    if not (f == "severity" and breakdown is not None)},
            "other": {f: n for f, n in other.items()
                      if f in group_by_shown and not (f == "severity" and breakdown is not None)},
            "over_time": ({"interval": interval, "start": axis[0] if axis else None, "counts": series_values,
                           **({"labels": labels, "timezone": window.tz} if labels else {})}
                          if bucketed else {"interval": interval, "available": False,
                                            "reason": "a source cannot count by calendar period"}),
        }
        if breakdown is not None:
            observation["severity"] = breakdown["observation"]
        not_available: dict[str, str] = {}
        for f in group_by:
            lacking = [s for s in answered if f in s.unavailable]
            if f in missing_everywhere:
                # Round 18: the source's own reason, so a field it records but no
                # matching event holds is never read as a field it does not have.
                not_available[f] = unavailable_text([s.unavailable[f] for s in answered])
            elif lacking:
                not_available[f] = f"not available in {len(lacking)} of {len(answered)} sources"
        if not_available:
            observation["not_available"] = not_available
        if MATCHED_AS_FIELD in group_by_shown:
            observation["matched_as_note"] = ("one record can hold the value in more than one role, so the "
                                              "matched-as counts overlap and do not add up to the total")
        if match is not None:
            observation["entity"] = entity_observation(match)
            observation.update(seen_bounds([(s.first_seen, s.last_seen, s.exact) for s in answered], window))
            observation["entity_sources"] = [
                entity_source_entry(s.name, s.rendering, native=s.entity_native, match=match)
                for s in per_source if s.status in ("ok", "not_searchable")
            ]
        if total == 0:
            observation["suggestions"] = zero_log_suggestions("log_stats", args, window, plan)
        if distinct:
            observation["distinct_approx"] = distinct
        if plan.mode == "fanout":
            observation["sources"] = [
                {"name": s.name, "status": s.status, "mode": s.mode,
                 "basis": "exact" if s.exact else ("newest_n" if s.status == "ok" else None),
                 "total": s.total if s.status == "ok" else None,
                 "total_is_lower_bound": s.status == "ok" and s.total is not None and not s.total_exact,
                 "sampled": s.sampled if not s.exact else None,
                 **({"reason": s.reason} if s.reason else {}),
                 **stats_record_kinds(s, args)}
                for s in per_source
            ]
            observation["sources"].extend(dict(e) for e in plan.kind_skipped)
        else:
            observation["source"] = plan.name
        stats_kind_totals(observation, answered, args)
        if plan.notes:
            observation["notes"] = list(plan.notes)

        artifacts: list[Artifact] = []
        first = group_by[0] if group_by else None
        for f in group_by_shown:
            if f == "severity" and breakdown is not None:
                # Named levels in fixed order with their rules (Round 14 SPEC §4.7.2).
                artifacts.append(Artifact(
                    id=f"a{len(artifacts) + 1}", kind="categories", title=group_title(f, noun), title_trusted=True,
                    data=breakdown["data"], provenance="source", untrusted_labels=True,
                    basis=breakdown["basis"], window=window.label,
                ))
                continue
            pairs = top[f]
            if f == RECORD_KIND_FIELD:
                # Round 20 (CHATUI request 4): the kinds in their fixed order with their words.
                pairs = record_kind_pairs(pairs)
            data: dict[str, Any] = {
                "labels": [visible_text(k, 200) or EMPTY_VALUE_LABEL for k, _v in pairs],
                "values": [v for _k, v in pairs],
                "unit": "count", "dimension": _GROUP_DIMENSIONS.get(f, f), "other": other[f],
            }
            if f in ("rule", "rule_name"):
                # Each rule opens its rule sheet over this window (SPEC §4.6.3), built here
                # from the RAW value; a value a ref cannot carry gets no link.
                drill = [rule_drill(k, window, named) for k, _v in pairs]
                if any(d is not None for d in drill):
                    data["drill"] = drill
            if f == first and matrix and len(axis) >= 2:
                # Each value's own counts over the window (a sparkline in the table view).
                trend = [coarsen_counts([matrix[k].get(t, 0) for t in axis]) if k in matrix else None
                         for k, _v in pairs]
                if any(t is not None for t in trend):
                    data["trend"] = trend
            if f == MATCHED_AS_FIELD:
                # Round 18: the role labels in words; the roles overlap (one event can
                # hold the value as a source and as a host), so no donut and no stack.
                data["labels"] = [LABEL_WORDS.get(k, k) for k, _v in pairs]
                data["overlapping"] = True
                data["other"] = 0
            if f == RECORD_KIND_FIELD:
                data["labels"] = [kind_label(k) for k, _v in pairs]
                data["ordered"] = True
                data["other"] = 0
            artifacts.append(Artifact(
                id=f"a{len(artifacts) + 1}", kind="categories", title=group_title(f, noun), title_trusted=True,
                data=data, provenance="source", untrusted_labels=f not in (MATCHED_AS_FIELD, RECORD_KIND_FIELD),
                basis="sample" if (all_exact and merged_remainder) else basis,
                total=population.get(f), truncated=other[f] > 0 or merged_remainder,
                window=window.label,
            ))
        if len(axis) >= 2:
            series_data: dict[str, Any] = {
                "x": axis, "unit": "count", "bucket": interval,
                "series": [{"key": "events", "label": noun.capitalize(), "values": series_values}],
                "last_in_progress": window.time_to == "now",
                **_calendar_axis_data(axis, interval, window),
            }
            if (calendar_unit(interval, window.tz) is None and window.tz != "UTC") or not all_exact:
                # Fixed UTC hours do not nest in the operator timezone's days, weeks and
                # months (which the server cuts in that zone), so a client re-bin could
                # never equal a server query: none is offered (P0-8). A sampled series
                # is not re-binned either: it counts only the newest events.
                series_data["rebin"] = False
            # One line over every bucket is never a "Top N" cut: a sampled series says
            # so through its basis ("Sampled from the newest events"), not as a top-N
            # of the event count.
            artifacts.append(Artifact(
                id=f"a{len(artifacts) + 1}", kind="series",
                title=f"{noun.capitalize()} over time",
                title_trusted=True,
                data=series_data,
                provenance="source", basis=basis, window=window.label,
            ))
        # The match total is exact whenever every answering source reported one (a
        # sampled source still reports its exact match count); otherwise it is the
        # counted events, a lower bound (G4).
        items = [kpi("events", f"Matching {noun}", total,
                     context=window.label, bound=not total_known)]
        for f in group_by[:3]:
            if f in distinct and not (f == "severity" and breakdown is not None):
                items.append(kpi(f"distinct_{f}", DISTINCT_LABELS[f], distinct[f], context="approximate"))
        if plan.mode == "fanout":
            items.append(kpi("sources_answered", "Sources answered", len(answered), context=f"of {len(per_source)}"))
        artifacts.append(Artifact(
            id=f"a{len(artifacts) + 1}", kind="kpis", title="Key figures", title_trusted=True,
            data={"items": items[:6]}, provenance="source", basis=basis,
            total=total if total_known else None, window=window.label,
        ))
        # A severity breakdown carries its own trend per named level; its matrix holds
        # raw source values, which are never shown as rows.
        if (args.include_heatmap and group_by and matrix and 2 <= len(axis) <= _MAX_HEATMAP_X
                and not (first == "severity" and breakdown is not None)):
            ys = [k for k, _v in top[first][:_MAX_HEATMAP_Y] if k in matrix]
            if ys:
                artifacts.append(Artifact(
                    id=f"a{len(artifacts) + 1}", kind="heatmap", title="Top values over time",
                    title_trusted=True,
                    data={"x": axis, "y": [visible_text(y, 200) for y in ys], "unit": "count",
                          "cells": [[int(matrix[y].get(t, 0)) for t in axis] for y in ys],
                          "x_label": "Time", "y_label": _GROUP_DIMENSIONS.get(first, first)},
                    provenance="source", untrusted_labels=True, basis=basis, window=window.label,
                ))

        where = (f"across {len(answered)} of {len(per_source)} sources" if plan.mode == "fanout"
                 else "in 1 source")
        summary = f"{count_phrase(total, noun, exact=total_known)} {where} ({window.label}); "
        if basis != "exact":
            summary += f"top values from the newest {noun}"
        elif merged_remainder:
            summary += "exact counts; merged top values are lower bounds"
        else:
            summary += "exact counts"
        summary += f", grouped by {', '.join(group_by)}" if group_by else ""
        if window.clamped:
            summary += "; window limited to the selected range"
        if breakdown is not None and breakdown["caption"]:
            coverage = "; ".join(x for x in (coverage, f"severity levels: {breakdown['caption']}") if x)
        queries = [s.query for s in answered if s.query]
        # Round 18 (LOGQ SPEC §6, §7): one query block per source that answered (its KQL
        # rendering and Query DSL body), and one audited read per source.
        reads = _stats_reads(per_source, window)
        for s, read in zip(per_source, reads):
            if s.status == "ok" and s.rendering is not None and shows_query(s.rendering, match):
                artifacts.append(query_artifact(f"a{len(artifacts) + 1}", read, s.rendering, window,
                                                record_kind=args.record_kind))
        return ToolOutcome(
            ok=True,
            summary=summary,
            untrusted_params={k: str(v) for k, v in args.filters().items()},
            observation=observation,
            artifacts=artifacts,
            query=queries[0] if len(queries) == 1 else None,
            rows=total if total_known else None,
            basis=basis,
            coverage=coverage,
            sources=[s.name for s in per_source],
            reads=reads,
        )


def _stats_reads(per_source: list[_SourceStats], window: Window | None = None) -> list[dict[str, Any]]:
    """The audited reads of one counted window: one per source the call read, answered
    or not (#2)."""
    return [read_record(s.source_id, s.name, s.rendering, s.total, s.exact and s.total_exact,
                        window=window, status=s.status, sent=s.sent)
            for s in per_source]


def _mark_unsearchable(stats: _SourceStats, match: EntityMatch | None) -> None:
    """A source whose native clause could search no field for the entity is left out of
    the counts with its reason (Round 18): its zero is "no data", not "no hits"."""
    if stats.status != "ok" or not stats.entity_native:
        return
    reason = entity_unsearchable(stats.rendering, match)
    if reason:
        stats.status, stats.reason = "not_searchable", reason


#: A group field the connector reports it lacks, in the chat's words (Round 18).
_UNAVAILABLE_WORDS: dict[str, str] = {
    "not in this source": "not available in this source",
    "no value in the matching events": "no value in the matching events, although the field exists",
    _NO_SAMPLED_VALUE: "no value in the events read",
}


def unavailable_text(reasons: list[str]) -> str:
    """Why a group field has no values in any answering source: the sources' own reason
    when they agree ("not available in this source", "no value in the matching
    events"), else both kinds named."""
    words = sorted({_UNAVAILABLE_WORDS.get(str(r), str(r)) for r in reasons if r})
    if not words:
        return "not available in this source"
    if len(words) == 1:
        return words[0] if len(reasons) == 1 else words[0].replace("this source", "any source that answered")
    return "; ".join(words)


def seen_bounds(spans: list[tuple[str | None, str | None, bool]], window: Window) -> dict[str, Any]:
    """First and last seen of an entity over the answering sources (Round 18): exact only
    when every source counted every matching event (an aggregate's min and max, or a read
    that held the whole window). Otherwise the newest events read cannot say when the
    value was FIRST seen, so first seen is left out and says why; last seen stays (the
    reads are newest first)."""
    firsts = sorted(f for f, _l, _e in spans if f)
    lasts = sorted(lv for _f, lv, _e in spans if lv)
    if not firsts and not lasts:
        return {}
    if all(exact for _f, _l, exact in spans):
        return {"first_seen": firsts[0] if firsts else None, "last_seen": lasts[-1] if lasts else None,
                "first_last_seen_within": window.label}
    return {"first_seen": None, "last_seen": lasts[-1] if lasts else None,
            "first_last_seen_within": window.label,
            "first_seen_note": ("not known: a source was read from its newest events only, which may not reach "
                                f"back to the start of the {window.label}")}


def _severity_breakdown(
    answered: list[_SourceStats], window: Window, named: str | None, args: Any, *, all_sources: bool,
    noun: str = "records", kind_skipped: Sequence[dict[str, Any]] = (),
) -> dict[str, Any] | None:
    """The severity breakdown of the answering sources (Round 14 SPEC §4.7.2): each
    source's fold merged level by level (raw values were already projected through that
    source's own ceiling), the five levels with shares, trends, rules and drills, the
    rule and source splits, and the honest sample statement. ``None`` when no source
    could fold its events. ``noun`` (Round 20, CHATUI review X6) is what the levels count:
    ``alerts`` or ``events`` when every record is of that kind, else ``records``."""
    folds = [(s, s.severity) for s in answered if s.severity is not None]
    if not folds:
        return None
    levels = {level: SeverityLevelCounts(raw_values=[], rules={}, sources={}) for level in SEVERITY_LEVELS}
    width = trend_width(window)
    trended = width is not None and all(fold.trend is not None for _s, fold in folds) and len(folds) == len(answered)
    axis = trend_axis(window, width[1]) if trended and width is not None else []
    # The source split is keyed by source ID (two sources may share a display name: each
    # keeps its own row, count and Logs view) and labelled by name, with the id beside a
    # name another answering source also has ("Wazuh (wazuh-lab)").
    names = Counter(stats.name for stats, _fold in folds)
    ids: dict[str, str | None] = {}
    source_labels: dict[str, str] = {}
    for stats, fold in folds:
        key = stats.source_id or stats.name
        ids[key] = stats.source_id
        source_labels[key] = (f"{stats.name} ({stats.source_id})" if names[stats.name] > 1 and stats.source_id
                              else stats.name)
        for summary in fold.tally.levels():
            facts = levels[summary.level]
            facts.count += summary.count
            for raw in summary.raw_values:
                if raw not in facts.raw_values and len(facts.raw_values) < 5:
                    facts.raw_values.append(raw)
            for rule, n in summary.rules.items():
                facts.rules[rule] = facts.rules.get(rule, 0) + n
            # One fold is one source: its events count under that source's key.
            in_source = sum(summary.sources.values())
            if in_source:
                facts.sources[key] = facts.sources.get(key, 0) + in_source
    if axis:
        for level in SEVERITY_LEVELS:
            counts = Counter()
            for _stats, fold in folds:
                counts.update((fold.trend or {}).get(level, Counter()))
            levels[level].trend = [int(counts.get(index, 0)) for index in axis]
    exact_folds = [(s, f) for s, f in folds if f.exact]
    sampled_folds = [(s, f) for s, f in folds if not f.exact]
    missing = [s for s in answered if s.severity is None]
    counted = sum(f.counted for _s, f in folds)
    stated: int | None = sum(f.counted for _s, f in exact_folds)
    bound = False
    for stats, fold in sampled_folds:
        if stats.total is None:
            stated = None
            break
        stated += max(int(stats.total), fold.counted)
        bound = bound or not stats.total_exact
    if stated is not None:
        for stats in missing:
            if stats.total is None:
                stated = None
                break
            stated += int(stats.total)
            bound = bound or not stats.total_exact
    caption = severity_sample_caption(
        counted, stated, cap=_STATS_SAMPLE, sampled_sources=len(sampled_folds) + len(missing),
        exact_sources=len(exact_folds), total_bound=bound, noun=noun,
    )
    exact = caption is None
    sample = {"counted": counted, "total": stated, "per_source_cap": _STATS_SAMPLE if not exact else None,
              "exact": exact, "sources_exact": len(exact_folds), "sources_sampled": len(sampled_folds) + len(missing)}

    # A level (or a level of one source) opens the Logs page with the same filters the
    # count ran with: the window, the rule, the free text, the entity and, since the review of
    # the Round 20 integration (NP-4), the alert kind it had (``severity_drill``). A filter the
    # page cannot express (an IP, a user, a host, a raw severity floor, an event or undeclared
    # kind, a ``where`` condition) means no Logs view, and free text means none when a
    # live-tail ring (which ignores it) was read. An alert count that read a ring has none
    # either (INT-R11): the Logs page reads a ring's ``@role`` from the push source's current
    # role as well as from each record's own, the count from each record's own.
    entity_opts = entity_log_opts(args)
    ring_read = any(s.mode == "buffer" for s in answered)
    expressible = (entity_opts is not None
                   and all(getattr(args, key, None) in (None, [], ()) for key in LOGS_UNEXPRESSIBLE_FILTERS)
                   and not ((args.contains is not None or args.record_kind is not None) and ring_read))
    # A source the kind filter answered without a read whose index list could not be listed
    # may hold alerts the Logs page lists (``common.answered_by_kind``): no view over every
    # source then; each answering source's own view stays exact.
    every_source = all(answered_by_kind(entry) for entry in kind_skipped)

    def level_drill(level: str, source_id: str | None = named) -> Any:
        if not expressible or (source_id is None and not every_source):
            return None
        return severity_drill(level, window, source_id, rule=args.rule, log_query=args.contains,
                              entity=entity_opts, record_kind=args.record_kind)

    def source_drill(level: str, key: str) -> Any:
        sid = ids.get(key)
        return level_drill(level, sid) if sid else None

    data = severity_categories(
        levels, subject=noun if noun in ("events", "alerts") else "records",
        level_drill=level_drill if (named or all_sources) else None,
        rule_drill_of=lambda rule: rule_drill(rule, window, named),
        source_drill_of=source_drill, source_label_of=lambda key: source_labels.get(key, key),
        sample=sample, basis_caption=caption,
        splits=("rule", "source") if len(folds) > 1 else ("rule",),
    )
    observation = {
        "levels": [{"level": lv["level"], "count": lv["count"], "share_pct": lv["share"],
                    "top_rules": [{"rule": text(r["key"], 200), "count": r["count"]} for r in lv["rules"][:3]],
                    "rules_total": lv["rules_total"]}
                   for lv in data["levels"]],
        "basis": "exact" if exact else "sample",
        "note": "levels use each source's own severity scale (Critical, High, Medium, Low, Info); "
                "name them by level, never by a raw number",
    }
    if caption:
        observation["sample"] = caption
    return {"data": data, "observation": observation, "basis": "exact" if exact else "newest_n",
            "caption": caption}


def _calendar_axis_data(axis: list[str], interval: str, window: Window) -> dict[str, Any]:
    """The calendar labels and zone of a calendar axis (``x_labels``/``tz``), else {}."""
    labels = bucket_labels(axis, interval, window.tz)
    return {"x_labels": labels, "tz": window.tz} if labels else {}


def covered_days(window: Window) -> float:
    """How many days ``window`` covers as asked: a window aligned to whole days ("last
    30 days" since local midnight 29 days ago, the last day in progress) covers its
    whole number of days, though fewer have run; any other window its span."""
    if window.all_time:
        return math.inf
    if window.aligned_to == "day":
        return float(math.ceil(window.span_days - 1e-6))
    return window.span_days


def zero_log_suggestions(tool: str, args: Any, window: Window, plan: _Plan) -> list[dict[str, Any]]:
    """Engine-built next lookups for a zero-match log question (SPEC D10): each a VALID
    call of ``tool`` — a wider window, every source, and the query without one filter
    at a time. Values are the call's own (fenced for the model like the call itself)."""
    base = {k: v for k, v in args.filters().items()}
    keep: dict[str, Any] = {}
    if getattr(args, "group_by", None):
        keep["group_by"] = list(args.group_by)
    out: list[dict[str, Any]] = []
    # A wider window only when it really is wider: "last 30 days" counted in whole days
    # (the last in progress) has run less than 30 days but already covers them, so it
    # is never offered "Last 30 days" again (Round 13 close).
    covered = covered_days(window)
    if covered < 7 and window.source != "request":
        out.append({"label": "Last 7 days", "tool": tool, "input": {**base, **keep, "window": "now-7d"}})
    elif covered < 30 and window.source != "request":
        out.append({"label": "Last 30 days", "tool": tool, "input": {**base, **keep, "window": "now-30d"}})
    window_input_: dict[str, Any] = {}
    if getattr(args, "window", None) is not None:
        window_input_["window"] = args.window
    elif getattr(args, "time_from", None) is not None:
        window_input_ = {k: getattr(args, k) for k in ("time_from", "time_to") if getattr(args, k) is not None}
    if plan.mode == "single" and plan.source_id is not None:
        out.append({"label": "All sources", "tool": tool,
                    "input": {**base, **keep, **window_input_, "all_sources": True}})
    for key in ("contains", "rule", "user", "host", "ip", "severity_gte", "entity"):
        if key in base:
            dropped = ("entity", "entity_kind", "entity_role") if key == "entity" else (key,)
            reduced = {k: v for k, v in base.items() if k not in dropped}
            kept = dict(keep)
            if key == "entity" and kept.get("group_by"):
                # "matched as" needs the entity being dropped.
                kept["group_by"] = [g for g in kept["group_by"] if g != MATCHED_AS_FIELD] or ["rule"]
            out.append({"label": ZERO_LOG_FILTER_LABELS[key], "tool": tool,
                        "input": {**reduced, **kept, **window_input_}})
    return out[:4]


#: The chip label that drops one log filter, in the field's display words (Round 13
#: T11: "Without the source IP filter", never the raw key "ip").
ZERO_LOG_FILTER_LABELS: dict[str, str] = {
    "contains": "Without the text filter", "rule": "Without the rule filter",
    "user": "Without the user filter", "host": "Without the host filter",
    "ip": "Without the source IP filter", "severity_gte": "Any severity",
    "entity": "Without the entity filter",
}


_GROUP_DIMENSIONS = {"ip": "Source IP", "user": "User", "host": "Host", "rule": "Rule",
                     "rule_name": "Rule name", "severity": "Severity", "action": "Action",
                     "dest_ip": "Destination IP", "src_ip_any": "Source IP (ECS)", "dest_port": "Destination port",
                     "domain": "Domain", "dns": "DNS query", "url_path": "URL path", "process": "Process",
                     "parent_process": "Parent process", "hash": "File hash", "outcome": "Outcome",
                     "category": "Category", "country": "Source country", "user_agent": "User agent",
                     "matched_as": "Matched as", "record_kind": RECORD_KIND_DIMENSION}


def _add_log_comparison(
    outcome: ToolOutcome, window: Window, periods: list[Period], compared: list[list[_SourceStats]],
    group_by: list[str], *, noun: str = "records",
) -> None:
    """``comparison`` artifacts: the matching records per period (tiles with deltas),
    and the first grouping's top values per period (grouped bars). ``noun`` names what every
    period counted ("Matching alerts" under an alert filter, else "Matching records", Round 20
    CHATUI review X6).

    A period's total is measured only when EVERY planned source answered with an
    exact total; otherwise it is not measured (``None``, never the smaller sum of the
    sources that did answer) and the coverage names the period. A value missing from a
    period's COMPLETE top list (every source answered, nothing folded into "other") is
    a measured 0 — also when it first appears in a LATER period, so a value new this
    period reads as "new" — and from a cut list it is not measured."""
    totals: list[int | None] = []
    per_value: dict[str, list[float | None]] = {}
    complete_lists: list[bool] = []
    merged_cut = False     # a multi-source top list with a remainder: its counts are lower bounds
    incomplete_periods: list[str] = []
    first = group_by[0] if group_by else None
    for index, per_source in enumerate(compared):
        answered = [s for s in per_source if s.status == "ok"]
        every_source = bool(per_source) and len(answered) == len(per_source)
        known = every_source and all(s.total is not None and s.total_exact for s in answered)
        totals.append(sum(int(s.total or 0) for s in answered) if known else None)
        if not known:
            incomplete_periods.append(periods[index].label)
        if first is None:
            complete_lists.append(False)
            continue
        merged: Counter[str] = Counter()
        rest = 0
        for s in answered:
            groups = s.groups.get(first, Counter())
            if first == "severity":
                # Raw values on each source's own scale become named levels first, so
                # periods compare "High" with "High", never "30.0" with "3.0".
                for raw, n in groups.items():
                    merged[level_of_raw(raw, s.scale_max).capitalize()] += int(n)
            else:
                merged.update(groups)
            rest += int(s.other.get(first, 0))
        for value, count in merged.items():
            per_value.setdefault(value, [None] * len(compared))[index] = count
        complete_lists.append(every_source and rest == 0 and all(s.exact for s in answered))
        merged_cut = merged_cut or (len(answered) > 1 and rest > 0)
    # Second pass, once every period has added its values: a value absent from a
    # period whose top list is complete was counted there as zero.
    for row in per_value.values():
        for index, complete in enumerate(complete_lists):
            if complete and row[index] is None:
                row[index] = 0
    exact = not incomplete_periods and all(
        s.exact for per_source in compared for s in per_source if s.status == "ok")
    basis = outcome.basis if exact else "sample"
    caption = comparison_caption(periods)
    total_rows = [comparison_row("events", f"Matching {noun}", totals, unit="count")]
    outcome.artifacts.append(Artifact(
        id=f"a{len(outcome.artifacts) + 1}", kind="comparison", title=f"{noun[:1].upper()}{noun[1:]} compared",
        title_trusted=True,
        data=comparison_data(periods, total_rows), provenance="source", basis=basis, window=caption,
    ))
    observation: dict[str, Any] = {"events": comparison_observation(periods, total_rows)}
    if incomplete_periods:
        note = ("not measured for " + ", ".join(incomplete_periods)
                + ": a source did not answer or reported only a lower bound")
        observation["incomplete_periods"] = note
        outcome.coverage = "; ".join(x for x in (outcome.coverage, f"comparison {note}") if x)
    if first is not None and per_value:
        ranked = sorted(per_value, key=lambda k: (-(per_value[k][-1] or 0), k))[:20]
        value_rows = [comparison_row(f"v{i + 1}", visible_text(value, 200) or EMPTY_VALUE_LABEL, per_value[value],
                                     unit="count")
                      for i, value in enumerate(ranked)]
        outcome.artifacts.append(Artifact(
            id=f"a{len(outcome.artifacts) + 1}", kind="comparison", title="Top values compared", title_trusted=True,
            data=comparison_data(periods, value_rows, dimension=_GROUP_DIMENSIONS.get(first, first), unit="count"),
            provenance="source", untrusted_labels=True,
            basis="sample" if merged_cut else basis, window=caption,
        ))
        observation["top_values"] = comparison_observation(periods, value_rows)
    outcome.observation["comparison"] = observation
    outcome.summary += "; compared with " + ", ".join(p.label for p in periods if p.window is not window)


__all__ = [
    "GROUP_FIELDS",
    "LogStatsInput",
    "LogStatsTool",
    "SearchLogsInput",
    "SearchLogsTool",
    "browse_row",
    "browse_targets",
    "event_row",
    "plan_sources",
    "resolve_source",
]

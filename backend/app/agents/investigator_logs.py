"""Investigator log access v2 (Round 20, LOGS SPEC 4.10, 5.2 to 5.8).

The automatic investigator gets the chat's Round 18 log tools across every browsable source
(``investigator_logs.mode == "v2"``, opt-in in 0.2.1, LOGS-D2), through one adapter per
investigation (:class:`LogAccessRun`):

* **Context** (LOGS-D24): a :class:`~app.agents.chat_tools.base.ChatToolContext` built by one of
  two factories bound at construction, never switching on the Demo flag:
  :func:`tenant_log_tool_context_factory` (the real case store, the real rings and the tenant's
  pull sources through their own read-only clients, #1) and :func:`demo_log_tool_context_factory`
  (one ``DemoStack``'s simulators, Demo Elasticsearch source and case store). Only sources whose
  reader announces each send are eligible (LOGS-D5); the origin is read first.
* **Windows** (LOGS-D8): absolute ISO instants from the cluster: the case window
  ``[first_seen - 1 h, last_seen + 15 min]``, never earlier than ``last_seen - max_window``, and
  the 24 h, 7 d, 30 d ladder (``widen`` with a reason), which never narrows.
* **Reads** (LOGS-D9, 5.5): one ``TaintLedger(max_log_reads=cap)`` per run; a fan-out that would
  exceed the reads left is refused whole before any claim; each read runs under
  ``read_class_scope`` (the limiter, LOGS-D6) and ``before_send_scope`` (one durable ``ES_QUERY``
  row per source read, written BEFORE the send, R20-D5); the per-call deadline bounds every wait
  and every server-side body timeout (LOGS-D31).
* **Opening read** (5.3): code reads the case's entity, then host and user, with at most half
  the read cap, single-source calls in a stated order, and writes its own ``TOOL_CALL`` row.
* **Observations** (5.6, LOGS-D11, LOGS-D12): the chat tool's observation, shrunk to
  :data:`~app.constants.INVESTIGATOR_OBSERVATION_CHARS`, with at most five sample rows of ten
  keys each carrying a ref ``Rn.m``; related cases as numbers only, without the current case.
* **Grounding** (LOGS-D10, 5.7, LOGS-D30): citations are member ids, reads ``Rn`` and samples
  ``Rn.m``; anything else is dropped and counted. ``event_ids`` keeps native ids only. A verdict
  whose citations did not hold up goes to a person (the investigator's own fail-safe; ``decide()``
  is never touched, #3).

Every adapter tool is ``ToolTier.SAFE`` and read-only; no write tool exists. Log values reach the
model only inside the investigator's ``fence_block`` (#9) and never more than five rows per read
(#7). HUNT's lead triage (REV-08) uses :class:`LogAccessOptions` with ``opening="entity_only"``
(LOGS SPEC 4.12).
"""

from __future__ import annotations

import asyncio
import json
import logging
import math
import re
import time
from collections import Counter
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Literal, Mapping, Protocol, Sequence

from ..config import Preferences
from ..connectors.base import (
    AuditWriteFailed,
    StructuredQuery,
    before_send_scope,
)
from ..constants import (
    INVESTIGATOR_OBSERVATION_CHARS,
    INVESTIGATOR_OPENING_TOOL,
    INVESTIGATOR_READ_REF_PATTERN,
    OPENING_READ_CHARS,
    PRE_SEND_STATUS,
    PROMPT_DIGEST_TOKENS,
    READ_CLASS_INVESTIGATION,
    ActionType,
    EntityType,
    ToolTier,
    Verdict,
)
from ..engine.source_read_limiter import SourceBusy, read_class_scope, read_scope
from ..models import Cluster, EvidenceEventRef, EvidenceItem, EvidenceQuery, TimeRange, VerdictResult
from ..tools.base import Tool, ToolResult
from ..utils import truncate
from .chat_tools.base import ChatToolContext
from .chat_tools.common import ToolCall, call_scope
from .chat_tools.taint import TaintLedger

logger = logging.getLogger("tlsoc.agents.investigator_logs")

ReadClass = Literal["chat", "investigation", "review"]
MaxWindow = Literal["24h", "7d", "30d"]

# --------------------------------------------------------------------------- #
# Constants (engine words; the model and people read them)
# --------------------------------------------------------------------------- #
#: The look-back spans of the ladder and the ``max_window`` setting.
SPAN_MS: dict[str, int] = {"24h": 24 * 3_600_000, "7d": 7 * 86_400_000, "30d": 30 * 86_400_000}
SPAN_WORDS: dict[str, str] = {"24h": "24 hours", "7d": "7 days", "30d": "30 days"}
WIDEN_REASONS: tuple[str, ...] = ("no_activity_in_window", "need_baseline", "need_first_seen_history", "other")
#: The case window's edges around the cluster (LOGS-D8).
CASE_LEAD_MS = 3_600_000
CASE_TAIL_MS = 15 * 60_000
#: Rows of a read the run keeps for people (refs), and the rows a cited read adds to evidence.
READ_ROWS_KEPT = 200
CITED_READ_ROWS = 10
SAMPLE_ROWS = 5
#: The longest rendering stored on evidence (the cases mapping keeps ``query`` as a keyword).
EVIDENCE_QUERY_CHARS = 4_000
#: At most this many ``log_reads`` entries on one ``TOOL_CALL`` row.
MAX_LOG_READS_ENTRIES = 100
#: The investigator's own fail-safe (LOGS-D30).
FAIL_SAFE_ACTION = "The cited evidence could not be verified, so a person should review this case."
#: LOGS-D13.
ENRICH_REFUSED = "Not looked up: this value came from a log read, so it is not sent to a third-party service."
ENRICH_COUNTERPART_LIMIT = 3

NOT_AUDITABLE = ("Not read: this source cannot be audited before each read, so investigations do not "
                 "read it.")
NOT_ORIGIN_ONLY = "Not read: investigations are set to read only the case's own source."
ONE_SOURCE_STACK = "Only the case's own source can be read on this stack."
OPENING_LIMIT = "Not read: opening read limit"
READ_LIMIT = "The read limit for this investigation is reached ({cap} reads). Conclude from what you have."
FANOUT_REFUSED = ("Not read: this call would read {n} sources and {left} reads are left. Name one source "
                  "with source_id.")
WIDEN_NEEDS_REASON = ("Invalid input: widen needs widen_reason (no_activity_in_window, need_baseline, "
                      "need_first_seen_history or other).")
NOT_WIDENED = "Not widened: the case window already covers {span}."
BEYOND_LIMIT = "This read would start before the {limit} limit for investigations. Conclude from what you have."
AGED_OUT = "aged out: the case's own events are no longer in this source"
AGED_OUT_WIDEN = "Not widened: the case's own events have aged out of this source."
TIME_UP = "Not read: the investigation's time is nearly up."
ES_QUERY_UNSEEN = ("Not read: es_query reads only events this investigation has already seen (a member event "
                   "id or a ref such as R2.3).")
RING_AGED = ("Not read: this source keeps only its newest events in memory, and this event is no longer "
             "among them.")
NO_HOST = "This event names no host, so there are no surrounding events to read."
DIGEST_NOTE = "shortened to save tokens; the refs stay citable"
RING_QUERY_TEXT = "(in-memory ring: the newest events of the window)"
OPENING_HEADING = "## Opening read (computed in code; UNTRUSTED data)"

_REF_RE = re.compile(INVESTIGATOR_READ_REF_PATTERN)

#: The keys the adapter forwards to the chat log tools as they are. HUNT adds ``"where"`` here
#: after HUNT-05 merges (one line): every key here that is not a tool's own shape key
#: (:data:`_SHAPE_KEYS`) is a shared log filter, so that one line admits ``where`` on
#: ``search_logs`` and ``log_stats`` (their keys and schemas are read from this tuple at call
#: time, :func:`tool_keys`, :func:`_schema`) and forwards it to the chat tool.
ADAPTER_PASSTHROUGH_KEYS: tuple[str, ...] = (
    "entity", "entity_kind", "entity_role", "ip", "user", "host", "rule", "severity_gte", "contains",
    "record_kind", "group_by", "top_n", "interval", "size", "source_id", "value", "kind", "role", "exists",
    "limit",
    # Round 20 (HUNT-D27): the filter grammar condition of search_logs and log_stats.
    "where",
)
#: The adapter's own ladder keys (never forwarded).
WIDEN_KEYS: tuple[str, ...] = ("widen", "widen_reason", "widen_note")
#: The passthrough keys that belong to one tool's own shape (sizes, groupings, the source, the
#: entity profile's value and the field list's options), not to the shared log filters.
_SHAPE_KEYS: frozenset[str] = frozenset({"group_by", "top_n", "interval", "size", "source_id", "value", "kind",
                                         "role", "exists", "limit"})
#: The keys of the tools whose inputs are not the shared log filters (SPEC 4.10 table).
_FIXED_TOOL_KEYS: dict[str, tuple[str, ...]] = {
    "investigate_entity": ("value", "kind", "role", "record_kind", "source_id", "top_n", *WIDEN_KEYS),
    "log_fields": ("source_id", "contains", "exists", "limit", *WIDEN_KEYS),
    "surrounding_events": ("ref", "minutes"),
    "es_query": ("ids", "source_id"),
    "enrich": ("ip",),
}


def filter_keys() -> tuple[str, ...]:
    """The shared log filters of ``search_logs`` and ``log_stats``: every key of
    :data:`ADAPTER_PASSTHROUGH_KEYS` that is not a tool's own shape key, in its order."""
    return tuple(k for k in ADAPTER_PASSTHROUGH_KEYS if k not in _SHAPE_KEYS)


def tool_keys(tool: str) -> tuple[str, ...]:
    """The keys an adapter tool accepts (SPEC 4.10 table); unknown keys are refused, naming
    these. Read at call time, so a filter added to :data:`ADAPTER_PASSTHROUGH_KEYS` applies."""
    if tool == "log_stats":
        return (*filter_keys(), "group_by", "top_n", "interval", "source_id", *WIDEN_KEYS)
    if tool == "search_logs":
        return (*filter_keys(), "size", "source_id", *WIDEN_KEYS)
    return _FIXED_TOOL_KEYS.get(tool, ())
#: Bounds the adapter applies before the chat tool's own (SPEC 4.10 table).
_BOUNDS: dict[str, dict[str, tuple[int, int]]] = {
    "investigate_entity": {"top_n": (1, 10)},
    "log_stats": {"top_n": (1, 20)},
    "search_logs": {"size": (1, 50)},
    "log_fields": {"limit": (1, 200)},
    "surrounding_events": {"minutes": (1, 30)},
}
#: The chat tools a v2 investigation may call (the trial telemetry counts them as ``es_query``).
V2_LOG_TOOL_NAMES: tuple[str, ...] = ("investigate_entity", "log_stats", "search_logs", "log_fields",
                                      "surrounding_events", "es_query")

_ENTITY_KINDS: dict[str, str] = {
    EntityType.IP.value: "ip", EntityType.USER.value: "user", EntityType.HOST.value: "host",
    EntityType.DOMAIN.value: "domain", EntityType.FILE_HASH.value: "hash",
}


# --------------------------------------------------------------------------- #
# Options (LOGS SPEC 4.10, 4.12)
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class LogAccessOptions:
    """How one investigation reads logs. ``cap`` is ``caps.max_log_reads_per_investigation``;
    ``opening`` is ``case`` (the case's entity, host and user), ``entity_only`` (HUNT's lead
    mode: ``opening_entities`` only) or ``off``. ``read_class`` is ``review`` for trial
    separate investigations and lead mode (the limiter's lowest class, LOGS-D6). ``max_window``
    defaults to ``investigator_logs.max_window``'s default (30 days), so the lead-mode call as the
    frozen contract writes it (LOGS 4.12, HUNT-D18) needs no window."""

    cap: int
    max_window: MaxWindow = "30d"
    opening: Literal["case", "entity_only", "off"] = "case"
    opening_entities: tuple[tuple[str, str], ...] = ()
    sources: Literal["all", "origin"] = "all"
    enrich_counterparts: bool = False
    surface: str = ""
    actor: str = "investigator"
    actor_type: str = "agent"
    on_behalf_of: str | None = None
    read_class: ReadClass = READ_CLASS_INVESTIGATION  # type: ignore[assignment]


def options_for(prefs: Preferences, *, surface: str, read_class: str | None = None) -> LogAccessOptions:
    """The options of a live or trial investigation under ``prefs``."""
    logs = prefs.investigator_logs
    return LogAccessOptions(
        cap=int(prefs.caps.max_log_reads_per_investigation),
        max_window=logs.max_window,
        opening="case" if logs.opening_read else "off",
        sources=logs.sources,
        enrich_counterparts=bool(logs.enrich_counterparts),
        surface=str(surface or ""),
        read_class=(read_class or READ_CLASS_INVESTIGATION),  # type: ignore[arg-type]
    )


# --------------------------------------------------------------------------- #
# The tool-context factories (LOGS-D24, LOGS-D29)
# --------------------------------------------------------------------------- #
class LogToolContextFactory(Protocol):
    async def __call__(self, cluster: Cluster, prefs: Preferences, *, case_id: str | None,
                       origin_source_id: str | None, options: LogAccessOptions) -> ChatToolContext: ...


class EligibleTargets:
    """A factory context's ``browse_sources``: the eligible targets (origin first) and the
    sources left out with their sentence (``not_read``), plus a note for the opening read."""

    def __init__(self, eligible: Sequence[Any], not_read: Sequence[Mapping[str, Any]] = (),
                 note: str | None = None) -> None:
        self.eligible = list(eligible)
        self.not_read = [dict(n) for n in not_read]
        self.note = note

    def __call__(self) -> list[Any]:
        return list(self.eligible)


_GRANTS = frozenset({("sources", "read"), ("cases", "read")})


def _iso(millis: int) -> str:
    return datetime.fromtimestamp(max(0, int(millis)) / 1000.0, tz=timezone.utc).isoformat()


def _last_seen(cluster: Cluster, now_ms: int | None = None) -> int:
    stamps = [int(ev.timestamp_millis) for ev in cluster.member_events if ev.timestamp_millis]
    if cluster.last_seen_millis:
        return int(cluster.last_seen_millis)
    if stamps:
        return max(stamps)
    return int(now_ms if now_ms is not None else time.time() * 1000)


def _clamp_range(cluster: Cluster, max_window: str) -> TimeRange:
    """The ``max_window`` clamp every tool window is held inside (``ctx.time_range``)."""
    last = _last_seen(cluster)
    return TimeRange(**{"from": _iso(last - SPAN_MS.get(max_window, SPAN_MS["30d"])),
                        "to": _iso(last + CASE_TAIL_MS)})


def _ordered(targets: Sequence[Any], origin: str | None) -> list[Any]:
    first = [t for t in targets if t.source_id == origin]
    rest = sorted((t for t in targets if t.source_id != origin), key=lambda t: (str(t.source_name).lower(),
                                                                                 str(t.source_id)))
    return first + rest


def _eligibility(targets: Sequence[Any], origin: str | None,
                 options: LogAccessOptions) -> tuple[list[Any], list[dict[str, Any]]]:
    eligible: list[Any] = []
    not_read: list[dict[str, Any]] = []
    for target in _ordered(targets, origin):
        if not getattr(target, "announces", False):
            not_read.append({"source_id": target.source_id, "source": target.source_name, "reason": NOT_AUDITABLE})
            continue
        if options.sources == "origin" and target.source_id != origin:
            not_read.append({"source_id": target.source_id, "source": target.source_name, "reason": NOT_ORIGIN_ONLY})
            continue
        eligible.append(target)
    return eligible, not_read


def _app_version() -> str:
    try:
        from .. import __version__
    except Exception:  # noqa: BLE001
        return ""
    return str(__version__)


def tenant_log_tool_context_factory(state: Any) -> LogToolContextFactory:
    """The real investigation's tool context (LOGS-D24): the tenant's configured sources through
    ``tenant_browse_targets`` over the REAL ingest service (its push rings) and each source's own
    read-only client (``state.es_client_for_source``, #1), the real case store, and a resolver that
    answers only its own eligible pull ids. Never reads ``state.demo_active``: a real alert pushed
    while Demo Mode is on is investigated against tenant sources only. With no configured source
    the legacy primary connector (``state.log_source``) is the one source (LOGS-D29)."""

    async def factory(cluster: Cluster, prefs: Preferences, *, case_id: str | None,
                      origin_source_id: str | None, options: LogAccessOptions) -> ChatToolContext:
        from ..connectors.registry import get_registry
        from ..engine.log_rows import _pull_connector, tenant_browse_targets

        configured = list(getattr(prefs, "sources", None) or [])
        registry = get_registry()
        log_source = None
        if not configured:
            targets: list[Any] = []
            log_source = getattr(state, "log_source", None)
            not_read: list[dict[str, Any]] = []
            if log_source is not None and not getattr(log_source, "announces_sends", False):
                not_read.append({"source_id": getattr(log_source, "connector_id", None),
                                 "source": "Primary source", "reason": NOT_AUDITABLE})
                log_source = None
            eligible: list[Any] = []
        else:
            targets = tenant_browse_targets(
                configured, prefs=prefs, registry=registry,
                es_client_for_source=state.es_client_for_source,
                ingest_service=getattr(state, "_real_ingest_service", None),
            )
            eligible, not_read = _eligibility(targets, origin_source_id, options)
        pull_ids = {t.source_id for t in eligible if t.mode == "search"}
        by_id = {s.id: s for s in configured}

        def resolver(source_id: str) -> Any:
            src = by_id.get(str(source_id))
            if src is None or src.id not in pull_ids:
                return None
            es_client, owned = state.es_client_for_source(src)
            cfg = {**(src.config or {})}
            if src.display_name:
                cfg.setdefault("display_name", src.display_name)
            conn = _pull_connector(src.model_copy(update={"config": cfg}), es_client)
            return conn, (es_client if owned else None), src.id, src.display_name or src.id

        return ChatToolContext(
            prefs=prefs, cases=getattr(state, "_real_cases", None), audit=None, control_audit=None,
            enrich=None, demo_active=False, grants=_GRANTS, case_id=case_id, user="investigator", caller="",
            time_range=_clamp_range(cluster, options.max_window), context_time_range=None,
            log_source=log_source, source_id=None, source_resolver=resolver,
            browse_sources=EligibleTargets(eligible, not_read), app_version=_app_version(),
        )

    return factory


def demo_log_tool_context_factory(stack: Any) -> LogToolContextFactory:
    """The Demo investigation's tool context (LOGS-D24), bound to ONE ``DemoStack``: its
    simulators and its Demo Elasticsearch source (``stack.overlay_rows()``,
    ``stack.source_connector``) and its case store. A Demo run, the capability pass during enable
    and a run in flight while Demo is turned off included, reads only this stack's sources."""

    async def factory(cluster: Cluster, prefs: Preferences, *, case_id: str | None,
                      origin_source_id: str | None, options: LogAccessOptions) -> ChatToolContext:
        from ..engine.log_rows import demo_browse_targets

        rows = stack.overlay_rows()
        targets = demo_browse_targets(rows, prefs=prefs, demo_source_connector=stack.source_connector)
        eligible, not_read = _eligibility(targets, origin_source_id, options)
        names = {t.source_id: t.source_name for t in eligible}

        def resolver(source_id: str) -> Any:
            if str(source_id) not in names:
                return None
            conn = stack.source_connector(str(source_id))
            return (conn, names[str(source_id)]) if conn is not None else None

        return ChatToolContext(
            prefs=prefs, cases=stack.cases, audit=None, control_audit=None, enrich=None, demo_active=True,
            grants=_GRANTS, case_id=case_id, user="investigator", caller="",
            time_range=_clamp_range(cluster, options.max_window), context_time_range=None,
            log_source=None, source_id=None, source_resolver=resolver,
            browse_sources=EligibleTargets(eligible, not_read), app_version=_app_version(),
        )

    return factory


def query_source_log_tool_context_factory(query_source: Any, cases: Any = None) -> LogToolContextFactory:
    """The fallback for a pipeline built without a factory (a direct construction in a test): one
    source, the pipeline's own query source, and the opening read says so."""

    async def factory(cluster: Cluster, prefs: Preferences, *, case_id: str | None,
                      origin_source_id: str | None, options: LogAccessOptions) -> ChatToolContext:
        source = query_source
        not_read: list[dict[str, Any]] = []
        if source is not None and not getattr(source, "announces_sends", False):
            not_read.append({"source_id": getattr(source, "connector_id", None), "source": "Primary source",
                             "reason": NOT_AUDITABLE})
            source = None
        return ChatToolContext(
            prefs=prefs, cases=cases, audit=None, control_audit=None, enrich=None, demo_active=False,
            grants=_GRANTS, case_id=case_id, user="investigator", caller="",
            time_range=_clamp_range(cluster, options.max_window), log_source=source,
            browse_sources=EligibleTargets([], not_read, note=ONE_SOURCE_STACK), app_version=_app_version(),
        )

    return factory


# --------------------------------------------------------------------------- #
# Windows (LOGS-D8, SPEC 5.4)
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class ReadWindow:
    from_ms: int
    to_ms: int
    label: str
    widen: str | None = None
    widen_reason: str | None = None
    widen_note: str | None = None

    @property
    def time_from(self) -> str:
        return _iso(self.from_ms)

    @property
    def time_to(self) -> str:
        return _iso(self.to_ms)

    def as_dict(self) -> dict[str, str]:
        return {"from": self.time_from, "to": self.time_to, "label": self.label}


def case_window(cluster: Cluster, max_window: str, *, now_ms: int | None = None) -> ReadWindow:
    """``[first_seen - 1 h, last_seen + 15 min]`` with LOGS-D8's edges: a zero last seen reads the
    newest member time (else now), a zero first seen the oldest member time (else last seen), and
    the window never starts before ``last_seen - max_window`` (its label says when that clamped)."""
    stamps = [int(ev.timestamp_millis) for ev in cluster.member_events if ev.timestamp_millis]
    last = _last_seen(cluster, now_ms)
    first = int(cluster.first_seen_millis) if cluster.first_seen_millis else (min(stamps) if stamps else last)
    start, end = first - CASE_LEAD_MS, last + CASE_TAIL_MS
    limit = last - SPAN_MS.get(max_window, SPAN_MS["30d"])
    label = "case window"
    if start < limit:
        start = limit
        label = f"case window (shortened to the {SPAN_WORDS.get(max_window, '30 days')} limit)"
    return ReadWindow(start, end, label)


def widened_window(case: ReadWindow, last_seen: int, span: str, max_window: str, *,
                   reason: str | None, note: str | None) -> ReadWindow | str:
    """A widen of ``span`` (5.4): ``[min(case_from, last_seen - span), last_seen + 15 min]``, or the
    refusal sentence (beyond ``max_window``, no reason, not wider than the case window)."""
    if span not in SPAN_MS:
        return "Invalid input: widen is 24h, 7d or 30d."
    if reason not in WIDEN_REASONS:
        return WIDEN_NEEDS_REASON
    if SPAN_MS[span] > SPAN_MS.get(max_window, SPAN_MS["30d"]):
        return BEYOND_LIMIT.format(limit=SPAN_WORDS.get(max_window, "30 days"))
    start = last_seen - SPAN_MS[span]
    if start >= case.from_ms:
        return NOT_WIDENED.format(span=SPAN_WORDS[span])
    text = (note or "")[:200] or None
    return ReadWindow(start, last_seen + CASE_TAIL_MS, f"{SPAN_WORDS[span]} up to the case's last event",
                      widen=span, widen_reason=reason, widen_note=text)


# --------------------------------------------------------------------------- #
# What one read returned
# --------------------------------------------------------------------------- #
@dataclass
class ReadRecord:
    """One reference ``Rn``: what that read (one tool call) returned (SPEC 4.10)."""

    ref: str
    tool: str
    window: ReadWindow | None
    source_ids: list[str] = field(default_factory=list)
    source_names: dict[str, str] = field(default_factory=dict)
    record_kind: str | None = None
    entity: dict[str, str] | None = None
    outcomes: list[dict[str, Any]] = field(default_factory=list)
    rows: list[dict[str, str]] = field(default_factory=list)
    #: ``Rn.m`` -> ``{source_id, index, id, ts, host}`` of the rows the model was shown.
    samples: dict[str, dict[str, Any]] = field(default_factory=dict)
    #: ``source_id`` -> ``(query, language)`` as each source sent it.
    renderings: dict[str, tuple[str, str]] = field(default_factory=dict)
    total: int | None = None
    record_kinds: dict[str, int] | None = None
    #: The read's ``where`` input as the model sent it (HUNT-05's grammar filter, once HUNT adds
    #: it to :data:`ADAPTER_PASSTHROUGH_KEYS`); grounding turns it into ``EvidenceQuery.grammar``.
    where: str | None = None

    @property
    def sample_refs(self) -> list[str]:
        return list(self.samples)


@dataclass
class _Current:
    ref: str
    tool: str
    window: ReadWindow | None
    entity: dict[str, str] | None
    record_kind: str | None


@dataclass
class _OpeningSource:
    source_id: str | None
    name: str
    target: Any = None
    legacy: bool = False


# --------------------------------------------------------------------------- #
# The run
# --------------------------------------------------------------------------- #
class LogAccessRun:
    """One investigation's log access (one per run; never shared)."""

    def __init__(self, *, ctx: ChatToolContext, cluster: Cluster, prefs: Preferences, case_id: str | None,
                 audit: Any, options: LogAccessOptions, budget: Any, current_case: Any = None) -> None:
        self.ctx = ctx
        self.cluster = cluster
        self.prefs = prefs
        self.case_id = case_id
        self.audit = audit
        self.options = options
        self.budget = budget
        self.cap = max(1, int(options.cap))
        self.ledger = TaintLedger(max_log_reads=self.cap)
        self.read_refs: dict[str, ReadRecord] = {}
        self.ungrounded = 0
        self.fail_safe: dict[str, Any] | None = None
        self.window = case_window(cluster, options.max_window)
        self.last_seen = _last_seen(cluster)
        targets = ctx.browse_sources
        self.targets: list[Any] = list(getattr(targets, "eligible", None) or [])
        self.not_read: list[dict[str, Any]] = list(getattr(targets, "not_read", None) or [])
        self.stack_note: str | None = getattr(targets, "note", None)
        self.origin = cluster.source_id
        self.aged_out: set[str] = set()
        self.enrich_tool: Tool | None = None
        self.enrich_extra = 0
        self.counterparts: set[str] = set()
        self._next = 1
        self._current: _Current | None = None
        #: ``(read ref, source id)`` of every read its source announced as a memory (ring) read
        #: (review DEMO-8): its evidence query is the ring text, as its pre-send row says.
        self._ring_sends: set[tuple[str, str]] = set()
        self._current_case = current_case
        self.opening_refs: list[str] = []
        self.kept = 0
        self.grounded_ids: set[str] = set()
        self._members: dict[str, Any] = {}
        for ev in cluster.member_events:
            if ev.id:
                self._members.setdefault(str(ev.id), ev)
                self.grounded_ids.add(str(ev.id))
            key = ev.event_key()
            if key:
                self._members.setdefault(str(key), ev)
                self.grounded_ids.add(str(key))
        for eid in cluster.member_event_ids or []:
            if eid:
                self.grounded_ids.add(str(eid))
        self._allowed_enrich = self._member_addresses()

    # -- reads ---------------------------------------------------------------- #
    @property
    def reads_used(self) -> int:
        return int(self.ledger.log_reads)

    @property
    def reads_left(self) -> int:
        return max(0, self.cap - self.reads_used)

    def sources(self) -> list[_OpeningSource]:
        """Every eligible source in read order (the origin first)."""
        if self.targets:
            return [_OpeningSource(t.source_id, t.source_name, t) for t in self.targets]
        if self.ctx.log_source is not None:
            conn = self.ctx.log_source
            name = (getattr(conn, "config", None) or {}).get("display_name") or "Primary source"
            return [_OpeningSource(getattr(conn, "connector_id", None), str(name), None, legacy=True)]
        return []

    def _new_ref(self) -> str:
        ref = f"R{self._next}"
        self._next += 1
        return ref

    def call_deadline(self) -> float | None:
        """The monotonic deadline of one tool call (LOGS-D31): ``min(remaining - 5 s,
        chat_agent.tool_timeout_s)``, or the lookup time when no case deadline is stamped."""
        tool_timeout = float(getattr(getattr(self.prefs, "chat_agent", None), "tool_timeout_s", 45) or 45)
        remaining = self.budget.remaining() if self.budget is not None else None
        seconds = tool_timeout if remaining is None else min(float(remaining) - 5.0, tool_timeout)
        if seconds < 1.0:
            return None
        return time.monotonic() + seconds

    @staticmethod
    def read_timeouts_for(deadline: float) -> tuple[float, float]:
        """``(per-source browse s, aggregate s)`` inside the call's deadline (5.5)."""
        left = max(0.5, deadline - time.monotonic())
        browse = max(0.5, min(8.0, left - 2.0))
        return browse, max(browse, left - 2.0)

    # -- the before-send callback --------------------------------------------- #
    async def before_send(self, source_id: str | None, record: dict[str, Any], query: str | None,
                          language: str) -> None:
        """One durable ``ES_QUERY`` row per source read, written BEFORE the send (R20-D5). A failed
        write raises :class:`AuditWriteFailed`: the read is not sent."""
        cur = self._current
        ref = cur.ref if cur is not None else "R0"
        name = str(record.get("source_name") or source_id or "a source")[:120]
        row: dict[str, Any] = {"read_id": ref, "status": PRE_SEND_STATUS, "read_class": self.options.read_class}
        window = cur.window if cur is not None else None
        if window is not None:
            row.update({"window_from": window.time_from, "window_to": window.time_to,
                        "window_label": window.label, "widen": window.widen,
                        "widen_reason": window.widen_reason, "widen_note": window.widen_note})
        elif record.get("time_from"):
            row.update({"window_from": str(record.get("time_from"))[:40],
                        "window_to": str(record.get("time_to") or "")[:40] or None,
                        "window_label": str(record.get("window") or "")[:80]})
        row["record_kind"] = (cur.record_kind if cur is not None else None) or "any"
        if cur is not None and cur.entity:
            row["entity"] = dict(cur.entity)
        if self.options.on_behalf_of:
            row["on_behalf_of"] = str(self.options.on_behalf_of)[:128]
        query_text: str | None
        if language == "ring":
            query_text = RING_QUERY_TEXT
            if cur is not None and source_id:
                self._ring_sends.add((ref, str(source_id)))
        elif query and len(query) >= EVIDENCE_QUERY_CHARS:
            query_text = None
            row["query_too_long"] = True
        else:
            query_text = query or None
        write = getattr(self.audit, "record_strict", None) or self.audit.record
        try:
            await write(
                action_type=ActionType.ES_QUERY, surface=self.options.surface, actor=self.options.actor,
                actor_type=self.options.actor_type, case_id=self.case_id,
                source_id=str(source_id) if source_id else None, query_text=query_text,
                tool_name=(cur.tool if cur is not None else "log_read"), tool_input=row, outcome="unknown",
                result_summary=f"investigator read {ref} sent to {name}",
            )
        except AuditWriteFailed:
            record["status"] = "audit_failed"
            raise
        except Exception as exc:  # noqa: BLE001 - nothing is sent without its row
            logger.error("investigator pre-send audit write failed (%s): %s", ref, exc)
            record["status"] = "audit_failed"
            raise AuditWriteFailed(AuditWriteFailed.sentence) from exc
        record["read_id"] = ref

    # -- running one chat tool ------------------------------------------------ #
    async def _run_chat_tool(self, chat_tool: Any, inp: dict[str, Any], *, ref: str, tool_name: str,
                             window: ReadWindow | None, entity: dict[str, str] | None,
                             record_kind: str | None) -> tuple[Any, float, bool]:
        """``(outcome, ms, timed_out)`` of one chat tool call inside the run's scopes."""
        from .chat_tools.base import ToolOutcome

        deadline = self.call_deadline()
        if deadline is None:
            return ToolOutcome.failure(TIME_UP, status="skipped"), 0.0, False
        browse, aggregate = self.read_timeouts_for(deadline)
        ctx = replace(self.ctx, read_timeouts=(browse, aggregate))
        call = ToolCall(taint=self.ledger, deadline=deadline)
        self._current = _Current(ref, tool_name, window, entity, record_kind)
        started = time.monotonic()
        timed_out = False
        try:
            with call_scope(call), read_class_scope(self.options.read_class, deadline=deadline - browse - 1.0), \
                    before_send_scope(self.before_send):
                outcome = await asyncio.wait_for(chat_tool.run(ctx, **inp),
                                                 timeout=max(0.5, deadline - time.monotonic()))
        except asyncio.TimeoutError:
            timed_out = True
            outcome = ToolOutcome.failure("Lookup timed out", status="timeout")
            outcome.reads = [r for r in call.sent_reads if isinstance(r, dict)]
        except Exception as exc:  # noqa: BLE001 - a failed read is an observation, never a crash
            logger.warning("investigator log tool %s failed: %s", tool_name, exc)
            outcome = ToolOutcome.failure("The log source did not answer")
            outcome.reads = [r for r in call.sent_reads if isinstance(r, dict)]
        finally:
            self._current = None
        return outcome, (time.monotonic() - started) * 1000.0, timed_out

    def _log_reads(self, ref: str, outcome: Any, ms: float, timed_out: bool) -> list[dict[str, Any]]:
        """The ``log_reads`` outcomes of one call (SPEC 4.10): one entry per source read."""
        observation = getattr(outcome, "observation", None) or {}
        entries = observation.get("sources") if isinstance(observation, dict) else None
        by_name: dict[str, dict[str, Any]] = {}
        if isinstance(entries, list):
            for entry in entries:
                if isinstance(entry, dict) and entry.get("name"):
                    by_name.setdefault(str(entry["name"]), entry)
        out: list[dict[str, Any]] = []
        reads = [r for r in (getattr(outcome, "reads", None) or []) if isinstance(r, dict)]
        for read in reads:
            status = str(read.get("status") or "ok")
            if status == "sent":
                status = "timeout" if timed_out else "error"
            if status not in ("ok", "timeout", "error", "busy", "not_searchable", "refused", "audit_failed"):
                status = "error"
            entry = by_name.get(str(read.get("source_name") or ""), {})
            reason = entry.get("reason") or ""
            if not reason and status == "busy":
                reason = "Not read: the source is busy."
            elif not reason and status == "audit_failed":
                reason = AuditWriteFailed.sentence
            elif not reason and status == "timeout":
                reason = "The source did not answer in time."
            kinds = entry.get("record_kinds")
            if kinds is None and len(reads) == 1 and isinstance(observation, dict):
                kinds = observation.get("record_kinds")
            out.append({
                "read_id": ref, "source_id": read.get("source_id"), "status": status,
                "reason": str(reason)[:300], "hits": read.get("hits"), "exact": bool(read.get("exact")),
                "ms": int(ms), "record_kinds": kinds if isinstance(kinds, dict) else None,
            })
        if not out and not getattr(outcome, "ok", False):
            status = getattr(outcome, "status", "error")
            out.append({"read_id": ref, "source_id": None,
                        "status": "refused" if status in ("skipped", "denied") else
                        ("timeout" if status == "timeout" else "error"),
                        "reason": str(getattr(outcome, "error", "") or "")[:300], "hits": None, "exact": False,
                        "ms": int(ms), "record_kinds": None})
        return out[:MAX_LOG_READS_ENTRIES]

    def _record_read(self, ref: str, tool: str, outcome: Any, window: ReadWindow | None, *,
                     record_kind: str | None, entity: dict[str, str] | None,
                     log_reads: list[dict[str, Any]], where: str | None = None) -> ReadRecord:
        record = ReadRecord(ref=ref, tool=tool, window=window, record_kind=record_kind, entity=entity,
                            where=where)
        record.outcomes = log_reads
        for read in getattr(outcome, "reads", None) or []:
            if not isinstance(read, dict):
                continue
            sid = str(read.get("source_id") or "")
            if sid and sid not in record.source_ids:
                record.source_ids.append(sid)
                record.source_names[sid] = str(read.get("source_name") or sid)
            if sid and (ref, sid) in self._ring_sends:
                # Review DEMO-8: a memory (ring) read keeps the ring text, never the rendering the
                # read returned (a Demo simulator's structured query, a JSON window without the
                # entity it matched in Python), so a finding's cited query says what its pre-send
                # row and the read list say.
                record.renderings[sid] = (RING_QUERY_TEXT, "ring")
            elif sid and read.get("query"):
                record.renderings[sid] = (str(read["query"]), str(read.get("language") or "kql"))
        refs: list[Any] = []
        for artifact in getattr(outcome, "artifacts", None) or []:
            if getattr(artifact, "kind", None) == "table":
                refs = list((artifact.data or {}).get("event_refs") or [])
                break
        rows = (getattr(outcome, "observation", None) or {}).get("sample_rows") or []
        for i, raw in enumerate(refs[:READ_ROWS_KEPT]):
            if isinstance(raw, dict) and raw.get("id") and raw.get("source_id"):
                record.rows.append({"source_id": str(raw["source_id"]), "index": str(raw.get("index") or ""),
                                    "id": str(raw["id"])})
            if i < min(SAMPLE_ROWS, len(rows)) and isinstance(raw, dict) and raw.get("id"):
                sample = rows[i] if isinstance(rows[i], dict) else {}
                record.samples[f"{ref}.{i + 1}"] = {
                    "source_id": str(raw.get("source_id") or ""), "index": str(raw.get("index") or ""),
                    "id": str(raw["id"]), "ts": sample.get("ts"), "host": sample.get("host"),
                }
        observation = getattr(outcome, "observation", None) or {}
        if isinstance(observation, dict):
            total = observation.get("total")
            record.total = int(total) if isinstance(total, int) and not isinstance(total, bool) else None
            kinds = observation.get("record_kinds")
            record.record_kinds = dict(kinds) if isinstance(kinds, dict) else None
        self.read_refs[ref] = record
        return record

    # -- observations (SPEC 5.6) ---------------------------------------------- #
    def _model_result(self, observation: Mapping[str, Any]) -> dict[str, Any]:
        """The chat observation as the model gets it: no sample rows (they move to ``samples``),
        no suggestions, related cases without the current case (LOGS-D12)."""
        result = {k: v for k, v in observation.items() if k not in ("sample_rows", "suggestions")}
        related = result.get("related_cases")
        if isinstance(related, dict) and related.get("available") is not False:
            result["related_cases"] = self._related_without_current(related, observation.get("entity"))
        top = result.get("top")
        if isinstance(top, dict):
            for key in ("dest_ip", "src_ip_any"):
                for item in top.get(key) or []:
                    if isinstance(item, dict) and item.get("value"):
                        self.counterparts.add(str(item["value"]))
        return result

    def _related_without_current(self, related: Mapping[str, Any], entity: Any) -> dict[str, Any]:
        numbers = [str(n) for n in (related.get("case_numbers") or [])]
        count = int(related.get("count") or 0)
        case = self._current_case
        if case is not None:
            own = {str(getattr(case, "case_number", "") or ""), str(getattr(case, "case_id", "") or "")} - {""}
            numbers = [n for n in numbers if n not in own]
            value = str((entity or {}).get("value") or "") if isinstance(entity, dict) else ""
            own_value = str(getattr(getattr(case, "entity", None), "value", "") or "")
            if value and own_value and value.lower() == own_value.lower():
                count = max(0, count - 1)
        return {"count": count, "case_numbers": numbers}

    def _samples(self, ref: str, observation: Mapping[str, Any]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        record = self.read_refs.get(ref)
        refs = record.sample_refs if record is not None else []
        for i, row in enumerate((observation.get("sample_rows") or [])[:SAMPLE_ROWS]):
            if not isinstance(row, dict):
                continue
            sample_ref = f"{ref}.{i + 1}"
            out.append({"ref": sample_ref if sample_ref in refs else None, **row})
        return out

    def observation(self, ref: str, tool: str, outcome: Any, window: ReadWindow | None, *,
                    record_kind: str | None, budget_chars: int = INVESTIGATOR_OBSERVATION_CHARS) -> dict[str, Any]:
        """One tool call's observation (5.6), bounded to ``budget_chars`` structurally."""
        from .chat_protocol import observation_size, shrink_observation

        chat = getattr(outcome, "observation", None) or {}
        frame: dict[str, Any] = {
            "read": ref, "tool": tool, "window": window.label if window is not None else None,
            "widened": (f"{SPAN_WORDS[window.widen]}: {window.widen_reason}" if window is not None and window.widen
                        else None),
            "reads_used": self.reads_used, "reads_left": self.reads_left,
            "record_kind": record_kind or "any",
        }
        if not getattr(outcome, "ok", False):
            frame["status"] = getattr(outcome, "status", "error")
            frame["error"] = str(getattr(outcome, "error", "") or getattr(outcome, "summary", ""))[:300]
        result = self._model_result(chat) if isinstance(chat, dict) else {}
        samples = self._samples(ref, chat) if isinstance(chat, dict) else []
        room = budget_chars - observation_size({**frame, "samples": samples}) - 80
        if room >= 1_200 or not samples:
            shrunk, _ = shrink_observation(result, max(400, room))
            return {**frame, "result": shrunk, "samples": samples}
        shrunk, _ = shrink_observation(result, max(400, budget_chars - observation_size(frame) - 200))
        last = len(samples)
        return {**frame, "result": shrunk,
                "samples_note": f"samples dropped to fit; refs {ref}.1 to {ref}.{last} still citable"}

    def digest(self, observation: Mapping[str, Any]) -> dict[str, Any]:
        """The short form of an observation the digest rule puts in its place (5.2 step 5)."""
        if "opening_read" in observation:
            refs: list[str] = []
            for entry in observation.get("opening_read") or []:
                ref = str(entry.get("read") or "")
                if ref:
                    refs.append(ref)
                    refs.extend(self.read_refs[ref].sample_refs if ref in self.read_refs else [])
            return {"read": "opening_read", "tool": INVESTIGATOR_OPENING_TOOL,
                    "sources": sorted({str(e.get("source")) for e in observation.get("opening_read") or []}),
                    "window": self.window.label, "refs": refs, "note": DIGEST_NOTE}
        ref = str(observation.get("read") or "")
        record = self.read_refs.get(ref)
        result = observation.get("result") or {}
        return {
            "read": ref, "tool": observation.get("tool"),
            "sources": list(record.source_names.values()) if record is not None else [],
            "window": observation.get("window"),
            "total": result.get("total") if isinstance(result, dict) else None,
            "record_kinds": result.get("record_kinds") if isinstance(result, dict) else None,
            "refs": [ref, *(record.sample_refs if record is not None else [])] if ref else [],
            "note": DIGEST_NOTE,
        }

    # -- the adapter's checks --------------------------------------------------- #
    def _fanout_refused(self, source_id: Any, sources_needed: int) -> str | None:
        if self.reads_left <= 0:
            return READ_LIMIT.format(cap=self.cap)
        if source_id is None and sources_needed > self.reads_left:
            return FANOUT_REFUSED.format(n=sources_needed, left=self.reads_left)
        return None

    def _sources_needed(self, source_id: Any) -> int:
        if source_id is not None:
            return 1
        return max(1, len(self.sources()))

    def _resolve_window(self, inp: Mapping[str, Any], source_id: Any) -> ReadWindow | str:
        widen = inp.get("widen")
        if widen in (None, "", "none"):
            return self.window
        if source_id is not None and str(source_id) in self.aged_out:
            return AGED_OUT_WIDEN
        return widened_window(self.window, self.last_seen, str(widen), self.options.max_window,
                              reason=inp.get("widen_reason"), note=inp.get("widen_note"))

    @staticmethod
    def check_keys(tool: str, inp: Mapping[str, Any]) -> str | None:
        allowed = tool_keys(tool)
        extra = sorted(str(k) for k in inp if k not in allowed)
        if extra:
            shown = ", ".join(k for k in extra if re.match(r"^[A-Za-z_][A-Za-z0-9_]{0,39}$", k))[:200]
            return (f"Invalid input: {tool} does not take {shown or 'those inputs'}. "
                    f"It takes: {', '.join(allowed)}.")
        return None

    @staticmethod
    def _bounded(tool: str, inp: dict[str, Any]) -> dict[str, Any]:
        for key, (low, high) in _BOUNDS.get(tool, {}).items():
            value = inp.get(key)
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                inp[key] = int(max(low, min(high, int(value))))
        return inp

    # -- tool execution ----------------------------------------------------- #
    def _refused(self, ref: str | None, tool: str, sentence: str, *, sources: int = 0,
                 status: str = "refused") -> ToolResult:
        reads = []
        if ref is not None:
            reads = [{"read_id": ref, "source_id": None, "status": status, "reason": sentence, "hits": None,
                      "exact": False, "ms": 0, "record_kinds": None}]
        data = {"read": ref, "tool": tool, "status": status, "error": sentence, "reads_used": self.reads_used,
                "reads_left": self.reads_left}
        return ToolResult(ok=False, summary=sentence, error=sentence, data=data, meta={"log_reads": reads})

    async def run_log_tool(self, tool: str, inp: Mapping[str, Any]) -> ToolResult:
        """One model call of a wrapped chat log tool (``investigate_entity``, ``log_stats``,
        ``search_logs``, ``log_fields``)."""
        from .chat_tools.log_entity import InvestigateEntityTool, LogFieldsTool
        from .chat_tools.logs import LogStatsTool, SearchLogsTool

        if not isinstance(inp, Mapping):
            inp = {}
        problem = self.check_keys(tool, inp)
        if problem:
            return self._refused(None, tool, problem, status="refused")
        source_id = inp.get("source_id") or None
        if source_id is not None and not self.targets and source_id == self._legacy_id():
            source_id = None  # the one legacy source (LOGS-D29) is read without naming it
            inp = {k: v for k, v in inp.items() if k != "source_id"}
        window = self._resolve_window(inp, source_id)
        if isinstance(window, str):
            return self._refused(None, tool, window)
        refused = self._fanout_refused(source_id, self._sources_needed(source_id))
        if refused:
            return self._refused(self._new_ref(), tool, refused)
        forwarded = {k: v for k, v in inp.items() if k not in WIDEN_KEYS and k in ADAPTER_PASSTHROUGH_KEYS}
        forwarded = self._bounded(tool, dict(forwarded))
        forwarded["time_from"], forwarded["time_to"] = window.time_from, window.time_to
        if source_id is None and tool != "log_fields":
            forwarded.pop("source_id", None)
        chat_tool = {"investigate_entity": InvestigateEntityTool, "log_stats": LogStatsTool,
                     "search_logs": SearchLogsTool, "log_fields": LogFieldsTool}[tool]()
        entity = None
        if tool == "investigate_entity" and inp.get("value"):
            entity = {"kind": str(inp.get("kind") or _inferred_kind(inp.get("value"))), "value": str(inp.get("value"))}
        elif inp.get("entity"):
            entity = {"kind": str(inp.get("entity_kind") or _inferred_kind(inp.get("entity"))),
                      "value": str(inp.get("entity"))}
        kind = _kind_filter(inp.get("record_kind"))
        where = forwarded.get("where")
        return await self._call(chat_tool, forwarded, tool=tool, window=window, entity=entity, record_kind=kind,
                                where=str(where) if isinstance(where, str) and where.strip() else None)

    async def _call(self, chat_tool: Any, forwarded: dict[str, Any], *, tool: str, window: ReadWindow,
                    entity: dict[str, str] | None, record_kind: str | None, where: str | None = None) -> ToolResult:
        ref = self._new_ref()
        outcome, ms, timed_out = await self._run_chat_tool(chat_tool, forwarded, ref=ref, tool_name=tool,
                                                           window=window, entity=entity, record_kind=record_kind)
        log_reads = self._log_reads(ref, outcome, ms, timed_out)
        self._record_read(ref, tool, outcome, window, record_kind=record_kind, entity=entity, log_reads=log_reads,
                          where=where)
        observation = self.observation(ref, tool, outcome, window, record_kind=record_kind)
        summary = f"{ref}: {getattr(outcome, 'summary', '') or ''}".strip()
        query = None
        record = self.read_refs[ref]
        if len(record.renderings) == 1:
            query = next(iter(record.renderings.values()))[0]
        return ToolResult(ok=bool(getattr(outcome, "ok", False)), summary=truncate(summary, 400),
                          error=(getattr(outcome, "error", None) if not getattr(outcome, "ok", False) else None),
                          data=observation, query=query, meta={"log_reads": log_reads})

    async def surrounding_events(self, inp: Mapping[str, Any]) -> ToolResult:
        """``surrounding_events(ref, minutes)``: one ``search_logs`` read of the anchor event's source
        and host over ``[ts - minutes, ts + minutes]`` (5.6)."""
        from .chat_tools.logs import SearchLogsTool

        problem = self.check_keys("surrounding_events", inp if isinstance(inp, Mapping) else {})
        if problem:
            return self._refused(None, "surrounding_events", problem)
        inp = self._bounded("surrounding_events", dict(inp))
        minutes = int(inp.get("minutes") or 10)
        anchor = self._anchor(str(inp.get("ref") or ""))
        if anchor is None:
            return self._refused(None, "surrounding_events", ES_QUERY_UNSEEN)
        if not anchor.get("host"):
            return self._refused(None, "surrounding_events", NO_HOST)
        if self.reads_left <= 0:
            return self._refused(self._new_ref(), "surrounding_events", READ_LIMIT.format(cap=self.cap))
        ts = anchor.get("ts_ms") or self.last_seen
        window = ReadWindow(int(ts) - minutes * 60_000, int(ts) + minutes * 60_000,
                            f"{minutes} minutes either side of the event")
        forwarded = {"host": str(anchor["host"]), "size": 50, "time_from": window.time_from,
                     "time_to": window.time_to}
        if anchor.get("source_id") and self.targets:
            forwarded["source_id"] = str(anchor["source_id"])
        return await self._call(SearchLogsTool(), forwarded, tool="surrounding_events", window=window,
                                entity={"kind": "host", "value": str(anchor["host"])}, record_kind=None)

    def _anchor(self, ref: str) -> dict[str, Any] | None:
        member = self._members.get(ref)
        if member is not None:
            return {"source_id": member.source_id or self.origin, "host": member.host,
                    "ts_ms": member.timestamp_millis or None}
        match = _REF_RE.match(ref)
        if match and match.group(2):
            read = self.read_refs.get(f"R{match.group(1)}")
            sample = read.samples.get(ref) if read is not None else None
            if sample:
                return {"source_id": sample.get("source_id"), "host": sample.get("host"),
                        "ts_ms": _ts_ms(sample.get("ts"))}
        return None

    async def es_query(self, inp: Mapping[str, Any]) -> ToolResult:
        """v2 ``es_query``: ids only (member ids or keys, or ``Rn.m`` refs), each read on its own
        source, one read scope and one pre-send row per source (5.6, C8)."""
        problem = self.check_keys("es_query", inp if isinstance(inp, Mapping) else {})
        if problem:
            return self._refused(None, "es_query", problem)
        ids = [str(i)[:512] for i in (inp.get("ids") or []) if isinstance(i, (str, int))][:20]
        if not ids:
            return self._refused(None, "es_query", "Invalid input: es_query needs ids (1 to 20).")
        wanted: dict[str, list[dict[str, str]]] = {}
        unseen: list[str] = []
        for value in ids:
            target = self._locate(value)
            if target is None:
                unseen.append(value)
                continue
            wanted.setdefault(target["source_id"], []).append(target)
        if not wanted:
            return self._refused(None, "es_query", ES_QUERY_UNSEEN)
        if len(wanted) > self.reads_left:
            return self._refused(self._new_ref(), "es_query",
                                 READ_LIMIT.format(cap=self.cap) if self.reads_left <= 0 else
                                 FANOUT_REFUSED.format(n=len(wanted), left=self.reads_left))
        ref = self._new_ref()
        started = time.monotonic()
        record = ReadRecord(ref=ref, tool="es_query", window=None)
        rows_out: list[dict[str, Any]] = []
        log_reads: list[dict[str, Any]] = []
        self.ledger.claim_log_reads(len(wanted))
        for sid, items in wanted.items():
            got, entry = await self._fetch(ref, sid, items)
            log_reads.append(entry)
            rows_out.extend(got)
            record.source_ids.append(sid)
            record.source_names[sid] = self._name(sid)
        record.outcomes = log_reads
        for i, (row, src) in enumerate(rows_out[:READ_ROWS_KEPT]):
            record.rows.append(src)
            if i < SAMPLE_ROWS:
                record.samples[f"{ref}.{i + 1}"] = {**src, "ts": row.get("ts"), "host": row.get("host")}
        self.read_refs[ref] = record
        shown = [{"ref": f"{ref}.{i + 1}", **row} for i, (row, _src) in enumerate(rows_out[:SAMPLE_ROWS])]
        data: dict[str, Any] = {"read": ref, "tool": "es_query", "reads_used": self.reads_used,
                                "reads_left": self.reads_left, "returned": len(rows_out), "samples": shown}
        if len(rows_out) > SAMPLE_ROWS:
            data["more"] = f"{len(rows_out) - SAMPLE_ROWS} more not shown"
        if unseen:
            data["not_read"] = ES_QUERY_UNSEEN
        notes = [e["reason"] for e in log_reads if e.get("reason")]
        if notes:
            data["notes"] = notes[:5]
        for entry in log_reads:
            entry["ms"] = int((time.monotonic() - started) * 1000)
        return ToolResult(ok=bool(rows_out), summary=f"{ref}: {len(rows_out)} event(s) read by id",
                          data=data, meta={"log_reads": log_reads},
                          error=None if rows_out else (notes[0] if notes else "No event was found."))

    def _locate(self, value: str) -> dict[str, str] | None:
        member = self._members.get(value)
        if member is not None:
            return {"source_id": str(member.source_id or self.origin or self._legacy_id() or ""),
                    "index": str(member.index or ""), "id": str(member.id)}
        match = _REF_RE.match(value)
        if match and match.group(2):
            read = self.read_refs.get(f"R{match.group(1)}")
            sample = read.samples.get(value) if read is not None else None
            if sample:
                return {"source_id": str(sample["source_id"]), "index": str(sample.get("index") or ""),
                        "id": str(sample["id"])}
        return None

    def _legacy_id(self) -> str | None:
        conn = self.ctx.log_source
        return getattr(conn, "connector_id", None) if conn is not None else None

    def _name(self, sid: str) -> str:
        for target in self.targets:
            if target.source_id == sid:
                return str(target.source_name)
        return "Primary source" if sid == self._legacy_id() else sid

    async def _fetch(self, ref: str, sid: str, items: list[dict[str, str]]) -> tuple[list[tuple[dict, dict]], dict]:
        from ..engine.log_rows import is_simulator
        from .chat_tools.logs import _public_row, browse_row, event_row, resolve_source

        entry: dict[str, Any] = {"read_id": ref, "source_id": sid, "status": "ok", "reason": "", "hits": 0,
                                 "exact": True, "ms": 0, "record_kinds": None}
        target = next((t for t in self.targets if t.source_id == sid), None)
        name = self._name(sid)
        deadline = self.call_deadline()
        if deadline is None:
            entry.update(status="refused", reason=TIME_UP, exact=False, hits=None)
            return [], entry
        self._current = _Current(ref, "es_query", None, None, None)
        out: list[tuple[dict, dict]] = []
        try:
            with read_class_scope(self.options.read_class, deadline=deadline - 9.0), \
                    before_send_scope(self.before_send):
                record = {"source_id": sid, "source_name": name}
                if target is not None and target.mode == "buffer":
                    async with read_scope(sid, record=record, metered=False):
                        rows, _total = await target.read(StructuredQuery(size=500))
                    want = {i["id"] for i in items}
                    for row in rows:
                        if str(row.get("id")) in want:
                            src = {"source_id": sid, "index": str(row.get("index") or ""), "id": str(row["id"])}
                            out.append((_public_row(browse_row(row)), src))
                    if not out:
                        entry.update(reason=RING_AGED)
                else:
                    conn, closer = None, None
                    if target is None and sid == self._legacy_id():
                        conn = self.ctx.log_source
                    else:
                        resolved = await resolve_source(self.ctx, sid)
                        if resolved is not None:
                            conn, _n, closer = resolved
                    if conn is None:
                        entry.update(status="error", reason="The source could not be opened.", hits=None,
                                     exact=False)
                        return [], entry
                    try:
                        async with read_scope(getattr(conn, "connector_id", None) or sid, record=record,
                                              metered=not is_simulator(conn)):
                            fetch_keys = getattr(conn, "fetch_by_keys", None)
                            if callable(fetch_keys) and all(i.get("index") for i in items):
                                from ..models import make_cursor_event_key

                                result = await asyncio.wait_for(fetch_keys(
                                    self.prefs, [make_cursor_event_key(i["index"], i["id"]) for i in items],
                                    len(items)), timeout=max(0.5, deadline - time.monotonic()))
                            else:
                                result = await asyncio.wait_for(conn.fetch_by_ids(
                                    self.prefs, [i["id"] for i in items], len(items)),
                                    timeout=max(0.5, deadline - time.monotonic()))
                    finally:
                        if closer is not None:
                            try:
                                maybe = closer()
                                if asyncio.iscoroutine(maybe):
                                    await maybe
                            except Exception:  # noqa: BLE001
                                pass
                    simulated = is_simulator(conn)
                    for ev in result.events:
                        row = event_row(ev, name, source_id=sid, simulated=simulated)
                        out.append((_public_row(row), {"source_id": sid, "index": str(ev.index or ""),
                                                       "id": str(ev.id)}))
        except SourceBusy:
            entry.update(status="busy", reason="Not read: the source is busy.", hits=None, exact=False)
            return [], entry
        except AuditWriteFailed:
            entry.update(status="audit_failed", reason=AuditWriteFailed.sentence, hits=None, exact=False)
            return [], entry
        except asyncio.TimeoutError:
            entry.update(status="timeout", reason="The source did not answer in time.", hits=None, exact=False)
            return [], entry
        except Exception as exc:  # noqa: BLE001
            logger.info("investigator es_query read failed on %s: %s", sid, exc)
            entry.update(status="error", reason="The source did not answer.", hits=None, exact=False)
            return [], entry
        finally:
            self._current = None
        entry["hits"] = len(out)
        kinds = Counter(str(r.get("record_kind") or "undeclared") for r, _s in out)
        entry["record_kinds"] = dict(kinds) if kinds else None
        return out, entry

    async def enrich(self, inp: Mapping[str, Any]) -> ToolResult:
        """``enrich`` behind the egress allowlist (LOGS-D13)."""
        problem = self.check_keys("enrich", inp if isinstance(inp, Mapping) else {})
        if problem:
            return ToolResult(ok=False, summary=problem, error=problem)
        ip = str(inp.get("ip") or "").strip()
        allowed = ip in self._allowed_enrich
        if not allowed and self.options.enrich_counterparts and ip in self.counterparts \
                and self.enrich_extra < ENRICH_COUNTERPART_LIMIT:
            self.enrich_extra += 1
            allowed = True
        if not allowed or self.enrich_tool is None:
            return ToolResult(ok=False, summary=ENRICH_REFUSED, error=ENRICH_REFUSED)
        return await self.enrich_tool.run(ip=ip)

    def _member_addresses(self) -> set[str]:
        out: set[str] = set()
        if self.cluster.entity.type == EntityType.IP and self.cluster.entity.value:
            out.add(str(self.cluster.entity.value))
        for ev in self.cluster.member_events:
            if ev.ip:
                out.add(str(ev.ip))
            src = ev.source if isinstance(ev.source, dict) else {}
            dest = src.get("destination")
            if isinstance(dest, dict) and isinstance(dest.get("ip"), str):
                out.add(dest["ip"])
            if isinstance(src.get("destination.ip"), str):
                out.add(src["destination.ip"])
        return out

    # -- the opening read (SPEC 5.3) ---------------------------------------- #
    def _opening_entities(self) -> tuple[list[tuple[str, str]], list[tuple[str, str]]]:
        """``(primary entities, secondary entities)``: the case's entity (or HUNT's lead
        entities) and, in case mode, the most frequent host and user that differ from it."""
        if self.options.opening == "entity_only":
            return [(str(k), str(v)) for k, v in self.options.opening_entities if v], []
        primary: list[tuple[str, str]] = []
        kind = _ENTITY_KINDS.get(self.cluster.entity.type.value)
        value = str(self.cluster.entity.value or "")
        if kind and value:
            primary.append((kind, value))
        secondary: list[tuple[str, str]] = []
        for attr in ("host", "user"):
            counts = Counter(str(getattr(ev, attr)) for ev in self.cluster.member_events if getattr(ev, attr))
            if not counts:
                continue
            top = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[0][0]
            if (kind, value.lower()) == (attr, top.lower()):
                continue
            secondary.append((attr, top))
        return primary, secondary

    def _can_search(self, source: _OpeningSource, kind: str) -> bool:
        """Whether a source holds a role field of ``kind`` (its cached field capabilities; a ring or
        a Demo simulator always can; an unknown cache is tried)."""
        target = source.target
        if target is not None and (target.mode == "buffer" or getattr(target, "simulated", False)):
            return True
        try:
            from ..connectors.elastic import cached_field_names
            from ..connectors.entity_fields import entity_fields_for
        except Exception:  # noqa: BLE001
            return True
        names = cached_field_names(source.source_id)
        if names is None:
            return True
        paths = {f.path for f in entity_fields_for(kind, prefs=self.prefs)}
        return any(p in names or f"{p}.keyword" in names for p in paths)

    async def opening_read(self) -> dict[str, Any] | None:
        """Code reads the case's entity before the first model step (5.3). Counts one tool call,
        takes at most half the read cap, writes its own ``TOOL_CALL`` row. ``None`` when off."""
        from .chat_tools.log_entity import InvestigateEntityTool
        from .chat_tools.logs import LogStatsTool

        if self.options.opening == "off":
            return None
        if self.budget is not None:
            self.budget.record_tool_call()
        sources = self.sources()
        budget_reads = max(1, self.cap // 2)
        entries: list[dict[str, Any]] = []
        not_read: list[dict[str, Any]] = [dict(n) for n in self.not_read]
        log_reads: list[dict[str, Any]] = []
        used = 0
        rule_grouped = self.cluster.group_by == EntityType.RULE and self.options.opening == "case"

        async def read(kind: str, value: str, source: _OpeningSource, *, primary: bool) -> None:
            nonlocal used
            forwarded: dict[str, Any] = {"value": value, "kind": kind, "time_from": self.window.time_from,
                                         "time_to": self.window.time_to, "top_n": 5}
            if not source.legacy and source.source_id:
                forwarded["source_id"] = source.source_id
            ref = self._new_ref()
            entity = {"kind": kind, "value": value}
            outcome, ms, timed_out = await self._run_chat_tool(
                InvestigateEntityTool(), forwarded, ref=ref, tool_name="investigate_entity", window=self.window,
                entity=entity, record_kind=None)
            used += 1
            reads = self._log_reads(ref, outcome, ms, timed_out)
            log_reads.extend(reads)
            self._record_read(ref, "investigate_entity", outcome, self.window, record_kind=None, entity=entity,
                              log_reads=reads)
            self.opening_refs.append(ref)
            entries.append(self._opening_entry(ref, entity, source, outcome, primary=primary))

        if rule_grouped and self.cluster.rule_values:
            rule = str(self.cluster.rule_values[0])
            for source in sources[:budget_reads]:
                forwarded = {"rule": rule, "group_by": ["host", "user"], "time_from": self.window.time_from,
                             "time_to": self.window.time_to, "top_n": 5}
                if not source.legacy and source.source_id:
                    forwarded["source_id"] = source.source_id
                ref = self._new_ref()
                outcome, ms, timed_out = await self._run_chat_tool(
                    LogStatsTool(), forwarded, ref=ref, tool_name="log_stats", window=self.window, entity=None,
                    record_kind=None)
                used += 1
                reads = self._log_reads(ref, outcome, ms, timed_out)
                log_reads.extend(reads)
                self._record_read(ref, "log_stats", outcome, self.window, record_kind=None, entity=None,
                                  log_reads=reads)
                self.opening_refs.append(ref)
                entries.append(self._opening_entry(ref, {"kind": "rule", "value": rule}, source, outcome,
                                                   primary=True))
            for source in sources[budget_reads:]:
                not_read.append({"source_id": source.source_id, "source": source.name, "entity_kind": "rule",
                                 "reason": OPENING_LIMIT})
        else:
            primary, secondary = self._opening_entities()
            searchable: dict[tuple[str, str], list[_OpeningSource]] = {}
            for kind, value in [*primary, *secondary]:
                ok: list[_OpeningSource] = []
                for source in sources:
                    if self._can_search(source, kind):
                        ok.append(source)
                    else:
                        not_read.append({"source_id": source.source_id, "source": source.name,
                                         "entity_kind": kind,
                                         "reason": f"Not read: this source has no field for {kind}"})
                searchable[(kind, value)] = ok
            done: dict[tuple[str, str], int] = {key: 0 for key in searchable}
            k = len(secondary)
            if self.options.opening == "entity_only":
                # Each lead entity is a primary entity in turn: its first source, then round robin.
                for entity in primary:
                    if used >= budget_reads and done:
                        break
                    if searchable[entity]:
                        await read(entity[0], entity[1], searchable[entity][0], primary=True)
                        done[entity] = 1
                progressed = True
                while used < budget_reads and progressed:
                    progressed = False
                    for entity in primary:
                        if used >= budget_reads:
                            break
                        if done[entity] < len(searchable[entity]):
                            await read(entity[0], entity[1], searchable[entity][done[entity]], primary=True)
                            done[entity] += 1
                            progressed = True
            else:
                for entity in primary:
                    for source in searchable[entity][:max(1, budget_reads - k)]:
                        await read(entity[0], entity[1], source, primary=True)
                        done[entity] += 1
                for entity in secondary:
                    if used < budget_reads and searchable[entity]:
                        await read(entity[0], entity[1], searchable[entity][0], primary=False)
                        done[entity] = 1
                progressed = True
                while used < budget_reads and progressed:
                    progressed = False
                    for entity in secondary:
                        if used >= budget_reads:
                            break
                        if done[entity] < len(searchable[entity]):
                            await read(entity[0], entity[1], searchable[entity][done[entity]], primary=False)
                            done[entity] += 1
                            progressed = True
            for entity, ok in searchable.items():
                for source in ok[done[entity]:]:
                    not_read.append({"source_id": source.source_id, "source": source.name,
                                     "entity_kind": entity[0], "reason": OPENING_LIMIT})
        if not sources and self.stack_note:
            not_read.append({"source": None, "reason": self.stack_note})
        observation: dict[str, Any] = {
            "opening_read": entries, "not_read": _group_not_read(not_read),
            "reads_used": self.reads_used, "reads_left": self.reads_left, "window": self.window.label,
        }
        if self.stack_note:
            observation["note"] = self.stack_note
        summary = (f"opening read: {len(entries)} read(s) over {len({e['source'] for e in entries})} source(s), "
                   f"{self.reads_used} of {self.cap} reads used")
        if self.audit is not None:
            await self.audit.record(
                action_type=ActionType.TOOL_CALL, surface=self.options.surface, actor=self.options.actor,
                actor_type=self.options.actor_type, case_id=self.case_id, tool_name=INVESTIGATOR_OPENING_TOOL,
                tool_input={"log_reads": log_reads[:MAX_LOG_READS_ENTRIES],
                            "window": self.window.as_dict(),
                            **({"on_behalf_of": self.options.on_behalf_of} if self.options.on_behalf_of else {})},
                tool_output_summary=summary, outcome="success",
            )
        return observation

    def _opening_entry(self, ref: str, entity: dict[str, str], source: _OpeningSource, outcome: Any, *,
                       primary: bool) -> dict[str, Any]:
        from .chat_protocol import shrink_observation

        chat = getattr(outcome, "observation", None) or {}
        entry: dict[str, Any] = {"read": ref, "entity": entity, "source": source.name}
        if not getattr(outcome, "ok", False):
            entry["status"] = getattr(outcome, "status", "error")
            entry["note"] = str(getattr(outcome, "error", "") or "")[:200]
        else:
            total = chat.get("total") if isinstance(chat, dict) else None
            entry.update({
                "total": total, "total_is_lower_bound": chat.get("total_is_lower_bound"),
                "record_kinds": chat.get("record_kinds"), "matched_as": chat.get("matched_as"),
                "top": chat.get("top"), "first_seen": chat.get("first_seen"), "last_seen": chat.get("last_seen"),
                "samples": self._samples(ref, chat),
            })
            related = chat.get("related_cases")
            if isinstance(related, dict) and related.get("available") is not False:
                entry["related_cases"] = self._related_without_current(related, chat.get("entity"))
            if total == 0 and not chat.get("total_is_lower_bound"):
                if primary and source.source_id == self.origin and self.options.opening == "case":
                    entry["note"] = AGED_OUT
                    if source.source_id:
                        self.aged_out.add(str(source.source_id))
                else:
                    entry["note"] = f"no events found in {self.window.label} on {source.name}"
            self._model_result(chat)  # notes the counterparts for the enrichment opt-in
        shrunk, _ = shrink_observation(entry, OPENING_READ_CHARS)
        return shrunk

    # -- tools (SPEC 4.10 table) -------------------------------------------- #
    def tools(self, enrich: Tool | None = None) -> list[Tool]:
        """The v2 investigator tools (``ToolTier.SAFE``, read-only). ``enrich`` is the pipeline's
        ``EnrichTool``, wrapped behind the egress allowlist; ``rag_retrieve`` is the caller's."""
        if enrich is not None:
            self.enrich_tool = enrich
        out: list[Tool] = [_AdapterTool(self, name) for name in (
            "investigate_entity", "log_stats", "search_logs", "log_fields", "surrounding_events", "es_query")]
        if self.enrich_tool is not None:
            out.append(_AdapterTool(self, "enrich"))
        return out

    def log_access_block(self) -> dict[str, Any]:
        """The ``log_access`` block of the investigator's ``CONTEXT`` row (5.2 step 3)."""
        return {
            "mode": "v2", "cap": self.cap, "window": self.window.as_dict(),
            "sources": [{"id": s.source_id, "name": s.name} for s in self.sources()],
            "not_read": [dict(n) for n in self.not_read] + ([{"source": None, "reason": self.stack_note}]
                                                            if self.stack_note else []),
            "max_window": self.options.max_window, "opening": self.options.opening,
            "read_class": self.options.read_class,
            **({"on_behalf_of": self.options.on_behalf_of} if self.options.on_behalf_of else {}),
        }

    def prompt_values(self) -> Any:
        from .prompts import LogAccessPrompt

        return LogAccessPrompt(
            cap=self.cap, max_window_words=SPAN_WORDS.get(self.options.max_window, "30 days"),
            window_label=f"{self.window.time_from} to {self.window.time_to} UTC",
            sources=len(self.sources()),
        )

    # -- grounding (SPEC 5.7, LOGS-D30) ------------------------------------- #
    def ground(self, verdict: VerdictResult, cluster: Cluster | None = None) -> VerdictResult:
        """Keep only citations the run can stand behind and fill the evidence references from them.
        Also applies the fail-safe (LOGS-D30): a verdict whose cited evidence did not hold up goes
        to a person. Never touches ``decide()`` (#3)."""
        kept_total = 0
        dropped_total = 0
        ref_hits: Counter[str] = Counter()
        first_read_of_item: list[str | None] = []
        items: list[EvidenceItem] = []
        for item in verdict.evidence:
            event_ids: list[str] = []
            refs: list[EvidenceEventRef] = []
            read_refs: list[str] = []
            cited_reads: list[str] = []
            for raw in item.event_ids or []:
                value = str(raw).strip()
                member = self._members.get(value)
                match = _REF_RE.match(value)
                if member is not None or (value in self.grounded_ids and not match):
                    native = str(member.id) if member is not None else value
                    if native not in event_ids:
                        event_ids.append(native)
                    refs.append(EvidenceEventRef(
                        source_id=str((member.source_id if member is not None else None) or self.origin
                                      or self._legacy_id() or "primary")[:128],
                        index=str(member.index if member is not None else "")[:256], id=native[:512],
                        cited="member"))
                    kept_total += 1
                elif match and match.group(2) and value in self.read_refs.get(f"R{match.group(1)}",
                                                                              ReadRecord("", "", None)).samples:
                    read_id = f"R{match.group(1)}"
                    sample = self.read_refs[read_id].samples[value]
                    if sample["id"] not in event_ids:
                        event_ids.append(sample["id"])
                    refs.append(EvidenceEventRef(source_id=str(sample["source_id"] or self.origin or "primary"),
                                                 index=str(sample.get("index") or ""), id=sample["id"],
                                                 cited="sample", read_ref=value))
                    cited_reads.append(read_id)
                    ref_hits[read_id] += 1
                    kept_total += 1
                elif match and not match.group(2) and value in self.read_refs:
                    if value not in read_refs:
                        read_refs.append(value)
                    record = self.read_refs[value]
                    seen = {s["id"] for s in record.samples.values()}
                    added = 0
                    # The read's rows are newest first: the newest rows the model was not shown.
                    for row in record.rows:
                        if added >= CITED_READ_ROWS:
                            break
                        if row["id"] in seen:
                            continue
                        refs.append(EvidenceEventRef(source_id=row["source_id"], index=row.get("index") or "",
                                                     id=row["id"], cited="read", read_ref=value))
                        added += 1
                    cited_reads.append(value)
                    ref_hits[value] += max(1, added)
                    kept_total += 1
                else:
                    dropped_total += 1
            queries = self._queries(cited_reads, refs)
            first_read_of_item.append(cited_reads[0] if cited_reads else None)
            legacy_query = None
            if cited_reads:
                rendering = self._origin_rendering(cited_reads[0])
                legacy_query = rendering if rendering is not None else None
            items.append(EvidenceItem(summary=item.summary, event_ids=event_ids, query=legacy_query,
                                      event_refs=[r.model_dump() for r in refs],
                                      queries=[q.model_dump() for q in queries], read_refs=read_refs))
        self.ungrounded = dropped_total
        reproduce = None
        if ref_hits:
            order = {ref: int(ref[1:]) for ref in ref_hits}
            for ref, _hits in sorted(ref_hits.items(), key=lambda kv: (-kv[1], order[kv[0]])):
                rendering = self._origin_rendering(ref)
                if rendering is not None:
                    reproduce = rendering
                    break
        if reproduce is None:
            from .common import entity_kql

            reproduce = entity_kql(cluster or self.cluster, self.prefs)
        out = verdict.model_copy(update={"evidence": items, "reproduce_query": reproduce})
        self.fail_safe = None
        if (dropped_total >= 1 and (kept_total == 0 or dropped_total >= kept_total)
                and out.verdict != Verdict.NEEDS_HUMAN):
            self.fail_safe = {"model_verdict": out.verdict.value, "model_confidence": out.confidence,
                              "kept": kept_total, "dropped": dropped_total}
            out = out.model_copy(update={"verdict": Verdict.NEEDS_HUMAN, "confidence": 0.0,
                                         "recommended_action": FAIL_SAFE_ACTION})
        self.kept = kept_total
        return out

    def _origin_rendering(self, ref: str) -> str | None:
        record = self.read_refs.get(ref)
        if record is None:
            return None
        origin = self.origin or self._legacy_id()
        held = record.renderings.get(str(origin)) if origin else None
        if held is None and len(record.renderings) == 1 and not self.targets:
            held = next(iter(record.renderings.values()))
        # The reproduce query (and an item's legacy query) is KQL; a source that speaks another
        # language (a Demo simulator's request body, a ring) leaves it to the next cited read or
        # the entity KQL, as the original access does.
        if held is None or len(held[0]) >= EVIDENCE_QUERY_CHARS or str(held[1]).lower() not in ("kql", "kuery"):
            return None
        return held[0]

    def _queries(self, cited_reads: list[str], refs: list[EvidenceEventRef]) -> list[EvidenceQuery]:
        out: list[EvidenceQuery] = []
        seen: set[tuple[str, str]] = set()
        for ref in dict.fromkeys(cited_reads):
            record = self.read_refs.get(ref)
            if record is None:
                continue
            sources = [r.source_id for r in refs if r.read_ref and r.read_ref.split(".")[0] == ref]
            for sid in dict.fromkeys(sources):
                held = record.renderings.get(sid)
                if held is None or (ref, sid) in seen:
                    continue
                query, language = held
                if language != "ring" and len(query) >= EVIDENCE_QUERY_CHARS:
                    continue
                seen.add((ref, sid))
                lang = "ring" if language == "ring" else ("kql" if language in ("kql", "kuery") else "other")
                out.append(EvidenceQuery(source_id=sid[:128], source_name=record.source_names.get(sid, sid)[:120],
                                         language=lang, query=(RING_QUERY_TEXT if lang == "ring" else query)[:4000],
                                         grammar=_grammar_text(record.where)))
                if len(out) >= 4:
                    return out
        return out


class _AdapterTool(Tool):
    """One v2 investigator tool (``ToolTier.SAFE``): a thin MCP-shaped face over the run."""

    tier = ToolTier.SAFE

    _DESCRIPTIONS: dict[str, str] = {
        "investigate_entity": ("Every event holding a value in any role field on your log sources: totals, "
                               "first and last seen, matched as, counterparts, timeline, record kinds, at most "
                               "five sample events (each with a ref)."),
        "log_stats": "Exact counts and top values over your log sources, grouped by up to three fields.",
        "search_logs": "Matching log events: the count, top values and at most five sample events with refs.",
        "log_fields": "The field names a log source holds (with types), to pick fields for other reads.",
        "surrounding_events": ("The events on the same source and host around one event you were shown (a member "
                               "event id or a sample ref such as R2.3), minutes either side."),
        "es_query": ("Read events you have already seen by id: member event ids or sample refs such as R2.3 "
                     "(1 to 20)."),
        "enrich": ("Look up the reputation of the case's own address or its members' source and destination "
                   "addresses."),
    }

    def __init__(self, run: LogAccessRun, name: str) -> None:
        self._run = run
        self.name = name
        self.description = self._DESCRIPTIONS[name]
        self.input_schema = _schema(name)

    async def run(self, **kwargs: Any) -> ToolResult:
        run = self._run
        if self.name in ("investigate_entity", "log_stats", "search_logs", "log_fields"):
            return await run.run_log_tool(self.name, kwargs)
        if self.name == "surrounding_events":
            return await run.surrounding_events(kwargs)
        if self.name == "es_query":
            return await run.es_query(kwargs)
        return await run.enrich(kwargs)


_WIDEN_SCHEMA = {
    "widen": {"type": "string", "enum": ["24h", "7d", "30d"]},
    "widen_reason": {"type": "string", "enum": list(WIDEN_REASONS)},
    "widen_note": {"type": "string", "maxLength": 200},
}
_KIND_SCHEMA = {"type": "string", "enum": ["alert", "event", "undeclared"]}
#: The shared filters' schemas; a filter added to :data:`ADAPTER_PASSTHROUGH_KEYS` without an
#: entry here (HUNT's ``where``, a grammar text the chat tool checks) is a bounded string.
_FILTER_SCHEMAS: dict[str, dict[str, Any]] = {
    "entity": {"type": "string"}, "entity_kind": {"type": "string"}, "entity_role": {"type": "string"},
    "ip": {"type": "string"}, "user": {"type": "string"}, "host": {"type": "string"},
    "rule": {"type": "string"}, "severity_gte": {"type": "number"}, "contains": {"type": "string"},
    "record_kind": _KIND_SCHEMA,
}
_OTHER_FILTER_SCHEMA = {"type": "string", "maxLength": 2048}


def _schema(name: str) -> dict[str, Any]:
    filters = {key: dict(_FILTER_SCHEMAS.get(key, _OTHER_FILTER_SCHEMA)) for key in filter_keys()}
    props: dict[str, Any]
    if name == "investigate_entity":
        props = {"value": {"type": "string", "maxLength": 2048},
                 "kind": {"type": "string", "enum": ["ip", "user", "host", "domain", "hash", "url"]},
                 "role": {"type": "string", "enum": ["any", "source", "destination"]},
                 "record_kind": _KIND_SCHEMA, "source_id": {"type": "string"},
                 "top_n": {"type": "integer", "minimum": 1, "maximum": 10}, **_WIDEN_SCHEMA}
    elif name == "log_stats":
        props = {**filters, "group_by": {"type": "array", "items": {"type": "string"}, "maxItems": 3},
                 "top_n": {"type": "integer", "minimum": 1, "maximum": 20}, "interval": {"type": "string"},
                 "source_id": {"type": "string"}, **_WIDEN_SCHEMA}
    elif name == "search_logs":
        props = {**filters, "size": {"type": "integer", "minimum": 1, "maximum": 50},
                 "source_id": {"type": "string"}, **_WIDEN_SCHEMA}
    elif name == "log_fields":
        props = {"source_id": {"type": "string"}, "contains": {"type": "string", "maxLength": 64},
                 "exists": {"type": "boolean"}, "limit": {"type": "integer", "minimum": 1, "maximum": 200},
                 **_WIDEN_SCHEMA}
    elif name == "surrounding_events":
        props = {"ref": {"type": "string"}, "minutes": {"type": "integer", "minimum": 1, "maximum": 30}}
    elif name == "es_query":
        props = {"ids": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": 20},
                 "source_id": {"type": "string"}}
    else:
        props = {"ip": {"type": "string"}}
    return {"type": "object", "properties": props, "additionalProperties": False}


# --------------------------------------------------------------------------- #
# Building a run
# --------------------------------------------------------------------------- #
async def build_log_access_run(factory: LogToolContextFactory, cluster: Cluster, prefs: Preferences, *,
                               case_id: str | None, audit: Any, options: LogAccessOptions,
                               budget: Any) -> LogAccessRun:
    """Build one investigation's :class:`LogAccessRun` (no read is made here: the opening read
    runs inside ``Investigator.investigate``, after the router forwarded, 5.1)."""
    ctx = await factory(cluster, prefs, case_id=case_id, origin_source_id=cluster.source_id, options=options)
    current = None
    cases = getattr(ctx, "cases", None)
    if case_id and cases is not None:
        try:
            current = await cases.get(case_id)
        except Exception:  # noqa: BLE001 - related-case filtering degrades to "none stored"
            current = None
    return LogAccessRun(ctx=ctx, cluster=cluster, prefs=prefs, case_id=case_id, audit=audit, options=options,
                        budget=budget, current_case=current)


# --------------------------------------------------------------------------- #
# v1: es_query audited before the send (LOGS-D4)
# --------------------------------------------------------------------------- #
async def run_v1_es_query(tool: Any, tool_input: Mapping[str, Any], *, audit: Any, surface: str,
                          case_id: str | None, read_id: str, read_class: str = READ_CLASS_INVESTIGATION,
                          budget: Any = None, prefs: Any = None) -> ToolResult:
    """One v1 ``es_query`` call (LOGS-D4): inside one ``read_scope`` on its source under the
    ``investigation`` read class, with one durable pre-send ``ES_QUERY`` row (``read_id`` ``R<n>``)
    written by the callback before the request leaves; a source that cannot announce gets the same
    row written here before the call. The outcome goes on the ``TOOL_CALL`` row the investigator
    writes (``tool_input.log_reads``), through ``ToolResult.meta``."""
    from ..engine.log_rows import is_simulator

    source = getattr(tool, "_source", None)
    sid = getattr(source, "connector_id", None)
    name = str((getattr(source, "config", None) or {}).get("display_name") or sid or "Primary source")
    time_from = str(tool_input.get("time_from") or "now-24h")
    time_to = str(tool_input.get("time_to") or "now")
    label = "last 24 hours" if (time_from, time_to) == ("now-24h", "now") else f"{time_from} to {time_to}"
    row_input: dict[str, Any] = {"read_id": read_id, "status": PRE_SEND_STATUS, "read_class": read_class,
                                 "window_from": time_from[:40], "window_to": time_to[:40], "window_label": label}

    async def write(query: str | None, extra: Mapping[str, Any] | None = None) -> None:
        writer = getattr(audit, "record_strict", None) or audit.record
        await writer(action_type=ActionType.ES_QUERY, surface=surface, actor="investigator", actor_type="agent",
                     case_id=case_id, source_id=str(sid) if sid else None, query_text=query,
                     tool_name="es_query", tool_input={**row_input, **(extra or {})}, outcome="unknown",
                     result_summary=f"investigator read {read_id} sent to {name}")

    async def callback(source_id: Any, record: dict[str, Any], query: str | None, language: str) -> None:
        try:
            if query and len(query) >= EVIDENCE_QUERY_CHARS:
                await write(None, {"query_too_long": True})
            else:
                await write(query or None)
        except Exception as exc:  # noqa: BLE001 - nothing is sent without its row
            record["status"] = "audit_failed"
            raise AuditWriteFailed(AuditWriteFailed.sentence) from exc
        record["read_id"] = read_id

    entry: dict[str, Any] = {"read_id": read_id, "source_id": sid, "status": "ok", "reason": "", "hits": None,
                             "exact": False, "ms": 0, "record_kinds": None}
    started = time.monotonic()
    announces = bool(getattr(source, "announces_sends", False))
    record: dict[str, Any] = {"source_id": sid, "source_name": name}
    deadline = None
    if budget is not None and budget.remaining() is not None:
        deadline = time.monotonic() + max(0.0, float(budget.remaining()) - 9.0)
    try:
        with read_class_scope(read_class, deadline=deadline), before_send_scope(callback):
            async with read_scope(sid, record=record, metered=(not is_simulator(source)
                                                               and getattr(source, "metered_reads", True))):
                if not announces:
                    try:
                        await write(None, {"model_input": {k: tool_input[k] for k in list(tool_input)[:12]}})
                    except Exception as exc:  # noqa: BLE001
                        raise AuditWriteFailed(AuditWriteFailed.sentence) from exc
                    record["_announced"] = True
                tr = await tool.run(**dict(tool_input))
    except SourceBusy:
        entry.update(status="busy", reason="Not read: the source is busy.", ms=int((time.monotonic() - started) * 1000))
        return ToolResult(ok=False, summary="Not read: the source is busy.", error="Not read: the source is busy.",
                          meta={"log_reads": [entry]})
    except AuditWriteFailed:
        entry.update(status="audit_failed", reason=AuditWriteFailed.sentence)
        return ToolResult(ok=False, summary=AuditWriteFailed.sentence, error=AuditWriteFailed.sentence,
                          meta={"log_reads": [entry]})
    entry["ms"] = int((time.monotonic() - started) * 1000)
    if record.get("status") == "audit_failed" or (not tr.ok and tr.error == AuditWriteFailed.sentence):
        entry.update(status="audit_failed", reason=AuditWriteFailed.sentence)
    elif not tr.ok:
        entry.update(status="error", reason=str(tr.error or tr.summary or "")[:300])
    else:
        data = tr.data if isinstance(tr.data, dict) else {}
        total = data.get("total")
        entry["hits"] = int(total) if isinstance(total, int) and not isinstance(total, bool) else None
        entry["exact"] = entry["hits"] is not None
        kinds = Counter(str(r.get("record_kind") or "undeclared") for r in data.get("hits") or [] if isinstance(r, dict))
        entry["record_kinds"] = dict(kinds) if kinds else None
    meta = dict(tr.meta or {})
    meta["log_reads"] = [entry]
    tr.meta = meta
    return tr


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def _kind_filter(value: Any) -> str | None:
    from ..engine.record_kind import normalise_kind_filter

    try:
        return normalise_kind_filter(value)
    except Exception:  # noqa: BLE001
        return None


#: ``EvidenceQuery.grammar``'s bound: a longer grammar text is left out, never cut.
_GRAMMAR_CHARS = 2000


def _grammar_text(where: str | None) -> str | None:
    """``EvidenceQuery.grammar`` of a read (SPEC 5.7): HUNT-05's canonical grammar text of the
    read's ``where`` input (``engine.hunt_grammar.grammar_text``) when that module is present and
    the read had one, else null. A text the module cannot render, or one over the field's bound,
    is left out (a cut grammar would be invalid)."""
    if not where:
        return None
    try:
        from ..engine import hunt_grammar  # type: ignore[attr-defined]
    except ImportError:
        return None
    try:
        rendered = hunt_grammar.grammar_text(where)
    except Exception:  # noqa: BLE001 - the evidence keeps its query; the grammar is an extra
        return None
    if not isinstance(rendered, str) or not rendered.strip() or len(rendered) > _GRAMMAR_CHARS:
        return None
    return rendered


def _inferred_kind(value: Any) -> str:
    from ..connectors.entity_fields import infer_kind

    try:
        return str(infer_kind(str(value or "")) or "")
    except Exception:  # noqa: BLE001
        return ""


def _ts_ms(value: Any) -> int | None:
    if not value:
        return None
    try:
        moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return int(moment.timestamp() * 1000)


def _group_not_read(entries: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Sources not read, grouped by reason and entity kind (a compact list for the model)."""
    groups: dict[tuple[str, str], list[str]] = {}
    for entry in entries:
        key = (str(entry.get("reason") or ""), str(entry.get("entity_kind") or ""))
        name = entry.get("source")
        groups.setdefault(key, [])
        if name and str(name) not in groups[key]:
            groups[key].append(str(name))
    out: list[dict[str, Any]] = []
    for (reason, kind), names in groups.items():
        item: dict[str, Any] = {"reason": reason, "sources": names[:20]}
        if kind:
            item["entity_kind"] = kind
        out.append(item)
    return out


def estimate_tokens(messages: Sequence[Mapping[str, Any]]) -> int:
    """``ceil(len(json.dumps(messages)) / 4)``: the estimator the mock and the ledger use for a
    missing count (the digest rule's measure, 5.2 step 5)."""
    return int(math.ceil(len(json.dumps(list(messages), default=str)) / 4))


def digest_needed(messages: Sequence[Mapping[str, Any]], *, tokens_used: int, max_tokens: int) -> bool:
    """The digest rule (5.2 step 5): the estimated prompt is over
    :data:`~app.constants.PROMPT_DIGEST_TOKENS` or over 60% of the tokens left."""
    estimate = estimate_tokens(messages)
    return estimate > PROMPT_DIGEST_TOKENS or estimate > 0.6 * max(0, int(max_tokens) - int(tokens_used))


__all__ = [
    "ADAPTER_PASSTHROUGH_KEYS", "LogAccessOptions", "LogAccessRun", "LogToolContextFactory", "ReadRecord",
    "ReadWindow", "build_log_access_run", "case_window", "demo_log_tool_context_factory", "digest_needed",
    "estimate_tokens", "filter_keys", "options_for", "query_source_log_tool_context_factory", "run_v1_es_query",
    "tenant_log_tool_context_factory", "tool_keys", "widened_window",
]

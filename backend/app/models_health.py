"""Wire models of the Health page in Settings (Round 20 HEALTH, health SPEC 4.2 and 5.7).

Kept apart from ``app.models`` (as ``models_sources`` is), so the shared contract file
does not grow. Plain output models: there is no request body. Times are ISO 8601 UTC
strings, byte counts are integers, and ``None`` always means "not measured" or
"withheld", paired with an entry in ``summary.unknowns`` or ``restricted``, never with
a zero. Every closed vocabulary is a ``Literal`` so it reaches the OpenAPI contract and
the Console pins (``webui/src/lib/types-health.pins.ts``).

The support summary (:class:`HealthSupportSummary`) is a separate model with ids, enums,
numbers, versions and timestamps only. Every string field and every dictionary key of it
declares a :class:`SupportPattern` (a pattern or a closed set), and a unit test fails at
import for any that does not (HEALTH-D11). ``engine.health_assess.support_summary`` walks
the built summary against those declarations and replaces what does not match.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Annotated, Literal, get_args

from pydantic import BaseModel, Field

from .constants import JobKind, SourceType

# --------------------------------------------------------------------------- #
# Vocabularies
# --------------------------------------------------------------------------- #
HealthVerdict = Literal["healthy", "degraded", "unhealthy"]
HealthSeverity = Literal["unhealthy", "degraded", "note"]
HealthSectionId = Literal[
    "application", "store", "sources", "ai", "background", "realtime", "caches", "audit",
]
HealthSectionStateWord = Literal["ok", "attention", "failed", "not_measured", "hidden"]
HealthScope = Literal["process", "shared"]
HealthSinceBasis = Literal["data", "observed"]
HealthRestriction = Literal[
    "source_rows", "providers", "budget", "spend", "investigations", "workers", "audit",
    "runtime_versions",
]
#: The 46 checks of health SPEC 4.8.2 (Round 21 FIX-D13 appends ``steps_skipped``), in
#: catalogue order.
HealthCheckId = Literal[
    "store_unreachable", "schema_migration_failed", "audit_failing", "collection_stopped",
    "memory_critical", "disk_critical", "loop_stalled", "store_in_memory", "store_slow",
    "ai_not_ready", "provider_unauthenticated", "provider_quota", "provider_unavailable",
    "model_errors_high", "knowledge_empty", "knowledge_refused", "sources_failing",
    "sources_silent", "receivers_retrying", "worker_failing", "budget_reached",
    "cache_unreachable", "memory_high", "disk_low", "loop_lagging", "files_high",
    "jobs_unreadable", "live_updates_full", "api_errors_high", "notifications_failing",
    "demo_on", "kill_switch_on", "polling_off", "setup_incomplete", "background_off",
    "cache_memory_only", "budget_warning", "events_share_reached", "chat_busy",
    "live_updates_dropped", "investigations_waiting", "jobs_failed", "build_unstamped",
    "breaker_open", "source_reads_refused", "steps_skipped",
]
#: The closed link targets of health SPEC 4.8.1 (``HEALTH_LINKS``).
HealthLink = Literal[
    "#/settings?s=health&a=health-application",
    "#/settings?s=health&a=health-store",
    "#/settings?s=health&a=health-sources",
    "#/settings?s=health&a=health-ai",
    "#/settings?s=health&a=health-background",
    "#/settings?s=health&a=health-realtime",
    "#/settings?s=health&a=health-caches",
    "#/settings?s=health&a=health-audit",
    "#/sources",
    "#/batchjobs",
    "#/audit",
    "#/effectiveness",
    "#/case_manager",
    "#/tuning",
    "#/baseline",
    "#/campaigns",
    "#/hunts",
    "#/models",
    "#/cost",
    "#/settings?s=keys",
    "#/settings?s=advanced",
    "#/settings?s=general",
    "#/settings?s=storage",
    "#/settings?s=notifications",
]
HealthUnknownId = Literal[
    "process.memory", "process.memory_limit", "process.cpu", "process.open_files",
    "process.data_volume", "event_loop", "api.requests", "store.probe", "store.sizes",
    "sources.read", "sources.rows", "sources.read_limiter", "ai.readiness", "ai.providers",
    "ai.budget", "background.workers", "background.jobs", "background.notifications",
    "caches.ping", "history",
]
HealthArg = int | float | str | bool | None


# --------------------------------------------------------------------------- #
# Summary
# --------------------------------------------------------------------------- #
class HealthCheck(BaseModel):
    """One check that holds. ``title`` and ``detail`` are server sentences (times as
    "09:31 UTC") for API clients and the Help Center tests; the Console builds its own
    from ``id`` and ``args`` in the viewer's zone (HEALTH-D26)."""

    id: HealthCheckId
    #: ``id``, or ``worker_failing:<worker id>`` (one check per failing worker).
    key: str
    severity: HealthSeverity
    section: HealthSectionId
    #: Typed per id (``engine.health_assess.CHECK_ARGS``); ``{}`` when withheld.
    args: dict[str, HealthArg] = Field(default_factory=dict)
    #: The viewer lacks the check's grant (HEALTH-D9).
    withheld: bool = False
    title: str
    detail: str
    since: str | None = None
    since_basis: HealthSinceBasis | None = None
    link: HealthLink | None = None


class HealthUnknown(BaseModel):
    id: HealthUnknownId
    section: HealthSectionId
    #: A code-built sentence from a closed table, never exception text.
    reason: str
    #: At least one check of the section could not be evaluated.
    blocks_checks: bool = False


class HealthSectionState(BaseModel):
    id: HealthSectionId
    #: failed > attention > not_measured > ok; hidden when withheld.
    state: HealthSectionStateWord


class HealthSummary(BaseModel):
    verdict: HealthVerdict
    sentence: str
    #: Always eight, in ``HealthSectionId`` order.
    sections: list[HealthSectionState]
    #: Unhealthy, then degraded, then note; catalogue order within a severity.
    checks: list[HealthCheck]
    unknowns: list[HealthUnknown]
    #: 12 lowercase hex, drawn once per process (HEALTH-D13).
    instance: str
    started_at: str
    generated_at: str


# --------------------------------------------------------------------------- #
# Application
# --------------------------------------------------------------------------- #
class ProcessMemory(BaseModel):
    rss_bytes: int | None = None
    peak_rss_bytes: int | None = None
    limit_bytes: int | None = None
    limit_source: Literal["cgroup_v2", "cgroup_v1", "none"] = "none"
    #: Resident memory over the limit, 0 to 1.
    used_fraction: float | None = None
    #: ``memory.current`` (v1 ``memory.usage_in_bytes``); includes the file cache.
    cgroup_usage_bytes: int | None = None


class ProcessCpu(BaseModel):
    #: Process processor time over the last minute, percent of ONE core.
    percent_1m: float | None = None
    #: The cgroup quota over its period, else the cores this process may run on.
    cores: float | None = None
    #: ``percent_1m / 100 / cores``: the share of what it may use.
    capacity_fraction: float | None = None


class EventLoopReading(BaseModel):
    available: bool = False
    p99_ms: float | None = None
    worst_ms: float | None = None
    samples: int = 0
    window_seconds: float = 60.0
    reason: str = ""


class DiskReading(BaseModel):
    total_bytes: int
    free_bytes: int
    free_fraction: float


class ApiReading(BaseModel):
    #: 15, or fewer when the process is younger.
    window_minutes: int = 15
    #: HTTP requests answered (live updates, the chat stream's latency and the health
    #: routes excluded as health SPEC 4.10 item 8 says).
    requests: int = 0
    server_errors: int = 0
    client_errors: int = 0
    per_minute: float = 0.0
    #: ``None`` with no requests.
    server_error_fraction: float | None = None
    #: Upper bound of the histogram bin ("about").
    latency_p50_ms: int | None = None
    latency_p95_ms: int | None = None


class ApplicationBlock(BaseModel):
    scope: HealthScope = "process"
    version: str
    release_channel: Literal["stable", "testing"]
    #: As ``/api/health/build-info`` ("unknown" when unstamped).
    commit_sha: str
    build_time: str
    provenance_complete: bool
    started_at: str
    uptime_seconds: int
    #: HEALTH-D31: whether this process started its background work.
    background_started: bool
    #: ``None`` without ``settings:manage``.
    python_version: str | None = None
    python_implementation: str | None = None
    #: ``f"{platform.system()} {platform.machine()}"``; never the host name.
    platform: str
    #: Installed versions of a fixed list; ``{}`` without ``settings:manage``.
    libraries: dict[str, str] = Field(default_factory=dict)
    memory: ProcessMemory
    cpu: ProcessCpu
    event_loop: EventLoopReading
    api: ApiReading
    threads: int
    asyncio_tasks: int
    open_files: int | None = None
    open_files_limit: int | None = None
    data_volume: DiskReading | None = None


# --------------------------------------------------------------------------- #
# State store
# --------------------------------------------------------------------------- #
class SchemaMigrationReading(BaseModel):
    state: Literal["ok", "failed", "not_applicable"] = "not_applicable"
    failed: bool = False
    #: SQL statements, as ``GET /api/diagnostics/health`` gives them.
    remediation: str = ""


class StoreSizes(BaseModel):
    cases: int | None = None
    audit_rows: int | None = None
    usage_rows: int | None = None
    kv_documents: int | None = None
    #: SQL ``rag_chunks``; ``None`` on Elasticsearch.
    knowledge_chunks: int | None = None
    #: True on PostgreSQL (planner estimates).
    approximate: bool = False
    database_bytes: int | None = None
    read_at: str


class StoreBlock(BaseModel):
    scope: HealthScope = "shared"
    backend: Literal["postgres", "sqlite", "elasticsearch"]
    #: The class name the public ``/api/health`` already shows.
    store_type: str
    #: False for the in-memory client.
    persistent: bool
    #: HEALTH-D33: what the top bar pill reads, over this page's read probe.
    top_bar: Literal["healthy", "degraded", "in_memory", "unreachable"]
    reachable: bool | None = None
    #: The last probe.
    latency_ms: float | None = None
    latency_p95_ms_5m: float | None = None
    #: Probes at or over 1,000 ms among the last 10.
    slow_probes: int = 0
    #: Probes recorded among the last 10.
    probes: int = 0
    last_probe_at: str | None = None
    last_ok_at: str | None = None
    schema_migration: SchemaMigrationReading = Field(default_factory=SchemaMigrationReading)
    sizes: StoreSizes | None = None


# --------------------------------------------------------------------------- #
# Log sources and collection
# --------------------------------------------------------------------------- #
class ReadClassCounts(BaseModel):
    granted: int = 0
    waited: int = 0
    refused: int = 0


class SourceRow(BaseModel):
    source_id: str
    name: str
    source_type: str
    kind: Literal["pull", "push", "unknown"]
    enabled: bool
    state: Literal[
        "collecting", "waiting", "failing", "silent", "off", "paused",
        "receiving", "not_started", "retrying", "stopped",
    ]
    #: ``status_reason`` (a code-built sentence), else ``None``.
    reason: str | None = None
    #: The closed vocabulary of ``engine.source_test.CLASSIFIER_SENTENCES``.
    poll_error_kind: str | None = None
    last_poll_at: str | None = None
    last_event_at: str | None = None
    #: Now minus the newest event seen.
    lag_seconds: int | None = None
    events_per_min: float = 0.0
    receiver_restarts: int | None = None
    #: From LOGS' ``read_limiter`` (HEALTH-D32); ``None`` when not metered.
    reads_granted_1h: int | None = None
    reads_waited_1h: int | None = None
    reads_refused_1h: int | None = None
    #: Keys: ``chat``, ``investigation``, ``review``.
    reads_by_class: dict[str, ReadClassCounts] | None = None


class CollectionReading(BaseModel):
    running: bool
    paused_reason: Literal[
        "kill_switch", "setup_incomplete", "demo", "polling_off", "background_off",
    ] | None = None
    #: Enabled pull sources.
    pull_sources: int = 0
    interval_seconds: int = 30
    #: The newest last tick across pull pollers.
    last_pass_at: str | None = None


class SourcesBlock(BaseModel):
    scope: HealthScope = "shared"
    total: int = 0
    enabled: int = 0
    failing: int = 0
    silent: int = 0
    retrying: int = 0
    #: Sources with a refused read in the last hour; ``None`` when not metered.
    reads_refused_sources_1h: int | None = None
    events_per_min: float = 0.0
    events_24h: int = 0
    worst_last_event_seconds: int | None = None
    collection: CollectionReading
    #: ``None`` without ``sources:read``; at most 50, failing first.
    rows: list[SourceRow] | None = None
    rows_total: int = 0


# --------------------------------------------------------------------------- #
# AI and models
# --------------------------------------------------------------------------- #
class ProviderRow(BaseModel):
    provider: str
    #: ``completion`` or ``embedding``.
    channel: str
    #: ok | unauthenticated | quota_exhausted | unavailable | unsupported
    state: str
    consecutive_failures: int = 0
    last_failure_class: str = ""
    last_success_at: str | None = None
    last_failure_at: str | None = None


class RoleCalls(BaseModel):
    role: str
    calls: int = 0
    errors: int = 0


class CallStats(BaseModel):
    scope: HealthScope = "process"
    #: 60, or fewer when the process is younger.
    window_minutes: int = 60
    calls: int = 0
    #: Outcome ``error``.
    errors: int = 0
    #: Outcome ``capped``.
    capped: int = 0
    #: ``errors / calls``; ``None`` with no calls.
    error_rate: float | None = None
    #: Upper bound of the histogram bin (approximate).
    latency_p50_ms: int | None = None
    latency_p95_ms: int | None = None
    #: At most 12, by calls descending.
    by_role: list[RoleCalls] = Field(default_factory=list)


class SpendFigures(BaseModel):
    """Needs ``models:read`` and ``cost:view``."""

    today_usd: float | None = None
    daily_fraction: float | None = None
    daily_band: Literal["ok", "warn", "over"] | None = None
    month_usd: float | None = None
    #: ``excluded_today`` (chat is outside the budget).
    chat_today_usd: float | None = None


class BudgetReading(BaseModel):
    """Needs ``models:read``."""

    scope: HealthScope = "shared"
    budget_enabled: bool = False
    on_exceed: str = "block"
    daily_cap_usd: float | None = None
    monthly_cap_usd: float | None = None
    events_share: float | None = None
    events_share_reached: bool = False
    events_share_reached_at: str | None = None
    #: ``None`` without ``cost:view``.
    spend: SpendFigures | None = None


class AiBlock(BaseModel):
    runtime_ready: bool = False
    #: ``None`` without ``models:read``.
    runtime_provider: str | None = None
    providers: list[ProviderRow] | None = None
    breaker_enforcing: bool = False
    breaker_open_keys: int = 0
    calls: CallStats = Field(default_factory=CallStats)
    #: ``None`` without ``models:read``.
    budget: BudgetReading | None = None


# --------------------------------------------------------------------------- #
# Background work
# --------------------------------------------------------------------------- #
WorkerCadence = Literal[
    "nightly", "daily", "weekly", "hourly", "on_ingest", "continuous", "manual", "other",
]
WorkerPausedReason = Literal["demo", "setup", "kill_switch", "owner_lost", "manual"]


class WorkerRow(BaseModel):
    #: The scheduler id, or one of the built-in loop ids (health SPEC 6.5.5).
    id: str
    state: Literal["running", "paused", "off", "failing", "stopped", "not_started"]
    paused_reason: WorkerPausedReason | None = None
    cadence: WorkerCadence = "other"
    #: ``"06:00"`` when the worker gives one (HEALTH-D25).
    local_time: str | None = None
    #: An IANA zone name when the worker gives one; the page only.
    zone: str | None = None
    last_attempt_at: str | None = None
    last_success_at: str | None = None
    next_run_at: str | None = None
    processed: int | None = None
    #: Redacted, at most 200 characters (HEALTH-D24).
    error: str | None = None
    scope: HealthScope = "process"


class JobKindCount(BaseModel):
    kind: str
    active: int = 0
    failed_24h: int = 0


class JobsReading(BaseModel):
    scope: HealthScope = "shared"
    readable: bool = True
    queued: int = 0
    running: int = 0
    succeeded_24h: int = 0
    partial_24h: int = 0
    failed_24h: int = 0
    cancelled_24h: int = 0
    oldest_queued_seconds: int | None = None
    #: At most 8, active first; counts only, no actor or job id.
    by_kind: list[JobKindCount] = Field(default_factory=list)


class InvestigationsReading(BaseModel):
    scope: HealthScope = "process"
    queued: int = 0
    running: int = 0
    #: The registry's recent window (120 s).
    finished_recently: int = 0
    slots_in_use: int = 0
    slots_cap: int = 1
    oldest_queued_seconds: int | None = None


class ChatReading(BaseModel):
    scope: HealthScope = "process"
    turns_running: int = 0
    people: int = 0
    per_user_limit: int = 12
    global_limit: int = 48
    #: ``ChatTurnBusy("global")`` refusals in the last 15 minutes.
    refused_global_15m: int = 0
    #: ``ChatTurnBusy("user")`` refusals in the last 15 minutes.
    refused_person_15m: int = 0


NotificationType = Literal[
    "email", "resend", "webhook", "slack", "teams", "pagerduty", "telegram", "other",
]


class NotificationTypeCounts(BaseModel):
    type: NotificationType
    sent: int = 0
    failed: int = 0


class NotificationsReading(BaseModel):
    scope: HealthScope = "process"
    #: Enabled channels in Preferences (in-app excluded).
    channels_enabled: int = 0
    #: 60, or fewer when the process is younger.
    window_minutes: int = 60
    #: Attempted channel sends (rate-limited skips and test sends excluded).
    sent: int = 0
    failed: int = 0
    by_type: list[NotificationTypeCounts] = Field(default_factory=list)


class BackgroundBlock(BaseModel):
    #: ``None`` without ``automation:read``.
    workers: list[WorkerRow] | None = None
    jobs: JobsReading = Field(default_factory=JobsReading)
    #: ``None`` without ``cases:read``.
    investigations: InvestigationsReading | None = None
    chat: ChatReading = Field(default_factory=ChatReading)
    notifications: NotificationsReading = Field(default_factory=NotificationsReading)


# --------------------------------------------------------------------------- #
# Live updates, caches, audit
# --------------------------------------------------------------------------- #
class RealtimeBlock(BaseModel):
    scope: HealthScope = "process"
    enabled: bool = True
    subscribers: int = 0
    max_subscribers: int = 1024
    published_15m: int = 0
    dropped_15m: int = 0
    evicted_15m: int = 0
    history_topics: int = 0
    heartbeat_seconds: int = 15


class CacheFamily(BaseModel):
    #: HEALTH-D30: from a closed map, never from a key.
    family: Literal["enrichment", "notifications", "other"]
    reads: int = 0
    hits: int = 0


class CacheReading(BaseModel):
    scope: HealthScope = "process"
    backend: Literal["redis", "memory"] = "memory"
    #: A Redis URL is set.
    configured: bool = False
    #: Connected at start (``Cache._redis`` is not ``None``).
    connected: bool = False
    #: The last ping; ``None`` when not configured or never connected.
    reachable: bool | None = None
    ping_ms: float | None = None
    reads_15m: int = 0
    hits_15m: int = 0
    errors_15m: int = 0
    hit_rate: float | None = None
    memory_entries: int = 0
    memory_cap: int = 10_000
    #: At most 3.
    families: list[CacheFamily] = Field(default_factory=list)


class EnrichmentReading(BaseModel):
    enabled: bool = True
    providers_on: int = 0
    #: On, keyed, key not present.
    providers_need_key: int = 0
    keyless_on: int = 0


class CachesBlock(BaseModel):
    cache: CacheReading = Field(default_factory=CacheReading)
    enrichment: EnrichmentReading = Field(default_factory=EnrichmentReading)


class AuditBlock(BaseModel):
    """Needs ``audit:view``; counts the real writer only (HEALTH-D12)."""

    scope: HealthScope = "process"
    writes_15m: int = 0
    failed_15m: int = 0
    writes_1h: int = 0
    failed_1h: int = 0
    last_write_at: str | None = None
    last_failure_at: str | None = None
    #: The first failure after the last saved row.
    failing_since: str | None = None
    failed_since_start: int = 0
    #: Every ``ViewRecorder``'s dropped count (health SPEC 4.10 item 10).
    view_rows_dropped: int = 0


class HealthHistory(BaseModel):
    window: Literal["hour", "day"]
    #: 10 or 300.
    step_seconds: int
    #: The first point's time.
    started_at: str
    #: The last point's time.
    end_at: str
    #: Ids in health SPEC 5.1, equal lengths (an integer when the point is whole).
    series: dict[str, list[int | float | None]]


class RuntimeHealth(BaseModel):
    """``GET /api/health/runtime`` (``settings:read``)."""

    schema_version: Literal[1] = 1
    summary: HealthSummary
    demo_active: bool
    application: ApplicationBlock
    store: StoreBlock
    sources: SourcesBlock
    ai: AiBlock
    background: BackgroundBlock
    realtime: RealtimeBlock
    caches: CachesBlock
    #: ``None`` without ``audit:view``.
    audit: AuditBlock | None = None
    history: HealthHistory | None = None
    restricted: list[HealthRestriction] = Field(default_factory=list)


# --------------------------------------------------------------------------- #
# The support summary (Copy diagnostics, health SPEC 5.7)
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class SupportPattern:
    """What a string field (or a dictionary key) of the support summary may hold: a
    full-match ``regex``, or one of ``choices`` (with ``other`` the replacement for an
    unknown member when ``fallback`` is set, else ``"redacted"``)."""

    regex: str | None = None
    choices: frozenset[str] | None = None
    fallback: str | None = None

    def matches(self, value: str) -> bool:
        if self.choices is not None:
            return value in self.choices
        if self.regex is not None:
            return re.fullmatch(self.regex, value) is not None
        return False


def _choices(*values: str, fallback: str | None = None) -> SupportPattern:
    return SupportPattern(choices=frozenset(values), fallback=fallback)


_TIME_RE = r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|\+00:00)"
_VERSION_RE = r"\d+(\.\d+){0,3}([a-z0-9.+-]{0,16})?"

#: The libraries whose installed versions the Application block names (health SPEC 5.3).
SUPPORT_LIBRARIES: tuple[str, ...] = (
    "fastapi", "pydantic", "uvicorn", "sqlalchemy", "elasticsearch", "redis", "langgraph",
)
#: The platforms the support summary names; anything else reads ``other``.
SUPPORT_PLATFORMS: tuple[str, ...] = (
    "Linux x86_64", "Linux aarch64", "Darwin arm64", "Darwin x86_64", "Windows AMD64",
)

SupTime = Annotated[str, SupportPattern(regex=_TIME_RE)]
SupVersion = Annotated[str, SupportPattern(regex=_VERSION_RE)]
SupCommit = Annotated[str, SupportPattern(regex=r"([0-9a-f]{7,40}|unknown)")]
SupInstance = Annotated[str, SupportPattern(regex=r"[0-9a-f]{12}")]
SupPlatform = Annotated[str, SupportPattern(choices=frozenset(SUPPORT_PLATFORMS + ("other",)),
                                            fallback="other")]
SupImplementation = Annotated[str, _choices("CPython", "PyPy", "other", fallback="other")]
SupLibrary = Annotated[str, _choices(*SUPPORT_LIBRARIES)]
SupStoreType = Annotated[str, SupportPattern(regex=r"[A-Za-z]{1,48}")]
SupWorkerId = Annotated[str, SupportPattern(regex=r"[a-z][a-z0-9_]{0,47}")]
SupProvider = Annotated[str, SupportPattern(regex=r"[a-z][a-z0-9_-]{0,31}")]
SupChannel = Annotated[str, _choices("completion", "embedding")]
SupRole = Annotated[str, SupportPattern(regex=r"[a-z][a-z0-9_]{0,31}")]
SupVerdict = Annotated[str, _choices("healthy", "degraded", "unhealthy")]
SupSeverity = Annotated[str, _choices("unhealthy", "degraded", "note")]
SupSection = Annotated[str, _choices(
    "application", "store", "sources", "ai", "background", "realtime", "caches", "audit")]
SupSectionState = Annotated[str, _choices("ok", "attention", "failed", "not_measured", "hidden")]
SupBasis = Annotated[str, _choices("data", "observed")]
SupLimitSource = Annotated[str, _choices("cgroup_v2", "cgroup_v1", "none")]
SupChannelName = Annotated[str, _choices("stable", "testing")]
SupStoreBackend = Annotated[str, _choices("postgres", "sqlite", "elasticsearch")]
SupTopBar = Annotated[str, _choices("healthy", "degraded", "in_memory", "unreachable")]
SupMigration = Annotated[str, _choices("ok", "failed", "not_applicable")]
SupSourceKind = Annotated[str, _choices("pull", "push", "unknown")]
SupSourceState = Annotated[str, _choices(
    "collecting", "waiting", "failing", "silent", "off", "paused",
    "receiving", "not_started", "retrying", "stopped")]
SupCollectionPaused = Annotated[str, _choices(
    "kill_switch", "setup_incomplete", "demo", "polling_off", "background_off")]
SupProviderState = Annotated[str, _choices(
    "ok", "unauthenticated", "quota_exhausted", "unavailable", "unsupported")]
SupBand = Annotated[str, _choices("ok", "warn", "over")]
SupOnExceed = Annotated[str, _choices("warn", "block")]
SupWorkerState = Annotated[str, _choices(
    "running", "paused", "off", "failing", "stopped", "not_started")]
SupWorkerCadence = Annotated[str, _choices(
    "nightly", "daily", "weekly", "hourly", "on_ingest", "continuous", "manual", "other",
    fallback="other")]
SupWorkerPaused = Annotated[str, _choices("demo", "setup", "kill_switch", "owner_lost", "manual")]
SupNotificationType = Annotated[str, _choices(
    "email", "resend", "webhook", "slack", "teams", "pagerduty", "telegram", "other",
    fallback="other")]
SupCacheBackend = Annotated[str, _choices("redis", "memory")]
SupCacheFamily = Annotated[str, _choices("enrichment", "notifications", "other")]
SupReadClass = Annotated[str, _choices("chat", "investigation", "review")]
# Closed sets from other modules' vocabularies (health SPEC 5.7).
_SOURCE_TYPES: frozenset[str] = frozenset(t.value for t in SourceType)
_JOB_KINDS: frozenset[str] = frozenset(k.value for k in JobKind)
#: ``engine.source_test.CLASSIFIER_SENTENCES`` keys (repeated here: importing the source
#: test engine would pull the connector stack into this contract module; a test pins it).
POLL_ERROR_KINDS: frozenset[str] = frozenset({
    "dns", "refused", "timeout", "tls_untrusted", "tls_hostname", "tls_expired", "tls_other",
    "unauthorized", "forbidden", "credential_missing", "credential_lost", "not_elasticsearch",
    "address_reserved", "not_found", "settings_unusable", "other",
})
#: ``llm.gateway.PROVIDER_FAILURE_CLASSES`` plus ``abandoned`` (a test pins it).
FAILURE_CLASSES: frozenset[str] = frozenset({
    "not_configured", "unauthenticated", "quota", "unsupported", "unavailable",
    "stream_interrupted", "abandoned",
})
SupSourceType = Annotated[str, SupportPattern(choices=_SOURCE_TYPES)]
SupPollErrorKind = Annotated[str, SupportPattern(choices=POLL_ERROR_KINDS)]
SupFailureClass = Annotated[str, SupportPattern(choices=FAILURE_CLASSES)]
SupJobKind = Annotated[str, SupportPattern(choices=_JOB_KINDS)]
SupCheckId = Annotated[str, SupportPattern(choices=frozenset(get_args(HealthCheckId)))]
SupUnknownId = Annotated[str, SupportPattern(choices=frozenset(get_args(HealthUnknownId)))]


class SupportProduct(BaseModel):
    version: SupVersion
    release_channel: SupChannelName
    #: The first 12 characters.
    commit_sha: SupCommit
    build_time: SupTime | None = None
    provenance_complete: bool


class SupportRuntime(BaseModel):
    #: ``None`` without ``settings:manage``.
    python_version: SupVersion | None = None
    python_implementation: SupImplementation | None = None
    libraries: dict[SupLibrary, SupVersion] = Field(default_factory=dict)
    platform: SupPlatform
    uptime_seconds: int
    background_started: bool
    threads: int
    asyncio_tasks: int
    open_files: int | None = None
    open_files_limit: int | None = None


class SupportSection(BaseModel):
    id: SupSection
    state: SupSectionState


class SupportCheck(BaseModel):
    id: SupCheckId
    severity: SupSeverity
    since: SupTime | None = None
    since_basis: SupBasis | None = None


class SupportUnknown(BaseModel):
    id: SupUnknownId


class SupportVerdict(BaseModel):
    verdict: SupVerdict
    sections: list[SupportSection]
    checks: list[SupportCheck]
    unknowns: list[SupportUnknown]


class SupportProcess(BaseModel):
    rss_bytes: int | None = None
    peak_rss_bytes: int | None = None
    limit_bytes: int | None = None
    limit_source: SupLimitSource
    cgroup_usage_bytes: int | None = None
    cpu_percent_1m: float | None = None
    cores: float | None = None
    event_loop_p99_ms: float | None = None
    event_loop_worst_ms: float | None = None
    event_loop_samples: int = 0
    data_volume_free_fraction: float | None = None


class SupportApi(BaseModel):
    window_minutes: int
    requests: int
    server_errors: int
    client_errors: int
    per_minute: float
    server_error_fraction: float | None = None
    latency_p50_ms: int | None = None
    latency_p95_ms: int | None = None


class SupportStoreSizes(BaseModel):
    cases: int | None = None
    audit_rows: int | None = None
    usage_rows: int | None = None
    kv_documents: int | None = None
    knowledge_chunks: int | None = None
    approximate: bool = False


class SupportStore(BaseModel):
    backend: SupStoreBackend
    store_type: SupStoreType
    persistent: bool
    top_bar: SupTopBar
    reachable: bool | None = None
    latency_ms: float | None = None
    latency_p95_ms_5m: float | None = None
    slow_probes: int = 0
    probes: int = 0
    schema_migration: SupMigration
    sizes: SupportStoreSizes | None = None


class SupportSourceRow(BaseModel):
    #: 1-based; sources are numbered, never named.
    n: int
    source_type: SupSourceType
    kind: SupSourceKind
    enabled: bool
    state: SupSourceState
    poll_error_kind: SupPollErrorKind | None = None
    lag_seconds: int | None = None
    events_per_min: float = 0.0
    reads_granted_1h: int | None = None
    reads_waited_1h: int | None = None
    reads_refused_1h: int | None = None


class SupportSources(BaseModel):
    total: int
    enabled: int
    failing: int
    silent: int
    retrying: int
    reads_refused_sources_1h: int | None = None
    events_per_min: float
    events_24h: int
    worst_last_event_seconds: int | None = None
    collection_running: bool
    collection_paused_reason: SupCollectionPaused | None = None
    interval_seconds: int
    #: Only with ``sources:read``.
    rows: list[SupportSourceRow] | None = None


class SupportProvider(BaseModel):
    provider: SupProvider
    channel: SupChannel
    state: SupProviderState
    consecutive_failures: int
    last_failure_class: SupFailureClass | None = None


class SupportRoleCalls(BaseModel):
    role: SupRole
    calls: int
    errors: int


class SupportCalls(BaseModel):
    window_minutes: int
    calls: int
    errors: int
    capped: int
    error_rate: float | None = None
    latency_p50_ms: int | None = None
    latency_p95_ms: int | None = None
    by_role: list[SupportRoleCalls] = Field(default_factory=list)


class SupportBudget(BaseModel):
    budget_enabled: bool
    on_exceed: SupOnExceed
    events_share_reached: bool


class SupportSpend(BaseModel):
    daily_band: SupBand | None = None
    daily_fraction: float | None = None


class SupportAi(BaseModel):
    runtime_ready: bool
    #: Only with ``models:read``.
    providers: list[SupportProvider] | None = None
    breaker_enforcing: bool
    breaker_open_keys: int
    calls: SupportCalls
    #: Only with ``models:read``.
    budget: SupportBudget | None = None
    #: Only with ``models:read`` and ``cost:view``; never a dollar figure.
    spend: SupportSpend | None = None


class SupportWorker(BaseModel):
    id: SupWorkerId
    state: SupWorkerState
    paused_reason: SupWorkerPaused | None = None
    cadence: SupWorkerCadence
    failing: bool


class SupportJobs(BaseModel):
    readable: bool
    queued: int
    running: int
    succeeded_24h: int
    partial_24h: int
    failed_24h: int
    cancelled_24h: int
    oldest_queued_seconds: int | None = None


class SupportInvestigations(BaseModel):
    queued: int
    running: int
    finished_recently: int
    slots_in_use: int
    slots_cap: int
    oldest_queued_seconds: int | None = None


class SupportChat(BaseModel):
    turns_running: int
    people: int
    per_user_limit: int
    global_limit: int
    refused_global_15m: int
    refused_person_15m: int


class SupportNotificationType(BaseModel):
    type: SupNotificationType
    sent: int
    failed: int


class SupportNotifications(BaseModel):
    channels_enabled: int
    window_minutes: int
    sent: int
    failed: int
    by_type: list[SupportNotificationType] = Field(default_factory=list)


class SupportBackground(BaseModel):
    #: Only with ``automation:read``.
    workers: list[SupportWorker] | None = None
    jobs: SupportJobs
    #: Only with ``cases:read``.
    investigations: SupportInvestigations | None = None
    chat: SupportChat
    notifications: SupportNotifications


class SupportRealtime(BaseModel):
    enabled: bool
    subscribers: int
    max_subscribers: int
    published_15m: int
    dropped_15m: int
    evicted_15m: int
    history_topics: int
    heartbeat_seconds: int


class SupportCacheFamily(BaseModel):
    family: SupCacheFamily
    reads: int
    hits: int


class SupportEnrichment(BaseModel):
    enabled: bool
    providers_on: int
    providers_need_key: int
    keyless_on: int


class SupportCaches(BaseModel):
    backend: SupCacheBackend
    configured: bool
    connected: bool
    reachable: bool | None = None
    hit_rate: float | None = None
    families: list[SupportCacheFamily] = Field(default_factory=list)
    enrichment: SupportEnrichment


class SupportAudit(BaseModel):
    writes_15m: int
    failed_15m: int
    writes_1h: int
    failed_1h: int
    failed_since_start: int
    view_rows_dropped: int


class HealthSupportSummary(BaseModel):
    """``GET /api/health/runtime/support`` (Copy diagnostics, health SPEC 5.7)."""

    schema_version: Literal[1] = Field(1, alias="schema")
    generated_at: SupTime
    instance: SupInstance
    demo_active: bool
    product: SupportProduct
    runtime: SupportRuntime
    verdict: SupportVerdict
    process: SupportProcess
    api: SupportApi
    store: SupportStore
    sources: SupportSources
    ai: SupportAi
    background: SupportBackground
    realtime: SupportRealtime
    caches: SupportCaches
    #: Only with ``audit:view``.
    audit: SupportAudit | None = None
    #: How many strings and keys the final walk replaced or dropped.
    redactions: int = 0

    model_config = {"populate_by_name": True}


__all__ = [
    "AiBlock", "ApiReading", "ApplicationBlock", "AuditBlock", "BackgroundBlock",
    "BudgetReading", "CacheFamily", "CacheReading", "CachesBlock", "CallStats", "ChatReading",
    "CollectionReading", "DiskReading", "EnrichmentReading", "EventLoopReading", "HealthArg",
    "HealthCheck", "HealthCheckId", "HealthHistory", "HealthLink", "HealthRestriction",
    "HealthScope", "HealthSectionId", "HealthSectionState", "HealthSectionStateWord",
    "HealthSeverity", "HealthSinceBasis", "HealthSummary", "HealthSupportSummary",
    "FAILURE_CLASSES", "HealthUnknown", "HealthUnknownId", "HealthVerdict", "InvestigationsReading",
    "JobKindCount", "JobsReading", "NotificationType", "NotificationTypeCounts",
    "NotificationsReading", "POLL_ERROR_KINDS", "ProcessCpu", "ProcessMemory", "ProviderRow", "ReadClassCounts",
    "RealtimeBlock", "RoleCalls", "RuntimeHealth", "SUPPORT_LIBRARIES", "SUPPORT_PLATFORMS",
    "SchemaMigrationReading", "SourceRow", "SourcesBlock", "SpendFigures", "StoreBlock",
    "StoreSizes", "SupportPattern", "WorkerCadence", "WorkerPausedReason", "WorkerRow",
]

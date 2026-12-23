"""The Health page's checks, verdict, viewer filter and support summary (Round 20
HEALTH, health SPEC 4.8, 5.6 and 5.7).

Pure: nothing here reads the application, a store, the network or the clock. The
inputs arrive as a :class:`HealthSnapshot` (built by :mod:`app.engine.runtime_health`)
and the dwell and "since" bookkeeping as an :class:`AssessState`; :func:`assess` returns
the checks that hold, the section states and the next state.

* **Catalogue.** :data:`HEALTH_CHECK_IDS` (46 ids, catalogue order), :data:`CHECK_ARGS`
  (the typed arguments the Console words each sentence from, HEALTH-D26),
  :data:`CHECK_GRANTS` (the grant beyond ``settings:read`` each check follows,
  HEALTH-D9), the thresholds of health SPEC 4.8.1 as module constants (HEALTH-D4), the
  dwell rules of 4.8.3 (HEALTH-D27) and the precedence of 4.8.4.
* **Since.** A ``data`` check reads its onset from a record every time; an ``observed``
  check keeps the time it was first seen to hold in an unbroken run (HEALTH-D23). A
  section whose inputs were not read is not evaluated and its entries are kept.
* **Viewer filter.** :func:`filter_for_viewer` withholds blocks, fields, check arguments
  and notes per grant and names what it withheld in ``restricted`` (health SPEC 4.4).
* **Support summary.** :func:`support_summary` builds the Copy diagnostics JSON from the
  viewer's filtered reading and walks it against each field's declared pattern
  (HEALTH-D11); a value that does not match becomes ``"redacted"`` and a dictionary
  entry with a bad key is dropped, each counted in ``redactions``.

Server sentences write times as "09:31 UTC" and exist for API clients and the Help
Center; the Console builds its own from ``args`` in the viewer's zone. No sentence here
ever carries exception text, a host name, a URL or an address (#9).
"""

from __future__ import annotations

import math
import types
import typing
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, get_args, get_origin

from pydantic import BaseModel

from ..models_health import (
    AiBlock,
    ApplicationBlock,
    AuditBlock,
    BackgroundBlock,
    CachesBlock,
    HealthCheck,
    HealthCheckId,
    HealthLink,
    HealthSectionState,
    HealthSummary,
    HealthSupportSummary,
    HealthUnknown,
    RealtimeBlock,
    RuntimeHealth,
    SourcesBlock,
    StoreBlock,
    SupportPattern,
)

# --------------------------------------------------------------------------- #
# Thresholds (health SPEC 4.8.1), documented constants, not Preferences (HEALTH-D4)
# --------------------------------------------------------------------------- #
LOOP_DEGRADED_MS = 250.0
LOOP_UNHEALTHY_MS = 2_000.0
MEMORY_DEGRADED_FRACTION = 0.80
MEMORY_UNHEALTHY_FRACTION = 0.90
#: Each memory threshold clears this far below it.
MEMORY_CLEAR_MARGIN = 0.02
DISK_DEGRADED_FRACTION = 0.10
DISK_DEGRADED_BYTES = 5 * 1024 ** 3
DISK_UNHEALTHY_FRACTION = 0.02
DISK_UNHEALTHY_BYTES = 512 * 1024 ** 2
DISK_UNHEALTHY_SMALL_FRACTION = 0.20
FILES_DEGRADED_FRACTION = 0.80
FILES_CLEAR_FRACTION = 0.78
STORE_SLOW_MS = 1_000.0
STORE_SLOW_MIN = 3
#: Slow probes are counted among this many of the newest probes...
STORE_SLOW_WINDOW = 10
#: ... and only once at least this many were recorded.
STORE_SLOW_MIN_PROBES = 5
MODEL_ERRORS_MIN_CALLS = 5
MODEL_ERRORS_RATE = 0.5
API_ERRORS_MIN_REQUESTS = 20
API_ERRORS_RATE = 0.05
NOTIFY_FAILING_MIN_SENDS = 2
NOTIFY_FAILING_RATE = 0.5
AUDIT_FAILING_MIN = 3
CACHE_ERRORS_MIN = 3
RECEIVER_RETRY_SECONDS = 60
QUEUE_WAIT_NOTE_SECONDS = 600

# Dwell (health SPEC 4.8.3).
#: The loop checks compare the reading now with the reading this long before it (two
#: disjoint 60 s windows of the lag monitor).
LOOP_PAIR_SECONDS = 60.0
#: Two readings at least this far apart (the sampler's cadence; two route reads with no
#: sampler) for the checks that need two readings.
PAIR_SECONDS = 10.0
#: Clock jitter allowed on a pair (a tick that ran a little early).
PAIR_TOLERANCE_SECONDS = 0.5
#: How many loop readings the dwell state keeps (now plus six 10 s steps).
LOOP_KEEP = 8

SECTION_IDS: tuple[str, ...] = (
    "application", "store", "sources", "ai", "background", "realtime", "caches", "audit",
)
SECTION_TITLES: dict[str, str] = {
    "application": "Application", "store": "State store", "sources": "Log sources and collection",
    "ai": "AI and models", "background": "Background work", "realtime": "Live updates",
    "caches": "Caches and enrichment", "audit": "Audit trail",
}


def anchor(section: str) -> str:
    """The Health group anchor of a section (``#/settings?s=health&a=health-<id>``)."""
    return f"#/settings?s=health&a=health-{section}"


#: The closed link targets (health SPEC 4.8.1).
HEALTH_LINKS: tuple[str, ...] = tuple(get_args(HealthLink))
HEALTH_CHECK_IDS: tuple[str, ...] = tuple(get_args(HealthCheckId))

#: A link target, the page name it opens and the grant that opens it (the Console's
#: registry and Settings rail checks, mirrored for the server's neutral detail).
LINK_PAGES: dict[str, tuple[str, tuple[str, str] | None]] = {
    "#/sources": ("Sources", ("sources", "read")),
    "#/batchjobs": ("Jobs", None),
    "#/audit": ("Audit log", ("audit", "view")),
    "#/effectiveness": ("Agent effectiveness", ("metrics", "view")),
    "#/case_manager": ("Case Manager", ("cases", "read")),
    "#/tuning": ("Auto-tuning", ("automation", "read")),
    "#/baseline": ("Baseline", ("settings", "read")),
    "#/campaigns": ("Campaigns", ("cases", "read")),
    "#/models": ("Models", ("models", "read")),
    "#/cost": ("Cost", ("cost", "view")),
    "#/settings?s=keys": ("API keys", ("settings", "manage")),
    "#/settings?s=advanced": ("Advanced settings", ("settings", "manage")),
    "#/settings?s=general": ("General settings", ("settings", "read")),
    "#/settings?s=storage": ("Storage and retention", ("settings", "manage")),
    "#/settings?s=notifications": ("Alerting and notifications", ("settings", "manage")),
}

#: Worker ids, their labels and their pages (health SPEC 6.5.5, 4.8.2 check 20).
WORKER_LABELS: dict[str, str] = {
    "poller": "Log collection",
    "job_runner": "Background jobs runner",
    "update_audit_reconciler": "Update audit replay",
    "loop_lag_monitor": "Event loop monitor",
    "health_sampler": "Health sampler",
    "threshold_tuner": "Threshold tuning",
    "campaign_correlation": "Campaign correlation",
    "baseline_producer": "Baselines",
    "batch_jobs": "Batch model jobs",
    "daily_event_review": "Daily event review",
}
WORKER_LINKS: dict[str, str] = {
    "threshold_tuner": "#/tuning",
    "baseline_producer": "#/baseline",
    "campaign_correlation": "#/campaigns",
    "batch_jobs": "#/batchjobs",
    "daily_event_review": "#/hunts",
}


def worker_label(worker_id: str) -> str:
    """A worker's label; an unknown id is humanised ("hunt_digest" reads "Hunt digest")."""
    known = WORKER_LABELS.get(worker_id)
    if known:
        return known
    text = str(worker_id or "worker").replace("_", " ").strip() or "worker"
    return text[:1].upper() + text[1:]


def worker_link(worker_id: str) -> str:
    return WORKER_LINKS.get(worker_id, anchor("background"))


#: Model provider ids and their display names (review CX-10), the same table the Console's
#: ``webui/src/lib/provider-labels.ts`` holds, so a support summary names a provider as the
#: Health page and Models do ("OpenAI", never "openai").
PROVIDER_NAMES: dict[str, str] = {
    "openai": "OpenAI",
    "anthropic": "Anthropic",
    "azure": "Azure OpenAI",
    "azure_openai": "Azure OpenAI",
    "bedrock": "AWS Bedrock",
    "aws_bedrock": "AWS Bedrock",
    "vertex": "Google Vertex",
    "vertex_ai": "Google Vertex",
    "google": "Google",
    "openai_compatible": "OpenAI-compatible",
    "ollama": "Ollama",
    "cohere": "Cohere",
    "mistral": "Mistral",
    "mock": "Mock",
}


def provider_name(provider: Any, fallback: str) -> str:
    """A provider id's display name; an unknown id is humanised ("acme_llm" reads "Acme llm");
    no id reads ``fallback``."""
    text = str(provider or "").strip()
    if not text:
        return fallback
    known = PROVIDER_NAMES.get(text.lower())
    if known:
        return known
    spaced = text.replace("_", " ").replace("-", " ").strip()
    return spaced[:1].upper() + spaced[1:]


# --------------------------------------------------------------------------- #
# The catalogue (health SPEC 4.8.2)
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class CheckSpec:
    id: str
    severity: str
    section: str
    #: The grant beyond ``settings:read`` (all pairs needed), and how it applies:
    #: ``"all"`` withholds the whole check (a problem gets its neutral title, a note is
    #: left out); ``"args"`` keeps the title and withholds ``withheld_args`` (every
    #: argument when empty).
    grants: tuple[tuple[str, str], ...] = ()
    grant_mode: str = ""
    withheld_args: tuple[str, ...] = ()
    link: str | None = None
    neutral_title: str = ""


_MODELS = (("models", "read"),)
_SPEND = (("models", "read"), ("cost", "view"))

CATALOGUE: tuple[CheckSpec, ...] = (
    CheckSpec("store_unreachable", "unhealthy", "store", link=anchor("store")),
    CheckSpec("schema_migration_failed", "unhealthy", "store", link=anchor("store")),
    CheckSpec("audit_failing", "unhealthy", "audit", (("audit", "view"),), "all",
              link=anchor("audit"), neutral_title="Audit writes need attention"),
    CheckSpec("collection_stopped", "unhealthy", "sources", link="#/sources"),
    CheckSpec("memory_critical", "unhealthy", "application", link=anchor("application")),
    CheckSpec("disk_critical", "unhealthy", "application", link=anchor("application")),
    CheckSpec("loop_stalled", "unhealthy", "application", link=anchor("application")),
    CheckSpec("store_in_memory", "degraded", "store", link=anchor("store")),
    CheckSpec("store_slow", "degraded", "store", link=anchor("store")),
    CheckSpec("ai_not_ready", "degraded", "ai", _MODELS, "args", link="#/settings?s=keys"),
    CheckSpec("provider_unauthenticated", "degraded", "ai", _MODELS, "args", link="#/models"),
    CheckSpec("provider_quota", "degraded", "ai", _MODELS, "args", link="#/models"),
    CheckSpec("provider_unavailable", "degraded", "ai", _MODELS, "args", link="#/models"),
    CheckSpec("model_errors_high", "degraded", "ai", link=anchor("ai")),
    CheckSpec("knowledge_empty", "degraded", "ai", link="#/effectiveness"),
    CheckSpec("knowledge_refused", "degraded", "ai", link="#/effectiveness"),
    CheckSpec("sources_failing", "degraded", "sources", (("sources", "read"),), "args",
              ("reason",), link="#/sources"),
    CheckSpec("sources_silent", "degraded", "sources", link="#/sources"),
    CheckSpec("receivers_retrying", "degraded", "sources", link="#/sources"),
    CheckSpec("worker_failing", "degraded", "background", (("automation", "read"),), "all",
              link=None, neutral_title="A background worker needs attention"),
    CheckSpec("budget_reached", "degraded", "ai", _SPEND, "all", link="#/cost",
              neutral_title="The AI budget needs attention"),
    CheckSpec("cache_unreachable", "degraded", "caches", link=anchor("caches")),
    CheckSpec("memory_high", "degraded", "application", link=anchor("application")),
    CheckSpec("disk_low", "degraded", "application", link=anchor("application")),
    CheckSpec("loop_lagging", "degraded", "application", link=anchor("application")),
    CheckSpec("files_high", "degraded", "application", link=anchor("application")),
    CheckSpec("jobs_unreadable", "degraded", "background", link="#/batchjobs"),
    CheckSpec("live_updates_full", "degraded", "realtime", link=anchor("realtime")),
    CheckSpec("api_errors_high", "degraded", "application", link=anchor("application")),
    CheckSpec("notifications_failing", "degraded", "background", link="#/settings?s=notifications"),
    CheckSpec("demo_on", "note", "application"),
    CheckSpec("kill_switch_on", "note", "ai", link="#/settings?s=advanced"),
    CheckSpec("polling_off", "note", "sources", link="#/settings?s=general"),
    CheckSpec("setup_incomplete", "note", "application"),
    CheckSpec("background_off", "note", "application"),
    CheckSpec("cache_memory_only", "note", "caches", link=anchor("caches")),
    CheckSpec("budget_warning", "note", "ai", _SPEND, "all", link="#/cost"),
    CheckSpec("events_share_reached", "note", "ai", _MODELS, "all", link="#/cost"),
    CheckSpec("chat_busy", "note", "background", link=anchor("background")),
    CheckSpec("live_updates_dropped", "note", "realtime", link=anchor("realtime")),
    CheckSpec("investigations_waiting", "note", "background", (("cases", "read"),), "all",
              link="#/case_manager"),
    CheckSpec("jobs_failed", "note", "background", link="#/batchjobs"),
    CheckSpec("build_unstamped", "note", "application"),
    CheckSpec("breaker_open", "note", "ai", link="#/models"),
    CheckSpec("source_reads_refused", "note", "sources", link="#/sources"),
    # Round 21 (FIX-D13): background steps allowed to fail, by name; never changes the verdict.
    CheckSpec("steps_skipped", "note", "background", link=anchor("background")),
)
SPECS: dict[str, CheckSpec] = {spec.id: spec for spec in CATALOGUE}
_ORDER: dict[str, int] = {spec.id: i for i, spec in enumerate(CATALOGUE)}

#: The arguments of each check and their types (HEALTH-D26): ``int``, ``float``,
#: ``bytes``, ``seconds``, ``fraction``, ``time`` (ISO UTC), ``token`` (a closed
#: vocabulary), ``text`` (a code-built sentence). A value may be ``None`` where the
#: sentence says so (a time never recorded).
CHECK_ARGS: dict[str, dict[str, str]] = {
    "store_unreachable": {"last_ok_at": "time"},
    "schema_migration_failed": {},
    "audit_failing": {"failed": "int", "last_write_at": "time"},
    "collection_stopped": {},
    "memory_critical": {"rss_bytes": "bytes", "limit_bytes": "bytes"},
    "disk_critical": {"free_bytes": "bytes", "total_bytes": "bytes"},
    "loop_stalled": {"p99_ms": "float"},
    "store_in_memory": {},
    "store_slow": {"slow": "int", "probes": "int", "slowest_ms": "float"},
    "ai_not_ready": {"provider": "token"},
    "provider_unauthenticated": {"provider": "token", "channel": "token", "failures": "int"},
    "provider_quota": {"provider": "token", "channel": "token", "failures": "int"},
    "provider_unavailable": {"provider": "token", "channel": "token", "failures": "int"},
    "model_errors_high": {"errors": "int", "calls": "int"},
    "knowledge_empty": {},
    "knowledge_refused": {},
    "sources_failing": {"count": "int", "reason": "text"},
    "sources_silent": {"count": "int"},
    "receivers_retrying": {"count": "int"},
    "worker_failing": {"worker": "token", "last_attempt_at": "time", "last_success_at": "time"},
    "budget_reached": {"cap_usd": "float"},
    "cache_unreachable": {"form": "token", "errors": "int"},
    "memory_high": {"rss_bytes": "bytes", "limit_bytes": "bytes"},
    "disk_low": {"free_bytes": "bytes", "total_bytes": "bytes"},
    "loop_lagging": {"p99_ms": "float"},
    "files_high": {"open": "int", "limit": "int"},
    "jobs_unreadable": {},
    "live_updates_full": {"evicted": "int", "max": "int"},
    "api_errors_high": {"server_errors": "int", "requests": "int"},
    "notifications_failing": {"failed": "int", "sent": "int"},
    "demo_on": {},
    "kill_switch_on": {},
    "polling_off": {},
    "setup_incomplete": {},
    "background_off": {},
    "cache_memory_only": {},
    "budget_warning": {"fraction": "fraction"},
    "events_share_reached": {},
    "chat_busy": {"refused": "int", "limit": "int"},
    "live_updates_dropped": {"dropped": "int"},
    "investigations_waiting": {"wait_seconds": "seconds", "in_use": "int", "cap": "int"},
    "jobs_failed": {"count": "int"},
    "build_unstamped": {},
    "breaker_open": {"count": "int"},
    "source_reads_refused": {"count": "int"},
    "steps_skipped": {"count": "int", "event_drain_read": "int", "future_count_read": "int",
                      "rule_scope_read": "int"},
}
#: Round 21 (FIX-D13): the step names ``steps_skipped`` counts, in catalogue order, with their
#: labels (``engine.fail_open.LABELS``; the Console's ``STEP_LABELS`` is pinned to it).
STEP_LABELS: dict[str, str] = {
    "event_drain_read": "Reading event cases that wait for budget room",
    "future_count_read": "Counting events dated in the future",
    "rule_scope_read": "Listing a source's indices for a rule filter",
}
#: The grant of each check that has one (HEALTH-D9): ``(pairs, mode, withheld args)``.
CHECK_GRANTS: dict[str, tuple[tuple[tuple[str, str], ...], str, tuple[str, ...]]] = {
    spec.id: (spec.grants, spec.grant_mode, spec.withheld_args)
    for spec in CATALOGUE if spec.grants
}

# --------------------------------------------------------------------------- #
# Unknown reasons: a closed table of code-built sentences (health SPEC 4.11, A23b)
# --------------------------------------------------------------------------- #
UNKNOWN_REASONS: dict[str, str] = {
    "platform": "Not available on this platform.",
    "timeout_2": "Did not answer within 2 seconds.",
    "timeout_3": "Did not answer within 3 seconds.",
    "failed": "Could not be read.",
    "no_answer": "No answer yet.",
    "loop_off": "The event loop monitor is not running in this process.",
    "loop_warming": "No samples yet; the monitor has just started.",
    "history_off": "Trends start when background work runs.",
    "history_not_running": "Trends are not collected in this process.",
    "history_stopped": "Trends stopped at {time}.",
    "limiter_missing": "The source health rows carry no read limiter figures.",
}
#: Which unknowns mean a check of their section could not be evaluated (HEALTH-D3).
UNKNOWN_BLOCKS: dict[str, bool] = {
    "process.memory": True, "process.memory_limit": False, "process.cpu": False,
    "process.open_files": True, "process.data_volume": True, "event_loop": True,
    "api.requests": True, "store.probe": True, "store.sizes": False, "sources.read": True,
    "sources.rows": False, "sources.read_limiter": False, "ai.readiness": True,
    "ai.providers": True, "ai.budget": True, "background.workers": True,
    "background.jobs": True, "background.notifications": True, "caches.ping": False,
    "history": False,
}
UNKNOWN_SECTIONS: dict[str, str] = {
    "process.memory": "application", "process.memory_limit": "application",
    "process.cpu": "application", "process.open_files": "application",
    "process.data_volume": "application", "event_loop": "application",
    "api.requests": "application", "store.probe": "store", "store.sizes": "store",
    "sources.read": "sources", "sources.rows": "sources", "sources.read_limiter": "sources",
    "ai.readiness": "ai", "ai.providers": "ai", "ai.budget": "ai",
    "background.workers": "background", "background.jobs": "background",
    "background.notifications": "background", "caches.ping": "caches", "history": "application",
}


def unknown(unknown_id: str, reason_key: str, **fmt: str) -> HealthUnknown:
    """An unknown with its reason from the closed table (never exception text)."""
    reason = UNKNOWN_REASONS.get(reason_key, UNKNOWN_REASONS["failed"])
    if fmt:
        try:
            reason = reason.format(**fmt)
        except (KeyError, IndexError, ValueError):
            reason = UNKNOWN_REASONS["failed"]
    return HealthUnknown(
        id=unknown_id,  # type: ignore[arg-type]
        section=UNKNOWN_SECTIONS.get(unknown_id, "application"),  # type: ignore[arg-type]
        reason=reason,
        blocks_checks=UNKNOWN_BLOCKS.get(unknown_id, False),
    )


# --------------------------------------------------------------------------- #
# Snapshot and dwell state
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class ProbeResult:
    """One state store read probe (HEALTH-D19)."""

    mono: float
    at: str
    ok: bool
    ms: float | None = None


@dataclass
class HealthInputs:
    """What the checks read beyond the blocks: flags, raw observations for the dwell
    rules and the records the ``data`` onsets come from."""

    setup_complete: bool = True
    polling_enabled: bool = True
    kill_switch: bool = False
    background_started: bool = False
    #: ``None`` when ``_degraded_reasons`` could not be read.
    degraded_reasons: tuple[str, ...] | None = ()
    #: Whether the poller manager's loop task is alive; ``None`` when unknown.
    poller_alive: bool | None = None
    #: The store probe log, newest last (at most 30).
    store_probes: tuple[ProbeResult, ...] = ()
    #: Model calls of the active stack over 15 minutes.
    llm_calls_15m: int = 0
    llm_errors_15m: int = 0
    #: Enabled pull sources: ``{source id: (tick time, ok)}`` for their newest tick.
    source_ticks: dict[str, tuple[str, bool]] = field(default_factory=dict)
    #: The code-built reason of each failing source (``status_reason``).
    source_reasons: dict[str, str | None] = field(default_factory=dict)
    #: Enabled silent sources: ``{source id: last event + its silence threshold}``.
    silent_since: dict[str, str | None] = field(default_factory=dict)
    #: Enabled push receivers: ``{source id: (state, since)}``.
    receivers: dict[str, tuple[str, str | None]] = field(default_factory=dict)
    #: The jobs registry read: ``(read monotonic time, ok)``, ``None`` when not read.
    jobs_read: tuple[float, bool] | None = None
    #: Whether the AI readiness was read.
    ai_readiness_read: bool = True
    #: Round 21 (FIX-D13): ``engine.fail_open`` counts of the last hour, by step name.
    fail_open_1h: dict[str, int] = field(default_factory=dict)


@dataclass
class HealthSnapshot:
    """Every block unfiltered (a block that could not be read is ``None``), the
    unknowns and the inputs, at one moment."""

    now: datetime
    mono: float
    demo_active: bool
    started_at: str
    instance: str
    application: ApplicationBlock | None = None
    store: StoreBlock | None = None
    sources: SourcesBlock | None = None
    ai: AiBlock | None = None
    background: BackgroundBlock | None = None
    realtime: RealtimeBlock | None = None
    caches: CachesBlock | None = None
    audit: AuditBlock | None = None
    unknowns: list[HealthUnknown] = field(default_factory=list)
    inputs: HealthInputs = field(default_factory=HealthInputs)


@dataclass
class AssessState:
    """The "since" map and the dwell state (health SPEC 5.1, 5.6). Plain data; a copy
    is returned by every :func:`assess`."""

    #: ``observed`` onsets per check key (ISO UTC).
    since: dict[str, str] = field(default_factory=dict)
    #: The check keys that held at the last assessment (hysteresis).
    held: frozenset[str] = frozenset()
    #: Loop p99 readings ``(monotonic time, p99 ms)``, newest last.
    loop: tuple[tuple[float, float], ...] = ()
    #: When the poller task was first seen not running in an unbroken run.
    poller_dead_since: float | None = None
    #: ``(read time, failed)`` of the jobs reads, newest last (two kept).
    jobs_reads: tuple[tuple[float, bool], ...] = ()
    #: Per enabled pull source: ``(newest tick time, first failed tick time, failed
    #: ticks since the last good one)``.
    source_runs: dict[str, tuple[str, str | None, int]] = field(default_factory=dict)
    #: Per push receiver: the onset of its current run in ``retrying``.
    receiver_onsets: dict[str, str] = field(default_factory=dict)
    #: Per worker: the first failed attempt after its last success.
    worker_onsets: dict[str, str] = field(default_factory=dict)

    def copy(self) -> AssessState:
        return AssessState(
            since=dict(self.since), held=frozenset(self.held), loop=tuple(self.loop),
            poller_dead_since=self.poller_dead_since, jobs_reads=tuple(self.jobs_reads),
            source_runs=dict(self.source_runs), receiver_onsets=dict(self.receiver_onsets),
            worker_onsets=dict(self.worker_onsets),
        )


# --------------------------------------------------------------------------- #
# Formatting for the server sentences
# --------------------------------------------------------------------------- #
def parse_iso(value: Any) -> datetime | None:
    if not value:
        return None
    if isinstance(value, datetime):
        dt = value
    else:
        try:
            dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        except (TypeError, ValueError):
            return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def iso(dt: datetime) -> str:
    """ISO 8601 UTC to the second."""
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat()


def time_text(value: Any, now: datetime | None = None) -> str:
    """ "09:31 UTC", with the date when it is not the same UTC day as ``now``."""
    dt = parse_iso(value)
    if dt is None:
        return "an unknown time"
    dt = dt.astimezone(timezone.utc)
    if now is not None and dt.date() == now.astimezone(timezone.utc).date():
        return f"{dt:%H:%M} UTC"
    return f"{dt.day} {dt:%b %Y}, {dt:%H:%M} UTC"


def bytes_text(value: Any) -> str:
    try:
        n = float(value)
    except (TypeError, ValueError):
        return "an unknown amount"
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if abs(n) < 1024 or unit == "TB":
            if unit == "B":
                return f"{int(n)} B"
            return f"{n:.1f} {unit}" if n < 10 else f"{n:.0f} {unit}"
        n /= 1024
    return f"{n:.0f} TB"  # pragma: no cover


def ms_text(value: Any) -> str:
    try:
        ms = float(value)
    except (TypeError, ValueError):
        return "an unknown time"
    if ms >= 1000:
        return f"{ms / 1000:.1f} s"
    return f"{ms:.0f} ms"


def duration_text(seconds: Any) -> str:
    try:
        s = max(0, int(seconds))
    except (TypeError, ValueError):
        return "an unknown time"
    if s < 60:
        return f"{s} s"
    if s < 3600:
        return f"{s // 60} min"
    if s < 86400:
        h, m = divmod(s // 60, 60)
        return f"{h} h {m} min" if m else f"{h} h"
    d, h = divmod(s // 3600, 24)
    return f"{d} d {h} h" if h else f"{d} d"


def percent_text(fraction: Any) -> str:
    try:
        return f"{round(float(fraction) * 100):d}%"
    except (TypeError, ValueError):
        return "an unknown share"


def _plural(n: int, one: str, many: str) -> str:
    """``one`` for 1, else ``many`` with the count grouped ("1,214"), as the Console words it
    (review FIX-X3)."""
    return one if n == 1 else many.format(n=f"{n:,}")


# --------------------------------------------------------------------------- #
# Server sentences (HEALTH-D26: the Console words its own from ``args``)
# --------------------------------------------------------------------------- #
def check_title(check_id: str, args: Mapping[str, Any]) -> str:
    a = args
    titles: dict[str, Callable[[], str]] = {
        "store_unreachable": lambda: "The state store is not answering",
        "schema_migration_failed": lambda: "The database upgrade did not finish",
        "audit_failing": lambda: "Audit rows are not being saved",
        "collection_stopped": lambda: "Log collection has stopped",
        "memory_critical": lambda: "Memory is nearly used up",
        "disk_critical": lambda: "The data volume is nearly full",
        "loop_stalled": lambda: "The server is stalling",
        "store_in_memory": lambda: "State is kept in memory",
        "store_slow": lambda: "The state store is slow",
        "ai_not_ready": lambda: "Investigations cannot call a model",
        "provider_unauthenticated": lambda: "A model provider is rejecting its key",
        "provider_quota": lambda: "A model provider's quota is used up",
        "provider_unavailable": lambda: "A model provider is not answering",
        "model_errors_high": lambda: "Most model calls are failing",
        "knowledge_empty": lambda: "The knowledge corpus is empty",
        "knowledge_refused": lambda: "A knowledge rebuild was refused",
        "sources_failing": lambda: _plural(int(a.get("count") or 0), "1 source is failing to collect",
                                           "{n} sources are failing to collect"),
        "sources_silent": lambda: _plural(int(a.get("count") or 0), "1 source has gone quiet",
                                          "{n} sources have gone quiet"),
        "receivers_retrying": lambda: _plural(int(a.get("count") or 0), "1 receiver is restarting",
                                              "{n} receivers are restarting"),
        "worker_failing": lambda: f"{worker_label(str(a.get('worker') or ''))} is failing",
        "budget_reached": lambda: "Today's AI budget is spent",
        "cache_unreachable": lambda: "The cache server is not answering",
        "memory_high": lambda: "Memory is running high",
        "disk_low": lambda: "The data volume is running low",
        "loop_lagging": lambda: "The server is slow to respond",
        "files_high": lambda: "Open files are near the limit",
        "jobs_unreadable": lambda: "Background jobs cannot be read",
        "live_updates_full": lambda: "Live updates are at capacity",
        "api_errors_high": lambda: "The API is returning server errors",
        "notifications_failing": lambda: "Notifications are failing",
        "demo_on": lambda: "Demo mode is on",
        "kill_switch_on": lambda: "The kill switch is on",
        "polling_off": lambda: "Polling is off",
        "setup_incomplete": lambda: "Setup is not finished",
        "background_off": lambda: "Background work is off in this process",
        "cache_memory_only": lambda: "No cache server is configured",
        "budget_warning": lambda: f"AI spend has passed {percent_text(a.get('fraction'))} of today's budget",
        "events_share_reached": lambda: "Event investigations reached their share of the budget",
        "chat_busy": lambda: (
            _plural(int(a.get("refused") or 0), "1 chat question was turned away",
                    "{n} chat questions were turned away")
            if int(a.get("refused") or 0) > 0 else "Chat is at capacity"),
        "live_updates_dropped": lambda: "Some live updates were dropped",
        "investigations_waiting": lambda: "Investigations are waiting for a slot",
        "jobs_failed": lambda: _plural(int(a.get("count") or 0),
                                       "1 background job failed in the last 24 hours",
                                       "{n} background jobs failed in the last 24 hours"),
        "build_unstamped": lambda: "This build is not fully stamped",
        "breaker_open": lambda: _plural(int(a.get("count") or 0),
                                        "The circuit breaker is open for 1 model key",
                                        "The circuit breaker is open for {n} model keys"),
        "source_reads_refused": lambda: _plural(
            int(a.get("count") or 0), "Reads from 1 source were turned away in the last hour",
            "Reads from {n} sources were turned away in the last hour"),
        "steps_skipped": lambda: _plural(
            int(a.get("count") or 0), "1 background step failed and was skipped in the last hour",
            "{n} background steps failed and were skipped in the last hour"),
    }
    return titles[check_id]()


def check_detail(check_id: str, args: Mapping[str, Any], now: datetime) -> str:
    a = args

    def steps_skipped() -> str:
        parts = ["Work carried on without them."]
        for name, label in STEP_LABELS.items():
            n = int(a.get(name) or 0)
            if n > 0:
                parts.append(f"{label}: {n:,}.")
        parts.append("The backend log has each error.")
        return " ".join(parts)

    def store_unreachable() -> str:
        head = "Cases, audit rows and settings cannot be saved until it answers."
        if a.get("last_ok_at"):
            return f"{head} It last answered at {time_text(a['last_ok_at'], now)}."
        return f"{head} It has not answered since this server started."

    def worker_failing() -> str:
        text = f"Its last pass failed at {time_text(a.get('last_attempt_at'), now)}."
        if a.get("last_success_at"):
            return f"{text} Its last success was {time_text(a['last_success_at'], now)}."
        return f"{text} It has not succeeded since this server started."

    def cache_unreachable() -> str:
        if a.get("form") == "never_connected":
            return ("Enrichment results and notification de-duplication use this server's memory "
                    "until the backend restarts with the cache server reachable.")
        return (f"{int(a.get('errors') or 0)} cache reads failed in the last 15 minutes; each "
                "fell back to this server's memory.")

    def chat_busy() -> str:
        if int(a.get("refused") or 0) > 0:
            return (f"The limit of {int(a.get('limit') or 0)} answers at once was reached in the "
                    "last 15 minutes.")
        return "New questions wait until an answer finishes."

    details: dict[str, Callable[[], str]] = {
        "store_unreachable": store_unreachable,
        "schema_migration_failed": lambda: (
            "Approvals and supervised updates cannot record their audit rows. Run the statements "
            "shown under State store, then restart the backend."),
        "audit_failing": lambda: (
            f"{int(a.get('failed') or 0)} audit writes failed in the last 15 minutes and none has "
            f"been saved since {time_text(a.get('last_write_at'), now) if a.get('last_write_at') else 'this server started'}. "
            "Check the state store."),
        "collection_stopped": lambda: (
            "Polling is on, but the collection loop is not running. Restart the backend."),
        "memory_critical": lambda: (
            f"This server uses {bytes_text(a.get('rss_bytes'))} of its {bytes_text(a.get('limit_bytes'))} "
            "limit. Restart the backend or raise its memory limit."),
        "disk_critical": lambda: (
            f"{bytes_text(a.get('free_bytes'))} free of {bytes_text(a.get('total_bytes'))}. Exports "
            "stop, and a SQLite store stops saving, when it is full. Free space on the data volume "
            "or move job artifacts."),
        "loop_stalled": lambda: (
            f"The event loop ran up to {ms_text(a.get('p99_ms'))} late, in two separate minutes. "
            "Chat answers, live updates and receivers stall with it. Restart the backend if it lasts."),
        "store_in_memory": lambda: (
            "Cases, audit rows and settings are lost when the backend restarts. Set the state "
            "backend to PostgreSQL or Elasticsearch."),
        "store_slow": lambda: (
            f"{int(a.get('slow') or 0)} of its last {int(a.get('probes') or 0)} answers took over 1 s; "
            f"the slowest took {ms_text(a.get('slowest_ms'))}."),
        "ai_not_ready": lambda: (
            f"There is no usable key for {provider_name(a.get('provider'), 'the investigation model')}. "
            "Cases go to a person until one is added."),
        "provider_unauthenticated": lambda: (
            f"{provider_name(a.get('provider'), 'A provider')} refused the last "
            f"{int(a.get('failures') or 0)} calls as unauthenticated. No case closes on a failed call."),
        "provider_quota": lambda: (
            f"{provider_name(a.get('provider'), 'A provider')} refused the last "
            f"{int(a.get('failures') or 0)} calls for quota or rate limits."),
        "provider_unavailable": lambda: (
            f"{provider_name(a.get('provider'), 'A provider')} failed the last "
            f"{int(a.get('failures') or 0)} calls."),
        "model_errors_high": lambda: (
            f"{int(a.get('errors') or 0)} of {int(a.get('calls') or 0)} model calls failed in the "
            "last 15 minutes."),
        "knowledge_empty": lambda: (
            "Investigations run without runbook, ATT&CK or precedent context, and automatic closes "
            "cannot happen."),
        "knowledge_refused": lambda: (
            "The last rebuild would have emptied the corpus, so the existing corpus was kept."),
        "sources_failing": lambda: (
            f"The first reason: {a['reason']}" if a.get("reason") else "Open Sources for the reasons."),
        "sources_silent": lambda: "No events have arrived for longer than usual.",
        "receivers_retrying": lambda: "It stopped with an error and is trying again.",
        "worker_failing": worker_failing,
        "budget_reached": lambda: (
            "New investigations go to a person until the budget resets at 00:00 UTC. Chat is "
            "outside the budget."),
        "cache_unreachable": cache_unreachable,
        "memory_high": lambda: (
            f"This server uses {bytes_text(a.get('rss_bytes'))} of its {bytes_text(a.get('limit_bytes'))} limit."),
        "disk_low": lambda: f"{bytes_text(a.get('free_bytes'))} free of {bytes_text(a.get('total_bytes'))}.",
        "loop_lagging": lambda: (
            f"The event loop ran up to {ms_text(a.get('p99_ms'))} late, in two separate minutes."),
        "files_high": lambda: (
            f"{int(a.get('open') or 0):,} of {int(a.get('limit') or 0):,} file handles are open."),
        "jobs_unreadable": lambda: "The jobs registry did not answer, so queued jobs may not start.",
        "live_updates_full": lambda: (
            f"{int(a.get('evicted') or 0)} browsers were disconnected in the last 15 minutes because "
            f"{int(a.get('max') or 0):,} were already connected."),
        "api_errors_high": lambda: (
            f"{int(a.get('server_errors') or 0)} of {int(a.get('requests') or 0)} requests failed with "
            "a server error in the last 15 minutes."),
        "notifications_failing": lambda: (
            f"{int(a.get('failed') or 0)} of {int(a.get('sent') or 0)} notifications failed in the "
            "last hour. Check the channels in Alerting and notifications."),
        "demo_on": lambda: "Sources, model calls and investigations shown here are the Demo's.",
        "kill_switch_on": lambda: "Automated investigation is stopped. Manual investigation still works.",
        "polling_off": lambda: "Pull sources are not collected. Push receivers still receive.",
        "setup_incomplete": lambda: "Collection and scheduled work start once setup is finished.",
        "background_off": lambda: (
            "Collection, receivers, scheduled work and trends do not run in this process."),
        "cache_memory_only": lambda: "This server keeps its cache in memory, and a restart empties it.",
        "budget_warning": lambda: "Investigations continue until the budget is spent.",
        "events_share_reached": lambda: (
            "Event clusters wait in Active until tomorrow; alerts are still investigated."),
        "chat_busy": chat_busy,
        "live_updates_dropped": lambda: (
            f"{int(a.get('dropped') or 0)} updates were dropped for slow browsers in the last 15 "
            "minutes; those browsers reloaded their data."),
        "investigations_waiting": lambda: (
            f"The oldest has waited {duration_text(a.get('wait_seconds'))}. "
            f"{int(a.get('in_use') or 0)} of {int(a.get('cap') or 0)} slots are in use."),
        "jobs_failed": lambda: "Open Jobs for the reasons.",
        "build_unstamped": lambda: (
            "Its commit or build time is unknown, so supervised updates refuse it."),
        "breaker_open": lambda: (
            "It is advisory unless enforcement is on; enforced, calls on those keys go to a person."),
        "source_reads_refused": lambda: (
            "The source was busy with other reads; chat, investigations and the daily review each "
            "keep a share."),
        "steps_skipped": steps_skipped,
    }
    return details[check_id]()


# --------------------------------------------------------------------------- #
# Assessment (health SPEC 5.6)
# --------------------------------------------------------------------------- #
@dataclass
class _Hold:
    """A check that holds: its arguments, its ``data`` onset (when it has one), its
    key and link."""

    args: dict[str, Any]
    data_since: str | None = None
    key: str | None = None
    link: str | None = None


_NOT_EVALUATED = object()


def _pair_held(first: float | None, mono: float, seconds: float = PAIR_SECONDS) -> bool:
    return first is not None and mono - first >= seconds - PAIR_TOLERANCE_SECONDS


def _merge_observations(snap: HealthSnapshot, prev: AssessState) -> AssessState:
    """The dwell state with this snapshot's observations added (a reading already seen
    is not added twice)."""
    nxt = prev.copy()
    inp = snap.inputs
    app = snap.application
    # Loop readings (one per sampler tick, or per route read without one).
    if app is not None and app.event_loop.available and app.event_loop.p99_ms is not None:
        loop = list(nxt.loop)
        if loop and snap.mono - loop[-1][0] < PAIR_SECONDS - PAIR_TOLERANCE_SECONDS:
            loop[-1] = (loop[-1][0], float(app.event_loop.p99_ms))
        else:
            loop.append((snap.mono, float(app.event_loop.p99_ms)))
        nxt.loop = tuple(loop[-LOOP_KEEP:])
    # The poller task.
    if inp.poller_alive is False:
        if nxt.poller_dead_since is None:
            nxt.poller_dead_since = snap.mono
    elif inp.poller_alive is True:
        nxt.poller_dead_since = None
    # Jobs reads (distinct by read time).
    if inp.jobs_read is not None:
        read_at, ok = inp.jobs_read
        reads = [r for r in nxt.jobs_reads if r[0] != read_at]
        reads.append((read_at, not ok))
        nxt.jobs_reads = tuple(reads[-2:])
    # Source failed-poll runs (distinct by tick time).
    runs: dict[str, tuple[str, str | None, int]] = {}
    for sid, (ts, ok) in inp.source_ticks.items():
        last_ts, first_failed, count = nxt.source_runs.get(sid, ("", None, 0))
        if ts and ts != last_ts:
            if ok:
                first_failed, count = None, 0
            else:
                first_failed, count = (first_failed or ts), count + 1
        runs[sid] = (ts or last_ts, first_failed, count)
    if snap.sources is not None:
        nxt.source_runs = runs
    # Receiver retry runs.
    onsets: dict[str, str] = {}
    for sid, (rstate, since) in inp.receivers.items():
        if rstate == "retrying":
            onsets[sid] = nxt.receiver_onsets.get(sid) or (since or iso(snap.now))
    if snap.sources is not None:
        nxt.receiver_onsets = onsets
    # Worker failure runs.
    if snap.background is not None and snap.background.workers is not None:
        wons: dict[str, str] = {}
        for row in snap.background.workers:
            if row.state == "failing":
                wons[row.id] = nxt.worker_onsets.get(row.id) or (row.last_attempt_at or iso(snap.now))
        nxt.worker_onsets = wons
    return nxt


def _evaluate(snap: HealthSnapshot, st: AssessState, prev_held: frozenset[str]) -> dict[str, Any]:
    """Each check id to a :class:`_Hold`, ``None`` (does not hold) or
    ``_NOT_EVALUATED`` (its inputs were not read). ``worker_failing`` maps to a list."""
    inp = snap.inputs
    app, store, src, ai = snap.application, snap.store, snap.sources, snap.ai
    bg, rt, caches, audit = snap.background, snap.realtime, snap.caches, snap.audit
    out: dict[str, Any] = {}
    started = snap.started_at

    # ---- application ---- #
    if app is None:
        for cid in ("memory_critical", "memory_high", "disk_critical", "disk_low", "loop_stalled",
                    "loop_lagging", "files_high", "api_errors_high", "build_unstamped"):
            out[cid] = _NOT_EVALUATED
    else:
        used = app.memory.used_fraction
        args_mem = {"rss_bytes": app.memory.rss_bytes, "limit_bytes": app.memory.limit_bytes}
        if used is None:
            out["memory_critical"] = out["memory_high"] = None
        else:
            crit = used >= MEMORY_UNHEALTHY_FRACTION or (
                "memory_critical" in prev_held and used >= MEMORY_UNHEALTHY_FRACTION - MEMORY_CLEAR_MARGIN)
            out["memory_critical"] = _Hold(dict(args_mem)) if crit else None
            high = (not crit) and (used >= MEMORY_DEGRADED_FRACTION or (
                bool({"memory_high", "memory_critical"} & prev_held)
                and used >= MEMORY_DEGRADED_FRACTION - MEMORY_CLEAR_MARGIN))
            out["memory_high"] = _Hold(dict(args_mem)) if high else None
        disk = app.data_volume
        if disk is None:
            out["disk_critical"] = out["disk_low"] = _NOT_EVALUATED
        else:
            free, frac = disk.free_bytes, disk.free_fraction
            args_disk = {"free_bytes": free, "total_bytes": disk.total_bytes}
            crit = frac < DISK_UNHEALTHY_FRACTION or (
                free < DISK_UNHEALTHY_BYTES and frac < DISK_UNHEALTHY_SMALL_FRACTION)
            out["disk_critical"] = _Hold(dict(args_disk)) if crit else None
            low = (not crit) and frac < DISK_DEGRADED_FRACTION and free < DISK_DEGRADED_BYTES
            out["disk_low"] = _Hold(dict(args_disk)) if low else None
        if not app.event_loop.available or app.event_loop.p99_ms is None:
            out["loop_stalled"] = out["loop_lagging"] = _NOT_EVALUATED
        else:
            now_p99 = float(app.event_loop.p99_ms)
            earlier = [p for (m, p) in st.loop if m <= snap.mono - LOOP_PAIR_SECONDS + 2 * PAIR_TOLERANCE_SECONDS]
            then_p99 = earlier[-1] if earlier else None
            stalled = then_p99 is not None and now_p99 >= LOOP_UNHEALTHY_MS and then_p99 >= LOOP_UNHEALTHY_MS
            out["loop_stalled"] = _Hold({"p99_ms": now_p99}) if stalled else None
            lag = (not stalled) and then_p99 is not None and now_p99 >= LOOP_DEGRADED_MS \
                and then_p99 >= LOOP_DEGRADED_MS
            out["loop_lagging"] = _Hold({"p99_ms": now_p99}) if lag else None
        if app.open_files is None or not app.open_files_limit:
            out["files_high"] = _NOT_EVALUATED if app.open_files is None else None
        else:
            share = app.open_files / app.open_files_limit
            held = share >= FILES_DEGRADED_FRACTION or (
                "files_high" in prev_held and share >= FILES_CLEAR_FRACTION)
            out["files_high"] = _Hold({"open": app.open_files, "limit": app.open_files_limit}) if held else None
        api = app.api
        out["api_errors_high"] = _Hold({"server_errors": api.server_errors, "requests": api.requests}) if (
            api.requests >= API_ERRORS_MIN_REQUESTS
            and api.server_errors / max(1, api.requests) >= API_ERRORS_RATE) else None
        out["build_unstamped"] = _Hold({}, data_since=started) if not app.provenance_complete else None
    out["demo_on"] = _Hold({}) if snap.demo_active else None
    out["setup_incomplete"] = _Hold({}) if not inp.setup_complete else None
    out["background_off"] = _Hold({}, data_since=started) if not inp.background_started else None

    # ---- state store ---- #
    probes = list(inp.store_probes)
    if store is None:
        for cid in ("store_unreachable", "schema_migration_failed", "store_in_memory", "store_slow"):
            out[cid] = _NOT_EVALUATED
    else:
        if len(probes) >= 2 and not probes[-1].ok and not probes[-2].ok:
            last_ok = next((p for p in reversed(probes) if p.ok), None)
            last_ok_at = store.last_ok_at or (last_ok.at if last_ok else None)
            first_failed = None
            for p in reversed(probes):
                if p.ok:
                    break
                first_failed = p.at
            out["store_unreachable"] = _Hold(
                {"last_ok_at": last_ok_at}, data_since=(first_failed if last_ok_at else None))
        elif not probes:
            out["store_unreachable"] = _NOT_EVALUATED
        else:
            out["store_unreachable"] = None
        out["schema_migration_failed"] = _Hold({}, data_since=started) if store.schema_migration.failed else None
        out["store_in_memory"] = _Hold({}, data_since=started) if not store.persistent else None
        recent = probes[-STORE_SLOW_WINDOW:]
        slow = [p for p in recent if p.ok and p.ms is not None and p.ms >= STORE_SLOW_MS]
        if len(recent) >= STORE_SLOW_MIN_PROBES and len(slow) >= STORE_SLOW_MIN:
            out["store_slow"] = _Hold({"slow": len(slow), "probes": len(recent),
                                       "slowest_ms": max(float(p.ms or 0) for p in slow)})
        else:
            out["store_slow"] = None

    # ---- audit (the real writer only) ---- #
    if audit is None:
        out["audit_failing"] = _NOT_EVALUATED
    else:
        newest_failed = bool(audit.last_failure_at) and (
            not audit.last_write_at or str(audit.last_failure_at) >= str(audit.last_write_at))
        out["audit_failing"] = _Hold(
            {"failed": audit.failed_15m, "last_write_at": audit.last_write_at},
            data_since=audit.failing_since,
        ) if audit.failed_15m >= AUDIT_FAILING_MIN and newest_failed else None

    # ---- sources ---- #
    if src is None:
        for cid in ("collection_stopped", "sources_failing", "sources_silent", "receivers_retrying",
                    "source_reads_refused"):
            out[cid] = _NOT_EVALUATED
    else:
        stopped = (
            inp.background_started and not snap.demo_active and inp.setup_complete
            and inp.polling_enabled and not inp.kill_switch and src.collection.pull_sources >= 1
            and inp.poller_alive is False and _pair_held(st.poller_dead_since, snap.mono)
        )
        out["collection_stopped"] = _Hold({}) if stopped else None
        failing = [(sid, run) for sid, run in st.source_runs.items() if run[2] >= 2]
        if failing:
            failing.sort(key=lambda item: item[1][1] or "")
            reason = next((inp.source_reasons.get(sid) for sid, _r in failing if inp.source_reasons.get(sid)), None)
            out["sources_failing"] = _Hold({"count": len(failing), "reason": reason},
                                           data_since=failing[0][1][1])
        else:
            out["sources_failing"] = None
        if inp.silent_since:
            onsets = sorted(v for v in inp.silent_since.values() if v)
            out["sources_silent"] = _Hold({"count": len(inp.silent_since)},
                                          data_since=onsets[0] if onsets else None)
        else:
            out["sources_silent"] = None
        retrying = []
        for sid, onset in st.receiver_onsets.items():
            started_dt = parse_iso(onset)
            if started_dt is not None and (snap.now - started_dt).total_seconds() >= RECEIVER_RETRY_SECONDS:
                retrying.append(onset)
        out["receivers_retrying"] = _Hold({"count": len(retrying)}, data_since=min(retrying)) if retrying else None
        refused = src.reads_refused_sources_1h
        out["source_reads_refused"] = _Hold({"count": int(refused)}) if refused else None
    out["polling_off"] = _Hold({}) if not inp.polling_enabled else None

    # ---- background steps allowed to fail (Round 21, FIX-D13): process memory, always
    # evaluated, no dwell (an hour's count is already smoothed), a note never the verdict ---- #
    counts = {name: max(0, int((inp.fail_open_1h or {}).get(name) or 0)) for name in STEP_LABELS}
    skipped = sum(counts.values())
    out["steps_skipped"] = _Hold({"count": skipped, **counts}) if skipped > 0 else None

    # ---- AI and models ---- #
    if ai is None:
        for cid in ("ai_not_ready", "provider_unauthenticated", "provider_quota", "provider_unavailable",
                    "model_errors_high", "budget_reached", "budget_warning", "events_share_reached",
                    "breaker_open"):
            out[cid] = _NOT_EVALUATED
    else:
        if not inp.ai_readiness_read:
            out["ai_not_ready"] = _NOT_EVALUATED
        elif inp.setup_complete and not snap.demo_active and not ai.runtime_ready:
            out["ai_not_ready"] = _Hold({"provider": ai.runtime_provider})
        else:
            out["ai_not_ready"] = None
        states = {"provider_unauthenticated": ("unauthenticated",), "provider_quota": ("quota_exhausted",),
                  "provider_unavailable": ("unavailable", "unsupported")}
        for cid, wanted in states.items():
            if ai.providers is None:
                out[cid] = _NOT_EVALUATED
                continue
            row = next((p for p in ai.providers if p.state in wanted), None)
            out[cid] = _Hold({"provider": row.provider, "channel": row.channel,
                              "failures": row.consecutive_failures}) if row is not None else None
        out["model_errors_high"] = _Hold({"errors": inp.llm_errors_15m, "calls": inp.llm_calls_15m}) if (
            inp.llm_calls_15m >= MODEL_ERRORS_MIN_CALLS
            and inp.llm_errors_15m / max(1, inp.llm_calls_15m) >= MODEL_ERRORS_RATE) else None
        budget = ai.budget
        if budget is None:
            out["budget_reached"] = out["budget_warning"] = out["events_share_reached"] = _NOT_EVALUATED
        else:
            band = budget.spend.daily_band if budget.spend is not None else None
            out["budget_reached"] = _Hold({"cap_usd": budget.daily_cap_usd}) if (
                budget.budget_enabled and budget.on_exceed == "block" and band == "over") else None
            out["budget_warning"] = _Hold({"fraction": budget.spend.daily_fraction if budget.spend else None}) if (
                band == "warn") else None
            out["events_share_reached"] = _Hold({}, data_since=budget.events_share_reached_at) if (
                budget.events_share_reached) else None
        out["breaker_open"] = _Hold({"count": ai.breaker_open_keys}) if ai.breaker_open_keys > 0 else None
    reasons = inp.degraded_reasons
    if reasons is None:
        out["knowledge_empty"] = out["knowledge_refused"] = _NOT_EVALUATED
    else:
        out["knowledge_empty"] = _Hold({}) if "rag_corpus_empty" in reasons else None
        out["knowledge_refused"] = _Hold({}) if "rag_projection_refused" in reasons else None
    out["kill_switch_on"] = _Hold({}) if inp.kill_switch else None

    # ---- background work ---- #
    if bg is None:
        for cid in ("worker_failing", "jobs_unreadable", "notifications_failing", "chat_busy",
                    "investigations_waiting", "jobs_failed"):
            out[cid] = _NOT_EVALUATED
    else:
        if bg.workers is None:
            out["worker_failing"] = _NOT_EVALUATED
        else:
            holds = []
            for row in bg.workers:
                if row.state != "failing":
                    continue
                holds.append(_Hold(
                    {"worker": row.id, "last_attempt_at": row.last_attempt_at,
                     "last_success_at": row.last_success_at},
                    data_since=st.worker_onsets.get(row.id) or row.last_attempt_at,
                    key=f"worker_failing:{row.id}", link=worker_link(row.id),
                ))
            out["worker_failing"] = holds
        reads = list(st.jobs_reads)
        out["jobs_unreadable"] = _Hold({}) if len(reads) >= 2 and reads[-1][1] and reads[-2][1] else None
        notify = bg.notifications
        out["notifications_failing"] = _Hold({"failed": notify.failed, "sent": notify.sent}) if (
            notify.sent >= NOTIFY_FAILING_MIN_SENDS
            and notify.failed / max(1, notify.sent) >= NOTIFY_FAILING_RATE) else None
        chat = bg.chat
        busy = chat.turns_running >= max(1, chat.global_limit) or chat.refused_global_15m > 0
        out["chat_busy"] = _Hold({"refused": chat.refused_global_15m, "limit": chat.global_limit}) if busy else None
        inv = bg.investigations
        if inv is None:
            out["investigations_waiting"] = _NOT_EVALUATED
        else:
            out["investigations_waiting"] = _Hold({
                "wait_seconds": inv.oldest_queued_seconds, "in_use": inv.slots_in_use, "cap": inv.slots_cap,
            }) if (inv.oldest_queued_seconds or 0) >= QUEUE_WAIT_NOTE_SECONDS else None
        jobs = bg.jobs
        out["jobs_failed"] = _Hold({"count": jobs.failed_24h}) if jobs.readable and jobs.failed_24h > 0 else None

    # ---- live updates ---- #
    if rt is None:
        out["live_updates_full"] = out["live_updates_dropped"] = _NOT_EVALUATED
    else:
        out["live_updates_full"] = _Hold({"evicted": rt.evicted_15m, "max": rt.max_subscribers}) if (
            rt.evicted_15m > 0) else None
        out["live_updates_dropped"] = _Hold({"dropped": rt.dropped_15m}) if rt.dropped_15m > 0 else None

    # ---- caches ---- #
    if caches is None:
        out["cache_unreachable"] = out["cache_memory_only"] = _NOT_EVALUATED
    else:
        cache = caches.cache
        if not cache.configured:
            out["cache_unreachable"] = None
            out["cache_memory_only"] = _Hold({}, data_since=started)
        else:
            out["cache_memory_only"] = None
            if not cache.connected:
                out["cache_unreachable"] = _Hold({"form": "never_connected", "errors": cache.errors_15m},
                                                 data_since=started)
            elif cache.errors_15m >= CACHE_ERRORS_MIN and cache.reachable is False:
                out["cache_unreachable"] = _Hold({"form": "errors", "errors": cache.errors_15m})
            else:
                out["cache_unreachable"] = None
    return out


def _apply_precedence(out: dict[str, Any]) -> None:
    """Health SPEC 4.8.4: a suppressed check is not listed (in place)."""

    def holds(cid: str) -> bool:
        value = out.get(cid)
        return isinstance(value, _Hold) or (isinstance(value, list) and bool(value))

    if any(holds(c) for c in ("provider_unauthenticated", "provider_quota", "provider_unavailable")):
        out["model_errors_high"] = None
    if holds("ai_not_ready") and holds("provider_unauthenticated"):
        ready_provider = str(out["ai_not_ready"].args.get("provider") or "").lower()
        if ready_provider and ready_provider == str(out["provider_unauthenticated"].args.get("provider") or "").lower():
            out["provider_unauthenticated"] = None
    if holds("store_unreachable"):
        out["store_slow"] = None
        out["api_errors_high"] = None
    if holds("background_off"):
        out["collection_stopped"] = None


def assess(
    snapshot: HealthSnapshot,
    *,
    demo_active: bool,
    previous: AssessState,
    now: datetime,
) -> tuple[list[HealthCheck], list[HealthSectionState], AssessState]:
    """The unfiltered checks that hold (unhealthy, degraded, note; catalogue order within
    a severity), the eight section states and the next state. Pure."""
    state = _merge_observations(snapshot, previous)
    out = _evaluate(snapshot, state, previous.held)
    _apply_precedence(out)
    checks: list[HealthCheck] = []
    since = dict(previous.since)
    held: set[str] = set()
    now_iso = iso(now)
    for spec in CATALOGUE:
        value = out.get(spec.id, _NOT_EVALUATED)
        if value is _NOT_EVALUATED:
            # Not evaluated: keep this check's observed onsets as they were.
            held |= {k for k in previous.held if k == spec.id or k.startswith(spec.id + ":")}
            continue
        holds = value if isinstance(value, list) else ([value] if isinstance(value, _Hold) else [])
        keys_now = set()
        for hold in holds:
            key = hold.key or spec.id
            keys_now.add(key)
            severity = spec.severity
            if spec.id == "store_in_memory" and demo_active:
                severity = "note"
            data_since = parse_iso(hold.data_since) if hold.data_since else None
            if data_since is not None:
                # The data's own time, to the second like every time on the wire.
                since_at, basis = iso(data_since), "data"
            else:
                since_at = since.get(key) or now_iso
                basis = "observed"
                since[key] = since_at
            held.add(key)
            checks.append(HealthCheck(
                id=spec.id,  # type: ignore[arg-type]
                key=key,
                severity=severity,  # type: ignore[arg-type]
                section=spec.section,  # type: ignore[arg-type]
                args=dict(hold.args),
                withheld=False,
                title=check_title(spec.id, hold.args),
                detail=check_detail(spec.id, hold.args, now),
                since=since_at,
                since_basis=basis,  # type: ignore[arg-type]
                link=(hold.link or spec.link),  # type: ignore[arg-type]
            ))
        # Drop the onsets of keys of this check that no longer hold (or hold on data).
        for key in [k for k in since if k == spec.id or k.startswith(spec.id + ":")]:
            if key not in keys_now:
                since.pop(key, None)
        for check in checks:
            if check.id == spec.id and check.since_basis == "data":
                since.pop(check.key, None)
    rank = {"unhealthy": 0, "degraded": 1, "note": 2}
    checks.sort(key=lambda c: (rank[c.severity], _ORDER[c.id], c.key))
    state.since = since
    state.held = frozenset(held)
    return checks, section_states(checks, snapshot.unknowns), state


def section_states(checks: list[HealthCheck], unknowns: list[HealthUnknown]) -> list[HealthSectionState]:
    """Health SPEC 4.8.5 (``hidden`` is applied by the viewer filter)."""
    out = []
    for section in SECTION_IDS:
        mine = [c for c in checks if c.section == section]
        if any(c.severity == "unhealthy" for c in mine):
            word = "failed"
        elif any(c.severity == "degraded" for c in mine):
            word = "attention"
        elif any(u.section == section and u.blocks_checks for u in unknowns):
            word = "not_measured"
        else:
            word = "ok"
        out.append(HealthSectionState(id=section, state=word))  # type: ignore[arg-type]
    return out


def verdict_of(checks: list[HealthCheck]) -> str:
    if any(c.severity == "unhealthy" for c in checks):
        return "unhealthy"
    if any(c.severity == "degraded" for c in checks):
        return "degraded"
    return "healthy"


def summary_sentence(checks: list[HealthCheck], unknowns: list[HealthUnknown]) -> str:
    """Health SPEC 5.6."""
    verdict = verdict_of(checks)
    k = len(unknowns)
    tail = f" {k} could not be measured." if k else ""
    if verdict == "healthy":
        if not k:
            return "Every check passed."
        if any(u.blocks_checks for u in unknowns):
            return f"Every check that could be run passed.{tail}"
        return f"Every check passed.{tail}"
    n_bad = sum(1 for c in checks if c.severity == "unhealthy")
    n_deg = sum(1 for c in checks if c.severity == "degraded")
    if verdict == "degraded":
        head = _plural(n_deg, "1 check needs attention.", "{n} checks need attention.")
        return head + tail
    head = _plural(n_bad, "1 check failed.", "{n} checks failed.")
    if n_deg:
        head += " " + _plural(n_deg, "1 more needs attention.", "{n} more need attention.")
    return head + tail


def build_summary(
    snapshot: HealthSnapshot, checks: list[HealthCheck], sections: list[HealthSectionState],
) -> HealthSummary:
    return HealthSummary(
        verdict=verdict_of(checks),  # type: ignore[arg-type]
        sentence=summary_sentence(checks, snapshot.unknowns),
        sections=sections,
        checks=checks,
        unknowns=list(snapshot.unknowns),
        instance=snapshot.instance,
        started_at=snapshot.started_at,
        generated_at=iso(snapshot.now),
    )


# --------------------------------------------------------------------------- #
# The viewer filter (HEALTH-D9, health SPEC 4.4 and 5.5 step 5)
# --------------------------------------------------------------------------- #
Allows = Callable[[str, str], bool]


def _allowed_all(allows: Allows, pairs: tuple[tuple[str, str], ...]) -> bool:
    return all(allows(resource, action) for resource, action in pairs)


def _open_detail(link: str | None, allows: Allows) -> str:
    """ "Open {page} for the detail." when the viewer may open the link's page."""
    if not link or link.startswith("#/settings?s=health"):
        return ""
    page = LINK_PAGES.get(link)
    if page is None:
        return ""
    name, grant = page
    if grant is not None and not allows(*grant):
        return ""
    return f"Open {name} for the detail."


def filter_check(check: HealthCheck, allows: Allows) -> HealthCheck | None:
    """The check as this viewer sees it, or ``None`` (a note whose grant the viewer
    lacks)."""
    spec = SPECS.get(check.id)
    if spec is None or not spec.grants or _allowed_all(allows, spec.grants):
        return check
    if spec.severity == "note" and spec.grant_mode == "all":
        return None
    if spec.grant_mode == "all":
        link = check.link
        if check.key != check.id:
            # A check held once per item (one per worker) names its item in its key and
            # its link: both turn neutral, the link to the section's group, and
            # ``filter_for_viewer`` numbers the keys (``worker_failing:1``, ``:2``).
            link = spec.link or anchor(spec.section)
        return check.model_copy(update={
            "withheld": True, "args": {}, "title": spec.neutral_title or check.title,
            "detail": _open_detail(link, allows), "key": check.id, "link": link,
        })
    detail = _open_detail(check.link, allows)
    keep = {} if not spec.withheld_args else {
        k: v for k, v in check.args.items() if k not in spec.withheld_args}
    return check.model_copy(update={"withheld": True, "args": keep, "detail": detail})


def restrictions(allows: Allows) -> list[str]:
    out: list[str] = []
    if not allows("sources", "read"):
        out.append("source_rows")
    if not allows("models", "read"):
        out.append("providers")
        out.append("budget")
    if not (allows("models", "read") and allows("cost", "view")):
        out.append("spend")
    if not allows("cases", "read"):
        out.append("investigations")
    if not allows("automation", "read"):
        out.append("workers")
    if not allows("audit", "view"):
        out.append("audit")
    if not allows("settings", "manage"):
        out.append("runtime_versions")
    order = ("source_rows", "providers", "budget", "spend", "investigations", "workers", "audit",
             "runtime_versions")
    return [r for r in order if r in out]


def filter_for_viewer(health: RuntimeHealth, allows: Allows) -> RuntimeHealth:
    """``health`` (the shared, unfiltered reading) as one viewer may read it."""
    view = health.model_copy(deep=True)
    restricted = restrictions(allows)
    if "runtime_versions" in restricted:
        view.application.python_version = None
        view.application.python_implementation = None
        view.application.libraries = {}
    if "source_rows" in restricted:
        view.sources.rows = None
    if "providers" in restricted:
        view.ai.runtime_provider = None
        view.ai.providers = None
    if "budget" in restricted:
        view.ai.budget = None
    elif "spend" in restricted and view.ai.budget is not None:
        view.ai.budget.spend = None
    if "investigations" in restricted:
        view.background.investigations = None
    if "workers" in restricted:
        view.background.workers = None
    if "audit" in restricted:
        view.audit = None
    checks: list[HealthCheck] = []
    numbered: dict[str, int] = {}
    for original in view.summary.checks:
        check = filter_check(original, allows)
        if check is None:
            continue
        if check.withheld and original.key != original.id:
            numbered[check.id] = numbered.get(check.id, 0) + 1
            check.key = f"{check.id}:{numbered[check.id]}"
        checks.append(check)
    view.summary.checks = checks
    if "audit" in restricted:
        view.summary.sections = [
            HealthSectionState(id=s.id, state="hidden") if s.id == "audit" else s
            for s in view.summary.sections
        ]
    view.restricted = restricted  # type: ignore[assignment]
    view.history = filter_history(view.history, restricted)
    return view


#: The trend series a restriction withholds (HEALTH-D9): the running investigations
#: need ``cases:read`` like the block they come from.
HISTORY_RESTRICTED: dict[str, tuple[str, ...]] = {
    "investigations": ("investigations_running",),
}


def filter_history(history: Any, restricted: Iterable[str]) -> Any:
    """``history`` without the series this viewer may not read (left out, so the other
    series keep their equal lengths). ``None`` stays ``None``."""
    if history is None:
        return None
    drop = {name for r in restricted for name in HISTORY_RESTRICTED.get(r, ())}
    if not drop or not (drop & set(history.series)):
        return history
    return history.model_copy(update={
        "series": {name: points for name, points in history.series.items() if name not in drop}})


# --------------------------------------------------------------------------- #
# The support summary (HEALTH-D11, health SPEC 5.7)
# --------------------------------------------------------------------------- #
def _platform_token(value: str) -> str:
    from ..models_health import SUPPORT_PLATFORMS

    return value if value in SUPPORT_PLATFORMS else "other"


def support_payload(view: RuntimeHealth, allows: Allows) -> dict[str, Any]:
    """The support summary as a plain dictionary, from the viewer's filtered reading
    (so it withholds exactly what the page withholds, A24). Ids, enums, counts,
    durations, versions and timestamps only."""
    app, store, src, ai, bg = view.application, view.store, view.sources, view.ai, view.background
    rt, caches, audit, summary = view.realtime, view.caches, view.audit, view.summary
    payload: dict[str, Any] = {
        "schema": 1,
        "generated_at": summary.generated_at,
        "instance": summary.instance,
        "demo_active": view.demo_active,
        "product": {
            "version": app.version, "release_channel": app.release_channel,
            "commit_sha": (app.commit_sha or "unknown")[:12] if app.commit_sha != "unknown" else "unknown",
            "build_time": app.build_time if app.build_time and app.build_time != "unknown" else None,
            "provenance_complete": app.provenance_complete,
        },
        "runtime": {
            "python_version": app.python_version,
            "python_implementation": app.python_implementation,
            "libraries": dict(app.libraries),
            "platform": _platform_token(app.platform),
            "uptime_seconds": app.uptime_seconds, "background_started": app.background_started,
            "threads": app.threads, "asyncio_tasks": app.asyncio_tasks,
            "open_files": app.open_files, "open_files_limit": app.open_files_limit,
        },
        "verdict": {
            "verdict": summary.verdict,
            "sections": [{"id": s.id, "state": s.state} for s in summary.sections],
            "checks": [{"id": c.id, "severity": c.severity, "since": c.since,
                        "since_basis": c.since_basis} for c in summary.checks],
            "unknowns": [{"id": u.id} for u in summary.unknowns],
        },
        "process": {
            "rss_bytes": app.memory.rss_bytes, "peak_rss_bytes": app.memory.peak_rss_bytes,
            "limit_bytes": app.memory.limit_bytes, "limit_source": app.memory.limit_source,
            "cgroup_usage_bytes": app.memory.cgroup_usage_bytes,
            "cpu_percent_1m": app.cpu.percent_1m, "cores": app.cpu.cores,
            "event_loop_p99_ms": app.event_loop.p99_ms, "event_loop_worst_ms": app.event_loop.worst_ms,
            "event_loop_samples": app.event_loop.samples,
            "data_volume_free_fraction": app.data_volume.free_fraction if app.data_volume else None,
        },
        "api": app.api.model_dump(mode="json"),
        "store": {
            "backend": store.backend, "store_type": store.store_type, "persistent": store.persistent,
            "top_bar": store.top_bar, "reachable": store.reachable, "latency_ms": store.latency_ms,
            "latency_p95_ms_5m": store.latency_p95_ms_5m, "slow_probes": store.slow_probes,
            "probes": store.probes, "schema_migration": store.schema_migration.state,
            "sizes": None if store.sizes is None else {
                "cases": store.sizes.cases, "audit_rows": store.sizes.audit_rows,
                "usage_rows": store.sizes.usage_rows, "kv_documents": store.sizes.kv_documents,
                "knowledge_chunks": store.sizes.knowledge_chunks, "approximate": store.sizes.approximate,
            },
        },
        "sources": {
            "total": src.total, "enabled": src.enabled, "failing": src.failing, "silent": src.silent,
            "retrying": src.retrying, "reads_refused_sources_1h": src.reads_refused_sources_1h,
            "events_per_min": src.events_per_min, "events_24h": src.events_24h,
            "worst_last_event_seconds": src.worst_last_event_seconds,
            "collection_running": src.collection.running,
            "collection_paused_reason": src.collection.paused_reason,
            "interval_seconds": src.collection.interval_seconds,
            "rows": None if src.rows is None else [
                {"n": i + 1, "source_type": r.source_type, "kind": r.kind, "enabled": r.enabled,
                 "state": r.state, "poll_error_kind": r.poll_error_kind, "lag_seconds": r.lag_seconds,
                 "events_per_min": r.events_per_min, "reads_granted_1h": r.reads_granted_1h,
                 "reads_waited_1h": r.reads_waited_1h, "reads_refused_1h": r.reads_refused_1h}
                for i, r in enumerate(src.rows)
            ],
        },
        "ai": {
            "runtime_ready": ai.runtime_ready,
            "providers": None if ai.providers is None else [
                {"provider": p.provider, "channel": p.channel, "state": p.state,
                 "consecutive_failures": p.consecutive_failures,
                 "last_failure_class": p.last_failure_class or None}
                for p in ai.providers
            ],
            "breaker_enforcing": ai.breaker_enforcing, "breaker_open_keys": ai.breaker_open_keys,
            "calls": {k: v for k, v in ai.calls.model_dump(mode="json").items() if k != "scope"},
            "budget": None if ai.budget is None else {
                "budget_enabled": ai.budget.budget_enabled, "on_exceed": ai.budget.on_exceed,
                "events_share_reached": ai.budget.events_share_reached,
            },
            "spend": None if (ai.budget is None or ai.budget.spend is None) else {
                "daily_band": ai.budget.spend.daily_band, "daily_fraction": ai.budget.spend.daily_fraction,
            },
        },
        "background": {
            "workers": None if bg.workers is None else [
                {"id": w.id, "state": w.state, "paused_reason": w.paused_reason, "cadence": w.cadence,
                 "failing": w.state == "failing"}
                for w in bg.workers
            ],
            "jobs": {k: v for k, v in bg.jobs.model_dump(mode="json").items()
                     if k not in ("scope", "by_kind")},
            "investigations": None if bg.investigations is None else {
                k: v for k, v in bg.investigations.model_dump(mode="json").items() if k != "scope"},
            "chat": {k: v for k, v in bg.chat.model_dump(mode="json").items() if k != "scope"},
            "notifications": {k: v for k, v in bg.notifications.model_dump(mode="json").items()
                              if k != "scope"},
        },
        "realtime": {k: v for k, v in rt.model_dump(mode="json").items() if k != "scope"},
        "caches": {
            "backend": caches.cache.backend, "configured": caches.cache.configured,
            "connected": caches.cache.connected, "reachable": caches.cache.reachable,
            "hit_rate": caches.cache.hit_rate,
            "families": [{"family": f.family, "reads": f.reads, "hits": f.hits} for f in caches.cache.families],
            "enrichment": caches.enrichment.model_dump(mode="json"),
        },
        "audit": None if audit is None else {
            "writes_15m": audit.writes_15m, "failed_15m": audit.failed_15m,
            "writes_1h": audit.writes_1h, "failed_1h": audit.failed_1h,
            "failed_since_start": audit.failed_since_start, "view_rows_dropped": audit.view_rows_dropped,
        },
        "redactions": 0,
    }
    return payload


class _Walk:
    def __init__(self) -> None:
        self.redactions = 0

    def value(self, value: Any, tp: Any, meta: tuple[Any, ...] = ()) -> Any:
        origin = get_origin(tp)
        if origin is typing.Annotated:
            base, *extra = get_args(tp)
            return self.value(value, base, tuple(meta) + tuple(extra))
        if origin in (typing.Union, types.UnionType):
            if value is None:
                return None
            arms = [a for a in get_args(tp) if a is not type(None)]
            return self.value(value, arms[0], meta) if arms else value
        if origin is typing.Literal:
            if value in get_args(tp):
                return value
            self.redactions += 1
            return get_args(tp)[0]
        if origin is list:
            (item_tp,) = get_args(tp) or (Any,)
            return [self.value(v, item_tp) for v in (value or [])]
        if origin is dict:
            key_tp, val_tp = get_args(tp)
            out = {}
            for k, v in (value or {}).items():
                if not self._ok(k, key_tp):
                    self.redactions += 1
                    continue
                out[k] = self.value(v, val_tp)
            return out
        if isinstance(tp, type) and issubclass(tp, BaseModel):
            if not isinstance(value, Mapping):
                return value
            out = dict(value)
            for name, info in tp.model_fields.items():
                key = info.alias or name
                if key in out:
                    out[key] = self.value(out[key], info.annotation, tuple(info.metadata))
            return out
        if tp is str:
            pattern = next((m for m in meta if isinstance(m, SupportPattern)), None)
            if isinstance(value, str) and pattern is not None and pattern.matches(value):
                return value
            self.redactions += 1
            return (pattern.fallback if pattern is not None and pattern.fallback else "redacted")
        return value

    def _ok(self, key: Any, key_tp: Any) -> bool:
        if not isinstance(key, str):
            return False
        meta: tuple[Any, ...] = ()
        if get_origin(key_tp) is typing.Annotated:
            key_tp, *extra = get_args(key_tp)
            meta = tuple(extra)
        pattern = next((m for m in meta if isinstance(m, SupportPattern)), None)
        return key_tp is str and pattern is not None and pattern.matches(key)


def walk_support(payload: dict[str, Any]) -> dict[str, Any]:
    """Check every key and value of ``payload`` against its declared pattern: a value
    that does not match becomes ``"redacted"`` (or its set's ``other``), an entry with a
    bad key is dropped, each counted in ``redactions`` (HEALTH-D11)."""
    walker = _Walk()
    cleaned = walker.value(payload, HealthSupportSummary)
    cleaned["redactions"] = int(payload.get("redactions") or 0) + walker.redactions
    return cleaned


def support_summary(view: RuntimeHealth, allows: Allows) -> HealthSupportSummary:
    """The Copy diagnostics summary for this viewer (health SPEC 5.7)."""
    return HealthSupportSummary.model_validate(walk_support(support_payload(view, allows)))


def unpatterned_support_fields() -> list[str]:
    """Every string field or dictionary key of :class:`HealthSupportSummary` that
    declares no :class:`SupportPattern` (the import-time test asserts it is empty)."""
    missing: list[str] = []

    def visit(tp: Any, meta: tuple[Any, ...], path: str) -> None:
        origin = get_origin(tp)
        if origin is typing.Annotated:
            base, *extra = get_args(tp)
            visit(base, tuple(meta) + tuple(extra), path)
            return
        if origin in (typing.Union, types.UnionType):
            for arm in get_args(tp):
                if arm is not type(None):
                    visit(arm, meta, path)
            return
        if origin is typing.Literal:
            return
        if origin is list:
            visit(get_args(tp)[0], (), path + "[]")
            return
        if origin is dict:
            key_tp, val_tp = get_args(tp)
            key_meta: tuple[Any, ...] = ()
            if get_origin(key_tp) is typing.Annotated:
                key_tp, *extra = get_args(key_tp)
                key_meta = tuple(extra)
            if not any(isinstance(m, SupportPattern) for m in key_meta):
                missing.append(path + "{key}")
            visit(val_tp, (), path + "{}")
            return
        if isinstance(tp, type) and issubclass(tp, BaseModel):
            for name, info in tp.model_fields.items():
                visit(info.annotation, tuple(info.metadata), f"{path}.{name}" if path else name)
            return
        if tp is str and not any(isinstance(m, SupportPattern) for m in meta):
            missing.append(path)

    visit(HealthSupportSummary, (), "")
    return missing


def ensure_catalogue() -> None:
    """Fail loudly at import if the catalogue and the models drift."""
    ids = tuple(spec.id for spec in CATALOGUE)
    assert ids == HEALTH_CHECK_IDS, "the check catalogue and HealthCheckId differ"
    assert set(CHECK_ARGS) == set(ids), "CHECK_ARGS does not cover every check"
    for spec in CATALOGUE:
        assert spec.link is None or spec.link in HEALTH_LINKS, spec.id
    for link in LINK_PAGES:
        assert link in HEALTH_LINKS, link
    for value in WORKER_LINKS.values():
        assert value in HEALTH_LINKS, value


ensure_catalogue()


def _finite(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


__all__ = [
    "API_ERRORS_MIN_REQUESTS", "API_ERRORS_RATE", "AUDIT_FAILING_MIN", "AssessState",
    "CACHE_ERRORS_MIN", "CATALOGUE", "CHECK_ARGS", "CHECK_GRANTS", "CheckSpec",
    "DISK_DEGRADED_BYTES", "DISK_DEGRADED_FRACTION", "DISK_UNHEALTHY_BYTES",
    "DISK_UNHEALTHY_FRACTION", "FILES_CLEAR_FRACTION", "FILES_DEGRADED_FRACTION",
    "HEALTH_CHECK_IDS", "HEALTH_LINKS", "HISTORY_RESTRICTED", "HealthInputs", "HealthSnapshot", "LINK_PAGES",
    "LOOP_DEGRADED_MS", "LOOP_UNHEALTHY_MS", "MEMORY_DEGRADED_FRACTION",
    "MEMORY_UNHEALTHY_FRACTION", "MODEL_ERRORS_MIN_CALLS", "MODEL_ERRORS_RATE",
    "NOTIFY_FAILING_MIN_SENDS", "NOTIFY_FAILING_RATE", "ProbeResult", "QUEUE_WAIT_NOTE_SECONDS",
    "RECEIVER_RETRY_SECONDS", "SECTION_IDS", "SPECS", "STORE_SLOW_MIN", "STORE_SLOW_MS",
    "UNKNOWN_REASONS", "WORKER_LABELS", "anchor", "assess", "build_summary", "check_detail",
    "check_title", "filter_check", "filter_for_viewer", "filter_history", "restrictions", "section_states",
    "summary_sentence", "support_payload", "support_summary", "unknown",
    "unpatterned_support_fields", "verdict_of", "walk_support", "worker_label",
]

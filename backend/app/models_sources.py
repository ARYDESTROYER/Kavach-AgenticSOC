"""Wire models of the source test, the source page and the key check (Round 19 SRC,
sources SPEC 4.8).

Kept apart from ``app.models`` so the shared contract file only gains what other
packages read. Every string a check carries is either a fixed sentence or a value
quoted into one by ``engine.source_test.quote`` (#9): the Console renders them as text.
``SourceUpsert`` stays in ``api/routes.py``.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

SourceTestStatus = Literal["pass", "warn", "fail", "not_permitted", "skipped", "info"]
SourceTestGroup = Literal["connection", "identity", "indices", "data", "preview", "receiver"]
SOURCE_TEST_STATUSES: tuple[str, ...] = ("pass", "warn", "fail", "not_permitted", "skipped", "info")

#: A pattern an Add flow "Check pattern" may try (no space, quote, slash or the other
#: characters Elasticsearch refuses in an index name).
PatternText = Annotated[str, Field(pattern=r'^[^\s"\\/?<>|#]{1,256}$')]


class SourceTestOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    window: Literal["15m", "1h", "24h", "7d"] = "24h"
    sample_size: Literal[5, 20, 50] = 5
    sample_view: Literal["read", "excluded"] = "read"
    scope_filters: bool = True
    #: ``""`` is an un-fed source's synthetic feed; an unknown id answers 422.
    feed_id: str | None = Field(None, max_length=128)
    #: Rule 2 for a draft with a blank URL: "This deployment's Elasticsearch connection".
    use_deployment: bool = False
    #: Replaces the feed patterns for one C6 check (the Add flow's "Check pattern").
    patterns: list[PatternText] | None = Field(None, max_length=10)


class SourceTestRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    run_id: str | None = Field(None, pattern=r"^[0-9a-f]{32}$")
    group: SourceTestGroup
    check: str | None = Field(None, pattern=r"^(C(1[0-8]|[1-9]|2[1-4])|R[1-6])$")
    source_id: str | None = Field(None, max_length=128)
    source_type: str | None = Field(None, max_length=64)
    config: dict[str, Any] = Field(default_factory=dict)
    secrets: dict[str, str | None] = Field(default_factory=dict)
    options: SourceTestOptions = Field(default_factory=SourceTestOptions)


class SourceTestCall(BaseModel):
    """One request a check sent: no secret, the body at most 8 KiB."""

    method: str
    path: str
    body: Any = None
    duration_ms: int
    status: int | None = None
    timed_out: bool = False


class SourceTestFix(BaseModel):
    kind: Literal["set_time_field", "set_feed_role", "set_mapping", "set_severity_scale", "set_pattern"]
    feed_id: str | None = None
    #: The mapping key for ``set_mapping`` (``user_field``...), else None.
    field: str | None = None
    value: str | float
    label: str


class SourceTestCheck(BaseModel):
    id: str
    group: SourceTestGroup
    title: str
    status: SourceTestStatus
    summary: str = Field(max_length=400)
    remediation: str | None = None
    evidence: dict[str, Any] = Field(default_factory=dict)
    calls: list[SourceTestCall] = Field(default_factory=list)
    fixes: list[SourceTestFix] = Field(default_factory=list)
    duration_ms: int = 0


class SourceTestSuggestions(BaseModel):
    time_field: str | None = None
    roles: dict[str, Literal["alerts", "events"]] = Field(default_factory=dict)
    mappings: dict[str, str] = Field(default_factory=dict)
    severity_scale_max: float | None = None
    patterns: list[str] = Field(default_factory=list)


class SourceTestGroupResult(BaseModel):
    run_id: str
    group: SourceTestGroup
    source_id: str | None
    source_name: str
    source_type: str
    endpoint: str | None
    draft: bool
    demo: bool
    started_at: str
    finished_at: str
    duration_ms: int
    checks: list[SourceTestCheck]
    feeds_tested: list[str] = Field(default_factory=list)
    feeds_more: int = 0
    stop: bool = False
    stop_reason: str | None = None
    stored: bool = False
    suggestions: SourceTestSuggestions | None = None


class SourceTestCheckStored(BaseModel):
    """A check as the run registry and the KV keep it: no samples, values, names or
    calls; ``metrics`` holds numbers and flags only."""

    id: str
    group: SourceTestGroup
    title: str
    status: SourceTestStatus
    summary: str
    remediation: str | None = None
    duration_ms: int = 0
    metrics: dict[str, bool | int | float | None] = Field(default_factory=dict)


class SourceTestReport(BaseModel):
    schema_version: int = 1
    source_id: str
    run_id: str
    actor: str
    started_at: str
    finished_at: str
    source_type: str
    endpoint: str | None
    config_hash: str
    complete: bool
    overall: Literal["ready", "warnings", "problems", "incomplete"]
    counts: dict[str, int]
    checks: list[SourceTestCheckStored]
    #: ``{check, at, actor}`` when one check was re-run into this report.
    last_rerun: dict[str, str] | None = None


class SourceKeyPosture(BaseModel):
    status: Literal["ok", "too_powerful", "unknown"]
    reasons: list[str] = Field(default_factory=list)
    sentence: str = ""
    checked_at: str | None = None
    via: Literal["test", "check", "save"] = "check"


class ReceiverStatus(BaseModel):
    state: Literal["not_started", "running", "listening", "retrying", "stopped", "route"]
    since: str | None = None
    error: str | None = None
    restarts: int = 0
    bound: str | None = None
    auth_failures: int = 0


class ReceiverParseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_id: str | None = Field(None, max_length=128)
    source_type: str | None = Field(None, max_length=64)
    config: dict[str, Any] = Field(default_factory=dict)
    payload: str = Field(max_length=262_144)
    content_type: str | None = Field(None, max_length=200)
    #: Round 21 (SRC-D21): the severity ladder maximum a draft would declare, so the
    #: preview projects severity as the saved source will. A Console sends it only to a
    #: server whose manifests carry presets (an older server forbids extra fields).
    severity_scale_max: float | None = Field(None, gt=0, allow_inf_nan=False)


class ReceiverParseResult(BaseModel):
    format: str
    records: int
    events: list[dict[str, Any]]
    suggestions: dict[str, str] = Field(default_factory=dict)
    truncated: bool
    error: str | None = None


class SourceVolumeBucket(BaseModel):
    start: str
    count: int
    usual_low: int | None = None
    usual_mid: int | None = None
    usual_high: int | None = None
    alerts: int | None = None
    events: int | None = None


class SourceFinding(BaseModel):
    level: Literal["error", "warning"]
    code: str
    sentence: str


class SourceInsights(BaseModel):
    source_id: str
    generated_at: str
    demo: bool
    #: ``{available, reason, unit: "ingested"|"held", buckets: [SourceVolumeBucket]
    #: (168 hourly, oldest first), total_24h, total_7d, history_days, role_split}``
    volume: dict[str, Any]
    #: ``{available, reason, ticks, success, partial, failure, at_least,
    #: last_failure_at, last_failure, hourly[24]}``
    polls: dict[str, Any]
    #: ``{available, reason, zone, opened_7d, open_now, event_activity_open,
    #: auto_closed_7d, by_verdict, per_day[7], by_origin}``
    cases: dict[str, Any]
    #: ``{feed_id, pattern, label, role, enabled, auto_investigate, interval_s,
    #: cursor_key, cursor_millis, lag_seconds, held_back, cursor_ahead_seconds}``; Round 21
    #: (FIX-D6, FIX-D5): ``held_back`` is ``{count, at_least, latest_at, checked_at}`` or
    #: ``null`` (not counted since the backend started, an IGNORE row, a Demo row) and
    #: ``cursor_ahead_seconds`` how far the stored read position is ahead of now (``null``
    #: unless more than a minute).
    feeds: list[dict[str, Any]]
    #: ``{finished_at, overall, counts, config_hash, stale, hosts_24h, hosts_quiet}``
    last_test: dict[str, Any] | None = None
    key_posture: SourceKeyPosture | None = None
    receiver: ReceiverStatus | None = None

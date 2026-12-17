"""Wire models of hunting (Round 20 HUNT, HUNT SPEC 4.4).

Kept apart from ``app.models`` (the ``models_sources.py`` pattern): it imports nothing
from ``app.models``, which gains only the line ``ChatResponse.hunt`` from here. Every
string a model, a log or a person supplied is plain data (#9) and is cut to its bound by
the code that builds these models (``agents/chat_hunt.py``); the bounds below are counted
in characters and enforced again by the validators.

Part 1 (HUNT-07) holds the hunt outcome of a chat answer; part 2 adds the daily event
review's models (the schedule, the read plan, reports, leads, suppressions and metrics). The
plan itself is ``config.HuntingConfig`` (a stored setting), imported here for the schedule.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from .config import HuntingConfig

#: The four outcomes of a hunt (HUNT SPEC 4.10.2, 4.12.2). A fifth state is never read.
HuntState = Literal["validated", "invalidated", "inconclusive", "failed_no_data"]
HUNT_STATES: tuple[str, ...] = ("validated", "invalidated", "inconclusive", "failed_no_data")

HYPOTHESIS_CHARS = 300
MAX_OUTCOME_MITRE = 8
MAX_OUTCOME_FINDINGS = 12
MAX_OUTCOME_DATA_GAPS = 8
MAX_GAP_FIELDS = 8
GAP_SOURCE_CHARS = 120
GAP_FIELD_CHARS = 64
MAX_CODE_OUTCOMES = 6
HUNT_ID_CHARS = 64
#: ``tN.aK`` or ``tN.aK#rowM`` (an artifact of this turn, optionally one of its rows).
FINDING_REF_PATTERN = r"^t[1-9][0-9]{0,2}\.a[1-9][0-9]{0,2}(?:#row[1-9][0-9]{0,3})?$"


class HuntHypothesis(BaseModel):
    """ABLE: actor, behaviour, location, evidence. ``behavior`` is the wire key; the
    Console shows it as "Behaviour" and the header parser reads ``behaviour`` too."""

    model_config = ConfigDict(extra="ignore")

    actor: str = Field(default="", max_length=HYPOTHESIS_CHARS)
    behavior: str = Field(default="", max_length=HYPOTHESIS_CHARS)
    location: str = Field(default="", max_length=HYPOTHESIS_CHARS)
    evidence: str = Field(default="", max_length=HYPOTHESIS_CHARS)


class HuntDataGap(BaseModel):
    """A source the hunt could not read for lack of data, with the fields it lacks (an
    empty list: the source, or no source, holds the record kind at all)."""

    model_config = ConfigDict(extra="ignore")

    source: str = Field(max_length=GAP_SOURCE_CHARS)
    fields: list[str] = Field(default_factory=list, max_length=MAX_GAP_FIELDS)


class HuntCodeOutcome(BaseModel):
    """The outcome code computed for one ``run_hunt`` call of the turn."""

    model_config = ConfigDict(extra="ignore")

    hunt_id: str = Field(max_length=HUNT_ID_CHARS)
    state: HuntState


class HuntOutcome(BaseModel):
    """A hypothesis hunt's outcome as the answer states it (HUNT-07, HUNT SPEC 4.10.3).

    ``state`` is the model's reading, so the Console marks it as the assistant's. When
    the turn ran ``run_hunt``, ``code_outcomes`` holds what code computed for each run
    and ``matches_code`` says whether the stated state equals every one of them (``None``
    when no ``run_hunt`` ran)."""

    model_config = ConfigDict(extra="ignore")

    state: HuntState
    hypothesis: HuntHypothesis = Field(default_factory=HuntHypothesis)
    mitre: list[str] = Field(default_factory=list, max_length=MAX_OUTCOME_MITRE)
    findings: list[str] = Field(default_factory=list, max_length=MAX_OUTCOME_FINDINGS)
    data_gaps: list[HuntDataGap] = Field(default_factory=list, max_length=MAX_OUTCOME_DATA_GAPS)
    code_outcomes: list[HuntCodeOutcome] = Field(default_factory=list, max_length=MAX_CODE_OUTCOMES)
    matches_code: bool | None = None


# --------------------------------------------------------------------------- #
# The daily event review (Round 20 HUNT part 2, HUNT SPEC 4.4). Every value a log or a
# person supplied (entity values, field names, labels typed by a person) is plain data
# (#9); the code that stores a report cuts each string to its bound first
# (``stores/hunts.py``), so a served report always validates.
# --------------------------------------------------------------------------- #
#: The review's slots by key, in run order (slot numbers 1 to 7).
HUNT_SLOT_KEYS: tuple[str, ...] = ("indicators", "first_seen", "rare", "random", "library_1", "library_2",
                                   "lead_triage")
#: A slot's outcome: a hunt's four, or ``not_run`` with its reason.
HuntSlotOutcome = Literal["validated", "invalidated", "inconclusive", "failed_no_data", "not_run"]
HuntNotRunReason = Literal["read_limit", "time_limit", "off", "no_ready_source", "breaker", "spend_limit"]
HuntBasis = Literal["exact", "at_least", "estimate"]
HuntRunKind = Literal["scheduled", "manual", "demo"]
HuntRunState = Literal["running", "succeeded", "partial", "failed"]
HuntDayState = Literal["claimed", "running", "succeeded", "partial", "failed", "missed"]
HuntScheduleStateName = Literal["off", "on", "paused"]
HuntPausedReason = Literal["owner_lost", "no_sources"]
HuntSkipReason = Literal["no_event_feed", "alerts_only", "health_error", "not_permitted", "deleted", "breaker",
                         "not_browsable", "not_elasticsearch"]
#: The score components of a lead (HUNT SPEC 4.8.4).
HuntComponentName = Literal["indicator", "first_seen", "first_seen_success", "rarity", "library",
                            "fail_then_success", "outside_hours", "busy"]
HUNT_COMPONENTS: tuple[str, ...] = ("indicator", "first_seen", "first_seen_success", "rarity", "library",
                                    "fail_then_success", "outside_hours", "busy")
#: An entity or pair kind: the entity kinds, ``network`` (an address range of a first-seen
#: pair) or ``value`` (a value of the field named beside it, a rare value).
HuntEntityKind = Literal["ip", "user", "host", "domain", "hash", "url", "network", "value"]
#: A lead's state in its reviewed date's lead document, and a person's grade (HUNT SPEC 5.4).
HuntLeadState = Literal["open", "graded", "promoted", "suppressed"]
HuntGrade = Literal["useful", "benign", "not_enough_information"]
HUNT_GRADES: tuple[str, ...] = ("useful", "benign", "not_enough_information")
HUNT_RUN_ID_PATTERN = r"^hunt-[0-9a-f]{12}$"
HUNT_LEAD_ID_PATTERN = r"^hunt-[0-9a-f]{12}\.[0-9a-f]{16}$"
HUNT_LEAD_KEY_PATTERN = r"^[0-9a-f]{16}$"
DATE_PATTERN = r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"

ENTITY_VALUE_CHARS = 256
REF_SOURCE_CHARS = 128
REF_INDEX_CHARS = 160
REF_ID_CHARS = 128
QUERY_TEXT_CHARS = 2_048
QUERY_GRAMMAR_CHARS = 2_000
MAX_QUERY_READ_IDS = 16
COMPONENT_DETAIL_CHARS = 120
MAX_COMPONENTS = 8
MAX_LEAD_METHODS = 6
MAX_LEAD_LABELS = 4
LABEL_CHARS = 120
MAX_LEAD_REFS = 5
AI_NOTE_CHARS = 600
MAX_NOTE_REFS = 3
MAX_MISSING_SOURCES = 8
MAX_MISSING_FIELDS = 8
MAX_STRATUM_FILL = 4
MAX_STRATA = 166
MAX_CANDIDATES = 50
TELEMETRY_SENTENCE_CHARS = 300
MAX_TELEMETRY = 50
SOURCE_NAME_CHARS = 120
FEED_ID_CHARS = 64
FEED_LABEL_CHARS = 80
MAX_SCOPE_FEEDS = 16
MAX_REPORT_SOURCES = 8
MAX_REPORT_SLOTS = 7
MAX_REPORT_LEADS = 40
MAX_REPORT_QUERIES = 56
MAX_PARTIAL_FLAGS = 16
MAX_DAY_RECORDS = 120
SUPPRESSION_LABEL_CHARS = 120
SUPPRESSION_REASON_CHARS = 120


class _Hunt(BaseModel):
    model_config = ConfigDict(extra="ignore")


class HuntEventRef(_Hunt):
    """One event a lead or candidate rests on: re-read by index and id (a native source) or
    from a push ring by id."""

    source_id: str = Field(max_length=REF_SOURCE_CHARS)
    index: str = Field(default="", max_length=REF_INDEX_CHARS)
    id: str = Field(max_length=REF_ID_CHARS)
    at: str | None = None


class HuntQueryText(_Hunt):
    """The first read's query of one slot on one source (every read's query is in its
    ``ES_QUERY`` audit row)."""

    slot: int = Field(ge=1, le=7)
    source_id: str = Field(max_length=REF_SOURCE_CHARS)
    language: Literal["dsl", "kql", "ring"] = "dsl"
    text: str = Field(default="", max_length=QUERY_TEXT_CHARS)
    truncated: bool = False
    grammar: str | None = Field(default=None, max_length=QUERY_GRAMMAR_CHARS)
    first_read_id: str | None = None
    read_ids: list[str] = Field(default_factory=list, max_length=MAX_QUERY_READ_IDS)
    reads: int = 0


class HuntScoreComponent(_Hunt):
    name: HuntComponentName
    points: int = Field(ge=0, le=40)
    detail: str = Field(default="", max_length=COMPONENT_DETAIL_CHARS)


class HuntLeadScore(_Hunt):
    total: int = Field(default=0, ge=0, le=200)
    components: list[HuntScoreComponent] = Field(default_factory=list, max_length=MAX_COMPONENTS)


class HuntEntity(_Hunt):
    """A lead's entity or pair. ``field`` names the field of a ``value`` kind (a rare value)."""

    kind: HuntEntityKind
    value: str = Field(max_length=ENTITY_VALUE_CHARS)
    field: str | None = Field(default=None, max_length=64)
    value_truncated: bool = False


class HuntAiNote(_Hunt):
    """Lead triage's note (REV-08, part 3): model text, shown fenced."""

    text: str = Field(default="", max_length=AI_NOTE_CHARS)
    text_truncated: bool = False
    event_refs: list[HuntEventRef] = Field(default_factory=list, max_length=MAX_NOTE_REFS)
    ungrounded_dropped: int = 0
    reads: int = 0
    cost_usd: float | None = None
    status: Literal["written", "not_triaged"] = "not_triaged"
    not_triaged_reason: Literal["read_limit", "spend_limit", "headroom", "failed", "off"] | None = None


class HuntLead(_Hunt):
    """One lead: one entity (and pair) found by one or more methods (HUNT-D44)."""

    lead_id: str = Field(pattern=HUNT_LEAD_ID_PATTERN)
    lead_key: str = Field(pattern=HUNT_LEAD_KEY_PATTERN)
    methods: list[str] = Field(default_factory=list, max_length=MAX_LEAD_METHODS)
    entity: HuntEntity
    pair: HuntEntity | None = None
    score: HuntLeadScore = Field(default_factory=HuntLeadScore)
    new: bool = True
    earlier_reports: int = 0
    first_report_date: str | None = Field(default=None, pattern=DATE_PATTERN)
    labels: list[str] = Field(default_factory=list, max_length=MAX_LEAD_LABELS)
    event_refs: list[HuntEventRef] = Field(default_factory=list, max_length=MAX_LEAD_REFS)
    refs_dropped: int = 0
    event_total: int = 0
    event_total_basis: Literal["exact", "at_least"] = "exact"
    record_kind: Literal["event"] = "event"
    review_sample: bool = False
    ai_note: HuntAiNote | None = None
    # Served only (``GET /api/hunts/reports/{run_id}``), never stored in the report core: the
    # lead's state from its reviewed date's lead document (``engine/hunt_leads.py``), so the
    # report and the Leads tab read the same grade, case and suppression.
    state: HuntLeadState = "open"
    grade: HuntGrade | None = None
    case_id: str | None = Field(default=None, max_length=128)
    case_number: str | None = Field(default=None, max_length=64)
    #: Served only: until when a suppressed lead stays out of later reports (its latest expiry).
    suppressed_until: str | None = None


class HuntMissingFields(_Hunt):
    source_id: str = Field(max_length=REF_SOURCE_CHARS)
    fields: list[str] = Field(default_factory=list, max_length=MAX_MISSING_FIELDS)


class HuntSourceFailure(_Hunt):
    source_id: str = Field(max_length=REF_SOURCE_CHARS)
    code: str = Field(max_length=64)


class HuntSlotResult(_Hunt):
    slot: int = Field(ge=1, le=7)
    method: str = Field(max_length=80)
    hunt_id: str | None = Field(default=None, max_length=HUNT_ID_CHARS)
    hypothesis: HuntHypothesis = Field(default_factory=HuntHypothesis)
    outcome: HuntSlotOutcome = "not_run"
    not_run_reason: HuntNotRunReason | None = None
    missing_fields: list[HuntMissingFields] = Field(default_factory=list, max_length=MAX_MISSING_SOURCES)
    reads: int = 0
    reads_reserved: int = 0
    leads: int = 0
    basis: HuntBasis = "exact"
    cut_reads: int = 0
    seconds: float = 0.0
    sources_read: list[str] = Field(default_factory=list, max_length=MAX_REPORT_SOURCES)
    sources_failed: list[HuntSourceFailure] = Field(default_factory=list, max_length=MAX_REPORT_SOURCES)


class HuntStratum(_Hunt):
    feed: str = Field(default="other", max_length=REF_SOURCE_CHARS)
    dataset: str = Field(default="", max_length=64)
    outcome: str = Field(default="", max_length=32)
    count: int = 0
    count_basis: HuntBasis = "exact"
    sampled: int = 0
    fill: dict[str, float] | None = Field(default=None, max_length=MAX_STRATUM_FILL)


class HuntCandidateComponent(_Hunt):
    name: HuntComponentName
    points: int = Field(ge=0, le=40)


class HuntCandidate(_Hunt):
    """A sampled event that scored (``total`` at least 10), lead or not."""

    ref: HuntEventRef
    total: int = 0
    components: list[HuntCandidateComponent] = Field(default_factory=list, max_length=MAX_COMPONENTS)
    note: Literal["not_seen_in_history_read"] | None = None


class HuntRandomReview(_Hunt):
    n_target: int = 0
    n_actual: int = 0
    allocation: dict[str, int] = Field(default_factory=dict)
    strata: dict[str, list[HuntStratum]] = Field(default_factory=dict)
    seeds: dict[str, int] = Field(default_factory=dict)
    candidates: list[HuntCandidate] = Field(default_factory=list, max_length=MAX_CANDIDATES)
    basis: Literal["native", "ring"] = "native"


class HuntTelemetryFinding(_Hunt):
    kind: Literal["fill_drop", "clock_skew", "late_data", "silent_feed"]
    source_id: str = Field(max_length=REF_SOURCE_CHARS)
    feed: str | None = Field(default=None, max_length=REF_SOURCE_CHARS)
    field: str | None = Field(default=None, max_length=64)
    before: float | None = None
    now: float | None = None
    sampled: int = 0
    sentence: str = Field(default="", max_length=TELEMETRY_SENTENCE_CHARS)


class HuntFeedRef(_Hunt):
    """A declared event feed the review read (display only: the id is cut to 64 and the
    label to 80 characters, so 8 sources of 16 feeds keep the report core in bound)."""

    feed_id: str = Field(max_length=FEED_ID_CHARS)
    label: str = Field(default="", max_length=FEED_LABEL_CHARS)


class HuntLastTest(_Hunt):
    overall: str = Field(max_length=32)
    finished_at: str | None = None


class HuntSourceScope(_Hunt):
    source_id: str = Field(max_length=REF_SOURCE_CHARS)
    name: str = Field(default="", max_length=SOURCE_NAME_CHARS)
    mode: Literal["native", "ring", "none"] = "native"
    feeds: list[HuntFeedRef] = Field(default_factory=list, max_length=MAX_SCOPE_FEEDS)
    read: bool = False
    skipped_reason: HuntSkipReason | None = None
    history_days_available: int | None = None
    last_test: HuntLastTest | None = None


class HuntWindow(_Hunt):
    #: ISO UTC; ``to`` is exclusive.
    from_: str = Field(alias="from", serialization_alias="from")
    to: str
    label: str = Field(default="", max_length=120)

    model_config = ConfigDict(extra="ignore", populate_by_name=True)


class HuntReportPlan(_Hunt):
    reads_cap: int = 0
    reserved: dict[str, int] = Field(default_factory=dict)
    per_source: dict[str, int] = Field(default_factory=dict)


class HuntSuppressedCounts(_Hunt):
    count: int = 0
    by_method: dict[str, int] = Field(default_factory=dict)


class HuntReadsUsed(_Hunt):
    used: int = 0
    by_slot: dict[str, int] = Field(default_factory=dict)
    by_source: dict[str, int] = Field(default_factory=dict)


class HuntReport(_Hunt):
    """One run's report, served as one (the core and detail documents, HUNT-D41)."""

    schema_version: int = Field(default=1, alias="schema", serialization_alias="schema")
    run_id: str = Field(pattern=HUNT_RUN_ID_PATTERN)
    kind: HuntRunKind
    reviewed_date: str = Field(pattern=DATE_PATTERN)
    fire_date: str | None = Field(default=None, pattern=DATE_PATTERN)
    zone: str = Field(max_length=64)
    window: HuntWindow
    state: HuntRunState = "running"
    failure_code: str | None = Field(default=None, max_length=64)
    owner: str = Field(default="", max_length=128)
    started_at: str
    finished_at: str | None = None
    sources: list[HuntSourceScope] = Field(default_factory=list, max_length=MAX_REPORT_SOURCES)
    plan: HuntReportPlan = Field(default_factory=HuntReportPlan)
    slots: list[HuntSlotResult] = Field(default_factory=list, max_length=MAX_REPORT_SLOTS)
    leads: list[HuntLead] = Field(default_factory=list, max_length=MAX_REPORT_LEADS)
    queries: list[HuntQueryText] = Field(default_factory=list, max_length=MAX_REPORT_QUERIES)
    random_review: HuntRandomReview | None = None
    telemetry: list[HuntTelemetryFinding] = Field(default_factory=list, max_length=MAX_TELEMETRY)
    suppressed: HuntSuppressedCounts = Field(default_factory=HuntSuppressedCounts)
    reads: HuntReadsUsed = Field(default_factory=HuntReadsUsed)
    cost_usd: float | None = 0.0
    seconds: float = 0.0
    partial_flags: list[str] = Field(default_factory=list, max_length=MAX_PARTIAL_FLAGS)
    trimmed: list[str] = Field(default_factory=list, max_length=16)
    history_days: int = 14
    demo: bool = False
    cost_withheld: bool = False

    model_config = ConfigDict(extra="ignore", populate_by_name=True)


class HuntReportSummary(_Hunt):
    run_id: str = Field(pattern=HUNT_RUN_ID_PATTERN)
    kind: HuntRunKind
    reviewed_date: str = Field(pattern=DATE_PATTERN)
    fire_date: str | None = Field(default=None, pattern=DATE_PATTERN)
    zone: str = Field(max_length=64)
    state: HuntRunState
    leads: int = 0
    new_leads: int = 0
    data_problems: int = 0
    started_at: str
    finished_at: str | None = None
    failure_code: str | None = Field(default=None, max_length=64)


class HuntDayRecord(_Hunt):
    """One fire date in the schedule's day ring (HUNT SPEC 4.8.1)."""

    fire_date: str = Field(pattern=DATE_PATTERN)
    reviewed_date: str = Field(pattern=DATE_PATTERN)
    state: HuntDayState
    reason: str | None = Field(default=None, max_length=64)
    job_id: str | None = Field(default=None, max_length=128)
    run_id: str | None = Field(default=None, max_length=64)
    claimed_at: str | None = None
    finished_at: str | None = None
    leads: int = 0
    new_leads: int = 0
    data_problems: int = 0
    audit_pending: bool = False


class HuntNextFire(_Hunt):
    #: The fire instant, ISO UTC.
    at: str
    fire_date: str = Field(pattern=DATE_PATTERN)
    reviewed_date: str = Field(pattern=DATE_PATTERN)
    #: The fire instant in the schedule's zone, ``YYYY-MM-DD HH:MM``.
    local: str
    zone: str = Field(max_length=64)


class HuntActiveRun(_Hunt):
    run_id: str = Field(pattern=HUNT_RUN_ID_PATTERN)
    job_id: str | None = Field(default=None, max_length=128)
    kind: HuntRunKind
    reviewed_date: str = Field(pattern=DATE_PATTERN)
    started_at: str
    slot: int = 0
    of: int = 0


class HuntPlanReads(_Hunt):
    """What the plan reads against its cap (HUNT SPEC 4.8.2)."""

    fits: bool = True
    cap: int = 0
    reserved: dict[str, int] = Field(default_factory=dict)
    per_source: dict[str, int] = Field(default_factory=dict)
    library_remaining: int = 0
    over_cap_slot: str | None = None
    needed: int = 0
    worst_case_minutes: float = 0.0
    may_hit_time_limit: bool = False


class HuntSourceReadiness(_Hunt):
    source_id: str = Field(max_length=REF_SOURCE_CHARS)
    name: str | None = Field(default=None, max_length=SOURCE_NAME_CHARS)
    ready: bool = False
    #: Code-built sentences (``engine/hunt_targets.py`` readiness wording).
    reasons: list[str] = Field(default_factory=list, max_length=8)


class HuntScheduleState(_Hunt):
    """The schedule as the Hunts page reads it (HUNT SPEC 4.4). The seed salt is never part
    of it (HUNT-D42)."""

    state_revision: int = 0
    plan_revision: int = 0
    state: HuntScheduleStateName = "off"
    paused_reason: HuntPausedReason | None = None
    paused_sentence: str | None = Field(default=None, max_length=300)
    owner: str | None = Field(default=None, max_length=128)
    owner_display: str | None = Field(default=None, max_length=160)
    owner_generation: str | None = Field(default=None, max_length=128)
    generation: int = 0
    enabled_at: str | None = None
    changed_at: str | None = None
    #: The zone the review runs in (HUNT part 3, the Console): the plan's
    #: ``schedule.timezone``, else the SLA policy's, as ``schedule_zone`` resolves it (UTC
    #: when neither is a known zone). The plan keeps an empty zone empty; this names it.
    zone: str = Field(default="UTC", max_length=64)
    next_fire: HuntNextFire | None = None
    last_attempt: HuntDayRecord | None = None
    last_success: HuntDayRecord | None = None
    days: list[HuntDayRecord] = Field(default_factory=list, max_length=MAX_DAY_RECORDS)
    active_run: HuntActiveRun | None = None
    manual_runs_today: int = 0
    plan: HuntingConfig = Field(default_factory=HuntingConfig)
    plan_reads: HuntPlanReads = Field(default_factory=HuntPlanReads)
    readiness: list[HuntSourceReadiness] = Field(default_factory=list, max_length=MAX_REPORT_SOURCES)
    cost_withheld: bool = False
    #: Whether lead triage (slot 7, REV-08) can be turned on in this version (LOGS' lead mode
    #: and ``engine/hunt_triage.py`` present); false, the switch reads "Not available in this
    #: version" and turning it on answers ``409 hunt_triage_unavailable``.
    triage_available: bool = True


class HuntLeadRow(_Hunt):
    """A lead's compact row in its reviewed date's document (HUNT SPEC 4.8). ``case_number``
    is the case's display number (the operator's case number template, so text)."""

    lead_id: str = Field(pattern=HUNT_LEAD_ID_PATTERN)
    run_id: str = Field(pattern=HUNT_RUN_ID_PATTERN)
    reviewed_date: str = Field(pattern=DATE_PATTERN)
    entity: HuntEntity
    pair: HuntEntity | None = None
    methods: list[str] = Field(default_factory=list, max_length=MAX_LEAD_METHODS)
    score_total: int = 0
    new: bool = True
    review_sample: bool = False
    event_total: int = 0
    state: HuntLeadState = "open"
    grade: HuntGrade | None = None
    graded_by: str | None = Field(default=None, max_length=128)
    graded_at: str | None = None
    case_id: str | None = Field(default=None, max_length=128)
    case_number: str | None = Field(default=None, max_length=64)
    promoted_by: str | None = Field(default=None, max_length=128)
    promoted_at: str | None = None
    #: While ``state`` is ``suppressed``: the latest expiry of the lead's suppressions (an expired
    #: one is served as open, or graded, without rewriting the row).
    suppressed_until: str | None = None


class HuntLeadsPage(_Hunt):
    """``GET /api/hunts/leads``: rows from the lead day documents only (HUNT SPEC 4.5, 4.8);
    ``more_in_reports`` counts the leads of those dates kept in their reports only."""

    items: list[HuntLeadRow] = Field(default_factory=list)
    next: str | None = None
    more_in_reports: int = 0


class HuntPromoted(_Hunt):
    """``POST /api/hunts/leads/{lead_id}/promote``: the case the lead became. ``attached``:
    the events went to an open case that already held the signature; ``policy_matched``: a
    declared-benign policy covers the events and the case stays open (a person opened it);
    ``assignee``: the case's assignee after the promotion; ``assignee_kept``: that open case
    already belonged to someone else, who keeps it (the lead joins their case)."""

    case_id: str = Field(max_length=128)
    case_number: str | None = Field(default=None, max_length=64)
    attached: bool = False
    policy_matched: bool = False
    assignee: str | None = Field(default=None, max_length=128)
    assignee_kept: bool = False


class HuntInvestigateStarted(_Hunt):
    """``POST /api/hunts/leads/{lead_id}/investigate`` (202): the case and its AI run."""

    case_id: str = Field(max_length=128)
    run_id: str = Field(max_length=128)


class HuntReportRow(_Hunt):
    """One event a report refers to, re-read (``GET /api/hunts/reports/{run_id}/rows``).
    ``row`` is the Logs explorer's compact row (untrusted data, plain text) when ``ok``."""

    ref: HuntEventRef
    status: Literal["ok", "aged_out", "source_unavailable", "not_in_ring"]
    row: dict[str, Any] | None = None


class HuntReportRows(_Hunt):
    rows: list[HuntReportRow] = Field(default_factory=list)
    total: int = 0


#: A suppression's method family (HUNT SPEC 4.8.3): every library hunt is ``library``.
HuntMethodFamily = Literal["indicators", "first_seen", "rare", "random", "library"]
HUNT_METHOD_FAMILIES: tuple[str, ...] = ("indicators", "first_seen", "rare", "random", "library")


class HuntSuppression(_Hunt):
    id: str = Field(pattern=r"^sup-[0-9a-f]{12}$")
    method: HuntMethodFamily
    lead_key: str = Field(pattern=HUNT_LEAD_KEY_PATTERN)
    label: str = Field(default="", max_length=SUPPRESSION_LABEL_CHARS)
    reason: str = Field(default="", max_length=SUPPRESSION_REASON_CHARS)
    created_by: str = Field(default="", max_length=128)
    created_at: str
    expires_at: str
    #: The lead it was added from (its row reads open again when this is removed).
    lead_id: str | None = Field(default=None, pattern=HUNT_LEAD_ID_PATTERN)


class HuntSuppressionsPage(_Hunt):
    """``GET /api/hunts/suppressions``: every stored suppression, the active count and the
    bound (500)."""

    items: list[HuntSuppression] = Field(default_factory=list)
    active: int = 0
    limit: int = 500


class HuntMethodMetrics(_Hunt):
    method: str = Field(max_length=80)
    runs: int = 0
    leads: int = 0
    new_leads: int = 0
    graded_sample: int = 0
    useful: int = 0
    benign: int = 0
    not_enough_information: int = 0
    precision: float | None = None
    precision_interval: list[float] | None = Field(default=None, min_length=2, max_length=2)
    promoted: int = 0
    investigated: int = 0


class HuntPercentiles(_Hunt):
    median: float | None = None
    p95: float | None = None


class HuntMetrics(_Hunt):
    window_days: int = 90
    runs: int = 0
    missed_days: int = 0
    outcomes: dict[str, dict[str, int]] = Field(default_factory=dict)
    data_problems: int = 0
    suppressions_active: int = 0
    reads_per_run: HuntPercentiles = Field(default_factory=HuntPercentiles)
    cost_per_run: HuntPercentiles | None = Field(default_factory=HuntPercentiles)
    seconds_per_run: HuntPercentiles = Field(default_factory=HuntPercentiles)
    techniques_covered: list[str] = Field(default_factory=list)
    precision: HuntMethodMetrics = Field(default_factory=lambda: HuntMethodMetrics(method="all"))
    by_method: list[HuntMethodMetrics] = Field(default_factory=list)
    graded_by_choice: dict[str, int] = Field(default_factory=dict)
    demo: bool = False
    cost_withheld: bool = False


class HuntLibraryQuery(_Hunt):
    id: str = Field(max_length=64)
    role: Literal["finding", "context"]
    primitive: str = Field(max_length=32)
    grammar: str = Field(default="", max_length=QUERY_GRAMMAR_CHARS)


class HuntLibraryReadiness(_Hunt):
    source_id: str = Field(max_length=REF_SOURCE_CHARS)
    ready: bool = False
    missing_fields: list[str] = Field(default_factory=list, max_length=16)


class HuntLibraryEntry(_Hunt):
    id: str = Field(max_length=HUNT_ID_CHARS)
    version: int = 1
    name: str = Field(max_length=200)
    peak_type: str = Field(max_length=32)
    mitre: list[str] = Field(default_factory=list)
    description: str = Field(default="", max_length=600)
    hypothesis: HuntHypothesis = Field(default_factory=HuntHypothesis)
    fields: list[str] = Field(default_factory=list)
    reads_per_source: int = 1
    record_kind: str = Field(default="event", max_length=16)
    queries: list[HuntLibraryQuery] = Field(default_factory=list)
    readiness: list[HuntLibraryReadiness] | None = None
    esql: dict[str, str] | None = None


class HuntRunStarted(_Hunt):
    """``POST /api/hunts/runs`` (202)."""

    run_id: str = Field(pattern=HUNT_RUN_ID_PATTERN)
    job_id: str = Field(max_length=128)


class HuntActiveRunView(_Hunt):
    """``GET /api/hunts/runs/active``."""

    active_run: HuntActiveRun | None = None


class HuntReportsPage(_Hunt):
    """``GET /api/hunts/reports``."""

    items: list[HuntReportSummary] = Field(default_factory=list)
    next: str | None = None


class HuntPlanPreview(_Hunt):
    """``POST /api/hunts/plan/preview``: the read plan and the readiness, nothing read."""

    plan_reads: HuntPlanReads
    readiness: list[HuntSourceReadiness] = Field(default_factory=list)


__all__ = [
    "FINDING_REF_PATTERN", "HUNT_COMPONENTS", "HUNT_GRADES", "HuntGrade", "HuntInvestigateStarted",
    "HuntLeadState", "HuntLeadsPage", "HuntPromoted", "HuntReportRow", "HuntReportRows", "HuntSuppressionsPage", "HUNT_LEAD_ID_PATTERN", "HUNT_METHOD_FAMILIES", "HuntMethodFamily", "HUNT_LEAD_KEY_PATTERN", "HUNT_RUN_ID_PATTERN",
    "HUNT_SLOT_KEYS", "HUNT_STATES", "HuntActiveRun", "HuntActiveRunView", "HuntAiNote", "HuntCandidate",
    "HuntCandidateComponent", "HuntCodeOutcome", "HuntDataGap", "HuntDayRecord", "HuntEntity", "HuntEventRef",
    "HuntFeedRef", "HuntHypothesis", "HuntLastTest", "HuntLead", "HuntLeadRow", "HuntLeadScore", "HuntLibraryEntry",
    "HuntLibraryQuery", "HuntLibraryReadiness", "HuntMethodMetrics", "HuntMetrics", "HuntMissingFields",
    "HuntNextFire", "HuntOutcome", "HuntPercentiles", "HuntPlanPreview", "HuntPlanReads", "HuntQueryText",
    "HuntRandomReview", "HuntReadsUsed", "HuntReport", "HuntReportPlan", "HuntReportSummary", "HuntReportsPage",
    "HuntRunStarted", "HuntScheduleState", "HuntScoreComponent", "HuntSlotResult", "HuntSourceFailure",
    "HuntSourceReadiness", "HuntSourceScope", "HuntState", "HuntStratum", "HuntSuppressedCounts",
    "HuntSuppression", "HuntTelemetryFinding", "HuntWindow",
]


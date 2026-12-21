/**
 * Round 20 hunting contract (HUNT SPEC 4.4). Type-only: zero runtime bytes.
 *
 * Mirrors `backend/app/models_hunts.py`. Part 1 holds the hunt outcome of a chat answer
 * (`ChatResponse.hunt`, HUNT-07); part 2 adds the daily event review's plan
 * (`Preferences.hunting`), schedule, reports, leads and metrics below. The state is the
 * assistant's reading of its hunt, never a verdict by code: show it marked as the
 * assistant's. Every string is model-written or log-derived: render it as plain text (#9).
 */

/** The four outcomes of a hunt. */
export type HuntState = 'validated' | 'invalidated' | 'inconclusive' | 'failed_no_data';

/** ABLE: actor, behaviour, location, evidence (each at most 300 characters). */
export interface HuntHypothesis {
  actor?: string;
  /** The wire key; shown as "Behaviour". */
  behavior?: string;
  location?: string;
  evidence?: string;
}

/** A source the hunt could not read for lack of data, with the fields it lacks. */
export interface HuntDataGap {
  /** At most 120 characters; "all sources" when no source holds the record kind. */
  source: string;
  /** At most 8 field names; empty when the source holds none of the records at all. */
  fields?: string[];
}

/** The outcome code computed for one `run_hunt` call of the turn. */
export interface HuntCodeOutcome {
  hunt_id: string;
  state: HuntState;
}

/** A hypothesis hunt's outcome as the answer states it (HUNT-07). */
export interface HuntOutcome {
  state: HuntState;
  hypothesis?: HuntHypothesis;
  /** At most 8 ATT&CK ids from the bundled corpus. */
  mitre?: string[];
  /** At most 12 refs to this answer's artifacts (`tN.aK` or `tN.aK#rowM`). */
  findings?: string[];
  /** At most 8. */
  data_gaps?: HuntDataGap[];
  /** At most 6: the outcomes code computed for the turn's `run_hunt` calls. */
  code_outcomes?: HuntCodeOutcome[];
  /** True when the stated state equals every code outcome, false when it differs, null without `run_hunt`. */
  matches_code?: boolean | null;
}

/* -------------------------------------------------------------------------- */
/* Round 20 HUNT part 2: the daily event review (HUNT SPEC 4.1, 4.4)          */
/* -------------------------------------------------------------------------- */
/*
 * Generated from the Pydantic models, then pinned to the OpenAPI contract in
 * `types-hunts.pins.ts` (the served shapes). Every value read from a log (an entity, a
 * field value, a query text, a telemetry sentence's quoted value) is data: render it as
 * plain text (#9). A caller without `cost:view` gets `cost_withheld: true` and no cost.
 */

export interface HuntingSchedule {
  local_time?: string;
  timezone?: string;
  days?: string[];
  catch_up_hours?: number;
  ingestion_delay_minutes?: number;
}

export interface HuntingLeadCaps {
  indicators?: number;
  first_seen?: number;
  rare?: number;
  random?: number;
  library?: number;
}

export interface HuntingSlots {
  indicators?: boolean;
  first_seen?: boolean;
  rare?: boolean;
  random_review?: boolean;
  library?: number;
  lead_triage?: boolean;
}

export interface HuntingWatchEntry {
  kind: 'ip' | 'user' | 'host' | 'domain' | 'hash' | 'url';
  value: string;
  note?: string;
}

export interface HuntingSpend {
  per_run_usd?: number;
  daily_usd?: number;
  budget_headroom?: number;
}

export interface HuntingConfig {
  plan_revision?: number;
  schedule?: HuntingSchedule;
  sources?: string[];
  max_reads_per_run?: number;
  max_minutes_per_run?: number;
  read_deadline_seconds?: number;
  max_manual_runs_per_day?: number;
  sample_size?: number;
  history_days?: number;
  lead_caps?: HuntingLeadCaps;
  lead_floor_points?: number;
  slots?: HuntingSlots;
  lead_triage_top_k?: number;
  watchlist?: HuntingWatchEntry[];
  spend?: HuntingSpend;
  suppression_default_days?: number;
}

export interface HuntEventRef {
  source_id: string;
  index?: string;
  id: string;
  at?: string | null;
}

export interface HuntQueryText {
  slot: number;
  source_id: string;
  language?: 'dsl' | 'kql' | 'ring';
  text?: string;
  truncated?: boolean;
  grammar?: string | null;
  first_read_id?: string | null;
  read_ids?: string[];
  reads?: number;
}

export interface HuntScoreComponent {
  name: 'indicator' | 'first_seen' | 'first_seen_success' | 'rarity' | 'library' | 'fail_then_success' | 'outside_hours' | 'busy';
  points: number;
  detail?: string;
}

export interface HuntLeadScore {
  total?: number;
  components?: HuntScoreComponent[];
}

/** A lead's state in its reviewed date's lead document. */
export type HuntLeadState = 'open' | 'graded' | 'promoted' | 'suppressed';

/** A person's grade of a lead ("Not enough information" stays out of the precision ratio). */
export type HuntGrade = 'useful' | 'benign' | 'not_enough_information';

export interface HuntEntity {
  kind: 'ip' | 'user' | 'host' | 'domain' | 'hash' | 'url' | 'network' | 'value';
  value: string;
  field?: string | null;
  value_truncated?: boolean;
}

export interface HuntAiNote {
  text?: string;
  text_truncated?: boolean;
  event_refs?: HuntEventRef[];
  ungrounded_dropped?: number;
  reads?: number;
  cost_usd?: number | null;
  status?: 'written' | 'not_triaged';
  not_triaged_reason?: 'read_limit' | 'spend_limit' | 'headroom' | 'failed' | 'off' | null;
}

export interface HuntLead {
  lead_id: string;
  lead_key: string;
  methods?: string[];
  entity: HuntEntity;
  pair?: HuntEntity | null;
  score?: HuntLeadScore;
  new?: boolean;
  earlier_reports?: number;
  first_report_date?: string | null;
  labels?: string[];
  event_refs?: HuntEventRef[];
  refs_dropped?: number;
  event_total?: number;
  event_total_basis?: 'exact' | 'at_least';
  record_kind?: 'event';
  review_sample?: boolean;
  ai_note?: HuntAiNote | null;
  /** Served only: the lead's state from its reviewed date's lead document. */
  state?: HuntLeadState;
  grade?: HuntGrade | null;
  case_id?: string | null;
  case_number?: string | null;
  /** Served only: until when a suppressed lead stays out of later reports. */
  suppressed_until?: string | null;
}

export interface HuntMissingFields {
  source_id: string;
  fields?: string[];
}

export interface HuntSourceFailure {
  source_id: string;
  code: string;
}

export interface HuntSlotResult {
  slot: number;
  method: string;
  hunt_id?: string | null;
  hypothesis?: HuntHypothesis;
  outcome?: 'validated' | 'invalidated' | 'inconclusive' | 'failed_no_data' | 'not_run';
  not_run_reason?: 'read_limit' | 'time_limit' | 'off' | 'no_ready_source' | 'breaker' | 'spend_limit' | null;
  missing_fields?: HuntMissingFields[];
  reads?: number;
  reads_reserved?: number;
  leads?: number;
  basis?: 'exact' | 'at_least' | 'estimate';
  cut_reads?: number;
  seconds?: number;
  sources_read?: string[];
  sources_failed?: HuntSourceFailure[];
}

export interface HuntStratum {
  feed?: string;
  dataset?: string;
  outcome?: string;
  count?: number;
  count_basis?: 'exact' | 'at_least' | 'estimate';
  sampled?: number;
  fill?: Record<string, number> | null;
}

export interface HuntCandidateComponent {
  name: 'indicator' | 'first_seen' | 'first_seen_success' | 'rarity' | 'library' | 'fail_then_success' | 'outside_hours' | 'busy';
  points: number;
}

export interface HuntCandidate {
  ref: HuntEventRef;
  total?: number;
  components?: HuntCandidateComponent[];
  note?: 'not_seen_in_history_read' | null;
}

export interface HuntRandomReview {
  n_target?: number;
  n_actual?: number;
  allocation?: Record<string, number>;
  strata?: Record<string, HuntStratum[]>;
  seeds?: Record<string, number>;
  candidates?: HuntCandidate[];
  basis?: 'native' | 'ring';
}

export interface HuntTelemetryFinding {
  kind: 'fill_drop' | 'clock_skew' | 'late_data' | 'silent_feed';
  source_id: string;
  feed?: string | null;
  field?: string | null;
  before?: number | null;
  now?: number | null;
  sampled?: number;
  sentence?: string;
}

export interface HuntFeedRef {
  feed_id: string;
  label?: string;
}

export interface HuntLastTest {
  overall: string;
  finished_at?: string | null;
}

export interface HuntSourceScope {
  source_id: string;
  name?: string;
  mode?: 'native' | 'ring' | 'none';
  feeds?: HuntFeedRef[];
  read?: boolean;
  skipped_reason?: 'no_event_feed' | 'alerts_only' | 'health_error' | 'not_permitted' | 'deleted' | 'breaker' | 'not_browsable' | 'not_elasticsearch' | null;
  history_days_available?: number | null;
  last_test?: HuntLastTest | null;
}

export interface HuntWindow {
  from: string;
  to: string;
  label?: string;
}

export interface HuntReportPlan {
  reads_cap?: number;
  reserved?: Record<string, number>;
  per_source?: Record<string, number>;
}

export interface HuntSuppressedCounts {
  count?: number;
  by_method?: Record<string, number>;
}

export interface HuntReadsUsed {
  used?: number;
  by_slot?: Record<string, number>;
  by_source?: Record<string, number>;
}

export interface HuntReport {
  schema?: number;
  run_id: string;
  kind: 'scheduled' | 'manual' | 'demo';
  reviewed_date: string;
  fire_date?: string | null;
  zone: string;
  window: HuntWindow;
  state?: 'running' | 'succeeded' | 'partial' | 'failed';
  failure_code?: string | null;
  owner?: string;
  started_at: string;
  finished_at?: string | null;
  sources?: HuntSourceScope[];
  plan?: HuntReportPlan;
  slots?: HuntSlotResult[];
  leads?: HuntLead[];
  queries?: HuntQueryText[];
  random_review?: HuntRandomReview | null;
  telemetry?: HuntTelemetryFinding[];
  suppressed?: HuntSuppressedCounts;
  reads?: HuntReadsUsed;
  cost_usd?: number | null;
  seconds?: number;
  partial_flags?: string[];
  trimmed?: string[];
  history_days?: number;
  demo?: boolean;
  cost_withheld?: boolean;
}

export interface HuntReportSummary {
  run_id: string;
  kind: 'scheduled' | 'manual' | 'demo';
  reviewed_date: string;
  fire_date?: string | null;
  zone: string;
  state: 'running' | 'succeeded' | 'partial' | 'failed';
  leads?: number;
  new_leads?: number;
  data_problems?: number;
  started_at: string;
  finished_at?: string | null;
  failure_code?: string | null;
}

export interface HuntDayRecord {
  fire_date: string;
  reviewed_date: string;
  state: 'claimed' | 'running' | 'succeeded' | 'partial' | 'failed' | 'missed';
  reason?: string | null;
  job_id?: string | null;
  run_id?: string | null;
  claimed_at?: string | null;
  finished_at?: string | null;
  leads?: number;
  new_leads?: number;
  data_problems?: number;
  audit_pending?: boolean;
}

export interface HuntNextFire {
  at: string;
  fire_date: string;
  reviewed_date: string;
  local: string;
  zone: string;
}

export interface HuntActiveRun {
  run_id: string;
  job_id?: string | null;
  kind: 'scheduled' | 'manual' | 'demo';
  reviewed_date: string;
  started_at: string;
  slot?: number;
  of?: number;
}

export interface HuntPlanReads {
  fits?: boolean;
  cap?: number;
  reserved?: Record<string, number>;
  per_source?: Record<string, number>;
  library_remaining?: number;
  over_cap_slot?: string | null;
  needed?: number;
  worst_case_minutes?: number;
  may_hit_time_limit?: boolean;
}

export interface HuntSourceReadiness {
  source_id: string;
  name?: string | null;
  ready?: boolean;
  reasons?: string[];
}

export interface HuntScheduleState {
  state_revision?: number;
  plan_revision?: number;
  state?: 'off' | 'on' | 'paused';
  paused_reason?: 'owner_lost' | 'no_sources' | null;
  paused_sentence?: string | null;
  owner?: string | null;
  owner_display?: string | null;
  owner_generation?: string | null;
  generation?: number;
  enabled_at?: string | null;
  changed_at?: string | null;
  /** The zone the review runs in: the plan's `schedule.timezone`, else the SLA policy's. */
  zone?: string;
  next_fire?: HuntNextFire | null;
  last_attempt?: HuntDayRecord | null;
  last_success?: HuntDayRecord | null;
  days?: HuntDayRecord[];
  active_run?: HuntActiveRun | null;
  manual_runs_today?: number;
  plan?: HuntingConfig;
  plan_reads?: HuntPlanReads;
  readiness?: HuntSourceReadiness[];
  cost_withheld?: boolean;
  /** Lead triage (slot 7) can be turned on in this version; false: "Not available in this version". */
  triage_available?: boolean;
}

export interface HuntRunStarted {
  run_id: string;
  job_id: string;
}

export interface HuntActiveRunView {
  active_run?: HuntActiveRun | null;
}

export interface HuntReportsPage {
  items?: HuntReportSummary[];
  next?: string | null;
}

export interface HuntPlanPreview {
  plan_reads: HuntPlanReads;
  readiness?: HuntSourceReadiness[];
}

export interface HuntLeadRow {
  lead_id: string;
  run_id: string;
  reviewed_date: string;
  entity: HuntEntity;
  pair?: HuntEntity | null;
  methods?: string[];
  score_total?: number;
  new?: boolean;
  review_sample?: boolean;
  event_total?: number;
  state?: HuntLeadState;
  grade?: HuntGrade | null;
  graded_by?: string | null;
  graded_at?: string | null;
  case_id?: string | null;
  /** The case's display number (the operator's case number template, so text). */
  case_number?: string | null;
  promoted_by?: string | null;
  promoted_at?: string | null;
  /** While suppressed: the latest expiry of the lead's suppressions (an expired one reads open). */
  suppressed_until?: string | null;
}

export interface HuntLeadsPage {
  items?: HuntLeadRow[];
  next?: string | null;
  /** Leads of the dates read that are kept in their reports only. */
  more_in_reports?: number;
}

export interface HuntPromoted {
  case_id: string;
  case_number?: string | null;
  attached?: boolean;
  policy_matched?: boolean;
  /** The case's assignee after the promotion. */
  assignee?: string | null;
  /** The open case already belonged to someone else, who keeps it (the lead joins their case). */
  assignee_kept?: boolean;
}

export interface HuntInvestigateStarted {
  case_id: string;
  run_id: string;
}

export interface HuntReportRow {
  ref: HuntEventRef;
  status: 'ok' | 'aged_out' | 'source_unavailable' | 'not_in_ring';
  /** The Logs explorer's compact row (untrusted data, plain text) when `ok`. */
  row?: Record<string, unknown> | null;
}

export interface HuntReportRows {
  rows?: HuntReportRow[];
  total?: number;
}

export type HuntMethodFamily = 'indicators' | 'first_seen' | 'rare' | 'random' | 'library';

export interface HuntSuppression {
  id: string;
  method: HuntMethodFamily;
  lead_key: string;
  label?: string;
  reason?: string;
  created_by?: string;
  created_at: string;
  expires_at: string;
  /** The lead it was added from. */
  lead_id?: string | null;
}

export interface HuntSuppressionsPage {
  items?: HuntSuppression[];
  active?: number;
  limit?: number;
}

export interface HuntMethodMetrics {
  method: string;
  runs?: number;
  leads?: number;
  new_leads?: number;
  graded_sample?: number;
  useful?: number;
  benign?: number;
  not_enough_information?: number;
  precision?: number | null;
  precision_interval?: number[] | null;
  promoted?: number;
  investigated?: number;
}

export interface HuntPercentiles {
  median?: number | null;
  p95?: number | null;
}

export interface HuntMetrics {
  window_days?: number;
  runs?: number;
  missed_days?: number;
  outcomes?: Record<string, Record<string, number>>;
  data_problems?: number;
  suppressions_active?: number;
  reads_per_run?: HuntPercentiles;
  cost_per_run?: HuntPercentiles | null;
  seconds_per_run?: HuntPercentiles;
  techniques_covered?: string[];
  precision?: HuntMethodMetrics;
  by_method?: HuntMethodMetrics[];
  graded_by_choice?: Record<string, number>;
  demo?: boolean;
  cost_withheld?: boolean;
}

export interface HuntLibraryQuery {
  id: string;
  role: 'finding' | 'context';
  primitive: string;
  grammar?: string;
}

export interface HuntLibraryReadiness {
  source_id: string;
  ready?: boolean;
  missing_fields?: string[];
}

export interface HuntLibraryEntry {
  id: string;
  version?: number;
  name: string;
  peak_type: string;
  mitre?: string[];
  description?: string;
  hypothesis?: HuntHypothesis;
  fields?: string[];
  reads_per_source?: number;
  record_kind?: string;
  queries?: HuntLibraryQuery[];
  readiness?: HuntLibraryReadiness[] | null;
  esql?: Record<string, string> | null;
}

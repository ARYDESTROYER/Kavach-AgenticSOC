/**
 * Round 14 runbook contracts (SPEC §4.10). Type-only: zero runtime bytes.
 *
 * Mirrors `backend/app/models.py` (the runbook model of §4.10.2, the runs of
 * §4.10.7, the responses of §4.10.15a and the request bodies of §4.10.15). The
 * generated `api-types.gen.ts` is the authority for the field names, optionality and
 * vocabularies of every model the OpenAPI schema describes, and a contract test pins
 * these mirrors to it. `types.ts` re-exports every name here (the pre-Round 14
 * `Runbook*` and `Playbook*` shapes are gone).
 *
 * Runbook text is trusted only once Published; everything a run records (notes,
 * lookup results, AI drafts) is plain data the Console renders as text (#9). A
 * runbook never closes a case and never changes a verdict (#3).
 */
import type { CaseTask } from '@/soc/pages/CaseDetail.api';
import type { SeverityLevel } from './types-rules';

export type { SeverityLevel };

export type StepKind = 'check' | 'lookup' | 'decision' | 'action' | 'record';

/** The fixed phase vocabulary (NIST SP 800-61r3, SANS PICERL); a runbook uses an ordered subset. */
export type PhaseId = 'triage' | 'investigate' | 'contain' | 'eradicate' | 'recover' | 'close';

export type RunbookEntityType =
  | 'ip'
  | 'host'
  | 'user'
  | 'domain'
  | 'hash'
  | 'url'
  | 'email'
  | 'process'
  | 'file';

export type RunbookVerdict = 'TRUE_POSITIVE' | 'FALSE_POSITIVE' | 'NEEDS_HUMAN';

export type LookupTool = 'log_stats' | 'log_search' | 'enrich' | 'related_cases' | 'campaign' | 'mitre';

export type LookupRunMode = 'on_attach' | 'on_demand';

export type StepEvidenceRule = 'none' | 'note' | 'note_or_attachment';

/** "Waiting for approval" is a derived display state, never a stored status. */
export type StepStatus = 'todo' | 'in_progress' | 'done' | 'not_applicable' | 'blocked';

/** The closed set of lookup template values (§4.10.8), written `{{case.rule}}` and so on. */
export type RunbookTemplateValue =
  | 'case.rule'
  | 'case.source_id'
  | 'case.first_seen'
  | 'case.last_seen'
  | 'entity.ip'
  | 'entity.user'
  | 'entity.host'
  | 'entity.domain'
  | 'entity.hash'
  | 'entity.url'
  | 'entity.email';

// --------------------------------------------------------------------------- //
// §4.10.2 the definition
// --------------------------------------------------------------------------- //
/** Every present criterion is any-of; all present criteria must match. */
export interface AppliesWhen {
  rule_ids: string[];
  /** `T####` or `T####.###`; a parent matches its sub-techniques. */
  mitre: string[];
  entity_types: RunbookEntityType[];
  severity_at_least: SeverityLevel | null;
  /** Source ids or `type:<SourceType>`. */
  sources: string[];
  verdicts: RunbookVerdict[];
  statuses: string[];
  any_tags: string[];
  min_event_count: number | null;
  /** Only the Generic incident fallback; the lowest specificity. */
  always: boolean;
}

export interface LookupTemplate {
  tool: LookupTool;
  /** Field to a literal or one `{{template value}}`; at most 8 entries. */
  filter: Record<string, string>;
  /** `log_stats` only; at most 2 fields. */
  group_by: string[];
  /** `enrich` only: one `{{template value}}`. */
  indicator: string | null;
  /** Default `case_first_seen-1h..case_last_seen+1h`, or a Round 12 window token; at most 30 days. */
  window: string;
  /** 1 to 50; `log_search` rows are capped at 20. */
  limit: number;
  run: LookupRunMode;
}

export interface DecisionOption {
  id: string;
  /** At most 800 characters. */
  label: string;
  /** Later step ids this option skips (only steps still To do). */
  marks_not_applicable: string[];
}

export interface RunbookStep {
  /** A slug unique in the runbook, stable across versions. */
  id: string;
  phase: PhaseId;
  kind: StepKind;
  /** At most 160 characters; Checks are written as questions. */
  title: string;
  /** Restricted Markdown for people (never part of the investigator prompt). */
  instructions: string;
  /** "Which fields to look at"; read by the investigator. */
  focus: string | null;
  escalate_if: string | null;
  benign_if: string | null;
  required: boolean;
  evidence: StepEvidenceRule;
  owner_role: string | null;
  /** Action and Record steps; honoured only when step approvals are on. */
  approval_role: string | null;
  /** Shown, never enforced (1 to 10,080). */
  target_minutes: number | null;
  /** Lookup steps only (required there). */
  lookup: LookupTemplate | null;
  /** Decision steps only, 2 to 60 options. */
  options: DecisionOption[];
  /** RE&CT id, for example RA3101. */
  react: string | null;
  /** D3FEND technique id, for example D3-AL. */
  d3fend: string | null;
}

/** The canonical definition. It has no version: a version is document metadata. */
export interface RunbookDefinition {
  id: string;
  title: string;
  summary: string;
  use_when: string;
  prerequisites: string;
  applies_when: AppliesWhen;
  /** 0 to 100, default 50. */
  priority: number;
  mitre: string[];
  phases: PhaseId[];
  steps: RunbookStep[];
  retrieval_queries: string[];
  owner: string | null;
  /** 30 to 730, default 180. */
  review_every_days: number;
  /**
   * https links only, at most 100. Only a published version is guaranteed to pass
   * `validate_runbook`; a draft may hold any text here, so every rendered reference goes
   * through the one https-only link helper and a non-https value renders as plain text.
   */
  references: string[];
}

// --------------------------------------------------------------------------- //
// §4.10.4 the match explanation
// --------------------------------------------------------------------------- //
export type MatchCriterion =
  | 'rule_ids'
  | 'mitre'
  | 'entity_types'
  | 'severity_at_least'
  | 'sources'
  | 'verdicts'
  | 'statuses'
  | 'any_tags'
  | 'min_event_count'
  | 'always';

export type MatchValue = string | number | string[] | null;

export interface MatchedCriterion {
  criterion: MatchCriterion;
  value: MatchValue;
}

export interface MissedCriterion {
  criterion: MatchCriterion;
  expected: MatchValue;
  actual: MatchValue;
}

/**
 * Why a runbook was chosen: tier 3 (rule matched), 2 (technique matched, no rules
 * named), 1 (other criteria only), 0 (the fallback). `tie` says a tie survived to
 * the id rule ("2 runbooks matched equally; the first by name was chosen").
 */
export interface MatchExplanation {
  tier: 0 | 1 | 2 | 3;
  matched: MatchedCriterion[];
  missed: MissedCriterion[];
  tie: boolean;
}

// --------------------------------------------------------------------------- //
// §4.10.7 runs
// --------------------------------------------------------------------------- //
export type LookupResultStatus = 'ok' | 'empty' | 'partial' | 'error' | 'not_applicable';

/** `{columns <= 6, rows <= 20, cells <= 200 chars}`. */
export interface LookupTable {
  columns: string[];
  rows: string[][];
  [key: string]: unknown;
}

/**
 * A stored lookup result. Every value is untrusted plain text. A `rows` table holds
 * raw log rows shown to people only; a viewer without the tool's grant sees the step
 * and its status, never the evidence.
 */
export interface LookupResult {
  tool: LookupTool | string;
  params: Record<string, string>;
  window_from: string;
  window_to: string;
  ran_at: string;
  /** `agentic_soc` for a background run, or the person who pressed Run. */
  ran_by: string;
  status: LookupResultStatus;
  /** For example "This case has no source IP". */
  reason: string | null;
  count: number | null;
  count_relation: 'eq' | 'gte';
  /** At most 8 label and value pairs. */
  facts: Array<Record<string, string>>;
  table: LookupTable | null;
  table_kind: 'aggregate' | 'rows' | null;
  /** `window_to` was cut to `ran_at` ("Searched up to collection, 14:31 UTC"). */
  window_clamped: boolean;
}

export interface StepEvidence {
  kind: 'lookup_result' | 'link' | 'ticket';
  lookup: LookupResult | null;
  /**
   * An absolute https link (at most 5,000 characters) or `null`: the server refuses any
   * other scheme and reads a stored non-https value as `null`. Still render it only
   * through the one https-only link helper, as for runbook `references`.
   */
  url: string | null;
  label: string | null;
}

export interface StepDecisionRecord {
  option_id: string;
  label: string;
  by: string;
  at: string;
}

export interface StepActionRecord {
  performed_by: string;
  performed_at: string;
  /** System or ticket reference, at most 2,000 characters. */
  where: string;
  /** At most 5,000 characters. */
  outcome: string;
}

export interface StepApproval {
  required_role: string;
  status: 'pending' | 'approved' | 'rejected';
  by: string | null;
  at: string | null;
  reason: string | null;
}

/** "AI draft · not part of the case until you confirm it". */
export interface StepAiDraft {
  /** At most 20,000 characters, plain text, never HTML. */
  text: string;
  created_at: string;
  model: string;
  usage_id: string;
  confirmed: boolean;
}

export interface StepState {
  status: StepStatus;
  assignee: string | null;
  started_at: string | null;
  completed_at: string | null;
  completed_by: string | null;
  /** Plain text, at most 40,000 characters. */
  note: string;
  /** Required for Not applicable and Blocked (1 to 5,000). */
  reason: string | null;
  evidence: StepEvidence[];
  decision: StepDecisionRecord | null;
  action_record: StepActionRecord | null;
  approval: StepApproval | null;
  ai_draft: StepAiDraft | null;
  revision: number;
}

export type RunAttachedBy = 'rule' | 'fallback' | 'person' | 'suggestion';

/**
 * Why a runbook did or did not guide an investigation (`RunbookGuidance.status` in
 * `backend/app/agents/investigator.py`, read back through the case rationale):
 * `matched` (tier 1 to 3, the only status whose guidance reaches the investigator),
 * `fallback` (the Generic incident runbook, tier 0: chosen and attached for people,
 * never given to the investigator), `no_match`, `guidance_off` (investigator guidance
 * turned off), `runbooks_off`, `library_unavailable` (fail closed), `selection_failed`
 * and `over_budget` (the winner's guidance is over the investigator guidance limit in
 * force, `runbooks.investigator_guidance_max_chars`, so it was not used: such a version
 * can be published for people since Round 17, and the investigator is never given it,
 * whole or cut).
 */
export type RunbookGuidanceStatus =
  | 'matched'
  | 'fallback'
  | 'no_match'
  | 'guidance_off'
  | 'runbooks_off'
  | 'library_unavailable'
  | 'selection_failed'
  | 'over_budget';

export type RunStatus = 'active' | 'completed' | 'abandoned';

/** `attached_reason` for a run a person attached by hand. */
export interface RunAttachedByPerson {
  by: string;
  note?: string | null;
}

/** One run on one case. It pins its version; `snapshot` renders it without the catalog. */
export interface RunbookRun {
  /** `run-<uuid>` */
  run_id: string;
  case_id: string;
  runbook_id: string;
  version: number;
  title: string;
  snapshot: RunbookDefinition;
  attached_by: RunAttachedBy;
  /** The match explanation, or `{by, note}` for a person. */
  attached_reason: MatchExplanation | RunAttachedByPerson | Record<string, unknown>;
  attached_at: string;
  attached_actor: string;
  status: RunStatus;
  completed_at: string | null;
  abandoned_reason: string | null;
  steps: Record<string, StepState>;
  revision: number;
}

/**
 * Derived on read. Chip text "4/11" (done over total), "5/9 · 1 blocked",
 * "4/11 · 1 waiting". Not applicable is counted on its own, never as done.
 */
export interface RunbookProgress {
  done: number;
  not_applicable: number;
  total: number;
  required_open: number;
  blocked: number;
  waiting: number;
}

// --------------------------------------------------------------------------- //
// §4.10.15a responses
// --------------------------------------------------------------------------- //
export type RunbookOrigin = 'builtin' | 'operator' | 'imported';

/** The most advanced visible state of a library row. */
export type RunbookState = 'draft' | 'in_review' | 'trial' | 'published' | 'retired';

export type RunbookVersionState = 'draft' | 'in_review' | 'published' | 'superseded' | 'retired';

export interface RunbookRef {
  id: string;
  version: number;
}

export interface RunbookAppliesTo {
  rule_ids: string[];
  mitre: string[];
  /** How many more criteria values the row folds into "+3". */
  more: number;
}

export interface RunbookMigratedFrom {
  namespace: string;
  id: string;
  revision: number | null;
}

export interface RunbookSummary {
  id: string;
  title: string;
  summary: string;
  origin: RunbookOrigin;
  state: RunbookState;
  live_version: number | null;
  draft_version: number | null;
  in_review_version: number | null;
  retired: boolean;
  replaces: string | null;
  replaced_by: string | null;
  derived_from: RunbookRef | null;
  owner: string | null;
  phases: PhaseId[];
  step_count: number;
  applies_to: RunbookAppliesTo;
  /** `null` without `cases:read`. */
  runs_30d: number | null;
  review_due_at: string | null;
  last_reviewed_at: string | null;
  last_reviewed_by: string | null;
  updated_at: string | null;
  updated_by: string | null;
  migrated_from: RunbookMigratedFrom | null;
  /**
   * The live version's investigator guidance length (Round 17); `null` without a live
   * version. Absent from an older server.
   */
  prompt_chars?: number | null;
  /**
   * Whether the live version is over the investigator guidance limit in force, so it
   * guides people only and the investigator is not given it (Round 17). Absent from an
   * older server.
   */
  over_guidance_budget?: boolean;
  /**
   * The current trial (Round 17): `state` reads `trial` when the runbook has no live version;
   * with one it stays `published` and this chip says "v5 in trial". Absent from an older server.
   */
  trial?: RunbookTrialSummary | null;
}

export interface RunbookReviewNote {
  by: string;
  at: string;
  text: string;
}

export interface RunbookVersionDoc {
  version: number;
  state: RunbookVersionState;
  definition: RunbookDefinition;
  /** Markdown source (§4.10.13). */
  source: string;
  /** SHA-256 of the canonical definition. */
  content_hash: string;
  author: string;
  created_at: string;
  submitted_by: string | null;
  submitted_at: string | null;
  published_by: string | null;
  published_at: string | null;
  superseded_at: string | null;
  retired_by: string | null;
  retired_at: string | null;
  review_notes: RunbookReviewNote[];
  import_notes: string[];
  /**
   * Investigator guidance length, measured against the investigator guidance limit in
   * force (`RunbookDetail.prompt_budget`).
   */
  prompt_chars: number;
}

export interface RunbookVersionListItem {
  version: number;
  state: RunbookVersionState;
  published_by: string | null;
  published_at: string | null;
  /**
   * The reasons a reviewer gave when sending this version back to draft, oldest first (the
   * same notes its version document carries), so History shows them on every entry. Absent
   * from an older server.
   */
  review_notes?: RunbookReviewNote[];
}

/**
 * `GET /api/runbooks/{id}`. `draft` and `in_review` are present only to a holder of
 * `runbooks:manage` or `runbooks:publish`. `retired` is the retired version of a retired
 * runbook (its last published text, with `retired_by` and `retired_at`), which the editor
 * shows read only and Restore makes live again; it is null otherwise. `revision` is sent
 * back as `expected_revision`. JSON object keys are strings, so `open_runs_by_version` is
 * keyed by the version number written as text. `prompt_budget` is the investigator
 * guidance limit in force (Round 17, `runbooks.investigator_guidance_max_chars`), which
 * every guidance meter reads; absent or 0 from an older server, which held 3,000.
 */
export interface RunbookDetail {
  summary: RunbookSummary;
  live: RunbookVersionDoc | null;
  draft: RunbookVersionDoc | null;
  in_review: RunbookVersionDoc | null;
  retired?: RunbookVersionDoc | null;
  versions: RunbookVersionListItem[];
  open_runs_by_version: Record<string, number>;
  revision: number;
  prompt_budget?: number;
  /** The current trial (Round 17). Absent from an older server. */
  trial?: RunbookTrialSummary | null;
  /**
   * Whether the working version can start a trial, with the sentence to show before the click
   * (Round 17). Null when the viewer cannot start one; absent from an older server.
   */
  trial_eligibility?: RunbookTrialEligibility | null;
}

/**
 * The Published runbooks over an investigator guidance limit (Round 17): each guides
 * people only. `budget` is the limit counted against (the one in force, or the
 * `guidance_budget` the request asked about).
 */
export interface RunbookGuidanceOverBudget {
  budget: number;
  count: number;
  runbook_ids: string[];
}

/** The one-shot migration's counts, for the Runbooks page's dismissible intro. */
export interface RunbookMigrationNotice {
  completed_at: string | null;
  published: number;
  draft: number;
  skipped: number;
}

/** `GET /api/runbooks` (the new shape; `?shape=v1` answers the legacy shape for one release). */
export interface RunbookLibrary {
  runbooks: RunbookSummary[];
  /** `null` when nothing was migrated. */
  migration: RunbookMigrationNotice | null;
  /**
   * Retired procedure id to the runbook id the one-shot migration gave it: the map a "Run a
   * runbook" automation rule saved with a retired procedure id resolves through at fire time.
   * Only the entries whose runbook the viewer may see; empty before the migration, when
   * nothing was migrated, or when the server could not read the migration record.
   */
  migrated_procedures: Record<string, string>;
  /** The investigator guidance limit in force (Round 17). Absent from an older server. */
  prompt_budget?: number;
  /**
   * The Published runbooks over the limit in force, or over `guidance_budget` when the
   * request named one (Round 17). Absent from an older server.
   */
  over_guidance_budget?: RunbookGuidanceOverBudget | null;
}

/** Query of `GET /api/runbooks`. */
export interface RunbookLibraryQuery {
  q?: string;
  state?: RunbookState;
  origin?: RunbookOrigin;
  show_replaced?: boolean;
  /**
   * Count the Published runbooks over this investigator guidance limit (3,000 to 30,000)
   * instead of the one in force: the Settings field's preview. The rows keep the limit in
   * force.
   */
  guidance_budget?: number;
}

export interface RunbookIssue {
  /** Where, for example `steps[3].lookup.filter`. */
  path: string;
  code: string;
  /** A plain sentence naming the fix. */
  message: string;
}

/** `POST /api/runbooks/validate`. Nothing is written. */
export interface RunbookValidation {
  issues: RunbookIssue[];
  prompt_chars: number;
  prompt_budget: number;
}

export interface MatchPreviewCase {
  case_id: string;
  case_number: string;
  title: string;
  explanation: MatchExplanation | null;
}

export interface MatchPreviewOther {
  case_id: string;
  case_number: string;
  title: string;
  winner_id: string;
  winner_title: string;
}

export interface MatchPreviewNearMiss {
  case_id: string;
  case_number: string;
  title: string;
  failed: MissedCriterion[];
}

export interface MatchPreviewCounts {
  gets_it: number;
  another_wins: number;
  near_misses: number;
}

/**
 * `POST /api/runbooks/match-preview` over the last 500 cases of 30 days: "Nothing is
 * attached and no metric changes." Lists hold at most 50; `counts` are exact.
 */
export interface MatchPreview {
  considered: number;
  window_label: string;
  gets_it: MatchPreviewCase[];
  another_wins: MatchPreviewOther[];
  near_misses: MatchPreviewNearMiss[];
  counts: MatchPreviewCounts;
  truncated: boolean;
}

export interface RunbookMetricsRunbookRow {
  id: string;
  title: string;
  started: number;
  completed: number;
  abandoned: number;
  median_minutes_to_complete: number | null;
}

export interface RunbookMetricsPhaseRow {
  runbook_id: string;
  phase: PhaseId;
  median_minutes: number | null;
}

export interface RunbookMetricsStepRow {
  runbook_id: string;
  step_id: string;
  title: string;
  median_minutes: number | null;
  skipped: number;
}

export interface RunbookMetricsCohort {
  cases: number;
  mttr_p50_minutes: number | null;
}

export interface RunbookMetricsRecentRun {
  run_id: string;
  case_id: string;
  case_number: string;
  runbook_id: string;
  title: string;
  version: number | null;
  status: RunStatus;
  attached_actor: string;
  started_at: string;
  completed_at: string | null;
  duration_minutes: number | null;
}

/**
 * `GET /api/runbooks/metrics` (needs `cases:read`). `partial` is true when a ledger
 * month reached its cap in the window. Cohorts are "comparison, not cause".
 */
export interface RunbookMetrics {
  window_label: string;
  partial: boolean;
  per_runbook: RunbookMetricsRunbookRow[];
  per_phase: RunbookMetricsPhaseRow[];
  per_step: RunbookMetricsStepRow[];
  coverage: { cases_with_run: number; human_handled_cases: number };
  /** At most 20 rules; each rule is untrusted text. */
  rules_without_runbook: Array<{ rule: string; cases: number }>;
  cohorts: {
    with_completed_run: RunbookMetricsCohort;
    without: RunbookMetricsCohort;
    note: 'comparison, not cause';
  };
  recent_runs: RunbookMetricsRecentRun[];
}

/**
 * `GET /api/cases/{case_id}/runbooks`. Evidence is redacted per viewer by the lookup
 * grants; `other_tasks` are the free-form case tasks shown as "Other tasks".
 */
export interface CaseRunbooks {
  runs: RunbookRun[];
  progress: Record<string, RunbookProgress>;
  /** Run id to the newer published version ("A newer version exists (v5)"). */
  newer_versions: Record<string, number>;
  other_tasks: CaseTask[];
  revision: number;
  /**
   * Every role the runs' steps name (`approval_role`, `owner_role` and a pending
   * approval's `required_role`) by the label a person knows it by ("soc_manager" is
   * "SOC manager"), for the approval wording. Plain text, read through `roleLabelsFrom`.
   * Absent from an older server.
   */
  role_labels?: Record<string, string>;
}

/** One entry of the Start runbook picker. */
export interface RunbookCandidate {
  id: string;
  title: string;
  summary: string;
  version: number;
  origin: RunbookOrigin;
  /** Best match, Other matches, Fallback, All published runbooks, Suggested by the AI. */
  group: 'best' | 'other' | 'fallback' | 'all' | 'suggested';
  phases: PhaseId[];
  explanation: MatchExplanation | null;
  /** The AI suggestion's reason (plain text), when `group` is `suggested`. */
  reason: string | null;
}

export interface RunbookCandidates {
  candidates: RunbookCandidate[];
}

/** `DELETE /api/runbooks/{id}/draft`; `removed` when it was never published. */
export interface RunbookDiscardResult {
  id: string;
  removed: boolean;
  detail: RunbookDetail | null;
}

/** `POST /api/cases/{case_id}/runbooks`; idempotent per case and runbook. */
export interface RunbookAttachResult {
  already_attached: boolean;
  run: RunbookRun | null;
  progress: RunbookProgress | null;
  revision: number;
}

/** The result of any write to one run (step, lookup, approval, draft, switch, abandon). */
export interface RunbookRunUpdate {
  run: RunbookRun;
  progress: RunbookProgress;
  revision: number;
  /** The run's roles by their labels, as on {@link CaseRunbooks}. Absent from an older server. */
  role_labels?: Record<string, string>;
}

/** The dry-run estimate of one AI call (the report summary estimate shape). */
export interface AiCallEstimate {
  prompt_tokens: number;
  max_output_tokens: number;
  total_tokens: number;
  /** Present only with `models:read`. */
  cost: number | null;
  simulated: boolean;
  model: string | null;
}

/** `POST .../runbooks/suggest`: a suggestion a person must select, or the dry-run estimate. */
export interface RunbookSuggestion {
  candidate: RunbookCandidate | null;
  estimate: AiCallEstimate | null;
}

/** `POST .../steps/{step_id}/draft`: the updated run, or the dry-run estimate. */
export interface RunbookStepDraftResult {
  update: RunbookRunUpdate | null;
  estimate: AiCallEstimate | null;
}

/** `POST /api/runbooks/progress`: case id to progress. */
export type RunbookProgressMap = Record<string, RunbookProgress>;

/** One required step still open, in the body of `409 runbook_steps_open`. */
export interface RunbookStepsOpen {
  run_id: string;
  step_id: string;
  title: string;
  status: StepStatus;
}

export interface RunbookStepsOpenDetail {
  required_open: number;
  steps: RunbookStepsOpen[];
}

/**
 * The body of `409 runbook_conflict` (`{"detail": RunbookConflictDetail}`). It answers
 * two different things, told apart by `exists`:
 *
 * - A stale write: the runbook, run or step changed since the person read it (a stale
 *   `expected_revision`), or a version's text changed after it was reviewed. `revision`
 *   (a library runbook or a run) or `step_revision` (one step) is the current revision,
 *   and `latest` the current state where the server can read it for this viewer (a
 *   `RunbookDetail` on the library routes, a `RunbookRunUpdate` on the case routes). Show
 *   it and keep the person's own edits; never retry the write unseen.
 * - On create and import, an id that is already taken: `exists: true`. This is not a
 *   stale write: ask for another id. `latest` (and `revision`) then describe the runbook
 *   that holds the id, when this viewer may read it.
 */
export interface RunbookConflictDetail {
  code: 'runbook_conflict';
  message: string;
  /** The current revision of the runbook or run. */
  revision?: number;
  /** The current revision of the one step that changed (the step routes). */
  step_revision?: number;
  /** The current state, when the server could read it for this viewer. */
  latest?: RunbookDetail | RunbookRunUpdate;
  /** True when a create or import named an id that is already taken. */
  exists?: boolean;
}

/** SSE `case.runbook` frame: progress only, to holders of `runbooks:read` and `cases:read`. */
export interface CaseRunbookFrame {
  case_id: string;
  run_id: string;
  progress: RunbookProgress;
  revision: number;
}

// --------------------------------------------------------------------------- //
// §4.10.15 request bodies
// --------------------------------------------------------------------------- //
/** Create a draft, validate, import, or (match preview only) name an existing runbook. */
export interface RunbookSourceBody {
  definition?: RunbookDefinition;
  source?: string;
  id?: string;
  /** The old write shape's key: any value answers `410 runbooks_moved`. Never sent. */
  content?: never;
}

export interface RunbookDraftBody {
  definition?: RunbookDefinition;
  source?: string;
  expected_revision: number;
}

/** `POST /api/runbooks/{id}/submit`: the version sent for review. */
export interface RunbookVersionBody {
  version: number;
  expected_revision?: number;
}

/**
 * `POST /api/runbooks/{id}/publish`. Publishing makes the text trusted investigator
 * guidance (#9), so it is bound to what the publisher reviewed: `expected_revision`
 * (the detail's `revision`) is required, and `content_hash` (the reviewed version's
 * `content_hash`) should always be sent. A mismatch answers `409 runbook_conflict`.
 */
export interface RunbookPublishBody {
  version: number;
  expected_revision: number;
  content_hash?: string | null;
  /**
   * Round 17: why the publisher publishes from a trial that reads "Not enough evidence yet"
   * or "Trial behind" (required then: `422 runbook_trial_reason_required`).
   */
  trial_override_reason?: string | null;
}

export interface RunbookRejectBody {
  version: number;
  /** 1 to 5,000 characters. */
  reason: string;
  expected_revision?: number;
}

export interface RunbookRevisionBody {
  expected_revision?: number;
}

export interface RunbookAttachBody {
  runbook_id: string;
  note?: string;
}

/**
 * `PATCH .../steps/{step_id}`. A stale `expected_revision` answers
 * `409 runbook_conflict` with the latest state. `assignee: null` clears it.
 */
export interface RunbookStepUpdate {
  expected_revision: number;
  status?: StepStatus;
  assignee?: string | null;
  note?: string;
  reason?: string;
  decision?: { option_id: string };
  action_record?: { where?: string; outcome?: string; performed_at?: string };
  evidence_link?: { kind?: 'link' | 'ticket'; url?: string; label?: string };
}

export interface StepApprovalBody {
  decision: 'approve' | 'reject';
  reason?: string;
}

export interface StepDraftConfirmBody {
  /** The draft as the person edited it (1 to 20,000 characters). */
  text: string;
}

export interface RunbookLookupTestBody {
  lookup: LookupTemplate;
  case_id: string;
}

/**
 * Every error code the runbook API answers (§4.10.15 and the routes as built), for the
 * page states. The library and case routes answer `{"detail": {"code", "message",
 * ...}}`; `runbooks_moved` (an old-shape write, `410`) puts `code` beside a string
 * `detail` instead. Read both through one helper, never by matching the message.
 */
export type RunbookErrorCode =
  /** 404: the runbook does not exist or the caller cannot see it. */
  | 'runbook_not_found'
  /** 404: that version does not exist or is a draft the caller cannot see. */
  | 'runbook_version_not_found'
  | 'run_not_found'
  | 'step_not_found'
  /** 404 on the case routes: the case does not exist. */
  | 'case_not_found'
  /**
   * 409, two forms (see {@link RunbookConflictDetail}): the runbook, run or step changed
   * since it was read (a stale `expected_revision`, or a version whose text changed after
   * review), or, on create and import, the id is already taken (`exists: true`).
   */
  | 'runbook_conflict'
  /** 422 with `issues[]`. */
  | 'runbook_invalid'
  /**
   * 422 with `length` and `budget`: the investigator guidance was over the fixed limit of
   * an older server. No longer answered since Round 17 (a version over the limit can be
   * published, and the investigator is not given it); kept so an older server's answer
   * still reads.
   */
  | 'runbook_prompt_budget'
  /** 409: built-ins are read-only (duplicate one instead). */
  | 'runbook_readonly'
  /** 409: an illegal transition, or a run write while runbooks are off. */
  | 'runbook_state'
  /** 409: a library or run document reached a size limit (`limit` names which). */
  | 'runbook_limit'
  /** 409: at most 5 runs per case. */
  | 'run_limit'
  /** 409: the step cannot take that change in its current state. */
  | 'step_state'
  /** 403: the approver must differ from the author (or the recorder). */
  | 'runbook_distinct_approver'
  /** 403: the caller does not hold the step's approval role. */
  | 'runbook_approval_role'
  /** 409: AI drafts or suggestions are turned off in Settings. */
  | 'runbook_ai_disabled'
  /** 429: the day's AI budget is used up; nothing changed. */
  | 'runbook_ai_budget'
  /** 504: the AI call ran past its time; nothing changed. */
  | 'runbook_ai_timeout'
  /** 503: no AI model is available; nothing changed. */
  | 'runbook_ai_unavailable'
  /** 502: the AI answered without usable text; nothing changed. */
  | 'runbook_ai_invalid'
  /** 422: the id is reserved or belongs to a built-in. */
  | 'runbook_id_reserved'
  /** 409: the library is read-only in Demo Mode. */
  | 'runbook_demo_readonly'
  /** 422: the version cannot start a trial; the body names the reason and its sentence. */
  | 'runbook_trial_ineligible'
  /** 409: the version is in a trial; stop the trial to edit it. */
  | 'runbook_trial_active'
  /** 409: no trial to stop, or one already running on this runbook. */
  | 'runbook_trial_state'
  /** 409: the deployment's limit of running trials is reached. */
  | 'runbook_trial_limit'
  /** 422: publishing from a weak or behind reading needs a reason. */
  | 'runbook_trial_reason_required'
  /** 409: the settings require a trial before an operator version is published. */
  | 'runbook_trial_required'
  /** 409 on a case close sent with `require_open_steps_reason` (see {@link RunbookStepsOpenDetail}). */
  | 'runbook_steps_open'
  /** 410: an old-shape write (`/api/playbooks*`, `{id, content}` bodies, run-playbook). */
  | 'runbooks_moved'
  /** 409: runbook figures are hidden while row-level data scope is on. */
  | 'runbook_scope_unsupported'
  /** 400: `window` is not a window the metrics endpoint understands. */
  | 'runbook_window_invalid'
  /** 413: a request body over the library's size bound. */
  | 'runbook_body_too_large'
  /** 503: the lookup could not run (its source failed, it ran past its time, or another lookup on the run is still running). */
  | 'lookup_unavailable'
  /** 503: the runbook store could not be read or written. */
  | 'runbook_store_unavailable';

// --------------------------------------------------------------------------- //
// Round 17 runbook trials. A trial runs a version that is in review in a separate
// investigation beside the normal one, on the same new cases, and compares what Agentic
// SOC would do; a publisher then decides whether to publish it. It never changes a case,
// a verdict or what Agentic SOC decides (#3).
// --------------------------------------------------------------------------- //
/** `collecting` samples new cases; `complete` stopped sampling and waits for a decision (still "In trial"); `ended` is history. */
export type RunbookTrialPhase = 'collecting' | 'complete' | 'ended';
export type RunbookTrialEndReason = 'published' | 'stopped' | 'sent_back' | 'retired' | 'version_changed';
/** The one reading a trial shows, never a score. */
export type RunbookTrialReading = 'trial_behind' | 'not_enough_evidence' | 'trial_ahead' | 'no_clear_difference';
/** Why a version cannot start a trial: the investigator would never be given it. */
export type RunbookTrialIneligibleReason =
  | 'runbooks_off'
  | 'guidance_off'
  | 'trials_off'
  | 'builtin'
  | 'not_in_review'
  | 'fallback'
  | 'no_criteria'
  | 'after_verdict'
  | 'never_matches_before_verdict'
  | 'invalid'
  | 'over_guidance_limit';
/** What an arm would do with a case: close it automatically, escalate it, or leave it for a person. */
export type RunbookTrialAction = 'close' | 'escalate' | 'person';
export type RunbookTrialExclusion =
  | 'policy_drift'
  | 'trial_lost_match'
  | 'lost_on_restart'
  | 'failed'
  | 'timeout'
  | 'budget'
  | 'kill_switch'
  | 'spend_cap'
  | 'headroom'
  | 'reset'
  | 'trial_ended'
  | 'demo_paused';
export type RunbookTrialIncumbentKind = 'none' | 'earlier_version' | 'other_runbook';

/** Whether a version can start a trial, with the sentence shown before the click. */
export interface RunbookTrialEligibility {
  eligible: boolean;
  reason: RunbookTrialIneligibleReason | null;
  message: string;
}

/**
 * The trial chip of a library row and the editor header. Without `cases:read` only `version`
 * and `phase` are filled.
 */
export interface RunbookTrialSummary {
  trial_id: string;
  version: number;
  phase: RunbookTrialPhase;
  started_at: string | null;
  started_by: string | null;
  paired: number | null;
  reading: RunbookTrialReading | null;
}

/** The settings snapshotted on a trial when it starts. `sample_rate` null is automatic. */
export interface RunbookTrialSettings {
  target_pairs: number;
  min_days: number;
  max_days: number;
  sample_rate: number | null;
  max_cases_per_day: number;
  lookup_dry_run: boolean;
  disagreement_review: boolean;
}

export interface RunbookTrialCounters {
  population: number;
  sampled: number;
  recorded: number;
  /** Sampled cases the router closed on its benign shortcut: counted, never recorded. */
  identical: number;
  excluded: Record<string, number>;
  skipped: Record<string, number>;
  cap_days: number;
}

/** `count` of `of`; `rate` and its Wilson 95% `interval` only from `minimum` (30). */
export interface RunbookTrialShare {
  count: number;
  of: number;
  minimum: number;
  rate: number | null;
  interval: [number, number] | null;
}

/** One column of the comparison: the normal investigation, or the trial. */
export interface RunbookTrialArm {
  arm: 'normal' | 'trial';
  would_close: RunbookTrialShare;
  would_escalate: RunbookTrialShare;
  left_for_person: RunbookTrialShare;
  agreed_with_people: RunbookTrialShare;
  made_no_call: number;
  missed_threats: number;
  right_calls: RunbookTrialShare;
  /** `null` without `cost:view`. */
  median_cost_usd: number | null;
  median_seconds: number | null;
}

export interface RunbookTrialCaseRef {
  case_id: string;
  case_number: string;
  /** Untrusted text: render as text. */
  rule: string;
}

export interface RunbookTrialDisagreements {
  paired: number;
  same_verdict: number;
  discordant: number;
  classified: number;
  trial_right: number;
  normal_right: number;
  waiting: number;
  unlabelled: number;
  reviews_requested: number;
  trial_only_missed: RunbookTrialCaseRef[];
  work_off_people: number;
  work_off_people_false_positive: number;
  work_off_people_threat: number;
}

/** Exact two-sided McNemar on `(b, c)` with the threshold in force. */
export interface RunbookTrialTest {
  b: number;
  c: number;
  p_exact: number | null;
  chi2_corrected: number | null;
  alpha: number;
  interim: boolean;
  significant: boolean;
}

/** One reason behind the reading: a stable code and the numbers it compares. */
export interface RunbookTrialReadingReason {
  code:
    | 'trial_only_missed_threat'
    | 'normal_right_more_often'
    | 'trial_right_more_often'
    | 'min_days'
    | 'min_pairs'
    | 'waiting_for_classification'
    | 'classified_disagreements'
    | 'changed_few_cases'
    | 'no_significant_difference'
    | (string & {});
  have: number | null;
  need: number | null;
}

export interface RunbookTrialReadingView {
  reading: RunbookTrialReading;
  reasons: RunbookTrialReadingReason[];
  paired: number;
  target_pairs: number;
  days_running: number;
  min_days: number;
  alpha: number;
  interim: boolean;
}

export interface RunbookTrialIncumbentRow {
  kind: RunbookTrialIncumbentKind;
  runbook_id: string | null;
  version: number | null;
  paired: number;
  discordant: number;
  trial_right: number;
  normal_right: number;
  waiting: number;
}

/** The People column: a comparison, not a cause. */
export interface RunbookTrialPeople {
  cases: number;
  classified: number;
  false_positive: number;
  threat: number;
  resolved: number;
  median_resolve_seconds: number | null;
  trial_matched: RunbookTrialShare;
  normal_matched: RunbookTrialShare;
  note: 'comparison, not cause';
}

export interface RunbookTrialRuleRow {
  /** Untrusted text: render as text. */
  rule: string;
  paired: number;
  discordant: number;
  trial_right: number;
  normal_right: number;
}

export interface RunbookTrialSeparate {
  identical_by_construction: number;
  not_consulted: number;
  pending: number;
  excluded: Record<string, number>;
}

export interface RunbookTrialLookupTotals {
  records: number;
  ok: number;
  empty: number;
  partial: number;
  error: number;
  not_applicable: number;
}

export interface RunbookTrialMetaView {
  trial_id: string;
  version: number;
  content_hash: string;
  phase: RunbookTrialPhase;
  started_at: string;
  started_by: string;
  ended_at: string | null;
  ended_by: string | null;
  end_reason: RunbookTrialEndReason | null;
  end_note: string | null;
  settings: RunbookTrialSettings;
  counters: RunbookTrialCounters;
}

/** `GET /api/runbooks/{id}/trial`. Every cost is null (and `cost_withheld` true) without `cost:view`. */
export interface RunbookTrialView {
  runbook_id: string;
  trial: RunbookTrialMetaView | null;
  reading: RunbookTrialReadingView | null;
  normal: RunbookTrialArm | null;
  with_trial: RunbookTrialArm | null;
  disagreements: RunbookTrialDisagreements | null;
  test: RunbookTrialTest | null;
  people: RunbookTrialPeople | null;
  incumbents: RunbookTrialIncumbentRow[];
  per_rule: RunbookTrialRuleRow[];
  lookups: RunbookTrialLookupTotals | null;
  separate: RunbookTrialSeparate | null;
  previous: RunbookTrialSummary[];
  cost_withheld: boolean;
  spend_usd: number | null;
  generated_at: string;
}

/** One arm of a record; `hidden: 'until_closed'` withholds the verdict and the action. */
export interface RunbookTrialRecordArmView {
  hidden: 'until_closed' | null;
  verdict: string | null;
  action: RunbookTrialAction | null;
  status: string | null;
  cost_usd: number | null;
}

export interface RunbookTrialRecordView {
  record_id: string;
  case_id: string;
  case_number: string;
  sampled_at: string;
  /** Untrusted text: render as text. */
  rule: string;
  incumbent_kind: RunbookTrialIncumbentKind;
  normal: RunbookTrialRecordArmView;
  with_trial: RunbookTrialRecordArmView;
  people: 'false_positive' | 'true_positive' | null;
  /** Null while the record is blinded: whether a review was asked would say why the case was picked. */
  review_requested: boolean | null;
  excluded: boolean;
  exclusion_reason: RunbookTrialExclusion | null;
}

/** `GET /api/runbooks/{id}/trial/records`: 50 blinded records a page, newest first. */
export interface RunbookTrialRecordsPage {
  records: RunbookTrialRecordView[];
  total: number;
  next_cursor: string | null;
}

/**
 * `GET /api/runbooks/{id}/trial/preview` (`cases:read`, and `runbooks:manage` or `runbooks:publish`):
 * what a trial of `version` would sample, for the Start trial dialog. `matched` of `considered`
 * cases from the last `days` days would have been in its population on the facts as they stood
 * before the verdict, about `per_day` a day; `at_least` marks lower bounds from a capped read.
 * `daily_spend_usd` is null without `cost:view`.
 */
export interface RunbookTrialPreview {
  version: number;
  considered: number;
  matched: number;
  days: number;
  per_day: number;
  at_least: boolean;
  eligibility: RunbookTrialEligibility;
  settings: RunbookTrialSettings;
  max_shadow_runs_per_day: number;
  daily_spend_usd: number | null;
  budget_headroom: number;
  /** The headroom rule has a daily (or a monthly) budget limit to measure against. */
  headroom_daily: boolean;
  headroom_monthly: boolean;
  active_trials: number;
  max_active_trials: number;
  trials_enabled: boolean;
  /**
   * Row-level data scope applies to the viewer, so no case was counted: the dialog says
   * the figures are hidden instead of "No case in the last 30 days". Absent from an older
   * server, which reads as false.
   */
  scoped?: boolean;
}

/** `POST /api/runbooks/{id}/trial`. */
export interface RunbookTrialStartBody {
  version: number;
  content_hash: string;
  expected_revision: number;
  /** 30 to 2,000; the setting's default when absent. */
  target_pairs?: number | null;
  /** 1 to 90; the setting's default when absent. */
  min_days?: number | null;
}

/** `POST /api/runbooks/{id}/trial/stop`: back to In review, with a reason. */
export interface RunbookTrialStopBody {
  /** 1 to 5,000 characters. */
  reason: string;
  expected_revision?: number | null;
}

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
import type { components } from './api-types.gen';
import type { SeverityLevel } from './types-rules';

/** Round 21 (R21-RBS): how a runbook is chosen. */
export type RunbookSelectionMethod = 'rules' | 'scored' | 'similar' | 'ai_shortlist';
/** Round 21 (R21-RBS): what a selection did and why, as the server records it (untrusted text). */
export type RunbookSelectionRecord = components['schemas']['SelectionRecord'];
/** Round 21 (R21-RBS): how sure a selection was (`guides_agent`, `people_only`, `fallback`, `none`). */
export type RunbookSelectionPosture = RunbookSelectionRecord['posture'];
/** One weighted factor of a Weighted score pick (the contribution added, four decimals). */
export type RunbookSelectionFactor = components['schemas']['SelectionFactor'];
/** What AI picks from a shortlist asked and answered (the reason is AI text, shown as text). */
export type RunbookSelectionAi = components['schemas']['SelectionAi'];
/** Round 21 (R21-RBS part 4): one method's pick on a case now, at no cost. */
export type RunbookMethodPick = components['schemas']['MethodPick'];
/** `GET /api/cases/{case_id}/runbooks/selection`: every method's pick on the case now. */
export type RunbookCaseSelection = components['schemas']['CaseSelectionComparison'];
/** One method's counts over the recent cases (Settings Compare). */
export type RunbookSelectionMethodSummary = components['schemas']['SelectionMethodSummary'];
/** One case where the methods differ (Settings Compare, at most 50). */
export type RunbookSelectionDifference = components['schemas']['SelectionDifference'];
/** One method's pick in a difference row. */
export type RunbookMethodPickBrief = components['schemas']['MethodPickBrief'];
/** `POST /api/runbook-selection/compare`: what each method would choose on the recent cases. */
export type RunbookSelectionComparison = components['schemas']['SelectionComparison'];
/** `GET /api/runbook-selection/trials-affected`: the running trials a change of method ends. */
export type RunbookSelectionTrialsAffected = components['schemas']['SelectionTrialsAffected'];
/** One running trial a change of method would end. */
export type RunbookSelectionTrialRef = components['schemas']['SelectionTrialRef'];
/** Round 21 (R21-RBS): the case's recorded selection facts (untrusted, stored, never indexed). */
export type CaseSelectionFacts = components['schemas']['CaseSelectionFacts'];

/** The body of `POST /api/runbook-selection/compare`: an unsaved `runbooks.selection` draft. */
export interface RunbookSelectionCompareBody {
  settings?: { runbooks: { selection: Record<string, unknown> } } | null;
}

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
 * whole or cut). Round 21 adds `people_only` (a choice that is not confident is attached for
 * people only and never guides the investigator; recorded once a method other than Rules
 * is in force).
 */
export type RunbookGuidanceStatus =
  | 'matched'
  | 'fallback'
  | 'no_match'
  | 'guidance_off'
  | 'runbooks_off'
  | 'library_unavailable'
  | 'selection_failed'
  | 'over_budget'
  | 'people_only';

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
  /**
   * Round 19 Move back to trial: who withdrew this published version and why (it is then
   * superseded), who made it live again while another was in trial, and the version whose
   * text this one copies. Absent from an older server.
   */
  withdrawn_by?: string | null;
  withdrawn_at?: string | null;
  /** Plain text: render as text. */
  withdrawn_reason?: string | null;
  reinstated_by?: string | null;
  reinstated_at?: string | null;
  copied_from?: number | null;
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
  /** Round 19 Move back to trial, as on `RunbookVersionDoc`. Absent from an older server. */
  withdrawn_by?: string | null;
  withdrawn_at?: string | null;
  /** Plain text: render as text. */
  withdrawn_reason?: string | null;
  reinstated_by?: string | null;
  reinstated_at?: string | null;
  copied_from?: number | null;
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
  /**
   * Round 19: whether the live version can be moved back to trial, and why not. Sent to a
   * holder of `runbooks:publish` on an operator runbook with a live version and no trial
   * running; null otherwise, absent from an older server.
   */
  return_to_trial?: RunbookTrialEligibility | null;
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
  /** Round 21: worth checking, never blocking (`shared_rule`, `duplicates_builtin`); absent
   *  from an older server. */
  warnings?: RunbookIssue[];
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
  /** Round 21 (R21-RBS): the method the preview chose with. Absent from an older server: Rules. */
  method?: RunbookSelectionMethod;
  /** AI picks from a shortlist's close calls (the AI is never asked by a preview). */
  close_calls?: number;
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

/** Round 19: the runs of one version (`version` 0: every version) and the cases it guided. */
export interface RunbookPerformanceVersionRow {
  version: number;
  started: number;
  completed: number;
  abandoned: number;
  active: number;
  median_minutes: number | null;
  /** From 10 completed runs. */
  p90_minutes: number | null;
  guided_cases: number;
  auto_closed: number;
  escalated: number;
  left_for_person: number;
}

export interface RunbookPerformancePhaseRow {
  phase: PhaseId;
  median_minutes: number | null;
  runs: number;
}

export interface RunbookPerformanceStepRow {
  step_id: string;
  /** Plain text. */
  title: string;
  phase: string;
  position: number;
  median_minutes: number | null;
  done: number;
  skipped: number;
}

export interface RunbookPerformanceGuided {
  cases: number;
  verdicts: Record<string, number>;
  auto_closed: number;
  escalated: number;
  left_for_person: number;
  classified: number;
  people_false_positive: number;
  people_threat: number;
  agreed: RunbookTrialShare;
  auto_closed_threats: number;
  mttr_p50_minutes: number | null;
  mttr_cases: number;
}

/**
 * `GET /api/runbooks/{id}/performance?window=` (Round 19; `cases:read`): runs started in the
 * window, how they were attached, phase and step medians, the guided cases created in the
 * window and the cohorts (comparison, not cause). `partial` marks lower bounds. No cost.
 */
export interface RunbookPerformance {
  runbook_id: string;
  window_label: string;
  partial: boolean;
  generated_at: string;
  runs: RunbookPerformanceVersionRow;
  by_version: RunbookPerformanceVersionRow[];
  attached_by: Record<'rule' | 'fallback' | 'person' | 'suggestion', number>;
  /** Round 21 (R21-RBS): the `rule` runs a selection method attached for people only. */
  attached_people_only?: number;
  phases: RunbookPerformancePhaseRow[];
  steps: RunbookPerformanceStepRow[];
  guided: RunbookPerformanceGuided;
  cohorts: RunbookMetrics['cohorts'];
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

/**
 * Round 21 (RBT): the only trial fact the Start runbook picker carries, the version in
 * trial. Never the trial's id, phase, reading or figures, and never whether a case was
 * sampled (the blinding rule).
 */
export interface RunbookCandidateTrial {
  /** The version in trial. */
  version: number;
}

/** One entry of the Start runbook picker. */
export interface RunbookCandidate {
  id: string;
  title: string;
  summary: string;
  version: number;
  origin: RunbookOrigin;
  /**
   * Best match, Other matches, Fallback, All published runbooks, Suggested by the AI,
   * In trial (not published yet: listed last, to people who manage or publish runbooks).
   */
  group: 'best' | 'other' | 'fallback' | 'all' | 'suggested' | 'in_trial';
  phases: PhaseId[];
  explanation: MatchExplanation | null;
  /** The AI suggestion's reason (plain text), when `group` is `suggested`. */
  reason: string | null;
  /** Absent from an older server: read as true. */
  startable?: boolean;
  /** Why the entry cannot start (plain text), when `startable` is false. */
  unavailable_reason?: string | null;
  /** A later version of this runbook is in trial (on an `in_trial` entry, its own version). */
  trial?: RunbookCandidateTrial | null;
  /** Round 21 (R21-RBS): the selection record, on the Best match entry only. */
  selection?: RunbookSelectionRecord | null;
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

/**
 * Round 21 (R21-RBS): `POST /api/runbooks/match-preview` only. `method` previews with a
 * selection method (omitted: the method in force); AI picks from a shortlist is previewed
 * without the AI.
 */
export interface RunbookMatchPreviewBody extends RunbookSourceBody {
  method?: RunbookSelectionMethod | null;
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
  /**
   * Round 19: 503, Move back to trial wrote the library but the trial could not start (the
   * detail says `reverted` and `trial`); 503 a trial read failed; 400 a records cursor that
   * this server did not issue for these filters.
   */
  | 'runbook_trial_not_started'
  | 'runbook_trial_unavailable'
  | 'runbook_trial_cursor_invalid'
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
/** Round 20 (LOGS): `mode_changed` ends the investigator log access comparison once investigations read all sources. */
export type RunbookTrialEndReason = 'published' | 'stopped' | 'sent_back' | 'retired' | 'version_changed' | 'mode_changed';
/** Round 20 (LOGS-D15): what a trial measures; `investigator_mode` is the investigator log access comparison. */
export type RunbookTrialSubject = 'runbook' | 'investigator_mode';
/** The one reading a trial shows, never a score. */
export type RunbookTrialReading = 'trial_behind' | 'not_enough_evidence' | 'trial_ahead' | 'no_clear_difference';
/** Round 19: how a trial started (`returned`: Move back to trial). */
export type RunbookTrialOrigin = 'start' | 'returned';
/** Round 19: what new cases get while a version moved back to trial is measured. */
export type RunbookReturnMeanwhile = 'previous' | 'none';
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
  | 'over_guidance_limit'
  // Round 19: the text equals the live version's; Move back to trial refusals.
  | 'same_as_live'
  | 'has_working_version'
  | 'trial_running'
  | 'not_published';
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
  | 'demo_paused'
  // Round 20 (LOGS): the comparison could not give the separate investigation the live run's guidance.
  | 'guidance_unavailable';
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
  /** Round 19 (hidden like `paired` without `cases:read`). Absent from an older server. */
  target_pairs?: number | null;
  min_days?: number | null;
  origin?: RunbookTrialOrigin;
  reading_at?: string | null;
  /** Round 20 (LOGS-D15). Absent reads `runbook`. */
  subject?: RunbookTrialSubject;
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

/** Round 19: the calls, tokens and cost of one model or role (cost null without `cost:view`). */
export interface RunbookTrialSpendCellView {
  calls: number;
  tokens: number;
  cost_usd: number | null;
}

/** The counters as a viewer sees them (Round 19: every cost null without `cost:view`). */
export interface RunbookTrialCountersView {
  population: number;
  sampled: number;
  recorded: number;
  /** Sampled cases the router closed on its benign shortcut: counted, never recorded. */
  identical: number;
  excluded: Record<string, number>;
  skipped: Record<string, number>;
  cap_days: number;
  /** Round 19: the separate investigations' spend in all (null without `cost:view`). */
  spend_usd?: number | null;
  /** Round 19: the Lookup dry run per step id (`other` for steps after the 12th). */
  lookup_steps?: Record<string, Record<'ok' | 'empty' | 'partial' | 'error' | 'not_applicable', number>>;
  /** Round 19: spend by model (8 named, then `other`; names are plain text) and by role. */
  models?: Record<string, RunbookTrialSpendCellView>;
  roles?: Record<string, RunbookTrialSpendCellView>;
}
/** The Round 17 name of the counters a trial view carries. */
export type RunbookTrialCounters = RunbookTrialCountersView;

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
  /** Round 19: always 0 (kept for one release); the Console shows `blinded` as Hidden. */
  waiting: number;
  /** Round 19: paired cases hidden while open or in review; answers count only the others. */
  blinded?: number;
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
  /** Round 19: paired cases hidden while open or in review; answers count only the others. */
  blinded?: number;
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
  counters: RunbookTrialCountersView;
  /** Round 19. Absent from an older server. */
  reading_at?: string | null;
  origin?: RunbookTrialOrigin;
  returned_from_version?: number | null;
  meanwhile?: RunbookReturnMeanwhile | null;
  restored_version?: number | null;
  /** The ended trial the withdrawn version was published from (the banner link). */
  published_from_trial?: string | null;
  /** Round 20 (LOGS-D15). Absent reads `runbook`. */
  subject?: RunbookTrialSubject;
  /** Round 21 (R21-RBS): the selection method in force when the trial started (null: unknown). */
  selection_method?: RunbookSelectionMethod | null;
  /** `selection_changed`: a change of selection method ended the trial. */
  ended_because?: 'selection_changed' | null;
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
  /** Round 19: the progress toward the target and the projection. Absent from an older server. */
  progress?: RunbookTrialProgress | null;
  generated_at: string;
}

/** One arm of a record; `hidden: 'until_closed'` withholds every answer below. */
export interface RunbookTrialRecordArmView {
  hidden: 'until_closed' | null;
  verdict: string | null;
  action: RunbookTrialAction | null;
  status: string | null;
  cost_usd: number | null;
  /** Round 19 (null while hidden; `calls`, `tokens` and `tools` null when not recorded). */
  confidence?: number | null;
  risk_score?: number | null;
  seconds?: number | null;
  calls?: number | null;
  tokens?: number | null;
  tool_steps?: number | null;
  tools?: Record<string, number> | null;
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
  /**
   * Round 19: the record's attributes (shown even while hidden: they are not answers).
   * `source_label` is the source's display name only for `sources:read`; untrusted text.
   * `lookups` is null while hidden. Absent from an older server.
   */
  day?: string;
  tier?: number | null;
  severity?: string | null;
  source_id?: string | null;
  source_label?: string | null;
  entity_kind?: string | null;
  lookups?: RunbookTrialLookupCounts | null;
}

/** Round 19: a record's Lookup dry run counts by status. */
export interface RunbookTrialLookupCounts {
  ok: number;
  empty: number;
  partial: number;
  error: number;
  not_applicable: number;
}

/**
 * `GET /api/runbooks/{id}/trial/records`: 50 blinded records a page. Round 19 filters:
 * attribute filters (`rule`, `day`, `incumbent`, `severity`, `source_id`, `entity_kind`,
 * `tier`, `people`, `excluded`) may return hidden records; answer filters (`disagreement`,
 * `normal_action`, `trial_action`, `verdict_cell`) consider paired records that can be shown.
 * `sort` is `newest` (default), `oldest`, `rule` or `case`.
 */
export interface RunbookTrialRecordsPage {
  records: RunbookTrialRecordView[];
  total: number;
  next_cursor: string | null;
  /** Round 19: records matching every filter. */
  filtered_total?: number;
  /** Round 19: with an answer filter, the hidden paired records matching the attribute filters. */
  hidden_by_blinding?: number;
}

/** Round 19: the query of `GET /api/runbooks/{id}/trial/records`. */
export interface RunbookTrialRecordsQuery {
  trial_id?: string;
  cursor?: string;
  rule?: string;
  day?: string;
  incumbent?: RunbookTrialIncumbentKind;
  severity?: string;
  source_id?: string;
  entity_kind?: string;
  tier?: 0 | 1 | 2 | 3;
  people?: 'false_positive' | 'true_positive' | 'waiting' | 'unlabelled';
  excluded?: 'true' | 'false' | RunbookTrialExclusion;
  disagreement?: 'true' | 'false';
  normal_action?: RunbookTrialAction;
  trial_action?: RunbookTrialAction;
  /** `<normal>:<trial>` over FALSE_POSITIVE, TRUE_POSITIVE, NEEDS_HUMAN and none. */
  verdict_cell?: string;
  sort?: 'newest' | 'oldest' | 'rule' | 'case';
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
  /**
   * Round 19 estimates: paired cases a day (`min(per_day, max_cases_per_day)`), the days to
   * the target (null with no case a day), and with `cost:view` the median normal investigation
   * cost and the target's cost. For `mode=return`: the live version, its open runs and the
   * meanwhile options. Absent from an older server.
   */
  estimated_paired_per_day?: number | null;
  estimated_days?: number | null;
  median_case_cost_usd?: number | null;
  estimated_cost_usd?: number | null;
  live_version?: number | null;
  open_runs_on_live?: number | null;
  meanwhile_options?: RunbookReturnMeanwhileOption[];
  /**
   * Round 21 (R21-RBS part 4): the selection method in force, the one `matched` was counted
   * with and a started trial records. Absent from an older server: Rules.
   */
  selection_method?: RunbookSelectionMethod;
}

/** Round 19: one choice of what new cases get while a version moved back to trial is measured. */
export interface RunbookReturnMeanwhileOption {
  meanwhile: RunbookReturnMeanwhile;
  available: boolean;
  version: number | null;
  published_at: string | null;
  published_by: string | null;
  over_guidance_budget: boolean;
  invalid: boolean;
  same_as_live: boolean;
  builtin_matches_again: string | null;
  builtin_title: string;
  /** The option's sentence. */
  message: string;
}

/** `POST /api/runbooks/{id}/return-to-trial` (Round 19). */
export interface RunbookReturnToTrialBody {
  expected_revision: number;
  /** The live version's number. */
  version: number;
  /** The live version's content hash. */
  content_hash: string;
  meanwhile?: RunbookReturnMeanwhile;
  /** 1 to 5,000 characters. */
  reason: string;
  target_pairs?: number | null;
  min_days?: number | null;
}

/** Round 19: the progress toward a trial's target and the projection. */
export interface RunbookTrialProgress {
  paired: number;
  target_pairs: number;
  days_running: number;
  min_days: number;
  max_days: number;
  /** b + c. */
  classified: number;
  /** 10 before the target, 0 from it. */
  classified_needed: number;
  discordant: number;
  disagreement_rate: RunbookTrialShare;
  paired_last_7_days: number;
  window_days: number;
  per_day: number | null;
  remaining_pairs: number;
  projected_target_day: string | null;
  projection: 'ended' | 'sampling_stopped' | 'reached' | 'no_recent_pairs' | 'after_max_days' | 'on_track';
  sampling_stopped_reason: 'record_bound' | 'max_days' | null;
  projected_paired_at_end: number | null;
  min_days_day: string;
  sampling_ends_day: string;
  smallest_one_sided: number;
  needed_c_for_ahead: number | null;
  needed_b_for_behind: number | null;
  alpha: number;
  interim: boolean;
}

/** Round 19 telemetry: one funnel step (`of` the step it is part of). */
export interface RunbookTrialFunnelStep {
  key: 'matched' | 'sampled' | 'identical' | 'recorded' | 'not_recorded' | 'left_out' | 'running' | 'not_consulted'
    | 'paired' | 'disagreed' | 'classified';
  count: number;
  of: number | null;
  reasons: Record<string, number>;
}

export interface RunbookTrialOutcomeArm {
  arm: 'normal' | 'trial';
  classified: number;
  false_positive: number;
  threat: number;
  closed_false_positive: number;
  not_closed_false_positive: number;
  closed_threat: number;
  not_closed_threat: number;
  right_calls: RunbookTrialShare;
  agreed: RunbookTrialShare;
  missed_threat_rate: RunbookTrialShare;
  extra_work_rate: RunbookTrialShare;
}

export interface RunbookTrialMatrixCell {
  normal: string;
  trial: string;
  count: number;
}

export interface RunbookTrialPairedDifference {
  classified: number;
  b: number;
  c: number;
  difference: number;
}

/** `low` inclusive, `high` exclusive (null: open end). */
export interface RunbookTrialBin {
  low: number;
  high: number | null;
  normal: number;
  trial: number;
}

export type RunbookTrialMetric =
  | 'seconds' | 'cost_usd' | 'confidence' | 'risk_score' | 'calls' | 'tokens' | 'tool_steps' | 'resolve_seconds';

export interface RunbookTrialDistribution {
  metric: RunbookTrialMetric;
  n_normal: number;
  n_trial: number;
  missing_normal: number;
  missing_trial: number;
  /** p50 from 3 values, p90 from 10; null below. */
  p50_normal: number | null;
  p90_normal: number | null;
  p50_trial: number | null;
  p90_trial: number | null;
  bins: RunbookTrialBin[];
}

export interface RunbookTrialCalibrationBin {
  low: number;
  high: number;
  normal_classified: number;
  trial_classified: number;
  normal_right: RunbookTrialShare;
  trial_right: RunbookTrialShare;
}

export interface RunbookTrialToolRow {
  tool: 'es_query' | 'enrich' | 'rag_retrieve' | 'other';
  normal_cases: RunbookTrialShare | null;
  trial_cases: RunbookTrialShare;
  normal_calls: number | null;
  trial_calls: number;
}

export interface RunbookTrialStepUse {
  step_id: string;
  /** Plain text. */
  title: string;
  lookup_tool: string;
  investigator_tool: string | null;
  used: RunbookTrialShare | null;
}

export interface RunbookTrialLookupStepRow {
  step_id: string;
  title: string;
  ok: number;
  empty: number;
  partial: number;
  error: number;
  not_applicable: number;
}

/** `paired` and `blinded` count every paired case; answers count only the `shown` ones. */
export interface RunbookTrialBreakdownRow {
  /** The records filter value of this row (`not_recorded` when the record lacks it). */
  key: string;
  /** Plain text: a source's display name only for `sources:read`, else the key. */
  label: string;
  paired: number;
  blinded: number;
  shown: number;
  discordant: number;
  trial_right: number;
  normal_right: number;
  unlabelled: number;
  normal_close: number;
  trial_close: number;
}

/** One operator day; ring fields null once the day left the 120-day ring; no spend. */
export interface RunbookTrialDayPoint {
  day: string;
  in_ring: boolean;
  population: number | null;
  sampled: number | null;
  shadows: number | null;
  identical: number | null;
  skipped: Record<string, number> | null;
  cap_reached: boolean | null;
  recorded: number;
  paired: number;
  excluded: number;
  blinded: number;
  discordant: number;
  reading: RunbookTrialReading | null;
  reading_paired: number | null;
  b: number | null;
  c: number | null;
}

export interface RunbookTrialSpendRow {
  /** Plain text. */
  name: string;
  calls: number;
  tokens: number;
  cost_usd: number | null;
}

export interface RunbookTrialSpend {
  spend_usd: number | null;
  per_paired_usd: number | null;
  projected_to_target_usd: number | null;
  by_model: RunbookTrialSpendRow[];
  by_role: RunbookTrialSpendRow[];
}

export interface RunbookTrialLimits {
  /** All trials since 00:00 UTC (null without `cost:view`). */
  trials_spent_today_usd: number | null;
  daily_spend_usd: number | null;
  budget_headroom: number;
  max_cases_per_day: number;
  max_shadow_runs_per_day: number;
  cap_days: number;
  skips: Record<string, number>;
}

export interface RunbookTrialReviews {
  requested: number;
  pending: number;
  completed: number;
  expired: number;
  classifications: Record<'false_positive' | 'true_positive' | 'benign' | 'unsure', number>;
  trial_right: number;
  normal_right: number;
}

export type RunbookTrialBreakdownKey = 'rule' | 'severity' | 'source' | 'entity_kind' | 'tier' | 'incumbent';

/** `GET /api/runbooks/{id}/trial/telemetry` (Round 19). */
export interface RunbookTrialTelemetry {
  runbook_id: string;
  trial_id: string;
  version: number | null;
  generated_at: string;
  cost_withheld: boolean;
  paired: number;
  /** Paired records hidden now. */
  blinded: number;
  funnel: RunbookTrialFunnelStep[];
  normal_outcomes: RunbookTrialOutcomeArm | null;
  trial_outcomes: RunbookTrialOutcomeArm | null;
  paired_difference: RunbookTrialPairedDifference;
  verdict_decision: Record<
    | 'same_verdict_same_decision'
    | 'same_verdict_different_decision'
    | 'different_verdict_same_decision'
    | 'different_verdict_different_decision',
    number
  >;
  verdict_decision_hidden: number;
  action_matrix: RunbookTrialMatrixCell[];
  verdict_matrix: RunbookTrialMatrixCell[];
  matrix_n: number;
  matrix_hidden: number;
  /** `cost_usd` is left out without `cost:view`. */
  distributions: RunbookTrialDistribution[];
  calibration: RunbookTrialCalibrationBin[];
  risk_differs: number;
  tools: RunbookTrialToolRow[];
  step_use: RunbookTrialStepUse[];
  lookups: RunbookTrialLookupStepRow[];
  breakdowns: Partial<Record<RunbookTrialBreakdownKey, RunbookTrialBreakdownRow[]>>;
  rules_total: number;
  rules_truncated: boolean;
  days: RunbookTrialDayPoint[];
  days_truncated: boolean;
  /** The operator time zone the days are in (`SlaPolicy.timezone`, "UTC" when unset). */
  day_zone: string;
  spend: RunbookTrialSpend;
  limits: RunbookTrialLimits;
  reviews: RunbookTrialReviews;
  people_resolve: RunbookTrialDistribution | null;
  test: RunbookTrialTest | null;
}

/** Round 19: one trial of `GET /api/runbook-trials`. */
export interface RunbookTrialListItem {
  runbook_id: string;
  /** Plain text. */
  title: string;
  origin: RunbookOrigin;
  trial_id: string;
  version: number;
  trial_origin: RunbookTrialOrigin;
  /** The published version whose text a moved-back trial copied (`returned` only). */
  returned_from_version: number | null;
  phase: RunbookTrialPhase;
  started_at: string;
  started_by: string;
  ended_at: string | null;
  ended_by: string | null;
  end_reason: RunbookTrialEndReason | null;
  /** The stored reading, never recomputed here. */
  reading: RunbookTrialReading | null;
  paired: number;
  reading_at: string | null;
  target_pairs: number;
  min_days: number;
  days_running: number;
  spend_usd: number | null;
  live_version: number | null;
}

/** `GET /api/runbook-trials` (Round 19): running trials first, then ended in 90 days (at most 25). */
export interface RunbookTrialsOverview {
  trials: RunbookTrialListItem[];
  running: number;
  max_active_trials: number;
  cost_withheld: boolean;
  generated_at: string;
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

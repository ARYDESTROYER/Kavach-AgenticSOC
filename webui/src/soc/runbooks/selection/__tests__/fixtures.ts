/**
 * Selection records for the Round 21 (R21-RBS part 4) Console tests: one per method, shaped as
 * the server stores them in `attached_reason.selection` and in the case's Compare. Plain data.
 */
import type {
  RunbookCaseSelection,
  RunbookMethodPick,
  RunbookSelectionComparison,
  RunbookSelectionMethod,
  RunbookSelectionRecord,
  RunbookSelectionTrialsAffected,
} from '@/lib/types-runbooks';

import { SELECTION_METHODS_AVAILABLE_FALLBACK } from '../config';

export function record(partial: Partial<RunbookSelectionRecord> = {}): RunbookSelectionRecord {
  return {
    method: 'rules',
    posture: 'guides_agent',
    basis: 'after_verdict',
    weights_version: null,
    score: null,
    bar: null,
    runner_up: null,
    runner_up_score: null,
    exact_matches: 0,
    factors: [],
    shared_terms: [],
    rule_names_used: [],
    ai: null,
    decided_by: null,
    fallback_reason: null,
    alternatives: [],
    facts_recorded: true,
    guided_investigation: null,
    guided_by: null,
    ...partial,
  } as RunbookSelectionRecord;
}

export const SCORED = record({
  method: 'scored',
  weights_version: 1,
  score: 0.505,
  bar: 0.4,
  factors: [
    { name: 'technique', weight: 0.4, value: 'T1110', origin: 'source' },
    { name: 'entity_type', weight: 0.08, value: 'user', origin: null },
    { name: 'priority', weight: 0.025, value: '50', origin: null },
  ],
  guided_investigation: true,
  guided_by: 'brute-force',
});

export const SIMILAR = record({
  method: 'similar',
  score: 6.4,
  bar: 2.5,
  runner_up: 'account-takeover',
  runner_up_score: 2.1,
  shared_terms: ['brute', 'force', 'password'],
  rule_names_used: ['LP QRadar: SSH brute force'],
  factors: [{ name: 'technique', weight: 0.4, value: 'T1110', origin: 'operator' }],
  guided_investigation: false,
  guided_by: 'account-takeover',
});

export const AI = record({
  method: 'ai_shortlist',
  decided_by: 'ai_shortlist',
  ai: {
    asked: true,
    outcome: 'answered',
    shortlist: ['brute-force', 'account-takeover', 'generic'],
    choice: 'brute-force',
    confidence: 'medium',
    reason: 'The sign-ins failed for many accounts from one address.',
    model: 'router-model',
    tokens: 412,
  },
  guided_investigation: true,
  guided_by: 'brute-force',
});

export const PEOPLE_ONLY = record({
  method: 'scored',
  posture: 'people_only',
  score: 0.25,
  bar: 0.4,
  factors: [{ name: 'tactic', weight: 0.25, value: 'TA0006', origin: null }],
  guided_investigation: false,
  guided_by: null,
});

/**
 * A server where Weighted score may be chosen beside Rules and the other two are held back: the
 * case and comparison fixtures below model one, with Weighted score in force, so the tests of
 * what a person sees beside a method that cannot be chosen keep a consistent picture. This
 * release offers Rules, Weighted score and AI picks (SIGNOFF I104, `config.ts`'s
 * `SELECTION_METHODS_AVAILABLE_FALLBACK`), which `affected()` returns by default.
 */
export const OFFERED_WITH_WEIGHTED_SCORE: readonly RunbookSelectionMethod[] = ['rules', 'scored'];

export function pick(partial: Partial<RunbookMethodPick> & Pick<RunbookMethodPick, 'method'>): RunbookMethodPick {
  return {
    runbook_id: 'brute-force',
    title: 'Brute force and password spray',
    version: 4,
    posture: 'guides_agent',
    needs_ai: false,
    available: true,
    record: record({ method: partial.method, basis: 'after_verdict' }),
    ...partial,
  } as RunbookMethodPick;
}

export const CASE_SELECTION: RunbookCaseSelection = {
  case_id: 'case-1',
  in_force: 'scored',
  basis: 'after_verdict',
  facts_recorded: true,
  picks: [
    pick({ method: 'rules', posture: 'fallback', runbook_id: 'generic', title: 'Generic incident', record: record({ posture: 'fallback' }) }),
    pick({ method: 'scored', record: SCORED }),
    pick({ method: 'similar', available: false, record: SIMILAR }),
    pick({
      method: 'ai_shortlist',
      available: false,
      needs_ai: true,
      record: record({ method: 'ai_shortlist', ai: { asked: false, outcome: 'not_asked', shortlist: ['brute-force', 'account-takeover', 'generic'] } as RunbookSelectionRecord['ai'] }),
    }),
  ],
  note: null,
  available_methods: [...OFFERED_WITH_WEIGHTED_SCORE],
} as RunbookCaseSelection;

export const COMPARISON: RunbookSelectionComparison = {
  considered: 120,
  window_label: 'Last 30 days',
  in_force: 'rules',
  basis: 'before_verdict',
  methods: [
    { method: 'rules', guides: 30, people_only: 0, fallback_or_none: 90, same_as_in_force: 120, close_calls: null, estimated_cost_usd: null, estimate_simulated: false, available: true },
    { method: 'scored', guides: 61, people_only: 4, fallback_or_none: 55, same_as_in_force: 72, close_calls: null, estimated_cost_usd: null, estimate_simulated: false, available: false },
    { method: 'similar', guides: 52, people_only: 30, fallback_or_none: 38, same_as_in_force: 50, close_calls: null, estimated_cost_usd: null, estimate_simulated: false, available: false },
    { method: 'ai_shortlist', guides: 63, people_only: 33, fallback_or_none: 24, same_as_in_force: 49, close_calls: 18, estimated_cost_usd: 0.0123, estimate_simulated: false, available: false },
  ],
  differences: [
    {
      case_id: 'case-7',
      case_number: 'CASE-000007',
      title: 'Many failed sign-ins',
      rule: 'LP QRadar: SSH brute force',
      picks: {
        rules: { runbook_id: 'generic', title: 'Generic incident', posture: 'fallback', needs_ai: false },
        scored: { runbook_id: 'brute-force', title: 'Brute force and password spray', posture: 'guides_agent', needs_ai: false },
        similar: { runbook_id: 'account-takeover', title: 'Account takeover', posture: 'people_only', needs_ai: false },
        ai_shortlist: { runbook_id: null, title: '', posture: 'none', needs_ai: true },
      },
    },
  ],
  truncated: false,
  facts_missing: 0,
  note: null,
  available_methods: [...OFFERED_WITH_WEIGHTED_SCORE],
} as RunbookSelectionComparison;

export function affected(partial: Partial<RunbookSelectionTrialsAffected> = {}): RunbookSelectionTrialsAffected {
  return {
    total: 0,
    trials: [],
    hidden: 0,
    demo: false,
    available_methods: [...SELECTION_METHODS_AVAILABLE_FALLBACK],
    ...partial,
  } as RunbookSelectionTrialsAffected;
}

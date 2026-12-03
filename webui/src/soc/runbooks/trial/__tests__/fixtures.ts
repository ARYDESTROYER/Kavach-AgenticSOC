/**
 * Trial view fixtures (Round 17): a view as `GET /api/runbooks/{id}/trial` answers it, with
 * overrides per test.
 */
import type {
  RunbookTrialArm,
  RunbookTrialReading,
  RunbookTrialRecordView,
  RunbookTrialShare,
  RunbookTrialView,
} from '@/lib/types-runbooks';

export function share(count: number, of: number, rate: number | null = null): RunbookTrialShare {
  return { count, of, minimum: 30, rate, interval: rate == null ? null : [Math.max(0, rate - 0.1), Math.min(1, rate + 0.05)] };
}

export function arm(name: 'normal' | 'trial', over: Partial<RunbookTrialArm> = {}): RunbookTrialArm {
  return {
    arm: name,
    would_close: share(30, 31, 0.9677),
    would_escalate: share(0, 31, 0),
    left_for_person: share(1, 31, 0.0323),
    agreed_with_people: share(27, 27),
    made_no_call: 0,
    missed_threats: 0,
    right_calls: share(27, 27),
    median_cost_usd: 0.0123,
    median_seconds: 65,
    ...over,
  };
}

export function makeView(reading: RunbookTrialReading = 'not_enough_evidence', over: Partial<RunbookTrialView> = {}): RunbookTrialView {
  return {
    runbook_id: 'scanner-triage-tuned',
    trial: {
      trial_id: 'trial-abc123def456',
      version: 1,
      content_hash: 'a'.repeat(64),
      phase: 'collecting',
      started_at: '2026-11-14T13:27:00Z',
      started_by: 'asha.iyer',
      ended_at: null,
      ended_by: null,
      end_reason: null,
      end_note: null,
      settings: { target_pairs: 100, min_days: 14, max_days: 90, sample_rate: null, max_cases_per_day: 60, lookup_dry_run: true, disagreement_review: true },
      counters: { population: 36, sampled: 36, recorded: 36, identical: 0, excluded: { timeout: 1 }, skipped: {}, cap_days: 0 },
    },
    reading: {
      reading,
      reasons:
        reading === 'not_enough_evidence'
          ? [
              { code: 'waiting_for_classification', have: 2, need: 0 },
              { code: 'classified_disagreements', have: 1, need: 10 },
            ]
          : reading === 'trial_behind'
            ? [{ code: 'trial_only_missed_threat', have: 1, need: 0 }]
            : reading === 'trial_ahead'
              ? [{ code: 'trial_right_more_often', have: 0.0034, need: 0.01 }]
              : [{ code: 'no_significant_difference', have: 0.4, need: 0.05 }],
      paired: 31,
      target_pairs: 100,
      days_running: 18,
      min_days: 14,
      alpha: 0.01,
      interim: true,
    },
    normal: arm('normal'),
    with_trial: arm('trial', { would_close: share(29, 31, 0.9355), would_escalate: share(1, 31, 0.0323), median_seconds: 55.2 }),
    disagreements: {
      paired: 31, same_verdict: 29, discordant: 3, classified: 1, trial_right: 0, normal_right: 1, waiting: 2, unlabelled: 0,
      reviews_requested: 1,
      trial_only_missed: reading === 'trial_behind' ? [{ case_id: 'case-9', case_number: 'CASE-000009', rule: 'demo_noisy_scanner' }] : [],
      work_off_people: 1, work_off_people_false_positive: 0, work_off_people_threat: 0,
    },
    test: { b: 1, c: 0, p_exact: 1, chi2_corrected: 0, alpha: 0.01, interim: true, significant: false },
    people: {
      cases: 1, classified: 0, false_positive: 0, threat: 0, resolved: 0, median_resolve_seconds: null,
      trial_matched: share(0, 0), normal_matched: share(0, 0), note: 'comparison, not cause',
    },
    incumbents: [{ kind: 'other_runbook', runbook_id: 'scanning-reconnaissance', version: 1, paired: 31, discordant: 3, trial_right: 0, normal_right: 1, waiting: 2 }],
    per_rule: [{ rule: 'demo_noisy_scanner', paired: 25, discordant: 1, trial_right: 0, normal_right: 1 }],
    lookups: { records: 1, ok: 1, empty: 1, partial: 0, error: 0, not_applicable: 0 },
    separate: { identical_by_construction: 4, not_consulted: 0, pending: 0, excluded: { timeout: 1 } },
    previous: [],
    cost_withheld: false,
    spend_usd: 0,
    generated_at: '2026-12-02T13:30:00Z',
    ...over,
  };
}

export function record(over: Partial<RunbookTrialRecordView> = {}): RunbookTrialRecordView {
  return {
    record_id: 'rbt-1',
    case_id: 'case-1',
    case_number: 'CASE-000001',
    sampled_at: '2026-12-02T13:29:00Z',
    rule: 'demo_noisy_scanner',
    incumbent_kind: 'other_runbook',
    normal: { hidden: null, verdict: 'FALSE_POSITIVE', action: 'close', status: 'closed', cost_usd: 0.01 },
    with_trial: { hidden: null, verdict: 'FALSE_POSITIVE', action: 'close', status: 'ok', cost_usd: 0.012 },
    people: 'false_positive',
    review_requested: false,
    excluded: false,
    exclusion_reason: null,
    ...over,
  };
}

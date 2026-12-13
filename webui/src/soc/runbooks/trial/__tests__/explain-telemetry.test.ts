/**
 * The Round 19 trial explanations (TRIAL SPEC §5.3): every builder over the seeded Demo's
 * figures.
 *
 * Pins: every explanation is `server_computed`, has a summary sentence and gives each input a
 * source; no sentence says "1 cases" or prints a negative difference; the summaries carry the
 * server's numbers; the copy has no em or en dash and never the retired procedure word.
 */
import { describe, expect, it } from 'vitest';

import type { Explanation } from '@/lib/explain/types';
import type { RunbookTrialTelemetry, RunbookTrialView } from '@/lib/types-runbooks';

import * as X from '../explain-telemetry';
import { sample } from './samples';

const T = sample<RunbookTrialTelemetry>('trial-telemetry-scanner-triage-tuned.json');
const V = sample<RunbookTrialView>('trial-scanner-triage-tuned.json');
const P = V.progress!;

function all(): Explanation[] {
  const out: Array<Explanation | null> = [];
  out.push(X.explainPairedMeter(P), X.explainDaysMeter(P), X.explainClassifiedMeter(P), X.explainProjection(P, 'On track for the target.'));
  out.push(X.explainNeededAhead(P, 1), X.explainNeededBehind(P, 0), X.explainSampledLine(V.trial.counters, 31));
  out.push(X.explainPairedDifference(T.paired_difference));
  for (const arm of [T.normal_outcomes!, T.trial_outcomes!]) {
    for (const close of [true, false]) for (const threat of [true, false]) out.push(X.explainOutcomeCell(arm, 'The trial', close, threat));
  }
  for (const [key, n] of Object.entries(T.verdict_decision)) out.push(X.explainVerdictDecision(key, n, T.verdict_decision_hidden));
  out.push(X.explainMatrixCell('close', 'escalate', 1, 1, 'action'), X.explainMatrixCell('false positive', 'threat', 2, 0, 'verdict'));
  for (const d of T.distributions) {
    for (const arm of ['normal', 'trial'] as const) {
      out.push(X.explainPercentile(d, arm, 50, 1), X.explainPercentile(d, arm, 90, 1));
      for (const bin of d.bins) out.push(X.explainBin(d, bin, arm, 1));
    }
  }
  for (const bin of T.calibration) out.push(X.explainCalibration(bin, 'normal'), X.explainCalibration(bin, 'trial'));
  out.push(X.explainRiskDiffers(T.risk_differs, T.matrix_n));
  for (const row of T.tools) out.push(X.explainToolUse(row, 'normal'), X.explainToolUse(row, 'trial'));
  for (const row of T.step_use) out.push(X.explainStepUse(row));
  for (const row of T.lookups) out.push(X.explainLookupStep(row));
  for (const rows of Object.values(T.breakdowns)) for (const row of rows) out.push(X.explainBreakdownRow(row, row.label));
  for (const day of T.days) out.push(X.explainDayPoint(day, day.day), X.explainTestOverTime(day, day.day));
  out.push(X.explainReadingChange('25 Nov', 'not_enough_evidence', 2));
  for (const step of T.funnel) out.push(X.explainFunnelStep(step));
  out.push(X.explainSpentToday(T.limits.trials_spent_today_usd, T.limits.daily_spend_usd));
  out.push(X.explainLimit('Cases per trial per day', '60', true), X.explainSkip('above_rate', 12), X.explainSkip('cap_trial', 1));
  out.push(X.explainSpendTotal(T.spend.spend_usd, 32), X.explainPerPaired(T.spend.spend_usd, T.paired, T.spend.per_paired_usd));
  out.push(X.explainProjectedSpend(T.spend.per_paired_usd, 69, T.spend.projected_to_target_usd));
  for (const row of [...T.spend.by_model, ...T.spend.by_role]) out.push(X.explainSpendRow(row));
  out.push(X.explainReviews(T.reviews));
  if (T.people_resolve) out.push(X.explainPeopleResolve(T.people_resolve, 50), X.explainPeopleResolve(T.people_resolve, 90));
  out.push(X.explainHiddenByBlinding(1), X.explainHiddenByBlinding(3));
  out.push(X.explainInspectorWould('The trial', 'Close', 'False positive', 0.98, 16.11), X.explainInspectorWould('The trial', 'Escalate', 'Threat', null, null));
  out.push(X.explainEstimatedDays(100, 0.7, 143, 14), X.explainEstimatedCost(100, 0.02, 2));
  out.push(X.explainTrialsPanelReading('trial_ahead', '2026-12-12T10:00:00Z', () => '12 Dec 2026'), X.explainTrialsPanelReading('trial_behind', null, () => ''));
  return out.filter((e): e is Explanation => e != null);
}

describe('the trial explanations', () => {
  const explanations = all();

  it('builds a server-computed explanation with sourced inputs for every figure', () => {
    expect(explanations.length).toBeGreaterThan(100);
    for (const e of explanations) {
      expect(e.provenance).toBe('server_computed');
      expect(e.summary.length).toBeGreaterThan(0);
      expect(e.title.length).toBeGreaterThan(0);
      expect(e.formula.length).toBeGreaterThan(0);
      for (const input of e.inputs) expect(input.source).toBeTruthy();
    }
  });

  it('never says "1 cases" or prints a negative difference', () => {
    for (const e of explanations) {
      const text = [e.summary, ...e.caveats].join(' ');
      expect(text, e.metric).not.toMatch(/(^|[^\d.,])1 [a-z ]*?(cases|runs|days|disagreements)\b/);
      expect(text, e.metric).not.toMatch(/(^|\s)-\d/);
    }
  });

  it('carries no em or en dash and never the retired procedure word', () => {
    for (const e of explanations) {
      const text = JSON.stringify(e);
      expect(text, e.metric).not.toMatch(/[–—]/);
      expect(text.toLowerCase(), e.metric).not.toContain('playbook');
    }
  });

  it('says the paired difference in whose favour, with the counts', () => {
    expect(X.explainPairedDifference(T.paired_difference).summary).toBe(
      "Of 1 classified disagreement, the trial was right on 0 and the normal investigation on 1: 1 in the normal investigation's favour.",
    );
    expect(X.explainPairedDifference({ classified: 5, b: 1, c: 4, difference: 3 }).summary).toBe(
      "Of 5 classified disagreements, the trial was right on 4 and the normal investigation on 1: 3 in the trial's favour.",
    );
    expect(X.explainPairedDifference({ classified: 2, b: 1, c: 1, difference: 0 }).summary).toMatch(/: no difference\.$/);
  });

  it('pins the progress sentences to the server figures', () => {
    expect(X.explainPairedMeter(P).summary).toBe('31 of the target of 100 paired cases.');
    expect(X.explainNeededAhead(P, 1)?.summary).toBe('Trial ahead needs the trial right on at least 11 while the normal investigation is right on 1.');
    expect(X.explainNeededBehind(P, 0)?.summary).toBe('Trial behind needs the normal investigation right on at least 8 while the trial is right on 0.');
    // On the funnel's terms: 36 sampled, 31 paired, 5 not in the comparison (4 the same by
    // construction and 1 left out, the cases the panel below lists).
    const line = X.explainSampledLine(V.trial.counters, 31);
    expect(line.summary).toBe('36 sampled cases: 31 paired, 5 not in the comparison.');
    expect(line.steps.map((s) => [s.label, s.result])).toEqual([
      ['Not in the comparison', '5'],
      ['Same by construction', '4'],
      ['Recorded, not paired', '1'],
    ]);
    expect(X.explainSampledLine({ sampled: 10, identical: 1, recorded: 7 }, 5).steps.at(-1)).toMatchObject({ label: 'Sampled, not recorded', result: '2' });
    const steps = X.explainProjection(P, 'On track.').steps;
    expect(steps.map((s) => s.result)).toEqual(['1.7 a day', '41']);
  });

  it('counts a hidden case once in the sentence it is in', () => {
    expect(X.explainHiddenByBlinding(1).summary).toBe(
      '1 case matching the other filters is hidden while open or in review, so this filter cannot consider them.',
    );
    expect(X.explainVerdictDecision('same_verdict_different_decision', 1, 1).caveats[0]).toMatch(/^1 case still open or in review is not counted\./);
    expect(X.explainSkip('cap_trial', 1).summary).toMatch(/^1 matched case was not sampled: /);
  });

  it('withholds nothing it was not sent: a null spend reads as a word, not a number', () => {
    const e = X.explainSpentToday(null, 1);
    expect(e.display).not.toMatch(/NaN|null|undefined/);
  });
});

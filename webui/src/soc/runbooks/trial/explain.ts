/**
 * Runbook trials: the explanations behind every figure of the Trial view (Round 17).
 *
 * Pure builders over the server's figures (`GET /api/runbooks/{id}/trial`): the Explain kit
 * renders them and computes nothing. A share shows its rate and Wilson interval only from
 * its minimum (30 cases), never a rate below it; the reading lists every rule it checks, in
 * order, with the numbers it compared; the paired test is `explainMcNemar`, pinned to the
 * server by `explain.contract.json`. Every value is plain text (#9).
 */
import { explainMcNemar, explainWilson } from '@/lib/explain/builders';
import type { Explanation, ExplanationStep } from '@/lib/explain/types';
import type {
  RunbookTrialArm,
  RunbookTrialReadingView,
  RunbookTrialShare,
  RunbookTrialTest,
} from '@/lib/types-runbooks';

import { READING_LABEL, percent, plural, secondsText, usd } from './text';

/** The fixed constants of the reading (`engine/runbook_trial_stats.py`), never settings. */
export const TRIAL_MIN_PAIRS = 30;
export const TRIAL_MIN_CLASSIFIED_DISAGREEMENTS = 10;
export const TRIAL_MAX_WAITING_SHARE = 0.2;

/**
 * One share of the comparison: "27 of 31 paired cases"; from its minimum, the rate and its
 * Wilson 95% interval with the arithmetic, below it the counts and why no rate is shown.
 */
export function explainTrialShare(share: RunbookTrialShare, label: string, metric: string): Explanation {
  const counted = `${share.count.toLocaleString()} of ${share.of.toLocaleString()}`;
  const inputs = [
    { key: 'count', label: 'Counted', value: share.count.toLocaleString(), source: 'This trial' },
    { key: 'of', label: `All ${label}`, value: share.of.toLocaleString(), source: 'This trial' },
  ];
  if (share.rate == null || share.of < share.minimum) {
    return {
      metric,
      title: label.charAt(0).toUpperCase() + label.slice(1),
      value: share.count,
      display: counted,
      summary: `${counted} ${label}. A rate and its interval are shown from ${share.minimum.toLocaleString()} cases.`,
      formula: 'count of total',
      inputs,
      steps: [],
      provenance: 'server_computed',
      caveats: [`No rate is shown below ${share.minimum.toLocaleString()} cases, where it would swing with every case.`],
    };
  }
  const wilson = explainWilson(share.count, share.of);
  const interval = share.interval;
  const steps: ExplanationStep[] = [
    { label: 'Share', expression: `${share.count.toLocaleString()} / ${share.of.toLocaleString()} x 100`, result: percent(share.rate) },
    ...(wilson?.steps ?? []),
  ];
  return {
    metric,
    title: label.charAt(0).toUpperCase() + label.slice(1),
    value: share.rate,
    display: `${counted} · ${percent(share.rate)}`,
    summary: interval
      ? `${counted} ${label} = ${percent(share.rate)}, 95% interval ${percent(interval[0])} to ${percent(interval[1])}.`
      : `${counted} ${label} = ${percent(share.rate)}.`,
    formula: 'count / total x 100, with the Wilson 95% interval',
    inputs,
    steps,
    rounding: 'The percentage is shown with at most one decimal; interval bounds are rounded to 4 decimals.',
    provenance: 'server_computed',
    caveats: ['The figure describes the trial’s sampled cases only.'],
  };
}

/** A median the server computed over the paired cases (cost or seconds). */
export function explainTrialMedian(
  arm: RunbookTrialArm,
  kind: 'cost' | 'seconds',
  armLabel: string,
): Explanation | null {
  const value = kind === 'cost' ? arm.median_cost_usd : arm.median_seconds;
  if (value == null) return null;
  const n = arm.would_close.of;
  const display = kind === 'cost' ? usd(value) : secondsText(value);
  const what = kind === 'cost' ? 'cost per case' : 'time to a verdict';
  return {
    metric: `trial_median_${kind}`,
    title: kind === 'cost' ? 'Median cost per case' : 'Median time to a verdict',
    value,
    display,
    summary: `Median ${what} of ${armLabel} over ${plural(n, 'paired case')}: ${display}.`,
    formula: 'the middle value of the paired cases, sorted (the mean of the two middle values for an even count)',
    inputs: [{ key: 'n', label: 'Paired cases', value: n.toLocaleString(), source: 'This trial' }],
    steps: [],
    provenance: 'server_computed',
    caveats:
      kind === 'cost'
        ? ['Each case’s cost is what the ledger recorded for that investigation. The trial’s own calls are recorded on the Runbook trial surface.']
        : ['Measured from the start of the investigation to its verdict.'],
  };
}

/** The paired test, named for the two arms of a trial. */
export function explainTrialTest(test: RunbookTrialTest): Explanation | null {
  return explainMcNemar(test.b, test.c, {
    alpha: test.alpha,
    interim: test.interim,
    arms: { first: 'the normal investigation', second: 'the trial' },
  });
}

/**
 * The reading: each rule the server checks, in order, with the numbers it compared, so a
 * reader can see why the trial reads what it reads.
 */
export function explainReading(
  view: RunbookTrialReadingView,
  figures: { b: number; c: number; waiting: number; discordant: number; missed: number; p: number | null },
): Explanation {
  const yes = (v: boolean) => (v ? 'yes' : 'no');
  const pText = figures.p == null ? 'none' : figures.p.toLocaleString('en-US', { maximumFractionDigits: 6 });
  const alpha = view.alpha.toLocaleString('en-US', { maximumFractionDigits: 4 });
  const waitingLimit = Math.floor(TRIAL_MAX_WAITING_SHARE * figures.discordant);
  const steps: ExplanationStep[] = [
    {
      label: '1. A confirmed threat the trial would close',
      expression: `${figures.missed.toLocaleString()} such cases`,
      result: figures.missed > 0 ? 'Trial behind' : 'none',
    },
    {
      label: '2. Normal right more often',
      expression: `${figures.b.toLocaleString()} > ${figures.c.toLocaleString()} and p ${pText} < ${alpha}`,
      result: yes(figures.b > figures.c && figures.p != null && figures.p < view.alpha),
    },
    {
      label: '3. Enough evidence',
      expression: [
        `days ${view.days_running.toLocaleString()} of ${view.min_days.toLocaleString()}`,
        `paired ${view.paired.toLocaleString()} of ${TRIAL_MIN_PAIRS}`,
        `waiting ${figures.waiting.toLocaleString()} of at most ${waitingLimit.toLocaleString()}`,
        `classified disagreements ${(figures.b + figures.c).toLocaleString()} of ${TRIAL_MIN_CLASSIFIED_DISAGREEMENTS} (or the target of ${view.target_pairs.toLocaleString()} reached)`,
      ].join('; '),
      result: view.reading === 'not_enough_evidence' ? 'not yet' : 'yes',
    },
    {
      label: '4. Trial right more often',
      expression: `${figures.c.toLocaleString()} > ${figures.b.toLocaleString()} and p ${pText} < ${alpha}`,
      result: yes(figures.c > figures.b && figures.p != null && figures.p < view.alpha),
    },
  ];
  return {
    metric: 'trial_reading',
    title: 'How the reading is decided',
    value: view.reading,
    display: READING_LABEL[view.reading],
    summary: `${READING_LABEL[view.reading]}: the first rule that holds, checked in order, decides the reading.`,
    formula: 'Trial behind, then Not enough evidence yet, then Trial ahead, else No clear difference',
    inputs: [
      { key: 'paired', label: 'Paired cases', value: view.paired.toLocaleString(), source: 'This trial' },
      { key: 'target', label: 'Target', value: view.target_pairs.toLocaleString(), source: 'Set when the trial started' },
      { key: 'days', label: 'Days running', value: view.days_running.toLocaleString(), source: 'This trial' },
      { key: 'min_days', label: 'Minimum days', value: view.min_days.toLocaleString(), source: 'Set when the trial started' },
      { key: 'b', label: 'Normal investigation right', value: figures.b.toLocaleString(), source: 'Classified disagreements' },
      { key: 'c', label: 'Trial right', value: figures.c.toLocaleString(), source: 'Classified disagreements' },
      { key: 'alpha', label: 'Threshold', value: alpha, source: view.interim ? 'Stricter until the target is reached' : 'From the target on' },
    ],
    steps,
    provenance: 'server_computed',
    caveats: [
      'The thresholds are fixed, not settings, so a reading cannot be tuned into a result.',
      'There is no composite score: the reading is one of four words with the counts behind it.',
    ],
  };
}

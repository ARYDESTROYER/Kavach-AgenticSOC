/**
 * Shares, percentiles and Wilson intervals explained (Round 16 SPEC §4.5 WP11; research
 * explainability R10 and §5.4).
 *
 * The arithmetic mirrors the server exactly (`engine/metrics.percentile`, linear
 * interpolation between closest ranks; `wilson_interval`, z = 1.96, 4 decimals) and
 * `explain.contract.json` pins it on both ends. Pure: plain data only.
 */
import type { StatBlock } from '@/lib/types';

import { count, percentOf, trimmed } from './rounding';
import type { Explanation, ExplanationStep } from './types';

/** Linear interpolation between closest ranks: [4, 9, 31, 62] gives p50 20 and p90 52.7. */
export function percentile(values: readonly number[], q: number): number | null {
  const sorted = values.filter((v) => Number.isFinite(v)).slice().sort((a, b) => a - b);
  if (!sorted.length) return null;
  const rank = Math.max(0, Math.min(1, q)) * (sorted.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (rank - lower) * (sorted[upper] - sorted[lower]);
}

/** The Wilson score interval of `successes` of `n` (z defaults to 1.96), to 4 decimals. */
export function wilsonInterval(successes: number, n: number, z = 1.96): { low: number; high: number } | null {
  if (!(n > 0) || !Number.isFinite(successes)) return null;
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  const round4 = (x: number) => Math.round(x * 10_000) / 10_000;
  return { low: round4(Math.max(0, centre - margin)), high: round4(Math.min(1, centre + margin)) };
}

/** A share: a numerator over a denominator, as a percentage. */
export function explainShare(
  numerator: number,
  denominator: number,
  options?: { metric?: string; label?: string },
): Explanation | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) return null;
  const label = options?.label ?? 'items';
  const base = {
    metric: options?.metric ?? 'share',
    title: options?.label ? `Share of ${options.label}` : 'Share',
    formula: 'numerator / denominator x 100',
    inputs: [
      { key: 'numerator', label: 'Counted', value: count(numerator), source: 'This view' },
      { key: 'denominator', label: `All ${label}`, value: count(denominator), source: 'This view' },
    ],
    provenance: 'server_computed' as const,
  };
  if (denominator <= 0) {
    return {
      ...base,
      value: null,
      display: 'Not measured',
      summary: `No ${label} yet, so there is no share.`,
      steps: [],
      caveats: ['A share needs at least one item in the denominator.'],
    };
  }
  const ratio = numerator / denominator;
  return {
    ...base,
    value: ratio,
    display: percentOf(ratio),
    summary: `${count(numerator)} of ${count(denominator)} ${label} = ${percentOf(ratio)}.`,
    steps: [
      { label: 'Ratio', expression: `${count(numerator)} / ${count(denominator)}`, result: trimmed(ratio, 4) },
      // From the counts, not the rounded ratio: 129 / 167 prints as 0.7725, and 0.7725 x
      // 100 is 77.25%, which does not give the 77.2% that 129 / 167 x 100 does.
      { label: 'Percent', expression: `${count(numerator)} / ${count(denominator)} x 100`, result: percentOf(ratio) },
    ],
    rounding: 'The percentage is shown with at most one decimal.',
    caveats: [],
  };
}

/** Round half up to `digits` decimals, after clearing float noise (2.0349999 is 2.035). */
function halfUp(value: number, digits: number): number {
  const factor = 10 ** digits;
  const clean = Math.round(value * 1e9) / 1e9;
  return Math.floor(clean * factor + 0.5 + 1e-9) / factor;
}

/**
 * The operands of one interpolation step, `lo + f x (hi - lo)`, printed with just enough
 * decimals that the printed expression, worked by hand and rounded half up to two
 * decimals, gives the printed result. 1.05 + 0.5 x (3.0167 - 1.05) is 2.03335, shown as
 * 2.03; printed as "3.02" it would work out to 2.035, which a reader rounds to 2.04, so
 * the step prints 3.017 instead. Exported for the other rank lines.
 */
export function interpolationOperands(lo: number, hi: number, fraction: number, result: number): { lo: string; hi: string; fraction: string } {
  const target = halfUp(result, 2);
  const num = (text: string) => Number(text.replace(/,/g, ''));
  let printed = { lo: trimmed(lo), hi: trimmed(hi), fraction: trimmed(fraction) };
  for (let digits = 2; digits <= 8; digits += 1) {
    printed = { lo: trimmed(lo, digits), hi: trimmed(hi, digits), fraction: trimmed(fraction, digits) };
    const worked = num(printed.lo) + num(printed.fraction) * (num(printed.hi) - num(printed.lo));
    if (halfUp(worked, 2) === target) break;
  }
  return printed;
}

function rankSteps(name: string, values: readonly number[], q: number, unit: string): ExplanationStep | null {
  const sorted = values.filter((v) => Number.isFinite(v)).slice().sort((a, b) => a - b);
  if (!sorted.length) return null;
  const rank = q * (sorted.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  const result = percentile(sorted, q) ?? 0;
  let expression: string;
  if (lower === upper) {
    expression = `rank ${trimmed(q, 2)} x (${sorted.length} - 1) = ${trimmed(rank)}, the value at that rank`;
  } else {
    const op = interpolationOperands(sorted[lower], sorted[upper], rank - lower, result);
    expression = `rank ${trimmed(q, 2)} x (${sorted.length} - 1) = ${trimmed(rank)}; ${op.lo} + ${op.fraction} x (${op.hi} - ${op.lo})`;
  }
  // The result rounded half up, the rule a reader applies to the printed expression.
  return { label: name, expression, result: `${trimmed(halfUp(result, 2))}${unit}` };
}

/** A median or other percentile of a distribution, with its samples when given. */
export function explainPercentile(
  block: StatBlock,
  samples?: readonly number[],
  options?: { metric?: string; label?: string; unit?: string },
): Explanation | null {
  if (!block) return null;
  const unit = options?.unit ?? ' minutes';
  const label = options?.label ?? 'Median';
  const p50 = typeof block.p50 === 'number' ? block.p50 : null;
  if (!block.available || p50 === null) {
    return {
      metric: options?.metric ?? 'percentile',
      title: label,
      value: null,
      display: 'Not measured',
      summary: block.reason || 'Not measured: no sample made this transition.',
      formula: 'linear interpolation between closest ranks',
      inputs: [{ key: 'count', label: 'Samples', value: count(block.count ?? 0), source: 'This view' }],
      steps: [],
      provenance: 'server_computed',
      caveats: block.reason ? [block.reason] : [],
    };
  }
  const numberOr = (v: number | string) => (typeof v === 'number' ? `${trimmed(v)}${unit}` : String(v));
  const steps: ExplanationStep[] = [];
  if (samples?.length) {
    const s50 = rankSteps('p50', samples, 0.5, unit);
    const s90 = rankSteps('p90', samples, 0.9, unit);
    if (s50) steps.push(s50);
    if (s90) steps.push(s90);
  }
  return {
    metric: options?.metric ?? 'percentile',
    title: label,
    value: p50,
    display: `${trimmed(p50)}${unit}`,
    summary: `Median (p50) ${numberOr(block.p50)} over ${count(block.count)} samples; p90 ${numberOr(block.p90)}, mean ${numberOr(block.mean)}.`,
    formula: 'sort the samples; rank = q x (n - 1); interpolate between the two closest ranks',
    inputs: [
      { key: 'count', label: 'Samples', value: count(block.count), source: 'This view' },
      { key: 'p90', label: 'p90', value: numberOr(block.p90), source: 'Server' },
      { key: 'mean', label: 'Mean', value: numberOr(block.mean), source: 'Server' },
      { key: 'max', label: 'Largest', value: numberOr(block.max), source: 'Server' },
    ],
    steps,
    provenance: 'server_computed',
    caveats: samples && samples.length < block.count ? [`Showing ${count(samples.length)} of ${count(block.count)} samples.`] : [],
  };
}

/** A Wilson score interval of `successes` out of `n` (z defaults to 1.96). */
export function explainWilson(successes: number, n: number, z = 1.96): Explanation | null {
  const interval = wilsonInterval(successes, n, z);
  if (!interval) return null;
  const p = successes / n;
  const zz = z * z;
  const denom = 1 + zz / n;
  const centre = (p + zz / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + zz / (4 * n * n))) / denom;
  return {
    metric: 'wilson_interval',
    title: '95% interval',
    value: `${interval.low} to ${interval.high}`,
    display: `${percentOf(interval.low)} to ${percentOf(interval.high)}`,
    summary: `Wilson ${z === 1.96 ? '95% interval' : `interval at z = ${trimmed(z)}`} for ${count(successes)} of ${count(n)}: ${percentOf(interval.low)} to ${percentOf(interval.high)}.`,
    formula: '(p + z^2 / 2n) / (1 + z^2 / n), plus or minus z x sqrt(p(1 - p) / n + z^2 / 4n^2) / (1 + z^2 / n)',
    inputs: [
      { key: 'successes', label: 'Successes', value: count(successes), source: 'This view' },
      { key: 'n', label: 'Total', value: count(n), source: 'This view' },
      { key: 'z', label: 'z', value: trimmed(z), source: z === 1.96 ? '95% confidence' : 'Configured' },
    ],
    steps: [
      { label: 'p', expression: `${count(successes)} / ${count(n)}`, result: trimmed(p, 4) },
      { label: 'Centre', expression: `(${trimmed(p, 4)} + ${trimmed(zz, 4)} / ${2 * n}) / ${trimmed(denom, 4)}`, result: trimmed(centre, 4) },
      { label: 'Margin', expression: `${trimmed(z)} x sqrt(${trimmed(p, 4)} x ${trimmed(1 - p, 4)} / ${n} + ${trimmed(zz, 4)} / ${4 * n * n}) / ${trimmed(denom, 4)}`, result: trimmed(margin, 4) },
      { label: 'Low', expression: `max(0, ${trimmed(centre, 4)} - ${trimmed(margin, 4)})`, result: trimmed(interval.low, 4) },
      { label: 'High', expression: `min(1, ${trimmed(centre, 4)} + ${trimmed(margin, 4)})`, result: trimmed(interval.high, 4) },
    ],
    rounding: 'Bounds are rounded to 4 decimals.',
    provenance: 'server_computed',
    caveats: ['The interval describes the counted cases only.'],
  };
}

/**
 * The two-sided exact McNemar p over the discordant pairs (`b` where the first arm was
 * right, `c` where the second was): `min(1, 2 x sum(C(b + c, i), i = 0..min(b, c)) /
 * 2^(b + c))`, the server's `engine/stats.mcnemar_exact` (Round 17 runbook trials). The
 * sum is taken in log space, so it stays finite for any `b + c`; `b + c = 0` gives 1.
 */
export function mcnemarExact(b: number, c: number): number {
  const n = Math.round(b) + Math.round(c);
  if (!(n > 0)) return 1;
  const k = Math.min(Math.round(b), Math.round(c));
  const logs: number[] = [];
  let term = -n * Math.LN2; // log(C(n, 0) / 2^n)
  logs.push(term);
  for (let i = 1; i <= k; i += 1) {
    term += Math.log((n - i + 1) / i);
    logs.push(term);
  }
  const top = Math.max(...logs);
  const tail = Math.exp(top) * logs.reduce((sum, value) => sum + Math.exp(value - top), 0);
  return Math.min(1, 2 * tail);
}

/** The continuity-corrected chi-square `(|b - c| - 1)^2 / (b + c)`, to 6 decimals; null without pairs. */
export function mcnemarChi2Corrected(b: number, c: number): number | null {
  const n = Math.round(b) + Math.round(c);
  if (!(n > 0)) return null;
  const value = (Math.abs(Math.round(b) - Math.round(c)) - 1) ** 2 / n;
  return Math.round(value * 1e6) / 1e6;
}

/** How a paired test of two arms is named in its explanation. */
export interface McNemarArms {
  /** The arm counted in `b`, for example "the normal investigation". */
  first: string;
  /** The arm counted in `c`, for example "the trial". */
  second: string;
}

/**
 * The paired test of a runbook trial (Round 17): the exact McNemar p on the classified
 * disagreements, the threshold in force (stricter before the trial reaches its target)
 * and the continuity-corrected chi-square beside it. `b` counts the pairs the first arm
 * got right, `c` those the second got right.
 */
export function explainMcNemar(
  b: number,
  c: number,
  options: { alpha: number; interim: boolean; arms?: McNemarArms },
): Explanation | null {
  if (!Number.isFinite(b) || !Number.isFinite(c) || b < 0 || c < 0) return null;
  const arms = options.arms ?? { first: 'the first arm', second: 'the second arm' };
  const n = Math.round(b) + Math.round(c);
  const threshold = `${trimmed(options.alpha, 4)}${options.interim ? ' (stricter until the target is reached)' : ''}`;
  const inputs = [
    { key: 'b', label: `Right with ${arms.first} only`, value: count(b), source: 'Classified disagreements' },
    { key: 'c', label: `Right with ${arms.second} only`, value: count(c), source: 'Classified disagreements' },
    { key: 'alpha', label: 'Threshold', value: threshold, source: 'Fixed, not a setting' },
  ];
  const caveats = [
    'Only cases where the two would act differently and people classified the case are counted; agreeing cases cannot tell the two apart.',
    'The exact test is conservative: it calls a difference only on strong evidence.',
  ];
  if (options.interim) {
    caveats.push('People read a trial many times while it runs, so a stricter threshold applies until it reaches its target.');
  }
  if (n === 0) {
    return {
      metric: 'mcnemar',
      title: 'Paired test',
      value: null,
      display: 'No classified disagreements yet',
      summary: 'No classified disagreements yet, so there is nothing to test.',
      formula: 'p = min(1, 2 x sum(C(b + c, i), i = 0..min(b, c)) / 2^(b + c))',
      inputs,
      steps: [],
      provenance: 'server_computed',
      caveats,
    };
  }
  const k = Math.min(Math.round(b), Math.round(c));
  const p = mcnemarExact(b, c);
  const chi2 = mcnemarChi2Corrected(b, c);
  const significant = p < options.alpha;
  const pText = trimmed(p, 6);
  return {
    metric: 'mcnemar',
    title: 'Paired test',
    value: p,
    display: `p = ${pText}`,
    summary: `Exact McNemar on ${count(b)} against ${count(c)}: p = ${pText}, ${significant ? 'below' : 'not below'} the threshold ${trimmed(options.alpha, 4)}.`,
    formula: 'p = min(1, 2 x sum(C(b + c, i), i = 0..min(b, c)) / 2^(b + c))',
    inputs,
    steps: [
      { label: 'Pairs', expression: `b + c = ${count(b)} + ${count(c)}`, result: count(n) },
      { label: 'Smaller count', expression: `min(${count(b)}, ${count(c)})`, result: count(k) },
      { label: 'Exact p', expression: `min(1, 2 x sum(C(${count(n)}, i), i = 0..${count(k)}) / 2^${count(n)})`, result: pText },
      { label: 'Chi-square, corrected', expression: `(|${count(b)} - ${count(c)}| - 1)^2 / ${count(n)}`, result: chi2 === null ? 'none' : trimmed(chi2, 6) },
      { label: 'Compared', expression: `${pText} < ${trimmed(options.alpha, 4)}`, result: significant ? 'yes, a difference' : 'no clear difference' },
    ],
    rounding: 'p is shown to 6 decimals; the comparison uses the unrounded value.',
    provenance: 'server_computed',
    caveats,
  };
}

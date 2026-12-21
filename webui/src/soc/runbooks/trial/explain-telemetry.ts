/**
 * Runbook trials, Round 19 (TRIAL SPEC §5.3): the explanations behind every new figure of the
 * Trial view (progress, the telemetry sub-views, the case inspector, the estimates) and the
 * library's Trials panel.
 *
 * Pure builders over the server's figures: the Explain kit renders them and computes nothing
 * the server did not send (a ratio of two sent counts at most). Every builder says
 * `provenance: "server_computed"` and lists its inputs with the source "This trial". The
 * summary line is the sentence of SPEC §5.3 with the server's numbers. Plain text only (#9).
 */
import type { Explanation, ExplanationStep } from '@/lib/explain/types';
import type {
  RunbookTrialBreakdownRow,
  RunbookTrialCalibrationBin,
  RunbookTrialDayPoint,
  RunbookTrialDistribution,
  RunbookTrialFunnelStep,
  RunbookTrialLookupStepRow,
  RunbookTrialMetric,
  RunbookTrialOutcomeArm,
  RunbookTrialPairedDifference,
  RunbookTrialProgress,
  RunbookTrialReading,
  RunbookTrialReviews,
  RunbookTrialSpendRow,
  RunbookTrialStepUse,
  RunbookTrialToolRow,
} from '@/lib/types-runbooks';

import { formatCalendarDay } from '../shared/dates';
import { READING_LABEL, decimal, money, percent, plural, reasonLabel, recentWindow, secondsText } from './text';

const SOURCE = 'This trial';

/** One input row: a label, a value and its source. */
type In = [label: string, value: number | string, source?: string];

/** A server-computed figure with its inputs and arithmetic. */
export function figure(input: {
  metric: string;
  title: string;
  value: number | string | null;
  display?: string;
  summary: string;
  formula: string;
  inputs: In[];
  steps?: ExplanationStep[];
  caveats?: string[];
  rounding?: string;
}): Explanation {
  return {
    metric: input.metric,
    title: input.title,
    value: input.value,
    display: input.display ?? (typeof input.value === 'number' ? input.value.toLocaleString() : String(input.value ?? '')),
    summary: input.summary,
    formula: input.formula,
    inputs: input.inputs.map(([label, value, source], i) => ({
      key: `in${i}`,
      label,
      value: typeof value === 'number' ? value.toLocaleString() : value,
      source: source ?? SOURCE,
    })),
    steps: input.steps ?? [],
    ...(input.rounding ? { rounding: input.rounding } : {}),
    provenance: 'server_computed',
    caveats: input.caveats ?? [],
  };
}

/** "1 case still open or in review is", "3 cases still open or in review are". */
function stillOpen(n: number): string {
  return `${plural(n, 'case')} still open or in review ${n === 1 ? 'is' : 'are'}`;
}

/** A paired difference in words: whose favour, never a negative number. */
function favour(difference: number): string {
  if (difference > 0) return `${difference.toLocaleString()} in the trial's favour`;
  if (difference < 0) return `${(-difference).toLocaleString()} in the normal investigation's favour`;
  return 'no difference';
}

// ---- Progress (Overview) -------------------------------------------------------------- //

export function explainPairedMeter(p: RunbookTrialProgress): Explanation {
  return figure({
    metric: 'trial_paired_meter',
    title: 'Paired cases',
    value: p.paired,
    summary: `${p.paired.toLocaleString()} of the target of ${plural(p.target_pairs, 'paired case')}.`,
    formula: 'paired records',
    inputs: [
      ['Paired cases', p.paired],
      ['Target', p.target_pairs],
    ],
    caveats: ['Paired: both investigations answered and the case is not left out.'],
  });
}

export function explainDaysMeter(p: RunbookTrialProgress): Explanation {
  return figure({
    metric: 'trial_days_meter',
    title: 'Days running',
    value: p.days_running,
    summary: `Day ${p.days_running.toLocaleString()} of at least ${p.min_days.toLocaleString()}.`,
    formula: 'whole days since the start',
    inputs: [
      ['Days running', p.days_running],
      ['Minimum days', p.min_days],
    ],
    caveats: ['The reading waits for the minimum days.'],
  });
}

export function explainClassifiedMeter(p: RunbookTrialProgress): Explanation {
  return figure({
    metric: 'trial_classified_meter',
    title: 'Classified disagreements',
    value: p.classified,
    summary: `${p.classified.toLocaleString()} of the ${plural(p.classified_needed, 'classified disagreement')} a reading needs before the target.`,
    formula: 'b + c',
    inputs: [
      ['Classified disagreements', p.classified],
      ['Needed before the target', p.classified_needed],
    ],
    caveats: ['From the target no minimum applies.'],
  });
}

/** The projection's headline when no day is projected. */
const PROJECTION_WORD: Readonly<Record<RunbookTrialProgress['projection'], string>> = {
  ended: 'Ended',
  sampling_stopped: 'Sampling stopped',
  reached: 'Target reached',
  no_recent_pairs: 'No date projected',
  after_max_days: 'After sampling ends',
  on_track: 'No date projected',
};

export function explainProjection(p: RunbookTrialProgress, sentence: string): Explanation {
  const steps: ExplanationStep[] = [];
  if (p.per_day != null && p.per_day > 0 && p.remaining_pairs > 0) {
    steps.push(
      {
        label: 'Pace',
        expression: `${p.paired_last_7_days.toLocaleString()} / ${p.window_days.toLocaleString()}`,
        result: `${decimal(p.per_day)} a day`,
      },
      {
        label: 'Days to the target',
        expression: `ceil(${p.remaining_pairs.toLocaleString()} / ${decimal(p.per_day)})`,
        result: Math.ceil(p.remaining_pairs / p.per_day).toLocaleString(),
      },
    );
  }
  return figure({
    metric: 'trial_projection',
    title: 'Projection',
    value: p.projected_target_day,
    // Operator days are calendar dates: printed as the date they name, like the sentence.
    display: p.projected_target_day ? formatCalendarDay(p.projected_target_day) : PROJECTION_WORD[p.projection],
    summary: sentence,
    formula: `days = ceil((target - paired) / (paired ${recentWindow(p.window_days)} / ${p.window_days}))`,
    inputs: [
      ['Paired cases', p.paired],
      ['Target', p.target_pairs],
      [`Paired ${recentWindow(p.window_days)}`, p.paired_last_7_days],
      ['Last day of sampling', formatCalendarDay(p.sampling_ends_day)],
    ],
    steps,
    caveats: ['A projection from recent pace, not a promise.'],
  });
}

export function explainNeededAhead(p: RunbookTrialProgress, b: number): Explanation | null {
  if (p.needed_c_for_ahead == null) return null;
  return figure({
    metric: 'trial_needed_ahead',
    title: 'Needed for Trial ahead',
    value: p.needed_c_for_ahead,
    summary: `Trial ahead needs the trial right on at least ${p.needed_c_for_ahead.toLocaleString()} while the normal investigation is right on ${b.toLocaleString()}.`,
    formula: p.interim
      ? 'max(smallest c with exact p < 0.01, 10 - b)'
      : 'smallest c with exact p < 0.05',
    inputs: [
      ['Normal right (b)', b],
      ['Threshold in force', String(p.alpha)],
    ],
    caveats: ['The minimum days, 30 paired cases and at most a fifth of disagreements waiting still apply.'],
  });
}

export function explainNeededBehind(p: RunbookTrialProgress, c: number): Explanation | null {
  if (p.needed_b_for_behind == null) return null;
  return figure({
    metric: 'trial_needed_behind',
    title: 'Needed for Trial behind',
    value: p.needed_b_for_behind,
    summary: `Trial behind needs the normal investigation right on at least ${p.needed_b_for_behind.toLocaleString()} while the trial is right on ${c.toLocaleString()}.`,
    formula: `smallest b with exact p below ${p.alpha}`,
    inputs: [
      ['Trial right (c)', c],
      ['Threshold in force', String(p.alpha)],
    ],
    caveats: ['No minimum applies; one trial-only confirmed threat is enough.'],
  });
}

/**
 * The Overview's sampled line on the funnel's terms (Sample and spend): every sampled case is
 * paired or not in the comparison, and the ones not in it are the cases the panel below lists
 * (the same by construction, recorded but not paired) plus any sampled case not recorded.
 */
export function explainSampledLine(c: { sampled: number; identical: number; recorded: number }, paired: number): Explanation {
  const other = Math.max(0, c.sampled - paired);
  const unpaired = Math.max(0, c.recorded - paired);
  const unrecorded = Math.max(0, c.sampled - c.identical - c.recorded);
  const steps: ExplanationStep[] = [
    { label: 'Not in the comparison', expression: `${c.sampled.toLocaleString()} - ${paired.toLocaleString()}`, result: other.toLocaleString() },
    { label: 'Same by construction', expression: 'counted, never recorded', result: c.identical.toLocaleString() },
    { label: 'Recorded, not paired', expression: `${c.recorded.toLocaleString()} - ${paired.toLocaleString()}`, result: unpaired.toLocaleString() },
  ];
  if (unrecorded) {
    steps.push({ label: 'Sampled, not recorded', expression: `${c.sampled.toLocaleString()} - ${c.identical.toLocaleString()} - ${c.recorded.toLocaleString()}`, result: unrecorded.toLocaleString() });
  }
  return figure({
    metric: 'trial_sampled_line',
    title: 'Sampled cases',
    value: c.sampled,
    summary: `${plural(c.sampled, 'sampled case')}: ${paired.toLocaleString()} paired, ${other.toLocaleString()} not in the comparison.`,
    formula: 'sampled minus paired',
    inputs: [
      ['Sampled', c.sampled],
      ['Same by construction', c.identical],
      ['Recorded', c.recorded],
      ['Paired', paired],
    ],
    steps,
    caveats: ['Not in the comparison: the same by construction, still running, left out, or the runbook not consulted.'],
  });
}

// ---- Outcomes ------------------------------------------------------------------------- //

export function explainPairedDifference(d: RunbookTrialPairedDifference): Explanation {
  return figure({
    metric: 'trial_paired_difference',
    title: 'Paired difference',
    value: d.difference,
    summary: `Of ${plural(d.classified, 'classified disagreement')}, the trial was right on ${d.c.toLocaleString()} and the normal investigation on ${d.b.toLocaleString()}: ${favour(d.difference)}.`,
    formula: 'c minus b',
    inputs: [
      ['Trial right (c)', d.c],
      ['Normal right (b)', d.b],
    ],
    steps: [{ label: 'Difference', expression: `${d.c.toLocaleString()} - ${d.b.toLocaleString()}`, result: d.difference.toLocaleString() }],
    caveats: ['The reading tests this difference; see the Overview.'],
  });
}

export function explainOutcomeCell(
  arm: RunbookTrialOutcomeArm,
  armLabel: string,
  close: boolean,
  threat: boolean,
): Explanation {
  const n = threat ? (close ? arm.closed_threat : arm.not_closed_threat) : close ? arm.closed_false_positive : arm.not_closed_false_positive;
  const total = threat ? arm.threat : arm.false_positive;
  return figure({
    metric: `trial_outcome_${arm.arm}_${close ? 'close' : 'not_close'}_${threat ? 'threat' : 'fp'}`,
    title: `${armLabel}, ${close ? 'would close' : 'would not close'}`,
    value: n,
    summary: `${armLabel} would ${close ? 'close' : 'not close'} ${n.toLocaleString()} of the ${total.toLocaleString()} ${threat ? 'threats' : 'false positives'} people confirmed.`,
    formula: 'count of classified paired cases',
    inputs: [
      [close ? 'Would close' : 'Would not close', n],
      [threat ? 'Confirmed threats' : 'Confirmed false positives', total],
    ],
    caveats: ['Only classified cases count.'],
  });
}

export function explainVerdictDecision(key: string, n: number, hidden: number): Explanation {
  const sameVerdict = key.startsWith('same_verdict');
  const sameDecision = key.endsWith('same_decision');
  return figure({
    metric: `trial_${key}`,
    title: 'Verdict against decision',
    value: n,
    summary: `${plural(n, 'case')}: verdicts ${sameVerdict ? 'the same' : 'different'}, decisions ${sameDecision ? 'the same' : 'different'}.`,
    formula: 'count over paired cases that can be shown',
    inputs: [
      ['Cases', n],
      ['Hidden while open or in review', hidden],
    ],
    caveats: [
      `${stillOpen(hidden)} not counted. A close also depends on confidence and risk against the auto-close policy.`,
    ],
  });
}

export function explainMatrixCell(
  normalWords: string,
  trialWords: string,
  n: number,
  hidden: number,
  kind: 'action' | 'verdict',
): Explanation {
  const summary =
    kind === 'action'
      ? `${plural(n, 'case')}: the normal investigation would ${normalWords}, the trial would ${trialWords}.`
      : `${plural(n, 'case')}: the normal investigation's verdict was ${normalWords}, the trial's ${trialWords}.`;
  return figure({
    metric: `trial_${kind}_matrix_cell`,
    title: kind === 'action' ? 'Agreement on the action' : 'Agreement on the verdict',
    value: n,
    summary,
    formula: 'count of paired cases that can be shown',
    inputs: [
      ['Cases', n],
      ['Hidden while open or in review', hidden],
    ],
    caveats: [`${stillOpen(hidden)} not shown.`],
  });
}

/** How a distribution's values print: seconds as a duration, cost as money, the rest as numbers. */
export function metricValue(metric: RunbookTrialMetric, value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return 'Not enough cases';
  switch (metric) {
    case 'seconds':
    case 'resolve_seconds':
      return secondsText(value);
    case 'cost_usd':
      return money(value);
    case 'confidence':
      return percent(value);
    case 'risk_score':
      return decimal(value);
    default:
      return Math.round(value).toLocaleString();
  }
}

export const METRIC_TITLE: Readonly<Record<RunbookTrialMetric, string>> = {
  seconds: 'Time to verdict',
  cost_usd: 'Cost per case',
  confidence: 'Confidence',
  risk_score: 'Risk score',
  calls: 'Model calls',
  tokens: 'Tokens',
  tool_steps: 'Tool steps',
  resolve_seconds: 'People resolve time',
};

const METRIC_UNIT: Readonly<Record<RunbookTrialMetric, string>> = {
  seconds: 'seconds',
  cost_usd: 'dollars',
  confidence: '',
  risk_score: '',
  calls: 'calls',
  tokens: 'tokens',
  tool_steps: 'tool steps',
  resolve_seconds: 'seconds',
};

export function explainPercentile(
  d: RunbookTrialDistribution,
  arm: 'normal' | 'trial',
  which: 50 | 90,
  hidden: number,
): Explanation {
  const armLabel = arm === 'normal' ? 'Normal investigation' : 'Trial';
  const value = arm === 'normal' ? (which === 50 ? d.p50_normal : d.p90_normal) : which === 50 ? d.p50_trial : d.p90_trial;
  const n = arm === 'normal' ? d.n_normal : d.n_trial;
  const missing = arm === 'normal' ? d.missing_normal : d.missing_trial;
  const need = which === 50 ? 3 : 10;
  const caveats = [
    ...(hidden ? [`${stillOpen(hidden)} not counted.`] : []),
    ...(missing ? [`Not recorded on ${plural(missing, 'older case')}.`] : []),
    ...(value == null ? [`A p${which} needs at least ${need.toLocaleString()} cases.`] : []),
  ];
  return figure({
    metric: `trial_${d.metric}_p${which}_${arm}`,
    title: `${METRIC_TITLE[d.metric]}, ${armLabel.toLowerCase()} p${which}`,
    value,
    display: metricValue(d.metric, value),
    summary: `${armLabel} ${METRIC_TITLE[d.metric].toLowerCase()} p${which}: ${metricValue(d.metric, value)} over ${plural(n, 'case')}.`,
    formula: 'linear interpolation between closest ranks',
    inputs: [
      ['Cases', n],
      ['Not recorded', missing],
    ],
    caveats,
  });
}

export function explainBin(
  d: RunbookTrialDistribution,
  bin: { low: number; high: number | null; normal: number; trial: number },
  arm: 'normal' | 'trial',
  hidden: number,
): Explanation {
  const armLabel = arm === 'normal' ? 'Normal investigation' : 'Trial';
  const n = arm === 'normal' ? bin.normal : bin.trial;
  const unit = METRIC_UNIT[d.metric];
  const range = bin.high == null ? `${binEdge(d.metric, bin.low)} and above` : `${binEdge(d.metric, bin.low)} to ${binEdge(d.metric, bin.high)}`;
  const missing = arm === 'normal' ? d.missing_normal : d.missing_trial;
  return figure({
    metric: `trial_${d.metric}_bin_${arm}`,
    title: `${METRIC_TITLE[d.metric]}, ${armLabel.toLowerCase()}`,
    value: n,
    summary: `${armLabel}: ${plural(n, 'case')} from ${range}${unit && d.metric !== 'cost_usd' && d.metric !== 'seconds' && d.metric !== 'resolve_seconds' ? ` ${unit}` : ''}.`,
    formula: 'count per bin, lower bound inclusive',
    inputs: [['Cases in this bin', n]],
    caveats: [
      ...(hidden ? [`${stillOpen(hidden)} not counted.`] : []),
      ...(missing ? [`Not recorded on ${plural(missing, 'older case')}.`] : []),
    ],
  });
}

/** A bin edge in the metric's own unit. */
export function binEdge(metric: RunbookTrialMetric, value: number): string {
  switch (metric) {
    case 'seconds':
    case 'resolve_seconds':
      return secondsText(value);
    case 'cost_usd':
      return money(value);
    case 'confidence':
      return percent(value);
    default:
      return value.toLocaleString();
  }
}

export function explainCalibration(bin: RunbookTrialCalibrationBin, arm: 'normal' | 'trial'): Explanation {
  const armLabel = arm === 'normal' ? 'the normal investigation' : 'the trial';
  const share = arm === 'normal' ? bin.normal_right : bin.trial_right;
  return figure({
    metric: `trial_calibration_${arm}`,
    title: 'Calibration',
    value: share.count,
    display: `${share.count.toLocaleString()} of ${share.of.toLocaleString()}`,
    summary: `Confidence ${percent(bin.low)} to ${percent(bin.high)}: ${armLabel} right on ${share.count.toLocaleString()} of ${share.of.toLocaleString()}.`,
    formula: 'right / classified',
    inputs: [
      ['Right', share.count],
      ['Classified', share.of],
    ],
    caveats: [share.rate == null ? 'A rate and its interval are shown from 30 classified cases.' : `Rate ${percent(share.rate)}.`],
  });
}

export function explainRiskDiffers(n: number, m: number): Explanation {
  return figure({
    metric: 'trial_risk_differs',
    title: 'Risk scores differ',
    value: n,
    summary: `Risk scores differ by more than 0.5 on ${n.toLocaleString()} of ${plural(m, 'case')} that can be shown.`,
    formula: 'count of |normal - trial| > 0.5',
    inputs: [
      ['Cases that differ', n],
      ['Cases that can be shown', m],
    ],
    caveats: ['Both arms score the same cluster, so they should agree; a difference points at data, not at the runbook.'],
  });
}

export const TOOL_LABEL: Readonly<Record<string, string>> = {
  es_query: 'Log search',
  enrich: 'Enrichment',
  rag_retrieve: 'Knowledge retrieval',
  other: 'Other tools',
};

export function explainToolUse(row: RunbookTrialToolRow, arm: 'normal' | 'trial'): Explanation | null {
  const share = arm === 'normal' ? row.normal_cases : row.trial_cases;
  const calls = arm === 'normal' ? row.normal_calls : row.trial_calls;
  if (!share) return null;
  const armLabel = arm === 'normal' ? 'normal investigation' : 'trial';
  const tool = TOOL_LABEL[row.tool] ?? row.tool;
  return figure({
    metric: `trial_tool_${row.tool}_${arm}`,
    title: `${tool}, ${armLabel}`,
    value: share.count,
    display: `${share.count.toLocaleString()} of ${share.of.toLocaleString()}`,
    summary: `The ${armLabel} used ${tool.toLowerCase()} on ${share.count.toLocaleString()} of ${plural(share.of, 'case')}, ${plural(calls ?? 0, 'call')} in all.`,
    formula: 'cases with a call / cases with tools recorded',
    inputs: [
      ['Cases with a call', share.count],
      ['Cases with tools recorded', share.of],
      ['Calls', calls ?? 0],
    ],
    caveats: ['Tool kinds only; never queries.'],
  });
}

export function explainStepUse(row: RunbookTrialStepUse): Explanation | null {
  if (!row.used || !row.investigator_tool) return null;
  const tool = TOOL_LABEL[row.investigator_tool] ?? row.investigator_tool;
  return figure({
    metric: 'trial_step_use',
    title: row.title || row.step_id,
    value: row.used.count,
    display: `${row.used.count.toLocaleString()} of ${row.used.of.toLocaleString()}`,
    summary: `The trial used ${tool.toLowerCase()}, the kind this step names, on ${row.used.count.toLocaleString()} of ${plural(row.used.of, 'case')}.`,
    formula: 'cases with that tool kind / cases with tools recorded',
    inputs: [
      ['Cases', row.used.count],
      ['Of', row.used.of],
    ],
    caveats: ["Counts the tool kind, not the step's exact query."],
  });
}

export function explainLookupStep(row: RunbookTrialLookupStepRow): Explanation {
  const total = row.ok + row.empty + row.partial + row.error + row.not_applicable;
  return figure({
    metric: 'trial_lookup_step',
    title: row.title || row.step_id,
    value: total,
    summary: `${row.title || row.step_id}: ${row.ok.toLocaleString()} returned data, ${row.empty.toLocaleString()} empty, ${row.partial.toLocaleString()} partial, ${row.error.toLocaleString()} failed.`,
    formula: 'counts',
    inputs: [
      ['Returned data', row.ok],
      ['Empty', row.empty],
      ['Partial', row.partial],
      ['Failed', row.error],
      ['Did not apply', row.not_applicable],
    ],
    caveats: ['Counts only; never results.'],
  });
}

export function explainBreakdownRow(row: RunbookTrialBreakdownRow, label: string): Explanation {
  return figure({
    metric: 'trial_breakdown_row',
    title: label,
    value: row.paired,
    summary: `${label}: ${row.paired.toLocaleString()} paired, ${row.blinded.toLocaleString()} hidden; of the ${row.shown.toLocaleString()} that can be shown, ${row.discordant.toLocaleString()} differed, trial right ${row.trial_right.toLocaleString()}, normal right ${row.normal_right.toLocaleString()}; would close: normal ${row.normal_close.toLocaleString()}, trial ${row.trial_close.toLocaleString()}.`,
    formula: 'per row over paired cases that can be shown',
    inputs: [
      ['Paired', row.paired],
      ['Hidden', row.blinded],
      ['Shown', row.shown],
      ['Differed', row.discordant],
      ['Trial right', row.trial_right],
      ['Normal right', row.normal_right],
    ],
    caveats: ["Hidden cases' answers are not counted here."],
  });
}

export function explainDayPoint(p: RunbookTrialDayPoint, day: string): Explanation {
  return figure({
    metric: 'trial_day_point',
    title: day,
    value: p.paired,
    summary: `${day}: ${p.population == null ? 'not recorded' : p.population.toLocaleString()} matched, ${p.sampled == null ? 'not recorded' : p.sampled.toLocaleString()} sampled, ${p.paired.toLocaleString()} paired, ${p.blinded.toLocaleString()} hidden.`,
    formula: 'per day counts',
    inputs: [
      ['Matched', p.population ?? 'Not recorded'],
      ['Sampled', p.sampled ?? 'Not recorded'],
      ['Paired', p.paired],
      ['Hidden', p.blinded],
    ],
    caveats: p.in_ring ? [] : ['Not recorded: the day left the 120-day ring.'],
  });
}

export function explainTestOverTime(p: RunbookTrialDayPoint, day: string): Explanation | null {
  if (p.reading == null || p.b == null || p.c == null) return null;
  return figure({
    metric: 'trial_test_over_time',
    title: day,
    value: p.c - p.b,
    display: `${p.b.toLocaleString()} and ${p.c.toLocaleString()}`,
    summary: `By ${day}: normal right ${p.b.toLocaleString()}, trial right ${p.c.toLocaleString()}, reading ${READING_LABEL[p.reading]}.`,
    formula: 'stored snapshot',
    inputs: [
      ['Normal right (b)', p.b],
      ['Trial right (c)', p.c],
      ['Paired', p.reading_paired ?? 0],
    ],
    caveats: ['As computed that day with the labels then known.'],
  });
}

export function explainReadingChange(day: string, reading: RunbookTrialReading, paired: number): Explanation {
  return figure({
    metric: 'trial_reading_by_day',
    title: day,
    value: READING_LABEL[reading],
    summary: `On ${day} the reading became ${READING_LABEL[reading]} with ${plural(paired, 'paired case')}.`,
    formula: 'stored snapshot',
    inputs: [['Paired', paired]],
    caveats: ['Days with no computation are gaps.'],
  });
}

export const FUNNEL_WORDS: Readonly<Record<RunbookTrialFunnelStep['key'], string>> = {
  matched: 'new cases matched this version',
  sampled: 'sampled',
  identical: 'the same by construction',
  recorded: 'recorded',
  not_recorded: 'not recorded',
  left_out: 'left out',
  running: 'still running',
  not_consulted: 'never read the runbook',
  paired: 'paired',
  // The Overview and Breakdowns name these cases Differed (where the two would act
  // differently); the funnel reads the same word.
  disagreed: 'differed',
  classified: 'classified',
};

const FUNNEL_CAVEAT: Readonly<Record<RunbookTrialFunnelStep['key'], string>> = {
  matched: 'Cases matched before the verdict, with the trial version as the one that would guide them.',
  sampled: 'Each matched case is either sampled or skipped once, for one reason.',
  identical: 'The router closed them on its benign shortcut before any runbook is read; counted at no cost.',
  recorded: 'A record holds both answers of one case.',
  not_recorded: 'Sampled but not stored: the record bound, or a write that did not land.',
  left_out: 'Never scored as left for a person.',
  running: 'Counted once it ends.',
  not_consulted: 'The version could not have made the difference.',
  paired: 'Both investigations answered and the case is not left out.',
  disagreed: 'Includes cases still open or in review: a whole-trial total.',
  classified: 'Disagreements people classified; the rest wait for a label or can no longer get one.',
};

export function explainFunnelStep(step: RunbookTrialFunnelStep): Explanation {
  const words = FUNNEL_WORDS[step.key] ?? step.key;
  const reasons = Object.entries(step.reasons ?? {}).filter(([, n]) => n > 0);
  return figure({
    metric: `trial_funnel_${step.key}`,
    title: words.charAt(0).toUpperCase() + words.slice(1),
    value: step.count,
    summary: step.of != null ? `${step.count.toLocaleString()} ${words}, of ${step.of.toLocaleString()}.` : `${step.count.toLocaleString()} ${words}.`,
    formula: 'counts',
    inputs: [
      ['Count', step.count],
      ...(step.of != null ? ([['Of', step.of]] as In[]) : []),
      ...reasons.map(([reason, n]) => [reasonLabel(reason), n] as In),
    ],
    caveats: [FUNNEL_CAVEAT[step.key] ?? ''].filter(Boolean),
  });
}

export function explainSpentToday(spent: number | null, cap: number | null): Explanation {
  return figure({
    metric: 'trial_spent_today',
    title: 'Spent today (UTC)',
    value: spent,
    display: money(spent),
    summary: `All trials spent ${money(spent)} since 00:00 UTC, against a cap of ${money(cap)}.`,
    formula: 'ledger spend on the runbook_trial surface today',
    inputs: [
      ['Spent today', money(spent), 'Usage ledger'],
      ['Daily cap', money(cap), 'Settings'],
    ],
    caveats: ['The spend cap counts the UTC day; the case caps count the operator day.'],
  });
}

export function explainLimit(name: string, value: string, fromSnapshot: boolean): Explanation {
  return figure({
    metric: 'trial_limit',
    title: name,
    value,
    display: value,
    summary: `${name}: ${value}.`,
    formula: fromSnapshot ? "this trial's settings snapshot" : "today's settings",
    inputs: [[name, value, fromSnapshot ? 'This trial' : 'Settings']],
    caveats: ['A running trial keeps its own snapshot.'],
  });
}

export function explainSkip(reason: string, n: number): Explanation {
  return figure({
    metric: `trial_skip_${reason}`,
    title: reasonLabel(reason),
    value: n,
    summary: `${plural(n, 'matched case')} ${n === 1 ? 'was' : 'were'} not sampled: ${reasonLabel(reason).toLowerCase()}.`,
    formula: 'counters.skipped',
    inputs: [['Cases', n]],
    caveats: ['Each case is counted once.'],
  });
}

export function explainSpendTotal(spend: number | null, recorded: number): Explanation {
  return figure({
    metric: 'trial_spend_total',
    title: 'Spend',
    value: spend,
    display: money(spend),
    summary: `This trial spent ${money(spend)} on ${plural(recorded, 'separate investigation')}.`,
    formula: "sum of the trial arm's cost",
    inputs: [
      ['Spend', money(spend)],
      ['Separate investigations', recorded],
    ],
    caveats: ['Includes cases left out and cases still open.'],
  });
}

export function explainPerPaired(spend: number | null, paired: number, perPaired: number | null): Explanation {
  return figure({
    metric: 'trial_spend_per_paired',
    title: 'Spend per paired case',
    value: perPaired,
    display: money(perPaired),
    summary: `${money(spend)} over ${plural(paired, 'paired case')} = ${money(perPaired)}.`,
    formula: 'spend / paired',
    inputs: [
      ['Spend', money(spend)],
      ['Paired', paired],
    ],
    caveats: ['Spend includes cases left out.'],
  });
}

export function explainProjectedSpend(perPaired: number | null, remaining: number, projected: number | null): Explanation {
  return figure({
    metric: 'trial_spend_projected',
    title: 'Projected to target',
    value: projected,
    display: money(projected),
    summary: `${money(perPaired)} x ${remaining.toLocaleString()} remaining = ${money(projected)}.`,
    formula: 'per paired x remaining',
    inputs: [
      ['Per paired case', money(perPaired)],
      ['Remaining paired cases', remaining],
    ],
    caveats: ['An estimate.'],
  });
}

export function explainSpendRow(row: RunbookTrialSpendRow): Explanation {
  return figure({
    metric: 'trial_spend_row',
    title: row.name,
    value: row.calls,
    summary: `${row.name}: ${plural(row.calls, 'call')}, ${row.tokens.toLocaleString()} tokens, ${row.cost_usd == null ? 'cost hidden' : money(row.cost_usd)}.`,
    formula: "counters from the run's ledger rows",
    inputs: [
      ['Calls', row.calls],
      ['Tokens', row.tokens],
      ['Cost', row.cost_usd == null ? 'Hidden' : money(row.cost_usd)],
    ],
    caveats: ['More than eight models fold into Other.'],
  });
}

export function explainReviews(r: RunbookTrialReviews): Explanation {
  return figure({
    metric: 'trial_reviews',
    title: 'Blind reviews',
    value: r.requested,
    summary: `${plural(r.requested, 'blind review')} asked; ${r.completed.toLocaleString()} completed, ${r.pending.toLocaleString()} waiting, ${r.expired.toLocaleString()} expired.`,
    formula: 'counts',
    inputs: [
      ['Asked', r.requested],
      ['Completed', r.completed],
      ['Waiting', r.pending],
      ['Expired', r.expired],
    ],
    caveats: ['Counted apart from the random sample.'],
  });
}

export function explainPeopleResolve(d: RunbookTrialDistribution, which: 50 | 90): Explanation {
  const value = which === 50 ? d.p50_normal : d.p90_normal;
  const n = d.n_normal;
  return figure({
    metric: `trial_people_resolve_p${which}`,
    title: `People resolve time p${which}`,
    value,
    display: metricValue('resolve_seconds', value),
    summary: `People resolved ${which === 50 ? 'half' : 'nine in ten'} of the cases sent to them within ${metricValue('resolve_seconds', value)} (${plural(n, 'case')}).`,
    formula: 'linear interpolation between closest ranks',
    inputs: [['Cases', n]],
    caveats: ['A comparison, not a cause; open cases are not counted.'],
  });
}

export function explainHiddenByBlinding(n: number): Explanation {
  return figure({
    metric: 'trial_hidden_by_blinding',
    title: 'Hidden by the filter',
    value: n,
    summary: `${plural(n, 'case')} matching the other filters ${n === 1 ? 'is' : 'are'} hidden while open or in review, so this filter cannot consider them.`,
    formula: 'count of hidden records matching the other filters',
    inputs: [['Hidden cases', n]],
    caveats: ["The count does not depend on the answer filter's value."],
  });
}

export function explainInspectorWould(
  armLabel: string,
  actionWords: string,
  verdict: string,
  confidence: number | null | undefined,
  risk: number | null | undefined,
): Explanation {
  return figure({
    metric: 'trial_inspector_would',
    title: `${armLabel} would`,
    value: actionWords,
    display: actionWords,
    summary: `${armLabel} would ${actionWords.toLowerCase()}: decide() run offline on its verdict ${verdict}, confidence ${confidence == null ? 'not recorded' : percent(confidence)} and risk ${risk == null ? 'not recorded' : decimal(risk)}.`,
    formula: 'offline decision',
    inputs: [
      ['Verdict', verdict],
      ['Confidence', confidence == null ? 'Not recorded' : percent(confidence)],
      ['Risk score', risk == null ? 'Not recorded' : decimal(risk)],
    ],
    caveats: ['The same policy for both arms.'],
  });
}

export function explainEstimatedDays(target: number, perPaired: number, days: number, minDays: number): Explanation {
  return figure({
    metric: 'trial_estimated_days',
    title: 'Estimated days',
    value: days,
    summary: `${target.toLocaleString()} paired cases at about ${decimal(perPaired)} a day: about ${plural(days, 'day')}, at least the minimum of ${minDays.toLocaleString()}.`,
    formula: 'max(min_days, ceil(target / min(per_day, max_cases_per_day)))',
    inputs: [
      ['Target', target],
      ['Paired a day', decimal(perPaired)],
      ['Minimum days', minDays],
    ],
    caveats: ['An estimate from the last 30 days; benign shortcuts cost nothing and are not counted.'],
  });
}

export function explainEstimatedCost(target: number, median: number, cost: number): Explanation {
  return figure({
    metric: 'trial_estimated_cost',
    title: 'Estimated cost',
    value: cost,
    display: money(cost),
    summary: `${target.toLocaleString()} x the median normal investigation cost ${money(median)} = ${money(cost)}.`,
    formula: 'target x median',
    inputs: [
      ['Target', target],
      ['Median cost', money(median)],
    ],
    caveats: ['An estimate from the last 30 days; benign shortcuts cost nothing and are not counted.'],
  });
}

export function explainTrialsPanelReading(reading: RunbookTrialReading, readingAt: string | null, day: (iso: string | null | undefined) => string): Explanation {
  return figure({
    metric: 'trial_panel_reading',
    title: READING_LABEL[reading],
    value: READING_LABEL[reading],
    summary: readingAt ? `Stored ${day(readingAt)}, when a result or a label last changed the figures.` : 'Stored when a result or a label last changed the figures.',
    formula: 'stored reading',
    inputs: [['Reading', READING_LABEL[reading]]],
    caveats: [],
  });
}

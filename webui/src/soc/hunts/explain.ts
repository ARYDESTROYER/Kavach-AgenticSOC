/**
 * The explanations behind the Hunts page's figures (Round 20, HUNT SPEC 6.2: "every computed
 * figure has an ExplainTrigger"): a lead's score (the components table of 4.8.4), the reads a
 * run made against its cap, the random review's allocation (4.12.5 step 3), the precision of
 * graded sample leads with its Wilson interval (from 30 graded leads) and the expected reads of
 * a plan (4.8.2). Plain text over numbers only (#9): a component's `detail` is code-built.
 * Lazy only (the Hunts chunk).
 */
import { fmtNumber } from '@/lib/format';
import type { Explanation, ExplanationInput, ExplanationStep } from '@/lib/explain/types';
import type {
  HuntLeadScore,
  HuntMethodMetrics,
  HuntMetrics,
  HuntPlanReads,
  HuntRandomReview,
  HuntReadsUsed,
} from '@/lib/types-hunts';

import { COMPONENT_WORDS, METHOD_WORDS, plural } from './text';

/** Precision is shown only from this many graded sample leads (HUNT SPEC 4.5, 6.5). */
export const PRECISION_MIN_GRADED = 30;

const SERVER = 'the review';

function input(key: string, label: string, value: string, source = SERVER): ExplanationInput {
  return { key, label, value, source };
}

function step(label: string, expression: string, result: string): ExplanationStep {
  return { label, expression, result };
}

/** A lead's score: the sum of its components (4.8.4), each with its code-built detail. */
export function explainLeadScore(score: HuntLeadScore | undefined, entity: string): Explanation | null {
  const total = score?.total;
  if (typeof total !== 'number') return null;
  const parts = score?.components ?? [];
  const sum = parts.map((c) => String(c.points)).join(' + ') || '0';
  return {
    metric: 'hunt_lead_score',
    title: 'Lead score',
    value: total,
    display: String(total),
    summary: `${total} points for ${entity}: ${parts.map((c) => `${COMPONENT_WORDS[c.name] ?? c.name} ${c.points}`).join(', ') || 'no components'}.`,
    formula: 'score = sum of the points of each component the lead earned',
    inputs: parts.map((c) => input(c.name, COMPONENT_WORDS[c.name] ?? c.name, `${c.points} points${c.detail ? `: ${c.detail}` : ''}`)),
    steps: [step('Add the components', sum, String(total))],
    rounding: 'Whole points; rarity is rounded down to a whole point before it is added.',
    provenance: 'recorded',
    provenanceNote: 'Computed by the review when it ran, from the events it read.',
    caveats: [
      'A label such as "Entity has an open case" carries no points.',
      'Random review leads need at least the lead floor (25 points by default); other methods make a lead by finding it and the score ranks it.',
    ],
  };
}

/** The reads a run made against its cap, by method (the report header). */
export function explainReads(reads: HuntReadsUsed | undefined, cap: number | undefined, slotNames: Record<string, string>): Explanation | null {
  const used = reads?.used;
  if (typeof used !== 'number') return null;
  const bySlot = Object.entries(reads?.by_slot ?? {});
  const bySource = Object.entries(reads?.by_source ?? {});
  return {
    metric: 'hunt_reads_used',
    title: 'Reads used',
    value: used,
    display: cap ? `${fmtNumber(used)} of ${fmtNumber(cap)}` : fmtNumber(used),
    summary: `${plural(used, 'read')} of the run's ${cap ? fmtNumber(cap) : 'limit of'} reads, each audited before it was sent.`,
    formula: 'reads used = sum of the reads each method made',
    inputs: [
      ...bySlot.map(([slot, n]) => input(`slot_${slot}`, slotNames[slot] ?? `Method ${slot}`, plural(n, 'read'))),
      ...bySource.map(([source, n]) => input(`source_${source}`, `On ${source}`, plural(n, 'read'))),
    ],
    steps: bySlot.length ? [step('Add the reads of each method', bySlot.map(([, n]) => n).join(' + '), String(used))] : [],
    provenance: 'recorded',
    provenanceNote: 'Counted by the review as it read; every read’s query is in the audit log.',
    caveats: ['A read refused before it was sent (a busy source, a closed source) is not counted.'],
  };
}

/** The random review's allocation over sources and strata (4.12.5 step 3). */
export function explainAllocation(review: HuntRandomReview | null | undefined, names: Record<string, string>): Explanation | null {
  if (!review) return null;
  const target = review.n_target ?? 0;
  const actual = review.n_actual ?? 0;
  const alloc = Object.entries(review.allocation ?? {});
  return {
    metric: 'hunt_random_allocation',
    title: 'Random review allocation',
    value: actual,
    display: `${fmtNumber(actual)} of ${fmtNumber(target)}`,
    summary: `${fmtNumber(actual)} events sampled of a target of ${fmtNumber(target)}, shared by the square root of each source's event count.`,
    formula: 'source share = sqrt(count) / sum of sqrt(count), largest remainder; each stratum first gets min(3, its count), the rest by sqrt(count), at most 20 a stratum',
    inputs: [
      input('target', 'Sample size', fmtNumber(target)),
      ...alloc.map(([sid, n]) => input(`alloc_${sid}`, names[sid] ?? sid, `${fmtNumber(n)} allocated`)),
    ],
    steps: [step('Sum what each stratum could give', `${fmtNumber(target)} target`, `${fmtNumber(actual)} sampled`)],
    rounding: 'Whole events, by largest remainder.',
    provenance: 'recorded',
    provenanceNote: 'The seeds of each source are in the report, so the same sample can be drawn again.',
    caveats: ['A stratum with fewer events than its share gives what it has, so the total can be under the target.'],
  };
}

/** Precision of graded sample leads: useful over useful and benign, with the Wilson interval. */
export function explainPrecision(m: HuntMethodMetrics | undefined): Explanation | null {
  if (!m) return null;
  const graded = m.graded_sample ?? 0;
  const useful = m.useful ?? 0;
  const benign = m.benign ?? 0;
  const p = m.precision;
  const interval = m.precision_interval;
  const label = m.method === 'all' ? 'all methods' : (METHOD_WORDS[m.method] ?? m.method);
  if (typeof p !== 'number') {
    return {
      metric: 'hunt_precision',
      title: 'Lead precision',
      value: null,
      display: 'Not enough graded leads',
      summary: `Not enough graded leads yet (${graded} of ${PRECISION_MIN_GRADED}) for ${label}.`,
      formula: 'precision = useful / (useful + benign), from graded sample leads',
      inputs: [input('graded', 'Graded sample leads', fmtNumber(graded)), input('min', 'Needed', fmtNumber(PRECISION_MIN_GRADED))],
      steps: [],
      provenance: 'server_computed',
      caveats: ['Only leads graded as part of the review sample count; a lead graded by choice is counted apart.'],
    };
  }
  const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;
  return {
    metric: 'hunt_precision',
    title: 'Lead precision',
    value: p,
    display: pct(p),
    summary: `${pct(p)} of ${fmtNumber(useful + benign)} graded sample leads for ${label} were useful${interval ? ` (95% interval ${pct(interval[0])} to ${pct(interval[1])})` : ''}.`,
    formula: 'precision = useful / (useful + benign); the interval is the Wilson score interval at 95%',
    inputs: [
      input('useful', 'Useful', fmtNumber(useful)),
      input('benign', 'Benign', fmtNumber(benign)),
      input('nei', 'Not enough information (left out)', fmtNumber(m.not_enough_information ?? 0)),
    ],
    steps: [step('Useful over useful and benign', `${useful} / (${useful} + ${benign})`, pct(p))],
    rounding: 'One decimal of a per cent.',
    provenance: 'server_computed',
    caveats: [
      'Only leads graded as part of the review sample count; a lead graded by choice is counted apart.',
      '"Not enough information" is left out of the ratio.',
    ],
  };
}

/** The runs of the last 90 days (the month documents the metrics read). */
export function explainRuns(m: HuntMetrics): Explanation {
  const runs = m.runs ?? 0;
  const missed = m.missed_days ?? 0;
  const days = m.window_days ?? 90;
  return {
    metric: 'hunt_runs',
    title: 'Runs',
    value: runs,
    display: fmtNumber(runs),
    summary: `${plural(runs, 'run')} of the daily event review in the last ${days} days, and ${plural(missed, 'day')} it missed.`,
    formula: 'runs = scheduled and manual runs that ended (succeeded, partial or failed) in the window',
    inputs: [input('runs', 'Runs that ended', fmtNumber(runs)), input('missed', 'Days missed', fmtNumber(missed)), input('window', 'Window', `${days} days`)],
    steps: [],
    provenance: 'server_computed',
    provenanceNote: 'Counted from the review\'s month documents, at most four of them.',
    caveats: ['A missed day did not run, so it has no report; its reason is on the Reports tab and in the Schedule tab\'s history.'],
  };
}

/** The leads of the last 90 days, and the new ones among them. */
export function explainLeadCount(m: HuntMetrics): Explanation {
  const leads = m.precision?.leads ?? 0;
  const fresh = m.precision?.new_leads ?? 0;
  const days = m.window_days ?? 90;
  return {
    metric: 'hunt_leads',
    title: 'Leads',
    value: leads,
    display: fmtNumber(leads),
    summary: `${plural(leads, 'lead')} in the last ${days} days, ${fmtNumber(fresh)} of them new on the day they were found.`,
    formula: 'leads = the leads each report kept, added over the reports in the window',
    inputs: [input('leads', 'Leads', fmtNumber(leads)), input('new', 'New on their day', fmtNumber(fresh)), input('seen', 'Seen in an earlier report', fmtNumber(Math.max(0, leads - fresh)))],
    steps: [step('Seen before', `${leads} - ${fresh}`, fmtNumber(Math.max(0, leads - fresh)))],
    provenance: 'server_computed',
    provenanceNote: 'Counted from the review\'s month documents.',
    caveats: ['A lead found again on a later day is counted on each day it was found.', 'A suppressed finding is not a lead and is not counted.'],
  };
}

/** The data problems of the last 90 days (sources that could not be read and telemetry findings). */
export function explainDataProblems(m: HuntMetrics): Explanation {
  const problems = m.data_problems ?? 0;
  const days = m.window_days ?? 90;
  return {
    metric: 'hunt_data_problems',
    title: 'Data problems',
    value: problems,
    display: fmtNumber(problems),
    summary: `${plural(problems, 'data problem')} in the last ${days} days: sources a run could not read and telemetry findings in the sampled events.`,
    formula: 'data problems = sources a run skipped or could not read + telemetry findings, added over the runs',
    inputs: [input('problems', 'Data problems', fmtNumber(problems)), input('suppressions', 'Active suppressions (not data problems)', fmtNumber(m.suppressions_active ?? 0))],
    steps: [],
    provenance: 'server_computed',
    provenanceNote: 'Counted from the review\'s month documents; each report lists its own.',
    caveats: ['A telemetry finding is read from the random review\'s sample, so a problem the sample missed is not counted.'],
  };
}

/** The expected reads of a plan per method (4.8.2). */
export function explainPlanReads(reads: HuntPlanReads | undefined): Explanation | null {
  if (!reads) return null;
  const parts = Object.entries(reads.reserved ?? {});
  const needed = reads.needed ?? parts.reduce((a, [, n]) => a + n, 0);
  return {
    metric: 'hunt_plan_reads',
    title: 'Expected reads',
    value: needed,
    display: `${fmtNumber(needed)} of ${fmtNumber(reads.cap ?? 0)}`,
    summary: `The methods reserve ${plural(needed, 'read')} of the ${fmtNumber(reads.cap ?? 0)} allowed per run; library hunts use what is left (${fmtNumber(reads.library_remaining ?? 0)}).`,
    formula: 'reserved = per source: indicator groups + 2 first-seen + 1 rare + 4 random, times the sources; lead triage 4 a lead',
    inputs: parts.map(([name, n]) => input(name, METHOD_WORDS[name] ?? name, plural(n, 'read'))),
    steps: parts.length ? [step('Add the reserved reads', parts.map(([, n]) => n).join(' + '), String(needed))] : [],
    provenance: 'server_computed',
    caveats: [
      'The indicator sweep is counted for every kind group until the run knows which it needs, so a plan that fits here fits at every run.',
      `The worst case is ${reads.worst_case_minutes ?? 0} minutes (every read at its deadline).`,
    ],
  };
}

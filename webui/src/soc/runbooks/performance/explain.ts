/**
 * Runbook Performance (Round 19 TRIAL, SPEC §5.3): the explanations behind every figure of the
 * Performance view and the library's Completed and Median to complete columns. Pure builders
 * over the server's figures (`GET /api/runbooks/{id}/performance`, `GET /api/runbooks/metrics`);
 * the inputs come from the run ledger and the cases. Plain text only (#9).
 */
import type { Explanation, ExplanationStep } from '@/lib/explain/types';
import type { RunbookPerformanceGuided, RunbookPerformancePhaseRow, RunbookPerformanceStepRow, RunbookPerformanceVersionRow, RunbookTrialShare } from '@/lib/types-runbooks';

import { PHASE_LABEL } from '../shared/labels';

const PARTIAL = 'Some figures are lower bounds: the read reached its limit.';

function fig(input: {
  metric: string;
  title: string;
  value: number | string | null;
  display?: string;
  summary: string;
  formula: string;
  inputs: Array<[string, number | string, string]>;
  steps?: ExplanationStep[];
  caveats?: string[];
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
      source,
    })),
    steps: input.steps ?? [],
    provenance: 'server_computed',
    caveats: input.caveats ?? [],
  };
}

/** Minutes with at most one decimal ("12.5"). */
export function minutes(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return 'Not enough runs';
  return (Math.round(value * 10) / 10).toLocaleString('en-GB', { maximumFractionDigits: 1 });
}

const caveat = (partial: boolean, extra: string[] = []) => [...extra, ...(partial ? [PARTIAL] : [])];

/** The library's Completed column. */
export function explainLibraryCompleted(n: number, title: string, window: string, partial: boolean): Explanation {
  return fig({
    metric: 'runbook_completed',
    title: 'Completed',
    value: n,
    summary: `${n.toLocaleString()} runs of ${title} completed in ${window.toLowerCase()}.`,
    formula: 'runs completed in the window',
    inputs: [['Completed runs', n, 'Run ledger']],
    caveats: caveat(partial),
  });
}

/** The library's and Performance's median to complete ("p90" in the caveats when known). */
export function explainMedianToComplete(version: number | null, median: number | null, completed: number, p90: number | null, partial: boolean): Explanation {
  const which = version ? `v${version.toLocaleString()}` : 'this runbook';
  return fig({
    metric: 'runbook_median_to_complete',
    title: 'Median time to complete',
    value: median,
    display: median == null ? 'Not enough runs' : `${minutes(median)} min`,
    summary: `Median time to complete ${which}: ${minutes(median)} minutes over ${completed.toLocaleString()} completed runs.${p90 != null ? ` Nine in ten within ${minutes(p90)}.` : ''}`,
    formula: 'linear percentile of started to completed; p90 from 10 runs',
    inputs: [
      ['Completed runs', completed, 'Run ledger'],
      ...(p90 != null ? ([['p90', `${minutes(p90)} min`, 'Run ledger']] as Array<[string, string, string]>) : []),
    ],
    caveats: caveat(partial),
  });
}

const RUN_WORDS = { started: 'started', completed: 'completed', abandoned: 'were abandoned', active: 'are still active' } as const;

export function explainRunCount(row: RunbookPerformanceVersionRow, key: keyof typeof RUN_WORDS, window: string, partial: boolean): Explanation {
  const n = row[key];
  const which = row.version ? `v${row.version.toLocaleString()}` : 'any version';
  return fig({
    metric: `runbook_runs_${key}`,
    title: key.charAt(0).toUpperCase() + key.slice(1),
    value: n,
    summary: `${n.toLocaleString()} runs of ${which} ${RUN_WORDS[key]} in ${window.toLowerCase()}.`,
    formula: 'runs started in the window',
    inputs: [[`Runs ${RUN_WORDS[key]}`, n, 'Run ledger']],
    caveats: caveat(partial, ['Runs started before the window are not counted.']),
  });
}

const ATTACH_WORDS = { rule: 'a rule match', fallback: 'the fallback', person: 'a person', suggestion: 'a suggestion' } as const;

export function explainAttached(key: keyof typeof ATTACH_WORDS, n: number, partial: boolean): Explanation {
  return fig({
    metric: `runbook_attached_${key}`,
    title: 'How runs were attached',
    value: n,
    summary: `${n.toLocaleString()} runs were attached by ${ATTACH_WORDS[key]}.`,
    formula: 'counts',
    inputs: [['Runs', n, 'Run ledger']],
    caveats: caveat(partial),
  });
}

export function explainPhase(row: RunbookPerformancePhaseRow, partial: boolean): Explanation {
  return fig({
    metric: 'runbook_phase_median',
    title: PHASE_LABEL[row.phase] ?? row.phase,
    value: row.median_minutes,
    display: `${minutes(row.median_minutes)} min`,
    summary: `Phase ${PHASE_LABEL[row.phase] ?? row.phase}: median ${minutes(row.median_minutes)} minutes over ${row.runs.toLocaleString()} completed runs.`,
    formula: "median of each completed run's phase sum",
    inputs: [['Completed runs', row.runs, 'Run ledger']],
    caveats: caveat(partial, ['Not applicable steps take no time.']),
  });
}

export function explainStep(row: RunbookPerformanceStepRow, partial: boolean): Explanation {
  return fig({
    metric: 'runbook_step_median',
    title: row.title || row.step_id,
    value: row.median_minutes,
    display: `${minutes(row.median_minutes)} min`,
    summary: `${row.title || row.step_id}: median ${minutes(row.median_minutes)} minutes over ${row.done.toLocaleString()} runs; not applicable ${row.skipped.toLocaleString()} times.`,
    formula: 'median of step durations',
    inputs: [
      ['Runs with a duration', row.done, 'Run ledger'],
      ['Not applicable', row.skipped, 'Run ledger'],
    ],
    caveats: caveat(partial, ['Steps are matched by id across versions.']),
  });
}

export function explainGuided(g: RunbookPerformanceGuided, window: string, partial: boolean): Explanation {
  const fp = g.verdicts.FALSE_POSITIVE ?? 0;
  const tp = g.verdicts.TRUE_POSITIVE ?? 0;
  const nh = g.verdicts.NEEDS_HUMAN ?? 0;
  return fig({
    metric: 'runbook_guided_cases',
    title: 'Cases it guided',
    value: g.cases,
    summary: `${g.cases.toLocaleString()} cases created in ${window.toLowerCase()} were guided by this runbook: ${fp.toLocaleString()} false positive, ${tp.toLocaleString()} threat, ${nh.toLocaleString()} for a person.`,
    formula: 'cases with this runbook_id',
    inputs: [
      ['False positive', fp, 'Cases'],
      ['Threat', tp, 'Cases'],
      ['For a person', nh, 'Cases'],
    ],
    caveats: caveat(partial, ["Guided: the case's runbook."]),
  });
}

const GUIDED_WORDS = { auto_closed: 'closed by the AI agent', escalated: 'escalated', left_for_person: 'left for a person' } as const;

export function explainGuidedOutcome(g: RunbookPerformanceGuided, key: keyof typeof GUIDED_WORDS, partial: boolean): Explanation {
  return fig({
    metric: `runbook_guided_${key}`,
    title: key === 'auto_closed' ? 'Auto-closed' : key === 'escalated' ? 'Escalated' : 'Left for a person',
    value: g[key],
    summary: `${g[key].toLocaleString()} of ${g.cases.toLocaleString()} guided cases were ${GUIDED_WORDS[key]}.`,
    formula: 'counts',
    inputs: [['Guided cases', g.cases, 'Cases']],
    caveats: caveat(partial),
  });
}

export function explainConfirmed(g: RunbookPerformanceGuided, partial: boolean): Explanation {
  return fig({
    metric: 'runbook_guided_confirmed',
    title: 'Confirmed outcomes',
    value: g.classified,
    summary: `People classified ${g.people_false_positive.toLocaleString()} as false positive and ${g.people_threat.toLocaleString()} as a threat, of ${g.classified.toLocaleString()} classified.`,
    formula: 'analyst_confirmed_outcome',
    inputs: [
      ['False positive', g.people_false_positive, 'Cases'],
      ['Threat', g.people_threat, 'Cases'],
    ],
    caveats: caveat(partial, ['Model-made dispositions are not counted.']),
  });
}

export function explainAutoClosedThreats(g: RunbookPerformanceGuided, partial: boolean): Explanation {
  return fig({
    metric: 'runbook_auto_closed_threats',
    title: 'Auto-closed, then a threat',
    value: g.auto_closed_threats,
    summary: `${g.auto_closed_threats.toLocaleString()} cases the AI agent closed were later confirmed a threat.`,
    formula: 'count',
    inputs: [['Cases', g.auto_closed_threats, 'Cases']],
    caveats: caveat(partial, ['A classification can arrive later, so this can rise.']),
  });
}

export function explainAgreed(share: RunbookTrialShare, partial: boolean): Explanation {
  return fig({
    metric: 'runbook_guided_agreed',
    title: 'Agreed with people',
    value: share.count,
    display: `${share.count.toLocaleString()} of ${share.of.toLocaleString()}`,
    summary: `The AI's verdict matched people's on ${share.count.toLocaleString()} of ${share.of.toLocaleString()} classified guided cases.`,
    formula: 'k / n',
    inputs: [
      ['Matched', share.count, 'Cases'],
      ['Classified guided cases', share.of, 'Cases'],
    ],
    caveats: caveat(partial, [share.rate == null ? 'A rate and its Wilson interval are shown from 30 cases.' : 'With the Wilson 95% interval.']),
  });
}

export function explainMttr(value: number | null, n: number, partial: boolean): Explanation {
  return fig({
    metric: 'runbook_guided_mttr',
    title: 'Median time to resolve',
    value,
    display: `${minutes(value)} min`,
    summary: `People resolved half the guided cases they handled within ${minutes(value)} minutes (${n.toLocaleString()} cases).`,
    formula: 'median of lifecycle intervals',
    inputs: [['Cases people handled', n, 'Cases']],
    caveats: caveat(partial, ['Only cases people handled.']),
  });
}

export function explainCohorts(a: number | null, n1: number, b: number | null, n2: number, partial: boolean): Explanation {
  return fig({
    metric: 'runbook_cohorts',
    title: 'With and without a completed run',
    value: a,
    display: `${minutes(a)} and ${minutes(b)} min`,
    summary: `With a completed run: ${minutes(a)} minutes over ${n1.toLocaleString()} cases; without: ${minutes(b)} minutes over ${n2.toLocaleString()}.`,
    formula: 'cohort medians',
    inputs: [
      ['With a completed run', n1, 'Cases'],
      ['Without', n2, 'Cases'],
    ],
    caveats: caveat(partial, ['Comparison, not cause.']),
  });
}

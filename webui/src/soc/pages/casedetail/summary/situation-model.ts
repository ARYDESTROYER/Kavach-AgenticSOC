/**
 * The Situation band's pure readings (Round 18, the visual case Summary): the gate meter
 * (the AI's confidence against the auto-close bar of today's policy), the risk composition
 * (the five weighted factors that add up to the score) and the SLA clocks.
 *
 * The header keeps the current values as chips; the band draws the instrument behind them
 * (the amended one-home rule, D1). Every reading here is our own words over recorded
 * numbers and today's policy, labelled as today's; nothing decides (#3). Plain data for
 * the caller to render as text nodes (#9).
 */
import { recordedRiskInputs, RISK_FACTOR_LABELS, type RiskFactorKey } from '@/lib/explain/risk';
import { displayBand, displayScore } from '@/lib/explain/rounding';
import { overdueWords, type SlaClockWire, type SlaReadingWire } from '@/lib/explain/sla';
import type { Explanation } from '@/lib/explain/types';
import type { Case, RiskBreakdown } from '@/lib/types';

import { isEventActivity } from '@/lib/case-members';
import { isAutoClosedByAI } from '@/soc/components/badges';
import { canonicalVerdict, isTerminalStatus, verdictWords } from '@/soc/components/outcome';
import type { ScoreBand } from '@/soc/components/palette';

import { serverSlaReading, type SlaState } from '../caseFacts';
import type { FpPolicy } from '../shared';

/* ------------------------------------------------------------- gate meter -- */

/** What the auto-close policy says about the case's verdict class today. */
export type GateKind = 'unassessed' | 'needs_human' | 'off' | 'on' | 'unknown';

/** The combined result of the two conditions (confidence at or above, risk at or below). */
export type GateResult = 'eligible' | 'held' | 'never' | 'off' | 'unknown' | 'none';

export interface GateReading {
  kind: GateKind;
  result: GateResult;
  /** The canonical verdict token, or null. */
  verdict: string | null;
  /** "True positive", "Awaiting AI". */
  verdictWords: string;
  /** The confidence as a 0 to 100 percentage (one decimal kept when rounding would mislead). */
  confidence: number | null;
  confidenceText: string;
  /** The bar of today's policy as a 0 to 100 percentage, or null when it draws none. */
  bar: number | null;
  barText: string;
  /** The risk ceiling of today's policy, or null. */
  ceiling: number | null;
  /** The case's risk score (shown integer), or null. */
  risk: number | null;
  confOk: boolean | null;
  riskOk: boolean | null;
  /** The combined result in words (states both conditions where the policy has both). */
  caption: string;
  /**
   * The band's one caption line under the meter: "Auto-close off for true positives",
   * "Meets bar 85% and ceiling 30", "Below bar 85%", "Never auto-closes". The whole
   * sentence ({@link caption}) is the decision explainer's.
   */
  short: string;
  /** The meter's accessible name: the whole reading. */
  name: string;
}

/** "True-positive", "False-positive" for the verdict class. */
function classWord(verdict: string | null): string {
  return verdict === 'TRUE_POSITIVE' ? 'True-positive' : 'False-positive';
}

/**
 * Two percentages that rounding would make look equal print with one decimal, so "85% is
 * below the 85% bar" never shows.
 */
export function pctPair(value: number, bar: number): [string, string] {
  const a = Math.round(value);
  const b = Math.round(bar);
  if (a === b && Math.abs(value - bar) > 1e-9) return [`${value.toFixed(1)}%`, `${bar.toFixed(1)}%`];
  return [`${a}%`, `${b}%`];
}

/** The Summary verdict headline of an Event activity case (no run is pending). */
export const EVENT_ACTIVITY_HEADLINE = 'Not sent to the AI';

/**
 * The gate meter's reading: the AI's confidence against the auto-close bar of TODAY's
 * policy for the verdict class (the triage read carries today's policy; the decision
 * explainer around the meter reads the gate recorded at decision time). The caption
 * states the combined result: confidence at or above the bar AND risk at or below the
 * ceiling, or which condition held the case for a person.
 */
export function gateReading(c: Case, policy: FpPolicy | undefined): GateReading {
  const verdict = canonicalVerdict(c.verdict);
  const pct = verdict ? confidencePercentExact(c.confidence) : null;
  const risk = displayScore(c.risk_score);
  const base: GateReading = {
    kind: 'unassessed',
    result: 'none',
    verdict,
    // Event activity was never sent to the AI, so nothing awaits it (X12).
    verdictWords: verdict ? verdictWords(c.verdict) : isEventActivity(c) ? EVENT_ACTIVITY_HEADLINE : 'Awaiting AI',
    confidence: pct,
    confidenceText: pct !== null ? `${Math.round(pct)}%` : '',
    bar: null,
    barText: '',
    ceiling: null,
    risk,
    confOk: null,
    riskOk: null,
    caption: '',
    short: '',
    name: '',
  };
  if (!verdict) {
    return { ...base, name: 'The AI has not assessed this case, so there is no confidence to compare.' };
  }
  const confWords = pct !== null ? `Confidence ${Math.round(pct)} percent` : 'Confidence not recorded';
  if (verdict === 'NEEDS_HUMAN') {
    const caption = 'Needs-human verdicts never close automatically.';
    return { ...base, kind: 'needs_human', result: 'never', caption, short: 'Never auto-closes', name: `${confWords}. ${caption}` };
  }
  if (verdict !== 'TRUE_POSITIVE' && verdict !== 'FALSE_POSITIVE') {
    const caption = 'This verdict never closes automatically.';
    return { ...base, kind: 'needs_human', result: 'never', caption, short: 'Never auto-closes', name: `${confWords}. ${caption}` };
  }
  if (!policy) {
    const caption = "Today's auto-close policy is not known.";
    return { ...base, kind: 'unknown', result: 'unknown', caption, short: 'Auto-close policy not known', name: `${confWords}. ${caption}` };
  }
  const what = classWord(verdict);
  if (!policy.enabled) {
    // Beside a recorded automatic close, today's switch is a fact about today only; once a
    // person has settled the case, "a person decides" is the wrong tense, so it never shows.
    const tail = isAutoClosedByAI(c.status, c.decision_by) || isTerminalStatus(c.status) ? '' : ' A person decides.';
    const caption = `${what} auto-close is off in today's policy.${tail}`;
    const short = `Auto-close off for ${verdict === 'TRUE_POSITIVE' ? 'true' : 'false'} positives`;
    return { ...base, kind: 'off', result: 'off', caption, short, name: `${confWords}. ${caption}` };
  }
  const minConfidence = typeof policy.min_confidence === 'number' ? policy.min_confidence : null;
  const barPct = minConfidence !== null ? Math.max(0, Math.min(100, minConfidence <= 1 ? minConfidence * 100 : minConfidence)) : null;
  const ceiling = typeof policy.max_risk_score === 'number' ? policy.max_risk_score : null;
  if (barPct === null) {
    const caption = "Today's auto-close bar is not known.";
    return { ...base, kind: 'unknown', result: 'unknown', ceiling, caption, short: 'Auto-close bar not known', name: `${confWords}. ${caption}` };
  }
  const confOk = pct !== null && pct >= barPct - 1e-9;
  const rawRisk = typeof c.risk_score === 'number' && Number.isFinite(c.risk_score) ? c.risk_score : null;
  const riskOk = ceiling === null ? true : rawRisk !== null && rawRisk <= ceiling;
  const [confText, barText] = pct !== null ? pctPair(pct, barPct) : ['not recorded', `${Math.round(barPct)}%`];
  const riskText = risk !== null ? String(risk) : 'not recorded';
  const confPart = confOk ? `confidence ${confText} is at or above the ${barText} bar` : `confidence ${confText} is below the ${barText} bar`;
  const riskPart =
    ceiling === null
      ? 'the policy sets no risk ceiling'
      : riskOk
        ? `risk ${riskText} is at or below the ${trim(ceiling)} ceiling`
        : `risk ${riskText} is above the ${trim(ceiling)} ceiling`;
  const eligible = confOk && riskOk;
  const ceilingText = ceiling !== null ? trim(ceiling) : '';
  const short = eligible
    ? ceiling !== null
      ? `Meets bar ${barText} and ceiling ${ceilingText}`
      : `Meets bar ${barText}`
    : !confOk && !riskOk
      ? `Below bar ${barText}, risk above ceiling ${ceilingText}`
      : !confOk
        ? `Below bar ${barText}`
        : `Risk ${riskText} above ceiling ${ceilingText}`;
  const caption = eligible
    ? `Meets today's auto-close policy: ${confPart} and ${riskPart}.`
    : `Held for a person by today's policy: ${confOk ? riskPart : confPart}${confOk ? `, though ${confPart}` : `; ${riskPart}`}.`;
  return {
    ...base,
    kind: 'on',
    result: eligible ? 'eligible' : 'held',
    confidenceText: pct !== null ? confText : '',
    bar: barPct,
    barText,
    ceiling,
    confOk,
    riskOk,
    caption,
    short,
    name: `${confWords}. Today's auto-close bar for ${what.toLowerCase()} verdicts is ${barText}. ${caption}`,
  };
}

/** The confidence as an unrounded 0 to 100 percentage, or null. */
function confidencePercentExact(confidence: unknown): number | null {
  if (typeof confidence !== 'number' || !Number.isFinite(confidence)) return null;
  const pct = confidence <= 1 ? confidence * 100 : confidence;
  return Math.max(0, Math.min(100, pct));
}

/** A number without trailing zeros ("30", "2.5"). */
function trim(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

/* ------------------------------------------------------- risk composition -- */

/** Each factor's fixed chart colour (identity, never value): a token of the chart ramp. */
export const RISK_FACTOR_TONE: Readonly<Record<RiskFactorKey, { bg: string; token: string }>> = {
  reputation: { bg: 'bg-chart-1', token: 'chart-1' },
  volume: { bg: 'bg-chart-2', token: 'chart-2' },
  velocity: { bg: 'bg-chart-3', token: 'chart-3' },
  diversity: { bg: 'bg-chart-4', token: 'chart-4' },
  asset_criticality: { bg: 'bg-chart-7', token: 'chart-7' },
};

/** The factors in the score's own order (the legend's order when two parts are equal). */
const FACTOR_ORDER: readonly RiskFactorKey[] = ['volume', 'velocity', 'reputation', 'diversity', 'asset_criticality'];

export interface RiskSegment {
  key: RiskFactorKey;
  label: string;
  /** The factor's stored 0 to 100 value. */
  value: number;
  /** The recorded weight. */
  weight: number;
  /** Its part of the score: value x weight / total weight. */
  contribution: number;
  /**
   * Where the segment starts on the 0 to 100 track: the sum of the parts drawn before it.
   * The bar is laid out by these offsets, never by flow with gaps, so the fill ends
   * exactly at the score and a score under the ceiling never looks over it.
   */
  offset: number;
}

/** A factor's stored 0 to 100 value, for a case whose weights were not recorded. */
export interface StoredFactor {
  key: RiskFactorKey;
  label: string;
  value: number;
}

export interface RiskComposition {
  /** The stored score, unrounded. */
  score: number | null;
  /** The shown integer (rounded half up). */
  shown: number | null;
  band: ScoreBand | null;
  /** Largest part first. Empty when the factors or the weights were not recorded. */
  segments: RiskSegment[];
  /** The weights were recorded at scoring, so the parts add up to the score. */
  recorded: boolean;
  /**
   * The five stored factor values (0 to 100) when the weights in force were NOT recorded:
   * the factors are on the case, only how much each counted is unknown. Empty otherwise.
   */
  stored: StoredFactor[];
  /**
   * Why the parts are not drawn, as one sentence ("The weights in force were not recorded,
   * so the parts cannot be drawn."), or empty when they are.
   */
  unrecorded: string;
  /** The risk ceiling of today's policy when auto-close is on for the verdict, else null. */
  ceiling: number | null;
  /** "Mostly reputation", "Led by volume and velocity", or empty. */
  lead: string;
  /** The sum of the recorded weights the parts divide by (1 when every weight was 0). */
  denominator: number;
  /** The bar's accessible name: the whole reading. */
  name: string;
}

/**
 * One factor's part of the score as an explanation (the Explain kit's hover line and
 * panel): the recorded factor times its recorded weight over the sum of the weights.
 */
export function factorExplanation(
  s: RiskSegment,
  denominator: number,
  definition: string,
  reason: string,
): Explanation {
  const display = contributionText(s.contribution);
  return {
    metric: 'risk_factor_part',
    title: `${s.label}, its part of the risk`,
    value: s.contribution,
    display,
    summary: `${s.label}: factor ${trim(s.value)} x weight ${trim(s.weight)} / ${trim(denominator)} = ${display} of the score.`,
    formula: 'factor x weight / sum(weights)',
    inputs: [
      { key: 'factor', label: s.label, value: trim(s.value), source: 'recorded at scoring' },
      { key: 'weight', label: 'Weight', value: trim(s.weight), source: 'recorded at scoring' },
      { key: 'weights', label: 'Sum of the weights', value: trim(denominator), source: 'recorded at scoring' },
    ],
    steps: [{ label: s.label, expression: `${trim(s.value)} x ${trim(s.weight)} / ${trim(denominator)}`, result: display }],
    rounding: 'to one decimal',
    provenance: 'recorded',
    provenanceNote: 'The factor and the weights were recorded when the case was scored.',
    caveats: [definition, reason].filter(Boolean),
  };
}

/**
 * A stored factor's explanation for a case whose weights were not recorded: the factor
 * is on the case (0 to 100), how much it counted toward the score is not.
 */
export function storedFactorExplanation(f: StoredFactor, definition: string, reason: string): Explanation {
  const display = contributionText(f.value);
  return {
    metric: 'risk_factor_stored',
    title: `${f.label}, stored factor`,
    value: f.value,
    display,
    summary: `${f.label}: stored factor ${display} of 100. The weight in force was not recorded, so its part of the score cannot be shown.`,
    formula: 'stored factor (0 to 100)',
    inputs: [{ key: 'factor', label: f.label, value: display, source: 'stored on the case' }],
    steps: [],
    provenance: 'not_recorded',
    provenanceNote: 'This case was scored before the weights in force were recorded.',
    caveats: [definition, reason].filter(Boolean),
  };
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A contribution as the legend prints it: one decimal, or a whole number. */
export function contributionText(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/**
 * The risk score's composition. The score is a weighted mean of five 0 to 100 factors
 * (`engine/risk.py`), so each factor's part is `value x weight / total weight` and the parts
 * add up to the score. Only recorded weights are used: a case scored before the inputs were
 * recorded draws the total as one part, never today's weights, and lists the five stored
 * factor values (0 to 100) as plain values: the weights are what was not recorded.
 */
export function riskComposition(
  c: Case,
  triageBreakdown: RiskBreakdown | null | undefined,
  policy: FpPolicy | undefined,
): RiskComposition {
  const score = finite(c.risk_score);
  const shown = displayScore(score);
  const band = shown !== null ? displayBand(score as number) : null;
  const stored: RiskBreakdown | null = (c.risk_breakdown && typeof c.risk_breakdown === 'object' ? c.risk_breakdown : null) ?? triageBreakdown ?? null;
  const inputs = recordedRiskInputs(c.risk_breakdown) ?? recordedRiskInputs(triageBreakdown);
  const verdict = canonicalVerdict(c.verdict);
  const ceiling =
    policy?.enabled && (verdict === 'TRUE_POSITIVE' || verdict === 'FALSE_POSITIVE') && typeof policy.max_risk_score === 'number'
      ? policy.max_risk_score
      : null;
  const segments: RiskSegment[] = [];
  const denominator = inputs ? (inputs.zero_weight_fallback ? 1 : inputs.total_weight) : 1;
  if (inputs && stored) {
    let complete = denominator > 0;
    for (const key of FACTOR_ORDER) {
      const value = finite(stored[key]);
      const weight = finite(inputs.weights[key]);
      if (value === null || weight === null) {
        complete = false;
        break;
      }
      segments.push({ key, label: RISK_FACTOR_LABELS[key], value, weight, contribution: (value * weight) / denominator, offset: 0 });
    }
    if (!complete) segments.length = 0;
  }
  segments.sort((a, b) => b.contribution - a.contribution || FACTOR_ORDER.indexOf(a.key) - FACTOR_ORDER.indexOf(b.key));
  let cumulative = 0;
  for (const s of segments) {
    s.offset = cumulative;
    cumulative += s.contribution;
  }
  const recorded = segments.length === FACTOR_ORDER.length;
  // Without the weights the parts cannot be drawn, but the factor values are still on the
  // case: they stay readable as plain values (the inspector no longer lists them, D3).
  const storedFactors: StoredFactor[] = [];
  if (!recorded && stored) {
    for (const key of FACTOR_ORDER) {
      const value = finite(stored[key]);
      if (value !== null) storedFactors.push({ key, label: RISK_FACTOR_LABELS[key], value: Math.max(0, Math.min(100, value)) });
    }
  }
  const sum = segments.reduce((t, s) => t + s.contribution, 0);
  let lead = '';
  if (recorded && sum > 0) {
    const [first, second] = segments;
    if (first.contribution / sum >= 0.5) lead = `Mostly ${first.label.toLowerCase()}`;
    else if (second && second.contribution > 0) lead = `Led by ${first.label.toLowerCase()} and ${second.label.toLowerCase()}`;
    else lead = `Led by ${first.label.toLowerCase()}`;
  } else if (recorded) {
    lead = 'No factor added to the score';
  }
  // What is missing: the weights (a case scored before 0.2.0), or a factor itself.
  const unrecorded = recorded
    ? ''
    : inputs
      ? 'A factor was not recorded, so the parts cannot be drawn.'
      : storedFactors.length
        ? 'The weights in force were not recorded, so the parts cannot be drawn.'
        : 'The factors were not recorded.';
  const parts = recorded
    ? segments.map((s) => `${s.label.toLowerCase()} ${contributionText(s.contribution)}`).join(', ')
    : `${unrecorded.slice(0, 1).toLowerCase()}${unrecorded.slice(1, -1)}${
        storedFactors.length
          ? `; stored factors, 0 to 100: ${storedFactors.map((f) => `${f.label.toLowerCase()} ${contributionText(f.value)}`).join(', ')}`
          : ''
      }`;
  const ceilingWords = ceiling !== null ? ` Today's auto-close ceiling is ${trim(ceiling)}.` : '';
  const name =
    shown !== null
      ? `Risk ${shown} out of 100${band ? `, ${band}` : ''}: ${parts}.${ceilingWords}`
      : 'No risk score recorded.';
  return { score, shown, band, segments: recorded ? segments : [], recorded, stored: storedFactors, unrecorded, ceiling, lead, denominator, name };
}

/* ---------------------------------------------------------------- the SLA -- */

export interface SlaClockRow {
  key: 'response' | 'resolution';
  label: 'Response' | 'Resolution';
  target: number;
  elapsed: number;
  running: boolean;
  state: 'met' | 'running' | 'due_soon' | 'breached' | 'late' | 'not_due';
  /** "Met in 10m of 2h", "1h 53m left of 2h", "Overdue by 44h", "Late by 3h". */
  words: string;
  /** Elapsed over target (1 is the target; above 1 is the overrun). */
  fraction: number;
  /** This clock as the server's reading shape, for its explanation (`explainSla`). */
  wire?: SlaReadingWire;
}

export interface SlaInstrument {
  /** The header's phrase for the shown clock ("Response overdue by 44h", "SLA met"). */
  headline: string;
  state: SlaState;
  priority: string;
  clocks: SlaClockRow[];
  /** The whole reading. */
  name: string;
}

/** Minutes as "45m", "2h", "1h 30m", "3d", "1d 20h". */
export function durationWords(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m}m`;
  if (m < 48 * 60) {
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest ? `${h}h ${rest}m` : `${h}h`;
  }
  // Hours round to the nearest; 24 of them carry into a day ("3d", never "2d 24h").
  let d = Math.floor(m / 1440);
  let h = Math.round((m % 1440) / 60);
  if (h === 24) {
    d += 1;
    h = 0;
  }
  return h ? `${d}d ${h}h` : `${d}d`;
}

function epoch(iso: string | null | undefined): number | null {
  if (typeof iso !== 'string' || !iso.trim()) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/** One clock of the server's reading as a row, or null when it has no target. */
export function slaClockRow(key: 'response' | 'resolution', clock: SlaClockWire | null | undefined, now: number): SlaClockRow | null {
  if (!clock) return null;
  const target = finite(clock.target_minutes);
  if (target === null || target <= 0) return null;
  const running = clock.running === true;
  const start = epoch(clock.start_at);
  const recorded = finite(clock.elapsed_minutes);
  // A running clock is read to now; a stopped one keeps its recorded elapsed time.
  const elapsed = running && start !== null ? Math.max(0, (now - start) / 60_000) : (recorded ?? 0);
  const label = key === 'response' ? 'Response' : 'Resolution';
  const fraction = elapsed / target;
  let state: SlaClockRow['state'];
  let words: string;
  if (running && clock.due_at === null && String(clock.state || '').toLowerCase() !== 'breached') {
    state = 'not_due';
    words = 'Not due';
  } else if (running) {
    if (elapsed > target) {
      state = 'breached';
      words = `Overdue by ${overdueWords(elapsed - target)}`;
    } else {
      state = elapsed >= target * 0.8 ? 'due_soon' : 'running';
      words = `${durationWords(target - elapsed)} left of ${durationWords(target)}`;
    }
  } else if (elapsed > target) {
    state = 'late';
    words = `Late by ${overdueWords(elapsed - target)}`;
  } else {
    state = 'met';
    words = `Met in ${elapsed < 1 ? 'under 1m' : durationWords(elapsed)} of ${durationWords(target)}`;
  }
  return { key, label, target, elapsed, running, state, words, fraction };
}

/**
 * The SLA instrument from the server's reading (the triage read's `sla`): the header's
 * phrase for the shown clock as the headline, then one row per clock that has a target.
 * Null when there is no reading or no clock to draw.
 */
export function slaInstrument(reading: SlaReadingWire | null | undefined, now: number = Date.now()): SlaInstrument | null {
  if (!reading || typeof reading.state !== 'string') return null;
  const shown = serverSlaReading(reading, now);
  const clocks = reading.clocks ?? null;
  const rows: SlaClockRow[] = [];
  if (clocks) {
    for (const key of ['response', 'resolution'] as const) {
      const clock = clocks[key] ?? null;
      const row = slaClockRow(key, clock, now);
      if (!row || !clock) continue;
      // The clock in the reading's own shape, so its explanation states this clock.
      row.wire = {
        ...reading,
        clock: key,
        start_at: clock.start_at ?? reading.start_at,
        target_minutes: clock.target_minutes,
        due_at: clock.due_at,
        elapsed_minutes: clock.elapsed_minutes,
        running: clock.running,
        state: clock.state ?? reading.state,
        stop_source: clock.stop_source,
      };
      rows.push(row);
    }
  } else {
    const key = String(reading.clock).toLowerCase() === 'resolution' ? 'resolution' : 'response';
    const single = slaClockRow(key, {
      target_minutes: reading.target_minutes,
      start_at: reading.start_at,
      due_at: reading.due_at,
      stopped_at: null,
      stop_source: null,
      elapsed_minutes: reading.elapsed_minutes,
      running: reading.running ?? null,
      state: reading.state,
    }, now);
    if (single) rows.push({ ...single, wire: reading });
  }
  if (!shown && !rows.length) return null;
  const priority = (shown?.priority || reading.priority || '').trim().toUpperCase();
  const headline = shown?.text ?? rows[0]?.words ?? '';
  const state: SlaState = shown?.state ?? (rows.some((r) => r.state === 'breached' || r.state === 'late') ? 'breached' : 'running');
  const name = [
    `SLA${priority ? ` ${priority}` : ''}: ${headline}.`,
    ...rows.map((r) => `${r.label} clock: ${r.words}.`),
  ].join(' ');
  return { headline, state, priority, clocks: rows, name };
}

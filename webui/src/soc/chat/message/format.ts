/**
 * Transcript display helpers (chat revamp SPEC §8, §10.3).
 *
 * Pure functions shared by the run log, the meta row, the usage card and the thread
 * toolbar so every figure reads the same everywhere: compact token counts ("1.2k"),
 * short money ("$0.004"), turn durations ("6.2 s") and the honest "≈" / "simulated"
 * qualifiers. Nothing here renders, and nothing takes a string from a response except
 * already-normalised enums and numbers.
 */
import type { ChatStep, ChatStepStatus, TurnUsage } from '@/lib/types';
import { verdictLabel } from '@/soc/components/semantic-labels';
import { KIND_LABEL, caseStatusWord, kindLabel } from '../display';
import { isRecordKind, recordKindFilterWord } from '@/lib/record-kind';

/** "820", "1.2k", "12.4k", "184k", "1.3M" (lower-case k, as in SPEC §8). */
export function compactTokens(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '—';
  const n = Math.round(value);
  if (n < 1000) return String(n);
  const trim = (v: number) => v.toFixed(1).replace(/\.0$/, '');
  if (n < 100_000) return `${trim(n / 1000)}k`;
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  return `${trim(n / 1_000_000)}M`;
}

/**
 * Short spend: "$0", "<$0.001", "$0.004", "$0.03", "$1.20". The meter and the run log
 * deal in fractions of a cent, so three decimals below one cent and two above.
 */
export function formatCost(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '—';
  if (value === 0) return '$0';
  if (value < 0.001) return '<$0.001';
  if (value < 0.01) return `$${value.toFixed(3)}`;
  return `$${value.toFixed(2)}`;
}

/** "820 ms", "6.2 s", "2 min 4 s". */
export function formatDuration(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1).replace(/\.0$/, '')} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds - minutes * 60);
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
}

/** Tool calls in a step list (model steps are not lookups). */
export function lookupCount(steps: readonly Pick<ChatStep, 'kind'>[]): number {
  return steps.filter((step) => step.kind === 'tool').length;
}

/** "1 lookup" / "4 lookups". */
export function lookupsLabel(count: number): string {
  return `${count} ${count === 1 ? 'lookup' : 'lookups'}`;
}

/**
 * The turn's elapsed time from its steps: steps of one parallel group overlap, so a
 * group counts once (its slowest call); everything else ran in sequence. Falls back to
 * the model latency the usage recorded (a compatibility-mode turn has no steps).
 */
export function turnDurationMs(
  steps: readonly Pick<ChatStep, 'duration_ms' | 'group'>[],
  usage: Pick<TurnUsage, 'latency_ms'> | null | undefined,
): number | null {
  if (steps.length) {
    const groups = new Map<number, number>();
    let total = 0;
    for (const step of steps) {
      const ms = Number.isFinite(step.duration_ms) ? Math.max(0, step.duration_ms) : 0;
      if (typeof step.group === 'number') groups.set(step.group, Math.max(groups.get(step.group) ?? 0, ms));
      else total += ms;
    }
    for (const ms of groups.values()) total += ms;
    if (total > 0) return total;
  }
  const latency = usage?.latency_ms;
  return typeof latency === 'number' && latency > 0 ? latency : null;
}

/** "2.1k tokens · $0.004" with the honest qualifiers ("≈", "simulated"). */
export function usageSummary(
  usage: TurnUsage,
  { withCost = true, withSimulated = true }: { withCost?: boolean; withSimulated?: boolean } = {},
): string {
  const approx = usage.estimated ? '≈ ' : '';
  const parts = [`${approx}${compactTokens(usage.total_tokens)} tokens`];
  if (withCost) parts.push(`${approx}${formatCost(usage.cost)}`);
  if (withSimulated && usage.simulated) parts.push('simulated');
  return parts.join(' · ');
}

/** Input tokens as users understand them: uncached + cache read + cache write (SPEC §3.4). */
export function inputTokens(usage: TurnUsage): number {
  return usage.input_tokens + usage.cache_read_tokens + usage.cache_write_tokens;
}

export type RunStepStatus = 'running' | ChatStepStatus;

/** The visible status word of a run-log row (status is never colour alone). */
export const STEP_STATUS_LABEL: Record<RunStepStatus, string> = {
  running: 'Running',
  ok: 'Done',
  error: 'Failed',
  timeout: 'Timed out',
  denied: 'Denied',
  skipped: 'Skipped',
  cancelled: 'Stopped',
};

/** Basis wording for a row without an explicit coverage line. */
export const BASIS_LABEL: Record<NonNullable<ChatStep['basis']>, string> = {
  exact: 'exact',
  newest_n: 'newest results',
  sample: 'sample',
  cached: 'cached',
};

/**
 * Display names for the engine's chip keys that a generic "snake_case → Sentence"
 * reading gets wrong (acronyms, ids, the time window, sort fields).
 */
const PARAM_KEY_LABELS: Record<string, string> = {
  ip: 'IP',
  ids: 'IDs',
  case_id: 'Case',
  campaign_id: 'Campaign',
  rule_id: 'Rule',
  source_id: 'Source',
  all_sources: 'All sources',
  time_from: 'From',
  time_to: 'To',
  window_hours: 'Window',
  sort_field: 'Sorted by',
  sort_order: 'Order',
  severity_gte: 'Severity at least',
  top_k: 'Top',
  top_n: 'Top',
  size: 'Limit',
  compare_previous: 'Compare with previous',
  // Round 20 (CHATUI D18): a lookup filtered by kind reads "Records Alerts".
  record_kind: 'Records',
  // Review of the Round 20 integration (DEMO-2): a case lookup filtered by origin.
  origin: 'Opened from',
};

/** A case origin filter's value in the case card's words (`chat_tools/common.py` ORIGIN_WORDS). */
const ORIGIN_WORDS: Record<string, string> = {
  alert: 'Alerts',
  event: 'Event logs',
  mixed: 'Alerts and event logs',
  unknown: 'Not known',
};

/** "query" → "Query", "group_by" → "Group by", "ip" → "IP" (keys are engine-whitelisted). */
export function paramKeyLabel(key: string): string {
  const known = PARAM_KEY_LABELS[key];
  if (known) return known;
  const spaced = key.replace(/[_-]+/g, ' ').trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : key;
}

const UNIT_WORDS: Record<string, [string, string]> = {
  m: ['minute', 'minutes'],
  h: ['hour', 'hours'],
  d: ['day', 'days'],
  w: ['week', 'weeks'],
  M: ['month', 'months'],
  y: ['year', 'years'],
};

/** "now-7d" → "last 7 days", "now" → "now"; anything else unchanged. */
export function relativeTimeLabel(value: string): string {
  const text = value.trim();
  if (text === 'now') return 'now';
  const match = /^now-(\d{1,5})([mhdwMy])$/.exec(text);
  if (!match) return value;
  const n = Number(match[1]);
  const [one, many] = UNIT_WORDS[match[2]];
  return n === 1 ? `last ${one}` : `last ${n.toLocaleString()} ${many}`;
}

/** 24 → "last 24 hours", 168 → "last 7 days". */
function windowHoursLabel(hours: number): string {
  if (hours > 0 && hours % 24 === 0 && hours >= 48) return `last ${(hours / 24).toLocaleString()} days`;
  return hours === 1 ? 'last hour' : `last ${hours.toLocaleString()} hours`;
}

const SORT_FIELD_LABELS: Record<string, string> = {
  created_at: 'creation time',
  updated_at: 'last update',
  risk_score: 'risk score',
};

/** Round 12 calendar window tokens (SPEC D7) as words. */
const WINDOW_TOKEN_LABELS: Record<string, string> = {
  all: 'all time',
  today: 'today',
  yesterday: 'yesterday',
  this_week: 'this week',
  last_week: 'last week',
  this_month: 'this month',
  last_month: 'last month',
  this_quarter: 'this quarter',
  last_quarter: 'last quarter',
  ytd: 'year to date',
  this_year: 'this year',
  last_year: 'last year',
};

/** "this_week" → "this week", "now-90d" → "last 90 days", "all" → "all time"; else unchanged. */
export function windowLabel(value: string): string {
  const text = value.trim();
  return WINDOW_TOKEN_LABELS[text.toLowerCase()] ?? relativeTimeLabel(text);
}

/** Enum-valued chips ("FALSE_POSITIVE", "NEEDS_HUMAN") read as words. */
const ENUM_KEYS = new Set(['verdict', 'status', 'status_group', 'disposition', 'decided_by', 'closed_by']);
/** Chips whose value is a kind or a language ("ip", "esql"), read through the shared words. */
const KIND_KEYS = new Set(['kind', 'entity_kind', 'language', 'lang']);
const ENUM_VALUE = /^[A-Za-z]+(?:_[A-Za-z]+)*$/;

/** "FALSE_POSITIVE" → "False positive" (sentence case, the badges' style). */
function enumWords(value: string): string {
  const words = value.replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * A chip value as text (booleans and nulls read as words, never as blanks). With its
 * `key`, the time window, relative times and sort fields read as words ("last 7 days",
 * "this week", "creation time") instead of query syntax ("now-7d", "this_week",
 * "created_at"), verdicts and statuses read as the badges word them ("True positive",
 * "Escalated"), and kinds as the console names them ("IP"; Round 13, SPEC-chat T14).
 */
export function paramValue(value: string | number | boolean | null, key?: string): string {
  if (value === null) return 'none';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'number') return key === 'window_hours' ? windowHoursLabel(value) : value.toLocaleString();
  if (key === 'window') return windowLabel(value);
  if (key && ENUM_KEYS.has(key) && ENUM_VALUE.test(value)) {
    if (key === 'verdict') return verdictLabel(value.toLowerCase());
    if (key === 'status' || key === 'status_group') return caseStatusWord(value) ?? enumWords(value);
    return enumWords(value);
  }
  // A known kind in the console's words ("IP"), any other in sentence case ("Posture").
  if (key && KIND_KEYS.has(key) && ENUM_VALUE.test(value)) {
    return Object.prototype.hasOwnProperty.call(KIND_LABEL, value.toLowerCase()) ? kindLabel(value) : enumWords(value);
  }
  if (key === 'record_kind') {
    // The tool's stored filter value in LOGS's filter word ("Alerts", "Events", "Undeclared",
    // "All kinds" for `any`); anything else as sent.
    return isRecordKind(value) || value === 'any' ? recordKindFilterWord(value) : value;
  }
  if (key === 'origin') return ORIGIN_WORDS[value] ?? value;
  // A count grouped by kind reads "Group by record kind", never the field name.
  if (key === 'group_by') return value.replace(/\brecord_kind\b/g, 'record kind');
  if (key === 'time_from' || key === 'time_to') return relativeTimeLabel(value);
  if (key === 'sort_field') return SORT_FIELD_LABELS[value] ?? value.replace(/_/g, ' ');
  if (key === 'sort_order') return value === 'asc' ? 'oldest first' : value === 'desc' ? 'newest first' : value;
  return value;
}

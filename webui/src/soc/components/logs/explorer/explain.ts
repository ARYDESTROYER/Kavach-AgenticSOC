/**
 * Round 19 (EVT SPEC 5.14): the explanations behind every figure of the Logs explorer, in
 * the Round 16 Explain contract. Pure builders over the server's figures: the Explain kit
 * renders them and computes nothing else. Source names and field names are plain text
 * (#9). Package-local, like `runbooks/trial/explain.ts`.
 */
import type { Explanation, ExplanationInput } from '@/lib/explain/types';
import type { LogExploreSourceStatus, LogFieldStat, LogHistogramSplit, LogQueryParse, LogTotal } from '@/lib/types-logs';

const n = (value: number) => Math.max(0, Math.round(value)).toLocaleString('en-US');

/** "4,812" or "10,000+" for a floor. */
export function totalText(total: LogTotal | null | undefined): string {
  const count = total?.count ?? 0;
  return total?.relation === 'gte' ? `${n(count)}+` : n(count);
}

/** "event" for exactly one, else "events" (a floor of one reads "at least 1 event"). */
export function eventWord(count: number): string {
  return Math.round(count) === 1 ? 'event' : 'events';
}

/**
 * The noun the page counts in (Round 20 review N2): "records" under the chart's Kind split,
 * where the legend splits the count into Alerts, Events and Undeclared (R20-D4: an alert or an
 * undeclared record is never called an event); "alerts" when the query that ran keeps only
 * alerts (`alertsOnlyQuery`, the query an alerts answer's Open in Logs opens, ruling INT-R11);
 * else the Logs page's "events".
 */
export type CountNoun = 'records' | 'events' | 'alerts';

/**
 * Whether a parsed query keeps only alerts: one top-level `@role:"alerts"` term, not negated,
 * with no top-level OR (the server's conjuncts; the value read as the server reads it, trimmed
 * and in any case). A role inside a group or a list is not read here, so the page keeps
 * "events" for it.
 */
export function alertsOnlyQuery(parse: Pick<LogQueryParse, 'top_or' | 'conjuncts'> | null | undefined): boolean {
  if (!parse || parse.top_or) return false;
  return (parse.conjuncts ?? []).some(
    (c) => !c.negated && c.field === '@role' && typeof c.value === 'string' && c.value.trim().toLowerCase() === 'alerts',
  );
}

export function chartNoun(split: LogHistogramSplit, parse?: Pick<LogQueryParse, 'top_or' | 'conjuncts'> | null): CountNoun {
  if (split === 'role') return 'records';
  return alertsOnlyQuery(parse) ? 'alerts' : 'events';
}

/** The noun's capitalised plural for a title: "Records", "Alerts" or "Events". */
export function nounTitle(noun: CountNoun): string {
  return noun === 'records' ? 'Records' : noun === 'alerts' ? 'Alerts' : 'Events';
}

/** "record" or "records", "alert" or "alerts" (or the event words) for a count. */
export function countWord(count: number, noun: CountNoun = 'events'): string {
  if (noun === 'events') return eventWord(count);
  const one = noun === 'alerts' ? 'alert' : 'record';
  return Math.round(count) === 1 ? one : `${one}s`;
}

/** "1 event", "4,812 events" or "At least 10,000 events" (or records, or alerts: `chartNoun`). */
export function eventsText(total: LogTotal | null | undefined, noun: CountNoun = 'events'): string {
  const count = total?.count ?? 0;
  const word = countWord(count, noun);
  return total?.relation === 'gte' ? `At least ${n(count)} ${word}` : `${n(count)} ${word}`;
}

/** "exact" or "at least". */
export function exactWords(total: LogTotal | null | undefined): string {
  return total?.relation === 'gte' ? 'at least' : 'exact';
}

/** Half up to a whole percent; below 1 reads "under 1%". */
export function percentText(part: number, whole: number): string {
  if (!whole || part <= 0) return '0%';
  const value = (part / whole) * 100;
  if (value < 1) return 'under 1%';
  return `${Math.floor(value + 0.5)}%`;
}

function sourceName(s: LogExploreSourceStatus): string {
  return (s.source_name || s.source_id).slice(0, 120);
}

/** Why a source's count is a floor, in words. */
function floorReason(s: LogExploreSourceStatus): string | null {
  if (s.left_out_after) return `left out after row ${n(s.left_out_after)}`;
  if (s.error === 'timeout') return 'did not finish in time';
  if (s.mode === 'ring' && s.total?.relation === 'gte') return 'holds only its newest 500 events in memory';
  if (s.total?.relation === 'gte') return (s.total.count ?? 0) >= 10_000 ? 'stopped counting at 10,000' : 'did not finish in time';
  return null;
}

/** The total of a search: the sources' counts added up. */
export function explainTotal(
  total: LogTotal | null | undefined,
  sources: readonly LogExploreSourceStatus[],
  windowWords: string,
  noun: CountNoun = 'events',
): Explanation {
  const counted = sources.filter((s) => !s.skipped && s.total);
  const inputs: ExplanationInput[] = counted.map((s) => ({
    key: s.source_id,
    label: sourceName(s),
    value: `${n(s.total?.count ?? 0)} (${exactWords(s.total)})`,
    source: s.mode === 'ring' ? 'Held in memory' : 'Counted by the source',
  }));
  const floors = counted.map((s) => [s, floorReason(s)] as const).filter(([, why]) => why);
  const count = total?.count ?? 0;
  return {
    metric: 'logs_total',
    title: `Total ${noun}`,
    value: count,
    display: `${totalText(total)} ${countWord(count, noun)}`,
    summary: `${n(count)} ${countWord(count, noun)} ${count === 1 ? 'matches' : 'match'} this query in ${windowWords}, counted by each source and added up.`,
    formula: `sum over sources of the ${noun} each one counted`,
    inputs,
    steps: inputs.length
      ? [{ label: 'Added up', expression: counted.map((s) => n(s.total?.count ?? 0)).join(' + '), result: n(count) }]
      : [],
    provenance: 'server_computed',
    caveats: floors.map(([s, why]) => `${sourceName(s)} is at least: it ${why}.`),
  };
}

/** One source's count on its chip. */
export function explainSourceTotal(s: LogExploreSourceStatus): Explanation {
  const count = s.total?.count ?? 0;
  const why = floorReason(s);
  return {
    metric: 'logs_source_total',
    title: sourceName(s),
    value: count,
    display: totalText(s.total),
    summary: `${sourceName(s)}: ${n(count)} ${eventWord(count)} ${count === 1 ? 'matches' : 'match'} (${exactWords(s.total)}). ${n(s.returned ?? 0)} of ${count === 1 ? 'it is' : 'them are'} in the rows shown.`,
    formula: 'the events the source counted for this query and window',
    inputs: [
      { key: 'count', label: 'Matching events', value: n(count), source: s.mode === 'ring' ? 'Held in memory' : 'Counted by the source' },
      { key: 'returned', label: 'In the rows shown', value: n(s.returned ?? 0), source: 'This page' },
    ],
    steps: [],
    provenance: 'server_computed',
    caveats: why ? [`At least: the source ${why}.`] : [],
  };
}

/** The position line: "Rows 1 to 200 of 4,812". */
export function explainPosition(first: number, last: number, total: LogTotal | null | undefined, sort: 'desc' | 'asc'): Explanation {
  const words = sort === 'desc' ? 'newest' : 'oldest';
  return {
    metric: 'logs_position',
    title: 'Rows shown',
    value: last,
    display: `Rows ${n(first)} to ${n(last)} of ${totalText(total)}`,
    summary: `Rows ${n(first)} to ${n(last)} of ${totalText(total)}: the ${words} events of every source merged by time.`,
    formula: 'each source pages by time; the rows are merged by time, then source, index and id',
    inputs: [],
    steps: [],
    provenance: 'server_computed',
    caveats: ['Paging stops at 2,000 rows. Narrow the time range or the query to reach the rest.'],
  };
}

/**
 * The volume chart. `noun` is "records" under the Kind split (whose kinds include events),
 * "alerts" when the query keeps only alerts, else the Logs page's "events".
 */
export function explainChart(
  intervalWords: string,
  splitWords: string,
  total: LogTotal | null | undefined,
  noun: CountNoun = 'events',
): Explanation {
  const count = total?.count ?? 0;
  const word = countWord(count, noun);
  return {
    metric: 'logs_chart',
    title: `${nounTitle(noun)} over time`,
    value: count,
    display: `${totalText(total)} ${word}`,
    summary: `Each bar counts the matching ${noun} in one ${intervalWords} interval, split by ${splitWords}. The bars add up to ${totalText(total)}.`,
    formula: 'the smallest interval that gives at most 120 bars',
    inputs: [{ key: 'interval', label: 'Interval', value: intervalWords, source: 'Chosen for the window' }],
    steps: [],
    provenance: 'server_computed',
    caveats: total?.relation === 'gte' ? ['A source did not finish counting, so the bars are at least these counts.'] : [],
  };
}

/** A field's presence: "{present} of {total} events have {field}." */
export function explainPresence(stat: LogFieldStat, total: LogTotal | null | undefined): Explanation {
  const present = stat.present ?? 0;
  const whole = total?.count ?? 0;
  return {
    metric: 'logs_field_presence',
    title: stat.path,
    value: present,
    display: percentText(present, whole),
    summary: `${n(present)} of ${n(whole)} ${eventWord(whole)} ${present === 1 ? 'has' : 'have'} ${stat.path}.`,
    formula: 'present / total x 100',
    inputs: [
      { key: 'present', label: 'Events with the field', value: n(present), source: 'Counted by the sources' },
      { key: 'total', label: 'Matching events', value: n(whole), source: 'Counted by the sources' },
    ],
    steps: [{ label: 'Share', expression: `${n(present)} / ${n(whole)} x 100`, result: percentText(present, whole) }],
    rounding: 'half up to a whole percent; below 1 reads under 1%',
    provenance: 'server_computed',
    caveats: stat.basis === 'ring' ? ['Sources held in memory count only the events they hold.'] : [],
  };
}

/** One top value: "{count} of {present} events with {field} hold {value}." */
export function explainTopValue(stat: LogFieldStat, value: string, count: number): Explanation {
  const present = stat.present ?? 0;
  const sampled = stat.basis === 'sample';
  return {
    metric: 'logs_field_top_value',
    title: `${stat.path}: ${value}`.slice(0, 200),
    value: count,
    display: percentText(count, present),
    summary: sampled
      ? `Estimated from a random sample of about ${n(stat.sample_size ?? 0)} events.`
      : `${n(count)} of ${n(present)} events with ${stat.path} hold ${value}.`,
    formula: 'count / present x 100',
    inputs: [
      { key: 'count', label: 'Events with this value', value: n(count), source: sampled ? 'A random sample' : 'Counted by the sources' },
      { key: 'present', label: 'Events with the field', value: n(present), source: 'Counted by the sources' },
    ],
    steps: [{ label: 'Share', expression: `${n(count)} / ${n(present)} x 100`, result: percentText(count, present) }],
    rounding: 'half up to a whole percent; below 1 reads under 1%',
    provenance: 'server_computed',
    caveats: stat.basis === 'partial' ? ['A source did not finish in time, so these counts are part of the data.'] : [],
  };
}

/** Distinct values: "About {n} different values." */
export function explainDistinct(stat: LogFieldStat): Explanation {
  const count = stat.distinct ?? 0;
  return {
    metric: 'logs_field_distinct',
    title: `${stat.path}: different values`,
    value: count,
    display: n(count),
    summary: `About ${n(count)} different values.`,
    formula: 'an estimate; exact below about 3,000 values',
    inputs: [],
    steps: [],
    provenance: 'server_computed',
    caveats: ['Across several sources the counts are added up, so a value two sources share counts twice.'],
  };
}

/** Live's rate: "{n} new events in the last {s} seconds." */
export function explainLiveRate(count: number, seconds: number, rate: string): Explanation {
  return {
    metric: 'logs_live_rate',
    title: 'Live rate',
    value: rate,
    display: `about ${rate} events a second`,
    summary: `${n(count)} new ${eventWord(count)} in the last ${n(seconds)} seconds.`,
    formula: 'new events / seconds, to two significant figures',
    inputs: [
      { key: 'count', label: 'New events', value: n(count), source: 'Live' },
      { key: 'seconds', label: 'Seconds', value: n(seconds), source: 'Live' },
    ],
    steps: [{ label: 'Rate', expression: `${n(count)} / ${n(seconds)}`, result: rate }],
    rounding: 'two significant figures',
    provenance: 'server_computed',
    caveats: ['Live shows the newest 200 events of each refresh and marks any gap.'],
  };
}

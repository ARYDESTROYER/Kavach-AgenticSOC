/**
 * One value formatter for every answer block (BLOCKS.md §6 `formatValue`).
 *
 * Units are an ENUM on the block, so the formatter never guesses a scale: `percent` is
 * 0..100 and `ratio` is 0..1, explicitly. That is why this module does not use
 * `lib/format.ts` `fmtPercent`, which reads any value ≤ 1 as a fraction and would print
 * a genuine "1%" as "100%".
 *
 * `null` is "not measured" (G3): it prints as an em dash and is never coerced to 0.
 * Time labels are UTC and deterministic (no locale time zone), so a restored transcript
 * reads the same on every machine.
 */
import { fmtMoney, fmtTokens } from '@/lib/format';

import type { TimeBucket, ValueUnit } from './schema';
import { parseTimestamp } from './schema';

export const DASH = '—';

const DURATION_MS: Partial<Record<ValueUnit, number>> = {
  ms: 1,
  seconds: 1_000,
  minutes: 60_000,
  hours: 3_600_000,
};

function num(value: number, maxFraction: number): string {
  try {
    return value.toLocaleString('en-US', { maximumFractionDigits: maxFraction });
  } catch {
    return String(value);
  }
}

/** A percentage on the 0..100 scale: "<1%" for a positive sliver, one decimal under 10. */
function pct(value: number): string {
  if (value > 0 && value < 1) return '<1%';
  return `${num(value, Math.abs(value) < 10 ? 1 : 0)}%`;
}

/** Humanise a duration given in milliseconds. */
export function formatDurationMs(ms: number): string {
  const abs = Math.abs(ms);
  if (abs < 1_000) return `${num(ms, 0)} ms`;
  if (abs < 60_000) return `${num(ms / 1_000, 1)} s`;
  if (abs < 3_600_000) return `${num(ms / 60_000, 1)} min`;
  if (abs < 172_800_000) return `${num(ms / 3_600_000, 1)} h`;
  return `${num(ms / 86_400_000, 1)} d`;
}

const ZERO_DURATION: Record<'ms' | 'seconds' | 'minutes' | 'hours', string> = {
  ms: '0 ms',
  seconds: '0 s',
  minutes: '0 min',
  hours: '0 h',
};

/**
 * A duration in its block's unit (browser-QA D8). Zero reads in that unit ("0 min",
 * never "0 ms" for a minutes median, so it matches the prose), and a positive sliver
 * under one second of a minutes or hours value reads "< 1 min" rather than a
 * millisecond figure the measurement never had. Everything else is humanised.
 */
function formatDuration(value: number, unit: 'ms' | 'seconds' | 'minutes' | 'hours'): string {
  if (value === 0) return ZERO_DURATION[unit];
  const ms = value * (DURATION_MS[unit] ?? 1);
  if ((unit === 'minutes' || unit === 'hours') && Math.abs(ms) < 1_000) return '< 1 min';
  return formatDurationMs(ms);
}

function bytes(value: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let v = value;
  let i = 0;
  while (Math.abs(v) >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${num(v, i === 0 ? 0 : 1)} ${units[i]}`;
}

/** Format one value in its unit; `null`/non-finite → em dash (G3). */
export function formatValue(value: number | null | undefined, unit: ValueUnit): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DASH;
  switch (unit) {
    case 'count':
      return num(value, 2);
    case 'percent':
      return pct(value);
    case 'ratio':
      return pct(value * 100);
    case 'score':
      return `${num(value, 0)}/100`;
    case 'ms':
    case 'seconds':
    case 'minutes':
    case 'hours':
      return formatDuration(value, unit);
    case 'usd':
      return fmtMoney(value, 'USD');
    case 'tokens':
      return fmtTokens(value);
    case 'bytes':
      return bytes(value);
    default:
      return num(value, 2);
  }
}

/**
 * The MAGNITUDE of a change in `unit` (the caller adds the sign). A change in a rate is
 * in percentage POINTS ("18% → 21%" moved 3 pp, not 3%), and a change in a 0–100 score is
 * a plain number of points ("+5", not "+5/100"); every other unit reads as itself.
 */
export function formatDelta(value: number | null | undefined, unit: ValueUnit): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DASH;
  switch (unit) {
    case 'percent':
      return `${num(value, Math.abs(value) < 10 ? 1 : 0)} pp`;
    case 'ratio':
      return `${num(value * 100, Math.abs(value * 100) < 10 ? 1 : 0)} pp`;
    case 'score':
      return num(value, 0);
    default:
      return formatValue(value, unit);
  }
}

/** The minus sign (U+2212) the console's deltas use. */
export const MINUS = '−';

export interface ChangeParts {
  /** `current − baseline`, or null when either is not measured. */
  delta: number | null;
  /** The signed change in the unit's own terms ("+96", "−2.1 pp"), "0" for none, "—" unmeasured. */
  abs: string;
  /** The change in percent of the baseline ("+8.3%", "0%"), "new" for a zero baseline, "—" unmeasured. */
  pct: string;
  /** The baseline was zero and the current value is not (never ∞ or NaN, SPEC §3.4). */
  isNew: boolean;
}

/**
 * Python's `round(x, digits)`, exactly: the EXACT binary value of `x` rounded to `digits`
 * decimals, an exact tie going to the even digit (`round(1.25, 1)` is 1.2, where
 * `toFixed` and "round half up" give 1.3). The server computes every comparison figure
 * this way (`blocks.compare_values`), so the client's own figure for the same change
 * reads the same as the server's tiles and delta table.
 *
 * A tie is only possible where the scaled value is exactly representable: `x` is an odd
 * multiple of 2^-(digits+1). Every other value is correctly rounded by `toFixed`, which
 * works on the exact binary value too.
 */
export function roundHalfEven(x: number, digits: number): number {
  if (!Number.isFinite(x) || Math.abs(x) >= 1e21) return x;
  const scaled = x * 2 ** (digits + 1);
  if (Number.isInteger(scaled) && Math.abs(scaled) % 2 === 1) {
    const p = 10 ** digits;
    const k = Math.floor(Math.abs(x) * p);
    return (Math.sign(x) * (k % 2 === 0 ? k : k + 1)) / p;
  }
  return Number(x.toFixed(digits));
}

/**
 * The change from `baseline` to `current`, by the backend `compare_values` rule to the
 * last digit (`round(cur − base, 6)`, then `round(delta / |base| × 100, 1)`, both
 * half-even — {@link roundHalfEven}): a rate changes by percentage POINTS, the relative
 * change is one decimal of the baseline, and a zero baseline with a non-zero current
 * value is "new" — never infinity or NaN.
 */
export function changeParts(current: number | null | undefined, baseline: number | null | undefined, unit: ValueUnit): ChangeParts {
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (!ok(current) || !ok(baseline)) return { delta: null, abs: DASH, pct: DASH, isNew: false };
  const delta = roundHalfEven(current - baseline, 6);
  const sign = delta > 0 ? '+' : delta < 0 ? MINUS : '';
  const abs = delta === 0 ? '0' : `${sign}${formatDelta(Math.abs(delta), unit)}`;
  if (baseline === 0) {
    return current === 0 ? { delta, abs, pct: '0%', isNew: false } : { delta, abs, pct: 'new', isNew: true };
  }
  const pct = roundHalfEven((delta / Math.abs(baseline)) * 100, 1);
  return { delta, abs, pct: pct === 0 ? '0%' : `${pct > 0 ? '+' : MINUS}${Math.abs(pct).toFixed(1)}%`, isNew: false };
}

/** Compact axis-tick text (no unit noise on counts; "1.2k" past four digits). */
export function formatTick(value: number, unit: ValueUnit): string {
  if (unit === 'count' || unit === 'tokens') {
    const abs = Math.abs(value);
    if (abs >= 1_000_000) return `${num(value / 1_000_000, 1)}M`;
    if (abs >= 10_000) return `${num(value / 1_000, 0)}k`;
    if (abs >= 1_000) return `${num(value / 1_000, 1)}k`;
    return num(value, 2);
  }
  if (unit === 'score') return num(value, 0);
  return formatValue(value, unit);
}

/** The unit spelled out for screen readers ("percent", "milliseconds"); empty for counts. */
export function unitWord(unit: ValueUnit): string {
  switch (unit) {
    case 'percent':
    case 'ratio':
      return 'percent';
    case 'score':
      return 'score out of 100';
    case 'ms':
    case 'seconds':
    case 'minutes':
    case 'hours':
      return 'duration';
    case 'usd':
      return 'US dollars';
    case 'tokens':
      return 'tokens';
    case 'bytes':
      return 'bytes';
    default:
      return '';
  }
}

/** A short unit label for captions and axis titles ("count", "%", "USD"). */
export function unitLabel(unit: ValueUnit): string {
  switch (unit) {
    case 'percent':
    case 'ratio':
      return '%';
    case 'score':
      return 'score (0–100)';
    case 'usd':
      return 'USD';
    default:
      return unit;
  }
}

/* -------------------------------------------------------------------------- */
/* UTC time.                                                                   */
/* -------------------------------------------------------------------------- */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Epoch ms of a shared-grammar timestamp, else null. */
export function instantOf(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = parseTimestamp(value);
  return Number.isNaN(ms) ? null : ms;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function utcDay(ms: number): string {
  const d = new Date(ms);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function utcHm(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** "2026-10-08 14:05 UTC"; a date-only value stays a date; unparseable text is shown as is. */
export function formatUtc(value: string | null | undefined): string {
  if (!value) return DASH;
  const ms = instantOf(value);
  if (ms === null) return value;
  const d = new Date(ms);
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  if (value.length <= 10) return date;
  return `${date} ${utcHm(ms)} UTC`;
}

/**
 * How a table's time column prints its cells (Round 20 CHATUI review X2): the day and
 * month, then the time, with the zone named once in the column header ("Time (UTC)").
 * Seconds show when any cell carries them (log records ordered within a minute); the year
 * shows when any cell falls outside the current UTC year. `null` when a cell is a
 * date-only value or does not parse: the column then keeps `formatUtc`.
 */
export interface CompactTimeStyle {
  seconds: boolean;
  year: boolean;
}

export function compactTimeStyle(values: ReadonlyArray<unknown>, nowMs: number = Date.now()): CompactTimeStyle | null {
  const year = new Date(nowMs).getUTCFullYear();
  let seconds = false;
  let otherYear = false;
  let any = false;
  for (const value of values) {
    if (value === null || value === '' || value === undefined) continue;
    if (typeof value !== 'string' || value.length <= 10) return null;
    const ms = instantOf(value);
    if (ms === null) return null;
    any = true;
    const d = new Date(ms);
    if (d.getUTCSeconds() !== 0) seconds = true;
    if (d.getUTCFullYear() !== year) otherYear = true;
  }
  return any ? { seconds, year: otherYear } : null;
}

/** "15 Dec 05:25:41" (or "15 Dec 2025 05:25"), in UTC, per {@link compactTimeStyle}. */
export function formatUtcCompact(value: string, style: CompactTimeStyle): string {
  const ms = instantOf(value);
  if (ms === null) return value;
  const d = new Date(ms);
  const day = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${style.year ? ` ${d.getUTCFullYear()}` : ''}`;
  return `${day} ${utcHm(ms)}${style.seconds ? `:${pad(d.getUTCSeconds())}` : ''}`;
}

/** The UTC calendar day of a timestamp ("2026-10-08"), for timeline day dividers. */
export function utcDateKey(value: string): string {
  const ms = instantOf(value);
  if (ms === null) return value;
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

const BUCKET_MS: Record<TimeBucket, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '6h': 21_600_000,
  '1d': 86_400_000,
  '1w': 604_800_000,
  // Calendar buckets (Round 12): nominal widths only; their real boundaries and labels
  // come from the block's `x.labels` / `x.tz` (calendar months, quarters and years).
  '1M': 2_592_000_000,
  '1q': 7_776_000_000,
  '1y': 31_536_000_000,
};

export function bucketMs(bucket: TimeBucket | undefined): number | null {
  return bucket ? BUCKET_MS[bucket] : null;
}

/** A short axis label for a time bucket: the clock under a day, the day otherwise. */
export function shortTimeLabel(value: string, bucket: TimeBucket | undefined): string {
  const ms = instantOf(value);
  if (ms === null) return value;
  const size = bucketMs(bucket);
  if (value.length <= 10 || (size !== null && size >= 86_400_000)) return utcDay(ms);
  return utcHm(ms);
}

/**
 * The full UTC range of one bucket, e.g. "Oct 5, 14:00–15:00 UTC" (the same grammar as
 * the Overview's close-attribution chart). Without a bucket size it is the instant.
 */
export function bucketRangeLabel(value: string, bucket: TimeBucket | undefined): string {
  const s = instantOf(value);
  if (s === null) return value;
  if (value.length <= 10 && (bucket === undefined || bucket === '1d')) return utcDay(s);
  const size = bucketMs(bucket);
  if (size === null) return `${utcDay(s)}, ${utcHm(s)} UTC`;
  const e = s + size;
  if (size >= 86_400_000) {
    return size === 86_400_000 ? utcDay(s) : `${utcDay(s)} – ${utcDay(e - 1)}`;
  }
  if (utcDay(s) === utcDay(e - 1)) {
    const endHm = e % 86_400_000 === 0 ? '24:00' : utcHm(e);
    return `${utcDay(s)}, ${utcHm(s)}–${endHm} UTC`;
  }
  return `${utcDay(s)}, ${utcHm(s)} – ${utcDay(e)}, ${utcHm(e)} UTC`;
}

/** The human label of an x position: a bucket range on a time axis, the category otherwise. */
export function xLabelFull(value: string, kind: 'category' | 'time', bucket: TimeBucket | undefined): string {
  return kind === 'time' ? bucketRangeLabel(value, bucket) : value;
}

/* -------------------------------------------------------------------------- */
/* Calendar axes (Round 12 P0-5): server labels in the operator time zone.     */
/* -------------------------------------------------------------------------- */
/** The x axis fields the label helpers read (a `ChartBlock['x']`). */
export interface AxisLike {
  kind: 'category' | 'time';
  values: readonly string[];
  bucket?: TimeBucket;
  labels?: readonly string[];
  tz?: string;
}

/** The time zone a time axis is read in: its calendar zone, else UTC. */
export function axisZone(x: Pick<AxisLike, 'kind' | 'tz'>): string {
  return x.kind === 'time' && x.tz ? x.tz : 'UTC';
}

/** Does this axis carry calendar labels (a time axis cut in calendar periods)? */
export function hasCalendarLabels(x: AxisLike): boolean {
  return x.kind === 'time' && Array.isArray(x.labels) && x.labels.some(Boolean);
}

/**
 * The full label of x position `i` (the tooltip heading, the keyboard reading, the data
 * table and every export): the server's calendar label ("Mar 2026", "Jul 2026 (from 12
 * Jul)") when it sent one, a week also naming the day it starts ("Week of Mar 30 (W14
 * 2026)", see {@link weekFullLabel}), else the UTC bucket range on a time axis, else the
 * category. Never the in-progress marker (callers add it).
 */
export function xPositionLabel(x: AxisLike, i: number): string {
  const label = x.kind === 'time' ? x.labels?.[i] : undefined;
  if (label) return x.bucket === '1w' ? weekFullLabel(label) ?? label : label;
  return xLabelFull(x.values[i] ?? '', x.kind, x.bucket);
}

const YEAR_SPLIT = /^(.*\S)\s(\d{4})$/;

/**
 * The span from x position `a` to `b` in words, short enough for a narrow row: on a
 * time axis a year both ends share is said once ("23 Sep – 7 Oct 2026", "Jul – Oct
 * 2026"); weeks read by the days they start, then their ISO weeks ("Weeks of Mar 30 –
 * Apr 20 (W14 – W17 2026)"); different years, clock times, cut-edge notes and labels
 * that are ranges themselves read in full ("Dec 2025 – Feb 2026"). Categories always
 * read in full: a trailing number there is a name, not a year.
 */
export function xRangeLabel(x: AxisLike, a: number, b: number): string {
  const first = xPositionLabel(x, a);
  const last = xPositionLabel(x, b);
  if (a === b || first === last) return first;
  const weeks = x.kind === 'time' && x.bucket === '1w' ? weekRangeLabel(x.labels?.[a], x.labels?.[b]) : null;
  if (weeks) return weeks;
  if (x.kind === 'time') {
    const p = YEAR_SPLIT.exec(first);
    const q = YEAR_SPLIT.exec(last);
    // "16 Sep 2026 – 22 Sep 2026" is itself a range: its inner year stays where it is.
    const plain = (stem: string) => !stem.includes('–') && !/\d{4}/.test(stem);
    if (p && q && p[2] === q[2] && plain(p[1]) && plain(q[1])) return `${p[1]} – ${q[1]} ${p[2]}`;
  }
  return `${first} – ${last}`;
}

const CLOCK_TAIL = /(\d{2}:\d{2})$/;
/** Every trailing note of a label ("(from 12 Jul)"; "W45 2026 (from 2 Nov) (to 4 Nov)", a week cut at both ends). */
const NOTES_TAIL = /(?:\s*\([^()]*\))+$/;
/** A server day label ("10 Oct 2026", the backend `period_label` grammar). */
const DAY_LABEL = /^(\d{1,2}) ([A-Z][a-z]{2}) \d{4}$/;
/** A server ISO week label ("W41 2026"). */
const WEEK_LABEL = /^W(\d{1,2}) (\d{4})$/;
/** A label that names a span by its two ends ("Aug 7 to Sep 5", a 30-day bucket). */
const SPAN_LABEL = /^(\S.*?) to \S/;

/**
 * The first day of ISO week `week` of `isoYear` as epoch ms (UTC midnight of its Monday;
 * week 1 is the week that holds 4 January), else null for a week the year does not have.
 */
export function isoWeekStartMs(isoYear: number, week: number): number | null {
  if (!Number.isInteger(isoYear) || !Number.isInteger(week) || isoYear < 1 || week < 1 || week > 53) return null;
  const jan4 = Date.UTC(isoYear, 0, 4);
  const weekday = new Date(jan4).getUTCDay() || 7;
  const start = jan4 - (weekday - 1) * 86_400_000 + (week - 1) * 604_800_000;
  // Week 53 exists only in a long ISO year: its Thursday must still fall in that year.
  return new Date(start + 3 * 86_400_000).getUTCFullYear() === isoYear ? start : null;
}

/**
 * A server week label ("W41 2026") as the day its week starts, in the chart kit's day
 * format ("Oct 5"; "W01 2026" is "Dec 29"), else null for any other text.
 */
export function weekStartDay(label: string): string | null {
  const week = WEEK_LABEL.exec(label.replace(NOTES_TAIL, '').trim());
  if (!week) return null;
  const ms = isoWeekStartMs(Number(week[2]), Number(week[1]));
  return ms === null ? null : utcDay(ms);
}

/** A day written day first ("1 Aug", the server's cut-edge grammar), for {@link kitDayOrder}. */
const DAY_FIRST = new RegExp(`\\b(\\d{1,2}) (${MONTHS.join('|')})\\b`, 'g');

/** Days written day first ("from 1 Aug") rewritten in the kit's one day format ("from Aug 1"). */
function kitDayOrder(text: string): string {
  return text.replace(DAY_FIRST, (_, day: string, month: string) => `${month} ${Number(day)}`);
}

/**
 * The full name of a server week label, for a tooltip, the keyboard reading, a data table
 * and an export: the day the week starts, then the ISO week, then any cut-edge note the
 * server added, its days in the same order as the week's own ("W14 2026" is "Week of Mar
 * 30 (W14 2026)"; "W31 2026 (from 1 Aug)" is "Week of Jul 27 (W31 2026) (from Aug 1)"),
 * so a reader sees which dates the week covers wherever a tick reads its first day, in one
 * day format. Null for any other text (a board's own full label, a month), which callers
 * show as it came.
 */
export function weekFullLabel(label: string): string | null {
  const text = label.trim();
  const bare = text.replace(NOTES_TAIL, '');
  if (!WEEK_LABEL.test(bare)) return null;
  const start = weekStartDay(bare);
  return start ? `Week of ${start} (${bare})${kitDayOrder(text.slice(bare.length))}` : null;
}

/**
 * Two whole weeks as one span ("Weeks of Mar 30 – Apr 20 (W14 – W17 2026)", the ISO year
 * said once when both share it), else null: a week cut by its window keeps its note, so
 * the caller reads both ends in full.
 */
function weekRangeLabel(a: string | undefined, b: string | undefined): string | null {
  const p = a ? WEEK_LABEL.exec(a.trim()) : null;
  const q = b ? WEEK_LABEL.exec(b.trim()) : null;
  const from = p ? weekStartDay(p[0]) : null;
  const to = q ? weekStartDay(q[0]) : null;
  if (!p || !q || !from || !to) return null;
  const codes = p[2] === q[2] ? `W${p[1]} – W${q[1]} ${p[2]}` : `${p[0]} – ${q[0]}`;
  return `Weeks of ${from} – ${to} (${codes})`;
}

/**
 * A calendar label short enough for an axis tick, in the chart kit's one day format: a
 * cut-edge note ("(from 12 Jul)") is left to the tooltip and the table, a day reads
 * "Oct 10", a week reads the day it starts ("Oct 5", never an ISO week code), an hour
 * keeps its clock ("14:00"), and a span named by its two ends ("Aug 7 to Sep 5", the rule
 * sheet's 30-day buckets) reads the day it starts, as a week does; months, quarters and
 * years read as sent. The chart's time axis (`charts/x-axis.ts`) reads the bucket's own
 * instant first and dates its ticks; this is the reading for a label whose instant cannot
 * be placed, and for an axis cut in months or longer with no bucket to say so.
 */
export function shortCalendarLabel(label: string, bucket: TimeBucket | undefined): string {
  const bare = label.replace(NOTES_TAIL, '');
  if (bucket === '1m' || bucket === '5m' || bucket === '15m' || bucket === '1h' || bucket === '6h') {
    const clock = CLOCK_TAIL.exec(bare);
    return clock ? clock[1] : bare;
  }
  if (bucket === '1d') {
    const day = DAY_LABEL.exec(bare);
    return day && MONTHS.includes(day[2]) ? `${day[2]} ${Number(day[1])}` : bare;
  }
  if (bucket === '1w') return weekStartDay(bare) ?? bare;
  const span = SPAN_LABEL.exec(bare);
  return span ? span[1] : bare;
}

/**
 * The tick text of x position `i` on its own (calendar label, else the UTC time, else the
 * category). A chart's axis dates its ticks as a set (`charts/x-axis.ts`): this is the
 * reading of one position that cannot be placed in time.
 */
export function xTickLabel(x: AxisLike, i: number, maxChars = 12): string {
  const value = x.values[i] ?? '';
  if (x.kind !== 'time') return clipText(value, maxChars);
  const label = x.labels?.[i];
  if (label) return shortCalendarLabel(label, x.bucket);
  return shortTimeLabel(value, x.bucket);
}

/**
 * The row-header label of an x axis in a data table: the block's own axis title, else
 * "Period (<zone>)" for a calendar axis, "Time (UTC)" for a plain time axis, "Category".
 */
export function xAxisHeader(x: AxisLike & { label?: string }): string {
  if (x.label) return x.label;
  if (x.kind !== 'time') return 'Category';
  return hasCalendarLabels(x) ? `Period (${axisZone(x)})` : 'Time (UTC)';
}

/** The in-progress marker a current, still-filling period carries in text. */
export const IN_PROGRESS_SUFFIX = ' (in progress)';

/**
 * Clip display text to `max` characters with an ellipsis, counting code points so a
 * clip never splits a surrogate pair into a lone (unrenderable) half.
 */
/**
 * A Help Center link's title without any "Read:" prefix (browser-QA D1). The server
 * sends plain titles and the client adds its own verb once; answers saved before that
 * change carry "Read: <title>", so a stored prefix is removed before one is added.
 */
export function plainDocTitle(label: string): string {
  return label.replace(/^\s*read:\s*/i, '') || label;
}

export function clipText(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length > max ? `${chars.slice(0, Math.max(1, max - 1)).join('')}…` : text;
}

/** A filename-safe slug (the KpiDrilldownPanel rule). */
export function slug(value: string, fallback = 'block'): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || fallback
  );
}

/** `yyyymmdd-hhmm` in UTC, for export filenames. */
export function fileStamp(now: Date = new Date()): string {
  return (
    `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}` +
    `-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}`
  );
}

/**
 * The block's own caption already states the shown-of-total figure ("Top 5 of 20"), so
 * the footer's "Showing top 5 of 20" would only repeat it. The figures must stand alone:
 * "25 of 2050" does not state "5 of 20".
 */
export function captionStatesCount(caption: string | null | undefined, shown: number, total: number | null): boolean {
  if (!caption || total === null) return false;
  const figure = (n: number) => String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|\\D)${figure(shown)} of ${figure(total)}(\\D|$)`, 'i').test(caption.replace(/,/g, ''));
}

/**
 * The note over one part of a table split by columns to fit the page (the Word export
 * and print): "Columns 1–5 of 6", a single column "Column 6 of 6", and "(continued)" on
 * every part after the first. The numbers count the columns after the row label, which
 * every part repeats.
 */
export function columnPartLabel(first: number, last: number, total: number, continued = false): string {
  const range = first === last ? `Column ${num(first, 0)}` : `Columns ${num(first, 0)}–${num(last, 0)}`;
  return `${range} of ${num(total, 0)}${continued ? ' (continued)' : ''}`;
}

/** "top 10 of 1,240" style disclosure for a truncated block (G4). */
export function truncationNote(shown: number, total: number | null): string {
  if (total !== null && total > shown) return `Showing top ${num(shown, 0)} of ${num(total, 0)}`;
  return `Showing the first ${num(shown, 0)}; more exist`;
}

/**
 * The investigation brief's label (Round 12 SYNTHESIS-chat P1-3, #3): the brief is the
 * model's advisory assessment; the close/escalate decision is the deterministic policy's.
 * ONE string for the in-chat Brief, the Reports library, Print and every file export.
 */
export const INVESTIGATION_BRIEF_ADVISORY = 'Advisory: the case decision is made by policy, not by this brief';
/** The sentence that follows the label wherever it is a callout (documents, exports). */
export const INVESTIGATION_BRIEF_ADVISORY_NOTE = 'This brief is the model’s assessment. It never closes or escalates a case.';

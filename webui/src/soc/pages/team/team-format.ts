/**
 * Team activity: the page's pure helpers (Round 15 SPEC D3.8, D3.11). No DOM, no I/O.
 *
 * * The range control's presets and custom range, mapped to the server's window tokens
 *   by the page itself (`today`, `yesterday`, `now-7d`, `now-30d`, `YYYY-MM-DD..YYYY-MM-DD`),
 *   never through `resolveRange`, which speaks Elasticsearch date math. Round 19 (UIX 5.6):
 *   the page uses the shared `TimeRangePicker` in its days mode; `teamRangeFromPicker` and
 *   `teamPickerValue` map between the picker's value and the page's range, and
 *   `teamRangeFromToken` reads a server token back.
 * * The words for each counted kind, each kind of person and each review figure.
 * * The people table's CSV, through the shared formula-defusing encoder (`lib/csv.ts`):
 *   display names are text people typed.
 *
 * Counts are shown with their context and nothing else: no rank, no score (SPEC D3.5).
 */
import { csvDocument, type CsvCell } from '@/lib/csv';
import { fmtNumber } from '@/lib/format';
import { addDays, formatDay, fromZonedInput, toMs, toZonedParts, type ViewerZone } from '@/lib/time';
import type { TimeRange } from '@/soc/components/TimeRangePicker';
import { fmtDuration } from '@/lib/format-values';
import type {
  PersonActivity,
  TeamActivity,
  TeamChartKind,
  TeamCloseGroup,
  TeamKind,
  TeamPersonKind,
  TeamReviews,
} from '@/lib/types-team';
import { roleLabel } from '@/soc/pages/Roles.api';

/** The longest custom range, in calendar days (the server refuses longer). */
export const TEAM_MAX_DAYS = 92;

export interface TeamPreset {
  id: 'today' | 'yesterday' | '7d' | '30d';
  label: string;
  /** The server's window token. */
  window: string;
}

/** The range presets, in menu order. Last 7 and 30 days are whole calendar days. */
export const TEAM_PRESETS: readonly TeamPreset[] = [
  { id: 'today', label: 'Today', window: 'today' },
  { id: 'yesterday', label: 'Yesterday', window: 'yesterday' },
  { id: '7d', label: 'Last 7 days', window: 'now-7d' },
  { id: '30d', label: 'Last 30 days', window: 'now-30d' },
];

/** What the range control holds: a preset, or a custom range of whole days. */
export type TeamRange =
  | { kind: 'preset'; preset: TeamPreset['id'] }
  | { kind: 'custom'; from: string; to: string };

export const DEFAULT_TEAM_RANGE: TeamRange = { kind: 'preset', preset: 'today' };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` as UTC midnight milliseconds, or NaN. */
function dayMs(value: string): number {
  if (!DATE_RE.test(value)) return Number.NaN;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value ? Number.NaN : ms;
}

/** The days a custom range covers, both ends included, or NaN. */
export function customRangeDays(from: string, to: string): number {
  const a = dayMs(from);
  const b = dayMs(to);
  if (Number.isNaN(a) || Number.isNaN(b)) return Number.NaN;
  return Math.round((b - a) / 86_400_000) + 1;
}

/** The server window token for a range. */
export function rangeWindow(range: TeamRange): string {
  if (range.kind === 'custom') return `${range.from}..${range.to}`;
  return TEAM_PRESETS.find((p) => p.id === range.preset)?.window ?? 'today';
}

/** "20 Nov" (or "20 Nov 2025" outside the current year) for an ISO date, never shifted a day. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const ms = dayMs(iso);
  if (Number.isNaN(ms)) return iso;
  return formatDay(ms, { zone: 'utc', year: 'auto', now: now.getTime() });
}

/**
 * The picker's quick ranges (Round 19 UIX 5.6), each carrying the server token it reads as.
 * The date math is only how the picker shows and marks them; the page sends the token.
 */
export const TEAM_RANGES: readonly (TimeRange & { token: string; preset: TeamPreset['id'] })[] = [
  { from: 'now/d', to: 'now', label: 'Today', token: 'today', preset: 'today' },
  { from: 'now-1d/d', to: 'now/d', label: 'Yesterday', token: 'yesterday', preset: 'yesterday' },
  { from: 'now-7d', to: 'now', label: 'Last 7 days', token: 'now-7d', preset: '7d' },
  { from: 'now-30d', to: 'now', label: 'Last 30 days', token: 'now-30d', preset: '30d' },
];

/**
 * The picker's two columns (Round 19 UIX review, UIX-R-8): the rolling ranges as Quick
 * ranges and the server's day tokens (Today, Yesterday) as Calendar ranges, as on the
 * Audit log. A two-column menu lists the plain words only, never the date math.
 */
export const TEAM_QUICK_RANGES: readonly TimeRange[] = TEAM_RANGES.filter((r) => !r.from.includes('/'));
export const TEAM_CALENDAR_RANGES: readonly TimeRange[] = TEAM_RANGES.filter((r) => r.from.includes('/'));

/** A `YYYY-MM-DD` date moved by whole days. */
function shiftDate(date: string, days: number): string {
  return new Date(dayMs(date) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The trigger's words for a custom range: both ends as days, the year once when they share
 * it, and the zone the days are counted in ("1 Aug to 30 Nov 2026, days in Asia/Kolkata").
 */
export function teamCustomLabel(from: string, to: string, timezone?: string | null): string {
  const last = formatDay(dayMs(to), { zone: 'utc' });
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  const first = sameYear ? formatDay(dayMs(from), { zone: 'utc', year: 'auto', now: dayMs(to) }) : formatDay(dayMs(from), { zone: 'utc' });
  const days = from === to ? last : `${first} to ${last}`;
  return timezone ? `${days}, days in ${timezone}` : days;
}

/** The phone form of a custom range: the days alone, without the year ("1 Aug to 30 Nov"). */
function teamCustomShortLabel(from: string, to: string): string {
  const now = dayMs(to);
  const a = formatDay(dayMs(from), { zone: 'utc', year: 'auto', now });
  const b = formatDay(now, { zone: 'utc', year: 'auto', now });
  return from === to ? b : `${a} to ${b}`;
}

/**
 * The picker value for a range: a preset's own entry, or a custom range as the days-mode
 * window (the start of the From day to the start of the day after the To day, in the
 * form's zone) with the page's own label.
 */
export function teamPickerValue(range: TeamRange, zone: ViewerZone, timezone?: string | null): TimeRange {
  if (range.kind === 'preset') {
    const hit = TEAM_RANGES.find((r) => r.preset === range.preset) ?? TEAM_RANGES[0];
    return { from: hit.from, to: hit.to, label: hit.label };
  }
  const fromMs = fromZonedInput(range.from, '00:00', zone);
  const lastMs = fromZonedInput(range.to, '00:00', zone);
  const toMsValue = lastMs === null ? null : addDays(lastMs, 1, zone);
  const iso = (ms: number | null) => (ms === null ? '' : new Date(ms).toISOString());
  const label = teamCustomLabel(range.from, range.to, timezone);
  const shortLabel = teamCustomShortLabel(range.from, range.to);
  return { from: iso(fromMs), to: iso(toMsValue), label, shortLabel };
}

/** What a pick becomes: the page's range, and whether it was shortened to the last 92 days. */
export interface TeamPick {
  range: TeamRange;
  clamped: boolean;
}

/**
 * The page's range for a picker value: a preset by its date math, else the days the window
 * covers in the form's zone (`to` is the start of the day after the To day, so 1 ms before it
 * lands on the To day itself). A range over 92 days keeps its last 92.
 */
export function teamRangeFromPicker(value: TimeRange, zone: ViewerZone): TeamPick {
  const preset = TEAM_RANGES.find((r) => r.from === value.from && r.to === value.to);
  if (preset) return { range: { kind: 'preset', preset: preset.preset }, clamped: false };
  const fromMs = toMs(value.from);
  const toMsValue = toMs(value.to);
  if (fromMs === null || toMsValue === null || toMsValue <= fromMs) return { range: DEFAULT_TEAM_RANGE, clamped: false };
  const a = toZonedParts(fromMs, zone).date;
  const b = toZonedParts(toMsValue - 1, zone).date;
  return clampTeamRange(a, b);
}

/** A custom range of days, shortened to its last {@link TEAM_MAX_DAYS} when longer. */
export function clampTeamRange(from: string, to: string): TeamPick {
  const days = customRangeDays(from, to);
  if (Number.isNaN(days) || days < 1) return { range: DEFAULT_TEAM_RANGE, clamped: false };
  if (days <= TEAM_MAX_DAYS) return { range: { kind: 'custom', from, to }, clamped: false };
  return { range: { kind: 'custom', from: shiftDate(to, -(TEAM_MAX_DAYS - 1)), to }, clamped: true };
}

/**
 * The page's range for a server token (a link or a reload): a preset's token, or two dates
 * `A..B` (shortened to the last 92 days); anything else is Today.
 */
export function teamRangeFromToken(token: string | null | undefined): TeamPick {
  const raw = (token ?? '').trim();
  const preset = TEAM_RANGES.find((r) => r.token === raw);
  if (preset) return { range: { kind: 'preset', preset: preset.preset }, clamped: false };
  const m = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec(raw);
  if (!m || Number.isNaN(dayMs(m[1])) || Number.isNaN(dayMs(m[2]))) return { range: DEFAULT_TEAM_RANGE, clamped: false };
  return clampTeamRange(m[1], m[2]);
}

/** The sentence shown when a pick was shortened to the last 92 days. */
export const TEAM_CLAMP_WARNING = `Team activity reads at most ${TEAM_MAX_DAYS} days, so it shows the last ${TEAM_MAX_DAYS} days of the range you picked.`;

/** A fixed offset the server may name the operator zone with ("+05:30", "-0400"). */
const OFFSET_ZONE = /^([+-])(\d{2}):?(\d{2})$/;

const EVENT_OPTIONS: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
};

/** An event-time formatter and the zone it really uses. */
export interface EventClock {
  /** "23 Nov, 17:01" for an instant in milliseconds. */
  format: (ms: number) => string;
  /** The zone the times are in: the operator zone, or UTC when the browser does not know it. */
  zone: string;
}

const EVENT_CLOCKS = new Map<string, EventClock>();

/**
 * The person sheet's event times in the operator zone, the zone the per-day table's
 * days are counted in (SPEC D3.7), so an event and its day never disagree. A fixed
 * offset is applied by hand (not every browser takes one as a time zone); a zone the
 * browser does not know falls back to UTC, and `zone` then says UTC.
 */
export function eventClock(timezone: string): EventClock {
  const tz = timezone.trim() || 'UTC';
  const cached = EVENT_CLOCKS.get(tz);
  if (cached) return cached;
  const utc = new Intl.DateTimeFormat('en-GB', { ...EVENT_OPTIONS, timeZone: 'UTC' });
  let clock: EventClock = { format: (ms) => utc.format(new Date(ms)), zone: 'UTC' };
  const offset = OFFSET_ZONE.exec(tz);
  if (offset) {
    const shift = (offset[1] === '-' ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3])) * 60_000;
    clock = { format: (ms) => utc.format(new Date(ms + shift)), zone: tz };
  } else if (tz !== 'UTC') {
    try {
      const fmt = new Intl.DateTimeFormat('en-GB', { ...EVENT_OPTIONS, timeZone: tz });
      clock = { format: (ms) => fmt.format(new Date(ms)), zone: tz };
    } catch {
      // Unknown to this browser: the UTC clock, and the sheet says UTC.
    }
  }
  EVENT_CLOCKS.set(tz, clock);
  return clock;
}

/** An event's time in the operator zone ("23 Nov, 17:01"); the raw value when it does not parse. */
export function eventTimeLabel(iso: string, timezone: string): string {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? iso : eventClock(timezone).format(ms);
}

/** The words the range control shows. */
export function rangeLabel(range: TeamRange, now: Date = new Date()): string {
  if (range.kind === 'preset') return TEAM_PRESETS.find((p) => p.id === range.preset)?.label ?? 'Today';
  if (range.from === range.to) return dayLabel(range.from, now);
  return `${dayLabel(range.from, now)} to ${dayLabel(range.to, now)}`;
}

/** The range as a module caption ("today", "last 7 days", "1 Nov to 10 Nov"). */
export function rangeCaption(range: TeamRange, now: Date = new Date()): string {
  const label = rangeLabel(range, now);
  return range.kind === 'preset' ? label.toLowerCase() : label;
}

/** The counted kinds in table and sheet order, with their words. */
export const KIND_WORDS: Readonly<Record<TeamKind, string>> = {
  acknowledged: 'Acknowledged',
  closed: 'Closed',
  reopened: 'Reopened',
  escalated: 'Escalated',
  commented: 'Commented',
  assigned: 'Assigned',
  screenshot_added: 'Screenshots added',
  reviewed: 'Reviews',
  runbook_step_done: 'Runbook steps done',
  signed_in: 'Sign-ins',
};

export const KIND_ORDER: readonly TeamKind[] = [
  'acknowledged',
  'closed',
  'reopened',
  'escalated',
  'commented',
  'assigned',
  'screenshot_added',
  'reviewed',
  'runbook_step_done',
  'signed_in',
];

/** The chart's seven stacked kinds, bottom to top, with their legend words. */
export const CHART_ORDER: readonly TeamChartKind[] = [
  'closed',
  'acknowledged',
  'commented',
  'reviewed',
  'escalated',
  'reopened',
  'other',
];

export const CHART_WORDS: Readonly<Record<TeamChartKind, string>> = {
  closed: 'Closed',
  acknowledged: 'Acknowledged',
  commented: 'Commented',
  reviewed: 'Reviewed',
  escalated: 'Escalated',
  reopened: 'Reopened',
  other: 'Other case work',
};

/** The kinds the chart, the people table and the per-day table count as "Other". */
export const OTHER_KINDS: readonly TeamKind[] = ['assigned', 'screenshot_added', 'runbook_step_done'];

/** What "Other" holds, in words. */
export const OTHER_KINDS_TEXT = 'assigned, screenshots added and runbook steps done';

/** A person's "Other" case work (assigned, screenshots added, runbook steps done). */
export function otherCount(person: Pick<PersonActivity, 'counts'>): number {
  return OTHER_KINDS.reduce((sum, k) => sum + (person.counts[k] ?? 0), 0);
}

export const CLOSE_WORDS: Readonly<Record<TeamCloseGroup, string>> = {
  true_positive: 'True positive',
  false_positive: 'False positive',
  benign: 'Benign',
  duplicate: 'Duplicate',
  other: 'Other',
};

export const CLOSE_ORDER: readonly TeamCloseGroup[] = ['true_positive', 'false_positive', 'benign', 'duplicate', 'other'];

/** How each kind of person reads. An ordinary account has no extra words. */
export const PERSON_KIND_WORDS: Readonly<Record<TeamPersonKind, string>> = {
  account: '',
  environment: 'Environment account',
  demo: 'Demo analyst',
  deleted: 'Deleted account',
  unattributed: 'Not attributed',
};

/** Why rows are not attributed (SPEC D3.9). */
export const UNATTRIBUTED_HELP = 'Recorded before sign-in attribution, or with sign-in off.';

/** The name a person reads by: the display name, else the username. */
export function personName(person: Pick<PersonActivity, 'display_name' | 'username' | 'kind'>): string {
  if (person.kind === 'unattributed') return 'Not attributed';
  return person.display_name.trim() || person.username;
}

/** The role in words, or empty for a person with no known role. */
export function personRole(person: Pick<PersonActivity, 'role'>): string {
  return person.role ? roleLabel(person.role) : '';
}

/** "45s", "3m 20s", "2h 5m": a duration in seconds, or null when not measured. */
export function fmtSeconds(seconds: number | null | undefined): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return null;
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 600) {
    const whole = Math.round(seconds);
    const m = Math.floor(whole / 60);
    const s = whole % 60;
    return s ? `${m}m ${s}s` : `${m}m`;
  }
  return fmtDuration(seconds / 60);
}

/**
 * "3 of 4 agreed" always; the rate only from 30 answered reviews (SPEC D3.8). With none,
 * says that no review was completed in the window (a count of 0 says the same).
 */
export function reviewsText(reviews: TeamReviews): string {
  if (reviews.completed === 0) return 'None completed in this window';
  const parts = [`${fmtNumber(reviews.agreed)} of ${fmtNumber(reviews.answered)} agreed`];
  if (reviews.agreement_rate !== null && reviews.agreement_rate !== undefined) {
    parts.push(`${Math.round(reviews.agreement_rate * 100)}%`);
  }
  if (reviews.unsure) parts.push(`${fmtNumber(reviews.unsure)} unsure`);
  return parts.join(', ');
}

/** A case work total for a person (every kind but sign-ins). */
export function workTotal(person: Pick<PersonActivity, 'counts'>): number {
  return KIND_ORDER.filter((k) => k !== 'signed_in').reduce((sum, k) => sum + (person.counts[k] ?? 0), 0);
}

/** Whether the window holds any counted work at all. */
export function windowHasWork(data: Pick<TeamActivity, 'team'>): boolean {
  return KIND_ORDER.some((k) => k !== 'signed_in' && (data.team.counts[k] ?? 0) > 0);
}

/** The people table as CSV rows (header first), every text cell formula-defused. */
export function peopleCsvRows(data: TeamActivity): CsvCell[][] {
  const header: CsvCell[] = [
    'Person',
    'Username',
    'Kind',
    'Role',
    ...KIND_ORDER.map((k) => KIND_WORDS[k]),
    ...CLOSE_ORDER.map((g) => `Closed as ${CLOSE_WORDS[g].toLowerCase()}`),
    'Closed in bulk actions',
    'Reviews agreed',
    'Reviews answered',
    'Median time to acknowledge (minutes)',
    'Last active (UTC)',
  ];
  const rows: CsvCell[][] = [header];
  for (const person of data.people) {
    rows.push([
      personName(person),
      person.username || null,
      PERSON_KIND_WORDS[person.kind] || 'Account',
      personRole(person) || null,
      ...KIND_ORDER.map((k) => person.counts[k] ?? 0),
      ...CLOSE_ORDER.map((g) => person.closed_by[g] ?? 0),
      person.bulk.closed ?? 0,
      person.reviews.agreed,
      person.reviews.answered,
      person.median_ack_seconds === null ? null : Math.round((person.median_ack_seconds / 60) * 10) / 10,
      person.last_active,
    ]);
  }
  // A partial read: the file says so, as the page does, so a saved copy never reads as
  // exact. One trailing note row keeps the header first for a spreadsheet's import.
  if (!data.exact) rows.push([CSV_PARTIAL_NOTE]);
  return rows;
}

/** The note a CSV of a partial read ends with. */
export const CSV_PARTIAL_NOTE =
  'Partial read: the audit log was read in part, so every count is at least the figure shown and the median time to acknowledge is not measured.';

/** The people table as one CSV document. */
export function peopleCsv(data: TeamActivity): string {
  return csvDocument(peopleCsvRows(data));
}

/**
 * `@/lib/time`: the one time module (Round 19 UIF, sweep finding 2).
 *
 * Every instant the Console prints goes through here, in one order and one zone policy:
 *
 *   - one viewer preference, `local` (the default) or `utc`, set under Settings, Account,
 *     Appearance and read in React through `useViewerZone()` / `useTimeFormat()`
 *     (`soc/appearance.ts`);
 *   - the zone is always printed, in the value ("21:26 UTC", "21:26 UTC+1") or in the column
 *     header a `formatClock` cell sits under ("Time (UTC)");
 *   - a tooltip may carry the same instant in the other zone (`otherZoneText`).
 *
 * Framework free and locale free: month names are fixed English short names in British
 * order ("12 Dec 2026"), so nothing drifts with the browser locale, and nothing here calls
 * an `Intl` formatter except to name the device zone. Lazy only: the entry path never
 * imports this module (the entry chunk budget).
 *
 * Every formatter is defensive: `null`, `undefined`, an empty or unparseable value gives the
 * shared dash, never "Invalid Date".
 */
/**
 * The shared dash for a missing value (the same mark as `format.ts` `DASH`). Defined here, not
 * imported, so `format.ts` (an entry module) can re-export `formatTimestamp` from this module
 * without an import cycle, and this module stays out of the entry chunk.
 */
const DASH = '\u2014';

/** The viewer's zone preference. */
export type ViewerZone = 'local' | 'utc';

/** The zone a viewer gets when nothing is stored (Round 19 D24). */
export const DEFAULT_VIEWER_ZONE: ViewerZone = 'local';

/** Anything the formatters accept: an ISO string, epoch milliseconds or a `Date`. */
export type TimeInput = string | number | Date | null | undefined;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const pad2 = (n: number) => String(n).padStart(2, '0');
const pad3 = (n: number) => String(n).padStart(3, '0');

/** Epoch milliseconds for a value, or `null` when it is missing or unparseable. */
export function toMs(value: TimeInput): number | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const s = String(value).trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : ms;
}

interface Parts {
  year: number;
  /** 0 to 11. */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  milli: number;
  /** 0 (Sunday) to 6. */
  weekday: number;
}

function parts(ms: number, zone: ViewerZone): Parts {
  const d = new Date(ms);
  return zone === 'utc'
    ? {
        year: d.getUTCFullYear(),
        month: d.getUTCMonth(),
        day: d.getUTCDate(),
        hour: d.getUTCHours(),
        minute: d.getUTCMinutes(),
        second: d.getUTCSeconds(),
        milli: d.getUTCMilliseconds(),
        weekday: d.getUTCDay(),
      }
    : {
        year: d.getFullYear(),
        month: d.getMonth(),
        day: d.getDate(),
        hour: d.getHours(),
        minute: d.getMinutes(),
        second: d.getSeconds(),
        milli: d.getMilliseconds(),
        weekday: d.getDay(),
      };
}

/** The instant of a wall-clock reading in a zone (month may overflow, as `Date` allows). */
function compose(zone: ViewerZone, year: number, month: number, day: number, hour = 0, minute = 0): number {
  return zone === 'utc' ? Date.UTC(year, month, day, hour, minute) : new Date(year, month, day, hour, minute).getTime();
}

/* ------------------------------------------------------------------------ zones -- */

/** The device's zone name ("Europe/London"), or "local time" where it cannot be read. */
export function localZoneName(): string {
  try {
    const name = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof name === 'string' && name ? name : 'local time';
  } catch {
    return 'local time';
  }
}

/** The zone as prose names it: "UTC", or the device zone ("Europe/London"). */
export function zoneName(zone: ViewerZone): string {
  return zone === 'utc' ? 'UTC' : localZoneName();
}

/**
 * The printed zone at an instant: "UTC" for the UTC preference, else the device offset at
 * that instant ("UTC+1", "UTC+5:30", "UTC-8"), so daylight saving shows. An offset of zero
 * prints "UTC" for every viewer (Round 21 UIG2-D2, reversing the Round 19 "UTC+0" rule): at
 * that instant a local reading is UTC, and one offset has one spelling. The viewer's choice
 * stays named where it is chosen (Appearance) and where the zone is spelt out ("Times in
 * Europe/London (UTC)", "In local time (Europe/London): ...").
 */
export function zoneLabel(zone: ViewerZone, at: TimeInput = Date.now()): string {
  if (zone === 'utc') return 'UTC';
  const ms = toMs(at) ?? Date.now();
  return offsetLabel(-new Date(ms).getTimezoneOffset());
}

/** An offset east of UTC in minutes as the Console prints it: "UTC", "UTC+5:30", "UTC-4". */
export function offsetLabel(minutesEast: number): string {
  const rounded = Math.round(minutesEast);
  if (rounded === 0) return 'UTC';
  const sign = rounded < 0 ? '-' : '+';
  const abs = Math.abs(rounded);
  const minutes = abs % 60;
  return `UTC${sign}${Math.floor(abs / 60)}${minutes ? `:${pad2(minutes)}` : ''}`;
}

/** A column header that names the zone its cells are in: "Time (UTC)". */
export function timeHeader(label: string, zone: ViewerZone, at: TimeInput = Date.now()): string {
  return `${label} (${zoneLabel(zone, at)})`;
}

/* ------------------------------------------------------------------- formatters -- */

export interface ZoneOption {
  /** The zone to print in. Default `local`; React code passes the viewer's zone. */
  zone?: ViewerZone;
}

/**
 * An event or audit instant, to the second, zone printed: "2026-12-12 21:26:31 UTC".
 * `ms: true` adds milliseconds ("21:26:31.042").
 */
export function formatEventTime(value: TimeInput, opts: ZoneOption & { ms?: boolean } = {}): string {
  const at = toMs(value);
  if (at === null) return DASH;
  const zone = opts.zone ?? DEFAULT_VIEWER_ZONE;
  const p = parts(at, zone);
  const frac = opts.ms ? `.${pad3(p.milli)}` : '';
  return `${p.year}-${pad2(p.month + 1)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}${frac} ${zoneLabel(zone, at)}`;
}

/**
 * The time of day alone, "21:26:31" ("21:26" with `seconds: false`), for a table cell
 * whose column header names the zone (`timeHeader`).
 */
export function formatClock(value: TimeInput, opts: ZoneOption & { seconds?: boolean } = {}): string {
  const at = toMs(value);
  if (at === null) return DASH;
  const p = parts(at, opts.zone ?? DEFAULT_VIEWER_ZONE);
  return `${pad2(p.hour)}:${pad2(p.minute)}${opts.seconds === false ? '' : `:${pad2(p.second)}`}`;
}

/**
 * A day, "12 Dec 2026". `year: 'auto'` leaves the year out when it is the current one in
 * the same zone ("12 Dec"); `now` is injectable for tests.
 */
export function formatDay(
  value: TimeInput,
  opts: ZoneOption & { year?: 'always' | 'auto'; now?: number } = {},
): string {
  const at = toMs(value);
  if (at === null) return DASH;
  const zone = opts.zone ?? DEFAULT_VIEWER_ZONE;
  const p = parts(at, zone);
  const dropYear = opts.year === 'auto' && parts(opts.now ?? Date.now(), zone).year === p.year;
  return `${p.day} ${MONTHS[p.month]}${dropYear ? '' : ` ${p.year}`}`;
}

/** A record's time to the minute, zone printed: "12 Dec 2026, 21:26 UTC". */
export function formatDayTime(value: TimeInput, opts: ZoneOption = {}): string {
  const at = toMs(value);
  if (at === null) return DASH;
  const zone = opts.zone ?? DEFAULT_VIEWER_ZONE;
  return `${formatDay(at, { zone })}, ${formatClock(at, { zone, seconds: false })} ${zoneLabel(zone, at)}`;
}

/**
 * When a reading was taken (Round 21 UIG2-D3, the stamp density): the time of day and the
 * zone when the instant falls on today in the zone ("18:50:13 UTC", or "18:50 UTC" with
 * `seconds: false`), else the record form, "21 Dec 2026, 18:50 UTC". `now` is injectable for
 * tests. Missing input is the shared dash.
 */
export function formatStamp(value: TimeInput, opts: ZoneOption & { now?: number; seconds?: boolean } = {}): string {
  const at = toMs(value);
  if (at === null) return DASH;
  const zone = opts.zone ?? DEFAULT_VIEWER_ZONE;
  if (!stampIsClock(at, opts)) return formatDayTime(at, { zone });
  return `${formatClock(at, { zone, seconds: opts.seconds !== false })} ${zoneLabel(zone, at)}`;
}

/**
 * Whether {@link formatStamp} prints the time-of-day form for this instant: it falls on the
 * calendar day of `now` in the zone. False for missing input.
 */
export function stampIsClock(value: TimeInput, opts: ZoneOption & { now?: number } = {}): boolean {
  const at = toMs(value);
  if (at === null) return false;
  const zone = opts.zone ?? DEFAULT_VIEWER_ZONE;
  const p = parts(at, zone);
  const n = parts(opts.now ?? Date.now(), zone);
  return p.year === n.year && p.month === n.month && p.day === n.day;
}

/**
 * The Console's compact relative grammar, both ways: "just now", "5m ago", "3h ago",
 * "2d ago", "4mo ago", "1y ago"; "in <1m", "in 5m", "in 3h". Zone free.
 */
export function formatRelative(value: TimeInput, opts: { now?: number } = {}): string {
  const at = toMs(value);
  if (at === null) return DASH;
  const delta = Math.round((at - (opts.now ?? Date.now())) / 1000);
  const future = delta > 0;
  const secs = Math.abs(delta);
  const say = (n: number, unit: string) => (future ? `in ${n}${unit}` : `${n}${unit} ago`);
  if (secs < 45) return future ? 'in <1m' : 'just now';
  const mins = Math.round(secs / 60);
  if (mins < 60) return say(mins, 'm');
  const hours = Math.round(mins / 60);
  if (hours < 24) return say(hours, 'h');
  const days = Math.round(hours / 24);
  if (days < 30) return say(days, 'd');
  const months = Math.round(days / 30);
  if (months < 12) return say(months, 'mo');
  return say(Math.round(months / 12), 'y');
}

/**
 * A window with the zone printed once: "12 Dec 2026, 09:00 to 17:00 UTC" on one day,
 * "12 Dec, 09:00 to 13 Dec 2026, 17:00 UTC" within a year, both years otherwise. When the
 * two ends sit on different local offsets (a daylight saving change) each end names its own.
 *
 * `compact: true` is the phone-width form (a trigger label), short enough to show whole and
 * always ending in the zone: a window within one day keeps its times ("12 Dec, 09:00 to
 * 17:00 UTC+5:30"); a longer one names its days only ("10 to 12 Dec, UTC+5:30", "30 Nov to
 * 2 Dec, UTC"), and the full form carries the times. Years are dropped.
 */
export function formatRange(from: TimeInput, to: TimeInput, opts: ZoneOption & { compact?: boolean } = {}): string {
  const a = toMs(from);
  const b = toMs(to);
  if (a === null || b === null) return DASH;
  const zone = opts.zone ?? DEFAULT_VIEWER_ZONE;
  const pa = parts(a, zone);
  const pb = parts(b, zone);
  const labelA = zoneLabel(zone, a);
  const labelB = zoneLabel(zone, b);
  const clockA = formatClock(a, { zone, seconds: false });
  const clockB = formatClock(b, { zone, seconds: false });
  const firstZone = labelA === labelB ? '' : ` ${labelA}`;
  const sameDay = pa.year === pb.year && pa.month === pb.month && pa.day === pb.day;
  if (opts.compact) {
    if (sameDay) return `${pb.day} ${MONTHS[pb.month]}, ${clockA}${firstZone} to ${clockB} ${labelB}`;
    const sameMonth = pa.year === pb.year && pa.month === pb.month;
    const dayA = sameMonth ? `${pa.day}` : `${pa.day} ${MONTHS[pa.month]}`;
    return `${dayA} to ${pb.day} ${MONTHS[pb.month]}, ${firstZone ? `${labelA} to ` : ''}${labelB}`;
  }
  const dayB = formatDay(b, { zone });
  if (sameDay && !firstZone) return `${dayB}, ${clockA} to ${clockB} ${labelB}`;
  const dayA = pa.year === pb.year ? `${pa.day} ${MONTHS[pa.month]}` : formatDay(a, { zone });
  return `${dayA}, ${clockA}${firstZone} to ${dayB}, ${clockB} ${labelB}`;
}

/**
 * The same instant in the other zone, for a tooltip: "In UTC: 2026-12-12 21:26:31 UTC" or
 * "In local time (Europe/London): 2026-12-12 21:26:31 UTC". It always names the other zone,
 * so a tooltip that carries it is never empty, even where both zones print the same offset.
 */
export function otherZoneText(value: TimeInput, zone: ViewerZone): string {
  const at = toMs(value);
  if (at === null) return '';
  const other: ViewerZone = zone === 'utc' ? 'local' : 'utc';
  const name = other === 'utc' ? 'In UTC' : `In local time (${localZoneName()})`;
  return `${name}: ${formatEventTime(at, { zone: other })}`;
}

/* ------------------------------------------------- the viewer's zone outside React -- */

/**
 * The viewer's zone for code outside React (`formatTimestamp`): the `data-viewer-zone`
 * attribute on `<html>`, which the prefs provider stamps when the preferences load and the
 * Appearance group stamps on a change (`applyViewerZone`). Anything else reads as the default.
 * React code reads the preference itself (`useViewerZone`, `soc/appearance.ts`).
 */
export function currentViewerZone(): ViewerZone {
  if (typeof document === 'undefined') return DEFAULT_VIEWER_ZONE;
  return document.documentElement.dataset.viewerZone === 'utc' ? 'utc' : DEFAULT_VIEWER_ZONE;
}

/** Stamp the viewer's zone on `<html>` for {@link currentViewerZone}. */
export function applyViewerZone(zone: ViewerZone): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.viewerZone = zone === 'utc' ? 'utc' : DEFAULT_VIEWER_ZONE;
}

/**
 * A record's time to the minute in the viewer's zone, zone printed ("12 Dec 2026, 21:26 UTC",
 * "12 Dec 2026, 22:26 UTC+1"): the shape of {@link formatDayTime}, for the many call sites
 * that format a stored ISO time outside a hook. Reached through `@/lib/format` (its old home,
 * which re-exports it). Missing input is the dash; an unparseable string comes back as it was.
 */
export function formatTimestamp(iso?: string | null): string {
  if (!iso) return DASH;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return formatDayTime(ms, { zone: currentViewerZone() });
}

/* ------------------------------------------------------------ calendar helpers -- */

/** Midnight at the start of the instant's day in the zone. */
export function startOfDay(value: TimeInput, zone: ViewerZone = DEFAULT_VIEWER_ZONE): number {
  const at = toMs(value) ?? Date.now();
  const p = parts(at, zone);
  return compose(zone, p.year, p.month, p.day);
}

/** Midnight at the start of the instant's week in the zone; weeks start on Monday (ISO 8601). */
export function startOfWeek(value: TimeInput, zone: ViewerZone = DEFAULT_VIEWER_ZONE): number {
  const at = toMs(value) ?? Date.now();
  const p = parts(at, zone);
  return compose(zone, p.year, p.month, p.day - ((p.weekday + 6) % 7));
}

/** Midnight on the first day of the instant's month in the zone. */
export function startOfMonth(value: TimeInput, zone: ViewerZone = DEFAULT_VIEWER_ZONE): number {
  const at = toMs(value) ?? Date.now();
  const p = parts(at, zone);
  return compose(zone, p.year, p.month, 1);
}

/** The instant `months` calendar months away in the zone (the day clamps to the month's end). */
export function addMonths(value: TimeInput, months: number, zone: ViewerZone = DEFAULT_VIEWER_ZONE): number {
  const at = toMs(value) ?? Date.now();
  const p = parts(at, zone);
  const lastDay = new Date(Date.UTC(p.year, p.month + months + 1, 0)).getUTCDate();
  const shifted = compose(zone, p.year, p.month + months, Math.min(p.day, lastDay), p.hour, p.minute);
  return shifted + p.second * 1000 + p.milli;
}

/**
 * The instant `days` calendar days away in the zone, at the same wall-clock time. Across a
 * daylight saving change a local day is 23 or 25 hours long, so a day is never a fixed
 * 86,400,000 ms here (date math `now-1d` and `now-1w` move by calendar days, as
 * Elasticsearch does in a zone).
 */
export function addDays(value: TimeInput, days: number, zone: ViewerZone = DEFAULT_VIEWER_ZONE): number {
  const at = toMs(value) ?? Date.now();
  if (zone === 'utc') return at + days * 86_400_000;
  const p = parts(at, zone);
  return compose(zone, p.year, p.month, p.day + days, p.hour, p.minute) + p.second * 1000 + p.milli;
}

/* ------------------------------------------------------------ date-time fields -- */

/** An instant as the two field values a date and a time input hold in the zone. */
export function toZonedParts(value: TimeInput, zone: ViewerZone = DEFAULT_VIEWER_ZONE): { date: string; time: string } {
  const at = toMs(value) ?? Date.now();
  const p = parts(at, zone);
  return { date: `${p.year}-${pad2(p.month + 1)}-${pad2(p.day)}`, time: `${pad2(p.hour)}:${pad2(p.minute)}` };
}

/**
 * The instant a date field ("2026-12-12") and a time field ("09:30") name in the zone, or
 * `null` when either is not a valid reading (a day that does not exist, a 25th hour).
 */
export function fromZonedInput(date: string, time: string, zone: ViewerZone = DEFAULT_VIEWER_ZONE): number | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? '').trim());
  const t = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(String(time ?? '').trim() || '00:00');
  if (!d || !t) return null;
  const [year, month, day, hour, minute] = [Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2])];
  if (month > 11 || day < 1 || hour > 23 || minute > 59) return null;
  const at = compose(zone, year, month, day, hour, minute);
  // A day past the month's end rolls over in `Date`: refuse it rather than move it.
  return parts(at, zone).day === day ? at : null;
}

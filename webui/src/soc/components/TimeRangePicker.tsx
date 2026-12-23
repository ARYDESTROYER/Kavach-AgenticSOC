/**
 * TimeRangePicker: the in-house compact time-range control for the three-zone
 * dashboard control bar (DESIGN_STANDARD §4.3, IMPLEMENTATION Dash-B).
 *
 * It is intentionally dependency-free: NO `@elastic/datemath`, NO `moment` (both
 * drag moment.js; REJECTED in the dep ledger §13). Ranges are stored as **relative
 * ES date-math strings** (`now-24h`/`now-7d`/`now`) and resolved to absolute ms at
 * render/query time via a small (~40-line) parser below, so a shared/bookmarked URL
 * always reflects "last 24h" rather than a frozen absolute window.
 *
 * Public surface:
 *   - `<TimeRangePicker value onChange refresh onRefreshChange onRefreshTick />`
 *     : a controlled Radix Popover with relative presets + an auto-refresh selector.
 *     Round 14 (SPEC §4.9.2, C8): the picker is the ONE page-level time control, in the
 *     page header's controls slot. A page that supports fewer ranges or cadences passes
 *     `presets` (its ranges, in order) and `refreshOptions` (its cadences); the trigger,
 *     the menu and the accessible names stay the same everywhere.
 *   - Pure helpers (fully unit-testable, no DOM): `parseDateMath`, `resolveRange`,
 *     `serializeRange`, `parseRange`, `PRESETS`, `REFRESH_OPTIONS`.
 *   - `useAutoRefresh(refresh, onTick)`: the interval hook that PAUSES on a hidden
 *     tab (Page Visibility API) and honours a `refresh` of `'off'`.
 *
 * URL round-trip: the parent owns where the range lives (the app uses a hash router
 * with `?`-query segments). We expose `serializeRange`/`parseRange` so a caller can
 * put `from`/`to` into any `URLSearchParams` and read them back verbatim.
 *
 * Round 19 (UIF, sweep finding 1): the ONE picker for every windowed page.
 *   - One chrome: both `chrome` values draw the same quiet outline control in the
 *     proportional face with tabular figures; `chrome="command"` only asks for the short
 *     label form a page header uses ("Last 24h").
 *   - `calendar`: Today, Yesterday, This week, Last week, This month (`CALENDAR_PRESETS`),
 *     rounded in the viewer's zone; weeks start on Monday.
 *   - `custom`: an absolute From and To, entered in the viewer's zone, which the form
 *     names; it emits ISO bounds and a `formatRange` label.
 *   - The auto-refresh trigger is led by its timer icon.
 *   - `zone` (default: the viewer's Appearance choice) drives rounding, the custom fields and
 *     labels. Both new sections are opt-in: a page that turns one on accepts any `from` and
 *     `to`, and sends `resolveRange` bounds to a server rather than date math.
 *
 * a11y: fully keyboard operable (Radix Popover + roving Tabs/Select); the trigger's
 * accessible name starts with the words it shows, then says what they are ("Last 24h,
 * time range", WCAG 2.5.3 Label in Name), and when it shows other words for the range
 * (an abbreviation or a short form) the whole range is its description and tooltip; the
 * auto-refresh Select has an accessible name; every value is plain text (UNTRUSTED-safe:
 * presets/labels are app-authored, never operator/log-derived).
 */
import * as React from 'react';
import { Check, Clock, Timer } from 'lucide-react';

import { cn } from '@/lib/cn';
import { menuHighlight } from '@/lib/ui-recipes';
import {
  addDays,
  addMonths,
  formatClock,
  formatDay,
  formatDayTime,
  formatRange,
  formatStamp,
  fromZonedInput,
  startOfDay,
  startOfMonth,
  startOfWeek,
  toZonedParts,
  zoneLabel,
  zoneName,
  type ViewerZone,
} from '@/lib/time';
import { useViewerZone } from '@/soc/appearance';
import { useMediaQuery } from '@/soc/hooks/useMediaQuery';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@/ui/select';

/* -------------------------------------------------------------- types + data -- */

/** A time range as RELATIVE ES date-math strings + a human label. */
export interface TimeRange {
  /** ES date-math start, e.g. `now-24h`. */
  from: string;
  /** ES date-math end, e.g. `now`. */
  to: string;
  /** Human label shown on the trigger, e.g. `Last 24 hours`. */
  label: string;
  /**
   * A shorter trigger label for a phone-width page (below the `sm` breakpoint), for a
   * range whose label is long: a linked window reads `Nov 2 00:00 → Nov 4 13:46 UTC`
   * there. The menu keeps `label`, and while the short form is shown so do the
   * trigger's description and tooltip.
   */
  shortLabel?: string;
}

/**
 * Below Tailwind's `sm` breakpoint (640px), where the trigger shows a range's
 * `shortLabel`. It is the same edge as the trigger's `sm:hidden` / `sm:block` labels, so
 * the trigger's accessible name follows the label CSS shows.
 */
export const NARROW_VIEWPORT_QUERY = '(max-width: 639.98px)';

/** An absolute (resolved) range in epoch-ms: what a query actually uses. */
export interface ResolvedRange {
  fromMs: number;
  toMs: number;
}

export type RefreshValue = 'off' | '5s' | '30s' | '1m' | '5m' | 'live';

/** The relative presets exposed in the picker (DESIGN_STANDARD §4.3). */
export const PRESETS: readonly TimeRange[] = [
  { from: 'now-15m', to: 'now', label: 'Last 15 minutes' },
  { from: 'now-1h', to: 'now', label: 'Last 1 hour' },
  { from: 'now-24h', to: 'now', label: 'Last 24 hours' },
  { from: 'now-7d', to: 'now', label: 'Last 7 days' },
  { from: 'now-30d', to: 'now', label: 'Last 30 days' },
];

/**
 * The calendar ranges (Round 19 UIF), offered with `calendar`. Rounded in the viewer's
 * zone; a week starts on Monday (ISO 8601, as Elasticsearch rounds `/w`).
 */
export const CALENDAR_PRESETS: readonly TimeRange[] = [
  { from: 'now/d', to: 'now', label: 'Today' },
  { from: 'now-1d/d', to: 'now/d', label: 'Yesterday' },
  { from: 'now/w', to: 'now', label: 'This week' },
  { from: 'now-1w/w', to: 'now/w', label: 'Last week' },
  { from: 'now/M', to: 'now', label: 'This month' },
];

/** The default range when a URL carries none. */
export const DEFAULT_RANGE: TimeRange = PRESETS[2]; // Last 24 hours

/** Auto-refresh options; default is Off (cost-metered). */
export const REFRESH_OPTIONS: readonly { value: RefreshValue; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'live', label: 'Live' },
  { value: '5s', label: '5 seconds' },
  { value: '30s', label: '30 seconds' },
  { value: '1m', label: '1 minute' },
  { value: '5m', label: '5 minutes' },
];

/**
 * Compact trigger copy; the menu retains the full option wording. Off reads "Live off" on the
 * trigger (Round 21 UIG2-D9): a bare "Off" did not say what is off.
 */
const REFRESH_TRIGGER_LABEL: Record<RefreshValue, string> = {
  off: 'Live off',
  live: 'Live',
  '5s': '5 sec',
  '30s': '30 sec',
  '1m': '1 min',
  '5m': '5 min',
};

/** Refresh cadence → poll interval in ms (`off` → 0 = never). */
export const REFRESH_MS: Record<RefreshValue, number> = {
  off: 0,
  '5s': 5_000,
  '30s': 30_000,
  '1m': 60_000,
  '5m': 300_000,
  // Live uses a visibility-aware five-second poll. It is deliberately explicit in
  // the UI even though the cadence matches 5s: Live is the dashboard's default,
  // continuously-following operating mode rather than an ad-hoc interval choice.
  live: 5_000,
};

/* -------------------------------------------------------- ES date-math parse -- */

/**
 * Unit to milliseconds. Only `s`, `m` and `h` are fixed lengths in date math; a day or a week
 * offset moves by calendar days in the zone (`addDays`), so a 23 or 25 hour day around a
 * daylight saving change never empties or doubles a calendar range. `d` stays here for the
 * fallback window and for rounding in UTC.
 */
const UNIT_MS: Record<string, number> = {
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
};

/**
 * Truncate an epoch-ms timestamp to the start of the given rounding unit (`/d`, `/h`, ...)
 * in the zone. Weeks start on Monday (ISO 8601, which is also how Elasticsearch rounds `/w`;
 * before Round 19 this said Sunday, which matched neither).
 */
function roundDown(ms: number, unit: string, zone: ViewerZone): number {
  switch (unit) {
    case 's':
    case 'm':
      return Math.floor(ms / UNIT_MS[unit]) * UNIT_MS[unit];
    case 'h': {
      if (zone === 'utc') return Math.floor(ms / UNIT_MS.h) * UNIT_MS.h;
      const d = new Date(ms);
      d.setMinutes(0, 0, 0);
      return d.getTime();
    }
    case 'd':
      return startOfDay(ms, zone);
    case 'w':
      return startOfWeek(ms, zone);
    case 'M':
      return startOfMonth(ms, zone);
    default:
      return ms;
  }
}

/**
 * Parse an ES date-math expression into epoch-ms. Supports the dashboard subset:
 *   - `now`
 *   - `now±<n><unit>` (e.g. `now-24h`, `now+30m`) with units s/m/h (fixed lengths) and d/w/M
 *     (calendar days, weeks and months in `zone`, as Elasticsearch moves them)
 *   - a trailing rounding op `/<unit>` (e.g. `now-1d/d` = start of yesterday), in `zone`
 *   - a bare ISO-8601 / epoch-ms absolute anchor (falls back to `Date.parse`)
 * Returns `null` on anything unparseable (caller falls back to a default).
 *
 * `nowMs` is injectable so tests are deterministic (defaults to `Date.now()`); `zone` is
 * where `/d`, `/w`, `/M` and `/h` round (default local, the viewer's default).
 */
export function parseDateMath(expr: string, nowMs: number = Date.now(), zone: ViewerZone = 'local'): number | null {
  if (typeof expr !== 'string') return null;
  const s = expr.trim();
  if (!s) return null;

  if (s.startsWith('now')) {
    let ms = nowMs;
    let rest = s.slice(3);
    // Optional signed offset: (+|-)<digits><unit>
    const off = rest.match(/^([+-])(\d+)([smhdwM])/);
    if (off) {
      const n = (off[1] === '-' ? -1 : 1) * parseInt(off[2], 10);
      const unit = off[3];
      ms =
        unit === 'M'
          ? addMonths(ms, n, zone)
          : unit === 'w'
            ? addDays(ms, 7 * n, zone)
            : unit === 'd'
              ? addDays(ms, n, zone)
              : ms + n * UNIT_MS[unit];
      rest = rest.slice(off[0].length);
    }
    // Optional rounding: /<unit>
    const round = rest.match(/^\/([smhdwM])/);
    if (round) {
      ms = roundDown(ms, round[1], zone);
      rest = rest.slice(round[0].length);
    }
    // Anything left over is malformed.
    return rest.length === 0 ? ms : null;
  }

  // Absolute anchor: epoch-ms (pure digits) or an ISO date string.
  if (/^\d+$/.test(s)) return Number(s);
  const parsed = Date.parse(s);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Resolve a {from,to} date-math range to absolute epoch-ms. Falls back to the
 * DEFAULT_RANGE bounds for an unparseable side so a query never gets `NaN`.
 */
export function resolveRange(range: TimeRange, nowMs: number = Date.now(), zone: ViewerZone = 'local'): ResolvedRange {
  const fromMs = parseDateMath(range.from, nowMs, zone) ?? nowMs - UNIT_MS.d;
  const toMs = parseDateMath(range.to, nowMs, zone) ?? nowMs;
  return { fromMs, toMs };
}

/** An absolute bound (ISO or epoch-ms), not date math. */
const isAbsolute = (bound: string) => !bound.trim().startsWith('now') && parseDateMath(bound) !== null;

/* ---------------------------------------------------------------- URL codec -- */

const FROM_KEY = 'from';
const TO_KEY = 'to';

/**
 * Serialize a range into flat query params (`?from=now-24h&to=now`). The label is
 * DERIVED on read (never persisted: it may change with i18n/preset edits), so the
 * URL stays minimal and forward-compatible.
 */
export function serializeRange(
  range: TimeRange,
  params: URLSearchParams = new URLSearchParams(),
): URLSearchParams {
  params.set(FROM_KEY, range.from);
  params.set(TO_KEY, range.to);
  return params;
}

/**
 * Derive a human label for a {from,to} pair: a known preset's label (from `presets`, the
 * shared list by default, then the calendar ranges), an absolute window in `zone`
 * ("12 Dec 2026, 09:00 to 17:00 UTC", or "Since 12 Dec 2026, 09:00 UTC" up to now), else
 * the raw pair.
 */
export function labelForRange(
  from: string,
  to: string,
  presets: readonly TimeRange[] = PRESETS,
  zone: ViewerZone = 'local',
): string {
  const matches = (p: TimeRange) => p.from === from && p.to === to;
  const hit = presets.find(matches) ?? PRESETS.find(matches) ?? CALENDAR_PRESETS.find(matches);
  if (hit) return hit.label;
  if (isAbsolute(from) && isAbsolute(to)) return formatRange(parseDateMath(from), parseDateMath(to), { zone });
  if (isAbsolute(from) && to.trim() === 'now') return `Since ${formatDayTime(parseDateMath(from), { zone })}`;
  return `${from} → ${to}`;
}

/**
 * The phone-width form of an absolute window (Round 19): short enough to show whole on a
 * trigger and always ending in the zone ("10 to 12 Dec, UTC+5:30", "12 Dec, 09:00 to 17:00
 * UTC"); `undefined` for a preset or date math, whose label is already short. The full label
 * stays the trigger's description and tooltip.
 */
export function shortLabelForRange(from: string, to: string, zone: ViewerZone = 'local'): string | undefined {
  if (isAbsolute(from) && isAbsolute(to)) {
    return formatRange(parseDateMath(from), parseDateMath(to), { zone, compact: true });
  }
  if (isAbsolute(from) && to.trim() === 'now') {
    const at = parseDateMath(from);
    return `Since ${formatDay(at, { zone, year: 'auto' })}, ${formatClock(at, { zone, seconds: false })} ${zoneLabel(zone, at)}`;
  }
  return undefined;
}

/**
 * Parse a range from query params (a `URLSearchParams` or a raw query string). Returns
 * `fallback` (`DEFAULT_RANGE` unless given) when either bound is absent, so a bare URL
 * still yields a valid range. `presets` names a page's own ranges (Round 14).
 */
export function parseRange(
  source: URLSearchParams | string,
  presets: readonly TimeRange[] = PRESETS,
  fallback: TimeRange = DEFAULT_RANGE,
  zone: ViewerZone = 'local',
): TimeRange {
  const params =
    typeof source === 'string'
      ? new URLSearchParams(source.replace(/^[?#]/, ''))
      : source;
  const from = params.get(FROM_KEY);
  const to = params.get(TO_KEY);
  if (!from || !to) return fallback;
  const label = labelForRange(from, to, presets, zone);
  // An absolute window read from a link gets the same phone-width form as one just applied
  // (a named range keeps its own short label).
  const named = [...presets, ...PRESETS, ...CALENDAR_PRESETS].some((p) => p.from === from && p.to === to);
  const shortLabel = named ? undefined : shortLabelForRange(from, to, zone);
  return shortLabel && shortLabel !== label ? { from, to, label, shortLabel } : { from, to, label };
}

/* ------------------------------------------------------------- auto-refresh -- */

/**
 * useAutoRefresh: fire `onTick` on the chosen cadence, PAUSING while the tab is
 * hidden (Page Visibility API) so a backgrounded dashboard never burns metered
 * queries. `'off'` (or a hidden tab) means no timer at all. The interval restarts
 * cleanly when the tab becomes visible again.
 */
export function useAutoRefresh(refresh: RefreshValue, onTick: () => void): void {
  // Keep the latest callback without re-arming the interval each render.
  const cb = React.useRef(onTick);
  React.useEffect(() => {
    cb.current = onTick;
  }, [onTick]);

  React.useEffect(() => {
    const ms = REFRESH_MS[refresh] ?? 0;
    if (ms <= 0) return;
    if (typeof window === 'undefined') return;

    let timer: ReturnType<typeof setInterval> | null = null;

    const isHidden = () =>
      typeof document !== 'undefined' && document.visibilityState === 'hidden';

    const start = () => {
      if (timer != null || isHidden()) return;
      timer = setInterval(() => cb.current(), ms);
    };
    const stop = () => {
      if (timer != null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const onVisibility = () => {
      if (isHidden()) stop();
      else start();
    };

    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refresh]);
}

/* ---------------------------------------------------------------- component -- */

export interface TimeRangePickerProps {
  /** Current range (controlled). */
  value: TimeRange;
  /** Emitted when the operator picks a preset, a calendar range or a custom range. */
  onChange: (range: TimeRange) => void;
  /** Current auto-refresh cadence (controlled). Default `'off'`. */
  refresh?: RefreshValue;
  /** Emitted when the operator changes the auto-refresh cadence. */
  onRefreshChange?: (refresh: RefreshValue) => void;
  /**
   * Called on each auto-refresh tick (paused on a hidden tab). When provided, the
   * picker owns the interval via `useAutoRefresh`; omit it if the parent drives its
   * own timer off `refresh`.
   */
  onRefreshTick?: () => void;
  /** ISO/ms timestamp of the last successful load, rendered as a "· HH:MM" stamp. */
  lastRefreshedMs?: number | null;
  className?: string;
  size?: 'sm' | 'md';
  /**
   * The label form (Round 19: one chrome). `command` shows the short form a page header
   * uses ("Last 24h"), with the whole range as the description and tooltip; `default`
   * shows the whole label. Both draw the same control.
   */
  chrome?: 'default' | 'command';
  /**
   * The ranges this page supports, in order (Round 14). Defaults to the shared
   * {@link PRESETS}; Analytics passes the last 24 hours, 7 days and 30 days, Logs adds a
   * shorter range. The current `value` is always shown on the trigger, even when it is
   * not one of them (a range read from a shared link).
   */
  presets?: readonly TimeRange[];
  /**
   * The auto-refresh cadences this page supports (Round 14), as values from
   * {@link REFRESH_OPTIONS}, which keeps their order and labels. Defaults to all of
   * them; Logs passes `['off', 'live']`.
   */
  refreshOptions?: readonly RefreshValue[];
  /**
   * Offer the calendar ranges (Round 19): `true` for {@link CALENDAR_PRESETS}, or the
   * page's own list. Off by default: the page must accept any `from`/`to` it emits.
   */
  calendar?: boolean | readonly TimeRange[];
  /**
   * Offer a Custom absolute range (Round 19): From and To in the viewer's zone, emitted as
   * ISO bounds. Off by default: the page must accept absolute bounds. `'days'` asks for whole
   * days (Team activity): a date field per end and no time fields; Apply emits the start of the
   * From day and the start of the day after the To day, both in the form's zone.
   */
  custom?: boolean | 'days';
  /** The zone for rounding, the custom fields and labels; default the viewer's choice. */
  zone?: ViewerZone;
  /**
   * Print each quick range's code (`now-24h`) beside its words in a one-column menu
   * (Round 19 INT, UIX 2). Off by default: a range menu reads in plain words. Logs opts in,
   * where its query bar reads the same date math; a two-column menu never prints codes.
   */
  showCodes?: boolean;
}

/**
 * The time-range trigger's accessible name: the words it shows, then what they are, so
 * the name starts with the visible label and a speech-input user can say what they see
 * (WCAG 2.5.3 Label in Name): "Last 24h, time range", "Last 4 hours, time range",
 * "Nov 2 00:00 → Nov 4 13:46 UTC, time range".
 */
export function timeRangeTriggerName(shownLabel: string): string {
  return `${shownLabel}, time range`;
}

/**
 * The short label form a page header uses: "Last 24 hours" reads "Last 24h". Only a
 * counted unit shortens ("Last week" and "This month" stay whole).
 */
export function shortRangeLabel(label: string): string {
  return label
    .replace(/(\d) hours?$/i, '$1h')
    .replace(/(\d) days?$/i, '$1d')
    .replace(/(\d) weeks?$/i, '$1w');
}

/**
 * The trigger's accessible name: it starts with the trigger's visible words, then says what
 * they are (WCAG 2.5.3 label in name; the UI standard's Page data controls rule).
 */
export const REFRESH_TRIGGER_NAME: Record<RefreshValue, string> = {
  off: 'Live off, auto-refresh',
  live: 'Live, auto-refresh',
  '5s': '5 sec, auto-refresh every 5 seconds',
  '30s': '30 sec, auto-refresh every 30 seconds',
  '1m': '1 min, auto-refresh every minute',
  '5m': '5 min, auto-refresh every 5 minutes',
};

/**
 * The one chrome (Round 19): a quiet outline on any surface, the 3:1 input edge, foreground
 * text in the proportional face with tabular figures. Never the mono face.
 */
const QUIET_CHROME = 'rounded-md border-input bg-transparent font-normal text-foreground shadow-none hover:bg-hover';

/**
 * One range button in a popover group. The current range carries the menus' 3:1 leading rule
 * (`menuHighlight` on `data-selected`, a border that forced colours keep), never the bare wash
 * alone (1.27:1 in light, 1.09:1 in dark).
 */
function RangeButton({
  range,
  active,
  hint,
  onPick,
}: {
  range: TimeRange;
  active: boolean;
  hint?: string;
  onPick: (range: TimeRange) => void;
}) {
  return (
    <button
      type="button"
      aria-current={active || undefined}
      data-selected={active ? 'true' : undefined}
      onClick={() => onPick(range)}
      className={cn(
        // 6px items inside the 10px popover (concentric radii, Round 12).
        'relative flex items-center justify-between gap-3 rounded-sm px-2.5 py-1.5 text-left text-sm transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
        menuHighlight,
        active ? 'bg-accent font-medium text-accent-foreground' : 'text-foreground hover:bg-muted',
      )}
    >
      <span>{range.label}</span>
      {hint ? <span className="font-mono text-xs text-muted-foreground">{hint}</span> : null}
    </button>
  );
}

/**
 * The Custom range form (Round 19): From and To, each a date and a time field in the zone the
 * form names, validated on Apply (a missing field, a reading that does not exist, or From
 * not before To) with the error tied to the fields. In `days` mode each end is a date field
 * alone: From is the start of its day and To runs to the end of its day (the start of the
 * next), so a one-day range is a From and To on the same date.
 */
function CustomRangeForm({
  value,
  zone,
  current,
  days,
  onApply,
}: {
  value: TimeRange;
  zone: ViewerZone;
  /** The trigger's range is this form's (an absolute window): marked current. */
  current: boolean;
  /** Whole days: date fields only. */
  days: boolean;
  onApply: (range: TimeRange) => void;
}) {
  const id = React.useId();
  const initial = React.useMemo(() => {
    const { fromMs, toMs } = resolveRange(value, Date.now(), zone);
    // A days window ends at the start of the day after its last day: the field shows that day.
    const lastMs = days && toMs > fromMs ? toMs - 1 : toMs;
    return { from: toZonedParts(fromMs, zone), to: toZonedParts(lastMs, zone) };
  }, [value, zone, days]);
  const [fromDate, setFromDate] = React.useState(initial.from.date);
  const [fromTime, setFromTime] = React.useState(initial.from.time);
  const [toDate, setToDate] = React.useState(initial.to.date);
  const [toTime, setToTime] = React.useState(initial.to.time);
  const [error, setError] = React.useState<string | null>(null);
  const errorId = `${id}-error`;
  // A days form names no zone: the page counting the days names the zone it counts them in.
  const zoneLine = days
    ? 'Whole days'
    : zone === 'utc'
      ? 'Times in UTC'
      : `Times in ${zoneName('local')} (${zoneLabel('local')})`;

  const apply = (event: React.FormEvent) => {
    event.preventDefault();
    const fromMs = fromZonedInput(fromDate, days ? '00:00' : fromTime, zone);
    const lastDayMs = days ? fromZonedInput(toDate, '00:00', zone) : null;
    const toMs = days ? (lastDayMs === null ? null : addDays(lastDayMs, 1, zone)) : fromZonedInput(toDate, toTime, zone);
    if (fromMs === null || toMs === null) {
      setError(days ? 'Enter a valid date for both ends.' : 'Enter a valid date and time for both ends.');
      return;
    }
    if (days ? lastDayMs !== null && fromMs > lastDayMs : fromMs >= toMs) {
      setError(days ? 'The start must be on or before the end.' : 'The start must be before the end.');
      return;
    }
    setError(null);
    const fromIso = new Date(fromMs).toISOString();
    const toIso = new Date(toMs).toISOString();
    onApply({
      from: fromIso,
      to: toIso,
      label: days ? dayRangeLabel(fromMs, toMs - 1, zone) : formatRange(fromMs, toMs, { zone }),
      shortLabel: days ? undefined : shortLabelForRange(fromIso, toIso, zone),
    });
  };

  const invalid = error ? { 'aria-invalid': true, 'aria-describedby': errorId } : {};
  const field = 'h-8 text-sm tabular-nums';
  return (
    <form
      onSubmit={apply}
      aria-labelledby={`${id}-title`}
      aria-current={current || undefined}
      className="flex flex-col gap-2"
      noValidate
    >
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium">
          <span id={`${id}-title`} className="text-muted-foreground">
            Custom range
          </span>
          {/* The window on the trigger is this form's: marked in words and a check (the
              form carries `aria-current` for assistive technology). */}
          {current ? (
            <span className="inline-flex items-center gap-0.5 text-foreground" data-range-current="">
              <Check className="size-3 shrink-0" aria-hidden="true" />
              Current
            </span>
          ) : null}
        </div>
        <div className="text-xs text-muted-foreground" data-testid="custom-range-zone">
          {zoneLine}
        </div>
      </div>
      {(
        [
          ['From', fromDate, setFromDate, fromTime, setFromTime],
          ['To', toDate, setToDate, toTime, setToTime],
        ] as const
      ).map(([label, date, setDate, time, setTime]) => (
        <div
          key={label}
          role="group"
          aria-label={label}
          className={cn('grid items-center gap-2', days ? 'grid-cols-[2.5rem_1fr]' : 'grid-cols-[2.5rem_1fr_7.5rem]')}
        >
          <span className="text-sm text-muted-foreground" aria-hidden>
            {label}
          </span>
          <Input
            type="date"
            aria-label={`${label} date`}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={field}
            {...invalid}
          />
          {days ? null : (
            <Input
              type="time"
              aria-label={`${label} time`}
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className={field}
              {...invalid}
            />
          )}
        </div>
      ))}
      <div className="flex items-center justify-between gap-2">
        <p id={errorId} aria-live="polite" className="min-h-4 text-xs text-critical-text">
          {error ?? ''}
        </p>
        <Button type="submit" size="sm" className="shrink-0">
          Apply
        </Button>
      </div>
    </form>
  );
}

/**
 * A whole-days window as words, both ends days ("1 Aug to 30 Nov 2026", "30 Nov 2026"); the
 * first end drops its year when both share it. `lastMs` is any instant on the last day.
 */
export function dayRangeLabel(fromMs: number, lastMs: number, zone: ViewerZone = 'local'): string {
  const a = toZonedParts(fromMs, zone).date;
  const b = toZonedParts(lastMs, zone).date;
  const last = formatDay(`${b}T00:00:00Z`, { zone: 'utc' });
  if (a === b) return last;
  const sameYear = a.slice(0, 4) === b.slice(0, 4);
  const first = sameYear ? formatDay(`${a}T00:00:00Z`, { zone: 'utc', year: 'auto', now: Date.parse(`${b}T00:00:00Z`) }) : formatDay(`${a}T00:00:00Z`, { zone: 'utc' });
  return `${first} to ${last}`;
}

export function TimeRangePicker({
  value,
  onChange,
  refresh = 'off',
  onRefreshChange,
  onRefreshTick,
  lastRefreshedMs,
  className,
  size = 'md',
  chrome = 'default',
  presets = PRESETS,
  refreshOptions,
  calendar = false,
  custom = false,
  zone: zoneProp,
  showCodes = false,
}: TimeRangePickerProps) {
  const [open, setOpen] = React.useState(false);
  const viewerZone = useViewerZone();
  const zone = zoneProp ?? viewerZone;

  // The picker optionally owns the refresh interval (paused on hidden tab).
  useAutoRefresh(refresh, onRefreshTick ?? noop);

  const pick = React.useCallback(
    (preset: TimeRange) => {
      onChange({ ...preset });
      setOpen(false);
    },
    [onChange],
  );
  // The cadences offered: the page's own subset, in the shared order, and always the
  // current one (a cadence read from a shared link stays visible and selectable).
  const cadences = React.useMemo(
    () =>
      refreshOptions
        ? REFRESH_OPTIONS.filter((o) => refreshOptions.includes(o.value) || o.value === refresh)
        : REFRESH_OPTIONS,
    [refreshOptions, refresh],
  );
  const calendarRanges: readonly TimeRange[] = calendar === true ? CALENDAR_PRESETS : calendar || [];
  const twoColumns = calendarRanges.length > 0;

  const triggerH = size === 'sm' ? 'h-8' : 'h-9';
  const refreshLabel = REFRESH_OPTIONS.find((option) => option.value === refresh)?.label ?? refresh;
  const refreshTriggerLabel = REFRESH_TRIGGER_LABEL[refresh] ?? refreshLabel;
  const rangeLabel = chrome === 'command' ? shortRangeLabel(value.label) : value.label;
  // A long range's own phone-width form (below `sm`), when it says something shorter.
  const narrowLabel = value.shortLabel && value.shortLabel !== value.label ? value.shortLabel : null;
  // The words on the trigger right now: the short form below `sm`, else the range as the
  // chrome writes it (the command chrome abbreviates "Last 24 hours" to "Last 24h").
  const narrowViewport = useMediaQuery(NARROW_VIEWPORT_QUERY);
  const shownLabel = narrowLabel !== null && narrowViewport ? narrowLabel : rangeLabel;
  // The whole range is a description and a tooltip whenever the trigger shows other words
  // for it. When it shows the whole range itself it has neither: a description would read
  // it a second time on every focus, and so would a title, which becomes the description
  // when it is not the name.
  const describeWholeRange = shownLabel !== value.label;
  const descriptionId = React.useId();
  const groupId = React.useId();
  const isActive = (p: TimeRange) => p.from === value.from && p.to === value.to;
  const customActive =
    custom && !presets.some(isActive) && !calendarRanges.some(isActive) && isAbsolute(value.from);

  return (
    <div className={cn('inline-flex min-w-0 max-w-full items-center gap-2', className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          {/* The trigger never runs past its container (closing QA qa2-02: a linked
              window's label ran 16px past a phone's right gutter): it shrinks, its label
              truncates as a last resort, and a page gives a long range a `shortLabel`
              for phone widths.

              WCAG 2.5.3 (Label in Name): the name starts with the exact words the
              trigger shows, then says what they are ("Last 24h, time range"), for every
              range and chrome, so a voice user can say what they see. Of the short and
              full labels CSS shows one, and the name follows the same `sm` edge. An
              explicit name rather than screen reader text after the label: a browser
              puts a space between the label and an absolutely positioned suffix, which
              would read "Last 24h , time range". When the trigger shows other words for
              the range (the command chrome's "Last 24h", a short form below `sm`), the
              whole range is its description and its tooltip. */}
          <Button
            variant="outline"
            size={size === 'sm' ? 'sm' : 'default'}
            className={cn('min-w-0 max-w-full gap-2', QUIET_CHROME)}
            aria-label={timeRangeTriggerName(shownLabel)}
            aria-describedby={describeWholeRange ? descriptionId : undefined}
            title={describeWholeRange ? value.label : undefined}
            data-range-custom={customActive || undefined}
          >
            <Clock className="text-muted-foreground" aria-hidden="true" />
            {narrowLabel ? (
              <>
                <span className="min-w-0 truncate tabular-nums sm:hidden" data-range-label="short">
                  {narrowLabel}
                </span>
                <span className="hidden min-w-0 truncate tabular-nums sm:block" data-range-label="full">
                  {rangeLabel}
                </span>
              </>
            ) : (
              <span className="min-w-0 truncate tabular-nums">{rangeLabel}</span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          aria-label="Time range"
          className={cn('flex flex-col gap-3 p-3', twoColumns || custom ? 'w-96 max-w-[calc(100vw-2rem)]' : 'w-64')}
        >
          <div className={cn(twoColumns && 'grid grid-cols-2 gap-3')}>
            <div className="flex min-w-0 flex-col">
              <div id={`${groupId}-quick`} className="mb-2 text-xs font-medium text-muted-foreground">
                Quick ranges
              </div>
              {/* A labelled GROUP of plain buttons, NOT a listbox/option composite (each
                  button is its own tab stop with Enter/Space activation and there is no
                  roving-tabindex/arrow navigation, so `listbox`/`option` would mis-announce
                  the interaction model). `aria-current` marks the active range for AT. */}
              <div role="group" aria-labelledby={`${groupId}-quick`} className="flex flex-col gap-1">
                {presets.map((p) => (
                  <RangeButton
                    key={`${p.from}|${p.to}`}
                    range={p}
                    active={isActive(p)}
                    hint={showCodes && !twoColumns ? p.from : undefined}
                    onPick={pick}
                  />
                ))}
              </div>
            </div>
            {twoColumns ? (
              <div className="flex min-w-0 flex-col">
                <div id={`${groupId}-calendar`} className="mb-2 text-xs font-medium text-muted-foreground">
                  Calendar ranges
                </div>
                <div role="group" aria-labelledby={`${groupId}-calendar`} className="flex flex-col gap-1">
                  {calendarRanges.map((p) => (
                    <RangeButton key={`${p.from}|${p.to}`} range={p} active={isActive(p)} onPick={pick} />
                  ))}
                </div>
              </div>
            ) : null}
          </div>
          {custom ? (
            <div className="border-t border-border pt-3">
              <CustomRangeForm value={value} zone={zone} current={customActive} days={custom === 'days'} onApply={pick} />
            </div>
          ) : null}
        </PopoverContent>
      </Popover>
      {describeWholeRange ? (
        <span id={descriptionId} hidden>
          {value.label}
        </span>
      ) : null}

      {onRefreshChange ? (
        <Select value={refresh} onValueChange={(v) => onRefreshChange(v as RefreshValue)}>
          <SelectTrigger
            aria-label={REFRESH_TRIGGER_NAME[refresh] ?? `${refreshTriggerLabel}, auto-refresh`}
            // Keep the selected cadence visible at every width now that the separate
            // manual-refresh button owns the sole refresh glyph. Led by its timer icon
            // (Round 19), or by the live pulse while Live.
            className={cn('w-28 gap-1.5 px-2', triggerH, QUIET_CHROME)}
          >
            <span className="!inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap">
              {refresh === 'live' ? (
                <span
                  className="block size-2 shrink-0 animate-pulse rounded-full bg-success ring-2 ring-success/20 motion-reduce:animate-none"
                  aria-hidden="true"
                  // A live marker (Round 21, UIL L11): it shows Live is on, not a wait.
                  data-live-marker=""
                />
              ) : (
                <Timer className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" data-refresh-icon="" />
              )}
              {refreshTriggerLabel}
            </span>
          </SelectTrigger>
          <SelectContent>
            {cadences.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                <span className="inline-flex items-center gap-2">
                  {o.value === 'live' ? (
                    <span
                      className="h-2 w-2 animate-pulse rounded-full bg-success ring-2 ring-success/20 motion-reduce:animate-none"
                      aria-hidden="true"
                      data-live-marker=""
                    />
                  ) : null}
                  {o.label}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      {lastRefreshedMs != null ? (
        <span className="hidden whitespace-nowrap text-xs text-muted-foreground tabular-nums sm:inline">
          · {formatStamp(lastRefreshedMs, { zone, seconds: false })}
        </span>
      ) : null}
    </div>
  );
}
TimeRangePicker.displayName = 'TimeRangePicker';

function noop() {
  /* no-op */
}

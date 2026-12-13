/**
 * Dates on runbook surfaces (Round 14, SPEC §4.10.5, §4.10.12): "29 Oct 2026", the review
 * due words ("in 4 days", "Due today", "Overdue") and a short published stamp. Times are
 * shown in the viewer's display zone. Pure helpers with an injectable clock for tests.
 *
 * Review dates are compared by calendar day in the viewer's zone, so a review due at
 * 00:30 tomorrow reads "in 1 day" at 23:00 today, never "Due today".
 */

import { currentViewerZone, formatDay as formatDayIn } from '@/lib/time';

const DAY_MS = 86_400_000;

function parse(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/** Local midnight of the day holding `ms`. */
function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * Whole calendar days from `now` to `ms` in the viewer's zone: 0 the same day, 1 tomorrow,
 * -1 yesterday. Rounded, so a day that is 23 or 25 hours long (a clock change) still counts
 * as one.
 */
export function calendarDaysFrom(ms: number, now: number): number {
  return Math.round((startOfDay(ms) - startOfDay(now)) / DAY_MS);
}

/**
 * "29 Oct 2026" in the viewer's time zone (Round 19: through `@/lib/time`, the one time module,
 * so a runbook date reads like every other date in the Console); the stored text when it is
 * not a date; "" when absent.
 */
export function formatDay(iso: string | null | undefined): string {
  const ms = parse(iso);
  if (ms === null) return iso ?? '';
  return formatDayIn(ms, { zone: currentViewerZone() });
}

const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * An operator day (`YYYY-MM-DD`: a trial day, a projected day, the last day of sampling) as
 * "12 Dec 2026". A calendar date names no instant, so it is printed as the date it names and
 * never moved into the viewer's zone (read as UTC midnight and shown west of UTC, it would read
 * a day early). `year: 'auto'` leaves the current year out ("12 Dec"). Anything that is not a
 * bare date goes through `formatDay`; "" when absent.
 */
export function formatCalendarDay(
  day: string | null | undefined,
  opts: { year?: 'always' | 'auto'; now?: number } = {},
): string {
  if (!day) return '';
  if (!CALENDAR_DAY.test(day)) return formatDay(day);
  if (Number.isNaN(Date.parse(`${day}T00:00:00Z`))) return day;
  return formatDayIn(`${day}T00:00:00Z`, { zone: 'utc', year: opts.year ?? 'always', now: opts.now });
}

export type ReviewDue = 'overdue' | 'today' | 'soon' | 'later';

/** Where a review date stands against `now` by calendar day: overdue, today, within 14 days, or later. */
export function reviewDueState(iso: string | null | undefined, now: number = Date.now()): ReviewDue | null {
  const ms = parse(iso);
  if (ms === null) return null;
  const days = calendarDaysFrom(ms, now);
  if (days < 0) return 'overdue';
  if (days === 0) return 'today';
  if (days <= 14) return 'soon';
  return 'later';
}

/** "Overdue", "Due today", "in 4 days", "in 1 day"; "" when there is no date. */
export function reviewDueWords(iso: string | null | undefined, now: number = Date.now()): string {
  const ms = parse(iso);
  if (ms === null) return '';
  const days = calendarDaysFrom(ms, now);
  if (days < 0) return 'Overdue';
  if (days === 0) return 'Due today';
  return `in ${days.toLocaleString()} ${days === 1 ? 'day' : 'days'}`;
}

/** True when a review is due now or overdue (the library's Needs attention count). */
export function isReviewDue(iso: string | null | undefined, now: number = Date.now()): boolean {
  const state = reviewDueState(iso, now);
  return state === 'overdue' || state === 'today';
}

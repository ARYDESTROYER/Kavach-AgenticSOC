/**
 * Round 19 (EVT SPEC 5.9): Live, the explorer's tail. Every 5 seconds while the tab is
 * visible and the window ends now, it asks for the events at or after the newest row held
 * (`since`); new rows go on top, deduplicated by key, and a gap the 200-row answer could not
 * show is marked. Pure helpers; the polling lives in the explorer.
 */
import type { LogExploreRow } from '@/lib/types-logs';

/** Why Live is off for a window fixed in the past (moved from the Round 18 Logs sheet). */
export const LIVE_TAIL_FIXED_WINDOW_REASON =
  'This linked window is fixed in the past, so it never changes. Pick a time range to follow new events.';

/** Why Live is off while the rows read oldest first (it adds the newest events on top). */
export const LIVE_ASCENDING_REASON = 'Live adds the newest events on top, so it runs with Newest first.';

/** How often Live asks for new events. */
export const LIVE_INTERVAL_MS = 5_000;
/** Rows held while Live runs (the oldest leave first). */
export const LIVE_HELD_MAX = 2_000;
/** Failed polls in a row before Live stops. */
export const LIVE_MAX_FAILURES = 3;

/** Whether a window follows now (`to` is `now`, or a relative bound ending now). */
export function windowEndsNow(to: string): boolean {
  return to === 'now';
}

/** The key that names an event across sources. */
export function liveKey(row: LogExploreRow): string {
  return `${row.source_id}\u001f${row.index ?? ''}\u001f${row.id}`;
}

/** New rows first (newest first, deduplicated against the held rows), capped. */
export function prependLive(
  held: readonly LogExploreRow[],
  fresh: readonly LogExploreRow[],
  cap = LIVE_HELD_MAX,
): { rows: LogExploreRow[]; added: number; dropped: number } {
  const seen = new Set(held.map(liveKey));
  const added = fresh.filter((row) => !seen.has(liveKey(row)));
  const merged = [...added, ...held];
  const dropped = Math.max(0, merged.length - cap);
  return { rows: dropped ? merged.slice(0, cap) : merged, added: added.length, dropped };
}

/** "about 1.2 events a second": two significant figures. */
export function liveRate(count: number, seconds: number): string {
  if (seconds <= 0) return '0';
  const rate = count / seconds;
  if (rate === 0) return '0';
  return Number(rate.toPrecision(2)).toLocaleString('en-US');
}

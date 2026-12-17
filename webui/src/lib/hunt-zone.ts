/**
 * The daily event review's own time zone (Round 20, HUNT SPEC 6.2, 6.4). The review runs at
 * a local time in an IANA zone the plan names ("Europe/London"), which is neither the viewer's
 * zone nor UTC, so `@/lib/time` (local or UTC, by design) cannot read it. This module reads
 * the calendar date and the time of day in such a zone, and the IANA names the browser knows,
 * for the Schedule tab and the enable dialog. Nothing here formats an instant for display: the
 * review's dates and times are printed as days and `HH:MM` with the zone named beside them.
 * Lazy only (the Hunts chunk).
 */

/** The calendar date ("2026-12-16"), the time ("05:59") and the weekday (0 Sunday) in `zone`. */
export function zoneNow(zone: string, now: number = Date.now()): { date: string; time: string; weekday: number } | null {
  try {
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const parts = Object.fromEntries(fmt.formatToParts(new Date(now)).map((p) => [p.type, p.value]));
    const date = `${parts.year}-${parts.month}-${parts.day}`;
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    return { date, time: `${parts.hour}:${parts.minute}`, weekday };
  } catch {
    return null;
  }
}

/** Whether the browser knows `zone` as an IANA time zone. */
export function isKnownZone(zone: string): boolean {
  return zoneNow(zone) !== null;
}

/** The IANA zone names the browser knows (UTC first), or a short list where it cannot say. */
export function knownZones(): string[] {
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone');
    if (supported?.length) return ['UTC', ...supported.filter((z) => z !== 'UTC')];
  } catch {
    /* fall through */
  }
  return ['UTC', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Asia/Kolkata', 'Asia/Singapore', 'Australia/Sydney'];
}

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The first scheduled review after turning it on now (HUNT-D35: enabling never looks back):
 * the next `localTime` in `zone` on an allowed weekday, and the day it reviews (the day
 * before). `null` when the zone cannot be read or no day is allowed.
 */
export function firstFire(
  localTime: string,
  zone: string,
  days: readonly string[],
  now: number = Date.now(),
): { fireDate: string; reviewedDate: string; local: string } | null {
  const here = zoneNow(zone, now);
  if (!here || !days.length) return null;
  for (let i = 0; i < 8; i += 1) {
    const date = addDays(here.date, i);
    const weekday = DAY_KEYS[(here.weekday + i) % 7];
    if (!days.includes(weekday)) continue;
    if (i === 0 && here.time >= localTime) continue;
    return { fireDate: date, reviewedDate: addDays(date, -1), local: `${date} ${localTime}` };
  }
  return null;
}

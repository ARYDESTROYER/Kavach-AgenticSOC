/**
 * `@/lib/time` (Round 19 UIF): one order, one zone policy, the zone always printed.
 *
 * The local-zone cases hold in any host zone (see the note in that block).
 */
import { describe, expect, it, vi } from 'vitest';

import {
  addMonths,
  DEFAULT_VIEWER_ZONE,
  formatClock,
  formatDay,
  formatDayTime,
  formatEventTime,
  formatRange,
  formatRelative,
  fromZonedInput,
  localZoneName,
  offsetLabel,
  otherZoneText,
  startOfDay,
  startOfMonth,
  startOfWeek,
  timeHeader,
  toMs,
  toZonedParts,
  zoneLabel,
  zoneName,
} from '../time';
import { DASH } from '../format';

const AT = '2026-12-12T21:26:31.042Z'; // a Saturday
const AT_MS = Date.parse(AT);

describe('toMs', () => {
  it('reads ISO strings, epoch milliseconds (number or digits) and dates', () => {
    expect(toMs(AT)).toBe(AT_MS);
    expect(toMs(AT_MS)).toBe(AT_MS);
    expect(toMs(String(AT_MS))).toBe(AT_MS);
    expect(toMs(new Date(AT_MS))).toBe(AT_MS);
  });
  it('gives null for anything missing or unparseable', () => {
    for (const bad of [null, undefined, '', '   ', 'not a date', Number.NaN, new Date('nope')]) {
      expect(toMs(bad as never)).toBeNull();
    }
  });
});

describe('UTC formatting', () => {
  it('prints an event instant in ISO order with the zone', () => {
    expect(formatEventTime(AT, { zone: 'utc' })).toBe('2026-12-12 21:26:31 UTC');
    expect(formatEventTime(AT, { zone: 'utc', ms: true })).toBe('2026-12-12 21:26:31.042 UTC');
  });
  it('prints a clock, a day and a day with time', () => {
    expect(formatClock(AT, { zone: 'utc' })).toBe('21:26:31');
    expect(formatClock(AT, { zone: 'utc', seconds: false })).toBe('21:26');
    expect(formatDay(AT, { zone: 'utc' })).toBe('12 Dec 2026');
    expect(formatDay(AT, { zone: 'utc', year: 'auto', now: AT_MS })).toBe('12 Dec');
    expect(formatDay(AT, { zone: 'utc', year: 'auto', now: Date.parse('2027-01-02T00:00:00Z') })).toBe('12 Dec 2026');
    expect(formatDayTime(AT, { zone: 'utc' })).toBe('12 Dec 2026, 21:26 UTC');
  });
  it('prints a range with the zone once', () => {
    expect(formatRange('2026-12-12T09:00:00Z', '2026-12-12T17:00:00Z', { zone: 'utc' })).toBe(
      '12 Dec 2026, 09:00 to 17:00 UTC',
    );
    expect(formatRange('2026-12-10T09:00:00Z', '2026-12-12T17:00:00Z', { zone: 'utc' })).toBe(
      '10 Dec, 09:00 to 12 Dec 2026, 17:00 UTC',
    );
    expect(formatRange('2025-12-30T09:00:00Z', '2026-01-02T17:00:00Z', { zone: 'utc' })).toBe(
      '30 Dec 2025, 09:00 to 2 Jan 2026, 17:00 UTC',
    );
    expect(formatRange('2025-12-30T09:00:00Z', '2026-01-02T17:00:00Z', { zone: 'utc', compact: true })).toBe(
      '30 Dec, 09:00 to 2 Jan, 17:00 UTC',
    );
  });
  it('names the zone in a header and in prose', () => {
    expect(zoneLabel('utc')).toBe('UTC');
    expect(zoneName('utc')).toBe('UTC');
    expect(timeHeader('Time', 'utc')).toBe('Time (UTC)');
  });
  it('gives the dash, never "Invalid Date", for a bad value', () => {
    for (const fn of [formatEventTime, formatClock, formatDay, formatDayTime, formatRelative]) {
      expect(fn('garbage' as never)).toBe(DASH);
      expect(fn(null as never)).toBe(DASH);
    }
    expect(formatRange('x', AT)).toBe(DASH);
    expect(otherZoneText(null, 'utc')).toBe('');
  });
  it('defaults to the local zone', () => {
    expect(DEFAULT_VIEWER_ZONE).toBe('local');
  });
});

describe('relative time', () => {
  const now = AT_MS;
  it('reads past and future in the compact grammar', () => {
    expect(formatRelative(now - 10_000, { now })).toBe('just now');
    expect(formatRelative(now - 5 * 60_000, { now })).toBe('5m ago');
    expect(formatRelative(now - 3 * 3_600_000, { now })).toBe('3h ago');
    expect(formatRelative(now - 2 * 86_400_000, { now })).toBe('2d ago');
    expect(formatRelative(now - 120 * 86_400_000, { now })).toBe('4mo ago');
    expect(formatRelative(now - 800 * 86_400_000, { now })).toBe('2y ago');
    expect(formatRelative(now + 10_000, { now })).toBe('in <1m');
    expect(formatRelative(now + 5 * 60_000, { now })).toBe('in 5m');
    expect(formatRelative(now + 3 * 3_600_000, { now })).toBe('in 3h');
  });
});

describe('local zone', () => {
  // Vitest runs files in worker threads, where `process.env.TZ` cannot be changed, so the
  // local cases are written against the host's own zone (whatever CI runs in) and the
  // offset grammar is pinned through the pure `offsetLabel`.
  const pad = (n: number) => String(n).padStart(2, '0');
  const d = new Date(AT_MS);
  const label = offsetLabel(-d.getTimezoneOffset());

  it('prints offsets east and west of UTC, with half hours', () => {
    expect(offsetLabel(0)).toBe('UTC+0');
    expect(offsetLabel(60)).toBe('UTC+1');
    expect(offsetLabel(330)).toBe('UTC+5:30');
    expect(offsetLabel(-240)).toBe('UTC-4');
    expect(offsetLabel(-570)).toBe('UTC-9:30');
    expect(zoneLabel('local', AT)).toBe(label);
  });
  it('prints the instant in the device zone with its offset', () => {
    const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
      d.getMinutes(),
    )}:${pad(d.getSeconds())} ${label}`;
    expect(formatEventTime(AT, { zone: 'local' })).toBe(local);
    expect(formatEventTime(AT)).toBe(local);
    expect(timeHeader('Time', 'local', AT)).toBe(`Time (${label})`);
    expect(zoneName('local')).toBe(localZoneName());
    expect(localZoneName().length).toBeGreaterThan(0);
  });
  it('puts the other zone in the tooltip text', () => {
    expect(otherZoneText(AT, 'local')).toBe('In UTC: 2026-12-12 21:26:31 UTC');
    expect(otherZoneText(AT, 'utc')).toBe(`In local time (${localZoneName()}): ${formatEventTime(AT, { zone: 'local' })}`);
  });
  it('starts days, weeks (Monday) and months in the zone', () => {
    expect(startOfDay(AT, 'local')).toBe(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime());
    expect(new Date(startOfDay(AT, 'utc')).toISOString()).toBe('2026-12-12T00:00:00.000Z');
    // Saturday 12 Dec (UTC) is in the week that starts on Monday 7 Dec.
    expect(new Date(startOfWeek(AT, 'utc')).toISOString()).toBe('2026-12-07T00:00:00.000Z');
    expect(new Date(startOfWeek('2026-12-07T00:00:00Z', 'utc')).toISOString()).toBe('2026-12-07T00:00:00.000Z');
    expect(new Date(startOfWeek('2026-12-13T23:59:00Z', 'utc')).toISOString()).toBe('2026-12-07T00:00:00.000Z');
    expect(new Date(startOfWeek(startOfDay(AT, 'local'), 'local')).getDay()).toBe(1);
    expect(new Date(startOfMonth(AT, 'utc')).toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(new Date(startOfMonth(AT, 'local')).getDate()).toBe(1);
  });
  it('round-trips the date and time fields in either zone', () => {
    expect(toZonedParts(AT, 'utc')).toEqual({ date: '2026-12-12', time: '21:26' });
    const parts = toZonedParts(AT, 'local');
    expect(parts).toEqual({
      date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
    });
    expect(new Date(fromZonedInput(parts.date, parts.time, 'local') as number).toISOString()).toBe(
      '2026-12-12T21:26:00.000Z',
    );
    expect(new Date(fromZonedInput('2026-12-12', '21:26', 'utc') as number).toISOString()).toBe(
      '2026-12-12T21:26:00.000Z',
    );
  });
  it('names each end of a range whose ends sit on different offsets (daylight saving)', () => {
    const july = Date.parse('2026-07-01T12:00:00Z');
    const spy = vi
      .spyOn(Date.prototype, 'getTimezoneOffset')
      .mockImplementation(function (this: Date) {
        return this.getTime() < Date.parse('2026-11-01T06:00:00Z') ? 240 : 300;
      });
    try {
      expect(zoneLabel('local', july)).toBe('UTC-4');
      expect(zoneLabel('local', '2026-12-01T12:00:00Z')).toBe('UTC-5');
      expect(formatRange('2026-10-31T12:00:00Z', '2026-11-02T12:00:00Z', { zone: 'local' })).toMatch(
        / UTC-4 to 2 Nov 2026, \d\d:\d\d UTC-5$/,
      );
    } finally {
      spy.mockRestore();
    }
  });
});

describe('date-time fields', () => {
  it('refuses a reading that does not exist', () => {
    expect(fromZonedInput('2026-02-30', '10:00', 'utc')).toBeNull();
    expect(fromZonedInput('2026-13-01', '10:00', 'utc')).toBeNull();
    expect(fromZonedInput('2026-12-12', '24:00', 'utc')).toBeNull();
    expect(fromZonedInput('12/12/2026', '10:00', 'utc')).toBeNull();
    expect(fromZonedInput('2026-12-12', 'ten', 'utc')).toBeNull();
  });
  it('reads an empty time as midnight', () => {
    expect(new Date(fromZonedInput('2026-12-12', '', 'utc') as number).toISOString()).toBe('2026-12-12T00:00:00.000Z');
  });
});

describe('calendar months', () => {
  it('moves by calendar months and clamps the day', () => {
    expect(new Date(addMonths('2026-03-31T10:00:00Z', -1, 'utc')).toISOString()).toBe('2026-02-28T10:00:00.000Z');
    expect(new Date(addMonths('2026-12-12T21:26:31Z', 1, 'utc')).toISOString()).toBe('2027-01-12T21:26:31.000Z');
  });
});

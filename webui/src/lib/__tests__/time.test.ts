/**
 * `@/lib/time` (Round 19 UIF): one order, one zone policy, the zone always printed.
 *
 * The local-zone cases hold in any host zone (see the note in that block). Real daylight
 * saving cases, which need a pinned zone, are in `TimeRangePicker.dst.tz.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  addDays,
  addMonths,
  applyViewerZone,
  currentViewerZone,
  DEFAULT_VIEWER_ZONE,
  formatClock,
  formatDay,
  formatDayTime,
  formatEventTime,
  formatRange,
  formatRelative,
  formatTimestamp,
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
import { DASH, formatTimestamp as formatTimestampFromFormat } from '../format';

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
  });
  it('gives the phone a form that shows whole and ends in the zone', () => {
    // Within one day the times stay; a longer window names its days (the full form has the
    // times); years are dropped.
    expect(formatRange('2026-12-12T09:00:00Z', '2026-12-12T17:00:00Z', { zone: 'utc', compact: true })).toBe(
      '12 Dec, 09:00 to 17:00 UTC',
    );
    expect(formatRange('2026-12-10T09:00:00Z', '2026-12-12T17:30:00Z', { zone: 'utc', compact: true })).toBe(
      '10 to 12 Dec, UTC',
    );
    expect(formatRange('2026-11-30T09:00:00Z', '2026-12-02T17:00:00Z', { zone: 'utc', compact: true })).toBe(
      '30 Nov to 2 Dec, UTC',
    );
    expect(formatRange('2025-12-30T09:00:00Z', '2026-01-02T17:00:00Z', { zone: 'utc', compact: true })).toBe(
      '30 Dec to 2 Jan, UTC',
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
      // Only the zone labels: the day and clock parts still come from the host zone, which
      // this mock does not move (UIF-R5: an exact day failed east of UTC+12).
      expect(formatRange('2026-10-31T12:00:00Z', '2026-11-02T12:00:00Z', { zone: 'local' })).toMatch(
        / UTC-4 to .* UTC-5$/,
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

describe('calendar months and days', () => {
  it('moves by calendar months and clamps the day', () => {
    expect(new Date(addMonths('2026-03-31T10:00:00Z', -1, 'utc')).toISOString()).toBe('2026-02-28T10:00:00.000Z');
    expect(new Date(addMonths('2026-12-12T21:26:31Z', 1, 'utc')).toISOString()).toBe('2027-01-12T21:26:31.000Z');
  });
  it('moves by calendar days at the same wall-clock time', () => {
    expect(new Date(addDays('2026-12-12T21:26:31.042Z', -1, 'utc')).toISOString()).toBe('2026-12-11T21:26:31.042Z');
    expect(new Date(addDays('2026-02-27T10:00:00Z', 2, 'utc')).toISOString()).toBe('2026-03-01T10:00:00.000Z');
    const local = addDays(AT, -7, 'local');
    const d = new Date(AT_MS);
    const back = new Date(local);
    expect([back.getHours(), back.getMinutes(), back.getSeconds()]).toEqual([d.getHours(), d.getMinutes(), d.getSeconds()]);
  });
});

describe('formatTimestamp: a stored time in the viewer zone (UIF-D2)', () => {
  afterEach(() => {
    delete document.documentElement.dataset.viewerZone;
  });
  it('reads the zone the prefs provider stamps on <html>, local by default', () => {
    expect(currentViewerZone()).toBe('local');
    expect(formatTimestamp(AT)).toBe(formatDayTime(AT, { zone: 'local' }));
    applyViewerZone('utc');
    expect(document.documentElement.dataset.viewerZone).toBe('utc');
    expect(currentViewerZone()).toBe('utc');
    expect(formatTimestamp(AT)).toBe('12 Dec 2026, 21:26 UTC');
    document.documentElement.dataset.viewerZone = 'mars';
    expect(currentViewerZone()).toBe('local');
  });
  it('keeps its old contract: the dash when missing, the input when unparseable', () => {
    expect(formatTimestamp(undefined)).toBe(DASH);
    expect(formatTimestamp('')).toBe(DASH);
    expect(formatTimestamp('not a time')).toBe('not a time');
  });
  it('is the one @/lib/format re-exports', () => {
    expect(formatTimestampFromFormat).toBe(formatTimestamp);
  });
});

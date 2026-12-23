/**
 * One zone spelling and the stamp density (Round 21 UIG2-D2 and UIG2-D3).
 *
 * An offset of zero prints "UTC" for every viewer, the local preference included; a local
 * zone off zero keeps its offset. A `*.tz.test.ts` file runs in a child process
 * (`poolMatchGlobs` in vitest.config.ts), where setting `process.env.TZ` at run time changes
 * the zone `Date` uses, so each case pins its own zone and the first proves the pin took.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import {
  formatDayTime,
  formatRange,
  formatStamp,
  localZoneName,
  otherZoneText,
  stampIsClock,
  timeHeader,
  zoneLabel,
} from '@/lib/time';

const ORIGINAL_TZ = process.env.TZ;
const pin = (zone: string) => {
  process.env.TZ = zone;
};
afterEach(() => pin('UTC'));
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

const JAN = Date.UTC(2026, 0, 15, 12, 0);
const JUL = Date.UTC(2026, 6, 15, 12, 0);

describe('the zone pin', () => {
  it('takes effect in this process (otherwise every case below proves nothing)', () => {
    pin('Europe/London');
    expect(new Date(JAN).getTimezoneOffset()).toBe(0);
    expect(new Date(JUL).getTimezoneOffset()).toBe(-60);
    pin('Asia/Kolkata');
    expect(new Date(JAN).getTimezoneOffset()).toBe(-330);
  });
});

describe('one zone spelling', () => {
  it('offset zero prints UTC for the local preference', () => {
    pin('Europe/London');
    expect(zoneLabel('local', JAN)).toBe('UTC');
    expect(formatDayTime(JAN, { zone: 'local' })).toBe('15 Jan 2026, 12:00 UTC');
    expect(timeHeader('Time', 'local', JAN)).toBe('Time (UTC)');
    expect(formatDayTime(JAN, { zone: 'local' })).not.toMatch(/UTC\+0/);
  });

  it('summer prints its offset', () => {
    pin('Europe/London');
    expect(zoneLabel('local', JUL)).toBe('UTC+1');
    expect(formatDayTime(JUL, { zone: 'local' })).toBe('15 Jul 2026, 13:00 UTC+1');
  });

  it('half-hour offsets keep their minutes', () => {
    pin('Asia/Kolkata');
    expect(zoneLabel('local', JAN)).toBe('UTC+5:30');
    expect(timeHeader('Time', 'local', JAN)).toBe('Time (UTC+5:30)');
  });

  it('a range across a clock change names each end', () => {
    pin('Europe/London');
    // 29 Mar 2026: the clocks go forward at 01:00 UTC.
    const from = Date.UTC(2026, 2, 29, 0, 0);
    const to = Date.UTC(2026, 2, 29, 3, 0);
    expect(formatRange(from, to, { zone: 'local' })).toBe('29 Mar, 00:00 UTC to 29 Mar 2026, 04:00 UTC+1');
  });

  it('the other zone line always names the other zone', () => {
    pin('Europe/London');
    const line = otherZoneText(JAN, 'utc');
    expect(line).toBe(`In local time (${localZoneName()}): 2026-01-15 12:00:00 UTC`);
    expect(line).not.toBe('');
    expect(otherZoneText(JAN, 'local')).toBe('In UTC: 2026-01-15 12:00:00 UTC');
  });
});

describe('the stamp density', () => {
  // Tuesday 22 Dec 2026, 20:00 UTC.
  const NOW = Date.UTC(2026, 11, 22, 20, 0);

  it('the stamp is the time of day today and the record form otherwise', () => {
    pin('UTC');
    const today = Date.UTC(2026, 11, 22, 18, 50, 13);
    expect(formatStamp(today, { zone: 'utc', now: NOW })).toBe('18:50:13 UTC');
    expect(formatStamp(today, { zone: 'utc', now: NOW, seconds: false })).toBe('18:50 UTC');
    const yesterday = Date.UTC(2026, 11, 21, 18, 50, 13);
    expect(formatStamp(yesterday, { zone: 'utc', now: NOW })).toBe('21 Dec 2026, 18:50 UTC');
    // The Overview's old last-refreshed case (moved from TimeRangePicker.round19.test.tsx).
    const refreshed = Date.UTC(2026, 11, 12, 9, 5);
    expect(formatStamp(refreshed, { zone: 'utc', now: refreshed, seconds: false })).toBe('09:05 UTC');
    pin('Asia/Kolkata');
    expect(formatStamp(refreshed, { zone: 'local', now: refreshed, seconds: false })).toBe('14:35 UTC+5:30');
  });

  it('missing input is the dash and never a clock', () => {
    expect(formatStamp(null)).toBe('\u2014');
    expect(stampIsClock(undefined)).toBe(false);
  });

  it('stampIsClock turns at midnight in the zone', () => {
    pin('Europe/London');
    const midnight = Date.UTC(2026, 11, 22, 0, 0, 0);
    expect(stampIsClock(midnight - 1000, { zone: 'local', now: NOW })).toBe(false);
    expect(stampIsClock(midnight, { zone: 'local', now: NOW })).toBe(true);
    pin('Asia/Kolkata');
    // Midnight in Kolkata on 23 Dec is 18:30 UTC on 22 Dec; now (20:00 UTC) is 01:30 on 23 Dec.
    const kolkataMidnight = Date.UTC(2026, 11, 22, 18, 30, 0);
    expect(stampIsClock(kolkataMidnight - 1000, { zone: 'local', now: NOW })).toBe(false);
    expect(stampIsClock(kolkataMidnight, { zone: 'local', now: NOW })).toBe(true);
    expect(formatStamp(kolkataMidnight - 1000, { zone: 'local', now: NOW })).toBe('22 Dec 2026, 23:59 UTC+5:30');
  });
});

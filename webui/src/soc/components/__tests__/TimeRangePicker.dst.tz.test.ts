/**
 * Calendar ranges across daylight saving changes, in real zones (Round 19 UIF review, UIF-R1
 * and UIF-R5).
 *
 * A `*.tz.test.ts` file runs in a child process (`poolMatchGlobs` in vitest.config.ts), where
 * setting `process.env.TZ` at run time changes the zone `Date` uses; in a worker thread it
 * would not, so the first test proves the pin took. Each case is the hour the old fixed
 * 86,400,000 ms day got wrong: the first hour after a 23-hour day (Yesterday was 47 hours, Last
 * week 335) and the last hour of a 25-hour day (Yesterday and Last week were empty).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { addDays, formatRange, formatTimestamp, zoneLabel } from '@/lib/time';

import { CALENDAR_PRESETS, PRESETS, parseDateMath, resolveRange, type TimeRange } from '../TimeRangePicker';

const ORIGINAL_TZ = process.env.TZ;
const preset = (label: string): TimeRange => {
  const hit = [...CALENDAR_PRESETS, ...PRESETS].find((p) => p.label === label);
  if (!hit) throw new Error(`no preset ${label}`);
  return hit;
};
const window = (label: string, nowIso: string) => {
  const { fromMs, toMs } = resolveRange(preset(label), Date.parse(nowIso), 'local');
  return { from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString(), hours: (toMs - fromMs) / 3_600_000 };
};
const pin = (zone: string) => {
  process.env.TZ = zone;
};

beforeAll(() => pin('America/New_York'));
afterEach(() => pin('America/New_York'));
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

describe('the zone pin', () => {
  it('takes effect in this process (otherwise every case below proves nothing)', () => {
    expect(new Date(Date.UTC(2026, 6, 1, 12)).getTimezoneOffset()).toBe(240);
    expect(new Date(Date.UTC(2026, 11, 1, 12)).getTimezoneOffset()).toBe(300);
  });
});

describe('calendar ranges in America/New_York', () => {
  // Monday 9 March 2026, 00:30 EDT: the first hour after Sunday 8 March, a 23-hour day.
  const AFTER_SHORT_DAY = '2026-03-09T04:30:00Z';
  // Sunday 1 November 2026, 23:30 EST: the last hour of a 25-hour day.
  const END_OF_LONG_DAY = '2026-11-02T04:30:00Z';

  it('Yesterday is the whole 23-hour Sunday, not two days', () => {
    expect(window('Yesterday', AFTER_SHORT_DAY)).toEqual({
      from: '2026-03-08T05:00:00.000Z',
      to: '2026-03-09T04:00:00.000Z',
      hours: 23,
    });
  });
  it('Last week is the Monday to Monday before, not two weeks', () => {
    expect(window('Last week', AFTER_SHORT_DAY)).toEqual({
      from: '2026-03-02T05:00:00.000Z',
      to: '2026-03-09T04:00:00.000Z',
      hours: 167,
    });
  });
  it('Today and This week start at local midnight on Monday 9 March', () => {
    expect(window('Today', AFTER_SHORT_DAY).from).toBe('2026-03-09T04:00:00.000Z');
    expect(window('This week', AFTER_SHORT_DAY).from).toBe('2026-03-09T04:00:00.000Z');
  });
  it('Yesterday is Saturday 31 October at the end of the 25-hour Sunday, never empty', () => {
    expect(window('Yesterday', END_OF_LONG_DAY)).toEqual({
      from: '2026-10-31T04:00:00.000Z',
      to: '2026-11-01T04:00:00.000Z',
      hours: 24,
    });
  });
  it('Last week is the week of 19 October, never empty', () => {
    expect(window('Last week', END_OF_LONG_DAY)).toEqual({
      from: '2026-10-19T04:00:00.000Z',
      to: '2026-10-26T04:00:00.000Z',
      hours: 168,
    });
  });
  it('Today is the whole 25-hour Sunday so far, and This month starts on 1 November', () => {
    expect(window('Today', END_OF_LONG_DAY)).toEqual({
      from: '2026-11-01T04:00:00.000Z',
      to: END_OF_LONG_DAY.replace('Z', '.000Z'),
      hours: 24.5,
    });
    expect(window('This month', END_OF_LONG_DAY).from).toBe('2026-11-01T04:00:00.000Z');
  });
  it('moves a day offset by calendar days and keeps fixed lengths for hours', () => {
    // now-1d from Monday 00:30 EDT is Sunday 00:30 EST (23 hours back), now-24h is 24 hours.
    expect(new Date(parseDateMath('now-1d', Date.parse(AFTER_SHORT_DAY), 'local') as number).toISOString()).toBe(
      '2026-03-08T05:30:00.000Z',
    );
    expect(new Date(parseDateMath('now-24h', Date.parse(AFTER_SHORT_DAY), 'local') as number).toISOString()).toBe(
      '2026-03-08T04:30:00.000Z',
    );
    expect(new Date(addDays('2026-10-31T12:00:00Z', 2, 'local')).toISOString()).toBe('2026-11-02T13:00:00.000Z');
    // In UTC a day is always 24 hours.
    expect(parseDateMath('now-1d', Date.parse(AFTER_SHORT_DAY), 'utc')).toBe(Date.parse(AFTER_SHORT_DAY) - 86_400_000);
  });
  it('prints each end of a window with its own offset', () => {
    expect(zoneLabel('local', '2026-07-01T12:00:00Z')).toBe('UTC-4');
    expect(zoneLabel('local', '2026-12-01T12:00:00Z')).toBe('UTC-5');
    expect(formatRange('2026-10-31T12:00:00Z', '2026-11-02T12:00:00Z', { zone: 'local' })).toBe(
      '31 Oct, 08:00 UTC-4 to 2 Nov 2026, 07:00 UTC-5',
    );
    expect(formatRange('2026-10-31T12:00:00Z', '2026-11-02T12:00:00Z', { zone: 'local', compact: true })).toBe(
      '31 Oct to 2 Nov, UTC-4 to UTC-5',
    );
  });
  it('formats a stored time in the local zone with its offset when no zone is stamped', () => {
    delete document.documentElement.dataset.viewerZone;
    expect(formatTimestamp('2026-12-12T21:26:31Z')).toBe('12 Dec 2026, 16:26 UTC-5');
    document.documentElement.dataset.viewerZone = 'utc';
    try {
      expect(formatTimestamp('2026-12-12T21:26:31Z')).toBe('12 Dec 2026, 21:26 UTC');
    } finally {
      delete document.documentElement.dataset.viewerZone;
    }
  });
});

describe('calendar ranges in Europe/London', () => {
  it('Yesterday and Last week stay whole at the end of the 25-hour Sunday', () => {
    pin('Europe/London');
    const now = '2026-10-25T23:30:00Z';
    expect(window('Yesterday', now)).toEqual({
      from: '2026-10-23T23:00:00.000Z',
      to: '2026-10-24T23:00:00.000Z',
      hours: 24,
    });
    expect(window('Last week', now)).toEqual({
      from: '2026-10-11T23:00:00.000Z',
      to: '2026-10-18T23:00:00.000Z',
      hours: 168,
    });
  });
});

describe('a half-hour zone', () => {
  it('prints Asia/Kolkata as UTC+5:30 and keeps a phone label whole', () => {
    pin('Asia/Kolkata');
    expect(zoneLabel('local', '2026-12-10T03:30:00Z')).toBe('UTC+5:30');
    expect(formatRange('2026-12-10T03:30:00Z', '2026-12-12T12:00:00Z', { zone: 'local', compact: true })).toBe(
      '10 to 12 Dec, UTC+5:30',
    );
    expect(formatRange('2026-12-10T03:30:00Z', '2026-12-10T11:30:00Z', { zone: 'local', compact: true })).toBe(
      '10 Dec, 09:00 to 17:00 UTC+5:30',
    );
  });
});

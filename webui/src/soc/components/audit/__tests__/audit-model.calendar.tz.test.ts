/**
 * Audit's calendar ranges are rounded in the viewer's zone (Round 19 UIX SPEC 5.7): the
 * Audit route rounds date math in UTC, so `serverBounds` resolves a bound with a rounding
 * (`now-1d/d`) to the ISO instant of the viewer's day and sends every other bound as
 * written. Runs in a child process with the zone pinned (`*.tz.test.ts`).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { absoluteRange, isRoundedBound, rangeLabel, rangePhrase, serverBounds } from '../audit-model';

const ORIGINAL_TZ = process.env.TZ;
// 25 Oct 2026, 01:30 UTC is already 07:00 on 25 Oct in Kolkata (UTC+5:30).
const NOW = Date.parse('2026-10-25T01:30:00Z');

beforeAll(() => {
  process.env.TZ = 'Asia/Kolkata';
});

afterAll(() => {
  process.env.TZ = ORIGINAL_TZ;
});

describe('Audit calendar ranges in the viewer zone', () => {
  it('runs in the pinned zone', () => {
    expect(new Date(NOW).getTimezoneOffset()).toBe(-330);
  });

  it('knows a rounded bound', () => {
    expect(isRoundedBound('now/d')).toBe(true);
    expect(isRoundedBound('now-1w/w')).toBe(true);
    expect(isRoundedBound('now-7d')).toBe(false);
    expect(isRoundedBound('2026-10-24T00:00:00Z')).toBe(false);
    expect(isRoundedBound(null)).toBe(false);
  });

  it('resolves Yesterday to the local day, not the UTC one', () => {
    const local = serverBounds({ from: 'now-1d/d', to: 'now/d' }, NOW, 'local');
    expect(local).toEqual({ from: '2026-10-23T18:30:00.000Z', to: '2026-10-24T18:30:00.000Z' });
    const utc = serverBounds({ from: 'now-1d/d', to: 'now/d' }, NOW, 'utc');
    expect(utc).toEqual({ from: '2026-10-24T00:00:00.000Z', to: '2026-10-25T00:00:00.000Z' });
  });

  it('sends a quick range and a custom instant as written', () => {
    expect(serverBounds({ from: 'now-7d', to: null }, NOW, 'local')).toEqual({ from: 'now-7d', to: null });
    expect(serverBounds({ from: '2026-10-20T09:00:00Z', to: '2026-10-21T17:00:00Z' }, NOW, 'local')).toEqual({
      from: '2026-10-20T09:00:00Z',
      to: '2026-10-21T17:00:00Z',
    });
  });

  it('resolves Today from the start of the local day to now', () => {
    const today = serverBounds({ from: 'now/d', to: null }, NOW, 'local');
    expect(today).toEqual({ from: '2026-10-24T18:30:00.000Z', to: null });
  });

  it('names a calendar range in words and keeps the export window in the same zone', () => {
    expect(rangeLabel({ from: 'now-1d/d', to: 'now/d' }, NOW, 'local')).toBe('Yesterday');
    expect(rangePhrase({ from: 'now-1w/w', to: 'now/w' }, NOW, 'local')).toBe('last week');
    const range = absoluteRange({ from: 'now-1d/d', to: 'now/d' }, NOW, 'local');
    expect(range).toMatchObject({ from: '2026-10-23T18:30:00Z', to: '2026-10-24T18:30:00Z' });
  });
});

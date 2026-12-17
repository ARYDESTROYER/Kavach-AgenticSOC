/**
 * Review of the Round 20 integration (CX-8): the chat's chart labels write a day as the rest
 * of the Console does (`@/lib/time`): day first ("9 Dec"), and "to" between the ends of a
 * range, never a dash. They were month first ("Dec 9") and joined their ends with an en
 * dash, beside table cells that read "16 Dec 21:59:07".
 */
import { describe, expect, it } from 'vitest';

import { bucketRangeLabel, shortCalendarLabel, shortTimeLabel, utcDay, weekFullLabel, xRangeLabel } from '../format';

const DASHES = /[\u2013\u2014]/;

describe('chat chart day labels (CX-8)', () => {
  it('writes a day first', () => {
    expect(utcDay(Date.UTC(2026, 11, 9))).toBe('9 Dec');
    expect(shortTimeLabel('2026-12-09T00:00:00Z', '1d')).toBe('9 Dec');
    expect(shortCalendarLabel('10 Oct 2026', '1d')).toBe('10 Oct');
    expect(weekFullLabel('W31 2026 (from 1 Aug)')).toBe('Week of 27 Jul (W31 2026) (from 1 Aug)');
  });

  it('joins a range with "to", never a dash', () => {
    const hours = bucketRangeLabel('2026-12-09T18:00:00Z', '6h');
    expect(hours).toBe('9 Dec, 18:00 to 24:00 UTC');
    const days = bucketRangeLabel('2026-12-09T00:00:00Z', '1w');
    expect(days).toBe('9 Dec to 15 Dec');
    const across = bucketRangeLabel('2026-12-09T23:00:00Z', '6h');
    expect(across).toBe('9 Dec, 23:00 to 10 Dec, 05:00 UTC');
    for (const label of [hours, days, across]) expect(label).not.toMatch(DASHES);
    const x = { kind: 'time' as const, values: ['2026-09-23', '2026-10-07'], bucket: '1d' as const };
    expect(xRangeLabel(x, 0, 1)).toBe('23 Sep to 7 Oct');
    const weeks = { kind: 'time' as const, values: ['a', 'b'], bucket: '1w' as const, labels: ['W14 2026', 'W17 2026'] };
    expect(xRangeLabel(weeks, 0, 1)).toBe('Weeks of 30 Mar to 20 Apr (W14 to W17 2026)');
  });
});

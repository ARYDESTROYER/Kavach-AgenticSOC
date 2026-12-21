/**
 * The rule sheet's calendar ranges in a real viewer zone (Round 19 UIX review, UIX-R-1).
 *
 * A viewer in Asia/Kolkata (UTC+5:30) with the operator zone in UTC: "Yesterday" in the
 * rule sheet is the viewer's yesterday, the same window the Audit log reads, never the
 * operator zone's day under the viewer's zone name. A `*.tz.test.ts` file runs in a child
 * process (vitest.config.ts), where setting `process.env.TZ` changes the zone `Date` uses.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { serverBounds } from '../audit/audit-model';
import { CALENDAR_PRESETS } from '../TimeRangePicker';
import { windowParam } from '../RuleSheet';

const ORIGINAL_TZ = process.env.TZ;

describe('the rule sheet and Audit agree on "Yesterday" for an IST viewer', () => {
  beforeAll(() => {
    process.env.TZ = 'Asia/Kolkata';
  });
  afterAll(() => {
    process.env.TZ = ORIGINAL_TZ;
  });

  it('pins the zone', () => {
    expect(new Date(Date.UTC(2026, 11, 13, 0, 0)).getHours()).toBe(5);
  });

  it('sends the viewer day for Yesterday, as Audit does', () => {
    // 08:05 UTC on 13 Dec 2026 is 13:35 in Kolkata.
    const now = Date.UTC(2026, 11, 13, 8, 5);
    const yesterday = CALENDAR_PRESETS.find((p) => p.label === 'Yesterday');
    if (!yesterday) throw new Error('no Yesterday preset');
    const sent = windowParam(yesterday, now, 'local');
    expect(sent).toBe('2026-12-11T18:30:00.000Z..2026-12-12T18:30:00.000Z');
    const audit = serverBounds({ from: yesterday.from, to: yesterday.to }, now, 'local');
    expect(sent).toBe(`${audit.from}..${audit.to}`);
  });
});

/**
 * Round 19 review fix CON-6: the Summary's Activity module prints its times in the viewer's
 * Appearance zone, as the case's Evidence tab and Logs do, and names that zone, so one
 * instant never reads as two different times on two tabs of the same case.
 *
 * This file runs in a child process pinned to Asia/Kolkata (`*.tz.test.*`,
 * vitest.config.ts), a zone with minutes; the first case proves the pin took. The models
 * keep UTC when no zone is passed.
 */
import * as React from 'react';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import type { Case, CaseEventRow } from '@/lib/types';

import { ActivityModule } from '../ActivityModule';
import { caseClockLane, detectionLane, laneLabel, zoneCaption } from '../activity-model';

const ORIGINAL_TZ = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'Asia/Kolkata';
});
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

const at = (iso: string) => Date.parse(iso);

// An Event activity case whose events span two days (UTC 11:14 to 23:44).
const CASE = {
  case_id: 'case-000078',
  status: 'open',
  created_at: '2026-12-13T00:30:00Z',
  first_seen_millis: at('2026-12-12T11:14:02Z'),
  status_history: [],
} as unknown as Case;

const event = (id: string, ts: string): CaseEventRow => ({ id, ts, source_id: 'demo-elastic' }) as CaseEventRow;
const READ = {
  status: 'ready' as const,
  rows: [event('e1', '2026-12-12T11:14:02Z'), event('e2', '2026-12-12T23:44:34Z')],
  expected: 2,
  truncated: false,
};
const NOW = at('2026-12-13T01:00:00Z');

describe('the zone pin', () => {
  it('takes effect in this process (otherwise every case below proves nothing)', () => {
    expect(new Date(at('2026-12-12T12:00:00Z')).getTimezoneOffset()).toBe(-330);
  });
});

describe('Activity in the viewer zone (CON-6)', () => {
  it('keeps UTC when no zone is passed', () => {
    expect(detectionLane(CASE, READ).name).toBe('Detection window: 2 events from 11:14 to 23:44 UTC, over 12h 31m.');
    expect(zoneCaption('utc')).toBe('Times in UTC');
  });

  it('reads the lanes in the local zone, with the day where the zone moves it', () => {
    // 23:44 UTC is 05:14 the next day in Kolkata.
    expect(laneLabel(at('2026-12-12T23:44:34Z'), at('2026-12-12T11:14:02Z'), 'local')).toBe('13 Dec 05:14');
    expect(detectionLane(CASE, READ, 'local').name).toBe(
      'Detection window: 2 events from 16:44 to 13 Dec 05:14 UTC+5:30, over 12h 31m.',
    );
    expect(caseClockLane(CASE, NOW, null, 'local')!.name).toMatch(/^Case clock: opened at 13 Dec 06:00 UTC\+5:30, open for 30m so far\./);
    // The device zone's name as Intl gives it (older ICU data says Asia/Calcutta).
    expect(zoneCaption('local', NOW)).toMatch(/^Times in Asia\/(Kolkata|Calcutta) \(UTC\+5:30\)$/);
  });

  it('draws the module in the viewer zone and names it in the caption', () => {
    render(<ActivityModule c={CASE} events={READ} now={NOW} />);
    expect(screen.getByTestId('summary-activity-zone')).toHaveTextContent(/^Times in Asia\/(Kolkata|Calcutta) \(UTC\+5:30\)$/);
    const lane = screen.getByTestId('summary-detection-lane');
    expect(lane).toHaveTextContent('12 Dec 16:44');
    expect(lane).toHaveTextContent('13 Dec 05:14 UTC+5:30');
    expect(lane).not.toHaveTextContent(/11:14|23:44/);
    expect(screen.getByTestId('summary-case-clock')).toHaveTextContent('13 Dec 06:00');
  });
});

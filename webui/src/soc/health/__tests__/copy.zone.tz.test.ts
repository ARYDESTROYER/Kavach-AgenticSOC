/**
 * Health copy in the viewer's zone (HEALTH SPEC A34, HEALTH-D26): with the viewer in
 * Asia/Kolkata, a problem's since line and its detail print the same zone, and no sentence
 * names UTC. A `*.tz.test.ts` file runs in its own process, where setting `process.env.TZ`
 * changes the zone `Date` uses (vitest.config.ts).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bindTimeFormat } from '@/soc/appearance';

import { checkDetail, sinceLine } from '../copy';
import { check } from './fixtures';

describe('the viewer zone (A34)', () => {
  let previous: string | undefined;
  beforeEach(() => {
    previous = process.env.TZ;
    process.env.TZ = 'Asia/Kolkata';
  });
  afterEach(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });

  it('prints the since line and the detail in the same zone, and never UTC', () => {
    const local = bindTimeFormat('local');
    const c = check({
      id: 'worker_failing',
      args: { worker: 'threshold_tuner', last_attempt_at: '2026-12-16T02:00:00+00:00', last_success_at: '2026-12-15T02:00:00+00:00' },
      since: '2026-12-16T02:00:00+00:00',
      since_basis: 'data',
    });
    const since = sinceLine(c, local) ?? '';
    const detail = checkDetail(c, { t: local });
    expect(since).toBe('Since 16 Dec 2026, 07:30 UTC+5:30');
    expect(detail).toBe(
      'Its last pass failed at 16 Dec 2026, 07:30 UTC+5:30. Its last success was 15 Dec 2026, 07:30 UTC+5:30.',
    );
    expect(`${since} ${detail}`).not.toMatch(/UTC(?!\+5:30)/);
  });

  it('an observed onset reads Noticed', () => {
    const local = bindTimeFormat('local');
    expect(sinceLine(check({ id: 'store_slow', since: '2026-12-16T05:01:00+00:00', since_basis: 'observed' }), local)).toBe(
      'Noticed 16 Dec 2026, 10:31 UTC+5:30',
    );
    const budget = checkDetail(check({ id: 'budget_reached' }), { t: local, now: Date.parse('2026-12-16T10:00:00Z') });
    expect(budget).toContain('05:30 UTC+5:30');
  });
});

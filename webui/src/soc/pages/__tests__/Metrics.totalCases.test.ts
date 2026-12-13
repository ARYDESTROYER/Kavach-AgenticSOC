/**
 * Metrics — the "Total cases (all time)" sub-line (Round 12 review).
 *
 * `counts_exact` goes false when ANY breakdown (status × verdict, or disposition) could not
 * be counted, while `total_cases` is still the store's exact COUNT. The bound must follow
 * the total itself: an exact 15 is never "a lower bound counted from 10".
 */
import { describe, expect, it } from 'vitest';

import {
  MTTR_EVENT_ACTIVITY_HELP,
  activeSplitText,
  mttrContext,
  operationalMttr,
  populationCaption,
  statusSplit,
  totalCasesSub,
} from '../Metrics';
import type { Metrics } from '@/lib/types';

const base = (patch: Partial<Metrics>): Metrics =>
  ({ total_cases: 15, ...patch }) as unknown as Metrics;

describe('totalCasesSub', () => {
  it('calls an exact total exact when only the disposition breakdown is partial', () => {
    // The backend probe's own shape: disposition scan failed, store not truncated.
    expect(
      totalCasesSub(
        base({
          counts_exact: false,
          counts_note: 'the case counts by disposition could not be read',
          store_total: 15,
          fetched: 10,
          truncated: true,
        }),
      ),
    ).toBe('Exact · disposition breakdown partial');
  });

  it('never calls an untruncated store a lower bound ("newest 82 of 82")', () => {
    expect(
      totalCasesSub(
        base({
          total_cases: 82,
          counts_exact: false,
          counts_note: 'the case counts by status and verdict are incomplete',
          store_total: 82,
          fetched: 82,
          truncated: false,
        }),
      ),
    ).toBe('Exact · status and verdict breakdowns partial');
  });

  it('names both partial breakdowns when both failed', () => {
    expect(
      totalCasesSub(
        base({
          counts_exact: false,
          counts_note:
            'the case counts by status and verdict could not be read; the case counts by disposition could not be read',
          store_total: 15,
        }),
      ),
    ).toBe('Exact · status, verdict and disposition breakdowns partial');
  });

  it('is a lower bound only when the total is below the store count', () => {
    expect(
      totalCasesSub(base({ total_cases: 10, counts_exact: false, store_total: 15, fetched: 10, truncated: true })),
    ).toBe('Lower bound · counted from the newest 10 of 15');
  });

  it('is a lower bound when, without a store count, the total is exactly the truncated read', () => {
    expect(
      totalCasesSub(base({ total_cases: 10, counts_exact: false, fetched: 10, truncated: true })),
    ).toBe('Lower bound · not every case could be counted');
  });

  it('keeps the plain wording for a fully exact payload and says nothing for an older server', () => {
    expect(totalCasesSub(base({ counts_exact: true, store_total: 15 }))).toBe('Every case in the store');
    expect(totalCasesSub(base({}))).toBeUndefined();
  });
});

describe('statusSplit (Round 14, §4.9.4: resolved or closed against active)', () => {
  it('splits the server status breakdown into terminal and active', () => {
    expect(
      statusSplit(base({ by_status: { new: 1, investigating: 2, resolved: 2, closed: 3 } })),
    ).toEqual({ terminal: 5, active: 3 });
  });

  it('matches status names case-insensitively and ignores unusable counts', () => {
    expect(
      statusSplit(
        base({ by_status: { Closed: 4, NEW: 1, broken: Number.NaN, negative: -2 } as unknown as Record<string, number> }),
      ),
    ).toEqual({ terminal: 4, active: 1 });
  });

  it('is null when the server reported no breakdown, never total minus a count', () => {
    expect(statusSplit(base({ by_status: {} }))).toBeNull();
    expect(statusSplit(base({}))).toBeNull();
  });
});

describe('activeSplitText (Round 19 integration review CON-12)', () => {
  const split = { terminal: 62, active: 18 };

  it('leaves open Event activity out of active and names it, as the Case Manager reads it', () => {
    expect(activeSplitText(base({ event_activity_open: 3 }), split, false)).toBe(
      '15 active and 3 in Event activity, all time',
    );
    expect(activeSplitText(base({ event_activity_open: 3 }), split, true)).toBe(
      '15 active and 3 in Event activity, all time, partial count',
    );
  });

  it('reads as before without Event activity or without the count', () => {
    expect(activeSplitText(base({ event_activity_open: 0 }), split, false)).toBe('18 active, all time');
    expect(activeSplitText(base({ event_activity_open: null }), split, false)).toBe('18 active, all time');
    expect(activeSplitText(base({}), split, false)).toBe('18 active, all time');
    // Never more Event activity than active cases (two exact counts read a moment apart).
    expect(activeSplitText(base({ event_activity_open: 40 }), split, false)).toBe(
      '0 active and 18 in Event activity, all time',
    );
  });
});

describe('populationCaption', () => {
  it('says "all time" when every case was analysed', () => {
    expect(populationCaption(base({ truncated: false, fetched: 15, store_total: 15 }))).toBe('all time');
    expect(populationCaption(base({}))).toBe('all time');
  });

  it('names the newest cases analysed out of a truncated read', () => {
    expect(populationCaption(base({ truncated: true, fetched: 5000, store_total: 12000 }))).toBe(
      'newest 5,000 of 12,000 cases',
    );
    expect(populationCaption(base({ truncated: true, fetched: 5000 }))).toBe('newest 5,000 cases');
  });
});

describe('mttrContext (Round 19 integration review, BE-SEAM-8 follow-up)', () => {
  it('reads as before when every resolved or closed case was timed', () => {
    expect(mttrContext({ resolved_count: 5 }, { terminal: 5 }, 'all time')).toBe('5 resolved or closed, all time');
    expect(mttrContext({ resolved_count: 5 }, null, 'all time')).toBe('5 resolved or closed, all time');
  });

  it('says how many were timed when closes made in Event activity are left out', () => {
    expect(mttrContext({ resolved_count: 59 }, { terminal: 62 }, 'all time')).toBe(
      '59 of 62 resolved or closed timed, all time',
    );
  });

  it('never compares the newest cases with the whole store', () => {
    expect(mttrContext({ resolved_count: 40 }, { terminal: 62 }, 'newest 50 of 80 cases')).toBe(
      '40 resolved or closed, newest 50 of 80 cases',
    );
  });

  it('says in the help where the clock starts for a case that left Event activity', () => {
    for (const data of [{ mttr_minutes: 5, resolved_count: 1 }, { mttr_minutes: 5, resolved_count: 1, mttr_lifecycle: { available: true, p50: 5 } }]) {
      expect(operationalMttr(data as unknown as Metrics).help).toContain(MTTR_EVENT_ACTIVITY_HELP);
    }
  });
});

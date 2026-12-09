/**
 * The Summary's events read (Round 18 review, SUM-R3): the read is held with its case, so
 * after a case switch the first render never returns the previous case's rows; the new
 * case reads "loading" until its own read answers.
 */
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import { getCaseEvents } from '@/lib/api-case-records';
import type { CaseEventsPage } from '@/lib/types';

import { useSummaryEvents } from '../useSummaryEvents';

vi.mock('@/lib/api-case-records', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-case-records')>()),
  getCaseEvents: vi.fn(),
}));
const getCaseEventsMock = vi.mocked(getCaseEvents);

function page(caseId: string, user: string): CaseEventsPage {
  return {
    case_id: caseId,
    available: true,
    reason: null,
    returned: 1,
    expected: 1,
    truncated: false,
    limit: 50,
    next_cursor: null,
    rows: [{ id: `${caseId}-e1`, ts: '2026-12-06T12:49:00Z', user }],
  };
}

describe('useSummaryEvents', () => {
  it('never returns the previous case\'s rows on the render after a case switch', async () => {
    let resolveB: (value: CaseEventsPage) => void = () => undefined;
    getCaseEventsMock.mockImplementation((caseId: string) =>
      caseId === 'case-a' ? Promise.resolve(page('case-a', 'ldsouza')) : new Promise((resolve) => (resolveB = resolve)),
    );
    const seen: Array<{ caseId: string; status: string; users: string[] }> = [];
    const { result, rerender } = renderHook(
      ({ caseId }) => {
        const read = useSummaryEvents(caseId, true, 1);
        seen.push({ caseId, status: read.status, users: read.status === 'ready' ? read.rows.map((r) => String(r.user)) : [] });
        return read;
      },
      { initialProps: { caseId: 'case-a' } },
    );
    await act(async () => undefined);
    expect(result.current.status).toBe('ready');
    seen.length = 0;
    rerender({ caseId: 'case-b' });
    // Every render for case-b, the very first included, is "loading": never case-a's rows.
    expect(seen.length).toBeGreaterThan(0);
    for (const render of seen) {
      expect(render.caseId).toBe('case-b');
      expect(render.status).toBe('loading');
      expect(render.users).toEqual([]);
    }
    await act(async () => resolveB(page('case-b', 'vpatel')));
    expect(result.current.status).toBe('ready');
    expect(result.current.status === 'ready' && result.current.rows.map((r) => r.user)).toEqual(['vpatel']);
  });

  it('reads nothing and says so for a viewer without sources:read', () => {
    getCaseEventsMock.mockClear();
    const { result } = renderHook(() => useSummaryEvents('case-a', false, 3));
    expect(result.current).toEqual({ status: 'off', reason: 'no_access' });
    expect(getCaseEventsMock).not.toHaveBeenCalled();
  });
});

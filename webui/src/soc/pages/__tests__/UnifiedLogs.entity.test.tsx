/**
 * Round 18 entity links on the Round 19 explorer (EVT SPEC 5.5a, 5.10): a chat entity
 * answer's "Open in Logs" (`logEntity`, `logEntityKind`, `logEntityRole`) is rewritten into
 * `@ip:"198.51.100.77"` (or `@ip.source:...` with a role) through the one serialiser, and
 * the run shows the entity band: the value, the role, first and last seen and Matched as.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ searchLogs: vi.fn(), logsHistogram: vi.fn() }));
vi.mock('@/lib/api-logs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-logs')>()),
  searchLogs: h.searchLogs,
  logsHistogram: h.logsHistogram,
  logsFields: vi.fn(async () => ({ fields: [], window: {} })),
  logsCatalog: vi.fn(async () => ({ fields: [], virtual: [], common: [] })),
  parseLogQuery: vi.fn(async (q: string) => ({ q, ok: true, issues: [], conjuncts: [], top_or: false })),
}));
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, api: { ...actual.api, listSources: vi.fn(async () => ({ sources: [] })) } };
});

import type { LogExploreResult, LogHistogramResult } from '@/lib/types-logs';
import { TooltipProvider } from '@/ui/tooltip';

import { RouterProvider, pageHash } from '../../router';
import UnifiedLogsPage, { parseLogsDeepLink } from '../UnifiedLogs';

const C2 = '198.51.100.77';
const Q = `@ip:"${C2}"`;
const WINDOW = { from_ms: 0, to_ms: 1, from_iso: '', to_iso: '', now_ms: 1 };
const RESULT: LogExploreResult = {
  rows: [
    { id: 'demo-es-0007', ts: '2026-12-07T19:19:26Z', ts_ms: Date.parse('2026-12-07T19:19:26Z'), source_id: 'demo-elastic', source_name: 'Elasticsearch (ECS logs)', matched_as: ['Destination'], message: `Beacon 6 to ${C2}:443` },
  ],
  sources: [{ source_id: 'demo-elastic', ok: true, total: { count: 12, relation: 'eq' } }],
  total: { count: 12, relation: 'eq' },
  more: false,
  window: WINDOW,
  query: { q: Q, ok: true, entity: { kind: 'ip', value: C2, role: 'any', start: 0, end: Q.length }, conjuncts: [{ start: 0, end: Q.length, field: '@ip', value: C2 }], top_or: false },
};
const LEVEL: LogHistogramResult = {
  interval: '1h',
  interval_ms: 3_600_000,
  series: [{ key: 'high', label: 'High' }],
  buckets: [{ start_ms: 0, counts: { high: 12 } }],
  total: { count: 12, relation: 'eq' },
  first_ms: Date.parse('2026-12-07T18:00:00Z'),
  last_ms: Date.parse('2026-12-07T19:19:26Z'),
  window: WINDOW,
};
const MATCHED: LogHistogramResult = {
  ...LEVEL,
  series: [
    { key: 'destination', label: 'Destination' },
    { key: 'related_only', label: 'Related only' },
  ],
  buckets: [{ start_ms: 0, counts: { destination: 12, related_only: 3 } }],
};

function show(hash: string) {
  window.location.hash = hash;
  return render(
    <TooltipProvider>
      <RouterProvider>
        <UnifiedLogsPage />
      </RouterProvider>
    </TooltipProvider>,
  );
}

beforeEach(() => {
  h.searchLogs.mockReset().mockResolvedValue(RESULT);
  h.logsHistogram.mockReset().mockImplementation(async (body: { split?: string }) => (body.split === 'matched_as' ? MATCHED : LEVEL));
});
afterEach(() => {
  window.location.hash = '';
});

describe('the entity link on the explorer', () => {
  it('rewrites the entity keys into an entity condition, with the role when it has one', async () => {
    show(pageHash('logs', { logEntity: C2, logEntityKind: 'ip', from: 'now-7d', to: 'now' }));
    await screen.findAllByTestId('event-row');
    expect(h.searchLogs.mock.calls[0][0].q).toBe(Q);
    expect(parseLogsDeepLink({ logEntity: 'pnair', logEntityKind: 'user', logEntityRole: 'destination' })?.entity).toEqual({
      value: 'pnair',
      kind: 'user',
      role: 'destination',
    });
  });

  it('shows the entity band with first and last seen and Matched as, and removes the term', async () => {
    const user = userEvent.setup();
    show(pageHash('logs', { q: Q, from: 'now-7d', to: 'now' }));
    const band = await screen.findByTestId('logs-entity-band');
    expect(within(band).getByText(C2)).toBeInTheDocument();
    expect(within(band).getByText('Any role')).toBeInTheDocument();
    expect(await within(band).findByText('Matched as: Destination 12, Related only 3')).toBeInTheDocument();
    expect(band).toHaveTextContent(/First seen 2026-12-07 .* last seen 2026-12-07/);
    // Matched as joins the columns while the entity term is in the query.
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toContain('Matched as');
    expect(h.logsHistogram).toHaveBeenCalledWith(expect.objectContaining({ split: 'matched_as', lane: 'chart-matched' }), expect.any(AbortSignal));
    await user.click(within(band).getByRole('button', { name: 'Remove' }));
    expect(h.searchLogs.mock.lastCall![0].q).toBe('');
  });

  it('ignores a half entity link', () => {
    expect(parseLogsDeepLink({ logEntity: C2 })).toBeNull();
    expect(parseLogsDeepLink({ logEntityKind: 'ip', from: 'now-1d' })).toBeNull();
  });
});

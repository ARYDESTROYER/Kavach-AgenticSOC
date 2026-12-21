/**
 * The Logs route (Round 19, EVT SPEC 5.10): the page renders the explorer and owns the URL.
 * A link's `q`, `from` and `to` run that search; every run pushes one history entry, so
 * Back undoes a refinement; the Round 14 keys (`logQuery`, `sourceId`, `rule`, `severity`,
 * `severity_gte`) are rewritten once into `q` through the one serialiser, replacing the
 * entry; and without `sources:read` the page shows one refusal and reads nothing.
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  searchLogs: vi.fn(),
  logsHistogram: vi.fn(),
  denied: new Set<string>(),
}));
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
vi.mock('@/soc/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/auth')>()),
  useOptionalAuth: () => ({ hasPermission: (r: string, a: string) => !h.denied.has(`${r}:${a}`), user: { username: 'a' } }),
}));

import type { LogExploreResult } from '@/lib/types-logs';
import { TooltipProvider } from '@/ui/tooltip';

import { RouterProvider, optsFromHash, pageHash } from '../../router';
import UnifiedLogsPage, { MAX_WINDOW_DAYS, parseLogsDeepLink } from '../UnifiedLogs';

const WINDOW = { from_ms: 0, to_ms: 1, from_iso: '', to_iso: '', now_ms: 1 };
const RESULT: LogExploreResult = {
  rows: [{ id: 'e1', ts: '2026-12-13T02:58:04Z', ts_ms: Date.parse('2026-12-13T02:58:04Z'), source_id: 'src-1', source_name: 'Prod', message: 'hello' }],
  sources: [{ source_id: 'src-1', ok: true, total: { count: 1, relation: 'eq' } }],
  total: { count: 1, relation: 'eq' },
  more: false,
  window: WINDOW,
  query: { q: '', ok: true },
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
  h.logsHistogram.mockReset().mockResolvedValue({ interval: '1m', interval_ms: 60_000, series: [], buckets: [], window: WINDOW });
  h.denied = new Set();
});
afterEach(() => {
  window.location.hash = '';
});

describe('the Logs route', () => {
  it('runs the query and window of a link', async () => {
    show(pageHash('logs', { q: 'host.name:"ws-0142"', from: 'now-14d', to: 'now' }));
    await screen.findAllByTestId('event-row');
    const body = h.searchLogs.mock.calls[0][0];
    expect(body.q).toBe('host.name:"ws-0142"');
    expect(Date.parse(body.to) - Date.parse(body.from)).toBeGreaterThan(13 * 86_400_000);
    expect(screen.getByTestId('logs-query')).toHaveValue('host.name:"ws-0142"');
  });

  it('pushes one history entry per run, so Back undoes a refinement', async () => {
    const user = userEvent.setup();
    show(pageHash('logs', { q: 'a', from: 'now-1h', to: 'now' }));
    await screen.findAllByTestId('event-row');
    await user.clear(screen.getByTestId('logs-query'));
    await user.type(screen.getByTestId('logs-query'), 'b{Enter}');
    await waitFor(() => expect(optsFromHash()?.q).toBe('b'));
    await waitFor(() => expect(h.searchLogs.mock.lastCall![0].q).toBe('b'));
    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 50));
    });
    await waitFor(() => expect(h.searchLogs.mock.lastCall![0].q).toBe('a'));
    expect(screen.getByTestId('logs-query')).toHaveValue('a');
  });

  it('rewrites a Round 14 link once into the query', async () => {
    show(pageHash('logs', { sourceId: 'demo-elastic', rule: 'Port scan', severity_gte: 'high', from: 'now-3d', to: 'now' }));
    await screen.findAllByTestId('event-row');
    expect(h.searchLogs.mock.calls[0][0].q).toBe('@source:"demo-elastic" AND @rule:"Port scan" AND @level>=high');
    expect(optsFromHash()).toEqual({ q: '@source:"demo-elastic" AND @rule:"Port scan" AND @level>=high', from: 'now-3d', to: 'now' });
  });

  it('keeps the 90-day bound the rule sheet relies on', () => {
    expect(MAX_WINDOW_DAYS).toBe(90);
    const now = Date.UTC(2026, 9, 25, 6, 0);
    expect(parseLogsDeepLink({ rule: 'r', from: 'now-180d' }, now)).toMatchObject({ from: 'now-90d', requestedFrom: 'now-180d' });
  });

  it('shows one refusal and reads nothing without sources:read', () => {
    h.denied = new Set(['sources:read']);
    show('#/logs');
    expect(screen.getByText('You do not have access to log sources.')).toBeInTheDocument();
    expect(h.searchLogs).not.toHaveBeenCalled();
  });
});

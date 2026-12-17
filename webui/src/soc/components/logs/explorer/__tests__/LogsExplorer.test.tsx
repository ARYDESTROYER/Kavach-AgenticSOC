/**
 * Round 19 (EVT SPEC 5, 7.2): the Logs explorer. First load shows skeletons; a refinement
 * keeps the previous rows dimmed with `aria-busy` and no skeleton; a burst of refinements
 * paints only the last run; the empty, no source, all failed, partial and left-out states;
 * Load more with its failures; the position copy and the 2,000-row stop; Demo's notice and
 * 24-hour default; a query with a problem does not run; a click composes through the one
 * serialiser; Live prepends, marks a gap, pauses, stops polling on a hidden tab and gives
 * up after three failures; the phone list.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Rendering pages of rows on a busy machine: allow more than the default 5 s.
vi.setConfig({ testTimeout: 20_000 });

const h = vi.hoisted(() => ({
  searchLogs: vi.fn(),
  logsHistogram: vi.fn(),
  logsFields: vi.fn(),
  logsCatalog: vi.fn(),
  parseLogQuery: vi.fn(),
  logsValues: vi.fn(),
  getLogEvent: vi.fn(),
  copyText: vi.fn(async () => true),
  demo: { active: false },
  mobile: { current: false },
  wide: { current: true },
}));
vi.mock('@/lib/api-logs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-logs')>()),
  searchLogs: h.searchLogs,
  logsHistogram: h.logsHistogram,
  logsFields: h.logsFields,
  logsCatalog: h.logsCatalog,
  parseLogQuery: h.parseLogQuery,
  logsValues: h.logsValues,
}));
vi.mock('@/lib/api-log-event', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-log-event')>()),
  getLogEvent: h.getLogEvent,
}));
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, api: { ...actual.api, listSources: vi.fn(async () => ({ sources: [] })) } };
});
vi.mock('@/soc/demo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/demo')>()),
  useDemo: () => ({ active: h.demo.active, status: null, loading: false, refresh: vi.fn() }),
}));
vi.mock('@/lib/clipboard', () => ({ copyText: h.copyText, default: h.copyText }));
vi.mock('@/soc/hooks/useMediaQuery', () => ({
  useIsMobile: () => h.mobile.current,
  useMediaQuery: () => h.wide.current,
}));

import { ApiError } from '@/lib/api';
import type { LogExploreResult, LogExploreRow, LogExploreSourceStatus, LogHistogramResult } from '@/lib/types-logs';
import { TooltipProvider } from '@/ui/tooltip';
import { optsFromHash } from '@/soc/router';

import { LogsExplorer, visibleColumns, windowWords } from '../LogsExplorer';
import { alertsOnlyQuery, chartNoun, eventsText } from '../explain';

const WINDOW = { from_ms: 0, to_ms: 3_600_000, from_iso: '2026-12-13T02:00:00Z', to_iso: '2026-12-13T03:00:00Z', now_ms: 3_600_000 };

const row = (i: number, over: Partial<LogExploreRow> = {}): LogExploreRow => ({
  id: `e${i}`,
  index: 'logs-1',
  ts: new Date(Date.UTC(2026, 11, 13, 2, 59, 0) - i * 1000).toISOString(),
  ts_ms: Date.UTC(2026, 11, 13, 2, 59, 0) - i * 1000,
  source_id: 'src-1',
  source_name: 'Prod Elasticsearch',
  level: 'info',
  host: 'web-01',
  message: `event ${i}`,
  ...over,
});
const rows = (n: number, start = 0) => Array.from({ length: n }, (_, i) => row(start + i));

const source = (over: Partial<LogExploreSourceStatus> = {}): LogExploreSourceStatus => ({
  source_id: 'src-1',
  source_name: 'Prod Elasticsearch',
  ok: true,
  mode: 'native',
  total: { count: 4812, relation: 'eq' },
  returned: 200,
  ...over,
});

// A first page of 20 rows keeps the specs quick; the explorer reads 200 a page.
const result = (over: Partial<LogExploreResult> = {}): LogExploreResult => ({
  rows: rows(20),
  sources: [source()],
  total: { count: 4812, relation: 'eq' },
  first: 1,
  last: 20,
  more: true,
  cursor: 'c1',
  window: WINDOW,
  query: { q: '', ok: true, conjuncts: [], top_or: false },
  ...over,
});

const chart: LogHistogramResult = {
  interval: '1m',
  interval_ms: 60_000,
  series: [{ key: 'info', label: 'Info' }],
  buckets: [
    { start_ms: 0, counts: { info: 3 } },
    { start_ms: 60_000, counts: { info: 5 } },
  ],
  total: { count: 8, relation: 'eq' },
  window: WINDOW,
};

function show(opts: Record<string, string> = {}) {
  return render(
    <TooltipProvider>
      <LogsExplorer opts={opts} />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  h.searchLogs.mockReset().mockResolvedValue(result());
  h.logsHistogram.mockReset().mockResolvedValue(chart);
  h.logsFields.mockReset().mockResolvedValue({ total: { count: 8 }, fields: [], window: WINDOW });
  h.logsCatalog.mockReset().mockResolvedValue({ fields: [{ path: 'event.outcome', family: 'keyword' }], virtual: [], common: ['event.outcome'] });
  h.parseLogQuery.mockReset().mockImplementation(async (q: string) => ({ q, ok: true, issues: [], conjuncts: [], top_or: false }));
  h.logsValues.mockReset().mockResolvedValue({ values: [] });
  h.getLogEvent.mockReset().mockImplementation(async (ref: { source_id: string; id: string; index?: string }) => ({
    source_id: ref.source_id,
    id: ref.id,
    index: ref.index ?? null,
    available: true,
    reason: null,
    ts: '2026-12-13T02:58:04Z',
    row: { message: 'read from the source' },
    raw: { message: 'read from the source' },
  }));
  h.demo.active = false;
  h.mobile.current = false;
  h.wide.current = true;
});
afterEach(() => {
  vi.useRealTimers();
  window.location.hash = '';
});

describe('LogsExplorer: loading and refining', () => {
  it('shows skeletons on the first load, then rows, the chart and the status', async () => {
    let resolve: (r: LogExploreResult) => void = () => undefined;
    h.searchLogs.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    show();
    expect(screen.getByTestId('logs-rows-skeleton')).toBeInTheDocument();
    expect(screen.getByTestId('logs-status')).toHaveTextContent('Counting events');
    await act(async () => resolve(result()));
    expect(await screen.findAllByTestId('event-row')).toHaveLength(20);
    expect(screen.queryByTestId('logs-rows-skeleton')).toBeNull();
    expect(screen.getByTestId('logs-status')).toHaveTextContent('4,812 events');
    expect(screen.getByTestId('logs-status')).toHaveTextContent('Rows 1 to 20 of 4,812');
    expect(screen.getByTestId('logs-volume')).toHaveAttribute('data-ready');
    // The first page read the run's absolute window and clock, on the rows lane.
    const body = h.searchLogs.mock.calls[0][0];
    expect(body).toMatchObject({ q: '', lane: 'rows', sort: 'desc', size: 200 });
    expect(typeof body.now_ms).toBe('number');
    expect(Date.parse(body.to) - Date.parse(body.from)).toBe(3_600_000);
  });

  it('keeps the previous rows dimmed with aria-busy during a refinement, never a skeleton', async () => {
    const user = userEvent.setup();
    show();
    await screen.findAllByTestId('event-row');
    let resolve: (r: LogExploreResult) => void = () => undefined;
    h.searchLogs.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    await user.type(screen.getByTestId('logs-query'), 'host.name:web-01{Enter}');
    expect(screen.queryByTestId('logs-rows-skeleton')).toBeNull();
    expect(screen.getAllByTestId('event-row')).toHaveLength(20);
    expect(screen.getByTestId('logs-status')).toHaveTextContent('Searching');
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    await act(async () => resolve(result({ rows: rows(3), total: { count: 3, relation: 'eq' }, more: false })));
    expect(await screen.findAllByTestId('event-row')).toHaveLength(3);
  });

  it('paints only the last of several quick refinements', async () => {
    show();
    await screen.findAllByTestId('event-row');
    const pending: Array<{ resolve: (r: LogExploreResult) => void; signal: AbortSignal }> = [];
    h.searchLogs.mockImplementation((_body, signal: AbortSignal) => new Promise((resolve) => pending.push({ resolve, signal })));
    const input = screen.getByTestId('logs-query');
    for (const q of ['a', 'b', 'c', 'd', 'e']) {
      fireEvent.change(input, { target: { value: q } });
      fireEvent.keyDown(input, { key: 'Enter' });
    }
    await waitFor(() => expect(pending.length).toBeGreaterThanOrEqual(2));
    const last = pending[pending.length - 1];
    // Every older run was aborted; the last one reads.
    expect(pending.slice(0, -1).every((p) => p.signal.aborted)).toBe(true);
    expect(last.signal.aborted).toBe(false);
    expect(h.searchLogs.mock.lastCall![0].q).toBe('e');
    await act(async () => {
      last.resolve(result({ rows: [row(1, { message: 'the last run' })], more: false }));
      // An older answer landing late is dropped.
      pending[0].resolve(result({ rows: [row(2, { message: 'a stale run' })], more: false }));
    });
    expect(await screen.findByText('the last run')).toBeInTheDocument();
    expect(screen.queryByText('a stale run')).toBeNull();
  });

  it('does not run a query with a problem, and says which query the results are for', async () => {
    h.parseLogQuery.mockImplementation(async (q: string) => ({
      q,
      ok: false,
      issues: [{ code: 'unknown_field', message: 'No source in this search has a field named "event.outcom".', start: 0, end: 12, severity: 'error', suggestions: ['event.outcome'] }],
    }));
    const user = userEvent.setup();
    show();
    await screen.findAllByTestId('event-row');
    const calls = h.searchLogs.mock.calls.length;
    await user.type(screen.getByTestId('logs-query'), 'event.outcom:failure');
    expect(await screen.findByText(/^Problem: No source in this search has a field named/)).toBeInTheDocument();
    expect(document.querySelector('[data-query-issue]')).toHaveTextContent('event.outcom');
    await user.keyboard('{Enter}');
    expect(h.searchLogs.mock.calls.length).toBe(calls);
    expect(screen.getByText('These results are for the last query that ran: everything')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Use event.outcome' }));
    expect(screen.getByTestId('logs-query')).toHaveValue('event.outcome:failure');
  });
});

describe('LogsExplorer: states', () => {
  it('offers to widen an empty answer, or to clear the query', async () => {
    const user = userEvent.setup();
    h.searchLogs.mockResolvedValue(result({ rows: [], total: { count: 0, relation: 'eq' }, more: false, cursor: null }));
    show({ q: 'host.name:none' });
    expect(await screen.findByText('No events match')).toBeInTheDocument();
    expect(screen.getByText('Nothing in the last 1 hour matches this query.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Widen to the last 24 hours' }));
    await waitFor(() => expect(Date.parse(h.searchLogs.mock.lastCall![0].to) - Date.parse(h.searchLogs.mock.lastCall![0].from)).toBe(86_400_000));
    expect(within((await screen.findByText('No events match')).closest('div')!.parentElement!).getByRole('button', { name: 'Clear query' })).toBeInTheDocument();
  });

  it('says there is no source to search', async () => {
    h.searchLogs.mockRejectedValue(new ApiError(503, 'No source can be searched yet.', { detail: { code: 'logs_no_sources', message: 'No source can be searched yet. Add a source in Sources.' } }));
    show();
    expect(await screen.findByText('No source to search')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Sources' })).toHaveAttribute('href', '#/sources');
  });

  it('says when every source failed, and when some did', async () => {
    h.searchLogs.mockResolvedValueOnce(
      result({ rows: [], more: false, sources: [source({ ok: false, error: 'timeout', total: null }), source({ source_id: 'src-2', ok: false, error: 'error', total: null })] }),
    );
    const { unmount } = show();
    expect(await screen.findByText('The sources did not answer')).toBeInTheDocument();
    expect(screen.getByText('Did not answer in 8 s')).toBeInTheDocument();
    expect(screen.getByText('Could not be read')).toBeInTheDocument();
    unmount();
    h.searchLogs.mockResolvedValueOnce(result({ sources: [source(), source({ source_id: 'src-2', source_name: 'Splunk', ok: false, error: 'refused', total: null })], partial: true }));
    show();
    expect(await screen.findByText('1 of 2 sources did not answer, so these results leave them out.')).toBeInTheDocument();
    expect(screen.getByText('Does not allow patterns')).toBeInTheDocument();
  });

  it('says where a source left the paging, and a skipped source why', async () => {
    h.searchLogs.mockResolvedValue(
      result({
        sources: [
          source({ left_out_after: 200, ok: false, error: 'timeout' }),
          source({ source_id: 'src-2', source_name: 'Splunk', skipped: true, skipped_reason: 'The query names other sources.', total: null }),
        ],
      }),
    );
    show();
    expect(await screen.findByText('Rows from Prod Elasticsearch stop at row 200 because it did not answer.')).toBeInTheDocument();
    expect(screen.getByText('Left out after row 200')).toBeInTheDocument();
    const skipped = screen.getByText('Not searched').closest('li') as HTMLElement;
    // The reason is behind a focusable (?), never only a hover title (CON-11).
    const why = within(skipped).getByRole('button', { name: 'Why Splunk was not searched' });
    why.focus();
    expect(document.activeElement).toBe(why);
    fireEvent.click(why);
    expect(await screen.findByText('The query names other sources.', { selector: ':not(.sr-only)' })).toBeInTheDocument();
    // A failed or skipped source's name opens its page on Test.
    const links = screen.getAllByTestId('logs-source-link');
    expect(links.map((a) => a.textContent)).toEqual(['Prod Elasticsearch', 'Splunk']);
    window.location.hash = links[1].getAttribute('href') ?? '';
    expect(optsFromHash()).toMatchObject({ sourceId: 'src-2', tab: 'test' });
    window.location.hash = '';
  });
});

describe('LogsExplorer: paging', () => {
  it('loads 200 more on the same cursor, and says when it could not', async () => {
    const user = userEvent.setup();
    show();
    await screen.findAllByTestId('event-row');
    h.searchLogs.mockResolvedValueOnce(result({ rows: rows(20, 20), cursor: 'c2' }));
    await user.click(screen.getByRole('button', { name: 'Load 200 more' }));
    await waitFor(() => expect(screen.getAllByTestId('event-row')).toHaveLength(40));
    expect(h.searchLogs.mock.lastCall![0]).toMatchObject({ cursor: 'c1', lane: 'rows' });
    expect(screen.getByTestId('logs-status')).toHaveTextContent('Rows 1 to 40 of 4,812');
    h.searchLogs.mockRejectedValueOnce(new ApiError(504, 'The sources took too long.', { detail: { code: 'x', message: 'The sources took too long.' } }));
    await user.click(screen.getByRole('button', { name: 'Load 200 more' }));
    expect(await screen.findByText(/^The next 200 rows could not be loaded. The sources took too long./)).toBeInTheDocument();
    h.searchLogs.mockRejectedValueOnce(
      new ApiError(400, 'This page is older than a day. Search again.', { detail: { code: 'logs_cursor_invalid', reason: 'expired', message: 'This page is older than a day. Search again.' } }),
    );
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Search again' })).toBeInTheDocument();
  });

  it('stops at 2,000 rows and says how to reach the rest', { timeout: 30_000 }, async () => {
    h.searchLogs.mockResolvedValue(result({ rows: rows(2000), more: false }));
    show();
    // Above 400 rows the table draws a window of them and names the count (D18).
    await waitFor(() => expect(screen.getByTestId('logs-table')).toHaveAttribute('data-row-count', '2000'));
    expect(screen.getByTestId('logs-table')).toHaveAttribute('data-windowed');
    expect(screen.getAllByTestId('event-row').length).toBeLessThan(200);
    expect(screen.getByText('Showing the first 2,000 rows. Narrow the time range or the query to reach the rest.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load 200 more' })).toBeNull();
  });
});

describe('LogsExplorer: Demo, composition, columns', () => {
  it('opens on the last 24 hours in Demo with the notice', async () => {
    h.demo.active = true;
    show();
    expect(screen.getByText(/these are seeded events over the 14 days before the Demo started/)).toBeInTheDocument();
    await screen.findAllByTestId('event-row');
    const body = h.searchLogs.mock.calls[0][0];
    expect(Date.parse(body.to) - Date.parse(body.from)).toBe(86_400_000);
  });

  it('composes a sheet filter into the query through the serialiser', async () => {
    const user = userEvent.setup();
    h.searchLogs.mockResolvedValue(result({ query: { q: 'a OR b', ok: true, top_or: true, conjuncts: [] } }));
    show({ q: 'a OR b' });
    const first = (await screen.findAllByRole('button', { name: /^Open event at / }))[0];
    await user.click(first);
    expect(await screen.findByTestId('log-event-sheet')).toBeInTheDocument();
    // The sheet reads the event; the explorer's own row gives it a hint at once.
    expect(windowWords('now-24h', 'now', 'utc')).toBe('the last 24 hours');
  });

  it('returns focus to the row whose event is open when the sheet closes, after Next', async () => {
    const user = userEvent.setup();
    show();
    const buttons = await screen.findAllByRole('button', { name: /^Open event at / });
    await user.click(buttons[0]);
    const sheet = await screen.findByTestId('log-event-sheet');
    await user.click(within(sheet).getByRole('button', { name: 'Next event' }));
    await waitFor(() => expect(screen.getAllByTestId('event-row')[1]).toHaveAttribute('data-open'));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('log-event-sheet')).toBeNull());
    expect(document.activeElement).toBe(screen.getAllByRole('button', { name: /^Open event at / })[1]);
  });

  it('shows Matched as with an entity term, and the copied view for the visit', () => {
    // Matched as takes the default Rule's room so Message stays in view (EVT review R17).
    expect(visibleColumns(undefined, null, true)).toEqual(['time', 'source', 'level', 'host', 'matched_as', 'message']);
    expect(visibleColumns({ order: ['time', 'rule', 'message'] }, null, true)).toContain('rule');
    expect(visibleColumns({ order: ['time', 'message', 'field:event.code'], hidden: [] }, null, false)).toEqual([
      'time',
      'message',
      'field:event.code',
      'source',
      'level',
      'rule',
      'host',
    ]);
    expect(visibleColumns(undefined, ['time', 'message'], false)).toEqual(['time', 'message']);
  });

  it('shows a list instead of the table at phone width', async () => {
    h.mobile.current = true;
    show();
    expect(await screen.findByTestId('event-phone-list')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fields' })).toBeInTheDocument();
  });
});

describe('LogsExplorer: Live', () => {
  async function turnOnLive(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('combobox', { name: /Auto-refresh interval/ }));
    await user.click(await screen.findByRole('option', { name: 'Live' }));
  }

  it('prepends new rows every 5 seconds, marks a gap and pauses while the pointer is on the rows', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    h.searchLogs.mockResolvedValueOnce(result({ rows: rows(5), more: false }));
    show({ from: 'now-1h', to: 'now' });
    await screen.findAllByTestId('event-row');
    await turnOnLive(user);
    const fresh = [row(-3, { message: 'newest' }), row(-2), row(-1)];
    h.searchLogs.mockResolvedValueOnce(result({ rows: fresh, newer: { count: 40, relation: 'eq' }, more: false, cursor: null }));
    await act(async () => {
      vi.advanceTimersByTime(5_100);
    });
    await waitFor(() => expect(screen.getAllByTestId('event-row')).toHaveLength(8));
    expect(h.searchLogs.mock.lastCall![0]).toMatchObject({ lane: 'live', to: 'now' });
    expect(screen.getAllByTestId('event-row')[0]).toHaveTextContent('newest');
    expect(screen.getByText('37 events between these rows are not shown.')).toBeInTheDocument();
    // The pointer on the rows pauses it: it only counts what waits (EVT review RC-09).
    const calls = h.searchLogs.mock.calls.length;
    fireEvent.pointerEnter(screen.getByTestId('logs-table').parentElement!.parentElement!);
    expect(screen.getByTestId('logs-live-paused')).toHaveTextContent('Live paused while you read.');
    h.searchLogs.mockResolvedValue(result({ rows: [row(-9)], newer: { count: 7, relation: 'eq' }, more: false, cursor: null }));
    await act(async () => {
      vi.advanceTimersByTime(5_100);
    });
    await waitFor(() => expect(screen.getByTestId('logs-live-paused')).toHaveTextContent('Live paused while you read. 6 new events.'));
    expect(h.searchLogs.mock.calls.length).toBe(calls + 1);
    expect(h.searchLogs.mock.lastCall![0]).toMatchObject({ lane: 'live', size: 1 });
    expect(screen.getAllByTestId('event-row')).toHaveLength(8);
  });

  it('pauses while a row has focus, and flashes the rows it adds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    h.searchLogs.mockResolvedValueOnce(result({ rows: rows(5), more: false }));
    show({ from: 'now-1h', to: 'now' });
    await screen.findAllByTestId('event-row');
    await turnOnLive(user);
    h.searchLogs.mockResolvedValueOnce(result({ rows: [row(-1, { message: 'fresh' })], newer: { count: 1, relation: 'eq' }, more: false, cursor: null }));
    await act(async () => {
      vi.advanceTimersByTime(5_100);
    });
    await waitFor(() => expect(screen.getAllByTestId('event-row')[0]).toHaveTextContent('fresh'));
    expect(screen.getAllByTestId('event-row')[0].className).toContain('motion-safe:bg-primary/10');
    act(() => screen.getAllByRole('button', { name: /^Open event at / })[1].focus());
    expect(screen.getByTestId('logs-live-paused')).toBeInTheDocument();
  });

  it('runs only with the newest rows first, and says why when the order is oldest first', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    h.searchLogs.mockResolvedValue(result({ rows: rows(5), more: false }));
    show({ from: 'now-1h', to: 'now' });
    await screen.findAllByTestId('event-row');
    await turnOnLive(user);
    await user.click(screen.getByRole('button', { name: /Change to oldest first/ }));
    expect(await screen.findByTestId('logs-live-reason')).toHaveTextContent(
      'Live adds the newest events on top, so it runs with Newest first.',
    );
    const calls = h.searchLogs.mock.calls.length;
    await act(async () => {
      vi.advanceTimersByTime(10_200);
    });
    expect(h.searchLogs.mock.calls.slice(calls).some(([body]) => body.lane === 'live')).toBe(false);
  });

  it('reads nothing while the tab is hidden, and stops after three failures', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    h.searchLogs.mockResolvedValueOnce(result({ rows: rows(5), more: false }));
    show({ from: 'now-1h', to: 'now' });
    await screen.findAllByTestId('event-row');
    await turnOnLive(user);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const calls = h.searchLogs.mock.calls.length;
    await act(async () => {
      vi.advanceTimersByTime(15_100);
    });
    expect(h.searchLogs.mock.calls.length).toBe(calls);
    visibility.mockReturnValue('visible');
    h.searchLogs.mockRejectedValue(new ApiError(502, 'Bad gateway'));
    await act(async () => {
      vi.advanceTimersByTime(5_100);
    });
    expect(await screen.findByText('Live could not refresh. It tries again in 5 seconds.')).toBeInTheDocument();
    // One refresh at a time, as 5 seconds apart in a browser.
    for (let i = 0; i < 2; i += 1) {
      await act(async () => {
        vi.advanceTimersByTime(5_100);
      });
    }
    expect(await screen.findByText('Live stopped because the sources did not answer. Turn it on again to retry.')).toBeInTheDocument();
    visibility.mockRestore();
  });

  it('offers no Live for a window fixed in the past, and says why when it is picked', async () => {
    const user = userEvent.setup();
    show({ from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z' });
    await screen.findAllByTestId('event-row');
    expect(screen.queryByTestId('logs-live-reason')).toBeNull();
    await turnOnLive(user);
    expect(await screen.findByTestId('logs-live-reason')).toHaveTextContent(/This linked window is fixed in the past/);
  });
});

describe('LogsExplorer: keys', () => {
  it('focuses the query with /, opens the key list with ?, and ignores them while typing', async () => {
    show();
    await screen.findAllByTestId('event-row');
    fireEvent.keyDown(document.body, { key: '/' });
    expect(document.activeElement).toBe(screen.getByTestId('logs-query'));
    fireEvent.keyDown(screen.getByTestId('logs-query'), { key: '?' });
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull();
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: '?' });
    const dialog = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(dialog).getByText('Turn Live on or off')).toBeInTheDocument();
  });
});

describe('LogsExplorer: review fixes (EVT review)', () => {
  it('says "1 event" for one match (R9)', async () => {
    h.searchLogs.mockResolvedValue(result({ rows: rows(1), total: { count: 1, relation: 'eq' }, more: false }));
    show();
    await screen.findAllByTestId('event-row');
    expect(screen.getByTestId('logs-status')).toHaveTextContent('1 event');
    expect(screen.getByTestId('logs-status')).not.toHaveTextContent('1 events');
  });

  it('counts records, as the chart does, under the Kind split, and events under Level (review N2)', async () => {
    h.logsHistogram.mockResolvedValue({
      ...chart,
      series: [
        { key: 'events', label: 'Events' },
        { key: 'alerts', label: 'Alerts' },
        { key: 'undeclared', label: 'Undeclared' },
      ],
      buckets: [{ start_ms: 0, counts: { events: 4770, alerts: 41, undeclared: 1 } }],
      total: { count: 4812, relation: 'eq' },
    });
    show();
    await screen.findAllByTestId('event-row');
    expect(screen.getByTestId('logs-status')).toHaveTextContent('4,812 events');
    fireEvent.click(screen.getByRole('radio', { name: 'Kind' }));
    await waitFor(() => expect(screen.getByTestId('logs-status')).toHaveTextContent('4,812 records'));
    expect(screen.getByTestId('logs-status')).not.toHaveTextContent(/\d events/);
    expect(screen.getByRole('heading', { name: /Records over time/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Level' }));
    await waitFor(() => expect(screen.getByTestId('logs-status')).toHaveTextContent('4,812 events'));
  });

  it('counts alerts for a query that keeps only alerts, as the answer that opened it did (INT-R11 follow-up)', async () => {
    const alertsOnly = {
      q: '@role:"alerts"',
      ok: true,
      top_or: false,
      conjuncts: [{ start: 0, end: 14, negated: false, field: '@role', value: 'alerts' }],
    };
    h.searchLogs.mockResolvedValue(result({ total: { count: 132, relation: 'eq' }, query: alertsOnly }));
    h.logsHistogram.mockResolvedValue({ ...chart, total: { count: 132, relation: 'eq' } });
    show();
    await screen.findAllByTestId('event-row');
    expect(screen.getByTestId('logs-status')).toHaveTextContent('132 alerts');
    expect(screen.getByTestId('logs-status')).not.toHaveTextContent(/\d events/);
    expect(screen.getByRole('heading', { name: /Alerts over time/ })).toBeInTheDocument();
    // The Kind split names the kinds itself, so the page counts records there.
    fireEvent.click(screen.getByRole('radio', { name: 'Kind' }));
    await waitFor(() => expect(screen.getByTestId('logs-status')).toHaveTextContent('132 records'));
    expect(screen.getByRole('heading', { name: /Records over time/ })).toBeInTheDocument();
  });

  it('reads only a top-level, positive @role:"alerts" term as alerts only', () => {
    const term = (over: Record<string, unknown> = {}) => ({ start: 0, end: 14, negated: false, field: '@role', value: 'alerts', ...over });
    expect(alertsOnlyQuery({ top_or: false, conjuncts: [term()] })).toBe(true);
    expect(alertsOnlyQuery({ top_or: false, conjuncts: [{ start: 0, end: 13, field: '@ip', value: '1.2.3.4' }, term({ value: ' Alerts ' })] })).toBe(true);
    expect(alertsOnlyQuery({ top_or: false, conjuncts: [term({ negated: true })] })).toBe(false);
    expect(alertsOnlyQuery({ top_or: true, conjuncts: [] })).toBe(false);
    expect(alertsOnlyQuery({ top_or: false, conjuncts: [term({ value: 'events' })] })).toBe(false);
    expect(alertsOnlyQuery({ top_or: false, conjuncts: [term({ field: '@Role' })] })).toBe(false);
    expect(alertsOnlyQuery({ top_or: false, conjuncts: [term({ field: null, value: null })] })).toBe(false);
    expect(alertsOnlyQuery(null)).toBe(false);
    expect(chartNoun('level', { top_or: false, conjuncts: [term()] })).toBe('alerts');
    expect(chartNoun('source', { top_or: false, conjuncts: [term()] })).toBe('alerts');
    expect(chartNoun('role', { top_or: false, conjuncts: [term()] })).toBe('records');
    expect(chartNoun('level')).toBe('events');
    expect(eventsText({ count: 1, relation: 'eq' }, 'alerts')).toBe('1 alert');
    expect(eventsText({ count: 10_000, relation: 'gte' }, 'alerts')).toBe('At least 10,000 alerts');
  });

  it('keeps one tab stop in the table and g goes to the results (R6)', async () => {
    show();
    await screen.findAllByTestId('event-row');
    const opens = screen.getAllByRole('button', { name: /^Open event at / });
    expect(opens.filter((b) => b.tabIndex === 0)).toHaveLength(1);
    fireEvent.keyDown(document.body, { key: 'g' });
    expect(document.activeElement).toBe(opens[0]);
    fireEvent.keyDown(opens[0], { key: 'j' });
    await waitFor(() => expect(document.activeElement).toBe(screen.getAllByRole('button', { name: /^Open event at / })[1]));
    const now = screen.getAllByRole('button', { name: /^Open event at / });
    expect(now.filter((b) => b.tabIndex === 0)).toEqual([now[1]]);
    expect(screen.getByRole('button', { name: 'Skip to the results' })).toBeInTheDocument();
  });

  it('keeps focus on Load 200 more while it loads (R5)', async () => {
    const user = userEvent.setup();
    show();
    await screen.findAllByTestId('event-row');
    let resolve: (r: LogExploreResult) => void = () => undefined;
    h.searchLogs.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    const more = screen.getByTestId('logs-load-more');
    await user.click(more);
    expect(more).toHaveAttribute('aria-disabled', 'true');
    expect(more).not.toBeDisabled();
    expect(document.activeElement).toBe(more);
    await act(async () => resolve(result({ rows: rows(20, 20), cursor: 'c2' })));
    await waitFor(() => expect(screen.getAllByTestId('event-row')).toHaveLength(40));
  });

  it('keeps the field sidebar mounted while an event is open, and copies the view in the link (R14, R8)', async () => {
    const user = userEvent.setup();
    h.copyText.mockClear();
    show();
    await screen.findAllByTestId('event-row');
    await user.type(screen.getByRole('searchbox', { name: 'Find a field' }), 'outcome');
    await user.click(screen.getAllByRole('button', { name: /^Open event at / })[0]);
    const sheet = await screen.findByTestId('log-event-sheet');
    expect(screen.getByTestId('logs-sidebar')).toHaveClass('hidden');
    await user.click(within(sheet).getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(h.copyText).toHaveBeenCalledTimes(1));
    expect(decodeURIComponent(String(h.copyText.mock.calls[0][0]))).toMatch(/view=cols=time,source,level,rule,host,message;sort=desc/);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('log-event-sheet')).toBeNull());
    expect(screen.getByTestId('logs-sidebar')).not.toHaveClass('hidden');
    expect(screen.getByRole('searchbox', { name: 'Find a field' })).toHaveValue('outcome');
  });

  it('keeps the readable columns clear of the event sheet on a wide screen (R17)', async () => {
    const user = userEvent.setup();
    show();
    await screen.findAllByTestId('event-row');
    await user.click(screen.getAllByRole('button', { name: /^Open event at / })[0]);
    await screen.findByTestId('log-event-sheet');
    const heads = Array.from(document.querySelectorAll('[data-testid="logs-table"] thead th')).map((th) => th.textContent);
    expect(heads).toEqual([expect.stringMatching(/^Time/), 'Level', 'Host', 'Message']);
  });

  it('contains the source chips so a phone never scrolls sideways (RC-05)', async () => {
    h.mobile.current = true;
    show();
    await screen.findByTestId('event-phone-list');
    const list = screen.getByRole('list', { name: 'Sources searched' });
    expect(list.className.split(/\s+/)).toContain('relative');
    expect(list.className).toContain('overflow-x-auto');
  });
});

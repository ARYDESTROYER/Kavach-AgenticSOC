/**
 * The Logs explorer on panels (Round 21 UIG2-D8, D15, D16, D21): Fields, the chart and the
 * results are panels, the table sits flush in the results panel, the chart's caption opens its
 * explanation, Refresh is the shared RefreshButton bound to the search, Shortcuts is a labelled
 * menu button from 640px only, the picker is 32px and the Source column follows the strip's names.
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
  small: { current: false },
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
  // The header's "640px and wider" query follows the phone flag; every other query reads wide.
  useMediaQuery: (q: string) => (q === '(min-width: 640px)' ? !h.small.current : h.wide.current),
}));
// The test setup's canvas measures 0, so the Source column's measure is injected here.
vi.mock('../source-width', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../source-width')>()),
  measureCellText: (text: string) => text.length * 6,
}));

import { ApiError } from '@/lib/api';
import type { LogExploreResult, LogExploreRow, LogExploreSourceStatus, LogHistogramResult } from '@/lib/types-logs';
import { TooltipProvider } from '@/ui/tooltip';
import { optsFromHash } from '@/soc/router';

import { LogsExplorer } from '../LogsExplorer';
import { SOURCE_CELL_CHROME } from '../source-width';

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
  h.small.current = false;
});
afterEach(() => {
  vi.useRealTimers();
  window.location.hash = '';
});


describe('LogsExplorer on panels (UIG2)', () => {
  it('Fields, the chart and the results are panels', async () => {
    show();
    await screen.findAllByTestId('event-row');
    const sidebar = screen.getByTestId('logs-sidebar');
    const fields = sidebar.querySelector('.surface-panel') as HTMLElement;
    expect(fields).not.toBeNull();
    expect(within(fields).getByRole('heading', { name: 'Fields' })).toBeInTheDocument();
    // The sidebar inside the panel leaves out its own heading: one "Fields" heading.
    expect(within(sidebar).getAllByRole('heading', { name: 'Fields' })).toHaveLength(1);
    expect(screen.getByTestId('logs-volume')).toHaveClass('surface-panel');
    const results = screen.getByTestId('logs-results');
    expect(results).toHaveClass('surface-panel');
    expect(results).toHaveAccessibleName('Results');
    expect(within(results).getByTestId('logs-status')).toBeInTheDocument();
  });

  it('the table sits flush in the results panel', async () => {
    show();
    await screen.findAllByTestId('event-row');
    const table = screen.getByTestId('logs-table');
    expect(screen.getByTestId('logs-results')).toContainElement(table);
    expect(table).toHaveClass('rounded-none', 'border-0', 'bg-transparent');
  });

  it('the chart caption opens the chart explanation', async () => {
    show();
    await screen.findAllByTestId('event-row');
    const chart = screen.getByTestId('logs-volume');
    expect(within(chart).getByRole('heading', { name: 'Events over time' })).toBeInTheDocument();
    const caption = chart.querySelector('[data-panel-caption]') as HTMLElement;
    expect(caption).toHaveTextContent('one-minute bars');
    expect(within(caption).getByRole('button', { name: /one-minute bars/ })).toBeInTheDocument();
  });

  it('Refresh is a RefreshButton bound to the search phase', async () => {
    let resolve: (r: LogExploreResult) => void = () => undefined;
    show();
    await screen.findAllByTestId('event-row');
    h.searchLogs.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    const refresh = screen.getByRole('button', { name: 'Refresh results' });
    expect(refresh.closest('[data-page-header-controls]')).not.toBeNull();
    fireEvent.click(refresh);
    await waitFor(() => expect(refresh).toHaveAttribute('aria-busy', 'true'));
    await act(async () => resolve(result()));
    await waitFor(() => expect(refresh).not.toHaveAttribute('aria-busy', 'true'));
  });

  it('Shortcuts is in the menu from 640px and absent below', async () => {
    const { unmount } = show();
    await screen.findAllByTestId('event-row');
    const shortcuts = screen.getByRole('button', { name: 'Shortcuts' });
    expect(shortcuts.closest('[data-page-header-menu]')).not.toBeNull();
    fireEvent.click(shortcuts);
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
    unmount();
    h.small.current = true;
    show();
    await screen.findAllByTestId('event-row');
    expect(screen.queryByRole('button', { name: 'Shortcuts' })).toBeNull();
    expect(document.querySelector('[data-page-header-menu]')).toBeNull();
  });

  it('the picker is size sm', async () => {
    show();
    await screen.findAllByTestId('event-row');
    const header = document.querySelector('[data-page-header-controls]') as HTMLElement;
    const trigger = within(header).getByRole('combobox', { name: /, auto-refresh/ });
    expect(trigger).toHaveClass('h-8');
    expect(trigger).toHaveTextContent('Live off');
  });

  it("the Source column width follows the strip's names", async () => {
    const name = 'Splunk Enterprise Security (HEC)';
    h.searchLogs.mockResolvedValue(
      result({ rows: rows(3).map((r) => ({ ...r, source_name: name })), sources: [source({ source_name: name })] }),
    );
    show();
    await screen.findAllByTestId('event-row');
    // "Splunk Enterprise Security" is 26 characters at 6 px each, plus the cell chrome.
    const expected = 26 * 6 + SOURCE_CELL_CHROME;
    const col = screen.getByTestId('logs-table').querySelector('col[data-col="source"], colgroup col:nth-child(2)') as HTMLElement | null;
    const header = screen.getByRole('columnheader', { name: 'Source' });
    const width = col?.style.width || header.style.width;
    expect(width).toBe(`${expected}px`);
  });
});

/**
 * Round 19 review fix (CON-1, CON-2, DEMO-12): the source page's Events tab is drawn by the
 * one `EventTable` over the Logs explorer's search (`@source:"<id>"`, the last 24 hours, the
 * newest 25), so an event reads here as it does in Logs: a module that logged an event is
 * never shown as its rule, the level is the one row grammar, and a row opens the one event
 * sheet. It also says when the source is turned off, how many events it holds, and when the
 * read failed, with Try again.
 */
import * as React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe, toHaveNoViolations } from 'jest-axe';

const h = vi.hoisted(() => ({ sheet: vi.fn(), demoActive: false }));
vi.mock('@/soc/demo', () => ({
  useDemo: () => ({ status: {}, active: h.demoActive, loading: false, expected: false, refresh: vi.fn() }),
}));
vi.mock('@/soc/components/logs/EventSheet', () => {
  function EventSheet(props: { eventRef: { id: string } | null; onOpenChange: (open: boolean) => void }) {
    h.sheet(props);
    return <div data-testid="event-sheet">{props.eventRef?.id}</div>;
  }
  return { EventSheet, default: EventSheet };
});

import { ApiError } from '@/lib/api';
import type { SourceInstance } from '@/lib/types';
import type { LogExploreResult, LogExploreRow } from '@/lib/types-logs';
import { TooltipProvider } from '@/ui/tooltip';

import { eventRowKey } from '@/soc/components/logs/EventTable';

import { EventsTab, SOURCE_EVENTS_DEMO_ONLY, SOURCE_EVENTS_ROWS, SOURCE_EVENTS_UNLISTED } from '../page/tabs';

expect.extend(toHaveNoViolations);

const SOURCE = { id: 'demo-elastic', source_type: 'elasticsearch', display_name: 'Elasticsearch (ECS logs)', can_browse: true, enabled: true } as SourceInstance;

const row = (id: string, over: Partial<LogExploreRow> = {}): LogExploreRow => ({
  id,
  index: 'logs-demo-ecs-events-2026.12.13',
  ts: '2026-12-13T10:22:37Z',
  ts_ms: Date.parse('2026-12-13T10:22:37Z'),
  source_id: 'demo-elastic',
  source_name: 'Elasticsearch (ECS logs)',
  role: 'events',
  level: 'info',
  message: 'GET /search 304',
  ...over,
});

const RESULT: LogExploreResult = {
  rows: [
    // The module that logged an event: never a rule (CON-2).
    row('e1', { rule: 'nginx', rule_kind: 'module', message: '<b>GET /search 304</b>' }),
    row('e2', { ts: '2026-12-13T10:20:00Z', ts_ms: Date.parse('2026-12-13T10:20:00Z'), role: 'alerts', level: 'high', rule: 'Port scan', rule_kind: 'name' }),
  ],
  sources: [{ source_id: 'demo-elastic', ok: true, total: { count: 812, relation: 'eq' }, scale_max: 100 }],
  total: { count: 812, relation: 'eq' },
  window: { from_ms: 0, to_ms: 1, from_iso: '', to_iso: '', now_ms: 1 },
  query: { q: '@source:"demo-elastic"', ok: true },
};

function show(search: (...args: unknown[]) => Promise<LogExploreResult> = vi.fn(async () => RESULT), source: SourceInstance = SOURCE) {
  const onOpenLogs = vi.fn();
  render(
    <TooltipProvider>
      <EventsTab source={source} onOpenLogs={onOpenLogs} search={search as never} />
    </TooltipProvider>,
  );
  return { search, onOpenLogs };
}

describe('EventsTab', () => {
  it('reads the newest 25 events of the last 24 hours through the explorer search', async () => {
    const search = vi.fn(async () => RESULT);
    show(search);
    await screen.findAllByTestId('event-row');
    const body = (search.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    expect(body).toMatchObject({ q: '@source:"demo-elastic"', size: SOURCE_EVENTS_ROWS, sort: 'desc', lane: 'browse' });
    expect(Date.parse(String(body.to)) - Date.parse(String(body.from))).toBe(86_400_000);
    expect(screen.getByTestId('source-events-count')).toHaveTextContent('2 of 812 events');
  });

  it('draws the one event table: Level, never a module as the rule, values as text', async () => {
    show();
    const rows = await screen.findAllByTestId('event-row');
    const heads = screen.getAllByRole('columnheader').map((th) => th.textContent);
    expect(heads).toEqual([expect.stringMatching(/^Time \(/), 'Level', 'Rule', 'Message']);
    const cells = within(rows[0]).getAllByRole('cell').map((td) => td.textContent);
    expect(cells[2]).toBe('');
    expect(within(rows[0]).queryByText('nginx')).toBeNull();
    // A detection's own rule name is a rule link.
    expect(within(rows[1]).getByRole('button', { name: 'Open rule Port scan' })).toBeInTheDocument();
    expect(screen.getByText('<b>GET /search 304</b>')).toBeInTheDocument();
    expect(document.querySelector('[data-testid="source-events"] b')).toBeNull();
  });

  it('opens a row in the one event sheet', async () => {
    const user = userEvent.setup();
    show();
    await user.click((await screen.findAllByRole('button', { name: /^Open event at / }))[0]);
    expect(await screen.findByTestId('event-sheet')).toHaveTextContent('e1');
    expect(h.sheet).toHaveBeenLastCalledWith(
      expect.objectContaining({ eventRef: { source_id: 'demo-elastic', id: 'e1', index: 'logs-demo-ecs-events-2026.12.13' } }),
    );
  });

  it('shows the loading state, then says when the read failed and tries again', async () => {
    const user = userEvent.setup();
    let fail: (e: unknown) => void = () => undefined;
    const search = vi
      .fn()
      .mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)))
      .mockResolvedValueOnce(RESULT);
    show(search);
    expect(screen.getByText('Loading the events')).toBeInTheDocument();
    fail(new Error('Network down'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findAllByTestId('event-row');
    expect(search).toHaveBeenCalledTimes(2);
  });

  it('never reads a source that cannot list its events, and says so without Try again', async () => {
    const search = vi.fn(async () => RESULT);
    show(search, { ...SOURCE, source_type: 'plugin-siem', can_browse: false, enabled: false } as SourceInstance);
    expect(screen.getByTestId('source-events-unlisted')).toHaveTextContent(SOURCE_EVENTS_UNLISTED);
    expect(search).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open in Logs' })).toBeNull();
    // A turned-off source that holds nothing readable is not told "these are the events it still holds".
    expect(screen.queryByTestId('source-events-off')).toBeNull();
  });

  it('says the source cannot list its events when the explorer does not search it (unknown_source)', async () => {
    const unknown = new ApiError(400, 'The query has a problem. See the marked part.', {
      detail: {
        code: 'logs_query_invalid',
        message: 'The query has a problem. See the marked part.',
        issues: [{ code: 'unknown_source', message: 'No source in this search is named "demo-elastic".', severity: 'error', start: 8, end: 22 }],
      },
    });
    const search = vi.fn(async () => {
      throw unknown;
    });
    show(search);
    expect(await screen.findByTestId('source-events-unlisted')).toHaveTextContent(SOURCE_EVENTS_UNLISTED);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByText('The query has a problem. See the marked part.')).toBeNull();
    // Open in Logs would lead to the same refusal (leftover L10).
    expect(screen.queryByRole('button', { name: 'Open in Logs' })).toBeNull();
  });

  it('hides Open in Logs while the tab cannot list the events, and names Demo mode for a real source (leftover L10)', async () => {
    const unknown = () =>
      new ApiError(400, 'The query has a problem. See the marked part.', {
        detail: {
          code: 'logs_query_invalid',
          message: 'The query has a problem. See the marked part.',
          issues: [{ code: 'unknown_source', message: 'No source in this search is named "corp".', severity: 'error', start: 8, end: 14 }],
        },
      });
    const real = { ...SOURCE, id: 'corp', display_name: 'Corporate SIEM', demo: false } as SourceInstance;
    h.demoActive = true;
    try {
      // A real source page left open when Demo mode is turned on: the explorer reads only the Demo sources.
      show(vi.fn(async () => {
        throw unknown();
      }), real);
      expect(await screen.findByTestId('source-events-unlisted')).toHaveTextContent(SOURCE_EVENTS_DEMO_ONLY);
      expect(screen.queryByRole('button', { name: 'Open in Logs' })).toBeNull();
    } finally {
      h.demoActive = false;
    }
  });

  it('keeps the permanent reason for a real source without browse while Demo mode is on', () => {
    const search = vi.fn(async () => RESULT);
    h.demoActive = true;
    try {
      show(search, { ...SOURCE, source_type: 'plugin-siem', can_browse: false, demo: false } as SourceInstance);
      // It could not list its events outside Demo mode either, so Demo mode is not the reason.
      expect(screen.getByTestId('source-events-unlisted')).toHaveTextContent(SOURCE_EVENTS_UNLISTED);
      expect(screen.getByTestId('source-events-unlisted')).not.toHaveTextContent(SOURCE_EVENTS_DEMO_ONLY);
      expect(search).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: 'Open in Logs' })).toBeNull();
    } finally {
      h.demoActive = false;
    }
  });

  it('says the bare sentence for a Demo source, or with Demo mode off, without Open in Logs (leftover L10)', async () => {
    const none = () =>
      new ApiError(503, 'No source can be searched yet. Add a source in Sources.', {
        detail: { code: 'logs_no_sources', message: 'No source can be searched yet. Add a source in Sources.' },
      });
    h.demoActive = true;
    try {
      show(vi.fn(async () => {
        throw none();
      }), { ...SOURCE, demo: true } as SourceInstance);
      expect(await screen.findByTestId('source-events-unlisted')).toHaveTextContent(SOURCE_EVENTS_UNLISTED);
      expect(screen.queryByRole('button', { name: 'Open in Logs' })).toBeNull();
    } finally {
      h.demoActive = false;
    }
  });

  it('says the source cannot list its events when no source can be searched (logs_no_sources)', async () => {
    const none = new ApiError(503, 'No source can be searched yet. Add a source in Sources.', {
      detail: { code: 'logs_no_sources', message: 'No source can be searched yet. Add a source in Sources.' },
    });
    const search = vi.fn(async () => {
      throw none;
    });
    show(search);
    expect(await screen.findByTestId('source-events-unlisted')).toHaveTextContent(SOURCE_EVENTS_UNLISTED);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('still shows another query error with Try again', async () => {
    const other = new ApiError(400, 'The time range is not valid.', {
      detail: { code: 'logs_window_invalid', message: 'The time range is not valid.' },
    });
    show(
      vi.fn(async () => {
        throw other;
      }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('The time range is not valid.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByTestId('source-events-unlisted')).toBeNull();
  });

  it('says when the source is turned off, and still reads what it holds', async () => {
    show(vi.fn(async () => RESULT), { ...SOURCE, enabled: false } as SourceInstance);
    expect(await screen.findByTestId('source-events-off')).toHaveTextContent(
      'This source is turned off, so nothing new arrives from it. These are the events it still holds.',
    );
    await screen.findAllByTestId('event-row');
  });

  it('says when there is nothing in the last 24 hours, and links to Logs', async () => {
    const user = userEvent.setup();
    const empty: LogExploreResult = { ...RESULT, rows: [], sources: [{ source_id: 'demo-elastic', ok: true, total: { count: 0, relation: 'eq' } }] };
    const { onOpenLogs } = show(vi.fn(async () => empty));
    expect(await screen.findByText('No events in the last 24 hours.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open in Logs' }));
    expect(onOpenLogs).toHaveBeenCalled();
  });

  it('draws every row once when a source repeats an event id (a Demo simulator can)', async () => {
    const errorSpy = vi.spyOn(console, 'error');
    const same = (message: string) => row('push:dup', { index: undefined, message });
    const result: LogExploreResult = { ...RESULT, rows: [same('first'), same('second'), same('third')] };
    show(vi.fn(async () => result));
    expect(await screen.findAllByTestId('event-row')).toHaveLength(3);
    expect(screen.getByText('second')).toBeInTheDocument();
    expect(new Set(result.rows!.map((r, i) => eventRowKey(r, i))).size).toBe(3);
    expect(errorSpy).not.toHaveBeenCalledWith(expect.stringContaining('same key'), expect.anything(), expect.anything());
    errorSpy.mockRestore();
  });

  it('has no accessibility violations', async () => {
    show();
    await screen.findAllByTestId('event-row');
    expect(await axe(screen.getByTestId('source-events'))).toHaveNoViolations();
  });
});

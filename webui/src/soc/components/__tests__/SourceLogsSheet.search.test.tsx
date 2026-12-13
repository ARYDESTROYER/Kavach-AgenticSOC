/**
 * SourceLogsSheet (Round 19, EVT SPEC 5.12): a source's Browse reads the last 24 hours
 * through the explorer's search with `@source:"<id>"` (written by the one serialiser), 50
 * rows, draws them in the one event table, opens an event in place of the list ("Back to
 * recent events", focus back on its row), and "Open in Logs" carries the same query.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api-log-event', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-log-event')>()),
  getLogEvent: vi.fn(async () => ({
    source_id: 'src-1',
    source_name: 'Prod Elasticsearch',
    id: 'e1',
    index: 'logs-1',
    available: true,
    reason: null,
    ts: '2026-12-13T02:58:04Z',
    row: { host: 'web-01', message: 'failed login' },
    raw: { host: { name: 'web-01' } },
  })),
}));

import type { SourceInstance } from '@/lib/types';
import type { LogExploreResult } from '@/lib/types-logs';
import { TooltipProvider } from '@/ui/tooltip';
import { optsFromHash } from '@/soc/router';

import { SOURCE_BROWSE_ROWS, SourceLogsSheet } from '../SourceLogsSheet';

const source = { id: 'src-1', source_type: 'elastic', display_name: 'Prod Elasticsearch', severity_scale_max: 15 } as SourceInstance;

const RESULT: LogExploreResult = {
  rows: [
    { id: 'e1', index: 'logs-1', ts: '2026-12-13T02:58:04Z', ts_ms: Date.parse('2026-12-13T02:58:04Z'), source_id: 'src-1', source_name: 'Prod Elasticsearch', level: 'high', severity: 12, host: 'web-01', message: '<b>failed login</b>', rule: 'auth.failed' },
    { id: 'e2', index: 'logs-1', ts: '2026-12-13T02:57:04Z', ts_ms: Date.parse('2026-12-13T02:57:04Z'), source_id: 'src-1', source_name: 'Prod Elasticsearch', level: 'info', host: 'web-02', message: 'ok' },
  ],
  sources: [{ source_id: 'src-1', source_name: 'Prod Elasticsearch', ok: true, total: { count: 812, relation: 'eq' }, scale_max: 15 }],
  total: { count: 812, relation: 'eq' },
  window: { from_ms: 0, to_ms: 1, from_iso: '', to_iso: '', now_ms: 1 },
  query: { q: '@source:"src-1"', ok: true },
};

function show(search = vi.fn(async () => RESULT)) {
  render(
    <TooltipProvider>
      <SourceLogsSheet source={source} onClose={vi.fn()} search={search} />
    </TooltipProvider>,
  );
  return search;
}

describe('SourceLogsSheet on the explorer search', () => {
  it('reads the last 24 hours of the source, 50 rows, written by the one serialiser', async () => {
    const search = show();
    expect(await screen.findByRole('heading', { name: 'Prod Elasticsearch: recent events' })).toBeInTheDocument();
    await screen.findAllByTestId('event-row');
    const body = search.mock.calls[0][0];
    expect(body).toMatchObject({ q: '@source:"src-1"', size: SOURCE_BROWSE_ROWS, sort: 'desc', lane: 'browse' });
    expect(Date.parse(String(body.to)) - Date.parse(String(body.from))).toBe(86_400_000);
    expect(screen.getByTestId('source-browse-count')).toHaveTextContent('2 of 812 events');
    // Untrusted values stay text.
    expect(screen.getByText('<b>failed login</b>')).toBeInTheDocument();
    expect(document.querySelector('[data-testid="source-browse"] b')).toBeNull();
    // The columns of a Browse: time, level, rule, host, message.
    const heads = screen.getAllByRole('columnheader').map((th) => th.textContent);
    expect(heads).toEqual([expect.stringMatching(/^Time \(/), 'Level', 'Rule', 'Host', 'Message']);
    // Open in Logs carries the same query.
    window.location.hash = screen.getByRole('link', { name: 'Open in Logs' }).getAttribute('href') ?? '';
    expect(optsFromHash()).toEqual({ q: '@source:"src-1"', from: 'now-24h', to: 'now' });
    window.location.hash = '';
  });

  it('opens an event in place of the list and comes back to its row', async () => {
    const user = userEvent.setup();
    show();
    const open = (await screen.findAllByRole('button', { name: /^Open event at / }))[0];
    await user.click(open);
    const sheet = screen.getByTestId('source-logs-sheet');
    expect(await within(sheet).findByTestId('log-event-facts')).toHaveTextContent('web-01');
    expect(within(sheet).queryByTestId('source-browse')).toBeNull();
    await user.click(within(sheet).getByRole('button', { name: 'Back to recent events' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getAllByRole('button', { name: /^Open event at / })[0]));
  });

  it('says when the read failed, and tries again', async () => {
    const user = userEvent.setup();
    const search = vi.fn().mockRejectedValueOnce(new Error('Network down')).mockResolvedValueOnce(RESULT);
    show(search);
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findAllByTestId('event-row');
    expect(search).toHaveBeenCalledTimes(2);
  });

  it('says when the source is turned off, and still reads what it holds (RC-06)', async () => {
    const search = vi.fn(async () => RESULT);
    render(
      <TooltipProvider>
        <SourceLogsSheet source={{ ...source, enabled: false } as SourceInstance} onClose={vi.fn()} search={search} />
      </TooltipProvider>,
    );
    expect(await screen.findByTestId('source-browse-off')).toHaveTextContent(
      'This source is turned off, so nothing new arrives from it. These are the events it still holds.',
    );
    await screen.findAllByTestId('event-row');
  });

  it("puts focus on the event's heading when it opens in place of the list (R5)", async () => {
    const user = userEvent.setup();
    show();
    const opens = await screen.findAllByRole('button', { name: /^Open event at / });
    await user.click(opens[0]);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Event' })));
    expect(document.activeElement).not.toBe(document.body);
  });
});


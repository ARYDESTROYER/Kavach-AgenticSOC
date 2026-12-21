/**
 * Round 19 (EVT SPEC 5.9): the events around one event. Same source, host or user; the
 * earlier events oldest first, the event itself marked "This event", the later events;
 * each side grows by 5, then 25, up to 100; an empty side and a missing value say so.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { LogContextResult, LogExploreRow } from '@/lib/types-logs';
import { TooltipProvider } from '@/ui/tooltip';

import { SurroundingEvents, nextSideCount } from '../SurroundingEvents';

const at = (id: string, sec: number, over: Partial<LogExploreRow> = {}): LogExploreRow => ({
  id,
  ts: `2026-12-13T02:58:${String(sec).padStart(2, '0')}Z`,
  ts_ms: Date.parse(`2026-12-13T02:58:${String(sec).padStart(2, '0')}Z`),
  source_id: 'demo-elastic',
  source_name: 'Elasticsearch (ECS logs)',
  host: 'ws-0155',
  message: `event ${id}`,
  ...over,
});

const ANCHOR = at('anchor', 30);

function result(over: Partial<LogContextResult> = {}): LogContextResult {
  return {
    source_id: 'demo-elastic',
    available: true,
    anchor: ANCHOR,
    before: [at('b1', 29), at('b2', 28)],
    after: [at('a1', 31)],
    before_more: true,
    after_more: false,
    same: 'source',
    ...over,
  };
}

function show(load = vi.fn(async () => result()), onOpenEvent = vi.fn()) {
  render(
    <TooltipProvider>
      <SurroundingEvents anchor={{ source_id: 'demo-elastic', id: 'anchor' }} anchorRow={ANCHOR} onBack={vi.fn()} onOpenEvent={onOpenEvent} load={load} />
    </TooltipProvider>,
  );
  return { load, onOpenEvent };
}

describe('SurroundingEvents', () => {
  it('lists earlier events oldest first, marks the event and grows a side on request', async () => {
    const user = userEvent.setup();
    const { load } = show();
    const rows = await screen.findAllByTestId('event-row');
    expect(rows.map((r) => within(r).getAllByRole('cell').at(-1)?.textContent)).toEqual([
      'event b2',
      'event b1',
      'This eventevent anchor',
      'event a1',
    ]);
    expect(within(rows[2]).getByText('This event')).toBeInTheDocument();
    expect(load).toHaveBeenLastCalledWith(
      expect.objectContaining({ source_id: 'demo-elastic', id: 'anchor', before: 10, after: 10, same: 'source', lane: 'context' }),
      expect.any(AbortSignal),
    );
    await user.click(screen.getByRole('button', { name: 'Show 5 earlier' }));
    await waitFor(() => expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ before: 15 }), expect.any(AbortSignal)));
    // No more later events: no button for that side.
    expect(screen.queryByRole('button', { name: /later$/ })).toBeNull();
  });

  it('opens another event, and says when a side is empty or the value is missing', async () => {
    const user = userEvent.setup();
    const load = vi.fn(async () => result({ after: [], same: 'host', same_unavailable: true }));
    const { onOpenEvent } = show(load);
    await screen.findAllByTestId('event-row');
    expect(screen.getByText('No later events in this source.')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Same host' }));
    expect(await screen.findByText("This event has no host, so these are the source's events.")).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: /^Open event at / })[0]);
    expect(onOpenEvent).toHaveBeenCalledWith({ source_id: 'demo-elastic', id: 'b2', index: null }, expect.objectContaining({ id: 'b2' }));
  });

  it('names the day of the first rows and of each day after it, so rows across midnight read as two days', async () => {
    // Noon UTC keeps each row on its own day in any test zone.
    const noon = (id: string, day: string, sec: number) =>
      at(id, sec, { ts: `${day}T12:00:${String(sec).padStart(2, '0')}Z`, ts_ms: Date.parse(`${day}T12:00:${String(sec).padStart(2, '0')}Z`) });
    const anchor = noon('anchor', '2026-12-13', 30);
    const load = vi.fn(async () => result({ anchor, before: [noon('b1', '2026-12-12', 10)], after: [noon('a1', '2026-12-13', 40)] }));
    render(
      <TooltipProvider>
        <SurroundingEvents anchor={{ source_id: 'demo-elastic', id: 'anchor' }} anchorRow={anchor} onBack={vi.fn()} onOpenEvent={vi.fn()} load={load} />
      </TooltipProvider>,
    );
    await screen.findAllByTestId('event-row');
    const days = Array.from(document.querySelectorAll('tr[data-day-row]')).map((tr) => tr.textContent);
    expect(days).toEqual(['12 Dec 2026', '13 Dec 2026']);
    expect(screen.getByRole('button', { name: /^Open event at \d\d:\d\d:10 on 12 Dec 2026 / })).toBeInTheDocument();
  });

  it('names the one day when every row is on it', async () => {
    show();
    await screen.findAllByTestId('event-row');
    expect(document.querySelectorAll('tr[data-day-row]')).toHaveLength(1);
  });

  it('grows by 5, then 25, to at most 100', () => {
    expect(nextSideCount(10)).toBe(15);
    expect(nextSideCount(15)).toBe(40);
    expect(nextSideCount(90)).toBe(100);
  });
});

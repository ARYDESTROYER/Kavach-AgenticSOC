/**
 * SourceLogsSheet: a source that returns one event id for several rows (Demo Mode's
 * simulators can repeat an id) still draws every row once, each with its own key, so
 * nothing is dropped or duplicated by React's reconciliation (Round 19: the one event
 * table keys rows by source, index, id and position).
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { SourceInstance } from '@/lib/types';
import type { LogExploreResult, LogExploreRow } from '@/lib/types-logs';
import { TooltipProvider } from '@/ui/tooltip';

import { SourceLogsSheet } from '../SourceLogsSheet';
import { eventRowKey } from '../logs/EventTable';

const source = { id: 'demo-splunk', source_type: 'splunk', display_name: 'Splunk' } as SourceInstance;
const same = (msg: string): LogExploreRow => ({
  id: 'push:dup',
  ts: '2026-12-13T02:58:04Z',
  ts_ms: Date.parse('2026-12-13T02:58:04Z'),
  source_id: 'demo-splunk',
  message: msg,
});

describe('SourceLogsSheet repeated event ids', () => {
  it('draws every row once with its own key', async () => {
    const errorSpy = vi.spyOn(console, 'error');
    const result: LogExploreResult = {
      rows: [same('first'), same('second'), same('third')],
      sources: [{ source_id: 'demo-splunk', ok: true, total: { count: 3, relation: 'eq' } }],
      window: { from_ms: 0, to_ms: 1, from_iso: '', to_iso: '', now_ms: 1 },
      query: { q: '', ok: true },
    };
    render(
      <TooltipProvider>
        <SourceLogsSheet source={source} onClose={vi.fn()} search={vi.fn(async () => result)} />
      </TooltipProvider>,
    );
    expect(await screen.findAllByTestId('event-row')).toHaveLength(3);
    expect(screen.getByText('second')).toBeInTheDocument();
    const keys = result.rows!.map((row, i) => eventRowKey(row, i));
    expect(new Set(keys).size).toBe(3);
    expect(errorSpy).not.toHaveBeenCalledWith(expect.stringContaining('same key'), expect.anything(), expect.anything());
    errorSpy.mockRestore();
  });
});

/**
 * Round 18 LOGQ (SPEC §6, §8; BLOCKS amendment 40): what an entity answer carries and how
 * the Console shows it.
 *
 * - The runtime validator keeps a query block's `dsl` and `source_id`, a table's
 *   `event_refs` (aligned with the rows, an invalid entry `null`, none on a model-made
 *   block) and the Logs entity opts of an "Open in Logs" ref (`logEntity`,
 *   `logEntityKind`, `logEntityRole`), and rejects a ref with a malformed one.
 * - A query that ran as a native request offers its Query DSL beside the readable query,
 *   indented, as text, with Copy; print shows the readable query only.
 * - A row with a raw event has an open control, "Open record: <time>" (Round 20 review X10:
 *   named by the row's kind, "Open alert" or "Open event" where the table has a Kind column;
 *   the row's click does the same)
 *   that opens the event in a side sheet read through `GET /api/logs/event`.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => vi.fn() }));
const getLogEvent = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-log-event', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-log-event')>();
  return { ...actual, getLogEvent };
});

import { TooltipProvider } from '@/ui/tooltip';

import AnswerBlocks from '../AnswerBlocks';
import { openTargetFor } from '../BlockCard';
import { ENTITY_DSL, ENTITY_OPEN_IN, ENTITY_QUERY_RAW, ENTITY_TABLE_RAW } from '../__fixtures__/round18';
import { QueryView, readableDsl } from '../renderers/SimpleViews';
import { TableView } from '../renderers/TableView';
import { parseBlock, parseEventRef, parseInternalRef } from '../schema';
import type { QueryBlock, TableBlock } from '../schema';

const EVENT = {
  source_id: 'demo-elastic',
  source_name: 'Elasticsearch (ECS logs)',
  id: 'demo-es-0007',
  index: 'logs-demo-ecs-2026.12.07',
  available: true,
  reason: null,
  ts: '2026-12-07T19:19:26Z',
  row: { source_ip: '10.20.1.23', host: 'appsrv02', message: 'Beacon 6 from appsrv02' },
  raw: { '@timestamp': '2026-12-07T19:19:26Z', destination: { ip: '198.51.100.77', port: 443 } },
};

beforeEach(() => {
  getLogEvent.mockReset();
  getLogEvent.mockResolvedValue(EVENT);
});

// I43: the event sheet is a lazy chunk. Load it once before the file, so a case's one second wait
// for the sheet never covers the chunk's first, cold load.
beforeAll(async () => {
  await import('@/soc/components/logs/EventSheet');
});

describe('the runtime validator', () => {
  it('keeps the Query DSL and the source of a query block', () => {
    const block = parseBlock(ENTITY_QUERY_RAW) as QueryBlock;
    expect(block.dsl).toBe(ENTITY_DSL);
    expect(block.source_id).toBe('demo-elastic');
    expect(block.open_in).toEqual(ENTITY_OPEN_IN);
    expect(openTargetFor(block)).toEqual(ENTITY_OPEN_IN);
    const odd = parseBlock({ ...ENTITY_QUERY_RAW, source_id: 'a b', dsl: '   ' }) as QueryBlock;
    expect(odd.source_id).toBeUndefined();
    expect(odd.dsl).toBeUndefined();
  });

  it('keeps the entity opts of an Open in Logs ref and rejects malformed ones', () => {
    expect(parseInternalRef(ENTITY_OPEN_IN)).toEqual(ENTITY_OPEN_IN);
    expect(
      parseInternalRef({ page: 'logs', opts: { logEntity: 'pnair', logEntityKind: 'user', logEntityRole: 'destination' } }),
    ).toEqual({ page: 'logs', opts: { logEntity: 'pnair', logEntityKind: 'user', logEntityRole: 'destination' } });
    expect(parseInternalRef({ page: 'logs', opts: { logEntity: 'x', logEntityKind: 'mac' } })).toBeNull();
    expect(parseInternalRef({ page: 'logs', opts: { logEntity: 'x', logEntityRole: 'sideways' } })).toBeNull();
    expect(parseInternalRef({ page: 'logs', opts: { logEntity: 'two\nlines' } })).toBeNull();
    expect(parseInternalRef({ page: 'logs', opts: { logEntity: 'a‮b' } })).toBeNull();
  });

  it('keeps the alerts role of a level drill and rejects any other role (NP-4)', () => {
    const ref = { page: 'logs', opts: { severity: 'high', logRole: 'alerts', from: 'now-7d', to: 'now' } };
    expect(parseInternalRef(ref)).toEqual(ref);
    expect(parseInternalRef({ page: 'logs', opts: { severity: 'high', logRole: 'events' } })).toBeNull();
    expect(parseInternalRef({ page: 'logs', opts: { severity: 'high', logRole: 'Alerts' } })).toBeNull();
  });

  it('aligns event_refs with the rows and drops what is invalid', () => {
    const block = parseBlock(ENTITY_TABLE_RAW) as TableBlock;
    expect(block.event_refs).toEqual([
      { source_id: 'demo-elastic', id: 'demo-es-0007', index: 'logs-demo-ecs-2026.12.07' },
      { source_id: 'demo-elastic', id: 'demo-es-0006', index: 'logs-demo-ecs-2026.12.07' },
      null,
    ]);
    const short = parseBlock({ ...ENTITY_TABLE_RAW, event_refs: [{ source_id: 'demo-elastic', id: 'x' }] }) as TableBlock;
    expect(short.event_refs).toEqual([{ source_id: 'demo-elastic', id: 'x' }, null, null]);
    const bad = parseBlock({ ...ENTITY_TABLE_RAW, event_refs: [{ source_id: 'a b', id: 'x' }, 'x', { id: 'y' }] }) as TableBlock;
    expect(bad.event_refs).toBeUndefined();
    const ai = parseBlock({ ...ENTITY_TABLE_RAW, provenance: 'ai' }) as TableBlock;
    expect(ai.event_refs).toBeUndefined();
  });

  it('reads one event ref by its grammar', () => {
    expect(parseEventRef({ source_id: 's1', id: 'abc', index: 'logs-2026.12.07' })).toEqual({
      source_id: 's1',
      id: 'abc',
      index: 'logs-2026.12.07',
    });
    expect(parseEventRef({ source_id: 's1', id: 'abc', index: null })).toEqual({ source_id: 's1', id: 'abc' });
    expect(parseEventRef({ source_id: 's1', id: 'abc', index: 'bad index' })).toBeNull();
    expect(parseEventRef({ source_id: 's1', id: 'line\nbreak' })).toBeNull();
    expect(parseEventRef({ source_id: 's1', id: 'abc', extra: 1 })).toBeNull();
  });
});

describe('the query block', () => {
  it('shows the readable query first and the indented Query DSL on demand', async () => {
    const user = userEvent.setup();
    const block = parseBlock(ENTITY_QUERY_RAW) as QueryBlock;
    render(<QueryView block={block} />);
    expect(screen.getByTestId('block-query')).toHaveTextContent('destination.ip : "198.51.100.77"');
    const group = screen.getByRole('radiogroup', { name: 'Query view' });
    await user.click(within(group).getByRole('radio', { name: 'Query DSL' }));
    const dsl = screen.getByTestId('block-query-dsl');
    expect(dsl).toHaveTextContent('"minimum_should_match": 1');
    expect(dsl.textContent).toContain('\n  "size": 0');
    expect(dsl).toHaveTextContent('Query DSL · Elasticsearch (ECS logs) · 12 hits');
    expect(within(dsl).getByRole('button', { name: /copy/i })).toBeInTheDocument();
  });

  it('prints the readable query only', () => {
    render(<QueryView block={parseBlock(ENTITY_QUERY_RAW) as QueryBlock} staticMode />);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.getByTestId('block-query')).toBeInTheDocument();
  });

  it('indents a JSON body and keeps any other text exactly', () => {
    expect(readableDsl('{"a":{"b":1}}')).toBe('{\n  "a": {\n    "b": 1\n  }\n}');
    expect(readableDsl('not json <b>')).toBe('not json <b>');
    expect(readableDsl('"a string"')).toBe('"a string"');
  });

  it('keeps one query block per source with its own Open in Logs', async () => {
    const user = userEvent.setup();
    const nav = vi.fn();
    render(<AnswerBlocks blocks={[parseBlock(ENTITY_QUERY_RAW)]} messageId="m1" onNavigate={nav} />);
    await user.click(screen.getByTestId('block-menu-trigger'));
    const menu = await screen.findByRole('menu');
    await user.click(within(menu).getByRole('menuitem', { name: 'Open in Logs' }));
    expect(nav).toHaveBeenCalledWith(ENTITY_OPEN_IN);
  });
});

describe('View event', () => {
  const table = () => parseBlock(ENTITY_TABLE_RAW) as TableBlock;

  function renderTable(block: TableBlock = table(), staticMode = false) {
    return render(
      <TooltipProvider>
        <TableView block={block} title="Matching events" staticMode={staticMode} />
      </TooltipProvider>,
    );
  }

  it('offers View event only on rows that carry their raw event', () => {
    renderTable();
    const buttons = screen.getAllByRole('button', { name: /^Open record/ });
    expect(buttons).toHaveLength(2);
    // No Kind column: a "record", named by its shown time with the zone (review X10).
    expect(buttons[0]).toHaveAccessibleName(/^Open record: 7 Dec (2026 )?19:19:26 UTC$/);
    // A log value stays text: the markup in a message is shown, never rendered.
    const frame = screen.getByTestId('block-table');
    expect(frame.textContent).toContain('<b>GET /login 404</b>');
    expect(frame.querySelector('b')).toBeNull();
  });

  it('opens the event in a side sheet, read through GET /api/logs/event', async () => {
    const user = userEvent.setup();
    renderTable();
    await user.click(screen.getAllByRole('button', { name: /^Open record/ })[0]);
    const sheet = await screen.findByTestId('log-event-sheet');
    expect(getLogEvent).toHaveBeenCalledWith(
      { source_id: 'demo-elastic', id: 'demo-es-0007', index: 'logs-demo-ecs-2026.12.07' },
      expect.anything(),
    );
    expect(await within(sheet).findByTestId('log-event-facts')).toHaveTextContent('appsrv02');
    expect(within(sheet).getByRole('heading', { name: 'Event' })).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('radio', { name: 'JSON' }));
    expect(within(sheet).getByRole('button', { name: 'Copy JSON' })).toBeInTheDocument();
  });

  it('opens the same sheet from a click on the row', async () => {
    const user = userEvent.setup();
    renderTable();
    await user.click(screen.getByText('Beacon 5 from appsrv02'));
    await screen.findByTestId('log-event-sheet');
    expect(getLogEvent).toHaveBeenCalledWith(
      { source_id: 'demo-elastic', id: 'demo-es-0006', index: 'logs-demo-ecs-2026.12.07' },
      expect.anything(),
    );
  });

  it('says in words when the source no longer holds the event', async () => {
    getLogEvent.mockResolvedValue({ ...EVENT, available: false, reason: 'aged_out', row: {}, raw: {} });
    const user = userEvent.setup();
    renderTable();
    await user.click(screen.getAllByRole('button', { name: /^Open record/ })[1]);
    const note = await screen.findByTestId('log-event-unavailable');
    expect(note).toHaveAttribute('data-reason', 'aged_out');
    expect(note).toHaveTextContent(/no longer held/);
  });

  it('draws no event control in print', () => {
    renderTable(table(), true);
    expect(screen.queryByRole('button', { name: /^Open record/ })).toBeNull();
  });
});

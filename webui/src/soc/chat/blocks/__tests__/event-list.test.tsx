/**
 * The phone event list (Round 20 CHATUI D34, SPEC 6.9, A45), on the golden fixture LOGS's
 * code writes: below a 30rem block a `record_kind` table renders as items of three lines
 * (the Kind cell, the time and "Matched as"; the rule, else the message; the addresses and
 * port, then the source name in a fan-out table); an item with an event reference is a
 * button that opens the event sheet; from 30rem the table renders; exports keep every column.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => vi.fn() }));
vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true), default: vi.fn(async () => true) }));

import golden from '../__fixtures__/record-kind.golden.json';
import { EventList } from '../renderers/EventList';
import { TableView } from '../renderers/TableView';
import { parseBlocks, type EventRef, type TableBlock } from '../schema';
import { blockToCsv } from '../../report/export/csv';

const table = (raw: unknown[]): TableBlock => parseBlocks(raw, { limit: 10 }).blocks[0] as TableBlock;
const rowsOf = (block: TableBlock) => block.rows.map((_, i) => i);

function atWidth(width: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width,
    height: 400,
    top: 0,
    left: 0,
    right: width,
    bottom: 400,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
}

afterEach(() => vi.restoreAllMocks());

describe('EventList (A45)', () => {
  it('lists each record in three lines: kind and time, the rule else the message, the addresses', () => {
    const block = table(golden.search_table);
    render(<EventList block={block} rows={rowsOf(block)} onOpenEvent={vi.fn()} />);
    const items = screen.getAllByTestId('event-list-item');
    expect(items).toHaveLength(5);
    const [first, second] = items;
    expect(first.querySelector('[data-record-kind="alert"]')).toHaveTextContent('Alert');
    // Line 2: the rule.
    expect(first).toHaveTextContent('Outbound beacon to rare host');
    // Line 3: the source and destination addresses and the port.
    expect(first).toHaveTextContent('10.20.1.23 to 198.51.100.77 · port 443');
    // A record without a rule reads its message.
    expect(second).toHaveTextContent('network_flow');
    expect(second.querySelector('[data-record-kind="event"]')).not.toBeNull();
  });

  it('adds the source’s name in a fan-out table', () => {
    const block = table(golden.entity_table);
    render(<EventList block={block} rows={rowsOf(block)} onOpenEvent={vi.fn()} />);
    expect(screen.getAllByTestId('event-list-item')[0]).toHaveTextContent('port 443 · Corporate Elastic');
  });

  it('opens the event sheet from an item with an event reference', async () => {
    const user = userEvent.setup();
    const ref = { source_id: 'elastic', id: 'ev-1', index: 'logs-1' } as unknown as EventRef;
    const block = { ...table(golden.search_table), event_refs: [ref, null, null, null, null] } as TableBlock;
    const onOpenEvent = vi.fn();
    render(<EventList block={block} rows={rowsOf(block)} onOpenEvent={onOpenEvent} />);
    const items = screen.getAllByTestId('event-list-item');
    expect(items[0].tagName).toBe('BUTTON');
    expect(items[1].tagName).toBe('DIV');
    await user.click(items[0]);
    expect(onOpenEvent).toHaveBeenCalledWith(ref);
  });

  it('keeps every value plain text', () => {
    const raw = structuredClone(golden.search_table) as Array<{ rows: unknown[][] }>;
    raw[0].rows[0][7] = '<img src=x onerror=alert(1)>';
    const block = table(raw);
    render(<EventList block={block} rows={[0]} onOpenEvent={vi.fn()} />);
    expect(screen.getByTestId('event-list-item')).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(document.querySelector('img')).toBeNull();
  });
});

describe('the table switches to the list below 30rem (A45)', () => {
  it('renders the list in a 360px block', () => {
    atWidth(360);
    render(<TableView block={table(golden.search_table)} />);
    expect(screen.getByTestId('event-list')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('renders the table from 30rem', () => {
    atWidth(480);
    render(<TableView block={table(golden.search_table)} />);
    expect(screen.queryByTestId('event-list')).toBeNull();
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('keeps the kind view over the list and filters it', async () => {
    atWidth(360);
    const user = userEvent.setup();
    render(<TableView block={table(golden.search_table)} />);
    await user.click(within(screen.getByTestId('kind-view')).getByRole('radio', { name: /Undeclared/ }));
    expect(screen.getAllByTestId('event-list-item')).toHaveLength(1);
  });

  it('leaves the exports unchanged: every column', () => {
    const block = table(golden.search_table);
    const header = (blockToCsv(block) ?? '').split(/\r?\n/)[0];
    for (const column of block.columns) expect(header).toContain(column.label);
  });
});

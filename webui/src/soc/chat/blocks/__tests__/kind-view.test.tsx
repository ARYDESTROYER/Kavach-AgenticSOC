/**
 * The kind view control (Round 20 CHATUI D32, SPEC 6.9, A43), on the golden fixture LOGS's
 * code writes (2 alerts, 2 events, 1 undeclared record): shown only when a `record_kind`
 * table holds two kinds or more; the visible label "Rows shown" and a radio group named
 * "Rows shown by kind"; "All kinds" and one option per kind present with its count; a choice
 * filters the rows in place and is announced; the caption, Copy data and every export keep
 * every row; the choice is not stored and resets when the block's data changes.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ announce: vi.fn(), copyText: vi.fn(async (_text: string) => true) }));
vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => mocks.announce }));
vi.mock('@/lib/clipboard', () => ({ copyText: (t: string) => mocks.copyText(t), default: (t: string) => mocks.copyText(t) }));

import golden from '../__fixtures__/record-kind.golden.json';
import AnswerBlocks from '../AnswerBlocks';
import { TableView, kindCounts } from '../renderers/TableView';
import { ROWS_SHOWN, ROWS_SHOWN_NAME, kindViewAnnouncement } from '../renderers/KindView';
import { parseBlocks, type TableBlock } from '../schema';

const table = (raw: unknown[]): TableBlock => parseBlocks(raw, { limit: 10 }).blocks[0] as TableBlock;
const GOLDEN = () => table(golden.search_table);
const bodyRows = () => screen.getAllByRole('row').slice(1);

beforeEach(() => {
  mocks.announce.mockClear();
  mocks.copyText.mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe('the kind view control (A43)', () => {
  it('counts the rows the block holds per kind', () => {
    expect(kindCounts(GOLDEN())?.counts).toEqual({ alert: 2, event: 2, undeclared: 1 });
  });

  it('shows "Rows shown" and a group named "Rows shown by kind" with a count per option', () => {
    render(<TableView block={GOLDEN()} />);
    const view = screen.getByTestId('kind-view');
    expect(view).toHaveTextContent(ROWS_SHOWN);
    const group = within(view).getByRole('radiogroup', { name: ROWS_SHOWN_NAME });
    // WCAG 2.5.3: the name begins with the visible label.
    expect(ROWS_SHOWN_NAME.startsWith(ROWS_SHOWN)).toBe(true);
    const options = within(group).getAllByRole('radio').map((radio) => radio.textContent);
    expect(options).toEqual(['All kinds 5', 'Alerts 2', 'Events 2', 'Undeclared 1']);
    expect(within(group).getByRole('radio', { name: /All kinds/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('filters the rows in place and announces the change', async () => {
    const user = userEvent.setup();
    render(<TableView block={GOLDEN()} />);
    expect(bodyRows()).toHaveLength(5);
    await user.click(screen.getByRole('radio', { name: /Alerts/ }));
    expect(bodyRows()).toHaveLength(2);
    expect(document.querySelectorAll('[data-record-kind="event"]')).toHaveLength(0);
    expect(mocks.announce).toHaveBeenLastCalledWith('Showing 2 of 5 rows (Alerts)');
    await user.click(screen.getByRole('radio', { name: /Undeclared/ }));
    expect(bodyRows()).toHaveLength(1);
    expect(mocks.announce).toHaveBeenLastCalledWith(kindViewAnnouncement(1, 5, 'undeclared'));
    await user.click(screen.getByRole('radio', { name: /All kinds/ }));
    expect(bodyRows()).toHaveLength(5);
    expect(mocks.announce).toHaveBeenLastCalledWith('Showing 5 of 5 rows (All kinds)');
  });

  it('is absent when the rows hold one kind', () => {
    const raw = structuredClone(golden.search_table) as Array<{ rows: unknown[][] }>;
    raw[0].rows = raw[0].rows.filter((row) => row[1] === 'Alert');
    render(<TableView block={table(raw)} />);
    expect(screen.queryByTestId('kind-view')).toBeNull();
  });

  it('resets when the block’s data changes and stores nothing', async () => {
    const user = userEvent.setup();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const { rerender } = render(<TableView block={GOLDEN()} />);
    await user.click(screen.getByRole('radio', { name: /Events/ }));
    expect(bodyRows()).toHaveLength(2);
    expect(setItem).not.toHaveBeenCalled();
    rerender(<TableView block={GOLDEN()} />);
    expect(screen.getByRole('radio', { name: /All kinds/ })).toHaveAttribute('aria-checked', 'true');
    expect(bodyRows()).toHaveLength(5);
  });

  it('keeps the caption and copies every row whatever the choice', async () => {
    const user = userEvent.setup();
    render(<AnswerBlocks blocks={[GOLDEN()]} messageId="m1" />);
    const caption = screen.getByTestId('block-caption').textContent;
    await user.click(screen.getByRole('radio', { name: /Alerts/ }));
    expect(screen.getByTestId('block-caption').textContent).toBe(caption);
    await user.click(screen.getByTestId('block-menu-trigger'));
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: /Copy data/ }));
    const copied = mocks.copyText.mock.calls.at(-1)?.[0] ?? '';
    // A header and the five rows, every kind included.
    expect(copied.trim().split('\n')).toHaveLength(6);
    expect(copied).toContain('Undeclared');
    expect(copied).toContain('Event');
  });
});

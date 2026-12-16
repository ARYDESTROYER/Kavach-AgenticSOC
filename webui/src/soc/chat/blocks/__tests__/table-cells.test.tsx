/**
 * The table cells (Round 20 CHATUI D38, SPEC 6.9, A48): `status` renders CaseStatus, `case`
 * a case link, `risk` the score and an `aria-hidden` 32 x 4px bar in the score band's
 * colour, `entity` and `code` mono without the inline-code background, and the last text
 * column is at least 8.5rem, wraps to two lines and keeps its whole text in `title` before
 * the table scrolls.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => vi.fn() }));
vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true), default: vi.fn(async () => true) }));

import { TooltipProvider } from '@/ui/tooltip';
import golden from '../__fixtures__/record-kind.golden.json';
import { compactTimeStyle, formatUtcCompact } from '../format';
import { TableView, TypedCell, underscoreBreaks } from '../renderers/TableView';
import { STICKY_END_EDGE, TABLE_SCROLL_FADE_STICKY_END } from '../scroll-edges';
import { parseBlocks, type TableBlock, type TableColumn } from '../schema';

const col = (type: string, key = 'v'): TableColumn => ({ key, label: key, type }) as TableColumn;
const cell = (value: string | number, type: string) =>
  render(
    <TooltipProvider>
      <TypedCell value={value} column={col(type)} untrusted={false} />
    </TooltipProvider>,
  );

describe('typed cells (A48)', () => {
  it('reads a status as CaseStatus words, no chip', () => {
    cell('investigating', 'status');
    const status = screen.getByText(/Investigating/i);
    expect(status.closest('[class*="rounded-full"][class*="bg-"]')).toBeNull();
  });

  it('links a case id to its case', () => {
    cell('case-1052', 'case');
    expect(screen.getByRole('link', { name: /1052/ })).toBeInTheDocument();
  });

  it.each([
    [12, 'bg-low'],
    [45, 'bg-medium'],
    [71, 'bg-high'],
    [92, 'bg-critical'],
  ])('draws a risk of %i with a hidden 32x4 bar in %s', (score, fill) => {
    cell(score, 'risk');
    const risk = document.querySelector('[data-risk-cell]') as HTMLElement;
    expect(risk).toHaveTextContent(String(score));
    const track = risk.querySelector('[aria-hidden]') as HTMLElement;
    expect(track).toHaveClass('h-1', 'w-8');
    const bar = track.firstElementChild as HTMLElement;
    expect(bar).toHaveClass(fill);
    expect(bar.style.width).toBe(`${score}%`);
  });

  it.each(['entity', 'code'])('sets %s values in mono without the inline-code background', (type) => {
    cell('198.51.100.77', type);
    // A short reference is kept whole in a nested span; the cell's own span sets the face.
    const value = screen.getByText('198.51.100.77').closest('.font-mono') as HTMLElement;
    expect(value).toHaveClass('font-mono', 'text-xs');
    expect(value.className).not.toMatch(/\bbg-/);
    expect(value.closest('code')).toBeNull();
  });
});

describe('the slack column (A48)', () => {
  const block = (): TableBlock =>
    parseBlocks(
      [
        {
          id: 't',
          type: 'table',
          title: 'Hosts',
          columns: [
            { key: 'h', label: 'Host', type: 'entity' },
            { key: 'n', label: 'Note', type: 'text' },
            { key: 'c', label: 'Count', type: 'number' },
          ],
          rows: [['web-01', 'A long note that explains what the host did and why it matters to the case', 3]],
        },
      ],
      { limit: 10 },
    ).blocks[0] as TableBlock;

  it('gives the last text column the slack: 8.5rem at least, two lines, its whole text in its title', () => {
    render(
      <TooltipProvider>
        <TableView block={block()} />
      </TooltipProvider>,
    );
    const text = screen.getByText(/A long note/);
    expect(text).toHaveClass('line-clamp-2');
    expect(text).toHaveAttribute('title', 'A long note that explains what the host did and why it matters to the case');
    const td = text.closest('td') as HTMLElement;
    expect(td).toHaveClass('min-w-[8.5rem]', 'whitespace-normal');
    // Review X2: it never claims the whole width, which squeezed the other columns.
    expect(td).not.toHaveClass('w-full');
    // Only one column takes the slack.
    expect(document.querySelectorAll('td.min-w-\\[8\\.5rem\\]')).toHaveLength(1);
  });
});

describe('the fan-out table fits before it scrolls (review X2, X10)', () => {
  // The golden entity table (LOGS's own code): Time, Kind, Source, Matched as, the
  // addresses, Rule, Action and Message, with a raw event on each row.
  const fanOut = (): TableBlock => {
    const raw = golden.entity_table[0] as Record<string, unknown>;
    const rows = raw.rows as unknown[][];
    return parseBlocks(
      [{ ...raw, title: 'Matching records', event_refs: rows.map((_, i) => ({ source_id: 'demo-elastic', id: `e${i}` })) }],
      { limit: 10 },
    ).blocks[0] as TableBlock;
  };

  it('prints a time column compactly and names its zone once, in the header', () => {
    expect(compactTimeStyle(['2026-12-15T05:25:41+00:00', null], Date.UTC(2026, 11, 16))).toEqual({ seconds: true, year: false });
    expect(compactTimeStyle(['2025-12-15T05:25:00+00:00'], Date.UTC(2026, 11, 16))).toEqual({ seconds: false, year: true });
    // A date-only value or unparseable text keeps the long form.
    expect(compactTimeStyle(['2026-12-15'])).toBeNull();
    expect(compactTimeStyle(['soon'])).toBeNull();
    expect(formatUtcCompact('2026-12-15T05:25:41+00:00', { seconds: true, year: false })).toBe('15 Dec 05:25:41');
    expect(formatUtcCompact('2025-12-15T05:25:00+00:00', { seconds: false, year: true })).toBe('15 Dec 2025 05:25');

    render(
      <TooltipProvider>
        <TableView block={fanOut()} title="Matching records" />
      </TooltipProvider>,
    );
    expect(screen.getByRole('columnheader', { name: /^Time \(UTC\)/ })).toBeInTheDocument();
    const first = screen.getAllByRole('row')[1];
    const time = within(first).getByText(/^15 Dec (2026 )?05:25:41$/);
    // The cell itself never repeats the zone; its title holds the long form.
    expect(time).toHaveAttribute('title', '2026-12-15 05:25 UTC');
  });

  it('lets a mono rule or action name wrap after its underscores, reading the same', () => {
    const { container } = render(<>{underscoreBreaks('connection_attempted')}</>);
    expect(container.textContent).toBe('connection_attempted');
    expect(container.querySelectorAll('wbr')).toHaveLength(1);
    // Anything else passes through untouched.
    expect(underscoreBreaks('allowed')).toBe('allowed');
    render(
      <TooltipProvider>
        <TableView block={fanOut()} title="Matching records" />
      </TooltipProvider>,
    );
    // "network_flow", an untrusted mono message, may break after its underscore.
    const flow = screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === 'network_flow' && el.classList.contains('font-mono'));
    expect(flow.querySelector('wbr')).not.toBeNull();
  });

  it('names each open control by the row kind and its shown time (X10)', () => {
    render(
      <TooltipProvider>
        <TableView block={fanOut()} title="Matching records" />
      </TooltipProvider>,
    );
    const opens = screen.getAllByTestId('view-event');
    expect(opens[0]).toHaveAccessibleName(/^Open alert: 15 Dec (2026 )?05:25:41 UTC$/);
    expect(opens[1]).toHaveAccessibleName(/^Open event: 15 Dec (2026 )?05:15:41 UTC$/);
    const undeclared = fanOut().rows.findIndex((row) => row[1] === 'Undeclared');
    expect(opens[undeclared]).toHaveAccessibleName(/^Open record: /);
    // Never the raw ISO value.
    for (const open of opens) expect(open.getAttribute('aria-label')).not.toMatch(/T\d\d:|\+00:00/);
  });

  it('draws a hairline and a fade before the pinned column, and never masks its end', () => {
    const { container } = render(
      <TooltipProvider>
        <TableView block={fanOut()} title="Matching records" />
      </TooltipProvider>,
    );
    const root = screen.getByTestId('block-table');
    expect(root.className).toContain(TABLE_SCROLL_FADE_STICKY_END);
    expect(root.className).not.toContain('to_right,black_calc(100%-1.5rem),transparent');
    const pinned = container.querySelector('td.sticky') as HTMLElement;
    for (const part of STICKY_END_EDGE.split(' ')) expect(pinned.className).toContain(part);
  });
});

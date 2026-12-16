/**
 * The table cells (Round 20 CHATUI D38, SPEC 6.9, A48): `status` renders CaseStatus, `case`
 * a case link, `risk` the score and an `aria-hidden` 32 x 4px bar in the score band's
 * colour, `entity` and `code` mono without the inline-code background, and the last text
 * column is at least 8.5rem, wraps to two lines and keeps its whole text in `title` before
 * the table scrolls.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => vi.fn() }));
vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true), default: vi.fn(async () => true) }));

import { TooltipProvider } from '@/ui/tooltip';
import { TableView, TypedCell } from '../renderers/TableView';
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
    expect(td).toHaveClass('w-full', 'min-w-[8.5rem]', 'whitespace-normal');
    // Only one column takes the slack.
    expect(document.querySelectorAll('td.w-full')).toHaveLength(1);
  });
});

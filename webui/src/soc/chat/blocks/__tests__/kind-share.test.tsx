/**
 * Records by kind (Round 20 CHATUI D33, SPEC 6.9, A44): a categories block with LOGS's
 * record-kind dimension and only LOGS's kind words renders a bar (`aria-hidden`) and one
 * entry per kind with its count and its share, shares by largest remainder adding to 100;
 * the view menu still offers the table; any other categories block renders as today.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => vi.fn() }));
vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true), default: vi.fn(async () => true) }));

import golden from '../__fixtures__/record-kind.golden.json';
import AnswerBlocks from '../AnswerBlocks';
import { KindShare, kindShareOf, largestRemainder } from '../charts/KindShare';
import { parseBlocks, type AnswerBlock, type ChartBlock } from '../schema';

const categories = (label: string, xs: string[], ys: number[], extra: Record<string, unknown> = {}): AnswerBlock =>
  parseBlocks(
    [
      {
        id: 'k',
        type: 'chart',
        kind: 'bar',
        provenance: 'source',
        artifact_kind: 'categories',
        title: 'Records by kind',
        caption: 'last 7 days',
        unit: 'count',
        x: { kind: 'category', label, values: xs },
        series: [{ key: 'count', label: 'Records', values: ys }],
        ...extra,
      },
    ],
    { limit: 10 },
  ).blocks[0];

describe('largestRemainder (A44)', () => {
  it('gives 3, 8 and 1 of 12 as 25, 67 and 8', () => {
    expect(largestRemainder([3, 8, 1])).toEqual([25, 67, 8]);
  });
  it('always adds to 100', () => {
    for (const counts of [[1, 1, 1], [2, 1], [1, 0, 0], [999, 1, 1], [7, 7, 7, 1]]) {
      expect(largestRemainder(counts).reduce((a, b) => a + b, 0)).toBe(100);
    }
  });
  it('reads 0 per cent everywhere for an empty total', () => {
    expect(largestRemainder([0, 0])).toEqual([0, 0]);
  });
});

describe('kindShareOf: the dimension match (A44)', () => {
  it('matches LOGS’s record-kind dimension with its kind words', () => {
    const block = categories('Record kind', ['Alert', 'Event', 'Undeclared'], [3, 8, 1]) as ChartBlock;
    expect(kindShareOf(block)).toEqual([
      { kind: 'alert', count: 3 },
      { kind: 'event', count: 8 },
      { kind: 'undeclared', count: 1 },
    ]);
  });

  it('reads only LOGS’s dimension and kind words (the part 1 fallbacks are gone)', () => {
    // LOGS part 2 names the dimension and writes the kind words, so the group key and the
    // stored values no longer read as Records by kind: such a block draws as a chart.
    expect(kindShareOf(categories('record_kind', ['event', 'alert'], [5, 2]) as ChartBlock)).toBeNull();
    expect(kindShareOf(categories('Record kind', ['event', 'alert'], [5, 2]) as ChartBlock)).toBeNull();
  });

  it('falls back to the chart for any other dimension or label', () => {
    expect(kindShareOf(categories('Severity', ['Alert', 'Event'], [1, 2]) as ChartBlock)).toBeNull();
    expect(kindShareOf(categories('Record kind', ['Alert', 'Other'], [1, 2]) as ChartBlock)).toBeNull();
  });
});

describe('Records by kind from LOGS’s own tools (golden fixture, requests 4 and 5)', () => {
  const fromGolden = (tool: 'log_stats' | 'investigate_entity') =>
    parseBlocks(golden.records_by_kind[tool].blocks, { limit: 10 }).blocks[0] as ChartBlock;

  it.each(['log_stats', 'investigate_entity'] as const)('%s draws the panel in LOGS’s order', (tool) => {
    const block = fromGolden(tool);
    expect(block.title).toBe('Records by kind');
    expect(golden.records_by_kind[tool].artifact.data.ordered).toBe(true);
    expect(kindShareOf(block)).toEqual([
      { kind: 'alert', count: 1 },
      { kind: 'event', count: 2 },
      { kind: 'undeclared', count: 1 },
    ]);
    render(<AnswerBlocks blocks={[block]} />);
    const panel = screen.getByTestId('kind-share');
    expect(Array.from(panel.querySelectorAll('[data-kind-entry]')).map((e) => e.getAttribute('data-kind-entry'))).toEqual([
      'alert',
      'event',
      'undeclared',
    ]);
  });

  it('carries the entity profile’s words: Records and Matching records', () => {
    expect(golden.entity_counts[0]).toEqual({ key: 'events', label: 'Records' });
    expect(golden.entity_table_title).toBe('Matching records');
    // A count that spans kinds says records (review X6).
    expect(golden.step_summaries.investigate_entity).toMatch(/^4 records matched/);
    expect(golden.step_summaries.log_stats).toMatch(/^4 records /);
  });
});

describe('the Records by kind panel (A44)', () => {
  it('draws a hidden bar and one entry per kind with its count and share', () => {
    render(
      <KindShare
        entries={[
          { kind: 'alert', count: 3 },
          { kind: 'event', count: 8 },
          { kind: 'undeclared', count: 1 },
        ]}
      />,
    );
    const panel = screen.getByTestId('kind-share');
    const bar = panel.querySelector('[data-kind-segment]')?.parentElement as HTMLElement;
    expect(bar).toHaveAttribute('aria-hidden', 'true');
    expect(Array.from(panel.querySelectorAll('[data-kind-segment]')).map((s) => s.getAttribute('data-kind-segment'))).toEqual([
      'alert',
      'event',
      'undeclared',
    ]);
    const entries = Array.from(panel.querySelectorAll('[data-kind-entry]')) as HTMLElement[];
    // Each share carries its Explain trigger, which names itself for assistive tech.
    expect(entries.map((e) => e.textContent?.replace(/, explain$/, ''))).toEqual(['Alert325%', 'Event867%', 'Undeclared18%']);
  });

  it('renders in place of the chart in its default view, and the view menu still offers the table', async () => {
    const user = userEvent.setup();
    render(<AnswerBlocks blocks={[categories('Record kind', ['Alert', 'Event', 'Undeclared'], [3, 8, 1])]} messageId="m1" />);
    expect(screen.getByTestId('kind-share')).toBeInTheDocument();
    await user.click(screen.getByTestId('block-menu-trigger'));
    const menu = await screen.findByRole('menu');
    await user.click(within(menu).getByRole('menuitem', { name: /Show table|Show as table/ }));
    expect(screen.queryByTestId('kind-share')).toBeNull();
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('leaves any other categories block as today', () => {
    render(<AnswerBlocks blocks={[categories('Severity', ['High', 'Low'], [4, 9])]} messageId="m1" />);
    expect(screen.queryByTestId('kind-share')).toBeNull();
  });
});

describe('each share says how it was worked out (review C10)', () => {
  it('puts an Explain on every share', () => {
    render(<KindShare entries={[{ kind: 'alert', count: 3 }, { kind: 'event', count: 8 }, { kind: 'undeclared', count: 1 }]} />);
    const triggers = screen.getAllByRole('button').filter((b) => b.dataset.explainMetric === 'chat_record_kind_share');
    expect(triggers.map((t) => t.textContent?.replace(/, explain$/, ''))).toEqual(['25%', '67%', '8%']);
  });
});

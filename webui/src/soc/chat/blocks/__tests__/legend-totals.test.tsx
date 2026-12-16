/**
 * The chart legend (Round 20 CHATUI D36, SPEC 6.9, A47): a severity series renders its
 * SeverityWord and its total summed from the block's own data (16, 4, 4, 30 and 3 for the
 * mockup's "cases by severity per day" chart); a non-severity series keeps its swatch and
 * label, with its total when the unit is a count.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => vi.fn() }));
vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true), default: vi.fn(async () => true) }));

import AnswerBlocks from '../AnswerBlocks';
import { legendSeverities, legendTotals } from '../charts/Legend';
import { kindShareExplanation, legendTotalExplanation } from '../explain-figures';
import { parseBlocks, type AnswerBlock } from '../schema';

const DAYS = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2026, 11, 9 + i)).toISOString());
// The mockup's chart: per-day counts whose sums are 16, 4, 4, 30 and 3.
const BY_SEVERITY = [
  { key: 'critical', label: 'Critical', semantic: 'critical', values: [2, 3, 1, 4, 2, 3, 1] },
  { key: 'high', label: 'High', semantic: 'high', values: [1, 0, 1, 0, 1, 0, 1] },
  { key: 'medium', label: 'Medium', semantic: 'medium', values: [0, 1, 0, 2, 0, 1, 0] },
  { key: 'low', label: 'Low', semantic: 'low', values: [4, 5, 3, 6, 4, 5, 3] },
  { key: 'info', label: 'Info', semantic: 'info', values: [1, 0, 0, 1, 0, 0, 1] },
];

const chart = (series: unknown[], unit = 'count'): AnswerBlock =>
  parseBlocks(
    [
      {
        id: 'c1',
        type: 'chart',
        kind: 'bar',
        stacked: true,
        provenance: 'code',
        artifact_kind: 'series',
        title: 'Cases by severity per day',
        unit,
        x: { kind: 'time', bucket: 'day', values: DAYS },
        series,
      },
    ],
    { limit: 10 },
  ).blocks[0];

const legendItems = () => within(screen.getByRole('list', { name: 'Series' })).getAllByRole('listitem');

describe('legend totals (A47)', () => {
  it('sums each series from the block’s own data', () => {
    expect(legendTotals(BY_SEVERITY, 'count')).toEqual(['16', '4', '4', '30', '3']);
  });

  it('prints no total for a unit that is not a count', () => {
    expect(legendTotals(BY_SEVERITY, 'ms')).toEqual([null, null, null, null, null]);
  });

  it('groups thousands in British form', () => {
    expect(legendTotals([{ values: [1200, 34] }], 'count')).toEqual(['1,234']);
  });

  it('reads severity bands only when every named series is one', () => {
    expect(legendSeverities(BY_SEVERITY)).toEqual(['critical', 'high', 'medium', 'low', 'info']);
    expect(legendSeverities([...BY_SEVERITY.slice(0, 2), { key: 'x', semantic: null }])).toEqual([null, null, null]);
  });
});

describe('the legend on the chart (A47)', () => {
  it('draws each severity as its SeverityWord and its total', () => {
    render(<AnswerBlocks blocks={[chart(BY_SEVERITY)]} messageId="m1" />);
    const items = legendItems();
    expect(items.map((item) => item.textContent?.replace(/\s+/g, ''))).toEqual(['Critical16', 'High4', 'Medium4', 'Low30', 'Info3']);
    // The SeverityWord carries its glyph; the swatch is gone.
    for (const item of items) expect(item.querySelector('svg')).not.toBeNull();
  });

  it('keeps a plain series’ swatch and label, with its total for a count', () => {
    const plain = [
      { key: 'a', label: 'Wazuh', values: [1, 2, 3, 4, 5, 6, 7] },
      { key: 'b', label: 'Elastic', values: [0, 1, 0, 1, 0, 1, 0] },
    ];
    render(<AnswerBlocks blocks={[chart(plain)]} messageId="m1" />);
    const items = legendItems();
    expect(items.map((item) => item.textContent)).toEqual(['Wazuh28', 'Elastic3']);
  });
});

describe('the figures the chat adds up say how (review C10)', () => {
  it('explains a legend total as the sum of its series', () => {
    const e = legendTotalExplanation('Critical', [4, null, 12], '16');
    expect(e.summary).toBe('Sum of this series over the chart: 2 points add up to 16.');
    expect(e.steps[0]).toEqual({ label: 'Add the values', expression: '4 + 12', result: '16' });
    expect(e.inputs.map((i) => i.label)).toEqual(['Points with a value', 'Points without a value']);
    expect(e.provenanceNote).toMatch(/Console adds them up/);
  });

  it('explains a Records by kind share by largest remainder', () => {
    const e = kindShareExplanation('Alert', 3, 12, 25);
    expect(e.display).toBe('25%');
    expect(e.summary).toBe("Share of the block's total: 3 of 12 records is 25.0%, shown as 25%.");
    expect(e.formula).toMatch(/largest remainder/);
  });

  it('opens the hover line over a legend total', async () => {
    const user = userEvent.setup();
    const { container } = render(<AnswerBlocks blocks={[chart(BY_SEVERITY)]} />);
    const total = container.querySelector('[data-legend-total]') as HTMLElement;
    expect(total).not.toBeNull();
    await user.hover(total);
    expect(await screen.findByTestId('explain-hover', {}, { timeout: 2000 })).toHaveTextContent(/^Sum of this series over the chart/);
  });
});

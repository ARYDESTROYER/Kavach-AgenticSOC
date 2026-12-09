/**
 * Round 18 (UI/UX item 9): the trend chart draws bucketed data as it is.
 *
 * Cost's "Spend over time" had no Y axis, named its series "Value" in the tooltip and drew
 * seven daily points as a smooth curve that bulged between days. `TrendArea` now shows its
 * Y axis by default, names the series (`seriesName`), draws a straight line between
 * buckets and marks each bucket as a point up to 14 of them.
 *
 * jsdom gives `ResponsiveContainer` no size, so it is replaced here by a fixed 600 x 200
 * box: recharts then renders its real SVG, which the assertions read.
 */
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactElement }) =>
      React.cloneElement(children, { width: 600, height: 200 }),
  };
});

import { TREND_POINT_DOTS_MAX, TrendArea, trendAxisWidth } from '../charts';

const days = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ x: `Dec ${i + 1}`, y: [0.004, 0.035, 0.036, 0.062, 0.055, 0.075, 0.033, 0.118][i % 8] }));

describe('TrendArea (Round 18, UI/UX item 9)', () => {
  it('shows the Y axis with formatted ticks by default', () => {
    const { container } = render(<TrendArea data={days(7)} format={(n) => `$${n.toFixed(4)}`} ariaLabel="Spend per day" />);
    const yAxis = container.querySelector('.recharts-yAxis');
    expect(yAxis).not.toBeNull();
    const ticks = Array.from(yAxis!.querySelectorAll('.recharts-cartesian-axis-tick-value')).map((t) => t.textContent);
    expect(ticks.length).toBeGreaterThanOrEqual(2);
    for (const tick of ticks) expect(tick).toMatch(/^\$\d+\.\d{4}$/);
    expect(ticks).toContain('$0.0000');
  });

  it('can still hide the Y axis on request (a sparkline-like use)', () => {
    const { container } = render(<TrendArea data={days(7)} showYAxis={false} />);
    expect(container.querySelector('.recharts-yAxis .recharts-cartesian-axis-tick-value')).toBeNull();
  });

  it('draws a straight line between buckets, never a smoothed curve', () => {
    const { container } = render(<TrendArea data={days(7)} />);
    const line = container.querySelector('.recharts-area-curve') as SVGPathElement;
    expect(line).not.toBeNull();
    const d = line.getAttribute('d') ?? '';
    expect(d).toMatch(/^M/);
    // A monotone curve is cubic Bezier segments (C); a linear one is line segments (L).
    expect(d).not.toMatch(/C/);
    expect((d.match(/L/g) ?? []).length).toBe(6);
  });

  it('marks each bucket as a point up to 14 buckets, and not beyond', () => {
    const seven = render(<TrendArea data={days(7)} />);
    expect(seven.container.querySelectorAll('.recharts-area-dots .recharts-dot')).toHaveLength(7);
    seven.unmount();
    const many = render(<TrendArea data={days(TREND_POINT_DOTS_MAX + 10)} />);
    expect(many.container.querySelectorAll('.recharts-area-dots .recharts-dot')).toHaveLength(0);
  });

  it('names the series it draws (the tooltip says "Spend", never "Value")', async () => {
    const { container, findByText, queryByText } = render(
      <TrendArea data={days(7)} seriesName="Spend" format={(n) => `$${n.toFixed(4)}`} />,
    );
    const wrapper = container.querySelector('.recharts-wrapper') as HTMLElement;
    fireEvent.mouseMove(wrapper, { clientX: 300, clientY: 100, pageX: 300, pageY: 100 });
    expect(await findByText('Spend')).toBeInTheDocument();
    expect(queryByText('Value')).toBeNull();
  });

  it('sizes the Y axis to its widest label, within 32 to 80px', () => {
    expect(trendAxisWidth([0, 1, 2])).toBe(32);
    const money = (n: number) => `$${n.toFixed(4)}`;
    expect(trendAxisWidth([0.004, 0.118], money)).toBe(Math.ceil('$0.1180'.length * 6.6) + 8);
    expect(trendAxisWidth([1e12], (n) => n.toLocaleString('en-US'))).toBe(80);
  });
});

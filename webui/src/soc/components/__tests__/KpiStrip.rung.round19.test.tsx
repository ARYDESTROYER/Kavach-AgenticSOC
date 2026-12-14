/**
 * One KPI numeral rung per strip (Round 19 UIF, sweep finding 4). The Cost strip mixed
 * 24.7px ("$0.4480") with 30.9px ("149K"), so the headline was the smallest figure. Every
 * laddered tile of one scale in a `KpiStrip` now renders at the smallest size any of them
 * needs; a tile alone, or under a bare `{ density }` provider, keeps its own size.
 */
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { KpiStrip } from '../KpiStrip';
import { createKpiStepStore, KpiStripContext, KpiTile } from '../KpiTile';
import { DASH } from '@/lib/format';

function numeral(tile: HTMLElement): HTMLElement {
  return tile.querySelector('[data-kpi-numeral]') as HTMLElement;
}
const sizeOf = (testId: string) =>
  (numeral(screen.getByTestId(testId)).className.match(/\btext-(?:xl|2xl|3xl|4xl)\b/) ?? [''])[0];

describe('a strip shares one numeral size', () => {
  it('drops every tile to the size the longest figure needs (compact strip)', () => {
    render(
      <KpiStrip label="Spend summary" density="compact">
        <KpiTile label="Total cost" value="$0.4480" testId="total" />
        <KpiTile label="Tokens" value="149K" testId="tokens" />
        <KpiTile label="Per case" value="$0.0149" testId="per-case" />
      </KpiStrip>,
    );
    expect(sizeOf('kpi-total')).toBe('text-2xl');
    expect(sizeOf('kpi-tokens')).toBe('text-2xl');
    expect(sizeOf('kpi-per-case')).toBe('text-2xl');
  });

  it('keeps the largest size when every figure fits it', () => {
    render(
      <KpiStrip label="Case summary" density="compact">
        <KpiTile label="Open" value="12" testId="open" />
        <KpiTile label="Critical" value="3" testId="critical" />
      </KpiStrip>,
    );
    expect(sizeOf('kpi-open')).toBe('text-3xl');
    expect(sizeOf('kpi-critical')).toBe('text-3xl');
  });

  it('grows back when the long figure goes', () => {
    const { rerender } = render(
      <KpiStrip label="Spend summary" density="compact">
        <KpiTile label="Total cost" value="$0.4480" testId="total" />
        <KpiTile label="Tokens" value="149K" testId="tokens" />
      </KpiStrip>,
    );
    expect(sizeOf('kpi-tokens')).toBe('text-2xl');
    act(() =>
      rerender(
        <KpiStrip label="Spend summary" density="compact">
          <KpiTile label="Total cost" value="$4" testId="total" />
          <KpiTile label="Tokens" value="149K" testId="tokens" />
        </KpiStrip>,
      ),
    );
    expect(sizeOf('kpi-total')).toBe('text-3xl');
    expect(sizeOf('kpi-tokens')).toBe('text-3xl');
  });

  it('shares the fluid rung on a comfortable strip', () => {
    render(
      <KpiStrip label="Case summary">
        <KpiTile label="Open" value="12" testId="open" />
        <KpiTile label="Events" value="1,234,567" testId="events" />
      </KpiStrip>,
    );
    const rung = (id: string) => (numeral(screen.getByTestId(id)).className.match(/kpi-numeral-fluid(?:-md|-sm)?\b/) ?? [''])[0];
    expect(rung('kpi-events')).toBe('kpi-numeral-fluid-sm');
    expect(rung('kpi-open')).toBe('kpi-numeral-fluid-sm');
  });

  it('never lets a text placeholder shrink the figures (UIF-D9)', () => {
    render(
      <KpiStrip label="Team summary">
        <KpiTile label="Active people" value="1" testId="people" />
        <KpiTile label="Closed" value="0" testId="closed" />
        <KpiTile label="Median to acknowledge" value="Not measured" testId="median" />
      </KpiStrip>,
    );
    const rung = (id: string) => (numeral(screen.getByTestId(id)).className.match(/kpi-numeral-fluid(?:-md|-sm)?\b/) ?? [''])[0];
    // The figures keep the largest rung; the placeholder keeps its own, smaller one.
    expect(rung('kpi-people')).toBe('kpi-numeral-fluid');
    expect(rung('kpi-closed')).toBe('kpi-numeral-fluid');
    expect(rung('kpi-median')).not.toBe('kpi-numeral-fluid');
  });

  it('still counts a figure written as text ("7m", "12%")', () => {
    render(
      <KpiStrip label="Spend summary" density="compact">
        <KpiTile label="Total cost" value="$0.4480" testId="total" />
        <KpiTile label="Median" value="7m" testId="median" />
        <KpiTile label="Waiting" value={DASH} testId="waiting" />
      </KpiStrip>,
    );
    expect(sizeOf('kpi-median')).toBe('text-2xl');
    expect(sizeOf('kpi-waiting')).toBe('text-3xl');
  });

  it('leaves tiles outside a strip, and under a bare density provider, on their own size', () => {
    render(
      <>
        <KpiStripContext.Provider value={{ density: 'compact' }}>
          <KpiTile label="Total cost" value="$0.4480" testId="bare-total" />
          <KpiTile label="Tokens" value="149K" testId="bare-tokens" />
        </KpiStripContext.Provider>
      </>,
    );
    expect(sizeOf('kpi-bare-total')).toBe('text-2xl');
    expect(sizeOf('kpi-bare-tokens')).toBe('text-3xl');
  });
});

describe('the step store', () => {
  it('shares the largest step per scale and notifies only when it changes', () => {
    const store = createKpiStepStore();
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });
    store.report('a', 'x', 0);
    store.report('b', 'x', 1);
    store.report('c', 'y', 2);
    expect(store.shared('x')).toBe(1);
    expect(store.shared('y')).toBe(2);
    expect(calls).toBe(3);
    store.report('a', 'x', 1); // the shared step stays 1
    expect(calls).toBe(3);
    store.report('b', 'x', null);
    expect(store.shared('x')).toBe(1);
    store.report('a', 'x', null);
    expect(store.shared('x')).toBeUndefined();
  });
});

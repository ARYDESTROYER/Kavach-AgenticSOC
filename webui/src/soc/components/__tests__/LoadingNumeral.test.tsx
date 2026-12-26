/**
 * The first-load numeral (Round 19 UIX SPEC 5.0; Round 21 UIL L2, L5, L9, UIL-D9): a
 * static frame drawn by `KpiTile loading`, no caption under it, and a figure that lands
 * at its value without counting.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';

import { LoadingNumeral } from '../LoadingNumeral';
import { KpiTile } from '../KpiTile';

// I35: the rolling numeral is a lazy chunk. Load it once before the file; a case that draws a
// count still sees the count-up on its first render (the lazy tile suspends for a moment), and
// lets the spring land inside the case's own act before it ends.
beforeAll(async () => {
  await import('../motion/AnimatedNumber');
});

describe('LoadingNumeral', () => {
  it('is a static decorative bar', () => {
    const { container } = render(<LoadingNumeral />);
    const el = container.querySelector('[data-loading-numeral]') as HTMLElement;
    expect(el).toHaveAttribute('aria-hidden');
    expect(el).toHaveClass('inline-block', 'h-[0.9em]', 'w-12', 'bg-muted');
    expect(el).not.toHaveClass('animate-pulse');
  });

  it('KpiTile loading shows the bar, no caption, and keeps the caption line', () => {
    const { container } = render(
      <KpiTile label="Active" loading value="12" countTo={12} sub="Loading" context="of 40" delta={{ value: 3 }} />,
    );
    const tile = screen.getByTestId('kpi-active');
    expect(tile).toHaveAttribute('data-kpi-loading', '');
    expect(container.querySelector('[data-loading-numeral]')).not.toBeNull();
    // No caption, no value, no change chip while loading.
    expect(tile).not.toHaveTextContent('Loading');
    expect(tile).not.toHaveTextContent('12');
    expect(tile).not.toHaveTextContent('of 40');
    expect(screen.queryByRole('img')).toBeNull();
    // The line under the numeral keeps its slot, empty.
    const slot = tile.querySelector('[data-kpi-line="none"]');
    expect(slot).not.toBeNull();
    expect(slot).toHaveAttribute('aria-hidden');
    expect(slot).toBeEmptyDOMElement();
  });

  it('a tile that loads and then gets countTo shows the number without counting', async () => {
    const { rerender } = render(<KpiTile label="Open" loading />);
    rerender(<KpiTile label="Open" value="42" countTo={42} />);
    // The count-up node renders the final value on its first render (no roll from 0).
    expect(screen.getByTestId('count-up')).toHaveTextContent('42');
    const tile = screen.getByTestId('kpi-open');
    expect(tile).not.toHaveAttribute('data-kpi-loading');
    // The numeral lands with the quiet fade, once.
    expect(tile.querySelector('[data-kpi-numeral]')).toHaveClass('loading-land');
    await act(async () => {});
  });

  it('a tile that never loaded does not land', async () => {
    render(<KpiTile label="Open" value="42" countTo={42} />);
    expect(screen.getByTestId('kpi-open').querySelector('[data-kpi-numeral]')).not.toHaveClass('loading-land');
    await act(async () => {});
  });
});

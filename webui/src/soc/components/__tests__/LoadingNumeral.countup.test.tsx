/**
 * The first-load numeral (Round 21 UIL L9): a figure that arrives on the render where a
 * tile stops loading lands at its value without counting.
 *
 * I57: this case reads the count-up the KPI tile draws while its lazy spring is still cold
 * (the Suspense fallback carries `count-up`). In LoadingNumeral.test.tsx it was safe only
 * while it was the first case there to draw a count; here no case runs before it.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';

import { KpiTile } from '../KpiTile';

// I35: the rolling numeral is a lazy chunk. Load it once before the file; the case still sees
// the count-up on its first render (the lazy tile suspends for a moment), and lets the spring
// land inside the case's own act before it ends.
beforeAll(async () => {
  await import('../motion/AnimatedNumber');
});

describe('LoadingNumeral', () => {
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
});

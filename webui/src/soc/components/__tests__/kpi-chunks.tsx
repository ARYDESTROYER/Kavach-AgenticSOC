/**
 * I35 (Round 21): a KPI tile's rolling numeral (`AnimatedNumber`) and its sparkline are lazy
 * chunks (`React.lazy` in `../KpiTile.tsx`). Loading a chunk first is not enough for a case that
 * ends as soon as it has rendered: the tile's first render still suspends, and the lazy child
 * resolves a moment later, after the case, outside act. A file of such cases draws one tile with
 * the child in a `beforeAll` and waits there for the child to replace its fallback, so the lazy
 * component is resolved before any case draws a tile.
 */
import { render, waitFor } from '@testing-library/react';
import { expect } from 'vitest';

import { KpiTile } from '../KpiTile';

/** Resolve the rolling numeral: its fallback, the CSS count-up, gives way to the spring. */
export async function warmKpiNumeral(): Promise<void> {
  await import('../motion/AnimatedNumber');
  const view = render(<KpiTile label="Warm numeral" value="1" countTo={1} />);
  await waitFor(() => expect(view.queryByTestId('count-up')).toBeNull());
  view.unmount();
}

/** Resolve the sparkline: its fallback is empty, so wait for the chart's own container. */
export async function warmKpiSparkline(): Promise<void> {
  await import('../charts');
  const view = render(<KpiTile label="Warm sparkline" value="1" spark={[1, 2, 3, 4, 5]} />);
  await waitFor(() => expect(view.container.querySelector('.recharts-responsive-container')).not.toBeNull());
  view.unmount();
}

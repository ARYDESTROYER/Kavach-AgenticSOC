/** Round 19 (UIX SPEC 5.0): the first-load numeral keeps the tile's geometry, decoratively. */
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

import { LoadingNumeral } from '../LoadingNumeral';
import { KpiTile } from '../KpiTile';

describe('LoadingNumeral', () => {
  it('is a decorative block that does not pulse under reduced motion', () => {
    const { container } = render(<LoadingNumeral />);
    const el = container.querySelector('[data-loading-numeral]') as HTMLElement;
    expect(el).toHaveAttribute('aria-hidden');
    expect(el).toHaveClass('inline-block', 'h-[0.9em]', 'w-12', 'animate-pulse', 'motion-reduce:animate-none');
  });

  it('sits in a KPI tile with the words "Loading" under it', () => {
    const { getByText, container } = render(<KpiTile label="Active" value={<LoadingNumeral />} sub="Loading" />);
    expect(getByText('Loading')).toBeInTheDocument();
    expect(container.querySelector('[data-loading-numeral]')).not.toBeNull();
  });
});

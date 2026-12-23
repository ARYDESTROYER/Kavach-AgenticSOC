/** DelayedLoadingState since Round 21 (UIL L3, UIL-D5): the shared loader, its delay in CSS. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

import { DelayedLoadingState } from '../DelayedLoadingState';

describe('DelayedLoadingState', () => {
  it('is the shared LoadingState with the CSS reveal and no timer', () => {
    vi.useFakeTimers();
    try {
      render(<DelayedLoadingState data-testid="box" label="Loading agent health" layout="inline" className="min-h-80" />);
      expect(vi.getTimerCount()).toBe(0);
      const box = screen.getByTestId('box');
      expect(box).not.toHaveAttribute('data-loading-delayed');
      expect(box).not.toHaveClass('invisible');
      expect(box).toHaveClass('min-h-80');
      const status = screen.getByRole('status', { name: 'Loading agent health' });
      expect(status).toHaveClass('loading-reveal');
    } finally {
      vi.useRealTimers();
    }
  });
});

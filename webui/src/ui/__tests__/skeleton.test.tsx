/**
 * Skeleton: static geometry. The unused SkeletonRow (round-6 ui-theme #52) and
 * SkeletonCard (Round 21, UIL 6.10: it had no caller) exports are gone.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import * as SkeletonModule from '../skeleton';
import { Skeleton } from '../skeleton';

describe('Skeleton — static loading geometry', () => {
  it('reserves layout without adding a second loading animation', () => {
    const { container } = render(<Skeleton className="h-8 w-24" />);
    const block = container.firstElementChild;

    expect(block).toHaveAttribute('aria-hidden', 'true');
    expect(block).toHaveClass('bg-muted/75');
    expect(block).not.toHaveClass('shimmer');
    expect(block).not.toHaveClass('animate-pulse');
  });
});

describe('skeleton module: dead exports removed', () => {
  it('no longer exports SkeletonRow or SkeletonCard', () => {
    expect('SkeletonRow' in SkeletonModule).toBe(false);
    expect('SkeletonCard' in SkeletonModule).toBe(false);
    expect('Skeleton' in SkeletonModule).toBe(true);
  });
});

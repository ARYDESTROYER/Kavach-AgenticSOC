/**
 * Round 19 UIF: `Badge size="sm"` (sweep finding 25), the dense badge 32 call sites drew by
 * hand (`px-1.5 py-0 text-2xs`).
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Badge, badgeVariants } from '../badge';

const tokens = (el: Element) => el.className.split(/\s+/);

describe('Badge size', () => {
  it('keeps the default badge unchanged', () => {
    render(<Badge variant="outline">Default</Badge>);
    expect(tokens(screen.getByText('Default'))).toEqual(expect.arrayContaining(['px-2', 'py-0.5', 'text-xs']));
    expect(badgeVariants({ variant: 'warning' })).toContain('text-xs');
  });

  it('draws the dense sm badge: 6px inline padding, no block padding, 11px text', () => {
    render(
      <Badge variant="secondary" size="sm">
        Small
      </Badge>,
    );
    const badge = tokens(screen.getByText('Small'));
    expect(badge).toEqual(expect.arrayContaining(['px-1.5', 'py-0', 'text-2xs']));
    expect(badge).not.toContain('px-2');
    expect(badge).not.toContain('text-xs');
  });

  it('still lets a caller override a class', () => {
    render(
      <Badge size="sm" className="font-normal">
        Override
      </Badge>,
    );
    expect(tokens(screen.getByText('Override'))).toEqual(expect.arrayContaining(['font-normal', 'text-2xs']));
  });
});

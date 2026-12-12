/**
 * Round 19 UIF: the neutral disabled primary `Button` (sweep finding 20). A disabled primary
 * on an idle form is muted fill and muted text at full opacity, never a faded blue that
 * stays the loudest thing on the page.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Button, buttonVariants } from '../button';

const tokens = (el: Element) => el.className.split(/\s+/);

describe('Button disabled', () => {
  it('turns the primary neutral at full opacity when disabled', () => {
    render(<Button disabled>Save memory</Button>);
    const button = tokens(screen.getByRole('button', { name: 'Save memory' }));
    expect(button).toEqual(
      expect.arrayContaining(['disabled:bg-muted', 'disabled:text-muted-foreground', 'disabled:opacity-100']),
    );
    expect(button).not.toContain('disabled:opacity-50');
    // Enabled, it is still the primary.
    expect(button).toEqual(expect.arrayContaining(['bg-primary', 'text-primary-foreground']));
  });

  it('keeps the half-opacity disabled state on every other variant', () => {
    for (const variant of ['outline', 'secondary', 'ghost', 'destructive', 'link'] as const) {
      const cls = buttonVariants({ variant });
      expect(cls).toContain('disabled:opacity-50');
      expect(cls).not.toContain('disabled:bg-muted');
    }
  });
});

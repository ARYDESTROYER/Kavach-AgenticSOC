/**
 * Round 19 UIF: `DemoNotice` (sweep finding 11), one quiet Demo mode line with one spelling.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { DEMO_MODE_LABEL, DemoNotice } from '../DemoNotice';

describe('DemoNotice', () => {
  it('is one quiet line: the flask glyph, "Demo mode:" and the page sentence', () => {
    render(<DemoNotice data-testid="note">Agent activity is demo data; sign-ins are real.</DemoNotice>);
    const note = screen.getByTestId('note');
    expect(note.tagName).toBe('P');
    expect(note).toHaveAttribute('data-demo-notice');
    expect(note.textContent).toBe('Demo mode: Agent activity is demo data; sign-ins are real.');
    expect(note).toHaveClass('text-sm', 'text-muted-foreground');
    expect(note.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Demo mode:')).toHaveClass('font-medium', 'text-foreground');
  });

  it('spells Demo mode in sentence case', () => {
    expect(DEMO_MODE_LABEL).toBe('Demo mode');
  });
});

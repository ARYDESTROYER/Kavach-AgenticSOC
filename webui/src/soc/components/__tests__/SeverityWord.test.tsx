/**
 * Round 19: `SeverityWord`, the one severity grammar for rows: the band's glyph and word in
 * the band's text colour, no chip (no border, no fill), the dash when unknown.
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SeverityWord } from '../SeverityWord';
import { DASH } from '@/lib/format';

describe('SeverityWord', () => {
  it.each([
    ['critical', 'Critical', 'text-critical-text'],
    ['high', 'High', 'text-high-text'],
    ['medium', 'Medium', 'text-medium-text'],
    ['low', 'Low', 'text-low-text'],
    ['info', 'Info', 'text-info-text'],
  ])('draws %s as a glyph and the word "%s" in its text colour, with no chip', (severity, word, tone) => {
    const { container } = render(<SeverityWord severity={severity} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveAttribute('data-severity', severity);
    expect(root.textContent).toBe(word);
    expect(root).toHaveClass(tone, 'text-xs');
    expect(root.className).not.toMatch(/\b(bg|border)-/);
    const glyph = root.querySelector('svg');
    expect(glyph).not.toBeNull();
    expect(glyph).toHaveAttribute('aria-hidden', 'true');
  });

  it('reads a number on the 0 to 100 ladder, or on a smaller scale when given', () => {
    const { container, rerender } = render(<SeverityWord severity={80} />);
    expect(container.firstElementChild).toHaveAttribute('data-severity', 'critical');
    rerender(<SeverityWord severity={12} scaleMax={15} />);
    expect(container.firstElementChild).toHaveAttribute('data-severity', 'critical');
    rerender(<SeverityWord severity={2} scaleMax={15} />);
    expect(container.firstElementChild?.textContent).not.toBe('Critical');
  });

  it.each([null, undefined, '', 'bogus'])('reads %s as the dash', (severity) => {
    const { container } = render(<SeverityWord severity={severity as string | null | undefined} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.textContent).toBe(DASH);
    expect(root).toHaveAttribute('data-severity', '');
    expect(root.querySelector('svg')).toBeNull();
  });

  it('a suffix joins the word, its colour and its title (Round 21, UIG1)', () => {
    const { container } = render(<SeverityWord severity="critical" suffix="severity" />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.textContent).toBe('Critical severity');
    expect(root).toHaveClass('text-critical-text');
    const words = root.querySelector('[title]') as HTMLElement;
    expect(words).toHaveAttribute('title', 'Critical severity');
    expect(words).toHaveClass('truncate');
    expect(words.textContent).toBe('Critical severity');
  });

  it('draws the larger size on request', () => {
    const { container } = render(<SeverityWord severity="high" size="md" />);
    expect(container.firstElementChild).toHaveClass('text-sm');
  });
});

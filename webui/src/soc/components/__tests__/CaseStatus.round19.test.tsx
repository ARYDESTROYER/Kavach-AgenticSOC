/**
 * Round 19 UIF: `CaseStatus` (sweep finding 3), one grammar for a case's lifecycle status
 * everywhere: the glyph and sentence-case words, no chip, no colour.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CaseStatus } from '../badges';
import { DASH } from '@/lib/format';

describe('CaseStatus', () => {
  it.each([
    ['new', 'New'],
    ['open', 'Open'],
    ['investigating', 'Investigating'],
    ['escalated', 'Escalated'],
    ['on_hold', 'On hold'],
    ['resolved', 'Resolved'],
    ['closed', 'Closed'],
    ['reopened', 'Reopened'],
    ['needs_human', 'Open · awaiting analyst'],
  ])('draws %s as a glyph and the words "%s", with no chip and no colour', (status, words) => {
    const { container } = render(<CaseStatus status={status} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveAttribute('data-case-status', status);
    expect(root.textContent).toBe(words);
    expect(root.className).not.toMatch(/\b(bg|border)-/);
    expect(root.className).not.toMatch(/\btext-(success|critical|high|warning|info|medium|low)/);
    expect(root).toHaveClass('text-foreground', 'text-xs');
  });

  it('draws a glyph for every status the backend sends (reopened with the investigating glyph)', () => {
    for (const status of [
      'new',
      'open',
      'needs_human',
      'investigating',
      'escalated',
      'on_hold',
      'resolved',
      'closed',
      'reopened',
    ]) {
      const { container, unmount } = render(<CaseStatus status={status} />);
      const glyph = container.querySelector('svg');
      expect(glyph, status).not.toBeNull();
      expect(glyph).toHaveAttribute('aria-hidden', 'true');
      expect(glyph).toHaveClass('size-3', 'text-muted-foreground');
      unmount();
    }
  });

  it('uses the larger rung in a header', () => {
    const { container } = render(<CaseStatus status="investigating" size="md" />);
    expect(container.firstElementChild).toHaveClass('text-sm');
    expect(container.querySelector('svg')).toHaveClass('size-3.5');
  });

  it('reads an empty status as the dash and an unknown one by its words', () => {
    const empty = render(<CaseStatus status={null} />);
    expect(empty.container.textContent).toBe(DASH);
    empty.unmount();
    const { container } = render(<CaseStatus status="weird_value" />);
    expect(screen.getByText('Weird value')).toBeInTheDocument();
    // Never bare words: a status with no glyph of its own draws the neutral circle (UIF-D6).
    expect(container.querySelector('svg')).toHaveClass('lucide-circle');
  });

  it('draws the neutral circle for open, the glyph the Case Manager queue falls back to', () => {
    const { container } = render(<CaseStatus status="open" />);
    expect(container.querySelector('svg')).toHaveClass('lucide-circle');
  });

  it('keeps a cut label whole on hover', () => {
    render(<CaseStatus status="needs_human" />);
    expect(screen.getByText('Open · awaiting analyst')).toHaveAttribute('title', 'Open · awaiting analyst');
  });
});

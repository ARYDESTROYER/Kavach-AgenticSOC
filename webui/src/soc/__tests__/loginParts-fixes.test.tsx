/**
 * Round-6 auth-login fixes for the presentational login building blocks
 * (components/auth/loginParts.tsx) — no API surface, so these mount the pieces
 * directly.
 *
 * Covers:
 *  - PasswordStrengthMeter: a non-empty score-0 password fills ≥1 (red) segment,
 *    distinct from the empty/untyped all-`bg-border` state (finding 13); the label
 *    uses the AA-tuned `-text` token, not the solid fill (finding 2).
 *
 * (The six-cell OtpInput and its gap-cell fix, finding 12, were replaced in Round 17 by
 * one field drawn as boxes, `OtpCodeInput`, which has no gap cells; its tests live in
 * components/__tests__/OtpCodeInput.test.tsx.)
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';

import { PasswordStrengthMeter } from '../components/auth/loginParts';

describe('PasswordStrengthMeter — non-empty weak password', () => {
  it('fills at least one red segment for a score-0 "Too weak" password', () => {
    const { container } = render(<PasswordStrengthMeter password="a" />);
    // score 0 → label "Too weak"; the meter must show ONE filled critical bar (the
    // rest stay bg-border), so it is not visually identical to the untyped state.
    expect(screen.getByText('Too weak')).toBeInTheDocument();
    expect(container.querySelectorAll('.bg-critical')).toHaveLength(1);
    expect(container.querySelectorAll('.bg-border')).toHaveLength(3);
  });

  it('labels weak/strong with the AA-tuned `-text` token (not the solid fill)', () => {
    render(<PasswordStrengthMeter password="a" />);
    expect(screen.getByText('Too weak')).toHaveClass('text-critical-text');
    expect(screen.getByText('Too weak')).not.toHaveClass('text-critical');

    render(<PasswordStrengthMeter password="C0rrectHorseBattery!" />);
    expect(screen.getByText('Strong')).toHaveClass('text-success-text');
    expect(screen.getByText('Strong')).not.toHaveClass('text-success');
  });
});

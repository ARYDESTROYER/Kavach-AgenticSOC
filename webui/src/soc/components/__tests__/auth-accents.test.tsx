/**
 * The sign-in identity accent: the shine CTA (Round 15, restored in Round 17; the
 * appearance pill it shipped with stays retired).
 *
 * These tests pin the contracts that are easy to break while "just" restyling: the
 * accessible name of the CTA (a decorative sweep span inside a button will silently
 * poison `getByRole('button', { name })` if it is ever un-hidden), and the busy state
 * that must not look like the inert one.
 *
 * The colour maths itself is enforced separately, from theme.css, in
 * `design-gates.test.ts`.
 */
import * as React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ShineButton } from '@/soc/components/auth/ShineButton';

describe('ShineButton', () => {
  it('takes its accessible name from the label alone, with the decoration hidden', () => {
    render(<ShineButton>Sign in</ShineButton>);
    // The exact-string lookup the login suite uses everywhere.
    const button = screen.getByRole('button', { name: 'Sign in' });
    expect(button).toBeInTheDocument();
    const sweep = button.querySelector('.login-shine-button__sweep');
    expect(sweep).not.toBeNull();
    expect(sweep).toHaveAttribute('aria-hidden', 'true');
  });

  it('keeps the sweep hidden and the name intact when an icon is present', () => {
    render(
      <ShineButton icon={<svg data-testid="spinner" aria-hidden />}>Signing in…</ShineButton>,
    );
    // The icon must not leak into the name: the busy label is the whole name.
    const button = screen.getByRole('button', { name: 'Signing in…' });
    expect(screen.getByTestId('spinner')).toBeInTheDocument();
    // And the decoration stays hidden in this arrangement too, not just the bare one.
    expect(button.querySelector('.login-shine-button__sweep')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
  });

  it('renders the icon inside the face but OUTSIDE the gradient-clipped label', () => {
    // The label is `-webkit-text-fill-color: transparent`; an icon nested inside it
    // would inherit that and vanish, so the split is load-bearing, not cosmetic.
    render(<ShineButton icon={<svg data-testid="spinner" aria-hidden />}>Sign in</ShineButton>);
    const label = document.querySelector('.login-shine-button__label');
    const face = document.querySelector('.login-shine-button__face');
    const icon = screen.getByTestId('spinner');
    expect(face?.contains(icon)).toBe(true);
    expect(label?.contains(icon)).toBe(false);
    expect(label).toHaveTextContent('Sign in');
  });

  it('merges caller classes onto the button and defaults to type="button"', () => {
    const { rerender } = render(<ShineButton className="ml-auto flex h-10">Continue</ShineButton>);
    const button = screen.getByRole('button', { name: 'Continue' });
    expect(button).toHaveClass('login-shine-button', 'ml-auto', 'flex', 'h-10');
    expect(button).toHaveAttribute('type', 'button');
    rerender(<ShineButton type="submit">Continue</ShineButton>);
    expect(screen.getByRole('button', { name: 'Continue' })).toHaveAttribute('type', 'submit');
  });

  it('marks the busy state distinctly from the inert one', () => {
    // The CTA is `disabled` while submitting (and was while nothing was typed).
    // Those must not look the same: flattening the button the instant it is
    // clicked reads as the form going dead, so the CSS excludes `[data-busy]`
    // from the disabled treatment and this is the hook it keys off.
    const { rerender } = render(
      <ShineButton disabled>Sign in</ShineButton>,
    );
    expect(screen.getByRole('button', { name: 'Sign in' })).not.toHaveAttribute('data-busy');
    rerender(
      <ShineButton disabled busy icon={<svg data-testid="spinner" aria-hidden />}>
        Signing in…
      </ShineButton>,
    );
    const busyButton = screen.getByRole('button', { name: 'Signing in…' });
    expect(busyButton).toHaveAttribute('data-busy', 'true');
    expect(busyButton).toBeDisabled();
  });

  it('forwards disabled and does not fire onClick while disabled', () => {
    const onClick = vi.fn();
    render(
      <ShineButton disabled onClick={onClick}>
        Sign in
      </ShineButton>,
    );
    const button = screen.getByRole('button', { name: 'Sign in' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});

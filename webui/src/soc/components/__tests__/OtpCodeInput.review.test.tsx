/**
 * The drawn focus box of the code entry (R17-SIGN review items 1 and 2, the reviewer's
 * regression test, which fails on 0191a788).
 *
 *  - A field focused by autoFocus draws its first box as active (focus is visible on
 *    arriving at the step, WCAG 2.4.7): the focus event arrives before React attaches
 *    the ref, so the selection is read from the event's own field.
 *  - After an error clears the code, the active box is the first one again, where the
 *    next digit goes, never the last box it was on.
 */
/* eslint-disable jsx-a11y/no-autofocus -- these tests check the entry's own autoFocus prop */
import * as React from 'react';
import { describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { OtpCodeInput } from '../auth/OtpCodeInput';

function Host({ error = null as string | null, autoFocus = false }) {
  const [v, setV] = React.useState('');
  return <OtpCodeInput id="c" label="Authentication code" value={v} onChange={setV} error={error} autoFocus={autoFocus} />;
}
const active = () => document.querySelector('[data-otp-active]')?.getAttribute('data-otp-box') ?? null;

describe('the drawn focus box', () => {
  it('shows the first box as active when the field is focused by autoFocus', () => {
    render(<Host autoFocus />);
    expect(screen.getByLabelText('Authentication code')).toHaveFocus();
    expect(active()).toBe('0');
  });
  it('shows the first box as active in the setup card, which focuses the field itself', () => {
    render(<Host />);
    const f = screen.getByLabelText('Authentication code') as HTMLInputElement;
    act(() => f.focus());
    expect(active()).toBe('0');
    expect(document.querySelector('[data-otp-active] .otp-caret')).not.toBeNull();
  });

  it('moves the active box back to the first box after an error clears the code', () => {
    const { rerender } = render(<Host />);
    const f = screen.getByLabelText('Authentication code') as HTMLInputElement;
    act(() => f.focus());
    fireEvent.change(f, { target: { value: '123456' } });
    f.setSelectionRange(6, 6);
    fireEvent.select(f);
    rerender(<Host error="That code is not correct. Try again." />);
    expect(f).toHaveValue('');
    expect(active()).toBe('0');
  });
});

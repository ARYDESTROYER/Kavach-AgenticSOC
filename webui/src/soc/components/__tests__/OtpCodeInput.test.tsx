/**
 * OtpCodeInput (Round 17): one native field drawn as two joined groups of boxes.
 *
 *  - It is a single labelled field with the one-time-code autofill hints.
 *  - Typing keeps digits only, at most six; a pasted code with spaces or a dash fills all.
 *  - A complete code is handed over once, and again only after the field holds fewer.
 *  - An error is announced, marks the field invalid, describes it and clears the code.
 *  - While a code is checked (`busy`) the field keeps focus but takes no input.
 */
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

import { OtpCodeInput, otpDigits, type OtpCodeInputProps } from '../auth/OtpCodeInput';

expect.extend(toHaveNoViolations);

type HarnessProps = Partial<OtpCodeInputProps> & { initial?: string };

/** A controlled host, as the sign-in page and the setup card drive it. */
function Harness({ initial = '', onChange, ...rest }: HarnessProps) {
  const [value, setValue] = React.useState(initial);
  return (
    <OtpCodeInput
      id="code"
      label="Authentication code"
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
      {...rest}
    />
  );
}

const field = () => screen.getByLabelText('Authentication code') as HTMLInputElement;
const shown = () => Array.from(document.querySelectorAll('[data-otp-box]')).map((b) => b.textContent ?? '');

describe('OtpCodeInput: one labelled field', () => {
  it('carries the label and the one-time-code hints, with the boxes hidden from assistive tech', async () => {
    const { container } = render(<Harness />);
    const input = field();
    expect(input.tagName).toBe('INPUT');
    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveAttribute('autocomplete', 'one-time-code');
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(input).toHaveAttribute('pattern', '[0-9]*');
    expect(input).toHaveAttribute('maxlength', '6');
    expect(container.querySelectorAll('input')).toHaveLength(1);
    // Two joined groups of three boxes with one small square between them.
    expect(container.querySelectorAll('[data-otp-box]')).toHaveLength(6);
    expect(container.querySelectorAll('[data-otp-separator]')).toHaveLength(1);
    expect(container.querySelector('[data-otp-boxes]')).toHaveAttribute('aria-hidden');
    await act(async () => {
      expect(await axe(container)).toHaveNoViolations();
    });
  });

  it('can keep its label for screen readers only, and is described by extra ids', () => {
    render(
      <>
        <p id="hint">Open your authenticator app.</p>
        <Harness hideLabel describedBy="hint" />
      </>,
    );
    expect(screen.getByText('Authentication code')).toHaveClass('sr-only');
    expect(field()).toHaveAttribute('aria-describedby', 'hint');
    expect(field()).toHaveAccessibleDescription('Open your authenticator app.');
  });

  it('draws as many boxes as the code has digits', () => {
    render(<Harness length={8} />);
    expect(document.querySelectorAll('[data-otp-box]')).toHaveLength(8);
    expect(field()).toHaveAttribute('maxlength', '8');
  });
});

describe('OtpCodeInput: typing and pasting', () => {
  it('shows each typed digit in its own box and ignores anything that is not a digit', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.change(field(), { target: { value: '1' } });
    fireEvent.change(field(), { target: { value: '1a' } });
    expect(onChange).toHaveBeenLastCalledWith('1');
    fireEvent.change(field(), { target: { value: '12-3' } });
    expect(field()).toHaveValue('123');
    expect(shown()).toEqual(['1', '2', '3', '', '', '']);
  });

  it('fills all six from a pasted code with a space or a dash', () => {
    const onComplete = vi.fn();
    const { unmount } = render(<Harness onComplete={onComplete} />);
    fireEvent.paste(field(), { clipboardData: { getData: () => ' 123 456 ' } });
    expect(field()).toHaveValue('123456');
    expect(shown()).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(onComplete).toHaveBeenCalledWith('123456');
    unmount();
    render(<Harness onComplete={onComplete} />);
    fireEvent.paste(field(), { clipboardData: { getData: () => '654-321' } });
    expect(field()).toHaveValue('654321');
    expect(onComplete).toHaveBeenLastCalledWith('654321');
  });

  it('keeps only the first six digits of a longer paste, and ignores a paste with none', () => {
    render(<Harness />);
    fireEvent.paste(field(), { clipboardData: { getData: () => 'code: no digits' } });
    expect(field()).toHaveValue('');
    fireEvent.paste(field(), { clipboardData: { getData: () => '12345678' } });
    expect(field()).toHaveValue('123456');
  });

  it('normalises like the server: digits only, at most the length', () => {
    expect(otpDigits(' 12 34-56 ')).toBe('123456');
    expect(otpDigits('1234567890')).toBe('123456');
    expect(otpDigits('12345678', 8)).toBe('12345678');
  });
});

describe('OtpCodeInput: a complete code is handed over once', () => {
  it('calls onComplete once for six typed digits, and again only after a change', () => {
    const onComplete = vi.fn();
    render(<Harness onComplete={onComplete} />);
    for (const value of ['1', '12', '123', '1234', '12345']) fireEvent.change(field(), { target: { value } });
    expect(onComplete).not.toHaveBeenCalled();
    fireEvent.change(field(), { target: { value: '123456' } });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('123456');
    // A seventh digit is cut off and does not send the same code again.
    fireEvent.change(field(), { target: { value: '1234567' } });
    expect(onComplete).toHaveBeenCalledTimes(1);
    // Fixing a digit sends the corrected code.
    fireEvent.change(field(), { target: { value: '12345' } });
    fireEvent.change(field(), { target: { value: '123450' } });
    expect(onComplete).toHaveBeenCalledTimes(2);
    expect(onComplete).toHaveBeenLastCalledWith('123450');
  });

  it('takes no input and hands nothing over while a code is checked, keeping the focus', () => {
    const onComplete = vi.fn();
    const onChange = vi.fn();
    render(<Harness initial="123" busy onChange={onChange} onComplete={onComplete} />);
    const input = field();
    act(() => input.focus());
    expect(input).toHaveAttribute('readonly');
    expect(input).toBeEnabled();
    expect(input).toHaveAttribute('aria-busy', 'true');
    fireEvent.change(input, { target: { value: '123456' } });
    fireEvent.paste(input, { clipboardData: { getData: () => '999999' } });
    expect(onChange).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
    expect(input).toHaveFocus();
  });

  it('is a disabled field when disabled', () => {
    render(<Harness disabled />);
    expect(field()).toBeDisabled();
  });
});

describe('OtpCodeInput: an error', () => {
  function WithError() {
    const [value, setValue] = React.useState('');
    const [error, setError] = React.useState<string | null>(null);
    return (
      <>
        <OtpCodeInput
          id="code"
          label="Authentication code"
          value={value}
          onChange={(next) => {
            setValue(next);
            if (next) setError(null);
          }}
          onComplete={() => setError('That code is not correct. Try again.')}
          error={error}
          errorId="code-error"
        />
        <button type="button">Elsewhere</button>
      </>
    );
  }

  it('is announced, marks the field invalid, describes it and clears the code', () => {
    render(<WithError />);
    const input = field();
    act(() => input.focus());
    fireEvent.change(input, { target: { value: '111111' } });
    const message = screen.getByText('That code is not correct. Try again.');
    const region = message.closest('[role="alert"]') as HTMLElement;
    expect(region).toHaveAttribute('id', 'code-error');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'code-error');
    // The code is cleared for the next try and the focus stays in the field.
    expect(input).toHaveValue('');
    expect(shown()).toEqual(['', '', '', '', '', '']);
    expect(input).toHaveFocus();
    // The boxes take the critical colour.
    expect(document.querySelector('[data-otp-boxes] > span')).toHaveClass('border-critical');
    // A typed digit clears it.
    fireEvent.change(input, { target: { value: '2' } });
    expect(screen.queryByText('That code is not correct. Try again.')).toBeNull();
    expect(input).not.toHaveAttribute('aria-invalid');
  });

  it('returns a dropped focus to the field, but leaves focus the person moved elsewhere', () => {
    const page = (error: string | null) => (
      <>
        <Harness initial="123456" error={error} />
        <button type="button">Elsewhere</button>
      </>
    );
    // A dropped focus (the page, <body>) comes back to the field.
    const { rerender } = render(page(null));
    const input = field();
    act(() => input.focus());
    act(() => input.blur());
    expect(document.activeElement).toBe(document.body);
    rerender(page('That code is not correct. Try again.'));
    expect(input).toHaveFocus();
    // Focus the person moved to another control stays there when the next error arrives.
    rerender(page(null));
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    act(() => elsewhere.focus());
    rerender(page('Too many attempts. Wait a few minutes, then try again.'));
    expect(elsewhere).toHaveFocus();
    expect(input).not.toHaveFocus();
  });
});

describe('OtpCodeInput: the active box', () => {
  it('marks the box the next digit goes into while the field has focus', () => {
    render(<Harness initial="12" />);
    const input = field();
    expect(document.querySelector('[data-otp-active]')).toBeNull();
    act(() => {
      input.focus();
      input.setSelectionRange(2, 2);
    });
    fireEvent.select(input);
    expect(document.querySelector('[data-otp-active]')).toHaveAttribute('data-otp-box', '2');
    // The caret sits in that box.
    expect(document.querySelector('[data-otp-active] .otp-caret')).not.toBeNull();
    fireEvent.blur(input);
    expect(document.querySelector('[data-otp-active]')).toBeNull();
  });
});

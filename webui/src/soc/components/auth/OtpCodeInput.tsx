/**
 * OtpCodeInput: the authenticator code entry (Round 17), six digits by default.
 *
 * ONE native text input carries the value, the label, the hint, the error and every
 * autofill path (`autocomplete="one-time-code"`, `inputMode="numeric"`,
 * `pattern="[0-9]*"`), so a screen reader meets a single labelled field and a password
 * manager or a phone's code suggestion fills it like any other. The boxes drawn under
 * it, one per digit in two joined groups with a small square between them (three and
 * three for the default six digits, four and three for seven, four and four for eight),
 * are decoration (`aria-hidden`): each shows one digit, and the box where the next digit
 * goes carries the caret and the focus ring while the field has focus. The field sits
 * over the boxes with transparent text, so a tap or click anywhere on the row lands in
 * it. This follows the GOV.UK Design System guidance for security codes (one field,
 * numeric keyboard, spaces and dashes accepted) rather than six separate inputs.
 *
 * - Typing keeps digits only; a pasted or autofilled code with spaces or a dash fills
 *   every box (the paste is read and normalised here, never blocked).
 * - When the last digit arrives the code is handed to `onComplete` once. The same code
 *   is not sent again until the field holds fewer digits. Six by default (`length`).
 * - `error` draws the boxes in the critical colour and shows the sentence under them in
 *   a `role="alert"` region that the field is described by. A new error clears the code
 *   and puts the focus back in the field, unless the person has moved it elsewhere.
 * - `busy` keeps the field focused but read only while a code is checked (a disabled
 *   field would drop the focus to the page); `disabled` turns it off entirely.
 */
import * as React from 'react';
import { cn } from '@/lib/cn';
import { FieldError } from '@/soc/components/auth/loginParts';

/** How many digits an authenticator code has by default (the server allows 6 to 8). */
export const OTP_LENGTH = 6;

/** Digits only, at most `length`. */
export function otpDigits(raw: string, length = OTP_LENGTH): string {
  return raw.replace(/\D/g, '').slice(0, length);
}

export interface OtpCodeInputProps {
  id: string;
  /** The field's label. */
  label: string;
  /** Draw the label for screen readers only (the step's heading says it already). */
  hideLabel?: boolean;
  value: string;
  onChange: (digits: string) => void;
  /** How many digits the code has (6 by default; an enrollment reads it from its URI). */
  length?: number;
  /** Called once with the full code when the last digit arrives. */
  onComplete?: (code: string) => void;
  /** The sentence for a refused or missing code, shown under the boxes. */
  error?: string | null;
  /** The error region's id (the sign-in page shares `login-error` across its fields). */
  errorId?: string;
  /** Extra ids that describe the field, such as the step's instructions. */
  describedBy?: string;
  /** Read only while a code is checked, keeping the focus in the field. */
  busy?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
}

type Selection = { start: number; end: number };

export const OtpCodeInput = React.forwardRef<HTMLInputElement, OtpCodeInputProps>(function OtpCodeInput(
  {
    id,
    label,
    hideLabel = false,
    value,
    onChange,
    length = OTP_LENGTH,
    onComplete,
    error = null,
    errorId = `${id}-error`,
    describedBy,
    busy = false,
    disabled = false,
    autoFocus = false,
    className,
  },
  forwardedRef,
) {
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const setRef = (el: HTMLInputElement | null) => {
    inputRef.current = el;
    if (typeof forwardedRef === 'function') forwardedRef(el);
    else if (forwardedRef) forwardedRef.current = el;
  };
  const digits = otpDigits(value, length);
  // The caret (or the selected range) while the field has focus; null when it does not.
  const [selection, setSelection] = React.useState<Selection | null>(null);
  // The code last handed to `onComplete`: it is not sent twice in a row.
  const submittedRef = React.useRef<string | null>(null);
  const locked = busy || disabled;

  React.useEffect(() => {
    if (digits.length < length) submittedRef.current = null;
  }, [digits, length]);

  // Read the caret from the event's own field: an autoFocus focus event arrives during
  // React's commit, before the ref is attached, so `inputRef` is still empty then and the
  // active box (the visible focus, WCAG 2.4.7) would never be drawn.
  const readSelection = (e: React.SyntheticEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    if (document.activeElement !== el) return;
    const start = el.selectionStart ?? digits.length;
    const end = el.selectionEnd ?? start;
    setSelection((prev) => (prev && prev.start === start && prev.end === end ? prev : { start, end }));
  };

  const commit = (next: string) => {
    onChange(next);
    if (next.length === length && !locked && submittedRef.current !== next) {
      submittedRef.current = next;
      onComplete?.(next);
    }
  };

  /** Move the drawn caret (and, after the render, the native one) to `at`. */
  const pendingCaretRef = React.useRef<number | null>(null);
  const placeCaret = (el: HTMLInputElement, at: number) => {
    if (document.activeElement !== el) return;
    pendingCaretRef.current = at;
    setSelection({ start: at, end: at });
  };
  React.useLayoutEffect(() => {
    const at = pendingCaretRef.current;
    pendingCaretRef.current = null;
    const el = inputRef.current;
    if (at !== null && el && document.activeElement === el) el.setSelectionRange(at, at);
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (locked) return;
    const el = e.target;
    commit(otpDigits(el.value, length));
    // The caret follows the digits typed before it (a dropped character does not count).
    placeCaret(el, otpDigits(el.value.slice(0, el.selectionStart ?? el.value.length), length).length);
  };

  // A pasted code keeps its digits only, so "123 456" and "123-456" fill every box (the
  // native length limit would otherwise cut a separated code short).
  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (locked) return;
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '');
    e.preventDefault();
    if (!pasted) return;
    const el = e.currentTarget;
    const start = el.selectionStart ?? digits.length;
    const end = el.selectionEnd ?? start;
    const next =
      pasted.length >= length
        ? pasted.slice(0, length)
        : otpDigits(digits.slice(0, start) + pasted + digits.slice(end), length);
    commit(next);
    placeCaret(el, Math.min(next.length, pasted.length >= length ? length : start + pasted.length));
  };

  // A new error clears the code for the next try and returns the focus to the field,
  // unless the person has moved it somewhere else on the page meanwhile.
  const shownErrorRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!error) {
      shownErrorRef.current = null;
      return;
    }
    if (locked || shownErrorRef.current === error) return;
    shownErrorRef.current = error;
    if (digits.length > 0) onChange('');
    const active = document.activeElement;
    const root = rootRef.current;
    if (active && active !== document.body && root && !root.contains(active)) return;
    inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when an error arrives or the check ends
  }, [error, locked]);

  const hintIds = [describedBy, error ? errorId : null].filter(Boolean).join(' ') || undefined;
  const focused = selection !== null;
  // The caret never sits past the digits there are: when the code shrinks without a
  // keystroke (an error clears it), the next digit goes into the first empty box, so the
  // drawn caret moves there too instead of staying on the box it was on.
  const start = selection ? Math.min(selection.start, digits.length) : 0;
  const end = selection ? Math.min(selection.end, digits.length) : 0;
  // The box the next digit goes into, or the last box once all of them are there.
  const caretAt = selection ? Math.min(start, length - 1) : -1;
  const ranged = selection !== null && end > start;

  const box = (i: number) => {
    const digit = digits[i] ?? '';
    const active = focused && !ranged && i === caretAt && !locked;
    const selected = ranged && i >= start && i < end;
    const showCaret = active && digits.length < length && i === digits.length;
    return (
      <span
        key={i}
        data-otp-box={i}
        data-otp-active={active ? 'true' : undefined}
        className={cn(
          'relative flex h-14 min-w-0 flex-1 items-center justify-center text-2xl font-medium tabular-nums text-foreground',
          'transition-shadow duration-150',
          selected && 'bg-primary/15',
          active && (error ? 'z-10 ring-2 ring-inset ring-critical' : 'z-10 ring-2 ring-inset ring-ring'),
        )}
      >
        {digit}
        {showCaret ? <span aria-hidden className="otp-caret h-7 w-0.5 rounded-full bg-foreground" /> : null}
      </span>
    );
  };

  // Two joined groups (three and three for a six-digit code, four and three for seven,
  // four and four for eight) with a small square between.
  const split = Math.ceil(length / 2);
  const group = (from: number, to: number) => (
    <span
      className={cn(
        'flex min-w-0 flex-1 divide-x overflow-hidden rounded-lg border bg-background',
        error ? 'divide-critical border-critical' : 'divide-input border-input',
      )}
    >
      {Array.from({ length: to - from }, (_, k) => box(from + k))}
    </span>
  );

  return (
    <div ref={rootRef} className={cn('space-y-2', className)} data-otp-code-input>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'text-sm font-medium text-foreground'}>
        {label}
      </label>
      <div className={cn('relative', locked && 'opacity-60')}>
        <div aria-hidden className="flex items-center gap-3" data-otp-boxes>
          {group(0, split)}
          <span className="h-1.5 w-1.5 shrink-0 rounded-[1px] bg-border-strong" data-otp-separator />
          {group(split, length)}
        </div>
        <input
          ref={setRef}
          id={id}
          name="one-time-code"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="one-time-code"
          maxLength={length}
          spellCheck={false}
          value={digits}
          onChange={handleChange}
          onPaste={handlePaste}
          onSelect={readSelection}
          onKeyUp={readSelection}
          onClick={readSelection}
          onFocus={readSelection}
          onBlur={() => setSelection(null)}
          readOnly={busy}
          disabled={disabled}
          aria-busy={busy || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={hintIds}
          /* eslint-disable-next-line jsx-a11y/no-autofocus -- the code is the only field of its step; the caller opts in */
          autoFocus={autoFocus}
          className={cn(
            'otp-code-input absolute inset-0 h-full w-full cursor-text rounded-lg border-0 bg-transparent p-0',
            'text-base text-transparent caret-transparent outline-none selection:bg-transparent',
            'disabled:cursor-not-allowed',
          )}
        />
      </div>
      <FieldError message={error} id={errorId} />
    </div>
  );
});

export default OtpCodeInput;

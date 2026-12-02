/**
 * ReauthCode: the second-factor part of the fresh sign-in dialog (Round 17).
 *
 * The dialog shows it only for an account with two-factor sign-in, where the server
 * checks the code under the sign-in rules (a current authenticator code, or a
 * single-use recovery code that is then spent). It is its own chunk, loaded by the
 * dialog once the account is known to have two-factor, so the entry stays small; the
 * field, its checks and the sentences for a refused code all live here.
 *
 * The authenticator code is the one-time code entry (`OtpCodeInput`); "Use a recovery
 * code instead" swaps it for a plain field, and back.
 */
import * as React from 'react';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { FieldError } from '@/soc/components/auth/loginParts';
import { OtpCodeInput } from '@/soc/components/auth/OtpCodeInput';
import { otpCodeProblem, otpLength, recoveryCodeProblem } from '@/soc/components/auth/codeChecks';

/** The sentence for a code that cannot be right yet, or null when it may be sent.
 *  `digits` is the configured code length (`/auth/me` `mfa_digits`; six when absent). */
export function codeProblem(recovery: boolean, code: string, digits?: number): string | null {
  return recovery ? recoveryCodeProblem(code) : otpCodeProblem(code, otpLength(digits));
}

/** The fixed sentence for the server's refusal of the code (`reason` of
 *  `401 reauth_required`): none sent (`code_required`) or a wrong one (`bad_code`). */
export function codeRefusalText(reason: string | undefined, digits?: number): string {
  return reason === 'bad_code'
    ? 'That code is not correct. Try again.'
    : `Enter the ${otpLength(digits)}-digit code from your authenticator app.`;
}

export interface ReauthCodeFieldProps {
  recovery: boolean;
  setRecovery: (recovery: boolean) => void;
  code: string;
  setCode: (code: string) => void;
  error: string | null;
  setError: (error: string | null) => void;
  /** A complete authenticator code arrived (the dialog sends it once the password is in). */
  onComplete: (code: string) => void;
  busy: boolean;
  codeRef: React.RefObject<HTMLInputElement>;
  /** How many digits the authenticator code has (`/auth/me` `mfa_digits`; six when absent). */
  length?: number;
}

export function ReauthCodeField({
  recovery,
  setRecovery,
  code,
  setCode,
  error,
  setError,
  onComplete,
  busy,
  codeRef,
  length,
}: ReauthCodeFieldProps) {
  const errorId = 'reauth-code-error';
  // Typing again answers a refusal. The code entry empties itself when a refusal
  // arrives; that empty value keeps the sentence.
  const change = (next: string) => {
    setCode(next);
    if (next) setError(null);
  };
  const toggle = () => {
    setRecovery(!recovery);
    setCode('');
    setError(null);
    window.setTimeout(() => codeRef.current?.focus(), 0);
  };
  return (
    <div className="space-y-2" data-reauth-code>
      {recovery ? (
        <div className="space-y-1.5">
          <Label htmlFor="reauth-recovery">Recovery code</Label>
          <Input
            ref={codeRef}
            id="reauth-recovery"
            // Text, not numeric: a recovery code has letters.
            inputMode="text"
            autoComplete="one-time-code"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="XXXX-XXXX"
            value={code}
            onChange={(e) => change(e.target.value)}
            readOnly={busy}
            aria-busy={busy || undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
          />
          <FieldError message={error} id={errorId} />
        </div>
      ) : (
        <OtpCodeInput
          ref={codeRef}
          id="reauth-code"
          label="Authentication code"
          value={code}
          onChange={change}
          length={otpLength(length)}
          onComplete={onComplete}
          error={error}
          errorId={errorId}
          busy={busy}
        />
      )}
      <p className="text-xs text-muted-foreground">
        {recovery ? 'Have your app? ' : "Can't use your app? "}
        <Button
          type="button"
          variant="link"
          className="h-auto min-h-11 p-0 text-xs font-normal underline-offset-2 sm:min-h-0"
          onClick={toggle}
          disabled={busy}
        >
          {recovery ? 'Use an authenticator code instead' : 'Use a recovery code instead'}
        </Button>
      </p>
    </div>
  );
}

export default ReauthCodeField;

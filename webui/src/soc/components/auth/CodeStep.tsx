/**
 * CodeStep: the sign-in page's second step, where an account with two-factor
 * authentication enters its authenticator code (Round 17).
 *
 * The sign-in page loads this module as its own chunk while **Sign in** shows busy, so
 * the step paints whole and the first paint carries none of it. The page keeps the
 * state machine (the code, the error, the request); this file draws the step:
 *
 * - the code entry (`OtpCodeInput`: one field, two joined groups of boxes, as many as the
 *   `mfa.digits` setting the sign-in reported, six by default), which checks a complete
 *   code on its own, or the recovery-code field;
 * - **Verify and continue**, for a recovery code and as a fallback;
 * - the other way in: an authenticator code cannot be sent again, so there is no
 *   "resend"; the alternative is a single-use recovery code (and back);
 * - a thin rule, the account being signed in, and **Change account**, which drops the
 *   pending sign-in and returns to the username step.
 */
import * as React from 'react';
import { ShieldCheck } from 'lucide-react';
import { LoadingGlyph } from '@/design-system/loading';
import { Button } from '@/ui/button';
import { Label } from '@/ui/label';
import { FieldError, LOGIN_ERROR_ID, LoginTextInput } from '@/soc/components/auth/loginParts';
import { OtpCodeInput } from '@/soc/components/auth/OtpCodeInput';
import { ShineButton } from '@/soc/components/auth/ShineButton';
import { otpCodeProblem, otpLength, recoveryCodeProblem } from '@/soc/components/auth/codeChecks';

/** The sentence for a code that cannot be right yet (a short code, a recovery code not
 *  in the XXXX-XXXX form), or null when it may be sent. It lives in this chunk, which is
 *  loaded whenever the code step shows, so the entry does not carry it. `digits` is the
 *  sign-in's `mfa_digits` (six when absent). */
export function codeProblem(recovery: boolean, code: string, digits?: number): string | null {
  return recovery ? recoveryCodeProblem(code) : otpCodeProblem(code, otpLength(digits));
}

export interface CodeStepProps {
  /** The account being signed in, as typed on the first step. */
  username: string;
  /** Whether the recovery-code field is showing instead of the code boxes. */
  recovery: boolean;
  onRecoveryChange: (recovery: boolean) => void;
  code: string;
  /** A typed or pasted code (digits only in the code boxes). */
  onCodeChange: (code: string) => void;
  /** A complete code, checked at once. */
  onComplete: (code: string) => void;
  /** How many digits the authenticator code has (the sign-in's `mfa_digits`; six when absent). */
  length?: number;
  onSubmit: (e: React.FormEvent) => void;
  onChangeAccount: () => void;
  error: string | null;
  busy: boolean;
  /** The field shown (the code boxes or the recovery code): the page focuses it. */
  codeRef: React.Ref<HTMLInputElement>;
  /** The step's instructions, which describe the code boxes. */
  describedBy?: string;
}

/** The quiet links of the step: 44px tall on phones, natural height from the small breakpoint. */
const STEP_LINK = 'h-auto min-h-11 p-0 text-sm font-medium text-foreground underline-offset-2 sm:min-h-0';

export function CodeStep({
  username,
  recovery,
  onRecoveryChange,
  code,
  onCodeChange,
  onComplete,
  length,
  onSubmit,
  onChangeAccount,
  error,
  busy,
  codeRef,
  describedBy,
}: CodeStepProps) {
  // Disclosure for "Where can I find my recovery codes?".
  const [showHelp, setShowHelp] = React.useState(false);

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate data-login-code-step>
      {recovery ? (
        <div className="space-y-2">
          <Label htmlFor="mfa-code">Recovery code</Label>
          {/* XXXX-XXXX; the server ignores case, spaces and the dash. */}
          <LoginTextInput
            ref={codeRef}
            id="mfa-code"
            icon={ShieldCheck}
            className="font-mono tracking-wider"
            inputMode="text"
            autoComplete="one-time-code"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="XXXX-XXXX"
            value={code}
            onChange={(e) => onCodeChange(e.target.value)}
            disabled={busy}
            aria-describedby={error ? LOGIN_ERROR_ID : undefined}
            aria-invalid={error ? true : undefined}
            /* eslint-disable-next-line jsx-a11y/no-autofocus -- the code is the only field of its step */
            autoFocus
          />
          <FieldError message={error} />
          <div className="text-xs">
            <Button
              type="button"
              variant="link"
              className="h-auto min-h-11 p-0 text-xs font-normal text-muted-foreground underline-offset-2 hover:text-foreground hover:underline sm:min-h-0"
              onClick={() => setShowHelp((v) => !v)}
              aria-expanded={showHelp}
            >
              Where can I find my recovery codes?
            </Button>
            {showHelp ? (
              <p className="mt-1.5 rounded-md bg-muted/50 p-2 leading-relaxed text-muted-foreground">
                Recovery codes were shown when you enabled two-factor authentication. Each code
                works once. If you&apos;ve used or lost them all, ask an administrator to reset
                your two-factor setup.
              </p>
            ) : null}
          </div>
        </div>
      ) : (
        <OtpCodeInput
          ref={codeRef}
          id="mfa-code"
          label="Authentication code"
          hideLabel
          value={code}
          onChange={onCodeChange}
          length={otpLength(length)}
          onComplete={onComplete}
          error={error}
          errorId={LOGIN_ERROR_ID}
          describedBy={describedBy}
          busy={busy}
          /* eslint-disable-next-line jsx-a11y/no-autofocus -- the code is the only field of its step */
          autoFocus
        />
      )}
      <ShineButton
        type="submit"
        className="h-12 w-full"
        busy={busy}
        disabled={busy}
        icon={busy ? <LoadingGlyph size="xs" /> : null}
      >
        {busy ? 'Verifying…' : 'Verify and continue'}
      </ShineButton>
      <p className="text-sm text-muted-foreground" data-login-code-alternative>
        {/* Short enough to sit on one line with its link in the slab. */}
        {recovery ? 'Have your app? ' : "Can't use your app? "}
        <Button
          type="button"
          variant="link"
          className={`${STEP_LINK} underline`}
          onClick={() => {
            setShowHelp(false);
            onRecoveryChange(!recovery);
          }}
          disabled={busy}
        >
          {recovery ? 'Use an authenticator code instead' : 'Use a recovery code instead'}
        </Button>
      </p>
      <div
        className="flex flex-wrap items-center justify-between gap-x-3 border-t border-border pt-4 text-sm"
        data-login-code-identity
      >
        <p className="min-w-0 break-words text-muted-foreground">
          Signing in as <span className="font-medium text-foreground">{username}</span>
        </p>
        <Button
          type="button"
          variant="link"
          className={`${STEP_LINK} hover:underline`}
          onClick={onChangeAccount}
          disabled={busy}
        >
          Change account
        </Button>
      </div>
    </form>
  );
}

export default CodeStep;

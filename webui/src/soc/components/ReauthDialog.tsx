/**
 * Step-up re-authentication modal (Round-2 Wave 3).
 *
 * Registers a global gate with the api client (`setReauthHandler`). When ANY API
 * call returns 401 `{code:'reauth_required'}`, the client awaits this gate: the
 * modal opens, the user re-proves their password (and optionally a TOTP / recovery
 * code), and on success the gate resolves `true` so the original request is retried
 * once. Cancelling resolves `false` (the original 401 surfaces).
 *
 * Back-compat: the gate is only registered when `active` (auth enabled). When auth
 * is off, no handler is registered, so the api client never calls it — the no-auth
 * path is untouched. A queue dedupes concurrent gated requests onto ONE prompt.
 *
 * The dialog says what the sign-in is for: the gated request's `reauthPurpose` (an
 * export, which changes nothing, says so: "Sign in again to export audit events."),
 * else that it confirms a change. The first gated request names it; requests that
 * ride along on the open prompt do not change it.
 *
 * Round 17: for an account with two-factor sign-in the server checks the code too
 * (a current authenticator code, or a single-use recovery code, under the sign-in
 * rules), so the dialog asks for it with the one-time code entry (`ReauthCode`, its own
 * chunk, loaded once the account is known to have two-factor). Without two-factor there
 * is no code field. A code that cannot be right is named and not sent; each refusal
 * (`bad_password`, `code_required`, `bad_code`, a lock) shows a fixed sentence.
 */
import * as React from 'react';
import { Lock, Eye, EyeOff } from 'lucide-react';
import { LoadingGlyph } from '@/design-system/loading';
import { api, ApiError, setReauthHandler, type ReauthGate } from '@/lib/api';
import { useOptionalAuth } from '@/soc/auth';
import { retryingLoader } from '@/soc/lazy-retry';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { Alert, AlertDescription } from '@/ui/alert';
import { IconButton } from './IconButton';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from '@/ui/dialog';

type Resolver = (ok: boolean) => void;

// The second-factor field: the one-time code entry, so its own chunk.
const loadReauthCode = retryingLoader(() => import('@/soc/components/auth/ReauthCode'));
type ReauthCodeUi = Awaited<ReturnType<typeof loadReauthCode>>;
const CODE_FIELD_FAILED_TEXT = 'The code field could not load. Reload the page to try again.';


export interface ReauthDialogProps {
  /** Register the gate only when auth is enabled (off → no-op, back-compat). */
  active: boolean;
}

export function ReauthDialog({ active }: ReauthDialogProps) {
  const [open, setOpen] = React.useState(false);
  const [password, setPassword] = React.useState('');
  const [code, setCode] = React.useState('');
  const [recovery, setRecovery] = React.useState(false);
  const [codeError, setCodeError] = React.useState<string | null>(null);
  // The account has two-factor: the session says so, or the server asked for the code
  // (a session read before two-factor was turned on). Its code has `mfa.digits` digits.
  const auth = useOptionalAuth();
  const accountMfa = Boolean(auth?.mfaEnabled);
  const digits = auth?.mfaDigits;
  const [serverAsked, setServerAsked] = React.useState(false);
  const codeNeeded = accountMfa || serverAsked;
  // The code field's chunk: undefined while loading, null if it failed to load.
  const [codeUi, setCodeUi] = React.useState<ReauthCodeUi | null>();
  const codeRef = React.useRef<HTMLInputElement>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);
  const [reveal, setReveal] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // What this sign-in is for (the first gated request's purpose); none: a change.
  const [purpose, setPurpose] = React.useState<string | undefined>();
  // Every concurrently-gated request parks its resolver here; the first one opens
  // the modal, the rest ride along and are all settled together on close.
  const waitersRef = React.useRef<Resolver[]>([]);

  const settle = React.useCallback((ok: boolean) => {
    const waiters = waitersRef.current;
    waitersRef.current = [];
    setOpen(false);
    setPassword('');
    setCode('');
    setRecovery(false);
    setCodeError(null);
    setReveal(false);
    setError(null);
    setBusy(false);
    for (const resolve of waiters) resolve(ok);
  }, []);

  // Load the code field as soon as the account is known to have two-factor, so it is
  // there when the dialog opens.
  React.useEffect(() => {
    if (!active || !codeNeeded || codeUi !== undefined) return;
    let live = true;
    loadReauthCode().then(
      (mod) => live && setCodeUi(mod),
      () => live && setCodeUi(null),
    );
    return () => {
      live = false;
    };
  }, [active, codeNeeded, codeUi]);

  React.useEffect(() => {
    if (!active) {
      setReauthHandler(null);
      return undefined;
    }
    const gate: ReauthGate = (why) =>
      new Promise<boolean>((resolve) => {
        if (!waitersRef.current.length) setPurpose(why);
        waitersRef.current.push(resolve);
        setOpen(true);
      });
    setReauthHandler(gate);
    return () => setReauthHandler(null);
  }, [active]);

  const CodeField = codeUi?.ReauthCodeField;
  const focusCode = () => window.setTimeout(() => codeRef.current?.focus(), 0);
  const askCode = (sentence: string) => {
    setCodeError(sentence);
    focusCode();
  };

  const submit = async (typed: string = code) => {
    if (!password || busy) return;
    // A code that cannot be right is named and never sent (it would count toward the
    // account's lock).
    const problem = codeNeeded && codeUi ? codeUi.codeProblem(recovery, typed, digits) : null;
    if (problem) return askCode(problem);
    setBusy(true);
    setError(null);
    setCodeError(null);
    try {
      await api.auth.reauth(password, codeNeeded ? typed.trim() || undefined : undefined);
      settle(true);
    } catch (e) {
      setBusy(false);
      const said =
        (e instanceof ApiError && (e.body as { detail?: { code?: string; reason?: string } } | undefined)?.detail) ||
        {};
      // A missing or wrong code (`code_required`, a session read before two-factor was
      // turned on; `bad_code`): the field's chunk words it, loaded first if need be.
      const ui = said.reason?.includes('code')
        ? codeUi ?? (await loadReauthCode().catch(() => null))
        : undefined;
      if (ui !== undefined) {
        setCodeUi(ui);
        setServerAsked(true);
        setCode('');
        return askCode(ui?.codeRefusalText(said.reason, digits) ?? CODE_FIELD_FAILED_TEXT);
      }
      // The account's second-factor lock: a fixed sentence, never the server's text.
      // The api client words a wrong password ("That password is not correct. Try
      // again.", reason `bad_password`); any other failure keeps the server's sentence.
      setError(
        said.code === 'mfa_locked'
          ? 'Too many wrong codes. Wait a few minutes, then try again.'
          : e instanceof ApiError && e.message
            ? e.message
            : 'Sign-in failed.',
      );
      if (said.reason === 'bad_password') window.setTimeout(() => passwordRef.current?.focus(), 0);
    }
  };

  // Closing via the overlay / escape / Cancel resolves the gate as cancelled.
  const onOpenChange = (next: boolean) => {
    if (!next) settle(false);
    else setOpen(true);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-md"
        // While a re-auth request is in flight, block Escape / overlay-click dismissal
        // (matching the disabled Cancel button): otherwise settle(false) clears the
        // parked waiters, so a request that then succeeds has nothing to retry and the
        // gated action fails despite a correct password.
        onEscapeKeyDown={(e) => {
          if (busy) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-warning/15 text-warning-text"
              aria-hidden
            >
              <Lock className="h-4 w-4" />
            </span>
            Confirm your identity
          </DialogTitle>
          <DialogDescription>{purpose || 'Sign in again to confirm this change.'}</DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4 py-1"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          noValidate
        >
          <div className="space-y-1.5">
            <Label htmlFor="reauth-pass">Password</Label>
            <div className="relative">
              <Input
                ref={passwordRef}
                id="reauth-pass"
                type={reveal ? 'text' : 'password'}
                className="pr-10"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                disabled={busy}
                /* eslint-disable-next-line jsx-a11y/no-autofocus -- deliberate focus placement on the primary field of a focused dialog/login flow; behavior-preserving */
                autoFocus
              />
              <div className="absolute inset-y-0 right-1 flex items-center">
                <IconButton
                  label={reveal ? 'Hide password' : 'Show password'}
                  tooltip={false}
                  onClick={() => setReveal((r) => !r)}
                  disabled={busy}
                >
                  {reveal ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </IconButton>
              </div>
            </div>
          </div>
          {codeNeeded && CodeField ? (
            <CodeField
              recovery={recovery}
              setRecovery={setRecovery}
              code={code}
              setCode={setCode}
              error={codeError}
              setError={setCodeError}
              onComplete={(full) => password && void submit(full)}
              busy={busy}
              codeRef={codeRef}
              length={digits}
            />
          ) : codeNeeded && codeUi === null ? (
            <p role="alert" className="text-sm text-critical-text">
              {CODE_FIELD_FAILED_TEXT}
            </p>
          ) : null}
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => settle(false)} disabled={busy}>
              Cancel
            </Button>
            <Button
              type="submit"
              className="bg-warning text-warning-foreground shadow-sm hover:bg-warning/90 active:bg-warning/85"
              disabled={busy || !password}
            >
              {busy ? <LoadingGlyph size="xs" /> : null}
              Sign in
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default ReauthDialog;

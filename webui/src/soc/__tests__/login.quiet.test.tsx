/**
 * The sign-in page's behaviour (Round 16 WP04, [login] R2 to R11 and R15), on the
 * identity canvas Round 17 restored.
 *
 *  - Where motion is not allowed (reduced motion, or a phone) nothing moves or re-renders
 *    after the first paint: the tiles hold still and no timer runs.
 *  - Continue is always there; an empty submit names the field and keeps the step.
 *  - Single sign-on buttons carry their name as visible text and stack full width.
 *  - A field error renders inline, under its field, announced and linked to it.
 *  - "Welcome back" greets only an account this device remembers.
 *  - The six-digit code entry (one field) submits on its own, once.
 *  - A refused recovery code, forced change or setup returns focus to its field (the
 *    field was disabled while the request ran, so the page had taken the focus).
 *  - GET /api/branding is sent once on a cold load, and again after a sign-out or
 *    when the branding is older than 30 s.
 *  - "Forgot password?" says what to do; axe finds nothing on the page.
 */
import * as React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

expect.extend(toHaveNoViolations);

const { brandingMock, setupStatusMock, ssoMock, authorizeMock, loginMock, verifyMock, postMock, changeMock } =
  vi.hoisted(() => ({
    brandingMock: vi.fn(),
    setupStatusMock: vi.fn(),
    ssoMock: vi.fn(),
    authorizeMock: vi.fn(),
    loginMock: vi.fn(),
    verifyMock: vi.fn(),
    postMock: vi.fn(),
    changeMock: vi.fn(),
  }));

vi.mock('@/lib/api', () => {
  const ok = (value: unknown) => vi.fn().mockResolvedValue(value);
  class ApiError extends Error {
    status: number;
    constructor(status = 0, message = '') {
      super(message);
      this.name = 'ApiError';
      this.status = status;
    }
  }
  return {
    ApiError,
    setUnauthorizedHandler: vi.fn(),
    api: {
      getBranding: () => brandingMock(),
      get: ok({}),
      post: (path: string, body: unknown) => postMock(path, body),
      put: ok({}),
      del: ok({}),
      setup: { status: () => setupStatusMock() },
      auth: {
        login: (u: string, p: string) => loginMock(u, p),
        changePassword: (current: string, next: string) => changeMock(current, next),
        mfa: {
          setup: ok({}),
          confirm: ok({}),
          verify: (t: string, c: string) => verifyMock(t, c),
          disable: ok({}),
        },
        sso: { providers: () => ssoMock(), authorize: (id: string, o?: unknown) => authorizeMock(id, o) },
      },
    },
  };
});

import { ThemeProvider, BRANDING_FRESH_MS } from '../theme';
import { TooltipProvider } from '@/ui/tooltip';
import Login, { MFA_PENDING_SPENT_TEXT } from '../pages/Login';
import { ApiError as MockApiError } from '@/lib/api';
import { loadSignInChunks } from './login-chunks';

const BRANDING = { org_name: 'Acme SOC', product_name: 'Triage', login_subtitle: '' };

function renderLogin(onAuthenticated = vi.fn(), onRender?: React.ProfilerOnRenderCallback) {
  const page = <Login onAuthenticated={onAuthenticated} />;
  return render(
    <ThemeProvider>
      <TooltipProvider>
        {onRender ? (
          <React.Profiler id="login" onRender={onRender}>
            {page}
          </React.Profiler>
        ) : (
          page
        )}
      </TooltipProvider>
    </ThemeProvider>,
  );
}

async function toPasswordStep(name = 'alice') {
  fireEvent.change(await screen.findByLabelText('Username'), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  return screen.findByLabelText('Password');
}

async function toMfaStep() {
  loginMock.mockResolvedValue({ requires_mfa: true, pending_token: 'pend-1' });
  const pw = await toPasswordStep();
  fireEvent.change(pw, { target: { value: 'pw' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  return (await screen.findByLabelText('Authentication code')) as HTMLInputElement;
}

/** Type a code one digit at a time, as a keyboard does. */
function typeCode(field: HTMLInputElement, code: string) {
  for (let i = 1; i <= code.length; i += 1) fireEvent.change(field, { target: { value: code.slice(0, i) } });
}

// I43: the sign-in page's first paint waits for its tiles and Remember me chunks (see
// login-chunks.ts), and the code step is a chunk too, which a sign-in starts loading and the
// R10 cases wait for (NP-FLAKE-V1-R2). Load them once before the file, so a case's one second
// wait for the form or the code field never covers their first, cold load.
beforeAll(async () => {
  await Promise.all([loadSignInChunks(), import('@/soc/components/auth/CodeStep')]);
});

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
  document.documentElement.classList.remove('dark');
  brandingMock.mockReset().mockResolvedValue({ ...BRANDING });
  setupStatusMock.mockReset().mockResolvedValue({ setup_complete: true, seeded_default: false });
  ssoMock.mockReset().mockResolvedValue({ providers: [] });
  authorizeMock.mockReset().mockResolvedValue({ auth_url: 'https://idp/' });
  loginMock.mockReset();
  verifyMock.mockReset();
  postMock.mockReset().mockResolvedValue({});
  changeMock.mockReset().mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Login: nothing moves where motion is not allowed (R2)', () => {
  it('schedules no timer and renders nothing more over 60 seconds', async () => {
    // A fake clock from before the first render, so any timer the page arms (the ambient
    // tiles re-arm theirs while motion is allowed) is one this test controls. jsdom's
    // media queries match nothing, which is a phone or reduced motion: the tiles hold.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let commits = 0;
    const { container } = renderLogin(vi.fn(), () => {
      commits += 1;
    });
    await screen.findByLabelText('Username');
    // Let the settled probes finish committing.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    const settled = commits;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(commits).toBe(settled);
    expect(vi.getTimerCount()).toBe(0);
    // The backdrop is there, still: every tile hidden and none moving.
    const tiles = container.querySelectorAll<HTMLElement>('[data-login-ambient-tile]');
    expect(tiles).toHaveLength(4);
    for (const tile of tiles) {
      expect(tile.dataset.loginAmbientVisible).toBe('false');
      expect(tile.dataset.loginAmbientMoving).toBe('false');
    }
  });
});

describe('Login: the identity step (R5, R8, R9)', () => {
  it('names an empty username on submit, focuses it, and stays on the step', async () => {
    renderLogin();
    const username = await screen.findByLabelText('Username');
    // Enter on the empty field submits the form.
    fireEvent.submit(username.closest('form')!);
    const message = await screen.findByText('Enter your username.');
    expect(message.closest('[role="alert"]')).toHaveAttribute('id', 'login-error');
    expect(username).toHaveFocus();
    expect(username).toHaveAttribute('aria-invalid', 'true');
    expect(username).toHaveAttribute('aria-describedby', 'login-error');
    expect(screen.queryByLabelText('Password')).toBeNull();
    // The error sits in the field's own group, under the field, not at the top.
    expect(username.closest('.space-y-2')).toContainElement(message);
    // Typing clears it.
    fireEvent.change(username, { target: { value: 'a' } });
    expect(screen.queryByText('Enter your username.')).toBeNull();
    expect(username).not.toHaveAttribute('aria-invalid');
  });

  it('renders a failed sign-in under the password field, not in a top banner', async () => {
    // The detail POST /api/auth/login really sends for a wrong password.
    loginMock.mockRejectedValue(new MockApiError(401, 'invalid credentials'));
    renderLogin();
    const pw = await toPasswordStep();
    fireEvent.change(pw, { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const message = await screen.findByText('The username or password is not correct.');
    expect(screen.queryByText('invalid credentials')).toBeNull();
    expect(pw.closest('.space-y-2')).toContainElement(message);
    expect(message.closest('[role="alert"]')).toHaveClass('login-field-error', 'text-critical-text');
    expect(document.querySelector('[data-login-page-error]')).toBeNull();
  });

  it('greets only a remembered account with "Welcome back"', async () => {
    window.localStorage.setItem('soc.login.rememberedUsername', 'alice');
    renderLogin();
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome back' })).toBeInTheDocument();
    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    // Forgetting the device starts over and names the organization instead.
    fireEvent.click(screen.getByRole('button', { name: 'Use a different account' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in to Acme SOC' })).toBeInTheDocument();
    expect(screen.getByLabelText('Username')).toHaveValue('');
  });

  it('says what to do about a forgotten password (R15)', async () => {
    renderLogin();
    await toPasswordStep();
    const forgot = screen.getByRole('button', { name: 'Forgot password?' });
    expect(forgot).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(forgot);
    expect(forgot).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Ask an administrator to reset it. There is no self-service reset.')).toBeInTheDocument();
  });
});

describe('Login: single sign-on buttons (R6)', () => {
  it('stacks every provider full width with its name as visible text', async () => {
    ssoMock.mockResolvedValue({
      providers: [
        { id: 'g', type: 'google', display_name: 'Google' },
        { id: 'm', type: 'microsoft', display_name: '' },
        { id: 'okta', type: 'oidc', display_name: 'Contoso Okta' },
      ],
    });
    renderLogin();
    const group = await screen.findByRole('group', { name: 'Single sign-on' });
    const buttons = within(group).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Sign in with Google',
      'Sign in with Microsoft',
      'Sign in with Contoso Okta',
    ]);
    // At least 48px: a long provider name wraps onto a taller button (FXC).
    for (const button of buttons) expect(button).toHaveClass('w-full', 'min-h-12');
    // The divider reads "or" and sits above the providers.
    expect(screen.getByText('or')).toBeInTheDocument();
  });
});

describe('Login: the code entry submits on its own, once (R10)', () => {
  it('is one labelled field drawn as two groups of three boxes', async () => {
    renderLogin();
    const field = await toMfaStep();
    expect(screen.getByRole('heading', { level: 1, name: 'Enter your code' })).toBeInTheDocument();
    expect(field).toHaveAttribute('autocomplete', 'one-time-code');
    expect(field).toHaveAttribute('inputmode', 'numeric');
    expect(field).toHaveAttribute('pattern', '[0-9]*');
    expect(field).toHaveAttribute('maxlength', '6');
    // The step's instructions describe the field.
    expect(field.getAttribute('aria-describedby')).toContain('login-mode-description');
    const entry = field.closest('[data-otp-code-input]') as HTMLElement;
    expect(entry.querySelectorAll('[data-otp-box]')).toHaveLength(6);
    expect(entry.querySelectorAll('[data-otp-separator]')).toHaveLength(1);
    // The boxes are decoration: one field is all a screen reader meets.
    expect(entry.querySelector('[data-otp-boxes]')).toHaveAttribute('aria-hidden');
    expect(entry.querySelectorAll('input')).toHaveLength(1);
  });

  it('verifies exactly once when the sixth digit is typed', async () => {
    let finish: (value: unknown) => void = () => {};
    verifyMock.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const onAuthenticated = vi.fn();
    renderLogin(onAuthenticated);
    const field = await toMfaStep();
    typeCode(field, '123456');
    await waitFor(() => expect(verifyMock).toHaveBeenCalledTimes(1));
    expect(verifyMock).toHaveBeenCalledWith('pend-1', '123456');
    // The fallback button is busy, and pressing it again sends nothing.
    fireEvent.click(screen.getByRole('button', { name: /Verifying/ }));
    expect(verifyMock).toHaveBeenCalledTimes(1);
    await act(async () => finish({ user: {} }));
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
  });

  it('verifies exactly once for a pasted code, spaces and all', async () => {
    verifyMock.mockReturnValue(new Promise(() => undefined));
    renderLogin();
    const field = await toMfaStep();
    fireEvent.paste(field, { clipboardData: { getData: () => '654 321' } });
    await waitFor(() => expect(verifyMock).toHaveBeenCalledTimes(1));
    expect(verifyMock).toHaveBeenCalledWith('pend-1', '654321');
  });

  it('clears the code and keeps the focus in the field after a wrong code', async () => {
    verifyMock.mockRejectedValue(new MockApiError(401, 'invalid code'));
    renderLogin();
    const field = await toMfaStep();
    act(() => field.focus());
    typeCode(field, '111111');
    const message = await screen.findByText('That code is not correct. Try again.');
    expect(message.closest('[role="alert"]')).toHaveAttribute('id', 'login-error');
    expect(screen.queryByText('invalid code')).toBeNull();
    expect(field).toHaveValue('');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(field).toHaveFocus());
    expect(verifyMock).toHaveBeenCalledTimes(1);
    // A typed digit clears the error.
    fireEvent.change(field, { target: { value: '2' } });
    expect(screen.queryByText('That code is not correct. Try again.')).toBeNull();
  });

  it('goes back to the password step once the code step is spent (five wrong codes), as an expired enrollment does (WP16)', async () => {
    verifyMock
      .mockRejectedValueOnce(new MockApiError(401, 'invalid code'))
      .mockRejectedValueOnce(new MockApiError(401, 'invalid or expired pending session'));
    renderLogin();
    const field = await toMfaStep();
    // A wrong code keeps the code step, with its error.
    typeCode(field, '111111');
    expect(await screen.findByText('That code is not correct. Try again.')).toBeInTheDocument();
    // The spent pending token cannot take any code: the password step, with the reason.
    typeCode(field, '222222');
    const password = (await screen.findByLabelText('Password')) as HTMLInputElement;
    expect(screen.queryByLabelText('Authentication code')).toBeNull();
    expect(screen.queryByText('invalid or expired pending session')).toBeNull();
    expect(screen.getByText(MFA_PENDING_SPENT_TEXT)).toBeInTheDocument();
    expect(password.value).toBe('');
    await waitFor(() => expect(password).toHaveFocus());
    // Signing in again starts a fresh code step.
    verifyMock.mockReset().mockReturnValue(new Promise(() => undefined));
    fireEvent.change(password, { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByLabelText('Authentication code')).toBeInTheDocument();
  });
});

describe('Login: the code step offers a recovery code and Change account (Round 17)', () => {
  it('names the account and never offers to resend a code', async () => {
    renderLogin();
    await toMfaStep();
    const identity = document.querySelector('[data-login-code-identity]') as HTMLElement;
    expect(identity).toHaveTextContent('Signing in as alice');
    expect(identity).toHaveClass('border-t');
    expect(screen.getByText(/Open your authenticator app and enter the 6-digit code for Acme SOC\./)).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/resend|send (it|a code) again/i);
  });

  it('switches to a recovery code and back', async () => {
    renderLogin();
    await toMfaStep();
    fireEvent.click(screen.getByRole('button', { name: 'Use a recovery code instead' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Enter a recovery code' })).toBeInTheDocument();
    const recovery = screen.getByLabelText('Recovery code');
    expect(recovery).toHaveAttribute('autocomplete', 'one-time-code');
    expect(recovery).toHaveAttribute('placeholder', 'XXXX-XXXX');
    expect(screen.queryByLabelText('Authentication code')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Use an authenticator code instead' }));
    expect(await screen.findByLabelText('Authentication code')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Enter your code' })).toBeInTheDocument();
  });

  it('Change account drops the pending sign-in and returns to the username step', async () => {
    verifyMock.mockResolvedValue({ user: {} });
    renderLogin();
    const field = await toMfaStep();
    fireEvent.change(field, { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change account' }));
    const username = (await screen.findByLabelText('Username')) as HTMLInputElement;
    expect(username).toHaveValue('alice');
    await waitFor(() => expect(username).toHaveFocus());
    expect(screen.queryByLabelText('Authentication code')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in to Acme SOC' })).toBeInTheDocument();
    // The pending token went with the step: a new sign-in asks the server again, and the
    // code step that follows starts empty.
    loginMock.mockClear();
    fireEvent.change(username, { target: { value: 'bob' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const pw = await screen.findByLabelText('Password');
    fireEvent.change(pw, { target: { value: 'pw2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const fresh = (await screen.findByLabelText('Authentication code')) as HTMLInputElement;
    expect(loginMock).toHaveBeenCalledWith('bob', 'pw2');
    expect(fresh).toHaveValue('');
    expect(verifyMock).not.toHaveBeenCalled();
    expect(document.querySelector('[data-login-code-identity]')).toHaveTextContent('Signing in as bob');
  });
});

describe('Login: a refused code or password keeps the keyboard in place', () => {
  it('returns focus to the recovery field, marked invalid and described by the error', async () => {
    let reject: (reason: unknown) => void = () => {};
    verifyMock.mockReturnValue(new Promise((_resolve, fail) => (reject = fail)));
    renderLogin();
    await toMfaStep();
    fireEvent.click(screen.getByRole('button', { name: 'Use a recovery code instead' }));
    const field = (await screen.findByLabelText('Recovery code')) as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'AAAA-BBBB' } });
    field.focus();
    fireEvent.submit(field.closest('form')!);
    // The field is disabled while the code is checked, and a browser then moves focus
    // off it. jsdom keeps it there, so move it away as a browser would.
    await waitFor(() => expect(field).toBeDisabled());
    screen.getByRole('button', { name: 'Use system theme' }).focus();
    expect(field).not.toHaveFocus();
    await act(async () => reject(new MockApiError(401, 'invalid code')));
    expect(await screen.findByText('That code is not correct. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toHaveValue('');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAttribute('aria-describedby', 'login-error');
    expect(verifyMock).toHaveBeenCalledWith('pend-1', 'AAAA-BBBB');
  });

  it('returns focus to the new password after a refused forced change', async () => {
    loginMock.mockResolvedValue({ user: { username: 'alice', must_change_password: true } });
    let reject: (reason: unknown) => void = () => {};
    changeMock.mockReturnValue(new Promise((_resolve, fail) => (reject = fail)));
    renderLogin();
    const pw = await toPasswordStep();
    fireEvent.change(pw, { target: { value: 'old-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const next = (await screen.findByLabelText('New password')) as HTMLInputElement;
    fireEvent.change(next, { target: { value: 'abcdefgh1' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'abcdefgh1' } });
    fireEvent.submit(next.closest('form')!);
    await waitFor(() => expect(next).toBeDisabled());
    screen.getByRole('button', { name: 'Use system theme' }).focus();
    await act(async () => reject(new MockApiError(400, 'The new password is too weak.')));
    // The forced change maps the server's 400 to a fixed sentence (FXC); the first-admin
    // step below still keeps the server's policy reason.
    expect(await screen.findByText('Could not change the password.')).toBeInTheDocument();
    expect(screen.queryByText('The new password is too weak.')).toBeNull();
    await waitFor(() => expect(next).toHaveFocus());
  });

  it('returns focus to the password after a refused first-admin setup', async () => {
    setupStatusMock.mockResolvedValue({ setup_complete: false, needs_user: true, seeded_default: false });
    let reject: (reason: unknown) => void = () => {};
    postMock.mockReturnValue(new Promise((_resolve, fail) => (reject = fail)));
    renderLogin();
    fireEvent.change(await screen.findByLabelText('Admin username'), { target: { value: 'chief' } });
    const pw = screen.getByLabelText('Password') as HTMLInputElement;
    fireEvent.change(pw, { target: { value: 'Long-and-unusual-42' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'Long-and-unusual-42' } });
    fireEvent.click(screen.getByRole('button', { name: /Create admin/ }));
    await waitFor(() => expect(pw).toBeDisabled());
    screen.getByRole('button', { name: 'Use system theme' }).focus();
    await act(async () => reject(new MockApiError(400, 'That password is not allowed.')));
    expect(await screen.findByText('That password is not allowed.')).toBeInTheDocument();
    await waitFor(() => expect(pw).toHaveFocus());
    expect(postMock).toHaveBeenCalledWith('setup/account', expect.objectContaining({ username: 'chief' }));
  });
});

describe('Login: a failure shows a fixed sentence, never the server text', () => {
  const NETWORK = 'Could not reach the server. Try again.';
  const TOO_MANY = 'Too many attempts. Wait a few minutes, then try again.';
  const PROXY_PAGE = '<html><head><title>502 Bad Gateway</title></head></html>';

  /** The page holds none of the raw failure texts. */
  function expectNoRawText() {
    const text = document.body.textContent ?? '';
    expect(text).not.toContain('<html');
    expect(text).not.toContain('Bad Gateway');
    expect(text).not.toContain('Cannot reach backend');
    expect(text).not.toContain('Failed to fetch');
  }

  async function signInAndFail(error: unknown) {
    loginMock.mockRejectedValue(error);
    renderLogin();
    const pw = await toPasswordStep();
    fireEvent.change(pw, { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    return pw;
  }

  it('names an unreachable server when the request never left the browser', async () => {
    const pw = await signInAndFail(new MockApiError(0, 'Cannot reach backend: Failed to fetch'));
    const message = await screen.findByText(NETWORK);
    expect(pw.closest('.space-y-2')).toContainElement(message);
    expectNoRawText();
  });

  it('names an unreachable server for a proxy error page', async () => {
    await signInAndFail(new MockApiError(502, PROXY_PAGE));
    expect(await screen.findByText(NETWORK)).toBeInTheDocument();
    expectNoRawText();
  });

  it('gives the rate limit its own fixed sentence', async () => {
    await signInAndFail(new MockApiError(429, 'rate limit exceeded'));
    expect(await screen.findByText(TOO_MANY)).toBeInTheDocument();
    expect(screen.queryByText('rate limit exceeded')).toBeNull();
  });

  it('never promises a minute while the code checks are locked', async () => {
    // A locked account answers every code with a 429 for 5 to 60 minutes (B19).
    verifyMock.mockRejectedValue(
      new MockApiError(429, 'Too many wrong codes. Wait a few minutes, then try again.'),
    );
    renderLogin();
    typeCode(await toMfaStep(), '111111');
    expect(await screen.findByText(TOO_MANY)).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/in a minute/);
  });

  it('gives an unexpected refusal one fixed sentence', async () => {
    await signInAndFail(new MockApiError(403, 'account is disabled by policy xyz'));
    expect(await screen.findByText('Sign in failed. Try again.')).toBeInTheDocument();
    expect(screen.queryByText(/policy xyz/)).toBeNull();
  });

  it('names an unreachable server when the code check cannot reach it', async () => {
    verifyMock.mockRejectedValue(new MockApiError(504, PROXY_PAGE));
    renderLogin();
    typeCode(await toMfaStep(), '111111');
    expect(await screen.findByText(NETWORK)).toBeInTheDocument();
    expectNoRawText();
  });

  it('gives a single sign-on start failure a fixed sentence', async () => {
    ssoMock.mockResolvedValue({ providers: [{ id: 'g', type: 'google', display_name: 'Google' }] });
    authorizeMock.mockRejectedValue(new MockApiError(502, PROXY_PAGE));
    renderLogin();
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with Google' }));
    expect(await screen.findByText('Single sign-on failed. Try again.')).toBeInTheDocument();
    expectNoRawText();
  });

  it('keeps a first-admin password rule but hides a proxy error page', async () => {
    setupStatusMock.mockResolvedValue({ setup_complete: false, needs_user: true, seeded_default: false });
    postMock.mockRejectedValueOnce(new MockApiError(400, 'password must not contain the organization name'));
    renderLogin();
    fireEvent.change(await screen.findByLabelText('Admin username'), { target: { value: 'chief' } });
    const pw = screen.getByLabelText('Password') as HTMLInputElement;
    fireEvent.change(pw, { target: { value: 'Long-and-unusual-42' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'Long-and-unusual-42' } });
    const create = screen.getByRole('button', { name: /Create admin/ });
    fireEvent.click(create);
    // A password policy reason is the one server text the page keeps: it says what to change.
    expect(await screen.findByText('password must not contain the organization name')).toBeInTheDocument();
    await waitFor(() => expect(create).toBeEnabled());
    postMock.mockRejectedValueOnce(new MockApiError(502, PROXY_PAGE));
    fireEvent.click(create);
    expect(await screen.findByText(NETWORK)).toBeInTheDocument();
    expectNoRawText();
  });

  it('hides a proxy error page on the forced password change', async () => {
    loginMock.mockResolvedValue({ user: { username: 'alice', must_change_password: true } });
    changeMock.mockRejectedValue(new MockApiError(502, PROXY_PAGE));
    renderLogin();
    const pw = await toPasswordStep();
    fireEvent.change(pw, { target: { value: 'old-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const next = (await screen.findByLabelText('New password')) as HTMLInputElement;
    fireEvent.change(next, { target: { value: 'abcdefgh1' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'abcdefgh1' } });
    fireEvent.submit(next.closest('form')!);
    expect(await screen.findByText(NETWORK)).toBeInTheDocument();
    expectNoRawText();
  });
});

describe('Login: one branding request on a cold load (R11)', () => {
  function SignInAndOut() {
    const [signedIn, setSignedIn] = React.useState(false);
    return (
      <ThemeProvider>
        <TooltipProvider>
          {signedIn ? (
            <button type="button" onClick={() => setSignedIn(false)}>
              Sign out
            </button>
          ) : (
            <Login onAuthenticated={() => setSignedIn(true)} />
          )}
        </TooltipProvider>
      </ThemeProvider>
    );
  }

  it('sends GET /api/branding once on a cold load and again after a sign-out', async () => {
    loginMock.mockResolvedValue({ user: {} });
    render(<SignInAndOut />);
    const pw = await toPasswordStep();
    expect(brandingMock).toHaveBeenCalledTimes(1);
    fireEvent.change(pw, { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByLabelText('Username')).toBeInTheDocument();
    expect(brandingMock).toHaveBeenCalledTimes(2);
  });

  it('fetches again when the boot fetch is older than 30 seconds', async () => {
    function Later() {
      const [show, setShow] = React.useState(false);
      return (
        <ThemeProvider>
          <TooltipProvider>
            {show ? (
              <Login onAuthenticated={vi.fn()} />
            ) : (
              <button type="button" onClick={() => setShow(true)}>
                Show sign-in
              </button>
            )}
          </TooltipProvider>
        </ThemeProvider>
      );
    }
    render(<Later />);
    await waitFor(() => expect(brandingMock).toHaveBeenCalledTimes(1));
    // Let the provider's fetch settle before the clock moves.
    await act(async () => {
      await Promise.resolve();
    });
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + BRANDING_FRESH_MS + 1_000);
    fireEvent.click(screen.getByRole('button', { name: 'Show sign-in' }));
    expect(await screen.findByLabelText('Username')).toBeInTheDocument();
    expect(brandingMock).toHaveBeenCalledTimes(2);
  });
});

describe('Login: accessibility', () => {
  it('has no axe violations on the identity and password steps', async () => {
    ssoMock.mockResolvedValue({ providers: [{ id: 'g', type: 'google', display_name: 'Google' }] });
    const { container } = renderLogin();
    await screen.findByRole('button', { name: 'Sign in with Google' });
    await act(async () => {
      expect(await axe(container)).toHaveNoViolations();
    });
    await toPasswordStep();
    await act(async () => {
      expect(await axe(container)).toHaveNoViolations();
    });
  });
});

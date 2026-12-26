/**
 * Login render test — covers all FOUR modes of the redesigned login surface.
 *
 * The mode state machine is:
 *   - signin  (default, when setup is complete)
 *   - setup   (when GET /api/setup/status reports needs_user)
 *   - mfa     (when POST /api/auth/login returns requires_mfa + pending_token)
 *   - change  (when the login user is flagged must_change_password)
 *
 * We mount <Login/> inside the Theme + Tooltip providers, mock branding, the setup
 * status, and the SSO providers, and assert each mode renders WITHOUT crashing:
 *   1. signin: identity-first Username → Continue → Password / Back / Sign in,
 *      plus the labelled SSO buttons (Continue always shown, a three-button appearance
 *      group; Round 17 restored the identity canvas, its slab and its tiles).
 *   2. setup:  the create-admin title + a password-strength meter once typing.
 *   3. mfa:    driving the password form (requires_mfa) reveals the six-digit entry.
 *   4. change: driving the password form (must_change_password) reveals the form.
 */
import * as React from 'react';
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';

// ---- Mock the typed api client BEFORE importing the component ------------- //
const loginMock = vi.fn();
const setupStatusMock = vi.fn();
const ssoProvidersMock = vi.fn();
const brandingMock = vi.fn();
// The low-level api.post — the OOBE setup client (login.api.ts) posts /setup/account
// and MfaSetupCard posts /auth/mfa/*; capture the calls per-path here.
const postMock = vi.fn();
// Mandated login-phase enrollment (Round 11): the pending-token-gated endpoints.
const enrollSetupMock = vi.fn();
const enrollConfirmMock = vi.fn();

vi.mock('@/lib/api', () => {
  class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
      this.name = 'ApiError';
    }
  }
  return {
    ApiError,
    setUnauthorizedHandler: vi.fn(),
    api: {
      getBranding: () => brandingMock(),
      get: vi.fn().mockResolvedValue({}),
      post: (path: string, body?: unknown) => postMock(path, body),
      put: vi.fn().mockResolvedValue({}),
      del: vi.fn().mockResolvedValue({}),
      setup: {
        status: () => setupStatusMock(),
      },
      auth: {
        login: (u: string, p: string) => loginMock(u, p),
        changePassword: vi.fn().mockResolvedValue({ ok: true }),
        mfa: {
          setup: vi.fn().mockResolvedValue({
            secret: 'ABC123',
            otpauth_uri: 'otpauth://totp/x',
            recovery_codes: ['aaaa-bbbb'],
          }),
          confirm: vi.fn().mockResolvedValue({ ok: true }),
          verify: vi.fn().mockResolvedValue({ user: {} }),
          disable: vi.fn().mockResolvedValue({ ok: true }),
          enrollSetup: (t: string) => enrollSetupMock(t),
          enrollConfirm: (t: string, c: string) => enrollConfirmMock(t, c),
        },
        sso: {
          providers: () => ssoProvidersMock(),
          authorize: vi.fn().mockResolvedValue({ auth_url: 'https://idp/' }),
        },
      },
    },
  };
});

const BASE_BRANDING = {
  org_name: 'Acme SOC',
  product_name: 'Triage',
  logo_data_url: '',
  favicon_data_url: '',
  accent_color: '#2563eb',
  accent_color2: '#9333ea',
  theme: '',
  login_subtitle: 'Welcome back',
  footer_text: 'UNCLASSIFIED',
  support_url: 'https://example.com/help',
  dark_mode_default: false,
};

import { ThemeProvider } from '../theme';
import { TooltipProvider } from '@/ui/tooltip';
import Login from '../pages/Login';
// The MOCKED ApiError (status, message) — for driving 401 expired-pending paths.
import { ApiError as ApiErrorFromMock } from '@/lib/api';
import { loadSignInChunks } from './login-chunks';

/** Every accessible name on the sign-in screen, the appearance buttons included. */
function loginAriaLabels(): string[] {
  return Array.from(document.body.querySelectorAll('[aria-label]')).map(
    (el) => el.getAttribute('aria-label') ?? '',
  );
}

function renderLogin() {
  return render(
    <ThemeProvider>
      <TooltipProvider>
        <Login onAuthenticated={vi.fn()} />
      </TooltipProvider>
    </ThemeProvider>,
  );
}

async function advanceSigninToPassword(username = 'alice') {
  const usernameInput = await screen.findByLabelText('Username');
  expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
  // Continue is there from the first paint (no pop-in on the first keystroke).
  expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();

  fireEvent.change(usernameInput, { target: { value: username } });
  const continueButton = screen.getByRole('button', { name: 'Continue' });
  fireEvent.click(continueButton);

  const passwordInput = await screen.findByLabelText('Password');
  expect(passwordInput).toHaveAttribute('placeholder', 'Enter your password');
  expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
  // Round 14 (LI2): Sign in keeps its primary look and stays enabled with an empty
  // password; an empty submit names the field instead (see the test below).
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument();
  return { usernameInput, passwordInput };
}

// I35: the two-factor setup's QR code is a lazy chunk. Load it once before the file, so a case's
// first render never waits on a cold chunk that finishes loading after the case has ended, outside
// act.
// I43: the sign-in page's first paint waits for its tiles and Remember me chunks (see
// login-chunks.ts), and the code step and the two-factor setup card are chunks too. Load them
// once before the file, so a case's one second wait for the form or a step never covers their
// first, cold load.
beforeAll(async () => {
  await Promise.all([
    loadSignInChunks(),
    import('@/soc/components/auth/CodeStep'),
    import('@/soc/components/MfaSetupCard'),
  ]);
});

beforeAll(async () => {
  await import('@/soc/components/QRCode');
});

describe('Login — four-mode render', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
    loginMock.mockReset();
    setupStatusMock.mockReset();
    ssoProvidersMock.mockReset();
    brandingMock.mockReset();
    postMock.mockReset();
    brandingMock.mockResolvedValue({ ...BASE_BRANDING });
    postMock.mockResolvedValue({ ok: true });
    // Default: setup complete (→ signin) and two SSO providers enabled.
    setupStatusMock.mockResolvedValue({ setup_complete: true, seeded_default: false });
    ssoProvidersMock.mockResolvedValue({
      providers: [
        { id: 'g', type: 'google', display_name: 'Google' },
        { id: 'm', type: 'microsoft', display_name: 'Microsoft' },
      ],
    });
  });

  it('renders identity first, then reveals the password step without losing the surrounding shell', async () => {
    const { container } = renderLogin();
    // The first frame asks only who is signing in. The password and final submit
    // stay out of the DOM until the operator commits an identity.
    const username = await screen.findByLabelText('Username');
    expect(username).toHaveAttribute('placeholder', 'Enter your username');
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
    // The identity canvas (Round 17 restores the Round 15 design): one opaque slab with
    // no hero, border or elevation, the drifting tiles around it, and the shine button.
    // The slab resolves to 480 x 492 from the small breakpoint up, with 48px top and side
    // padding, 96px bottom padding and a 384px control measure; it is a minimum, not a
    // fixed height, so the code and setup steps can grow, and on phones it fills the
    // screen.
    const canvas = container.querySelector('[data-login-shell="minimal"]');
    expect(canvas).toHaveClass('login-auth-canvas', 'min-h-dvh');
    const frame = container.querySelector('[data-login-frame]');
    const slab = container.querySelector('[data-login-slab]');
    expect(frame).toHaveClass('login-enter', 'w-full', 'sm:w-[30rem]');
    expect(slab).toBe(container.querySelector('[data-login-identity-pane]'));
    expect(slab).toHaveClass(
      'login-auth-slab',
      'min-h-dvh',
      'flex-col',
      'sm:min-h-[30.75rem]',
      'sm:w-[30rem]',
      'sm:px-12',
      'sm:pb-24',
      'sm:pt-12',
    );
    expect(slab).not.toHaveClass('sm:h-[30.75rem]', 'rounded', 'shadow-elev2', 'sm:border-x');
    // No nested scroller on phones: the page scrolls.
    expect(slab).not.toHaveClass('overflow-y-auto');
    expect(slab?.firstElementChild).toHaveClass('w-full', 'max-w-sm');
    const ambient = frame?.querySelector('[data-login-ambient-grid]');
    expect(ambient).toHaveAttribute('aria-hidden', 'true');
    expect(ambient).toHaveAttribute('data-login-ambient-cadence', 'mistral');
    expect(ambient).toHaveClass('pointer-events-none', 'hidden', 'sm:block');
    expect(
      Array.from(ambient?.querySelectorAll<HTMLElement>('[data-login-guide]') ?? []).map(
        (guide) => guide.dataset.loginGuide,
      ).sort(),
    ).toEqual(['bottom', 'left', 'right', 'top']);
    expect(ambient?.querySelectorAll('[data-login-ambient-tile]')).toHaveLength(4);
    // The appearance group stays the Round 16 one; the Round 15 pill is not back.
    expect(container.querySelector('.login-theme-pill')).toBeNull();
    expect(screen.queryByText('Trust path')).not.toBeInTheDocument();
    // The heading names the organization; there is one h1.
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in to Acme SOC' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(username).toHaveClass('login-auth-control', 'h-12', 'px-3.5', 'border-input');
    expect(username).toHaveClass('text-lg', 'sm:text-base');
    expect(username).toBeRequired();
    // Continue is always rendered, as the shine button at the fields' 48px.
    const continueButton = screen.getByRole('button', { name: 'Continue' });
    expect(continueButton).toHaveClass('login-shine-button', 'h-12', 'w-full');

    // The appearance group: three named buttons, the stored mode pressed.
    const group = screen.getByRole('group', { name: 'Appearance' });
    const buttons = within(group).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Use system theme',
      'Light theme',
      'Dark theme',
    ]);
    expect(screen.getByRole('button', { name: 'Use system theme' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Dark theme' }));
    expect(window.localStorage.getItem('soc.theme')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Dark theme' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Use system theme' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Light theme' }));
    expect(window.localStorage.getItem('soc.theme')).toBe('light');
    await waitFor(() => expect(document.documentElement).not.toHaveClass('dark'));
    fireEvent.click(screen.getByRole('button', { name: 'Use system theme' }));
    expect(window.localStorage.getItem('soc.theme')).toBe('system');
    expect(screen.getByRole('button', { name: 'Use system theme' })).toHaveAttribute('aria-pressed', 'true');

    // Labelled, full-width SSO buttons under an "or" divider; the visible text is the name.
    const googleSso = await screen.findByRole('button', { name: 'Sign in with Google' });
    const microsoftSso = screen.getByRole('button', { name: 'Sign in with Microsoft' });
    for (const sso of [googleSso, microsoftSso]) {
      // At least 48px: a long provider name wraps onto a taller button (FXC).
      expect(sso).toHaveClass('min-h-12', 'w-full');
      expect(sso).not.toHaveAttribute('aria-label');
    }
    expect(googleSso).toHaveTextContent('Sign in with Google');
    expect(screen.getByRole('group', { name: 'Single sign-on' })).toContainElement(googleSso);
    expect(screen.queryByText('Session activity is audited')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Help & support/ })).toHaveAttribute(
      'href',
      'https://example.com/help',
    );

    fireEvent.change(username, { target: { value: 'alice' } });
    fireEvent.click(continueButton);

    const password = await screen.findByLabelText('Password');
    expect(password).toHaveClass('login-auth-control', 'h-12', 'pl-3.5', 'pr-11');
    expect(password).toHaveClass('text-lg', 'sm:text-base');
    expect(password).toBeRequired();
    // The incoming step plays the forward transition; the heading keeps its place.
    expect(container.querySelector('[data-login-step="signin:password"]')).toHaveClass('login-step-forward');
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in to Acme SOC' })).toBeInTheDocument();
    // The identity row already names the account, so no description repeats it.
    expect(screen.queryByText('Enter the password for alice.')).not.toBeInTheDocument();
    expect(document.getElementById('login-mode-description')).toBeNull();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Sign in' })).toHaveClass('login-shine-button', 'h-12');
    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument();
  });

  it('names the first appearance button for the organization default theme when Branding sets one', async () => {
    // The factory default: Branding sets dark. On `system` the page follows it, as the
    // Console does, so the pressed button must say so (a light-mode browser stays dark).
    brandingMock.mockResolvedValue({ ...BASE_BRANDING, default_theme: 'dark' });
    renderLogin();
    await screen.findByLabelText('Username');
    const group = screen.getByRole('group', { name: 'Appearance' });
    const first = await within(group).findByRole('button', { name: 'Use the organization default theme' });
    expect(first).toHaveAttribute('title', 'Use the organization default theme');
    expect(first).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).queryByRole('button', { name: 'Use system theme' })).toBeNull();
    await waitFor(() => expect(document.documentElement).toHaveClass('dark'));
    // An explicit choice still wins, and the default stays one press away.
    fireEvent.click(within(group).getByRole('button', { name: 'Light theme' }));
    await waitFor(() => expect(document.documentElement).not.toHaveClass('dark'));
    expect(first).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(first);
    expect(window.localStorage.getItem('soc.theme')).toBe('system');
    await waitFor(() => expect(document.documentElement).toHaveClass('dark'));
    expect(first).toHaveAttribute('aria-pressed', 'true');
  });

  it('names the legacy dark default the same way', async () => {
    brandingMock.mockResolvedValue({ ...BASE_BRANDING, dark_mode_default: true });
    renderLogin();
    await screen.findByLabelText('Username');
    expect(
      await screen.findByRole('button', { name: 'Use the organization default theme' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it.each([
    ['system', { default_theme: 'system' }],
    ['unset', {}],
  ])('keeps "Use system theme" when the organization default is %s', async (_label, extra) => {
    brandingMock.mockResolvedValue({ ...BASE_BRANDING, ...extra });
    renderLogin();
    // The organization name arrives with the branding, so the name below is read after
    // the organization default is known, not before it.
    await screen.findByRole('heading', { level: 1, name: 'Sign in to Acme SOC' });
    const group = screen.getByRole('group', { name: 'Appearance' });
    expect(within(group).getByRole('button', { name: 'Use system theme' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(group).queryByRole('button', { name: 'Use the organization default theme' })).toBeNull();
  });

  it('returns from password to identity with the username preserved and focused', async () => {
    renderLogin();
    await advanceSigninToPassword('analyst@example.com');

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    const username = await screen.findByLabelText('Username');
    expect(username).toHaveValue('analyst@example.com');
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    await waitFor(() => expect(username).toHaveFocus());
  });

  it('renders the SETUP (create-admin) mode and the password-strength meter', async () => {
    setupStatusMock.mockResolvedValue({ needs_user: true, setup_complete: false });
    renderLogin();
    expect(await screen.findByText('Create your admin account')).toBeInTheDocument();

    // Typing a password surfaces the strength meter label without crashing.
    const pw = screen.getByLabelText('Password') as HTMLInputElement;
    fireEvent.change(pw, { target: { value: 'Str0ng!Passw0rd#2026' } });
    await waitFor(() => expect(screen.getByText('Strong')).toBeInTheDocument());
  });

  it('omits the external support action when no support URL is configured', async () => {
    brandingMock.mockResolvedValue({ ...BASE_BRANDING, support_url: '' });
    renderLogin();
    await screen.findByLabelText('Username');
    expect(screen.queryByRole('link', { name: /Help & support/ })).not.toBeInTheDocument();
  });

  it('transitions to MFA mode and renders the six-digit code entry', async () => {
    loginMock.mockResolvedValue({ requires_mfa: true, pending_token: 'pend-123' });
    renderLogin();
    const { passwordInput } = await advanceSigninToPassword('alice');

    fireEvent.change(passwordInput, { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Enter your code' })).toBeInTheDocument();
    // One field, drawn as two joined groups of three boxes.
    const field = await screen.findByLabelText('Authentication code');
    expect(field).toHaveAttribute('autocomplete', 'one-time-code');
    expect(document.querySelectorAll('[data-otp-box]')).toHaveLength(6);
    // One vocabulary with the two-factor setup cards ("Verify and sign in", "Verify and
    // turn on"): the submit says "and", never an ampersand (Round 14).
    expect(screen.getByRole('button', { name: 'Verify and continue' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Verify &/ })).toBeNull();
  });

  it('transitions to CHANGE-PASSWORD mode after a must_change login', async () => {
    loginMock.mockResolvedValue({ user: { must_change_password: true } });
    renderLogin();
    const { passwordInput } = await advanceSigninToPassword('bob');

    fireEvent.change(passwordInput, { target: { value: 'oldpw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Set a new password')).toBeInTheDocument();
    expect(screen.getByLabelText('New password')).toBeInTheDocument();
    expect(screen.getByLabelText('Confirm new password')).toBeInTheDocument();
  });

  it('shows the seeded-default credential hint when seeded_default is set', async () => {
    setupStatusMock.mockResolvedValue({ setup_complete: true, seeded_default: true });
    const { container } = renderLogin();
    await screen.findByLabelText('Username');
    await waitFor(() => expect(screen.getByText('Demo credentials')).toBeInTheDocument());
    const hint = container.querySelector('[data-login-demo-hint]');
    expect(hint).not.toHaveClass('border-y');
    expect(hint).not.toHaveAttribute('role', 'alert');
    expect(screen.getByText('Admin')).toHaveClass('font-mono');
    expect(screen.getByText('Admin@123')).toHaveClass('font-mono');
    // Round 18 (UI/UX item 20): the button says what it uses, "Use these", never a bare
    // "Use", and its accessible name starts with those words (WCAG 2.5.3 label in name).
    const use = screen.getByRole('button', { name: 'Use these demo credentials' });
    expect(use).toHaveTextContent(/^Use these$/);
    expect(use.getAttribute('aria-label')?.startsWith(use.textContent ?? '')).toBe(true);
    fireEvent.click(use);
    expect(loginMock).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Username')).not.toBeInTheDocument();
    expect(await screen.findByLabelText('Password')).toHaveValue('Admin@123');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('names an empty password on submit and focuses it, without calling the server (LI2)', async () => {
    renderLogin();
    const { passwordInput: password } = await advanceSigninToPassword('analyst');

    const signIn = screen.getByRole('button', { name: 'Sign in' });
    // Never the flat inert face: the button is enabled and not busy.
    expect(signIn).toBeEnabled();
    expect(signIn).not.toHaveAttribute('data-busy');
    fireEvent.click(signIn);

    expect(await screen.findByText('Enter your password.')).toBeInTheDocument();
    await waitFor(() => expect(password).toHaveFocus());
    expect(password).toHaveAttribute('aria-invalid', 'true');
    expect(password).toHaveAttribute('aria-describedby', 'login-error');
    expect(loginMock).not.toHaveBeenCalled();

    // Typing a password and submitting again clears the message and signs in.
    loginMock.mockResolvedValue({ user: {} });
    fireEvent.change(password, { target: { value: 'correct horse' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(loginMock).toHaveBeenCalledWith('analyst', 'correct horse'));
    expect(screen.queryByText('Enter your password.')).not.toBeInTheDocument();
  });

  it('shows no em dash in the sign-in copy or any accessible name', async () => {
    renderLogin();
    await screen.findByLabelText('Username');
    expect(document.body.textContent ?? '').not.toMatch(/[\u2013\u2014\u00a0]/);
    // The appearance buttons are checked like every other name on the screen.
    expect(loginAriaLabels()).toEqual(
      expect.arrayContaining(['Use system theme', 'Light theme', 'Dark theme']),
    );
    loginAriaLabels().forEach((label) => expect(label).not.toMatch(/[\u2013\u2014]/));
  });

  it('keeps the focus-only mode heading free of an always-on outline (forced colours)', async () => {
    renderLogin();
    const heading = await screen.findByRole('heading', { level: 1 });
    // Tailwind 3 `outline-none` is a permanent 2px transparent outline, which
    // forced-colours mode paints as a box over the subtitle. `outline-0` only sets the
    // width, so Chromium still drew its `auto` focus box when the heading took focus
    // (FXC). `[outline:none]` sets the style: no box when focused, none at rest.
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(heading.className).not.toMatch(/\boutline-none\b|\boutline-0\b/);
    expect(heading).toHaveClass('[outline:none]');
  });

  it('keeps the username and returns focus to an announced invalid password after failure', async () => {
    loginMock.mockRejectedValue(new Error('offline'));
    renderLogin();
    const { passwordInput: password } = await advanceSigninToPassword('analyst');

    fireEvent.change(password, { target: { value: 'incorrect' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Could not reach the server. Try again.')).toBeInTheDocument();
    await waitFor(() => {
      expect(password).toHaveValue('');
      expect(password).toHaveAttribute('aria-invalid', 'true');
      expect(password).toHaveAttribute('aria-describedby', 'login-error');
      expect(password).toHaveFocus();
    });
    expect(loginMock).toHaveBeenCalledWith('analyst', 'incorrect');
  });
});

// --------------------------------------------------------------------------- //
// Round-4 Wave-5: OOBE account-setup (POST /api/setup/account) — the force-set
// strong-password flow that replaces init-admin, with an optional MFA prompt.
// --------------------------------------------------------------------------- //
describe('Login — OOBE account-setup (setup/account)', () => {
  beforeEach(() => {
    loginMock.mockReset();
    setupStatusMock.mockReset();
    ssoProvidersMock.mockReset();
    brandingMock.mockReset();
    postMock.mockReset();
    brandingMock.mockResolvedValue({ ...BASE_BRANDING });
    ssoProvidersMock.mockResolvedValue({ providers: [] });
    setupStatusMock.mockResolvedValue({ needs_user: true, setup_complete: false });
    loginMock.mockResolvedValue({ user: {} });
  });

  async function fillSetup(pw: string, confirmPw = pw) {
    await screen.findByText('Create your admin account');
    fireEvent.change(screen.getByLabelText('Admin username'), { target: { value: 'alice' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: pw } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: confirmPw } });
  }

  it('shows no em dash in the setup copy or any accessible name, before and after a policy message', async () => {
    renderLogin();
    await screen.findByText('Create your admin account');
    const noEmDash = () => {
      expect(document.body.textContent ?? '').not.toContain('\u2014');
      loginAriaLabels().forEach((label) => expect(label).not.toContain('\u2014'));
    };
    expect(
      screen.getByText('No accounts exist yet. Create the first administrator to get started. Choose a strong, unique password.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Use at least 12 characters, not your username or a common password.')).toBeInTheDocument();
    noEmDash();
    await fillSetup('admin12345678');
    expect(screen.getByText('That password is too common. Choose a less predictable one.')).toBeInTheDocument();
    noEmDash();
  });

  it('keeps the create button DISABLED for a weak/short password (client policy gate)', async () => {
    renderLogin();
    await fillSetup('short'); // < 12 chars
    const btn = screen.getByRole('button', { name: /Create admin & sign in/i });
    expect(btn).toBeDisabled();
    // The inline policy hint surfaces the reason.
    expect(screen.getByText(/at least 12 characters/i)).toBeInTheDocument();
  });

  it('rejects a common password even when long enough', async () => {
    renderLogin();
    await fillSetup('admin12345678'); // long but on the common blocklist
    expect(screen.getByRole('button', { name: /Create admin & sign in/i })).toBeDisabled();
    expect(screen.getByText(/too common/i)).toBeInTheDocument();
  });

  it('POSTs /setup/account (NOT init-admin), then signs in, on a strong password', async () => {
    postMock.mockResolvedValue({ ok: true, username: 'alice', role: 'super_admin', mfa_prompt: false });
    const onAuth = vi.fn();
    render(
      <ThemeProvider>
        <TooltipProvider>
          <Login onAuthenticated={onAuth} />
        </TooltipProvider>
      </ThemeProvider>,
    );
    await fillSetup('C0rrectHorseBattery!');
    fireEvent.click(screen.getByRole('button', { name: /Create admin & sign in/i }));
    await waitFor(() => expect(postMock).toHaveBeenCalled());
    // It hits the NEW writer, not the legacy init-admin path.
    expect(postMock).toHaveBeenCalledWith('setup/account', expect.objectContaining({ username: 'alice' }));
    await waitFor(() => expect(loginMock).toHaveBeenCalledWith('alice', 'C0rrectHorseBattery!'));
    await waitFor(() => expect(onAuth).toHaveBeenCalled());
  });

  it('offers the OPTIONAL MFA-enroll step when the server prompts, and lets you skip', async () => {
    postMock.mockResolvedValue({ ok: true, username: 'alice', role: 'super_admin', mfa_prompt: true });
    const onAuth = vi.fn();
    render(
      <ThemeProvider>
        <TooltipProvider>
          <Login onAuthenticated={onAuth} />
        </TooltipProvider>
      </ThemeProvider>,
    );
    await fillSetup('C0rrectHorseBattery!');
    fireEvent.click(screen.getByRole('button', { name: /Create admin & sign in/i }));

    // The prompted-optional two-factor step appears (NOT yet authenticated).
    expect(await screen.findByText('Secure your account')).toBeInTheDocument();
    expect(onAuth).not.toHaveBeenCalled();
    // Skipping continues into the console.
    fireEvent.click(screen.getByRole('button', { name: /Skip for now/i }));
    await waitFor(() => expect(onAuth).toHaveBeenCalled());
  });
});

// --------------------------------------------------------------------------- //
// Round-4 Wave-5: login white-label — bounded plain-text copy plus legacy layout
// compatibility. Stored layout values all converge on the same minimal shell.
// --------------------------------------------------------------------------- //
describe('Login — white-label copy + layouts', () => {
  beforeEach(() => {
    loginMock.mockReset();
    setupStatusMock.mockReset();
    ssoProvidersMock.mockReset();
    brandingMock.mockReset();
    postMock.mockReset();
    ssoProvidersMock.mockResolvedValue({ providers: [] });
    setupStatusMock.mockResolvedValue({ setup_complete: true, seeded_default: false });
  });

  it('renders operator-set headline / body / chips as PLAIN text', async () => {
    brandingMock.mockResolvedValue({
      ...BASE_BRANDING,
      login_headline: 'Welcome to Contoso SOC',
      login_body: 'Investigate faster.',
      login_chips: ['Fast', 'Audited'],
      login_layout: 'split',
      login_illustration: 'radar',
    });
    renderLogin();
    await screen.findByLabelText('Username');
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome to Contoso SOC' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.queryByRole('heading', { level: 1, name: 'Sign in to Acme SOC' })).not.toBeInTheDocument();
    expect(screen.getByText('Investigate faster.')).toBeInTheDocument();
    expect(screen.getByText('Fast')).toBeInTheDocument();
    expect(screen.getByText('Audited')).toBeInTheDocument();
  });

  it('does NOT inject markup — angle-bracketed copy renders as literal text', async () => {
    brandingMock.mockResolvedValue({
      ...BASE_BRANDING,
      login_headline: '<img src=x onerror=alert(1)>',
    });
    const { container } = renderLogin();
    await screen.findByLabelText('Username');
    // The string renders as a text node; no <img> element is created from the copy.
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(container.querySelector('img[src="x"]')).toBeNull();
  });

  it.each(['split', 'centered', 'full'] as const)(
    'renders the %s layout without crashing (form is reachable)',
    async (layout) => {
      brandingMock.mockResolvedValue({ ...BASE_BRANDING, login_layout: layout });
      const { container } = renderLogin();
      // The sign-in form is reachable in every layout (wait for the async branding
      // fetch to settle, then assert against this render's own container).
      const username = await screen.findByLabelText('Username');
      const shell = container.querySelector(`[data-login-layout="${layout}"]`);
      expect(shell).toHaveAttribute('data-login-shell', 'minimal');
      expect(container.querySelector('#login-username')).not.toBeNull();
      expect(container.querySelector('#login-password')).toBeNull();

      fireEvent.change(username, { target: { value: 'analyst' } });
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
      expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    },
  );
});

// --------------------------------------------------------------------------- //
// Round 11: MANDATED MFA enrollment DURING login. When the login response carries
// `mfa_enrollment_required` (required-but-unenrolled), the user completes TOTP
// enrollment inside the login itself — pending-token-gated enroll-setup/confirm —
// and confirm success IS the completed login. There is NO skip affordance.
// --------------------------------------------------------------------------- //
describe('Login — mandated MFA enrollment during login', () => {
  beforeEach(() => {
    loginMock.mockReset();
    setupStatusMock.mockReset();
    ssoProvidersMock.mockReset();
    brandingMock.mockReset();
    postMock.mockReset();
    enrollSetupMock.mockReset();
    enrollConfirmMock.mockReset();
    brandingMock.mockResolvedValue({ ...BASE_BRANDING });
    ssoProvidersMock.mockResolvedValue({ providers: [] });
    setupStatusMock.mockResolvedValue({ setup_complete: true, seeded_default: false });
    loginMock.mockResolvedValue({
      requires_mfa: true,
      mfa_enrollment_required: true,
      pending_token: 'pend-enroll-1',
    });
    enrollSetupMock.mockResolvedValue({
      secret: 'ENROLLSECRET234567',
      otpauth_uri: 'otpauth://totp/Acme%20SOC:alice?secret=ENROLLSECRET234567',
      recovery_codes: ['1111-2222', '3333-4444'],
    });
    enrollConfirmMock.mockResolvedValue({
      token: 't',
      user: { username: 'alice', role: 'analyst_tier1', must_change_password: false, mfa_enabled: true },
    });
  });

  async function driveToEnroll() {
    const { passwordInput } = await advanceSigninToPassword('alice');
    fireEvent.change(passwordInput, { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    // By role: Round 17 keeps "two-factor" on one line in its own span, so the heading's
    // text is no longer a single text node (its accessible name is unchanged).
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Set up two-factor authentication' }),
    ).toBeInTheDocument();
  }

  it('renders the auto-started setup step with recovery codes and NO skip affordance', async () => {
    const onAuth = vi.fn();
    render(
      <ThemeProvider>
        <TooltipProvider>
          <Login onAuthenticated={onAuth} />
        </TooltipProvider>
      </ThemeProvider>,
    );
    await driveToEnroll();

    // The plain explanation of WHY this step is mandatory.
    expect(
      screen.getByText(/administrator requires multi-factor authentication/i),
    ).toBeInTheDocument();
    // Entering the mode unmounts the sign-in form — focus moves to the mode
    // HEADING (tabIndex=-1 + programmatic focus) so SR/keyboard users land on
    // "Set up two-factor authentication" instead of dropping to <body>, and the
    // heading's describedby hands them the requirement explanation.
    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Set up two-factor authentication',
    });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(heading).toHaveAttribute('aria-describedby', 'login-mode-description');
    expect(document.getElementById('login-mode-description')?.textContent).toMatch(
      /administrator requires multi-factor authentication/i,
    );
    // The setup call was rerouted to the pending-token-gated enroll endpoint.
    await waitFor(() => expect(enrollSetupMock).toHaveBeenCalledWith('pend-enroll-1'));
    // QR-fallback secret + otpauth URI + recovery codes all render at the setup step.
    expect(await screen.findByText('ENROLLSECRET234567')).toBeInTheDocument();
    expect(screen.getByText(/otpauth:\/\/totp\/Acme%20SOC:alice/)).toBeInTheDocument();
    expect(screen.getByText('1111-2222')).toBeInTheDocument();
    expect(screen.getByText('3333-4444')).toBeInTheDocument();
    // NO way to skip into the console; the only exits are enrollment or sign-in.
    expect(screen.queryByRole('button', { name: /skip/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to sign in' })).toBeInTheDocument();
    expect(onAuth).not.toHaveBeenCalled();
  });

  it('confirm success is a COMPLETED login (session minted server-side)', async () => {
    const onAuth = vi.fn();
    render(
      <ThemeProvider>
        <TooltipProvider>
          <Login onAuthenticated={onAuth} />
        </TooltipProvider>
      </ThemeProvider>,
    );
    await driveToEnroll();
    await screen.findByText('ENROLLSECRET234567');

    fireEvent.change(screen.getByLabelText(/enter the 6-digit code/i), {
      target: { value: '123456' },
    });
    // Confirm success destroys the one-time recovery codes → the explicit
    // saved-codes acknowledgment gates the submit.
    fireEvent.click(screen.getByLabelText(/saved my recovery codes/i));
    fireEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));

    await waitFor(() =>
      expect(enrollConfirmMock).toHaveBeenCalledWith('pend-enroll-1', '123456'),
    );
    await waitFor(() => expect(onAuth).toHaveBeenCalled());
  });

  it('routes into the forced password change when the fresh session still must change it', async () => {
    enrollConfirmMock.mockResolvedValue({
      token: 't',
      user: { username: 'alice', role: 'analyst_tier1', must_change_password: true, mfa_enabled: true },
    });
    const onAuth = vi.fn();
    render(
      <ThemeProvider>
        <TooltipProvider>
          <Login onAuthenticated={onAuth} />
        </TooltipProvider>
      </ThemeProvider>,
    );
    await driveToEnroll();
    await screen.findByText('ENROLLSECRET234567');

    fireEvent.change(screen.getByLabelText(/enter the 6-digit code/i), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByLabelText(/saved my recovery codes/i));
    fireEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));

    expect(await screen.findByText('Set a new password')).toBeInTheDocument();
    expect(onAuth).not.toHaveBeenCalled();
  });

  it('returns to sign-in with a clear message when the pending token has expired', async () => {
    enrollSetupMock.mockRejectedValue(
      new ApiErrorFromMock(401, 'invalid or expired pending session'),
    );
    renderLogin();
    const { passwordInput } = await advanceSigninToPassword('alice');
    fireEvent.change(passwordInput, { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    // The expired pending is handled gracefully: a plain explanation + the password
    // step again (identity preserved) — never a dead-end or a silent failure.
    expect(await screen.findByText(/setup session expired/i)).toBeInTheDocument();
    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(enrollSetupMock).toHaveBeenCalledWith('pend-enroll-1');
  });
});

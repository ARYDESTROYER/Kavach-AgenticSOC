/**
 * Sign-in polish (Round 16 acceptance fixes, package FXC).
 *
 *  - The slab's top is anchored (Round 17: where a centred 492px slab would sit), so a
 *    step change or an error grows it downward and never moves the field being retyped.
 *  - The mandated two-factor heading takes focus with no browser focus box.
 *  - A wide organization logo keeps its 56px height.
 *  - The forced change trims like the server and never shows the server's own text.
 *  - Verify and Set password stay enabled and explain an empty submit under the field.
 *  - Phone targets are 44px tall; the Back and Use text ends on the column edge.
 *  - One 16px rhythm between rows in every step.
 *  - An unnamed Google provider reads "Sign in with Google", and a long name wraps.
 *
 * Round 17 restored the Round 15 slab and its 48px fields and buttons, so the heights
 * and the logo size below follow it; every behaviour above is unchanged.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { brandingMock, setupStatusMock, ssoMock, loginMock, verifyMock, changeMock, enrollSetupMock, enrollConfirmMock } =
  vi.hoisted(() => ({
    brandingMock: vi.fn(),
    setupStatusMock: vi.fn(),
    ssoMock: vi.fn(),
    loginMock: vi.fn(),
    verifyMock: vi.fn(),
    changeMock: vi.fn(),
    enrollSetupMock: vi.fn(),
    enrollConfirmMock: vi.fn(),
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
      post: ok({}),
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
          enrollSetup: (t: string) => enrollSetupMock(t),
          enrollConfirm: (t: string, c: string) => enrollConfirmMock(t, c),
        },
        sso: { providers: () => ssoMock(), authorize: ok({ auth_url: 'https://idp/' }) },
      },
    },
  };
});

import { ThemeProvider } from '../theme';
import { TooltipProvider } from '@/ui/tooltip';
import Login from '../pages/Login';
import { ApiError as MockApiError } from '@/lib/api';
import { loadSignInChunks } from './login-chunks';

const BRANDING = { org_name: 'Acme SOC', product_name: 'Triage', login_subtitle: '' };

function renderLogin() {
  return render(
    <ThemeProvider>
      <TooltipProvider>
        <Login onAuthenticated={vi.fn()} />
      </TooltipProvider>
    </ThemeProvider>,
  );
}

async function toPasswordStep(name = 'alice') {
  fireEvent.change(await screen.findByLabelText('Username'), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  return screen.findByLabelText('Password');
}

async function signIn() {
  const pw = await toPasswordStep();
  fireEvent.change(pw, { target: { value: 'pw' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

async function toChangeStep() {
  loginMock.mockResolvedValue({ user: { username: 'alice', must_change_password: true } });
  await signIn();
  return (await screen.findByLabelText('New password')) as HTMLInputElement;
}

async function toMfaStep() {
  loginMock.mockResolvedValue({ requires_mfa: true, pending_token: 'pend-1' });
  await signIn();
  return (await screen.findByLabelText('Authentication code')) as HTMLInputElement;
}

const ENROLLMENT = {
  secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
  otpauth_uri: 'otpauth://totp/Acme:alice?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Acme',
  recovery_codes: ['AAAA-1111', 'BBBB-2222'],
};

async function toEnrollStep() {
  enrollSetupMock.mockResolvedValue(ENROLLMENT);
  loginMock.mockResolvedValue({ requires_mfa: true, mfa_enrollment_required: true, pending_token: 'pend-2' });
  await signIn();
  return (await screen.findByLabelText('3. Enter the 6-digit code to finish')) as HTMLInputElement;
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

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
  document.documentElement.classList.remove('dark');
  brandingMock.mockReset().mockResolvedValue({ ...BRANDING });
  setupStatusMock.mockReset().mockResolvedValue({ setup_complete: true, seeded_default: true });
  ssoMock.mockReset().mockResolvedValue({ providers: [] });
  loginMock.mockReset();
  verifyMock.mockReset();
  changeMock.mockReset().mockResolvedValue({ ok: true });
  enrollSetupMock.mockReset();
  enrollConfirmMock.mockReset().mockResolvedValue({});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Login: the slab never jumps (desktop-column-jumps)', () => {
  it('anchors the slab top instead of centring it, at every width', async () => {
    const { container } = renderLogin();
    // The loading shell and the form share one frame: the same section and slab classes.
    const loadingSection = container.querySelector('main > section') as HTMLElement;
    const loadingSlab = container.querySelector('.login-auth-slab') as HTMLElement;
    await screen.findByLabelText('Username');
    const section = container.querySelector('main > section') as HTMLElement;
    const slab = container.querySelector('[data-login-slab]') as HTMLElement;
    expect(section.className).toBe(loadingSection.className);
    expect(slab.className).toBe(loadingSlab.className);
    // Never vertically centred (a centred slab shifts by half of every change).
    expect(section.className).not.toMatch(/\bitems-center\b|\bsm:items-center\b/);
    // From the small breakpoint up the top sits where a centred 492px slab would; on a
    // phone the form starts at max(4rem, 12dvh).
    expect(section).toHaveClass('justify-center', 'sm:pt-[max(3rem,calc(50dvh-15.375rem))]');
    expect(slab).toHaveClass('pt-[max(4rem,12dvh)]', 'sm:min-h-[30.75rem]', 'sm:pt-12');
  });
});

describe('Login: mandated two-factor setup (enroll-heading-focus-box, enroll-step-off-grammar)', () => {
  it('focuses the heading with no browser focus box, and never an always-on outline', async () => {
    renderLogin();
    await toEnrollStep();
    const heading = screen.getByRole('heading', { level: 1, name: 'Set up two-factor authentication' });
    await waitFor(() => expect(heading).toHaveFocus());
    // `outline-0` only sets the width: Chromium still draws `outline: auto` at
    // :focus-visible. `outline-none` is a permanent transparent outline that forced
    // colours paints. `[outline:none]` sets the style itself, so nothing is drawn.
    expect(heading).toHaveClass('[outline:none]');
    expect(heading.className).not.toMatch(/\boutline-0\b|\boutline-none\b/);
  });

  it('uses the sign-in field and button grammar and keeps the way back left aligned', async () => {
    renderLogin();
    const field = await toEnrollStep();
    // The six-digit entry (Round 17): one field over two joined groups of three boxes.
    expect(field).toHaveClass('otp-code-input');
    expect(field).toHaveAttribute('autocomplete', 'one-time-code');
    const entry = field.closest('[data-otp-code-input]') as HTMLElement;
    expect(entry.className).not.toMatch(/max-w-/);
    expect(entry.querySelectorAll('[data-otp-box]')).toHaveLength(6);
    const submit = screen.getByRole('button', { name: 'Verify and sign in' });
    expect(submit).toHaveClass('h-12', 'w-full');
    // The secret wraps instead of being cut off under "Enter the secret by hand".
    const secret = screen.getByText(ENROLLMENT.secret);
    expect(secret).toHaveClass('break-all');
    expect(secret).not.toHaveClass('truncate');
    // The QR code sits centred above the text, never beside it in the 400px column.
    const row = secret.closest('.flex-col') as HTMLElement;
    expect(row.className).not.toMatch(/sm:flex-row/);
    expect(row.firstElementChild).toHaveClass('self-center');
    const back = screen.getByRole('button', { name: 'Back to sign in' });
    expect(back.closest('.text-center')).toBeNull();
    expect(back).toHaveClass('min-h-11', 'sm:min-h-0');
  });

  it('shows a refused code under the code field, never above the QR code (review)', async () => {
    // The card's top alert sat above the QR code: on a phone it was off screen while
    // the code field was in view, and it pushed the field being retyped down.
    enrollConfirmMock.mockRejectedValue(new MockApiError(401, 'invalid code'));
    renderLogin();
    const field = await toEnrollStep();
    fireEvent.click(screen.getByRole('checkbox', { name: /I have saved my recovery codes/ }));
    // The code entry draws its active box on focus, a state change: inside act.
    act(() => field.focus());
    fireEvent.change(field, { target: { value: '000000' } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
    const message = await screen.findByText('That code did not work. Enter the current code from your app.');
    const region = message.closest('[role="alert"]') as HTMLElement;
    expect(region).toHaveAttribute('id', 'login-error');
    expect(region).toHaveClass('login-field-error', 'text-critical-text');
    // Under the field and above the button, in the code form.
    expect(field.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const verify = screen.getByRole('button', { name: 'Verify and sign in' });
    expect(region.compareDocumentPosition(verify) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(field.closest('form')).toContainElement(region);
    expect(screen.getAllByText('That code did not work. Enter the current code from your app.')).toHaveLength(1);
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAttribute('aria-describedby', 'login-error');
    await waitFor(() => expect(field).toHaveFocus());
  });
});

describe('Login: the organization logo (wide-logo-shrinks)', () => {
  it('keeps a wide wordmark at its 56px height instead of a 56px square', async () => {
    brandingMock.mockResolvedValue({ ...BRANDING, logo_data_url: 'data:image/png;base64,AAAA' });
    const { container } = renderLogin();
    await screen.findByLabelText('Username');
    const logo = container.querySelector('[data-login-identity-pane] img') as HTMLImageElement;
    expect(logo).toHaveClass('h-14', 'w-auto', 'max-w-48', 'object-contain', 'object-left');
    expect(logo).not.toHaveClass('w-14');
  });
});

describe('Login: forced password change (forced-change-raw-server-text, disabled-submit-inconsistent)', () => {
  it('counts the new password as the server does, without its spaces', async () => {
    renderLogin();
    const next = await toChangeStep();
    fireEvent.change(next, { target: { value: '        ' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: '        ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set password & continue' }));
    expect(await screen.findByText('New password must be at least 8 characters.')).toBeInTheDocument();
    expect(changeMock).not.toHaveBeenCalled();
  });

  it('maps the server length rule to the fixed sentence, never its lower-case text', async () => {
    changeMock.mockRejectedValue(new MockApiError(400, 'new password must be at least 8 characters'));
    renderLogin();
    const next = await toChangeStep();
    fireEvent.change(next, { target: { value: 'abcdefgh1' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'abcdefgh1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set password & continue' }));
    expect(await screen.findByText('New password must be at least 8 characters.')).toBeInTheDocument();
    expect(screen.queryByText('new password must be at least 8 characters')).toBeNull();
  });

  it('shows one fixed sentence for any other 400', async () => {
    changeMock.mockRejectedValue(new MockApiError(400, 'current password is incorrect'));
    renderLogin();
    const next = await toChangeStep();
    fireEvent.change(next, { target: { value: 'abcdefgh1' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'abcdefgh1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set password & continue' }));
    expect(await screen.findByText('Could not change the password.')).toBeInTheDocument();
    expect(screen.queryByText(/current password is incorrect/)).toBeNull();
  });

  it('keeps Set password enabled and explains an empty submit under the field', async () => {
    renderLogin();
    const next = await toChangeStep();
    const submit = screen.getByRole('button', { name: 'Set password & continue' });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    const message = await screen.findByText('Enter a new password.');
    // Under the fields, not in an alert above the form: nothing above the field moves.
    expect(message.closest('[role="alert"]')).toHaveAttribute('id', 'login-error');
    expect(next.closest('form')).toContainElement(message);
    expect(next).toHaveAttribute('aria-invalid', 'true');
    expect(next).toHaveAttribute('aria-describedby', 'login-error');
    expect(next).toHaveFocus();
    expect(changeMock).not.toHaveBeenCalled();
  });
});

describe('Login: the code step (disabled-submit-inconsistent)', () => {
  it('keeps Verify enabled and explains an empty submit under the code', async () => {
    renderLogin();
    const code = await toMfaStep();
    const verify = screen.getByRole('button', { name: 'Verify and continue' });
    expect(verify).toBeEnabled();
    fireEvent.click(verify);
    const message = await screen.findByText('Enter the 6-digit code.');
    expect(message.closest('[role="alert"]')).toHaveAttribute('id', 'login-error');
    expect(verifyMock).not.toHaveBeenCalled();
    await waitFor(() => expect(code).toHaveFocus());
    expect(code).toHaveAttribute('aria-invalid', 'true');
    expect(code.getAttribute('aria-describedby')).toContain('login-error');
  });

  it('names a recovery code on the recovery field', async () => {
    renderLogin();
    await toMfaStep();
    fireEvent.click(screen.getByRole('button', { name: 'Use a recovery code instead' }));
    const field = await screen.findByLabelText('Recovery code');
    fireEvent.click(screen.getByRole('button', { name: 'Verify and continue' }));
    expect(await screen.findByText('Enter a recovery code.')).toBeInTheDocument();
    expect(field).toHaveFocus();
    expect(verifyMock).not.toHaveBeenCalled();
  });
});

describe('Login: phone targets and edges (small-phone-targets, ghost-button-edges)', () => {
  it('gives every text link and small button a 44px phone target', async () => {
    renderLogin();
    await screen.findByLabelText('Username');
    for (const name of ['Use system theme', 'Light theme', 'Dark theme']) {
      expect(screen.getByRole('button', { name })).toHaveClass('h-11', 'w-11', 'sm:h-7', 'sm:w-7');
    }
    const use = screen.getByRole('button', { name: 'Use these demo credentials' });
    expect(use).toHaveClass('h-11', 'sm:h-8', '-mr-2');
    await toPasswordStep();
    const back = screen.getByRole('button', { name: 'Back' });
    expect(back).toHaveClass('h-11', 'sm:h-8', '-mr-2');
    expect(screen.getByRole('button', { name: 'Forgot password?' })).toHaveClass('min-h-11', 'sm:min-h-0');
    expect(screen.getByRole('button', { name: 'Show password' })).toHaveClass('h-11', 'w-11', 'sm:h-9', 'sm:w-9');
  });

  it('gives the code step links a 44px phone target', async () => {
    renderLogin();
    await toMfaStep();
    for (const name of ['Use a recovery code instead', 'Change account']) {
      expect(screen.getByRole('button', { name })).toHaveClass('min-h-11', 'sm:min-h-0');
    }
    fireEvent.click(screen.getByRole('button', { name: 'Use a recovery code instead' }));
    expect(
      await screen.findByRole('button', { name: 'Where can I find my recovery codes?' }),
    ).toHaveClass('min-h-11', 'sm:min-h-0');
  });
});

describe('Login: one rhythm (step-rhythm-off-grid)', () => {
  it('spaces the code and forced-change forms on the 16px grid', async () => {
    const { container } = renderLogin();
    await toMfaStep();
    expect(container.querySelector('form')).toHaveClass('space-y-4');
    expect(container.innerHTML).not.toMatch(/space-y-5|mb-5|mt-3\b/);
  });

  it('keeps the mandated two-factor setup on the same 16px rhythm (review)', async () => {
    // ui-standard: rows sit on one 16px rhythm in every mode. The setup step's sections
    // (the QR code, the steps, the recovery codes and the code form) used the Settings
    // card's 20px spacing.
    const { container } = renderLogin();
    await toEnrollStep();
    const step = container.querySelector('[data-login-step^="mfa-enroll-required"]') as HTMLElement;
    expect(step).not.toBeNull();
    expect(step.innerHTML).not.toMatch(/space-y-5|gap-5/);
    expect(step.querySelector('.space-y-4')).not.toBeNull();
  });

  it('puts the single sign-on Remember me row 16px under Continue', async () => {
    setupStatusMock.mockResolvedValue({
      setup_complete: true,
      seeded_default: false,
      remember_me: { enabled: true, duration_seconds: 86_400, idle_seconds: 0, insecure_blocked: false },
    });
    ssoMock.mockResolvedValue({ providers: [{ id: 'g', type: 'google', display_name: '' }] });
    const { container } = renderLogin();
    const box = await screen.findByRole('checkbox', { name: 'Remember me' });
    expect(box.closest('.mt-4')).not.toBeNull();
    expect(container.innerHTML).not.toMatch(/\bmt-3\b|mb-5/);
  });
});

describe('Login: single sign-on names (sso-label-raw-id)', () => {
  it('names an unnamed provider by its type and lets a long name wrap', async () => {
    ssoMock.mockResolvedValue({
      providers: [
        { id: 'google', type: 'google', display_name: '' },
        { id: 'entra', type: 'microsoft', display_name: '' },
        { id: 'okta', type: 'generic', display_name: 'Northwind Okta Workforce Identity Cloud' },
      ],
    });
    renderLogin();
    const group = await screen.findByRole('group', { name: 'Single sign-on' });
    expect(within(group).getByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'Sign in with Microsoft' })).toBeInTheDocument();
    const long = within(group).getByRole('button', {
      name: 'Sign in with Northwind Okta Workforce Identity Cloud',
    });
    expect(long).toHaveClass('whitespace-normal', 'min-h-12', 'h-auto');
    expect(long.querySelector('.truncate')).toBeNull();
  });
});

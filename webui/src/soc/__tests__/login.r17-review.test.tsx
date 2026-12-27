/**
 * Round 17 sign-in review fixes (R17-SIGN review).
 *
 *  - The lattice frame is exactly the slab: the section aligns its items to the start,
 *    so the frame is never stretched past the slab and the guides hug the slab.
 *  - A code step that ends in a forced password change shows "Set a new password" and
 *    does not hand off to the Console.
 *  - After Change account on a remembered device the heading is the neutral one.
 *  - Verify sends only a complete code or a well-formed recovery code; anything else is
 *    a fixed sentence and spends no attempt.
 *  - The mandated setup heading keeps "two-factor" on one line.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { brandingMock, setupStatusMock, ssoMock, loginMock, verifyMock, enrollSetupMock } = vi.hoisted(() => ({
  brandingMock: vi.fn(),
  setupStatusMock: vi.fn(),
  ssoMock: vi.fn(),
  loginMock: vi.fn(),
  verifyMock: vi.fn(),
  enrollSetupMock: vi.fn(),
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
        changePassword: ok({ ok: true }),
        mfa: {
          setup: ok({}),
          confirm: ok({}),
          verify: (t: string, c: string) => verifyMock(t, c),
          disable: ok({}),
          enrollSetup: (t: string) => enrollSetupMock(t),
          enrollConfirm: ok({}),
        },
        sso: { providers: () => ssoMock(), authorize: ok({ auth_url: 'https://idp/' }) },
      },
    },
  };
});

import { ThemeProvider } from '../theme';
import { TooltipProvider } from '@/ui/tooltip';
import Login from '../pages/Login';
import { loadSignInChunks } from './login-chunks';

function renderLogin(onAuthenticated = vi.fn()) {
  const view = render(
    <ThemeProvider>
      <TooltipProvider>
        <Login onAuthenticated={onAuthenticated} />
      </TooltipProvider>
    </ThemeProvider>,
  );
  return { ...view, onAuthenticated };
}

async function toCodeStep(name = 'alice') {
  loginMock.mockResolvedValue({ requires_mfa: true, pending_token: 'pend-1' });
  fireEvent.change(await screen.findByLabelText('Username'), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'pw' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  return (await screen.findByLabelText('Authentication code')) as HTMLInputElement;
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
  brandingMock.mockReset().mockResolvedValue({ org_name: 'Acme SOC', product_name: 'Triage' });
  setupStatusMock.mockReset().mockResolvedValue({ setup_complete: true, seeded_default: false });
  ssoMock.mockReset().mockResolvedValue({ providers: [] });
  loginMock.mockReset();
  verifyMock.mockReset();
  enrollSetupMock.mockReset().mockResolvedValue({
    secret: 'REVIEWSECRET234567',
    otpauth_uri: 'otpauth://totp/Acme:alice?secret=REVIEWSECRET234567&digits=6',
    recovery_codes: ['AAAA-1111'],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the lattice frame is exactly the slab (review item 3)', () => {
  it('aligns the frame to the start of the section, so it never stretches past the slab', async () => {
    const { container } = renderLogin();
    await screen.findByLabelText('Username');
    const section = container.querySelector('main > section') as HTMLElement;
    const frame = container.querySelector('[data-login-frame]') as HTMLElement;
    // A row flex container stretches its items to its own height by default; the frame
    // holds the guides, so it must be as tall as the slab it wraps and no taller.
    expect(section).toHaveClass('flex', 'items-start');
    expect(frame.className).not.toMatch(/\bself-stretch\b|\bh-full\b|\bmin-h-/);
    expect(frame.querySelector(':scope > [data-login-slab]')).not.toBeNull();
  });
});

describe('the code step can end in a forced password change (review item 5)', () => {
  it('shows "Set a new password" and does not hand off', async () => {
    verifyMock.mockResolvedValue({ user: { username: 'alice', must_change_password: true } });
    const { onAuthenticated } = renderLogin();
    const field = await toCodeStep();
    fireEvent.change(field, { target: { value: '123456' } });
    expect(await screen.findByRole('heading', { level: 1, name: 'Set a new password' })).toBeInTheDocument();
    expect(screen.getByLabelText('New password')).toBeInTheDocument();
    expect(verifyMock).toHaveBeenCalledWith('pend-1', '123456');
    expect(onAuthenticated).not.toHaveBeenCalled();
  });
});

describe('Change account on a remembered device (review item 10)', () => {
  it('uses the neutral heading, not "Welcome back"', async () => {
    window.localStorage.setItem('soc.login.rememberedUsername', 'alice');
    loginMock.mockResolvedValue({ requires_mfa: true, pending_token: 'pend-1' });
    renderLogin();
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome back' })).toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByLabelText('Authentication code');
    fireEvent.click(screen.getByRole('button', { name: 'Change account' }));
    expect(await screen.findByLabelText('Username')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in to Acme SOC' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Welcome back' })).toBeNull();
  });
});

describe('Verify sends only a complete code (review item 12)', () => {
  it('names an incomplete code and spends no attempt', async () => {
    renderLogin();
    const field = await toCodeStep();
    fireEvent.change(field, { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify and continue' }));
    expect(await screen.findByText('Enter the 6-digit code.')).toBeInTheDocument();
    expect(verifyMock).not.toHaveBeenCalled();
    await waitFor(() => expect(field).toHaveFocus());
  });

  it('names a recovery code that is not in the XXXX-XXXX form and spends no attempt', async () => {
    renderLogin();
    await toCodeStep();
    fireEvent.click(screen.getByRole('button', { name: 'Use a recovery code instead' }));
    const recovery = await screen.findByLabelText('Recovery code');
    fireEvent.change(recovery, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify and continue' }));
    expect(await screen.findByText('Enter a recovery code in the form XXXX-XXXX.')).toBeInTheDocument();
    expect(verifyMock).not.toHaveBeenCalled();
    // A well-formed one (any case, with or without the dash) is sent as typed.
    verifyMock.mockReturnValue(new Promise(() => undefined));
    fireEvent.change(recovery, { target: { value: 'aaaa 1111' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify and continue' }));
    await waitFor(() => expect(verifyMock).toHaveBeenCalledWith('pend-1', 'aaaa 1111'));
  });
});

describe('the mandated setup heading (review item 16)', () => {
  it('keeps "two-factor" on one line', async () => {
    loginMock.mockResolvedValue({ requires_mfa: true, mfa_enrollment_required: true, pending_token: 'pend-2' });
    renderLogin();
    fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'alice' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const heading = await screen.findByRole('heading', { level: 1, name: 'Set up two-factor authentication' });
    const nowrap = heading.querySelector('.whitespace-nowrap');
    expect(nowrap).not.toBeNull();
    expect(nowrap).toHaveTextContent('two-factor');
  });
});

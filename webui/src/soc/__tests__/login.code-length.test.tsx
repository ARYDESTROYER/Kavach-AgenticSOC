/**
 * Review finding F3 (Round 17): the configured code length reaches the code entries.
 *
 * `mfa.digits` may be 6, 7 or 8, and the server checks a code of that length at sign-in
 * and at a fresh sign-in. The sign-in's challenge carries `mfa_digits` and the signed-in
 * `/auth/me` user carries it too, so:
 *
 *  - the Enter your code step draws that many boxes, sends a complete code of that length
 *    once, and names a shorter one without spending an attempt;
 *  - the fresh sign-in dialog does the same, and its refusal sentence names the length.
 *
 * Without `mfa_digits` (an older server) both keep six digits.
 */
import * as React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { brandingMock, setupStatusMock, ssoMock, loginMock, verifyMock, reauthMock, authState } = vi.hoisted(() => ({
  brandingMock: vi.fn(),
  setupStatusMock: vi.fn(),
  ssoMock: vi.fn(),
  loginMock: vi.fn(),
  verifyMock: vi.fn(),
  reauthMock: vi.fn(),
  authState: { mfaEnabled: true, mfaDigits: undefined as number | undefined },
}));

let capturedGate: ((purpose?: string) => Promise<boolean>) | null = null;

vi.mock('@/lib/api', () => {
  const ok = (value: unknown) => vi.fn().mockResolvedValue(value);
  class ApiError extends Error {
    status: number;
    body: unknown;
    constructor(status = 0, message = '', body?: unknown) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.body = body;
    }
  }
  return {
    ApiError,
    setUnauthorizedHandler: vi.fn(),
    setReauthHandler: (fn: ((purpose?: string) => Promise<boolean>) | null) => {
      capturedGate = fn;
    },
    api: {
      getBranding: () => brandingMock(),
      get: ok({}),
      post: ok({}),
      put: ok({}),
      del: ok({}),
      setup: { status: () => setupStatusMock() },
      auth: {
        login: (u: string, p: string) => loginMock(u, p),
        reauth: (pw: string, code?: string) => reauthMock(pw, code),
        changePassword: ok({ ok: true }),
        mfa: { setup: ok({}), confirm: ok({}), verify: (t: string, c: string) => verifyMock(t, c), disable: ok({}) },
        sso: { providers: () => ssoMock(), authorize: ok({ auth_url: 'https://idp/' }) },
      },
    },
  };
});

vi.mock('@/soc/auth', () => ({
  useOptionalAuth: () => ({ mfaEnabled: authState.mfaEnabled, mfaDigits: authState.mfaDigits }),
}));

import { ApiError } from '@/lib/api';
import { TooltipProvider } from '@/ui/tooltip';
import { ReauthDialog } from '../components/ReauthDialog';
import Login from '../pages/Login';
import { ThemeProvider } from '../theme';
import { loadSignInChunks } from './login-chunks';

// I43: the sign-in page's first paint waits for its tiles and Remember me chunks (see
// login-chunks.ts), and the code step and the fresh sign-in code entry are chunks too. Load them
// once before the file, so a case's one second wait for the form or a code field never covers
// their first, cold load.
beforeAll(async () => {
  await Promise.all([
    loadSignInChunks(),
    import('@/soc/components/auth/CodeStep'),
    import('@/soc/components/auth/ReauthCode'),
  ]);
});

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
  brandingMock.mockReset().mockResolvedValue({ org_name: 'Acme SOC', product_name: 'Triage' });
  setupStatusMock.mockReset().mockResolvedValue({ setup_complete: true, seeded_default: false });
  ssoMock.mockReset().mockResolvedValue({ providers: [] });
  loginMock.mockReset();
  verifyMock.mockReset();
  reauthMock.mockReset();
  capturedGate = null;
  authState.mfaEnabled = true;
  authState.mfaDigits = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function toCodeStep(challenge: Record<string, unknown>) {
  loginMock.mockResolvedValue({ requires_mfa: true, pending_token: 'pend-1', ...challenge });
  render(
    <ThemeProvider>
      <TooltipProvider>
        <Login onAuthenticated={vi.fn()} />
      </TooltipProvider>
    </ThemeProvider>,
  );
  fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'alice' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'pw' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  return (await screen.findByLabelText('Authentication code')) as HTMLInputElement;
}

describe.each([7, 8])('the sign-in code step with %i-digit codes', (digits) => {
  const full = '12345678'.slice(0, digits);

  it('draws and accepts a code of the configured length', async () => {
    verifyMock.mockReturnValue(new Promise(() => undefined));
    const field = await toCodeStep({ mfa_digits: digits });
    expect(field).toHaveAttribute('maxlength', String(digits));
    expect(document.querySelectorAll('[data-otp-box]')).toHaveLength(digits);
    expect(screen.getByText(new RegExp(`enter the ${digits}-digit code for`))).toBeInTheDocument();
    // Six digits are not a whole code yet: nothing is sent.
    await act(async () => {
      fireEvent.change(field, { target: { value: '123456' } });
    });
    expect(verifyMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Verify and continue' }));
    expect(await screen.findByText(`Enter the ${digits}-digit code.`)).toBeInTheDocument();
    expect(verifyMock).not.toHaveBeenCalled();
    // The last digit sends the whole code, once.
    await act(async () => {
      fireEvent.change(field, { target: { value: full } });
    });
    await waitFor(() => expect(verifyMock).toHaveBeenCalledTimes(1));
    expect(verifyMock).toHaveBeenCalledWith('pend-1', full);
  });
});

it('keeps six digits when the server does not say how many', async () => {
  const field = await toCodeStep({});
  expect(field).toHaveAttribute('maxlength', '6');
  expect(document.querySelectorAll('[data-otp-box]')).toHaveLength(6);
});

async function openReauth() {
  render(<ReauthDialog active />);
  expect(capturedGate).toBeTruthy();
  let answer!: Promise<boolean>;
  await act(async () => {
    answer = capturedGate!();
  });
  await screen.findByRole('dialog', { name: 'Confirm your identity' });
  return { answer };
}

describe.each([7, 8])('the fresh sign-in dialog with %i-digit codes', (digits) => {
  const full = '87654321'.slice(0, digits);

  it('draws, checks and sends a code of the configured length', async () => {
    authState.mfaDigits = digits;
    reauthMock.mockResolvedValue({ ok: true });
    const { answer } = await openReauth();
    const field = await screen.findByLabelText('Authentication code');
    expect(field).toHaveAttribute('maxlength', String(digits));
    expect(document.querySelectorAll('[data-otp-box]')).toHaveLength(digits);
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
    // Six digits are short: Sign in names the length and sends nothing.
    await act(async () => {
      fireEvent.change(field, { target: { value: '123456' } });
    });
    expect(reauthMock).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    });
    expect(await screen.findByText(`Enter the ${digits}-digit code.`)).toBeInTheDocument();
    expect(reauthMock).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.change(field, { target: { value: full } });
    });
    expect(reauthMock).toHaveBeenCalledTimes(1);
    expect(reauthMock).toHaveBeenCalledWith('pw', full);
    await expect(answer).resolves.toBe(true);
  });

  it('names the configured length when the server asks for the code', async () => {
    authState.mfaEnabled = false;
    authState.mfaDigits = digits;
    reauthMock.mockRejectedValueOnce(
      new ApiError(401, 'refused', { detail: { code: 'reauth_required', reason: 'code_required' } }),
    );
    void (await openReauth());
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    });
    const field = await screen.findByLabelText('Authentication code');
    expect(field).toHaveAttribute('maxlength', String(digits));
    expect(screen.getByText(`Enter the ${digits}-digit code from your authenticator app.`)).toBeInTheDocument();
  });
});

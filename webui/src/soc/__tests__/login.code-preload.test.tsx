/**
 * The code step chunk starts loading with the sign-in request (R17-SIGN review item 13),
 * not after the answer, so a two-factor account never waits for it in series.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { brandingMock, setupStatusMock, ssoMock, loginMock, codeStepLoaded } = vi.hoisted(() => ({
  brandingMock: vi.fn(),
  setupStatusMock: vi.fn(),
  ssoMock: vi.fn(),
  loginMock: vi.fn(),
  codeStepLoaded: vi.fn(),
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
        changePassword: ok({}),
        mfa: { setup: ok({}), confirm: ok({}), verify: ok({}), disable: ok({}) },
        sso: { providers: () => ssoMock(), authorize: ok({ auth_url: 'https://idp/' }) },
      },
    },
  };
});

// Records when the chunk is first imported, then hands back the real module.
vi.mock('@/soc/components/auth/CodeStep', async (importOriginal) => {
  codeStepLoaded();
  return importOriginal();
});

import { ThemeProvider } from '../theme';
import { TooltipProvider } from '@/ui/tooltip';
import Login from '../pages/Login';
import { loadSignInChunks } from './login-chunks';

// I43: the sign-in page's first paint waits for its tiles and Remember me chunks (see
// login-chunks.ts). Load them once before the file, so a case's one second wait for the form
// never covers their first, cold load. Not the code step, whose request this file times.
beforeAll(async () => {
  await loadSignInChunks();
});

beforeEach(() => {
  window.localStorage.clear();
  brandingMock.mockReset().mockResolvedValue({ org_name: 'Acme SOC', product_name: 'Triage' });
  setupStatusMock.mockReset().mockResolvedValue({ setup_complete: true, seeded_default: false });
  ssoMock.mockReset().mockResolvedValue({ providers: [] });
  loginMock.mockReset();
  codeStepLoaded.mockReset();
});

describe('Login: the code step chunk loads with the sign-in request', () => {
  it('is requested while the sign-in request is still pending', async () => {
    // The sign-in request never answers: only a load started with it can be seen.
    loginMock.mockReturnValue(new Promise(() => undefined));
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
    expect(codeStepLoaded).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(loginMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(codeStepLoaded).toHaveBeenCalledTimes(1));
  });
});

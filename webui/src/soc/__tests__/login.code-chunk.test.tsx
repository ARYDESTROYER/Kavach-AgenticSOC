/**
 * The code step and the drifting tiles are their own chunks (Round 17, entry budget).
 *
 *  - The sign-in page reaches `CodeStep` (and through it `OtpCodeInput`) and
 *    `LoginAuthBackdrop` only through `import()`, so the first paint never carries them.
 *  - A code step chunk that cannot load leaves a plain reload line in the step, never a
 *    thrown error (the sign-in page renders outside every error boundary), and the way
 *    back to sign in still works. A backdrop that cannot load leaves the page without
 *    tiles and nothing else changes.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const { brandingMock, setupStatusMock, ssoMock, loginMock, verifyMock } = vi.hoisted(() => ({
  brandingMock: vi.fn(),
  setupStatusMock: vi.fn(),
  ssoMock: vi.fn(),
  loginMock: vi.fn(),
  verifyMock: vi.fn(),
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
        mfa: { setup: ok({}), confirm: ok({}), verify: (t: string, c: string) => verifyMock(t, c), disable: ok({}) },
        sso: { providers: () => ssoMock(), authorize: ok({ auth_url: 'https://idp/' }) },
      },
    },
  };
});

// Stale hashed chunks after a redeploy: both imports reject.
vi.mock('@/soc/components/auth/CodeStep', () => {
  throw new Error('Failed to fetch dynamically imported module: /assets/CodeStep-stale.js');
});
vi.mock('@/soc/components/auth/LoginAuthBackdrop', () => {
  throw new Error('Failed to fetch dynamically imported module: /assets/LoginAuthBackdrop-stale.js');
});

import { ThemeProvider } from '../theme';
import { TooltipProvider } from '@/ui/tooltip';
import Login from '../pages/Login';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// I43: the sign-in page's first paint waits for its Remember me chunk (the tiles and the code
// step are replaced here). Load it once before the file, so a case's one second wait for the
// form never covers its first, cold load.
beforeAll(async () => {
  await import('@/soc/components/auth/RememberMeControls');
});

beforeEach(() => {
  window.localStorage.clear();
  brandingMock.mockReset().mockResolvedValue({ org_name: 'Acme SOC', product_name: 'Triage' });
  setupStatusMock.mockReset().mockResolvedValue({ setup_complete: true, seeded_default: false });
  ssoMock.mockReset().mockResolvedValue({ providers: [] });
  loginMock.mockReset().mockResolvedValue({ requires_mfa: true, pending_token: 'pend-1' });
  verifyMock.mockReset();
});

describe('Login: the code step and the backdrop are lazy chunks', () => {
  it('reaches them only through import(), never a static import', () => {
    const text = fs.readFileSync(path.join(HERE, '..', 'pages', 'Login.tsx'), 'utf8');
    for (const module of ['CodeStep', 'OtpCodeInput', 'LoginAuthBackdrop']) {
      expect(text).not.toMatch(
        new RegExp(`^import\\s+(?!type\\b)[^;]*['"]@/soc/components/auth/${module}['"]`, 'm'),
      );
    }
    expect(text).toMatch(/import\(\s*['"]@\/soc\/components\/auth\/CodeStep['"]\s*\)/);
    expect(text).toMatch(/import\(\s*['"]@\/soc\/components\/auth\/LoginAuthBackdrop['"]\s*\)/);
  });

  it('paints the form without tiles, and shows a reload line for the code step, keeping the way back', async () => {
    const { container } = render(
      <ThemeProvider>
        <TooltipProvider>
          <Login onAuthenticated={vi.fn()} />
        </TooltipProvider>
      </ThemeProvider>,
    );
    fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'alice' } });
    expect(container.querySelector('[data-login-ambient-grid]')).toBeNull();
    expect(container.querySelector('[data-login-slab]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const line = await screen.findByText('The code step could not load. Reload the page to try again.');
    expect(line).toHaveAttribute('role', 'alert');
    expect(screen.getByRole('heading', { level: 1, name: 'Enter your code' })).toBeInTheDocument();
    expect(verifyMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(await screen.findByLabelText('Username')).toBeInTheDocument();
  });
});

/**
 * The top bar's platform health popover says what it covers (Round 20, HEALTH-D33, A45).
 *
 * The pill covers the state store and the knowledge corpus only; its popover and the phone
 * Console controls sheet say so and link "Open Health for every check" to a viewer with
 * `settings:read`. Neither shows while the backend is unreachable or updating: Health could
 * not be read then either. The pill's own states and words are unchanged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

const { healthMock, settingsRead } = vi.hoisted(() => ({
  healthMock: vi.fn(),
  settingsRead: { value: true },
}));

vi.mock('@/lib/api', () => {
  const ok = (value: unknown) => vi.fn().mockResolvedValue(value);
  return {
    setUnauthorizedHandler: vi.fn(),
    setReauthHandler: vi.fn(),
    ApiError: class ApiError extends Error {
      status: number;
      body: unknown;
      constructor(status = 0, message = '', body: unknown = null) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.body = body;
      }
    },
    api: {
      get: ok({ unread: 0, items: [] }),
      post: ok({ ok: true }),
      put: ok({}),
      del: ok({}),
      auth: { me: ok({ auth_enabled: false, authenticated: false, user: null }) },
      roles: { get: ok({ roles: [], default_role: '', rbac_enabled: false, matrix: {} }) },
      getBranding: ok({
        org_name: '',
        product_name: '',
        logo_data_url: '',
        favicon_data_url: '',
        accent_color: '',
        accent_color2: '',
        theme: '',
        login_subtitle: '',
      }),
      prefs: {
        effective: ok({
          terminology: {},
          theme_mode: 'dark',
          saved_views: [],
          pinned_view_ids: [],
          tables: {},
          last_list_state: {},
          misc: {},
          org: { terminology: {}, default_theme: 'dark', default_saved_views: [], default_pinned_view_ids: [] },
        }),
        putUser: ok({}),
      },
      demo: { status: ok({ mode: 'off', active: false, run_id: null }), enable: ok({}) },
      health: healthMock,
      account: { get: ok({}) },
      search: ok({ query: '', cases: [], sources: [], nav: [] }),
    },
  };
});

vi.mock('../auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../auth')>();
  return {
    ...actual,
    useAuth: () => {
      const value = actual.useAuth();
      return {
        ...value,
        hasPermission: (resource: string, action: string) =>
          resource === 'settings' && action === 'read' ? settingsRead.value : value.hasPermission(resource, action),
      };
    },
  };
});

import { ThemeProvider } from '../theme';
import { PrefsProvider } from '../prefs';
import { AuthProvider } from '../auth';
import { DemoProvider } from '../demo';
import { RouterProvider } from '../router';
import { TooltipProvider } from '@/ui/tooltip';
import { AppShell } from '../AppShell';

const SCOPE = 'This covers the state store and knowledge corpus only.';
const LINK = 'Open Health for every check';

function renderShell() {
  return render(
    <ThemeProvider>
      <TooltipProvider>
        <AuthProvider>
          <PrefsProvider>
            <DemoProvider>
              <RouterProvider>
                <AppShell page="overview" onNavigate={vi.fn()}>
                  <div>routed content</div>
                </AppShell>
              </RouterProvider>
            </DemoProvider>
          </PrefsProvider>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>,
  );
}

function setDesktopViewport() {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    })),
  });
}

async function openPopover() {
  const pill = await screen.findByTestId('top-bar-health');
  fireEvent.click(pill);
  return screen.findByRole('dialog');
}

describe('the platform health popover names its scope (A45)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setDesktopViewport();
    settingsRead.value = true;
    healthMock.mockReset().mockResolvedValue({ es_connected: true, store_type: 'InMemoryESClient', version: 'test' });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('says what the pill covers and links Health for a reader of Settings', async () => {
    renderShell();
    await screen.findByRole('button', { name: 'Platform health: In-memory store' });
    const popover = await openPopover();
    expect(popover).toHaveTextContent(SCOPE);
    const link = screen.getByRole('link', { name: LINK });
    expect(link).toHaveAttribute('href', '#/settings?s=health');
  });

  it('keeps the sentence but offers no link without settings:read', async () => {
    settingsRead.value = false;
    renderShell();
    await screen.findByRole('button', { name: 'Platform health: In-memory store' });
    const popover = await openPopover();
    expect(popover).toHaveTextContent(SCOPE);
    expect(screen.queryByRole('link', { name: LINK })).toBeNull();
  });

  it('shows neither while the backend is unreachable', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    healthMock.mockReset().mockRejectedValue(new Error('down'));
    renderShell();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_100);
    });
    await screen.findByRole('button', { name: 'Platform health: Backend unreachable' });
    const popover = await openPopover();
    expect(popover).not.toHaveTextContent(SCOPE);
    expect(screen.queryByRole('link', { name: LINK })).toBeNull();
  });
});

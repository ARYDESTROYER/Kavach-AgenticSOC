/**
 * Settings › Health in the Settings shell (HEALTH SPEC A32, A37, HEALTH-D1, HEALTH-D16).
 *
 * - Health is the first section of Organization, gated on `settings:read`; a viewer who holds
 *   only `settings:read` sees an Organization group that holds Health alone.
 * - A deep link without the grant shows the restricted state and sends no health read.
 * - When the preferences fail to load and the health read works, `#/settings?s=health`
 *   shows the load error and the Health status panel, without the rail and without a hook
 *   error; any other section keeps the load error with an "Open Health" line.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { readMock, settingsMock, grants } = vi.hoisted(() => ({
  readMock: vi.fn(),
  settingsMock: vi.fn(),
  grants: { current: null as Set<string> | null },
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  const ok = (value: unknown) => vi.fn().mockResolvedValue(value);
  return {
    ...actual,
    api: {
      getSettings: settingsMock,
      getModels: ok({ providers: {} }),
      getSettingsSchema: ok({ sections: [] }),
    },
  };
});

vi.mock('@/lib/api-health', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-health')>();
  return { ...actual, getRuntimeHealth: readMock, getHealthSupport: vi.fn() };
});

vi.mock('@/soc/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/auth')>();
  const hasPermission = (resource: string, action: string) =>
    grants.current === null || grants.current.has(`${resource}:${action}`);
  const value = {
    hasPermission,
    authEnabled: true,
    rbacEnabled: true,
    isAuthenticated: true,
    loading: false,
    loadError: false,
    username: 'analyst',
    role: 'analyst_tier1',
    mustChangePassword: false,
    refresh: async () => null,
    logout: async () => undefined,
  };
  return { ...actual, useAuth: () => value, useOptionalAuth: () => value };
});

import { ApiError } from '@/lib/api';
import { TooltipProvider } from '@/ui/tooltip';
import { RouterProvider } from '@/soc/router';
import Settings from '../Settings';
import { SECTION_GROUPS } from '../settings/settings-sections';
import { realSample } from '@/soc/health/__tests__/fixtures';

function renderSettings(hash: string) {
  window.location.hash = hash;
  return render(
    <RouterProvider>
      <TooltipProvider>
        <Settings />
      </TooltipProvider>
    </RouterProvider>,
  );
}

const PREFS = { sources: [], setup_complete: true, polling_enabled: false } as unknown;

// I43 (NP-FLAKE-V2-1): the Health page is a lazy chunk of the section (`settings/health.tsx`),
// and it draws the verdict only once its groups, a second chunk, have loaded too. Load both once
// before the file, so a case's one second wait for the verdict never covers their first, cold
// load, which a loaded machine stretched past that second.
beforeAll(async () => {
  await Promise.all([import('@/soc/health/HealthSection'), import('@/soc/health/HealthGroups')]);
});

beforeEach(() => {
  grants.current = null;
  readMock.mockReset().mockResolvedValue(realSample());
  settingsMock.mockReset().mockResolvedValue({ prefs: PREFS, configured: {}, read_only: false });
});

afterEach(() => {
  window.location.hash = '';
});

describe('Health in the Organization group (A32)', () => {
  it('is the first section of Organization, gated on settings:read', () => {
    const org = SECTION_GROUPS.find((g) => g.id === 'organization');
    expect(org?.sections[0]).toMatchObject({ id: 'health', title: 'Health', perm: { resource: 'settings', action: 'read' } });
  });

  it('a viewer with settings:read only sees Organization with Health alone', () => {
    const can = (r: string, a: string) => r === 'settings' && a === 'read';
    const org = SECTION_GROUPS.find((g) => g.id === 'organization');
    const visible = org?.sections.filter((s) => !s.perm || can(s.perm.resource, s.perm.action)).map((s) => s.id);
    expect(visible).toEqual(['health']);
  });

  it('a deep link without settings:read shows the restricted state and reads nothing', async () => {
    grants.current = new Set(['cases:read']);
    renderSettings('#/settings?s=health');
    expect(await screen.findByTestId('settings-section-restricted')).toHaveTextContent('You do not have access to Health.');
    expect(readMock).not.toHaveBeenCalled();
  });

  it('with the grant, the section renders Health', async () => {
    renderSettings('#/settings?s=health');
    expect(await screen.findByTestId('health-verdict')).toHaveTextContent('Degraded');
    expect(screen.getByRole('heading', { level: 2, name: 'Health' })).toBeInTheDocument();
  });
});

describe('Health when the preferences fail (A37, HEALTH-D16)', () => {
  it('shows the load error and the Health status panel without the rail', async () => {
    settingsMock.mockRejectedValue(new ApiError(503, 'The state store refused the read.'));
    renderSettings('#/settings?s=health');
    expect(await screen.findByText('Could not load settings')).toBeInTheDocument();
    expect(await screen.findByTestId('health-verdict')).toHaveTextContent('Degraded');
    expect(screen.getByTestId('settings-health-without-prefs')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Settings categories' })).toBeNull();
    expect(screen.queryByTestId('settings-open-health')).toBeNull();
  });

  it('any other section keeps the error with an Open Health line that opens it', async () => {
    settingsMock.mockRejectedValue(new ApiError(503, 'The state store refused the read.'));
    renderSettings('#/settings?s=general');
    const line = await screen.findByTestId('settings-open-health');
    expect(line).toHaveTextContent('Health may show why. Open Health');
    expect(readMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('link', { name: 'Open Health' }));
    expect(await screen.findByTestId('health-verdict')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).toContain('s=health'));
  });

  it('offers no Open Health line without settings:read', async () => {
    grants.current = new Set(['cases:read']);
    settingsMock.mockRejectedValue(new ApiError(503, 'down'));
    renderSettings('#/settings?s=general');
    expect(await screen.findByText('Could not load settings')).toBeInTheDocument();
    expect(screen.queryByTestId('settings-open-health')).toBeNull();
  });
});

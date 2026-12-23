/**
 * Settings, Account, Appearance: table density and time zone (Round 19 UIF, D24). Both are
 * per-user `UserPrefs.misc` keys (absent means Default and Local), saved through the prefs
 * cascade and read back through `soc/appearance.ts`, so a choice applies at once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mocks = {
  effective: vi.fn(),
  putUser: vi.fn().mockResolvedValue({}),
  authMe: vi.fn().mockResolvedValue({ auth_enabled: false, authenticated: true, user: null }),
};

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
    setReauthHandler: vi.fn(),
    api: {
      prefs: {
        effective: () => mocks.effective(),
        getUser: vi.fn(),
        putUser: (p: unknown) => mocks.putUser(p),
        getOrg: vi.fn().mockResolvedValue({}),
        putOrg: vi.fn(),
        tables: { put: vi.fn() },
      },
      views: { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), clone: vi.fn() },
      terminology: { get: vi.fn(), put: vi.fn() },
      getBranding: vi.fn().mockResolvedValue({}),
      auth: { me: () => mocks.authMe() },
      roles: { get: vi.fn().mockResolvedValue({ matrix: {}, rbac_enabled: false }) },
    },
  };
});

import { ThemeProvider } from '../../theme';
import { AuthProvider } from '../../auth';
import { PrefsProvider } from '../../prefs';
import { CustomizationSection } from '../CustomizationSection';
import { formatTimestamp, localZoneName } from '@/lib/time';
import type { EffectivePrefs } from '@/lib/types';

const EMPTY_EFFECTIVE: EffectivePrefs = {
  terminology: {},
  theme_mode: 'system',
  saved_views: [],
  pinned_view_ids: [],
  tables: {},
  last_list_state: {},
  misc: {},
  org: { terminology: {}, default_theme: 'system', default_saved_views: [], default_pinned_view_ids: [] },
};

const root = document.documentElement;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.effective.mockResolvedValue({ ...EMPTY_EFFECTIVE });
  window.localStorage.clear();
  delete root.dataset.transparency;
  delete root.dataset.viewerZone;
});
afterEach(() => {
  delete root.dataset.transparency;
  delete root.dataset.viewerZone;
  window.localStorage.clear();
});

function renderSection() {
  return render(
    <ThemeProvider>
      <AuthProvider>
        <PrefsProvider>
          <CustomizationSection />
        </PrefsProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe('CustomizationSection: table density and time zone', () => {
  it('offers Default and Compact, starting on Default', async () => {
    renderSection();
    const group = await screen.findByRole('radiogroup', { name: 'Table density' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => r.textContent)).toEqual(['Default', 'Compact']);
    expect(within(group).getByRole('radio', { name: 'Default' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('heading', { name: 'Table density', level: 3 })).toBeInTheDocument();
  });

  it('offers Local and UTC, starting on Local, naming the device zone and its offset', async () => {
    renderSection();
    const group = await screen.findByRole('radiogroup', { name: 'Time zone' });
    expect(within(group).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Local', 'UTC']);
    expect(within(group).getByRole('radio', { name: 'Local' })).toHaveAttribute('aria-checked', 'true');
    const help = document.getElementById('time-zone-help') as HTMLElement;
    expect(help.textContent).toContain(localZoneName());
    expect(help.textContent).toMatch(/UTC([+-]\d+(:\d\d)?)?/);
    expect(group).toHaveAttribute('aria-describedby', 'time-zone-help');
    expect(screen.getByTestId('time-zone-example').textContent).toMatch(/^For example, now: .+ UTC([+-]\d+(:\d\d)?)?$/);
  });

  it('saves each choice to the account and shows it at once', async () => {
    renderSection();
    await waitFor(() => expect(mocks.effective).toHaveBeenCalled());
    const density = await screen.findByRole('radiogroup', { name: 'Table density' });
    fireEvent.click(within(density).getByRole('radio', { name: 'Compact' }));
    await waitFor(() => expect(mocks.putUser).toHaveBeenLastCalledWith({ misc: { table_density: 'compact' } }));
    expect(within(density).getByRole('radio', { name: 'Compact' })).toHaveAttribute('aria-checked', 'true');

    const zone = screen.getByRole('radiogroup', { name: 'Time zone' });
    fireEvent.click(within(zone).getByRole('radio', { name: 'UTC' }));
    await waitFor(() => expect(mocks.putUser).toHaveBeenLastCalledWith({ misc: { time_zone: 'utc' } }));
    expect(within(zone).getByRole('radio', { name: 'UTC' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('time-zone-example').textContent).toMatch(/ UTC$/);
    // The formatters outside React follow at once (UIF-D2): <html> carries the zone.
    expect(root.dataset.viewerZone).toBe('utc');
    expect(formatTimestamp('2026-12-12T21:26:31Z')).toBe('12 Dec 2026, 21:26 UTC');
  });

  it('stamps the stored zone on <html> when the prefs hydrate, and Local for anything else', async () => {
    mocks.effective.mockResolvedValue({ ...EMPTY_EFFECTIVE, misc: { time_zone: 'utc' } });
    const { unmount } = renderSection();
    await waitFor(() => expect(root.dataset.viewerZone).toBe('utc'));
    unmount();
    mocks.effective.mockResolvedValue({ ...EMPTY_EFFECTIVE, misc: { time_zone: 'Mars/Base' } });
    renderSection();
    await waitFor(() => expect(root.dataset.viewerZone).toBe('local'));
  });

  it('says only what follows each choice (UIF-D2, UIF-D4)', async () => {
    renderSection();
    const density = await screen.findByRole('heading', { name: 'Table density', level: 3 });
    const densityHelp = density.parentElement?.querySelector('p')?.textContent ?? '';
    // The audit log is not a DataTable and does not follow the density.
    expect(densityHelp).not.toMatch(/audit/i);
    expect(densityHelp).toContain('Cases');
    const zoneHelp = document.getElementById('time-zone-help')?.textContent ?? '';
    // No tooltip promise: the record times print the zone, nothing shows on pointing.
    expect(zoneHelp).not.toMatch(/point at/i);
    expect(zoneHelp).toMatch(/zone is printed/);
  });

  it("shows the account's stored choices once the prefs hydrate", async () => {
    mocks.effective.mockResolvedValue({ ...EMPTY_EFFECTIVE, misc: { table_density: 'compact', time_zone: 'utc' } });
    renderSection();
    const density = await screen.findByRole('radiogroup', { name: 'Table density' });
    await waitFor(() =>
      expect(within(density).getByRole('radio', { name: 'Compact' })).toHaveAttribute('aria-checked', 'true'),
    );
    expect(within(screen.getByRole('radiogroup', { name: 'Time zone' })).getByRole('radio', { name: 'UTC' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('reads an unknown stored value as the default', async () => {
    mocks.effective.mockResolvedValue({ ...EMPTY_EFFECTIVE, misc: { table_density: 'tiny', time_zone: 'Mars/Base' } });
    renderSection();
    await waitFor(() => expect(mocks.effective).toHaveBeenCalled());
    const density = await screen.findByRole('radiogroup', { name: 'Table density' });
    expect(within(density).getByRole('radio', { name: 'Default' })).toHaveAttribute('aria-checked', 'true');
    expect(within(screen.getByRole('radiogroup', { name: 'Time zone' })).getByRole('radio', { name: 'Local' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });
});

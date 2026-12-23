/**
 * Settings, Appearance: Offer guided tours (Round 21 TOUR SPEC 5.9, TOUR-D26). Off clears a
 * pending offer in the same write; on never brings one back.
 */
import * as React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ effective: vi.fn(), putUser: vi.fn(), authMe: vi.fn() }));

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
        putUser: (patch: unknown) => mocks.putUser(patch),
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

import type { EffectivePrefs } from '@/lib/types';
import { AuthProvider } from '../auth';
import { CustomizationSection } from '../components/CustomizationSection';
import { PrefsProvider } from '../prefs';
import { ThemeProvider } from '../theme';
import { SETTING_ANCHORS } from '../pages/settings/settings-sections-meta';

const EFFECTIVE: EffectivePrefs = {
  terminology: {},
  theme_mode: 'system',
  saved_views: [],
  pinned_view_ids: [],
  tables: {},
  last_list_state: {},
  misc: {},
  org: { terminology: {}, default_theme: 'system', default_saved_views: [], default_pinned_view_ids: [] },
};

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

beforeEach(() => {
  mocks.effective.mockReset();
  mocks.putUser.mockReset();
  mocks.authMe.mockReset();
  mocks.authMe.mockResolvedValue({ auth_enabled: false, authenticated: true, user: null });
  mocks.putUser.mockResolvedValue({});
  window.localStorage.clear();
});

describe('Offer guided tours', () => {
  it('is on by default, says what it does, and sits at its search anchor', async () => {
    mocks.effective.mockResolvedValue({ ...EFFECTIVE });
    renderSection();
    const toggle = await screen.findByRole('switch', { name: 'Offer guided tours' });
    await waitFor(() => expect(mocks.effective).toHaveBeenCalled());
    expect(toggle).toBeChecked();
    expect(toggle).toHaveAccessibleDescription(
      'A new account is offered a short tour of the Console, at most three times. Turn this off to stop the offer. Every tour stays in the Help Center and in search. Saved to your account.',
    );
    expect(document.getElementById('tours-auto')).toContainElement(toggle);
    // Review TX-6: a search jump lands below the sticky top bar, as the other anchors do.
    expect(document.getElementById('tours-auto')?.className).toContain('scroll-mt-24');
    expect(SETTING_ANCHORS).toContainEqual(
      expect.objectContaining({ section: 'customization', anchor: 'tours-auto', label: 'Offer guided tours' }),
    );
  });

  it('off writes the switch and clears the offer in one write', async () => {
    mocks.effective.mockResolvedValue({ ...EFFECTIVE, misc: { tours_offer: 'console:2' } });
    renderSection();
    const toggle = await screen.findByRole('switch', { name: 'Offer guided tours' });
    await waitFor(() => expect(mocks.effective).toHaveBeenCalled());
    await userEvent.click(toggle);
    expect(mocks.putUser).toHaveBeenCalledTimes(1);
    expect(mocks.putUser).toHaveBeenCalledWith({ misc: { tours_auto: false, tours_offer: null } });
    expect(toggle).not.toBeChecked();
  });

  it('on writes the switch only', async () => {
    mocks.effective.mockResolvedValue({ ...EFFECTIVE, misc: { tours_auto: false } });
    renderSection();
    const toggle = await screen.findByRole('switch', { name: 'Offer guided tours' });
    await waitFor(() => expect(toggle).not.toBeChecked());
    await userEvent.click(toggle);
    expect(mocks.putUser).toHaveBeenCalledWith({ misc: { tours_auto: true } });
  });
});

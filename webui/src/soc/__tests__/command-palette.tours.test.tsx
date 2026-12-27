/**
 * The command palette's guided tours group (Round 21 TOUR SPEC 5.8 item 2, 12.3; W11, W12):
 * shown only for a typed query, matched by the tour words and each tour's keywords, labelled by
 * the tour's state, and choosing one closes the palette before it starts the tour.
 */
import * as React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

const { searchMock, startTourMock } = vi.hoisted(() => ({ searchMock: vi.fn(), startTourMock: vi.fn() }));

// The start control's loader: the palette starts a tour through it (the host chunk is not loaded here).
vi.mock('@/soc/tours/entry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/tours/entry')>()),
  startTour: startTourMock,
}));

vi.mock('@/lib/api', () => {
  const ok = (value: unknown) => vi.fn().mockResolvedValue(value);
  return {
    setUnauthorizedHandler: vi.fn(),
    setReauthHandler: vi.fn(),
    api: {
      // Provider load-time calls (auth/prefs/theme/demo).
      auth: { me: ok({ authenticated: false, auth_enabled: false, user: null }) },
      roles: { get: ok({ roles: [], default_role: '', rbac_enabled: false, matrix: {} }) },
      getBranding: ok({
        org_name: '', product_name: '', logo_data_url: '', favicon_data_url: '',
        accent_color: '', accent_color2: '', theme: '', login_subtitle: '',
      }),
      prefs: {
        effective: ok({
          terminology: {}, theme_mode: 'dark', saved_views: [], pinned_view_ids: [],
          tables: {}, last_list_state: {}, misc: {},
          org: { terminology: {}, default_theme: 'dark', default_saved_views: [], default_pinned_view_ids: [] },
        }),
        putUser: ok({}),
      },
      demo: { status: ok({ mode: 'off', active: false, run_id: null }), enable: ok({}) },
      // The search surface under test.
      search: searchMock,
    },
  };
});

import { ThemeProvider } from '../theme';
import { PrefsProvider } from '../prefs';
import { AuthProvider } from '../auth';
import { DemoProvider } from '../demo';
import { RouterProvider } from '../router';
import { TooltipProvider } from '@/ui/tooltip';
import { CommandPalette } from '../components/CommandPalette';
import { progressKey } from '../tours/storage';

/**
 * Render the open palette and wait for its lazy chat entries (a `React.lazy` chunk) to
 * arrive, so that chunk always settles inside the test's own waiting, never after it.
 */
async function renderPalette(onNavigate = vi.fn(), onOpenChange = vi.fn()) {
  const utils = render(
    <ThemeProvider>
      <TooltipProvider>
        <AuthProvider>
          <PrefsProvider>
            <DemoProvider>
              <RouterProvider>
                <CommandPalette open onOpenChange={onOpenChange} onNavigate={onNavigate} />
              </RouterProvider>
            </DemoProvider>
          </PrefsProvider>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>,
  );
  await waitFor(() =>
    expect(document.querySelector('[cmdk-item][data-value="action-search-chats"]')).toBeTruthy(),
  );
  return { onNavigate, onOpenChange, ...utils };
}


const tourItems = () => Array.from(document.querySelectorAll('[cmdk-item][data-value^="tour-"]'));

// I43: the palette's chat and report search is a lazy chunk. Load it once before the file, so the
// first wait for its entries never covers the chunk's first, cold load.
beforeAll(async () => {
  await import('@/soc/chat/report/PaletteSearch');
});

describe('CommandPalette guided tours', () => {
  beforeEach(() => {
    searchMock.mockReset();
    searchMock.mockResolvedValue({ query: '', cases: [], sources: [], nav: [] });
    startTourMock.mockReset();
    startTourMock.mockResolvedValue(true);
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('lists no tour until something is typed', async () => {
    await renderPalette();
    expect(tourItems()).toHaveLength(0);
  });

  it('lists every tour for "tour", under the Guided tours heading', async () => {
    await renderPalette();
    fireEvent.change(await screen.findByPlaceholderText(/search cases, sources, settings/i), { target: { value: 'tour' } });
    await waitFor(() => expect(tourItems()).toHaveLength(7));
    expect(
      Array.from(document.querySelectorAll('[cmdk-group-heading]')).some((el) => el.textContent === 'Guided tours'),
    ).toBe(true);
    expect(screen.getByText('Take the tour: Search logs')).toBeInTheDocument();
  });

  it('finds a tour by its keywords and starts it after closing the palette', async () => {
    const order: string[] = [];
    const onOpenChange = vi.fn(() => order.push('close'));
    startTourMock.mockImplementation(async () => {
      order.push('start');
      return true;
    });
    await renderPalette(vi.fn(), onOpenChange);
    fireEvent.change(await screen.findByPlaceholderText(/search cases, sources, settings/i), { target: { value: 'walkthrough' } });
    await waitFor(() => expect(tourItems().length).toBeGreaterThan(0));
    fireEvent.change(screen.getByPlaceholderText(/search cases, sources, settings/i), { target: { value: 'preset' } });
    await waitFor(() => expect(document.querySelector('[cmdk-item][data-value="tour-sources"]')).toBeTruthy());
    fireEvent.click(document.querySelector('[cmdk-item][data-value="tour-sources"]')!);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(startTourMock).toHaveBeenCalledWith('sources', { resume: false });
    expect(order).toEqual(['close', 'start']);
  });

  it('offers Resume for a tour paused in this tab', async () => {
    window.sessionStorage.setItem(progressKey(null), JSON.stringify({ id: 'logs', version: 1, step: 'logs.query' }));
    await renderPalette();
    fireEvent.change(await screen.findByPlaceholderText(/search cases, sources, settings/i), { target: { value: 'tour' } });
    await waitFor(() => expect(screen.getByText('Resume the tour: Search logs')).toBeInTheDocument());
    fireEvent.click(document.querySelector('[cmdk-item][data-value="tour-logs"]')!);
    expect(startTourMock).toHaveBeenCalledWith('logs', { resume: true });
  });
});

/**
 * W10 rendered (Round 21 integration review TST-3, SIGNOFF I5): each tour's first step names an
 * anchor its page draws, visible, while the page's first data read is still pending. Every read
 * here is held (`fetch` never answers), each tour's first page renders, and the first step's
 * anchor (taken from the real plan, in and out of Demo mode) must exist and must not sit inside
 * an element that hides it: `.invisible` (jsdom applies no Tailwind, so the class is checked),
 * `[inert]` or `[aria-hidden="true"]`. `findVisible` then reads it as visible once it has a box.
 *
 * The Console tour opens on a centred step (no anchor, no page), checked in `defs.test.ts`.
 */
import * as React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ demo: false }));

vi.mock('@/soc/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/auth')>();
  const auth = {
    authEnabled: false,
    rbacEnabled: false,
    isAuthenticated: true,
    username: 'analyst',
    role: 'super_admin',
    mustChangePassword: false,
    mfaEnabled: false,
    mfaDigits: 6,
    loading: false,
    loadError: null,
    sessionEnded: false,
    refresh: async () => undefined,
    logout: async () => undefined,
    hasPermission: () => true,
  };
  return { ...actual, useAuth: () => auth, useOptionalAuth: () => auth };
});
vi.mock('@/soc/demo', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/demo')>();
  const value = () => ({
    status: { mode: h.demo ? 'seeded' : 'off', active: h.demo, run_id: null },
    active: h.demo,
    loading: false,
    expected: h.demo,
    refresh: async () => null,
  });
  return { ...actual, useDemo: value };
});

import { TOUR_CATALOG, type TourId } from '../catalog';
import { TOUR_DEFS } from '../defs';
import { findVisible, selectorsFor } from '../anchors';
import { planTour } from '../plan';
import { PENDING_CEILING_MS } from '@/soc/chat/workspace/useStartLayout';
import { AnnouncerProvider } from '@/soc/components/announcer';
import { ConfirmProvider } from '@/soc/components/ConfirmDialog';
import { PrefsProvider } from '@/soc/prefs';
import { RouterProvider } from '@/soc/router';
import { ThemeProvider } from '@/soc/theme';
import { TooltipProvider } from '@/ui/tooltip';

/** The first anchor a person on tour `id` is pointed at, as the planner picks it. */
function firstAnchor(id: TourId, demo: boolean): string | null {
  const entry = TOUR_CATALOG.find((tour) => tour.id === id)!;
  const plan = planTour(TOUR_DEFS[id], entry, { has: () => true, demo, phone: false });
  return plan[0]?.anchor ?? null;
}

const HIDING = '.invisible, [inert], [aria-hidden="true"]';

/** The first element the anchor's selectors find, in document order. */
function anchorElement(id: string): HTMLElement | null {
  for (const selector of selectorsFor(id, false)) {
    const found = document.querySelector<HTMLElement>(selector);
    if (found) return found;
  }
  return null;
}

/** Every element gets a box (jsdom lays nothing out), so `findVisible` reads what hides it. */
function giveBoxes() {
  const rect = DOMRect.fromRect({ x: 0, y: 0, width: 200, height: 40 });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect);
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([rect] as unknown as DOMRectList);
}

async function renderPage(hash: string, page: React.ReactElement, options: { holdClock?: boolean } = {}) {
  window.location.hash = hash;
  // The chat layout leaves `pending` after 1,000 ms (`PENDING_CEILING_MS`): with the clock held
  // the test reads the pending layout however slow the machine is.
  if (options.holdClock) vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  await act(async () => {
    render(
      <ThemeProvider>
        <PrefsProvider>
          <RouterProvider>
            <AnnouncerProvider>
              <TooltipProvider>
                <ConfirmProvider>
                  <main id="socMain">{page}</main>
                </ConfirmProvider>
              </TooltipProvider>
            </AnnouncerProvider>
          </RouterProvider>
        </PrefsProvider>
      </ThemeProvider>,
    );
  });
  // Lazy pieces settle inside act; the data reads stay pending.
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      if (options.holdClock) await Promise.resolve();
      else await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
}

function expectDrawnWhileLoading(tour: TourId, demo: boolean) {
  const id = firstAnchor(tour, demo);
  expect(id, `${tour} opens on an anchor`).not.toBeNull();
  const el = anchorElement(id!);
  expect(el, `${tour}: ${id} is drawn while the first read is pending`).not.toBeNull();
  expect(el!.closest(HIDING), `${tour}: ${id} is not hidden while the first read is pending`).toBeNull();
  giveBoxes();
  expect(findVisible(id!, false), `${tour}: ${id} resolves`).toBe(el);
}

// I35: the Runbooks page's Trials panel is a lazy chunk. Load it once before the file, so a case's
// first render never waits on a cold chunk that finishes loading after the case has ended, outside
// act. I44: each case's page is a cold module graph the first time it is imported, and importing
// it was most of the case (under parallel load the Case Manager and Chat imports alone passed the
// 5 s limit), so the pages load here too and a case only renders. Loading them takes several
// seconds, more under load, so the hook has 60 s.
beforeAll(async () => {
  await Promise.all([
    import('@/soc/runbooks/library/TrialsPanel'),
    import('@/soc/pages/CaseManager'),
    import('@/soc/pages/Chat'),
    import('@/soc/pages/UnifiedLogs'),
    import('@/soc/pages/Sources'),
    import('@/soc/pages/Runbooks'),
    import('@/soc/hunts/HuntsPage'),
  ]);
}, 60_000);

beforeEach(() => {
  h.demo = false;
  window.localStorage.clear();
  // Every read is held: the page's first data read never answers.
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.location.hash = '';
});

describe("each tour's first step is drawn, visible, while its page's first read is pending (W10, I5)", () => {
  it('Case Manager', async () => {
    const { default: CaseManager } = await import('@/soc/pages/CaseManager');
    await renderPage('#/case_manager', <CaseManager />);
    expectDrawnWhileLoading('case-manager', false);
  });

  it('Chat, while the chat layout is pending', async () => {
    const { default: Chat } = await import('@/soc/pages/Chat');
    await renderPage('#/chat', <Chat />, { holdClock: true });
    // CHATUI's pending layout is unchanged: the dock is laid out but hidden.
    expect(document.querySelector('[data-chat-dock].invisible'), 'the layout is pending').not.toBeNull();
    expectDrawnWhileLoading('chat', false);
  });

  it('Logs', async () => {
    const { default: Logs } = await import('@/soc/pages/UnifiedLogs');
    await renderPage('#/logs', <Logs />);
    expectDrawnWhileLoading('logs', false);
  });

  it('Sources', async () => {
    const { default: Sources } = await import('@/soc/pages/Sources');
    await renderPage('#/sources', <Sources />);
    expectDrawnWhileLoading('sources', false);
  });

  it('Runbooks', async () => {
    const { default: Runbooks } = await import('@/soc/pages/Runbooks');
    await renderPage('#/runbooks', <Runbooks />);
    expectDrawnWhileLoading('runbooks', false);
  });

  it.each([false, true])('Hunts (Demo %s)', async (demo) => {
    h.demo = demo;
    const { default: Hunts } = await import('@/soc/hunts/HuntsPage');
    await renderPage('#/hunts', <Hunts />);
    expectDrawnWhileLoading('hunts', demo);
  });

  it('Chat, once the layout has settled: each step rings what its copy describes (V-CON-1)', async () => {
    const { default: Chat } = await import('@/soc/pages/Chat');
    await renderPage('#/chat', <Chat />, { holdClock: true });
    // The ceiling passes with the list still held: a start layout is chosen and the dock shows.
    await act(async () => {
      vi.advanceTimersByTime(PENDING_CEILING_MS + 1);
      await Promise.resolve();
    });
    expect(document.querySelector('[data-chat-dock].invisible'), 'the layout has settled').toBeNull();
    const entry = TOUR_CATALOG.find((tour) => tour.id === 'chat')!;
    const plan = planTour(TOUR_DEFS.chat, entry, { has: () => true, demo: false, phone: false });
    giveBoxes();
    // The step that asks in plain language rings the box a person asks in.
    const ask = plan.find((step) => step.copy.title === 'Ask in plain language');
    expect(ask, 'the tour asks in plain language').toBeDefined();
    const box = findVisible(ask!.anchor!, false);
    expect(box?.closest('[data-testid="composer-frame"]'), 'Ask in plain language rings the composer').not.toBeNull();
    // The first step rings the title band, and its copy speaks of the conversation it titles.
    const band = findVisible(plan[0].anchor!, false);
    expect(band?.querySelector('[data-testid="thread-title-text"]'), 'the first step rings the title band').not.toBeNull();
    expect(plan[0].copy.title.toLowerCase(), 'the first step names the conversation').toContain('conversation');
  });

  it('covers the first page of every tour that has one', () => {
    const covered = new Set<TourId>(['case-manager', 'chat', 'logs', 'sources', 'runbooks', 'hunts']);
    for (const entry of TOUR_CATALOG) {
      if (entry.page === null) {
        // A tour of the whole Console opens centred (no anchor) and needs no page.
        expect(firstAnchor(entry.id, false), entry.id).toBeNull();
        continue;
      }
      expect(covered.has(entry.id), `${entry.id} has a rendered first-step test`).toBe(true);
    }
  });
});

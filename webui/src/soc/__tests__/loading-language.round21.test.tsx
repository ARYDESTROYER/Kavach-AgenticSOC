/**
 * Round 21 (UIL, SPEC 13.1 F11): one loading language on every page's first load.
 *
 * Each page renders with every API read pending (a proxy stands in for `api`, and `fetch`
 * never answers). On that first load the page must draw exactly one ring, no page-sized
 * loader inside the page, no "Loading" words outside a status or a header count, and
 * nothing that pulses or turns except live markers.
 */
import * as React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/** Every read the page made: its key (an `api` path or a fetched URL) and its settlers. */
const reads = vi.hoisted(() => ({
  calls: [] as Array<{ key: string; resolve: (v: unknown) => void; reject: (e: unknown) => void }>,
}));

function pendingRead(key: string): Promise<never> {
  return new Promise<never>((resolve, reject) => {
    reads.calls.push({ key, resolve: resolve as (v: unknown) => void, reject });
  });
}

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  // Any `api.x(...)` or `api.x.y(...)` returns a read that settles only when a test says so.
  const deep = (path: string): unknown =>
    new Proxy(function stub() {}, {
      get: (_target, key) => (key === 'then' ? undefined : deep(path ? `${path}.${String(key)}` : String(key))),
      apply: (_target, _this, args: unknown[]) => pendingRead(`${path}(${typeof args[0] === 'string' ? args[0] : ''})`),
    });
  return { ...actual, api: deep('') };
});

/** Fail every read whose key matches, as a network failure would. */
async function failReads(match: RegExp) {
  await act(async () => {
    for (const call of reads.calls.filter((c) => match.test(c.key))) call.reject(new TypeError('Failed to fetch'));
    await new Promise((r) => setTimeout(r, 0));
  });
}

/** The label of the status the one ring belongs to. */
function ringLabel(root: HTMLElement): string {
  const [ring] = rings(root);
  return ring?.closest('[data-loading-status]')?.getAttribute('aria-label') ?? '';
}

vi.mock('@/soc/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/auth')>();
  return {
    ...actual,
    useAuth: () => ({
      authEnabled: false,
      rbacEnabled: false,
      isAuthenticated: true,
      username: 'tester',
      role: 'super_admin',
      mustChangePassword: false,
      loading: false,
      loadError: false,
      sessionEnded: null,
      hasPermission: () => true,
      refresh: async () => null,
      logout: async () => undefined,
    }),
  };
});

vi.mock('@/soc/components/Can', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/components/Can')>();
  return { ...actual, useCan: () => true };
});

vi.mock('sonner', () => ({
  Toaster: () => null,
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() },
}));

import { TooltipProvider } from '@/ui/tooltip';
import type { PageId } from '../nav';
import { RouterProvider } from '../router';
import { PrefsProvider } from '../prefs';
import { ThemeProvider } from '../theme';
import { markRouteStart } from '../components/PageSkeleton';
import Knowledge from '../pages/Knowledge';
import Memory from '../pages/Memory';
import MetricsPage from '../pages/Metrics';
import Runbooks from '../pages/Runbooks';
import { AgentEffectivenessPage as AgentEffectiveness } from '../pages/AgentEffectiveness';
import Cost, { COST_TILES } from '../pages/Cost';
import Standup, { STANDUP_TILES } from '../pages/Standup';
import Models, { MODELS_TILES } from '../pages/Models';
import Tuning, { TUNING_TILES } from '../pages/Tuning';
import Overview from '../pages/Overview';
import Cases from '../pages/Cases';
import HuntsPage from '../hunts/HuntsPage';
import Settings from '../pages/Settings';
import UnifiedLogs from '../pages/UnifiedLogs';
import Chat from '../pages/Chat';
import { AnnouncerProvider } from '../components/announcer';
import { ConfirmProvider } from '../components/ConfirmDialog';

const LIVE = '[data-live-marker], .chat-activity';

function inside(el: Element, selector: string): boolean {
  return el.closest(selector) !== null;
}

/** Rings on screen: glyphs outside live markers (a frame region draws none). */
function rings(root: HTMLElement): Element[] {
  return Array.from(root.querySelectorAll('[data-testid="console-loading-glyph"]')).filter((g) => !inside(g, LIVE));
}

/** Text that starts with "Loading" outside a status, a header count or hidden text. */
function strayLoadingWords(root: HTMLElement): string[] {
  const out: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = (node.textContent ?? '').trim();
    if (!text.startsWith('Loading')) continue;
    const el = node.parentElement;
    if (!el) continue;
    if (inside(el, '[data-loading-status], [role="status"], [data-page-header], .sr-only, [aria-hidden="true"]')) continue;
    out.push(text);
  }
  return out;
}

/** Elements that pulse or turn, outside live markers. */
function moving(root: HTMLElement): Element[] {
  return Array.from(root.querySelectorAll('[class]')).filter((el) => {
    if (inside(el, LIVE) || el.matches('[data-motion="pulse"]')) return false;
    const tokens = (el.getAttribute('class') ?? '').split(/\s+/);
    return tokens.some((t) => /(^|:)animate-pulse$/.test(t) || /(^|:)animate-spin$/.test(t) || t === 'console-spin');
  });
}

async function firstLoad(ui: React.ReactElement, page?: PageId) {
  // App opens the navigation's wait before the page renders (UIL L3).
  if (page) markRouteStart(page, {});
  const view = render(
    <TooltipProvider>
      <RouterProvider>{ui}</RouterProvider>
    </TooltipProvider>,
  );
  // Let the layout effects settle the reading order (presence is final before paint).
  await act(async () => {
    await Promise.resolve();
  });
  return view;
}

const PAGES: Array<[string, PageId, () => React.ReactElement]> = [
  ['Metrics', 'metrics', () => <MetricsPage />],
  ['Runbooks', 'runbooks', () => <Runbooks />],
  ['Knowledge corpus', 'knowledge', () => <Knowledge />],
  ['Operator memory', 'memory', () => <Memory />],
  ['Agent effectiveness', 'effectiveness', () => <AgentEffectiveness />],
  ['Cost', 'cost', () => <Cost />],
  ['Standup', 'standup', () => <Standup onNavigate={vi.fn()} />],
  ['Models', 'models', () => <Models />],
  ['Auto-tuning', 'tuning', () => <Tuning onNavigate={vi.fn()} />],
  ['Overview', 'overview', () => <Overview onNavigate={vi.fn()} />],
  [
    'Cases',
    'cases',
    () => (
      <ThemeProvider>
        <PrefsProvider>
          <Cases />
        </PrefsProvider>
      </ThemeProvider>
    ),
  ],
  ['Hunts', 'hunts', () => <HuntsPage />],
  ['Settings', 'settings', () => <Settings onNavigate={vi.fn()} />],
  ['Logs', 'logs', () => <UnifiedLogs />],
  [
    'Chat',
    'chat',
    () => (
      <AnnouncerProvider>
        <ConfirmProvider>
          <Chat />
        </ConfirmProvider>
      </AnnouncerProvider>
    ),
  ],
];

// I35: Runbooks and Agent effectiveness draw lazy chunks on a first load (the Trials panel, the
// auto-close review and the trials link). Load them once before the file, so a case's first render
// never waits on a cold chunk that finishes loading after the case has ended, outside act.
beforeAll(async () => {
  await import('@/soc/runbooks/library/TrialsPanel');
  await import('@/soc/pages/effectiveness/AutoCloseReviewModule');
  await import('@/soc/runbooks/shared/TrialsLinkRow');
});

describe('one loading language on a first load (UIL F11)', () => {
  beforeEach(() => {
    reads.calls.length = 0;
    vi.stubGlobal('fetch', (input: unknown) => pendingRead(`fetch ${String(input)}`));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  for (const [name, id, page] of PAGES) {
    describe(name, () => {
      it('draws one ring', async () => {
        const { container } = await firstLoad(page(), id);
        expect(rings(container)).toHaveLength(1);
      });

      it('never draws a page loader inside the page', async () => {
        const { container } = await firstLoad(page(), id);
        expect(container.querySelector('[data-loading-layout="page"]')).toBeNull();
      });

      it('shows no Loading words outside a status or a header count', async () => {
        const { container } = await firstLoad(page(), id);
        expect(strayLoadingWords(container)).toEqual([]);
      });

      it('nothing pulses or turns', async () => {
        const { container } = await firstLoad(page(), id);
        expect(moving(container)).toEqual([]);
      });
    });
  }

  it('the frame\'s tiles are the loaded strip\'s (Cost, Standup, Models, Auto-tuning)', async () => {
    const cases: Array<[() => React.ReactElement, readonly string[]]> = [
      [() => <Cost />, COST_TILES],
      [() => <Standup onNavigate={vi.fn()} />, STANDUP_TILES],
      [() => <Models />, MODELS_TILES],
      [() => <Tuning onNavigate={vi.fn()} />, TUNING_TILES],
    ];
    for (const [page, tiles] of cases) {
      const view = await firstLoad(page());
      const frame = view.container.querySelector('[data-page-body-frame]');
      expect(frame).not.toBeNull();
      const shown = Array.from(frame!.querySelectorAll('[data-kpi-loading]')).map((tile) => tile.textContent ?? '');
      expect(shown).toHaveLength(tiles.length);
      shown.forEach((text, index) => expect(text).toContain(tiles[index]));
      view.unmount();
    }
  });

  it('the ring moves to the next waiting region (Agent effectiveness: Agent health lands, the auto-close review takes it)', async () => {
    const { container } = await firstLoad(<AgentEffectiveness />, 'effectiveness');
    expect(ringLabel(container)).toBe('Loading agent health');
    await failReads(/diagnosticsHealth|autoCloseHealth|health/i);
    expect(rings(container)).toHaveLength(1);
    expect(ringLabel(container)).toBe('Loading the auto-close review');
  });

  it('the ring moves to the next waiting region (Runbooks: the library lands first, Trials takes it)', async () => {
    const { container } = await firstLoad(<Runbooks />, 'runbooks');
    expect(ringLabel(container)).toBe('Loading runbooks');
    await failReads(/fetch [^ ]*runbooks(\?|$)/);
    expect(rings(container)).toHaveLength(1);
    expect(ringLabel(container)).toBe('Loading trials');
    expect(rings(container)[0].closest('[data-trials-panel]')).not.toBeNull();
  });
});

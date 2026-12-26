/**
 * A fake shell for the tour host tests (Round 21 TOUR SPEC 12.2): preferences, sign-in,
 * Demo mode and the router as small stores the tests drive, so the host runs on fixture
 * definitions on a fixture page. Each test file mocks the real modules with these.
 */
import * as React from 'react';
import { act } from '@testing-library/react';
import { vi } from 'vitest';

import type { NavOpts } from '@/lib/types';

type Listener = () => void;

function store<T>(initial: T) {
  let value = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => value,
    set(next: T) {
      value = next;
      Array.from(listeners).forEach((l) => l());
    },
    subscribe(l: Listener) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export interface FakeRoute {
  page: string;
  opts?: NavOpts;
}

export const env = {
  prefs: store<{ misc: Record<string, unknown>; loaded: boolean }>({ misc: {}, loaded: true }),
  route: store<FakeRoute>({ page: 'overview' }),
  username: 'ana' as string | null,
  grants: new Set<string>(),
  demo: false,
  /** A guard keeps the page: navigate opens a confirm dialog and changes nothing. */
  guard: false,
  patchMisc: vi.fn(async (_patch: Record<string, unknown>) => true),
  navigate: vi.fn(),
  accountSeen: [] as string[] | null,
  apiAccess: [] as string[],
};

export function resetEnv(): void {
  env.prefs.set({ misc: {}, loaded: true });
  env.route.set({ page: 'overview' });
  env.username = 'ana';
  env.grants = new Set(['cases:read', 'cases:write', 'sources:read', 'runbooks:read', 'hunts:read']);
  env.demo = false;
  env.guard = false;
  env.patchMisc.mockReset();
  env.patchMisc.mockImplementation(async (patch: Record<string, unknown>) => {
    env.prefs.set({ ...env.prefs.get(), misc: { ...env.prefs.get().misc, ...patch } });
    return true;
  });
  env.navigate.mockReset();
  env.accountSeen = [];
  env.apiAccess = [];
}

function navigate(page: string, opts?: NavOpts) {
  env.navigate(page, opts);
  if (env.guard) {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('data-state', 'open');
    dialog.setAttribute('data-testid', 'guard');
    document.body.appendChild(dialog);
    return;
  }
  env.route.set({ page, opts });
}

/** Move the route as the person would (not through the tour). */
export function personNavigates(page: string, opts?: NavOpts): void {
  act(() => env.route.set({ page, opts }));
}

function usePrefsFake() {
  const p = React.useSyncExternalStore(env.prefs.subscribe, env.prefs.get);
  return { prefs: { misc: p.misc }, loaded: p.loaded, ready: true, patchMisc: env.patchMisc };
}

export const prefsModule = { usePrefs: usePrefsFake, useOptionalPrefs: usePrefsFake };

function useAuthFake() {
  return {
    username: env.username,
    hasPermission: (resource: string, action: string) => env.grants.has(`${resource}:${action}`),
  };
}

export const authModule = { useAuth: useAuthFake, useOptionalAuth: useAuthFake };

export const demoModule = { useDemo: () => ({ active: env.demo }) };

export const routerModule = {
  useRoute: () => {
    const r = React.useSyncExternalStore(env.route.subscribe, env.route.get);
    return { page: r.page, opts: r.opts, navigate, registerNavigationBlocker: () => () => undefined };
  },
  useNavigateOptional: () => navigate,
};

export const apiModule = {
  api: new Proxy(
    {
      prefs: {
        getUser: vi.fn(async () => {
          if (env.accountSeen === null) throw new Error('unreachable');
          return { misc: { tours_seen: env.accountSeen } };
        }),
      },
    } as Record<string, unknown>,
    {
      get(target, key: string) {
        env.apiAccess.push(key);
        return target[key];
      },
    },
  ),
};

export const sonnerModule = {
  toast: Object.assign(vi.fn(), { message: vi.fn(), error: vi.fn(), custom: vi.fn(), dismiss: vi.fn() }),
};

/**
 * Advance fake time in 50 ms slices, each inside its own act, so effects scheduled by a timer
 * run before the next slice (as they would in a browser) and promises settle.
 */
export async function advance(ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 50) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(50, left));
    });
  }
}

/** Change the route from the test (not as the person, not through the tour). */
export function setRoute(page: string, opts?: NavOpts): void {
  act(() => env.route.set({ page, opts }));
}

export const FAKE_TIMERS = {
  toFake: [
    'setTimeout',
    'clearTimeout',
    'setInterval',
    'clearInterval',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'Date',
  ] as ('setTimeout' | 'clearTimeout' | 'setInterval' | 'clearInterval' | 'requestAnimationFrame' | 'cancelAnimationFrame' | 'Date')[],
};

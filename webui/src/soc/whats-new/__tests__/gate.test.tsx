/**
 * The entry gate (Round 16 SPEC D7, §3.1; Round 21 TOUR-D6, `OnboardingGate`): it loads the
 * lazy What's new chunk only when the marker differs from the newest update, the
 * preferences were actually read and the personal switch is on; it loads the tour host for
 * a tour request or a stamped offer; a failed chunk load renders nothing (no error reaches
 * the shell), and each host has its own Suspense boundary. The gate sits in the shell branch
 * of App only, never beside sign-in, the password change or the wizard, and the registry
 * route shares its import thunk.
 */
import * as React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prefsState, tourChunk } = vi.hoisted(() => ({
  prefsState: { loaded: true, misc: {} as Record<string, unknown> | undefined },
  tourChunk: { gate: null as Promise<void> | null },
}));

vi.mock('../../prefs', () => ({
  usePrefs: () => ({ prefs: { misc: prefsState.misc }, loaded: prefsState.loaded }),
}));
vi.mock('../../pages/WhatsNew', () => ({
  default: () => <div data-testid="whats-new-page" />,
  WhatsNewHost: () => <div data-testid="whats-new-host" />,
}));
vi.mock('../../tours/TourHost', async () => {
  // A test can hold the tour chunk back, to see the other host while it loads.
  if (tourChunk.gate) await tourChunk.gate;
  return { default: () => <div data-testid="tour-host" /> };
});

/** Long enough for a dynamic import of the (mocked) chunk to land. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

beforeEach(() => {
  prefsState.loaded = true;
  prefsState.misc = {};
  tourChunk.gate = null;
  // A test that replaced the What's new chunk with a failing one unmocked it on the way
  // out (doUnmock drops the hoisted mock too); every test starts from the stubs.
  vi.doMock('../../pages/WhatsNew', () => ({
    default: () => <div data-testid="whats-new-page" />,
    WhatsNewHost: () => <div data-testid="whats-new-host" />,
  }));
  vi.doMock('../../tours/TourHost', async () => {
    if (tourChunk.gate) await tourChunk.gate;
    return { default: () => <div data-testid="tour-host" /> };
  });
});

async function freshGate() {
  // Each test gets its own module graph, so the lazy component starts unresolved.
  vi.resetModules();
  const gate = await import('../WhatsNewGate');
  const hosts = await import('../OnboardingHosts');
  return { ...gate, WhatsNewGate: gate.OnboardingGate, setTourRequest: hosts.setTourRequest };
}

const request = (id: string, seq: number) => ({ id, seq, invoker: null, resume: false });

describe('OnboardingGate: What\'s new', () => {
  it('loads nothing when the marker is the newest update', async () => {
    const { WhatsNewGate, WHATS_NEW_LATEST } = await freshGate();
    prefsState.misc = { whats_new_seen: WHATS_NEW_LATEST };
    render(<WhatsNewGate />);
    await settle();
    expect(screen.queryByTestId('whats-new-host')).toBeNull();
  });

  it('loads the host when the marker is older or absent, and renders the host, not the page', async () => {
    const { WhatsNewGate } = await freshGate();
    prefsState.misc = { whats_new_seen: '0.1.1.2026-07-31' };
    render(<WhatsNewGate />);
    expect(await screen.findByTestId('whats-new-host')).toBeInTheDocument();
    expect(screen.queryByTestId('whats-new-page')).toBeNull();
  });

  it('loads the host for an account with no marker and no misc at all', async () => {
    const { WhatsNewGate } = await freshGate();
    prefsState.misc = undefined;
    render(<WhatsNewGate />);
    expect(await screen.findByTestId('whats-new-host')).toBeInTheDocument();
  });

  it('waits while the preferences were not read (a failed read is not "never seen")', async () => {
    const { WhatsNewGate } = await freshGate();
    prefsState.loaded = false;
    const { rerender } = render(<WhatsNewGate />);
    await settle();
    expect(screen.queryByTestId('whats-new-host')).toBeNull();
    prefsState.loaded = true;
    rerender(<WhatsNewGate />);
    expect(await screen.findByTestId('whats-new-host')).toBeInTheDocument();
  });

  it('loads nothing while the personal switch is off', async () => {
    const { WhatsNewGate } = await freshGate();
    prefsState.misc = { whats_new_auto: false };
    render(<WhatsNewGate />);
    await settle();
    expect(screen.queryByTestId('whats-new-host')).toBeNull();
  });

  it('renders nothing, and throws nothing, when the chunk cannot load', async () => {
    vi.doMock('../../pages/WhatsNew', () => {
      throw new Error('chunk unavailable');
    });
    try {
      const { WhatsNewGate } = await freshGate();
      const { container } = render(<WhatsNewGate />);
      await settle();
      await settle();
      expect(container).toBeEmptyDOMElement();
    } finally {
      vi.doUnmock('../../pages/WhatsNew');
    }
  });
});

describe('OnboardingGate: the guided tours (TOUR-D6)', () => {
  it('loads nothing for an account with nothing due and no tour asked for', async () => {
    const { WhatsNewGate, WHATS_NEW_LATEST } = await freshGate();
    prefsState.misc = { whats_new_seen: WHATS_NEW_LATEST };
    const { container } = render(<WhatsNewGate />);
    await settle();
    expect(container).toBeEmptyDOMElement();
  });

  it('mounts the tour host for a tour request, and keeps the hosts mounted after it clears', async () => {
    const { WhatsNewGate, WHATS_NEW_LATEST, setTourRequest } = await freshGate();
    prefsState.misc = { whats_new_seen: WHATS_NEW_LATEST };
    render(<WhatsNewGate />);
    await settle();
    expect(screen.queryByTestId('tour-host')).toBeNull();
    act(() => setTourRequest(request('console', 1)));
    expect(await screen.findByTestId('tour-host')).toBeInTheDocument();
    act(() => setTourRequest(null));
    await settle();
    // The tour host goes with the request; the hosts module stays (it renders nothing).
    expect(screen.queryByTestId('tour-host')).toBeNull();
    act(() => setTourRequest(request('logs', 2)));
    expect(await screen.findByTestId('tour-host')).toBeInTheDocument();
    expect(screen.queryByTestId('whats-new-host')).toBeNull();
  });

  it('loads the tour host for a stamped offer once the preferences were read', async () => {
    const { WhatsNewGate, WHATS_NEW_LATEST } = await freshGate();
    prefsState.loaded = false;
    prefsState.misc = { whats_new_seen: WHATS_NEW_LATEST, tours_offer: 'console:3' };
    const { rerender } = render(<WhatsNewGate />);
    await settle();
    expect(screen.queryByTestId('tour-host')).toBeNull();
    prefsState.loaded = true;
    rerender(<WhatsNewGate />);
    expect(await screen.findByTestId('tour-host')).toBeInTheDocument();
  });

  it('a cleared offer (null, as an older backend stores it) loads nothing', async () => {
    const { WhatsNewGate, WHATS_NEW_LATEST } = await freshGate();
    prefsState.misc = { whats_new_seen: WHATS_NEW_LATEST, tours_offer: null };
    const { container } = render(<WhatsNewGate />);
    await settle();
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing, and throws nothing, when the tour chunk cannot load; What\'s new still shows', async () => {
    vi.doMock('../../tours/TourHost', () => {
      throw new Error('chunk unavailable');
    });
    try {
      const { WhatsNewGate, setTourRequest } = await freshGate();
      prefsState.misc = {};
      render(<WhatsNewGate />);
      expect(await screen.findByTestId('whats-new-host')).toBeInTheDocument();
      act(() => setTourRequest(request('console', 1)));
      await settle();
      await settle();
      expect(screen.queryByTestId('tour-host')).toBeNull();
      expect(screen.getByTestId('whats-new-host')).toBeVisible();
    } finally {
      vi.doUnmock('../../tours/TourHost');
    }
  });

  it('renders nothing, and throws nothing, when the hosts chunk cannot load: no welcome and no tour until the next page load (TR2-C5)', async () => {
    // The welcome is reached through the onboarding hosts chunk since Round 21, so a failed
    // load of that chunk withholds it as well; a later page load is the retry.
    vi.doMock('../OnboardingHosts', () => {
      throw new Error('chunk unavailable');
    });
    try {
      vi.resetModules();
      const { OnboardingGate } = await import('../WhatsNewGate');
      prefsState.misc = {};
      const { container } = render(<OnboardingGate />);
      await settle();
      await settle();
      expect(container).toBeEmptyDOMElement();
      expect(screen.queryByTestId('whats-new-host')).toBeNull();
    } finally {
      vi.doUnmock('../OnboardingHosts');
    }
  });

  it('a tour asked for while the What\'s new host is mounted never hides it (two boundaries)', async () => {
    let release: () => void = () => {};
    tourChunk.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { WhatsNewGate, setTourRequest } = await freshGate();
    prefsState.misc = {};
    render(<WhatsNewGate />);
    const host = await screen.findByTestId('whats-new-host');
    act(() => setTourRequest(request('console', 1)));
    await settle();
    // The tour chunk is still loading: its boundary suspends, the welcome's does not.
    expect(screen.queryByTestId('tour-host')).toBeNull();
    expect(screen.getByTestId('whats-new-host')).toBe(host);
    expect(host).toBeVisible();
    release();
    expect(await screen.findByTestId('tour-host')).toBeInTheDocument();
    expect(screen.getByTestId('whats-new-host')).toBe(host);
    expect(host).toBeVisible();
  });
});

describe('where the gate is mounted and what it shares', () => {
  const source = (file: string) => readFileSync(path.resolve(process.cwd(), 'src/soc', file), 'utf8');

  it('sits beside the re-authentication dialog in the shell branch of Boot only', () => {
    const app = source('App.tsx');
    const gate = app.indexOf('<OnboardingGate');
    expect(gate).toBeGreaterThan(-1);
    expect(app.indexOf('<OnboardingGate', gate + 1)).toBe(-1);
    // Round 21 (TOUR-D6): the What's new gate was folded into OnboardingGate.
    expect(app.indexOf('<WhatsNewGate')).toBe(-1);
    // After every early return of Boot: the login, setup error and wizard branches.
    for (const branch of ['return <Login', 'return <CenterSpinner', '<Wizard']) {
      const at = app.lastIndexOf(branch);
      expect(at, branch).toBeGreaterThan(-1);
      expect(gate, branch).toBeGreaterThan(at);
    }
    expect(gate).toBeGreaterThan(app.indexOf('<ReauthDialog'));
  });

  it('stamps the marker when the first-run wizard completes, not on a re-run', () => {
    expect(source('App.tsx')).toMatch(/if \(!forceWizard\) void patchMisc\(\{ whats_new_seen: WHATS_NEW_LATEST \}\)/);
  });

  it('shares one import thunk with the registry route', () => {
    expect(source('registry.tsx')).toMatch(/const WhatsNewPage = React\.lazy\(loadWhatsNew\);/);
    expect(source('whats-new/WhatsNewGate.tsx')).toMatch(/export const loadWhatsNew = \(\) => import\('\.\.\/pages\/WhatsNew'\);/);
    expect(source('pages/WhatsNew.tsx')).toMatch(/export \{ WhatsNewHost \};/);
  });
});

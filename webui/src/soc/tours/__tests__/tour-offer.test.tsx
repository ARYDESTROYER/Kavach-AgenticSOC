/**
 * The one-time tour offer (Round 21 TOUR-D3, SPEC 5.6 "The offer", 12.2): each condition
 * alone keeps it back; shown once, it counts down and marks the tab; its three buttons.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pushedKey, resetWhatsNewOutcome, settleWhatsNew } from '../../onboarding';
import { getTourRequest, setTourRequest, WHATS_NEW_LATEST } from '../../whats-new/WhatsNewGate';
import { OfferToast } from '../OfferToast';
import { advance, env, FAKE_TIMERS, resetEnv, setRoute, sonnerModule } from './harness';

vi.mock('../../prefs', async () => (await import('./harness')).prefsModule);
vi.mock('../../auth', async () => (await import('./harness')).authModule);
vi.mock('../../demo', async () => (await import('./harness')).demoModule);
vi.mock('../../router', async () => (await import('./harness')).routerModule);
vi.mock('@/lib/api', async () => (await import('./harness')).apiModule);
vi.mock('sonner', async () => (await import('./harness')).sonnerModule);
vi.mock('../defs', async () => {
  const f = await import('./fixtures');
  return { TOUR_DEFS: { console: f.consoleDef } };
});

import TourHost, { parseOffer } from '../TourHost';

const custom = () => sonnerModule.toast.custom;

/** Preferences that let the offer show (What's new already current, the stamp present). */
function stamped(extra: Record<string, unknown> = {}) {
  env.prefs.set({ misc: { tours_offer: 'console:3', whats_new_seen: WHATS_NEW_LATEST, ...extra }, loaded: true });
}

beforeEach(() => {
  vi.useFakeTimers(FAKE_TIMERS);
  resetEnv();
  resetWhatsNewOutcome();
  window.sessionStorage.clear();
  custom().mockReset();
  sonnerModule.toast.dismiss.mockReset();
});

afterEach(() => {
  act(() => setTourRequest(null));
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('parseOffer', () => {
  it('reads a catalogue tour with one to three showings left', () => {
    expect(parseOffer('console:3')).toEqual({ id: 'console', left: 3 });
    expect(parseOffer('console:1')).toEqual({ id: 'console', left: 1 });
    for (const bad of ['console:0', 'console:4', 'Console:1', 'nope:1', null, 3]) expect(parseOffer(bad)).toBeNull();
  });
});

describe('the offer', () => {
  it('shows once after 1.5 s, counts down and marks the tab, without moving focus', async () => {
    stamped();
    const page = document.createElement('button');
    document.body.appendChild(page);
    page.focus();
    render(<TourHost />);
    await advance(1000);
    expect(custom()).not.toHaveBeenCalled();
    await advance(1200);
    expect(custom()).toHaveBeenCalledTimes(1);
    expect(custom().mock.calls[0][1]).toEqual({ id: 'tour-offer', duration: Infinity });
    expect(env.patchMisc).toHaveBeenCalledWith({ tours_offer: 'console:2' });
    expect(window.sessionStorage.getItem(pushedKey('ana'))).toBe('1');
    expect(document.activeElement).toBe(page);
    await advance(3000);
    expect(custom()).toHaveBeenCalledTimes(1);
  });

  it('goes once a tour starts, leaving the stamp as it was', async () => {
    stamped();
    render(<TourHost />);
    await advance(2000);
    expect(custom()).toHaveBeenCalledTimes(1);
    env.patchMisc.mockClear();
    act(() => setTourRequest({ id: 'console', seq: 99, invoker: null, resume: false }));
    await advance(50);
    expect(sonnerModule.toast.dismiss).toHaveBeenCalledWith('tour-offer');
    expect(env.patchMisc).not.toHaveBeenCalledWith(expect.objectContaining({ tours_offer: expect.anything() }));
  });

  it('clears the stamp on its last showing', async () => {
    stamped({ tours_offer: 'console:1' });
    render(<TourHost />);
    await advance(2000);
    expect(env.patchMisc).toHaveBeenCalledWith({ tours_offer: null });
  });

  const blockers: [string, () => void][] = [
    ['not loaded', () => env.prefs.set({ misc: { tours_offer: 'console:3', whats_new_seen: WHATS_NEW_LATEST }, loaded: false })],
    ['no stamp', () => env.prefs.set({ misc: { whats_new_seen: WHATS_NEW_LATEST }, loaded: true })],
    ['a bad stamp', () => stamped({ tours_offer: 'console:9' })],
    ['a stored null offer (an older backend)', () => stamped({ tours_offer: null })],
    ['the switch off', () => stamped({ tours_auto: false })],
    ["What's new pending", () => stamped({ whats_new_seen: 'older.update' })],
    ["What's new opened in this tab", () => {
      stamped({ whats_new_seen: 'older.update' });
      settleWhatsNew('opened');
    }],
    ['the tab already pushed', () => {
      stamped();
      window.sessionStorage.setItem(pushedKey('ana'), '1');
    }],
    ['the page is Chat', () => {
      stamped();
      env.route.set({ page: 'chat' });
    }],
    ['a record open', () => {
      stamped();
      env.route.set({ page: 'case_manager', opts: { caseId: 'case-1' } });
    }],
    ['a modal open', () => {
      stamped();
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('data-state', 'open');
      document.body.appendChild(modal);
    }],
  ];

  it.each(blockers)('is kept back by %s', async (_name, setup) => {
    setup();
    render(<TourHost />);
    await advance(4000);
    expect(custom()).not.toHaveBeenCalled();
  });

  it("shows once What's new settled with nothing to show", async () => {
    stamped({ whats_new_seen: 'older.update' });
    render(<TourHost />);
    await advance(2000);
    expect(custom()).not.toHaveBeenCalled();
    settleWhatsNew('nothing');
    await advance(1100);
    expect(custom()).toHaveBeenCalledTimes(1);
  });

  it("waits for the next page load when What's new never settles", async () => {
    stamped({ whats_new_seen: 'older.update' });
    render(<TourHost />);
    await advance(10_500);
    settleWhatsNew('nothing');
    await advance(2000);
    expect(custom()).not.toHaveBeenCalled();
  });

  it('shows on another page once the person leaves Chat', async () => {
    stamped();
    env.route.set({ page: 'chat' });
    render(<TourHost />);
    await advance(2000);
    expect(custom()).not.toHaveBeenCalled();
    setRoute('overview');
    await advance(1100);
    expect(custom()).toHaveBeenCalledTimes(1);
  });

  it('a stamp written after the preferences were read shows nothing until the next load', async () => {
    env.prefs.set({ misc: { whats_new_seen: WHATS_NEW_LATEST }, loaded: true });
    render(<TourHost />);
    // The server stamped the offer on setup completion; this session never reads it again.
    await advance(4000);
    expect(custom()).not.toHaveBeenCalled();
  });
});

describe('the offer toast buttons', () => {
  it('Take the tour clears the stamp and starts the tour', async () => {
    const patchMisc = vi.fn(async () => true);
    const dismiss = vi.fn();
    render(<OfferToast tour="console" patchMisc={patchMisc} dismiss={dismiss} />);
    expect(screen.getByRole('heading', { name: 'Take a tour of the Console' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Take the tour' }));
    await advance(10);
    expect(dismiss).toHaveBeenCalled();
    expect(patchMisc).toHaveBeenCalledWith({ tours_offer: null });
    expect(getTourRequest()).toMatchObject({ id: 'console', resume: false });
  });

  it("Don\u2019t show again clears the stamp and turns the switch off; Not now writes nothing", () => {
    const patchMisc = vi.fn(async () => true);
    const dismiss = vi.fn();
    render(<OfferToast tour="console" patchMisc={patchMisc} dismiss={dismiss} />);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(patchMisc).not.toHaveBeenCalled();
    expect(dismiss).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Don\u2019t show again' }));
    expect(patchMisc).toHaveBeenCalledWith({ tours_offer: null, tours_auto: false });
  });
});

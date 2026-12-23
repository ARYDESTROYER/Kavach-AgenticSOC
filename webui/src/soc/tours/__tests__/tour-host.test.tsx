/**
 * The tour host (Round 21 TOUR SPEC 5.6, 12.2) on fixture definitions: focus, keys, the
 * modal rule, the view rule, pause and resume, the marker, opening a case, a guard that
 * keeps the page, StrictMode and the requests it makes.
 */
import * as React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setTourRequest, getTourRequest } from '../../whats-new/OnboardingHosts';
import { progressKey, seenMirrorKey } from '../storage';
import { SHEET_QUERY } from '../TourSheet';
import { addAnchor, placeAt } from './fixtures';
import { advance, env, FAKE_TIMERS, personNavigates, resetEnv, setRoute, sonnerModule } from './harness';

vi.mock('../../prefs', async () => (await import('./harness')).prefsModule);
vi.mock('../../auth', async () => (await import('./harness')).authModule);
vi.mock('../../demo', async () => (await import('./harness')).demoModule);
vi.mock('../../router', async () => (await import('./harness')).routerModule);
vi.mock('@/lib/api', async () => (await import('./harness')).apiModule);
vi.mock('sonner', async () => (await import('./harness')).sonnerModule);
vi.mock('../defs', async () => {
  const f = await import('./fixtures');
  return {
    TOUR_DEFS: {
      console: f.consoleDef,
      'case-manager': f.triageDef,
      runbooks: f.runbooksDef,
      hunts: f.huntsDef,
      chat: f.chatDef,
      sources: f.sourcesDef,
    },
  };
});

import TourHost from '../TourHost';

let seq = 0;
function ask(id: string, opts: { invoker?: HTMLElement | null; resume?: boolean } = {}) {
  seq += 1;
  act(() => setTourRequest({ id, seq, invoker: opts.invoker ?? null, resume: Boolean(opts.resume) }));
}

const step = () => document.querySelector<HTMLElement>('[data-tour-step]');
const heading = () => step()?.querySelector('h2') ?? null;
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  vi.useFakeTimers(FAKE_TIMERS);
  resetEnv();
  window.sessionStorage.clear();
  window.localStorage.clear();
  sonnerModule.toast.message.mockReset();
  sonnerModule.toast.error.mockReset();
});

afterEach(() => {
  act(() => setTourRequest(null));
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('a started tour', () => {
  it('shows a non-modal step, focuses its heading and draws the ring under it', async () => {
    addAnchor('fx.one');
    render(<TourHost />);
    ask('console');
    await advance(50);
    const card = step();
    expect(card).not.toBeNull();
    expect(card).toHaveAttribute('role', 'dialog');
    expect(card).not.toHaveAttribute('aria-modal');
    expect(card).not.toHaveAttribute('data-state');
    expect(card?.className).toContain('z-[42]');
    expect(document.querySelector('[data-tour-spotlight]')?.className).toContain('z-[41]');
    expect(heading()).toHaveTextContent('Title console.one');
    expect(document.activeElement).toBe(heading());
    expect(card).toHaveTextContent('Get to know the Console \u00b7 Step 1 of 3');
    expect(JSON.parse(window.sessionStorage.getItem(progressKey('ana')) ?? 'null')).toEqual({
      id: 'console',
      version: 1,
      step: 'console.one',
    });
  });

  it('moves focus on Next and Back, and skips a missing optional step', async () => {
    addAnchor('fx.one');
    addAnchor('fx.three');
    render(<TourHost />);
    ask('console');
    await advance(50);
    fireEvent.click(button('Next'));
    // fx.two never appears: after the four seconds it is removed.
    await advance(4200);
    expect(heading()).toHaveTextContent('Title console.three');
    expect(step()).toHaveTextContent('Step 2 of 2');
    expect(document.activeElement).toBe(heading());
    fireEvent.click(button('Back'));
    await advance(50);
    expect(heading()).toHaveTextContent('Title console.one');
    expect(document.activeElement).toBe(heading());
  });

  it('keeps the card and marks its buttons busy while the next step is pending, naming no page on this page', async () => {
    addAnchor('fx.one');
    render(<TourHost />);
    ask('console');
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(100);
    expect(heading()).toHaveTextContent('Title console.one');
    expect(button('Next')).toHaveAttribute('aria-disabled', 'true');
    expect(step()).not.toHaveAttribute('aria-busy');
    // Review TX-2: a wait on the page the person is on opens nothing, so no opening line.
    await advance(400);
    expect(button('Next')).toHaveAttribute('aria-disabled', 'true');
    expect(step()).not.toHaveAttribute('aria-busy');
    expect(step()?.querySelector('[data-tour-opening]')).toBeNull();
  });

  it('names the page while a case the tour opened is on its way', async () => {
    addAnchor('fx.queue');
    addAnchor('cm.queue-row', { top: 300, left: 0, width: 400, height: 40 }, { 'data-case-id': 'case-0007' });
    env.route.set({ page: 'case_manager' });
    render(<TourHost />);
    ask('case-manager');
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(100);
    expect(step()).not.toHaveAttribute('aria-busy');
    await advance(150);
    expect(step()).toHaveAttribute('aria-busy', 'true');
    expect(step()?.querySelector('[data-tour-opening]')?.textContent).toMatch(/^Opening .+\u2026$/);
    addAnchor('fx.meta');
    await advance(50);
    expect(heading()).toHaveTextContent('Title case-manager.meta');
    expect(step()?.querySelector('[data-tour-opening]')).toBeNull();
  });

  it('shows a required step with no anchor centred, with the missing line', async () => {
    addAnchor('fx.one');
    render(<TourHost />);
    ask('console');
    await advance(50);
    fireEvent.click(button('Next'));
    addAnchor('fx.two');
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(4200);
    expect(heading()).toHaveTextContent('Title console.three');
    expect(step()).toHaveTextContent('This part is not on screen right now.');
    expect(document.querySelector('[data-tour-spotlight]')).toBeNull();
  });
});

describe('keys', () => {
  it('ends on Escape inside the step, which no document listener sees', async () => {
    addAnchor('fx.one');
    const seen = vi.fn();
    document.addEventListener('keydown', seen);
    render(<TourHost />);
    ask('console');
    await advance(50);
    fireEvent.keyDown(heading() as HTMLElement, { key: 'Escape' });
    await advance(10);
    expect(step()).toBeNull();
    expect(seen).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(progressKey('ana'))).toBeNull();
    document.removeEventListener('keydown', seen);
  });

  it('leaves Escape and the arrows outside the step to the page', async () => {
    addAnchor('fx.one');
    const page = document.createElement('button');
    document.body.appendChild(page);
    const events: KeyboardEvent[] = [];
    const listener = (e: KeyboardEvent) => events.push(e);
    document.addEventListener('keydown', listener);
    render(<TourHost />);
    ask('console');
    await advance(50);
    fireEvent.keyDown(page, { key: 'Escape' });
    fireEvent.keyDown(page, { key: 'ArrowRight' });
    await advance(50);
    expect(events.map((e) => [e.key, e.defaultPrevented])).toEqual([
      ['Escape', false],
      ['ArrowRight', false],
    ]);
    expect(heading()).toHaveTextContent('Title console.one');
    document.removeEventListener('keydown', listener);
  });

  it('moves with the arrows inside the step, never with a modifier held', async () => {
    addAnchor('fx.one');
    addAnchor('fx.two');
    render(<TourHost />);
    ask('console');
    await advance(50);
    fireEvent.keyDown(heading() as HTMLElement, { key: 'ArrowRight', altKey: true });
    await advance(50);
    expect(heading()).toHaveTextContent('Title console.one');
    fireEvent.keyDown(heading() as HTMLElement, { key: 'ArrowRight' });
    await advance(50);
    expect(heading()).toHaveTextContent('Title console.two');
    fireEvent.keyDown(heading() as HTMLElement, { key: 'ArrowLeft' });
    await advance(50);
    expect(heading()).toHaveTextContent('Title console.one');
  });
});

describe('focus return', () => {
  it('returns to the invoker, else the first focus holder, else the main region', async () => {
    addAnchor('fx.one');
    const invoker = document.createElement('button');
    const holder = document.createElement('button');
    const main = document.createElement('main');
    main.id = 'socMain';
    main.tabIndex = -1;
    document.body.append(invoker, holder, main);
    render(<TourHost />);

    ask('console', { invoker });
    await advance(50);
    fireEvent.click(button('Close the tour'));
    await advance(10);
    expect(document.activeElement).toBe(invoker);

    holder.focus();
    ask('console');
    await advance(50);
    fireEvent.click(button('Close the tour'));
    await advance(10);
    expect(document.activeElement).toBe(holder);

    (document.activeElement as HTMLElement | null)?.blur();
    holder.remove();
    ask('console');
    await advance(50);
    fireEvent.click(button('Close the tour'));
    await advance(10);
    expect(document.activeElement).toBe(main);
    expect(getTourRequest()).toBeNull();
  });
});

describe('dialogs', () => {
  it('hides under a modal dialog and shows again without moving focus', async () => {
    addAnchor('fx.one');
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    render(<TourHost />);
    ask('console');
    await advance(50);
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('data-state', 'open');
    document.body.appendChild(modal);
    await advance(600);
    expect(step()).toBeNull();
    modal.remove();
    outside.focus();
    await advance(600);
    expect(heading()).toHaveTextContent('Title console.one');
    expect(document.activeElement).toBe(outside);
  });

  it('stays under a popover, a case sheet and its own step', async () => {
    addAnchor('fx.one');
    render(<TourHost />);
    ask('console');
    await advance(50);
    const wrap = document.createElement('div');
    wrap.setAttribute('data-radix-popper-content-wrapper', '');
    wrap.innerHTML = '<div role="dialog" data-state="open"></div>';
    const sheet = document.createElement('div');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('data-state', 'open');
    sheet.setAttribute('data-case-sheet', '');
    document.body.append(wrap, sheet);
    await advance(1200);
    expect(step()).not.toBeNull();
  });
});

describe('the view rule', () => {
  it('goes to the bare list for a list tour opened on a record or another tab', async () => {
    env.route.set({ page: 'runbooks', opts: { id: 'phishing' } });
    render(<TourHost />);
    ask('runbooks');
    await advance(10);
    expect(env.navigate).toHaveBeenCalledWith('runbooks', undefined);

    env.navigate.mockClear();
    act(() => setTourRequest(null));
    setRoute('hunts', { tab: 'leads' });
    ask('hunts');
    await advance(10);
    expect(env.navigate).toHaveBeenCalledWith('hunts', undefined);
  });

  it('keeps a selected Hunts report, an open case and an open conversation', async () => {
    addAnchor('fx.tabs');
    env.route.set({ page: 'hunts', opts: { tab: 'reports', run: 'r1' } });
    render(<TourHost />);
    ask('hunts');
    await advance(50);
    expect(env.navigate).not.toHaveBeenCalled();

    act(() => setTourRequest(null));
    addAnchor('fx.queue');
    setRoute('case_manager', { caseId: 'case-0001' });
    ask('case-manager');
    await advance(50);
    expect(env.navigate).not.toHaveBeenCalled();

    act(() => setTourRequest(null));
    addAnchor('fx.ask');
    setRoute('chat', { conversationId: 'c1' });
    ask('chat');
    await advance(50);
    expect(env.navigate).not.toHaveBeenCalled();
  });

  it('opens its page for a page tour started elsewhere', async () => {
    addAnchor('fx.queue');
    render(<TourHost />);
    ask('case-manager');
    await advance(300);
    expect(env.navigate).toHaveBeenCalledWith('case_manager', undefined);
    expect(heading()).toHaveTextContent('Title case-manager.queue');
  });
});

describe('pause and resume', () => {
  it('pauses on a page change the tour did not make, keeping the step', async () => {
    addAnchor('fx.queue');
    env.route.set({ page: 'case_manager' });
    render(<TourHost />);
    ask('case-manager');
    await advance(50);
    personNavigates('logs');
    await advance(10);
    expect(step()).toBeNull();
    expect(sonnerModule.toast.message).toHaveBeenCalledWith('Tour paused', {
      description: 'Resume it from the Help Center or search.',
    });
    expect(JSON.parse(window.sessionStorage.getItem(progressKey('ana')) ?? 'null')).toMatchObject({
      id: 'case-manager',
      step: 'case-manager.queue',
    });
    expect(getTourRequest()).toBeNull();
  });

  it('pauses a list tour on leaving the list view, but not on selecting a Hunts day', async () => {
    addAnchor('fx.tabs');
    env.route.set({ page: 'hunts' });
    render(<TourHost />);
    ask('hunts');
    await advance(50);
    personNavigates('hunts', { tab: 'reports', run: 'r2' });
    await advance(10);
    expect(step()).not.toBeNull();
    personNavigates('hunts', { tab: 'metrics' });
    await advance(10);
    expect(step()).toBeNull();
    expect(sonnerModule.toast.message).toHaveBeenCalledWith('Tour paused', expect.anything());
  });

  it('resumes at the kept step and returns to the list', async () => {
    addAnchor('fx.figures');
    addAnchor('fx.library');
    window.sessionStorage.setItem(progressKey('ana'), JSON.stringify({ id: 'runbooks', version: 1, step: 'runbooks.library' }));
    env.route.set({ page: 'runbooks', opts: { id: 'phishing' } });
    render(<TourHost />);
    ask('runbooks', { resume: true });
    await advance(300);
    expect(env.navigate).toHaveBeenCalledWith('runbooks', undefined);
    expect(heading()).toHaveTextContent('Title runbooks.library');
  });
});

describe('the marker', () => {
  async function finishRunbooks() {
    addAnchor('fx.figures');
    addAnchor('fx.library');
    env.route.set({ page: 'runbooks' });
    render(<TourHost />);
    ask('runbooks');
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(50);
    fireEvent.click(button('Done'));
    await advance(10);
  }

  it('reads the account first and keeps an entry another tab saved', async () => {
    env.accountSeen = ['console.1'];
    await finishRunbooks();
    expect(env.patchMisc).toHaveBeenCalledWith({ tours_seen: ['console.1', 'runbooks.1'] });
    expect(window.sessionStorage.getItem(progressKey('ana'))).toBeNull();
  });

  it('keeps the marker in this browser when the preferences were not read', async () => {
    env.prefs.set({ misc: {}, loaded: false });
    await finishRunbooks();
    expect(env.patchMisc).not.toHaveBeenCalledWith(expect.objectContaining({ tours_seen: expect.anything() }));
    expect(JSON.parse(window.localStorage.getItem(seenMirrorKey('ana')) ?? '[]')).toEqual(['runbooks.1']);
  });

  it('writes nothing when the tour is closed early', async () => {
    addAnchor('fx.figures');
    env.route.set({ page: 'runbooks' });
    render(<TourHost />);
    ask('runbooks');
    await advance(50);
    fireEvent.click(button('Close the tour'));
    await advance(10);
    expect(env.patchMisc).not.toHaveBeenCalled();
  });
});

describe('opening a case', () => {
  function queue(ids: string[]) {
    addAnchor('fx.queue');
    ids.forEach((id, i) => addAnchor('cm.queue-row', { top: 300 + i * 50, left: 0, width: 400, height: 40 }, { 'data-case-id': id }));
  }

  it('opens the first queue row through the router on Next', async () => {
    queue(['case-0007', 'case-0008']);
    env.route.set({ page: 'case_manager' });
    render(<TourHost />);
    ask('case-manager');
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(50);
    fireEvent.click(button('Next'));
    expect(env.navigate).toHaveBeenCalledWith('case_manager', { caseId: 'case-0007' });
    addAnchor('fx.meta');
    await advance(50);
    expect(heading()).toHaveTextContent('Title case-manager.meta');
  });

  it('ignores an invalid case id and drops the steps that need a case', async () => {
    queue(['not a case id!']);
    env.route.set({ page: 'case_manager' });
    render(<TourHost />);
    ask('case-manager');
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(50);
    expect(step()).toHaveTextContent('Step 2 of 4');
    fireEvent.click(button('Next'));
    await advance(10);
    expect(env.navigate).not.toHaveBeenCalledWith('case_manager', expect.objectContaining({ caseId: expect.anything() }));
    expect(step()).toBeNull();
  });

  it('advances quietly when the person opens a case', async () => {
    queue(['case-0007']);
    addAnchor('fx.meta');
    const elsewhere = document.createElement('button');
    document.body.appendChild(elsewhere);
    env.route.set({ page: 'case_manager' });
    render(<TourHost />);
    ask('case-manager');
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(50);
    elsewhere.focus();
    personNavigates('case_manager', { caseId: 'case-0007' });
    await advance(50);
    expect(heading()).toHaveTextContent('Title case-manager.meta');
    expect(document.activeElement).toBe(elsewhere);
  });

  it('ends the triage tour on the queue step when there are no cases', async () => {
    addAnchor('fx.queue');
    addAnchor('fx.empty');
    env.route.set({ page: 'case_manager' });
    render(<TourHost />);
    ask('case-manager');
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(400);
    expect(heading()).toHaveTextContent('Cases appear here');
    expect(step()).toHaveTextContent('Step 2 of 2');
    expect(button('Done')).toBeInTheDocument();
  });
});

describe('a guard that keeps the page', () => {
  it('ends the tour blocked with a toast', async () => {
    env.guard = true;
    render(<TourHost />);
    ask('case-manager');
    await advance(600);
    expect(step()).toBeNull();
    document.querySelector('[data-testid="guard"]')?.remove();
    await advance(1600);
    expect(sonnerModule.toast.message).toHaveBeenCalledWith('The tour did not start', {
      description: 'Save or discard your changes on this page, then start the tour again.',
    });
    expect(getTourRequest()).toBeNull();
  });
});

describe('mounting', () => {
  it('keeps the request across a StrictMode remount and clears it on a real unmount', async () => {
    addAnchor('fx.one');
    ask('console');
    const { unmount } = render(
      <React.StrictMode>
        <TourHost />
      </React.StrictMode>,
    );
    await advance(50);
    expect(getTourRequest()).not.toBeNull();
    expect(step()).not.toBeNull();
    unmount();
    await advance(10);
    expect(getTourRequest()).toBeNull();
  });

  it('makes no request except the preference read and writes', async () => {
    env.accountSeen = [];
    addAnchor('fx.one');
    addAnchor('fx.two');
    addAnchor('fx.three');
    render(<TourHost />);
    ask('console');
    for (let i = 0; i < 3; i += 1) {
      await advance(50);
      fireEvent.click(button(i < 2 ? 'Next' : 'Done'));
    }
    await advance(10);
    expect(new Set(env.apiAccess)).toEqual(new Set(['prefs']));
  });

  it('ignores a request for an unknown or unavailable tour', async () => {
    render(<TourHost />);
    ask('nope');
    await advance(10);
    expect(getTourRequest()).toBeNull();
    env.grants = new Set();
    ask('logs');
    await advance(10);
    expect(getTourRequest()).toBeNull();
    expect(step()).toBeNull();
  });
});

describe('review fixes', () => {
  it('shows a step with no anchor at once, centred, without the missing line (TX-1)', async () => {
    env.route.set({ page: 'sources' });
    render(<TourHost />);
    ask('sources');
    await advance(50);
    expect(heading()).toHaveTextContent('Title sources.welcome');
    expect(step()).not.toHaveTextContent('This part is not on screen right now.');
    expect(document.querySelector('[data-tour-spotlight]')).toBeNull();
    expect(document.activeElement).toBe(heading());
  });

  it('re-shows a missing step after a modal dialog without holding its buttons again (TX-2)', async () => {
    addAnchor('fx.one');
    addAnchor('fx.two');
    render(<TourHost />);
    ask('console');
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(4200);
    expect(step()).toHaveTextContent('This part is not on screen right now.');
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('data-state', 'open');
    document.body.appendChild(modal);
    await advance(600);
    expect(step()).toBeNull();
    modal.remove();
    await advance(600);
    expect(heading()).toHaveTextContent('Title console.three');
    expect(button('Done')).not.toHaveAttribute('aria-disabled');
    expect(step()?.querySelector('[data-tour-opening]')).toBeNull();
  });

  it('moves the ring when its anchor moves without resizing (TX-3)', async () => {
    const el = addAnchor('fx.one', { top: 200, left: 300, width: 120, height: 40 });
    render(<TourHost />);
    ask('console');
    await advance(50);
    const ring = () => document.querySelector<HTMLElement>('[data-tour-spotlight]');
    expect(ring()?.style.transform).toMatch(/^translate\(296px, /);
    placeAt(el, { top: 200, left: 60, width: 120, height: 40 });
    await advance(50);
    expect(ring()?.style.transform).toMatch(/^translate\(56px, /);
  });

  it('ends a running tour cleanly when a request with no steps arrives (R2)', async () => {
    addAnchor('fx.one');
    const invoker = document.createElement('button');
    document.body.appendChild(invoker);
    render(<TourHost />);
    ask('console', { invoker });
    await advance(50);
    expect(document.activeElement).toBe(heading());
    // Search logs is available but has no steps for this viewer.
    ask('logs');
    await advance(50);
    expect(step()).toBeNull();
    expect(document.activeElement).toBe(invoker);
    expect(window.sessionStorage.getItem(progressKey('ana'))).toBeNull();
    expect(getTourRequest()).toBeNull();
    // Nothing is left behind: a dialog opening and closing starts nothing.
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('data-state', 'open');
    document.body.appendChild(modal);
    await advance(600);
    modal.remove();
    await advance(600);
    expect(step()).toBeNull();
  });

  it('returns focus to what held it when the first step opened, not when it was asked (R3)', async () => {
    const asked = document.createElement('button');
    const settled = document.createElement('button');
    document.body.append(asked, settled);
    render(<TourHost />);
    asked.focus();
    ask('console');
    await advance(50);
    // The control that asked was in a closing layer; focus went back to its trigger.
    asked.remove();
    settled.focus();
    addAnchor('fx.one');
    await advance(50);
    expect(document.activeElement).toBe(heading());
    fireEvent.click(button('Close the tour'));
    await advance(10);
    expect(document.activeElement).toBe(settled);
  });

  it("records the paused tour's step over another tour's progress (R5)", async () => {
    window.sessionStorage.setItem(progressKey('ana'), JSON.stringify({ id: 'console', version: 1, step: 'console.two' }));
    env.route.set({ page: 'runbooks' });
    render(<TourHost />);
    ask('runbooks');
    await advance(50);
    // The first anchor has not appeared yet when the person leaves.
    expect(step()).toBeNull();
    personNavigates('logs');
    await advance(10);
    expect(sonnerModule.toast.message).toHaveBeenCalledWith('Tour paused', expect.anything());
    expect(JSON.parse(window.sessionStorage.getItem(progressKey('ana')) ?? 'null')).toEqual({
      id: 'runbooks',
      version: 1,
      step: 'runbooks.figures',
    });
  });

  it('pauses, not blocks, when the person moves soon after the tour opened its list (R7)', async () => {
    env.route.set({ page: 'runbooks', opts: { id: 'phishing' } });
    render(<TourHost />);
    ask('runbooks');
    await advance(30);
    personNavigates('overview');
    await advance(1600);
    expect(sonnerModule.toast.message).toHaveBeenCalledWith('Tour paused', expect.anything());
    expect(sonnerModule.toast.message).not.toHaveBeenCalledWith('The tour did not start', expect.anything());
  });

  it('chains to the next tour on Next tour, writing the marker and keeping the invoker (R7)', async () => {
    addAnchor('fx.one');
    addAnchor('fx.two');
    addAnchor('fx.three');
    addAnchor('fx.queue');
    const invoker = document.createElement('button');
    document.body.appendChild(invoker);
    render(<TourHost />);
    ask('console', { invoker });
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(50);
    fireEvent.click(button('Next tour: Triage a case'));
    await advance(50);
    expect(env.patchMisc).toHaveBeenCalledWith({ tours_seen: ['console.1'] });
    expect(getTourRequest()).toMatchObject({ id: 'case-manager', invoker });
    await advance(300);
    expect(env.navigate).toHaveBeenCalledWith('case_manager', undefined);
    expect(heading()).toHaveTextContent('Title case-manager.queue');
  });

  it('draws the ring without the dim in the sheet layout (R7)', async () => {
    const spy = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === SHEET_QUERY,
          media: query,
          onchange: null,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          addListener: () => undefined,
          removeListener: () => undefined,
          dispatchEvent: () => false,
        }) as MediaQueryList,
    );
    try {
      addAnchor('fx.one');
      render(<TourHost />);
      ask('console');
      await advance(50);
      const ring = document.querySelector('[data-tour-spotlight]');
      expect(ring).not.toBeNull();
      expect(ring?.className).not.toContain('shadow-');
      expect(step()?.className).toContain('bottom-0');
    } finally {
      spy.mockRestore();
    }
  });
});

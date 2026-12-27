/**
 * The tour host after the part 2 review (Round 21 TOUR, AS-BUILT "Part 2 review"): how long a
 * step waits (an optional step gives up soon once the page has settled, the clock waits for the
 * routed page), a missing step placed once its anchor appears, the live region for a step reached
 * without a focus move, a triage tour started with a case open and the queue out of sight, the
 * Sources first run, the phone sheet docked under the top bar, the card clear of the top bar and
 * the panel revealed with its body. Its own fixture tours, so the engine suite's stay as they are.
 */
import * as React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setTourRequest } from '../../whats-new/OnboardingHosts';
import { SHEET_QUERY } from '../TourSheet';
import { addAnchor, placeAt } from './fixtures';
import { advance, env, FAKE_TIMERS, personNavigates, resetEnv, sonnerModule } from './harness';

vi.mock('../../prefs', async () => (await import('./harness')).prefsModule);
vi.mock('../../auth', async () => (await import('./harness')).authModule);
vi.mock('../../demo', async () => (await import('./harness')).demoModule);
vi.mock('../../router', async () => (await import('./harness')).routerModule);
vi.mock('@/lib/api', async () => (await import('./harness')).apiModule);
vi.mock('sonner', async () => (await import('./harness')).sonnerModule);
vi.mock('../defs', async () => {
  const { step } = await import('./fixtures');
  return {
    TOUR_DEFS: {
      console: {
        id: 'console',
        steps: [
          step('console.one', { anchor: 'fx.one' }),
          step('console.opt', { anchor: 'fx.opt', optional: true }),
          step('console.req', { anchor: 'fx.req' }),
          step('console.side', { anchor: 'fx.side', side: 'left' }),
        ],
      },
      'case-manager': {
        id: 'case-manager',
        steps: [
          step('case-manager.scopes', { anchor: 'fx.scopes' }),
          step('case-manager.open', {
            anchor: 'cm.queue-row',
            fallbacks: ['fx.empty'],
            opensCase: true,
            variants: { fallback: { title: 'Cases appear here', body: 'When cases arrive, each one is a row here.' } },
          }),
          step('case-manager.meta', { anchor: 'fx.meta', needsCase: true }),
          step('case-manager.tabs', { anchor: 'fx.tabs', needsCase: true }),
        ],
      },
      sources: {
        id: 'sources',
        steps: [
          step('sources.figures', {
            anchor: 'fx.figures',
            fallbacks: ['fx.first-run'],
            variants: { fallback: { title: 'Connect your first source', body: 'Nothing is connected yet.' } },
          }),
          step('sources.list', { anchor: 'fx.list', optional: true, needsAnchorOf: 'sources.figures' }),
          step('sources.page', { anchor: 'fx.link', optional: true, needsAnchorOf: 'sources.figures' }),
          step('sources.add', { anchor: 'fx.add', optional: true }),
        ],
      },
    },
  };
});

import TourHost from '../TourHost';

let seq = 1000;
function ask(id: string) {
  seq += 1;
  act(() => setTourRequest({ id, seq, invoker: null, resume: false }));
}

const step = () => document.querySelector<HTMLElement>('[data-tour-step]');
const heading = () => step()?.querySelector('h2') ?? null;
const button = (name: string) => screen.getByRole('button', { name });
const ring = () => document.querySelector<HTMLElement>('[data-tour-spotlight]');
const live = () => document.querySelector<HTMLElement>('[data-tour-announce]');

/** A main region, as the shell draws it, for the loading and busy checks. */
function main(): HTMLElement {
  const el = document.createElement('main');
  el.id = 'socMain';
  document.body.appendChild(el);
  return el;
}

/** Give every element a measured size (jsdom lays nothing out). */
function measure(width: number, height: number) {
  const w = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width);
  const h = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(height);
  return () => {
    w.mockRestore();
    h.mockRestore();
  };
}

function sheetLayout() {
  return vi.spyOn(window, 'matchMedia').mockImplementation(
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
}

beforeEach(() => {
  vi.useFakeTimers(FAKE_TIMERS);
  resetEnv();
  window.sessionStorage.clear();
  window.localStorage.clear();
  sonnerModule.toast.message.mockReset();
});

afterEach(() => {
  act(() => setTourRequest(null));
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('how long a step waits (TR2-C2, TX2-2)', () => {
  it('gives up on an optional step a second and a half after the page settled', async () => {
    main();
    addAnchor('fx.one');
    addAnchor('fx.req');
    render(<TourHost />);
    ask('console');
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(1300);
    expect(heading()).toHaveTextContent('Title console.one');
    await advance(300);
    expect(heading()).toHaveTextContent('Title console.req');
    expect(step()).toHaveTextContent('Step 2 of 3');
  });

  it('waits the full four seconds for an optional step while a region of the page is loading', async () => {
    const region = main();
    const busy = document.createElement('div');
    busy.setAttribute('aria-busy', 'true');
    region.appendChild(busy);
    addAnchor('fx.one');
    addAnchor('fx.req');
    render(<TourHost />);
    ask('console');
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(2500);
    expect(heading()).toHaveTextContent('Title console.one');
    // The region loaded and drew the step's anchor.
    busy.remove();
    addAnchor('fx.opt');
    await advance(50);
    expect(heading()).toHaveTextContent('Title console.opt');
  });

  it('starts the wait once the routed page has drawn', async () => {
    const region = main();
    const fallback = document.createElement('div');
    fallback.setAttribute('data-route-fallback', 'sources');
    region.appendChild(fallback);
    env.route.set({ page: 'sources' });
    render(<TourHost />);
    ask('sources');
    await advance(6000);
    expect(step()).toBeNull();
    fallback.remove();
    await advance(1000);
    expect(step()).toBeNull();
    addAnchor('fx.figures');
    await advance(50);
    expect(heading()).toHaveTextContent('Title sources.figures');
    expect(step()).not.toHaveTextContent('This part is not on screen right now.');
  });

  it('places a step shown as missing once its anchor appears, keeping focus and the element', async () => {
    main();
    addAnchor('fx.one');
    render(<TourHost />);
    ask('console');
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(5600);
    expect(heading()).toHaveTextContent('Title console.req');
    expect(step()).toHaveTextContent('This part is not on screen right now.');
    expect(ring()).toBeNull();
    const card = step();
    const title = heading();
    expect(document.activeElement).toBe(title);
    addAnchor('fx.req', { top: 300, left: 300, width: 120, height: 40 });
    await advance(600);
    expect(step()).toBe(card);
    expect(step()).not.toHaveTextContent('This part is not on screen right now.');
    expect(ring()).not.toBeNull();
    expect(document.activeElement).toBe(title);
    expect(live()?.textContent).toBe('');
  });
});

describe('the triage tour and an open case', () => {
  function queueRows() {
    addAnchor('cm.queue-row', { top: 300, left: 0, width: 400, height: 40 }, { 'data-case-id': 'case-0007' });
  }

  it('starts at the case when the queue is not on screen beside it (TR2-C3)', async () => {
    // Below the side-by-side width the case replaces the queue: its anchors have no box.
    addAnchor('fx.scopes', { top: 0, left: 0, width: 0, height: 0 });
    addAnchor('fx.meta');
    env.route.set({ page: 'case_manager', opts: { caseId: 'case-0007' } });
    render(<TourHost />);
    ask('case-manager');
    await advance(50);
    expect(heading()).toHaveTextContent('Title case-manager.meta');
    expect(step()).toHaveTextContent('Step 1 of 2');
  });

  it('keeps the queue steps when the queue is beside the case, and with no case open', async () => {
    addAnchor('fx.scopes');
    addAnchor('fx.meta');
    env.route.set({ page: 'case_manager', opts: { caseId: 'case-0007' } });
    render(<TourHost />);
    ask('case-manager');
    await advance(50);
    expect(heading()).toHaveTextContent('Title case-manager.scopes');
    expect(step()).toHaveTextContent('Step 1 of 4');
  });

  it('announces the step the person reached by opening a case, which moves no focus (TX2-9)', async () => {
    addAnchor('fx.scopes');
    queueRows();
    addAnchor('fx.meta');
    env.route.set({ page: 'case_manager' });
    render(<TourHost />);
    ask('case-manager');
    await advance(50);
    expect(live()).toHaveAttribute('role', 'status');
    expect(live()?.textContent).toBe('');
    fireEvent.click(button('Next'));
    await advance(50);
    expect(live()?.textContent).toBe('');
    personNavigates('case_manager', { caseId: 'case-0007' });
    await advance(50);
    expect(heading()).toHaveTextContent('Title case-manager.meta');
    expect(live()?.textContent).toBe('Triage a case \u00b7 Step 3 of 4. Title case-manager.meta');
    // Next moves focus, so the region falls quiet again.
    addAnchor('fx.tabs');
    fireEvent.click(button('Next'));
    await advance(50);
    expect(live()?.textContent).toBe('');
  });
});

describe('the Sources tour on a first run (TR2-C2)', () => {
  it('goes from the first-run panel to Add source, with no wait for the list', async () => {
    main();
    addAnchor('fx.first-run');
    addAnchor('fx.add');
    env.route.set({ page: 'sources' });
    render(<TourHost />);
    ask('sources');
    await advance(400);
    expect(heading()).toHaveTextContent('Connect your first source');
    expect(step()).toHaveTextContent('Step 1 of 2');
    fireEvent.click(button('Next'));
    await advance(50);
    expect(heading()).toHaveTextContent('Title sources.add');
  });
});

describe('where the step goes', () => {
  it('docks the phone sheet under the top bar when its target is at the foot of the page (TX2-1)', async () => {
    sheetLayout();
    measure(390, 300);
    const low = addAnchor('fx.one', { top: 700, left: 0, width: 390, height: 60 });
    render(<TourHost />);
    ask('console');
    await advance(50);
    expect(step()).toHaveAttribute('data-tour-dock', 'top');
    expect(step()?.className).toContain('top-14');
    // The same step with its target higher up: the sheet stays at the bottom.
    placeAt(low, { top: 120, left: 0, width: 390, height: 60 });
    await advance(50);
    expect(step()).toHaveAttribute('data-tour-dock', 'bottom');
  });

  it('keeps the desktop card clear of the top bar for a target below it (TX2-3)', async () => {
    measure(360, 200);
    addAnchor('fx.one');
    addAnchor('fx.req');
    addAnchor('fx.side', { top: 70, left: 700, width: 200, height: 40 });
    render(<TourHost />);
    ask('console');
    await advance(50);
    fireEvent.click(button('Next'));
    await advance(1600);
    fireEvent.click(button('Next'));
    await advance(50);
    expect(heading()).toHaveTextContent('Title console.side');
    // Side left, centred on the target, would rise to y = -10; it stops 16px under the bar.
    expect(step()?.style.transform).toBe('translate(328px, 72px)');
  });

  it('reveals the whole panel an anchor names, not only its title row (TX2-4)', async () => {
    const panel = addAnchor('fx.one', { top: 600, left: 100, width: 600, height: 400 }, { 'data-panel': '' });
    const row = document.createElement('div');
    row.setAttribute('data-panel-title-row', '');
    panel.appendChild(row);
    placeAt(row, { top: 600, left: 100, width: 600, height: 40 });
    const panelScroll = vi.fn();
    const rowScroll = vi.fn();
    Object.defineProperty(panel, 'scrollIntoView', { configurable: true, value: panelScroll });
    Object.defineProperty(row, 'scrollIntoView', { configurable: true, value: rowScroll });
    render(<TourHost />);
    ask('console');
    await advance(50);
    expect(panelScroll).toHaveBeenCalledTimes(1);
    expect(rowScroll).not.toHaveBeenCalled();
    // The ring stays on the title row.
    expect(ring()?.style.width).toBe('608px');
    expect(ring()?.style.height).toBe('48px');
  });
});

/**
 * The navigation rail's flyout with a guided tour step shown (Round 21 TOUR SPEC 10, 12.3):
 * the step is non-modal and adds no document key listener, so Escape still closes an open
 * flyout, from the keyboard on its icon and wherever focus is for one the pointer opened.
 */
import * as React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

// jsdom has no PointerEvent: a MouseEvent subclass carries the coordinates hover intent reads.
if (typeof window.PointerEvent === 'undefined') {
  class PointerEventWithCoordinates extends MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType ?? 'mouse';
    }
  }
  Object.defineProperty(window, 'PointerEvent', { configurable: true, writable: true, value: PointerEventWithCoordinates });
}

vi.mock('../auth', () => ({ useAuth: () => ({ hasPermission: () => true }) }));
vi.mock('../prefs', () => ({ usePrefs: () => ({ prefs: { misc: {} }, ready: true }) }));
vi.mock('@/lib/api', () => ({ api: { prefs: { putUser: () => Promise.resolve({}) } } }));

import { NavSidebar } from '../components/NavSidebar';
import { NAV_REST_MS, resetNavHoverIntent } from '../components/nav-hover-intent';
import { resetRailTip } from '../components/nav-rail-tip';
import { loadRailInteractions } from '../components/nav-rail-loader';
import { navStore } from '../nav-store';

const flyouts = () => document.querySelectorAll('[data-testid^="nav-flyout-"]');

/** A guided tour step as the tour draws it: a non-modal dialog at the end of the page. */
function tourStep(): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('role', 'dialog');
  el.setAttribute('data-tour-step', '');
  const next = document.createElement('button');
  next.textContent = 'Next';
  el.appendChild(next);
  document.body.appendChild(el);
  return el;
}

function setup() {
  window.localStorage.setItem('soc.nav.collapsed', '1');
  window.localStorage.setItem('soc.nav.openGroups', JSON.stringify([]));
  navStore.beginSession();
  return render(<NavSidebar page="cases" onNavigate={vi.fn()} variant="rail" />);
}

// The rail's interaction layer is a lazy chunk; load it before the first render, as the rail
// behaviour suite does.
beforeAll(async () => {
  await loadRailInteractions();
});

beforeEach(() => {
  window.localStorage.clear();
  resetNavHoverIntent();
  resetRailTip();
  vi.useFakeTimers();
});

afterEach(() => {
  resetNavHoverIntent();
  resetRailTip();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('the navigation flyout with a tour step shown', () => {
  it('Escape on a grouped icon closes its keyboard flyout', () => {
    setup();
    tourStep();
    const analytics = screen.getByTestId('nav-analytics');
    act(() => analytics.focus());
    expect(flyouts()).toHaveLength(1);
    act(() => fireEvent.keyDown(analytics, { key: 'Escape' }));
    expect(flyouts()).toHaveLength(0);
    expect(document.activeElement).toBe(analytics);
  });

  it('Escape closes a flyout the pointer opened, with focus in the page', () => {
    setup();
    tourStep();
    const analytics = screen.getByTestId('nav-analytics');
    fireEvent.pointerMove(analytics, { clientX: 30, clientY: 300 });
    act(() => vi.advanceTimersByTime(NAV_REST_MS));
    expect(flyouts()).toHaveLength(1);
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      document.body.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(flyouts()).toHaveLength(0);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isFixed, isVisible, laidOut, resolve, reveal, selectorsFor, target, type AliasSelectors } from '../anchors';
import { addAnchor, placeAt } from './fixtures';

const ALIASES: Record<string, AliasSelectors> = {
  'shell.nav': { desktop: ['aside[aria-label="Primary navigation"] .nav-clip'], phone: ['button[aria-label="Open navigation"]'] },
  'shell.demo': { desktop: ['[data-testid="demo-indicator"]'] },
  'shell.case-manager': { desktop: ['[data-testid="nav-case_manager"]'], phone: [] },
};

afterEach(() => {
  document.body.innerHTML = '';
});

describe('selectorsFor', () => {
  it('maps an alias to its selectors, a page anchor to its data-tour attribute', () => {
    expect(selectorsFor('shell.nav', false, ALIASES)).toEqual(['aside[aria-label="Primary navigation"] .nav-clip']);
    expect(selectorsFor('shell.nav', true, ALIASES)).toEqual(['button[aria-label="Open navigation"]']);
    expect(selectorsFor('shell.demo', true, ALIASES)).toEqual(['[data-testid="demo-indicator"]']);
    expect(selectorsFor('shell.case-manager', true, ALIASES)).toEqual([]);
    expect(selectorsFor('cm.queue-row', false, ALIASES)).toEqual(['[data-tour="cm.queue-row"]']);
    expect(selectorsFor('Not an id', false, ALIASES)).toEqual([]);
  });
});

describe('isVisible', () => {
  it('needs a connected element with a box', () => {
    const el = addAnchor('fx.a');
    expect(isVisible(el)).toBe(true);
    placeAt(el, { top: 0, left: 0, width: 0, height: 0 });
    expect(isVisible(el)).toBe(false);
    const loose = document.createElement('div');
    placeAt(loose, { top: 0, left: 0, width: 10, height: 10 });
    expect(isVisible(loose)).toBe(false);
  });

  it('rejects inert and aria-hidden subtrees, the element itself included, and visibility hidden', () => {
    const own = addAnchor('fx.own', undefined, { 'aria-hidden': 'true' });
    expect(isVisible(own)).toBe(false);
    const wrap = document.createElement('div');
    wrap.setAttribute('inert', '');
    document.body.appendChild(wrap);
    expect(isVisible(addAnchor('fx.inert', undefined, {}, wrap))).toBe(false);
    const hiddenWrap = document.createElement('div');
    hiddenWrap.setAttribute('aria-hidden', 'true');
    document.body.appendChild(hiddenWrap);
    expect(isVisible(addAnchor('fx.ah', undefined, {}, hiddenWrap))).toBe(false);
    const invisible = addAnchor('fx.vis');
    invisible.style.visibility = 'hidden';
    expect(isVisible(invisible)).toBe(false);
  });
});

describe('target', () => {
  it('points at a panel title row, or the panel when it has none', () => {
    const panel = addAnchor('fx.panel', undefined, { 'data-panel': '' });
    const row = document.createElement('div');
    row.setAttribute('data-panel-title-row', '');
    panel.appendChild(row);
    expect(target(panel)).toBe(row);
    const bare = addAnchor('fx.bare', undefined, { 'data-panel': '' });
    expect(target(bare)).toBe(bare);
    const plain = addAnchor('fx.plain');
    expect(target(plain)).toBe(plain);
  });
});

describe('resolve', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves the alias to the navigation panel, never to the hidden click strip', async () => {
    const aside = document.createElement('aside');
    aside.setAttribute('aria-label', 'Primary navigation');
    const clip = document.createElement('div');
    clip.className = 'nav-clip';
    const strip = document.createElement('button');
    strip.setAttribute('data-testid', 'nav-strip');
    strip.setAttribute('aria-hidden', 'true');
    aside.append(clip, strip);
    document.body.appendChild(aside);
    placeAt(clip, { top: 0, left: 0, width: 240, height: 900 });
    placeAt(strip, { top: 0, left: 240, width: 6, height: 900 });
    const result = await resolve({ anchor: 'shell.nav' }, { aliases: ALIASES });
    expect(result).toMatchObject({ via: 'anchor', el: clip });
  });

  it('takes the first visible match of a list anchor in document order', async () => {
    const hidden = addAnchor('cm.queue-row', { top: 0, left: 0, width: 0, height: 0 });
    const first = addAnchor('cm.queue-row');
    addAnchor('cm.queue-row');
    expect(hidden).not.toBe(first);
    expect(await resolve({ anchor: 'cm.queue-row' })).toMatchObject({ via: 'anchor', el: first });
  });

  it('waits for an anchor that appears later', async () => {
    const done = resolve({ anchor: 'fx.late' });
    await vi.advanceTimersByTimeAsync(500);
    const late = addAnchor('fx.late');
    await vi.advanceTimersByTimeAsync(50);
    expect(await done).toMatchObject({ via: 'anchor', el: late });
  });

  it('tries the fallbacks only from 300 ms', async () => {
    const fallback = addAnchor('fx.fallback');
    let settled: unknown = null;
    void resolve({ anchor: 'fx.absent', fallbacks: ['fx.fallback'] }).then((r) => {
      settled = r;
    });
    await vi.advanceTimersByTimeAsync(250);
    expect(settled).toBeNull();
    await vi.advanceTimersByTimeAsync(100);
    expect(settled).toMatchObject({ via: 'fallback', el: fallback });
  });

  it('gives up after four seconds, and at once for a centred step', async () => {
    let settled: unknown = null;
    void resolve({ anchor: 'fx.never' }).then((r) => {
      settled = r;
    });
    await vi.advanceTimersByTimeAsync(3900);
    expect(settled).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(settled).toEqual({ via: 'none' });
    expect(await resolve({ anchor: null })).toEqual({ via: 'none' });
  });

  it('stops when aborted', async () => {
    const controller = new AbortController();
    const done = resolve({ anchor: 'fx.never' }, { signal: controller.signal });
    controller.abort();
    expect(await done).toEqual({ via: 'none', aborted: true });
  });

  it('points at a panel title row, and names the panel as the region to reveal (TX2-4)', async () => {
    const panel = addAnchor('fx.panel', undefined, { 'data-panel': '' });
    const row = document.createElement('div');
    row.setAttribute('data-panel-title-row', '');
    panel.appendChild(row);
    expect(await resolve({ anchor: 'fx.panel' })).toMatchObject({ el: row, region: panel });
  });

  it('runs no clock while the page is still loading, for at most the hold limit', async () => {
    let loading = true;
    let settled: unknown = null;
    void resolve({ anchor: 'fx.never' }, { hold: () => loading }).then((r) => {
      settled = r;
    });
    await vi.advanceTimersByTimeAsync(6000);
    expect(settled).toBeNull();
    loading = false;
    await vi.advanceTimersByTimeAsync(3900);
    expect(settled).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(settled).toEqual({ via: 'none' });
    // A page that never finishes loading holds the clock for the limit only.
    let capped: unknown = null;
    void resolve({ anchor: 'fx.never' }, { hold: () => true, holdMaxMs: 1000 }).then((r) => {
      capped = r;
    });
    await vi.advanceTimersByTimeAsync(4900);
    expect(capped).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(capped).toEqual({ via: 'none' });
  });

  it('gives up at the settled wait once the page holds no loading region (TR2-C2)', async () => {
    let busy = true;
    let settled: unknown = null;
    void resolve({ anchor: 'fx.never' }, { settledTimeoutMs: 1500, busy: () => busy }).then((r) => {
      settled = r;
    });
    await vi.advanceTimersByTimeAsync(2000);
    expect(settled).toBeNull();
    busy = false;
    await vi.advanceTimersByTimeAsync(50);
    expect(settled).toEqual({ via: 'none' });
  });
});

describe('laidOut', () => {
  it('is true for an element with a box, even inside an aria-hidden subtree, and false without one', () => {
    expect(laidOut('fx.absent', false)).toBe(false);
    addAnchor('fx.none', { top: 0, left: 0, width: 0, height: 0 });
    expect(laidOut('fx.none', false)).toBe(false);
    const hidden = document.createElement('div');
    hidden.setAttribute('aria-hidden', 'true');
    document.body.appendChild(hidden);
    addAnchor('fx.covered', undefined, {}, hidden);
    expect(laidOut('fx.covered', false)).toBe(true);
    expect(isVisible(document.querySelector('[data-tour="fx.covered"]'))).toBe(false);
  });
});

describe('reveal', () => {
  it('scrolls a target below the fold into view and restores its inline margins', () => {
    const el = addAnchor('fx.far', { top: 2000, left: 0, width: 100, height: 40 });
    el.style.scrollMarginTop = '3px';
    const scroll = vi.fn();
    el.scrollIntoView = scroll;
    reveal(el);
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
    expect(el.style.scrollMarginTop).toBe('3px');
    expect(el.style.scrollMarginBottom).toBe('');
  });

  it('starts a target taller than the room at the top, and leaves a target in view alone', () => {
    const tall = addAnchor('fx.tall', { top: 900, left: 0, width: 100, height: 4000 });
    const scroll = vi.fn();
    tall.scrollIntoView = scroll;
    reveal(tall);
    expect(scroll.mock.calls[0][0]).toMatchObject({ block: 'start' });
    const near = addAnchor('fx.near', { top: 200, left: 0, width: 100, height: 40 });
    near.scrollIntoView = vi.fn();
    reveal(near);
    expect(near.scrollIntoView).not.toHaveBeenCalled();
  });

  it('never scrolls a fixed target, and keeps a target clear of the sheet', () => {
    const bar = document.createElement('div');
    bar.style.position = 'fixed';
    document.body.appendChild(bar);
    const inBar = addAnchor('fx.bar', { top: -10, left: 0, width: 100, height: 40 }, {}, bar);
    inBar.scrollIntoView = vi.fn();
    expect(isFixed(inBar)).toBe(true);
    reveal(inBar);
    expect(inBar.scrollIntoView).not.toHaveBeenCalled();

    const low = addAnchor('fx.low', { top: 600, left: 0, width: 100, height: 40 });
    let margin = '';
    low.scrollIntoView = () => {
      margin = low.style.scrollMarginBottom;
    };
    reveal(low, { sheetHeight: 300 });
    expect(margin).toBe('316px');
  });
});

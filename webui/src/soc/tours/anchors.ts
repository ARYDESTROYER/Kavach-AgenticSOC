/**
 * Anchor resolution (Round 21 TOUR SPEC 5.6.1, TOUR-D7, TOUR-D24).
 *
 * An anchor id is `<area>.<name>`. A shell anchor is an alias: CSS selectors of literals the
 * shell already renders (a test id, an `aria-label`, a class), so the entry chunk gains no
 * attribute. Every other id is the selector `[data-tour="<id>"]`, an attribute set in a lazy
 * page chunk only where a tour step names it.
 *
 * The resolver looks on every animation frame for at most four seconds: the anchor's
 * selectors first, then, from 300 ms, each fallback in order. The first visible element
 * wins (for a list anchor, the first visible match in document order). An anchor on a
 * `Panel` points at its title row, or at the panel when it has none; the panel itself is the
 * region revealed, so its body scrolls into view with its title. The clock does not run while
 * the routed page is still loading (`hold`, at most 20 seconds), and a caller can end the wait
 * sooner once the page has settled (`settledTimeoutMs` while `busy` says no).
 */
import { TOP_BAR_HEIGHT } from './place';
import { ANCHOR_ID_PATTERN, type AnchorId } from './types';

export interface AliasSelectors {
  desktop: readonly string[];
  /** Omitted: the desktop selectors; an empty list: no phone form. */
  phone?: readonly string[];
}

/**
 * Shell aliases (TOUR SPEC 6.1): the literals the shell already renders, so the entry chunk
 * gains no attribute. Each literal is pinned by `tour-anchors.contract.test.ts`:
 *
 * - `shell.nav`: the navigation panel (`aside[aria-label="Primary navigation"]` and its
 *   `nav-clip` panel in `components/NavSidebar.tsx`, never the 6px `nav-strip`); on a phone the
 *   menu button (`aria-label="Open navigation"`, `AppShell.tsx`);
 * - `shell.case-manager` and `shell.help`: the navigation rows (`nav-${item.id}`), desktop only;
 * - `shell.search`: the top bar's search field, else the compact Open search button;
 * - `shell.demo`: the Demo chip (`components/DemoIndicator.tsx`);
 * - `page.title`: the routed page header's title row (`components/PageHeader.tsx`), drawn on a
 *   page's first render, for a first step whose page waits for its data (W10).
 */
export const ALIASES: Readonly<Record<AnchorId, AliasSelectors>> = {
  'shell.nav': {
    desktop: ['aside[aria-label="Primary navigation"] .nav-clip'],
    phone: ['button[aria-label="Open navigation"]'],
  },
  'shell.case-manager': { desktop: ['[data-testid="nav-case_manager"]'], phone: [] },
  'shell.search': {
    desktop: ['[data-testid="top-bar-search"]', 'button[aria-label="Open search"]'],
    phone: ['button[aria-label="Open search"]'],
  },
  'shell.demo': { desktop: ['[data-testid="demo-indicator"]'] },
  'shell.help': { desktop: ['[data-testid="nav-docs"]'], phone: [] },
  'page.title': { desktop: ['#socMain [data-page-header="page"] [data-page-header-title-row]'] },
};

/** The CSS selectors an anchor id stands for, on desktop or on a phone. */
export function selectorsFor(
  id: AnchorId,
  phone: boolean,
  aliases: Readonly<Record<AnchorId, AliasSelectors>> = ALIASES,
): readonly string[] {
  const alias = aliases[id];
  if (alias) return phone && alias.phone ? alias.phone : alias.desktop;
  if (!ANCHOR_ID_PATTERN.test(id)) return [];
  return [`[data-tour="${id}"]`];
}

/**
 * True when `el` is on screen for a person: connected, with a box of some size, not inside
 * (or itself) an inert or `aria-hidden` subtree, and not `visibility: hidden`.
 */
export function isVisible(el: Element | null | undefined): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement) || !el.isConnected) return false;
  if (el.closest('[inert], [aria-hidden="true"]')) return false;
  const rects = el.getClientRects();
  if (!rects || rects.length === 0) return false;
  const box = el.getBoundingClientRect();
  if (!(box.width > 0 && box.height > 0)) return false;
  try {
    if (window.getComputedStyle(el).visibility === 'hidden') return false;
  } catch {
    /* no computed style: treat as visible */
  }
  return true;
}

/** The element the ring and the card point at: a panel's title row, else the element. */
export function target(el: HTMLElement): HTMLElement {
  if (el.hasAttribute('data-panel')) {
    const row = el.querySelector<HTMLElement>('[data-panel-title-row]');
    return row ?? el;
  }
  return el;
}

/**
 * True when some element for `id` is laid out (has a box), whatever covers it or hides it from
 * assistive technology: false when the page does not draw it, or hides it with `display: none`.
 */
export function laidOut(
  id: AnchorId,
  phone: boolean,
  root: ParentNode = document,
  aliases: Readonly<Record<AnchorId, AliasSelectors>> = ALIASES,
): boolean {
  for (const selector of selectorsFor(id, phone, aliases)) {
    let found: NodeListOf<Element>;
    try {
      found = root.querySelectorAll(selector);
    } catch {
      continue;
    }
    for (const el of Array.from(found)) {
      if (el.isConnected && el.getClientRects().length > 0) return true;
    }
  }
  return false;
}

/** The first visible element for one anchor id, in document order. */
export function findVisible(
  id: AnchorId,
  phone: boolean,
  root: ParentNode = document,
  aliases: Readonly<Record<AnchorId, AliasSelectors>> = ALIASES,
): HTMLElement | null {
  for (const selector of selectorsFor(id, phone, aliases)) {
    let found: NodeListOf<Element>;
    try {
      found = root.querySelectorAll(selector);
    } catch {
      continue;
    }
    for (const el of Array.from(found)) {
      if (isVisible(el)) return el;
    }
  }
  return null;
}

/**
 * `el` is what the ring and the card point at; `region` the element the anchor names (a
 * panel, whose title row `el` is), the part revealed.
 */
export type Resolution =
  | { el: HTMLElement; region: HTMLElement; via: 'anchor' | 'fallback' }
  | { via: 'none'; aborted?: boolean };

export interface ResolveOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  fallbackDelayMs?: number;
  phone?: boolean;
  aliases?: Readonly<Record<AnchorId, AliasSelectors>>;
  root?: ParentNode;
  /** While true (the routed page is still loading), the wait's clock does not run. */
  hold?: () => boolean;
  /** The longest the clock is held, in all. */
  holdMaxMs?: number;
  /** Give up at this point instead, once `busy` says the page holds no loading region. */
  settledTimeoutMs?: number;
  busy?: () => boolean;
}

/** The routed page is still loading: its Suspense fallback is in the main region. */
export const routeLoading = (): boolean => Boolean(document.querySelector('#socMain [data-route-fallback]'));

/** Some region of the page says it is still loading (`aria-busy`). */
export const pageBusy = (): boolean => Boolean(document.querySelector('#socMain [aria-busy="true"]'));

const frame = (callback: () => void): (() => void) => {
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    const handle = window.requestAnimationFrame(callback);
    return () => window.cancelAnimationFrame(handle);
  }
  const handle = setTimeout(callback, 16);
  return () => clearTimeout(handle);
};

/**
 * Wait for an anchor (then its fallbacks, from `fallbackDelayMs`) to be on screen, for at
 * most `timeoutMs`. A null anchor with no fallbacks resolves `none` at once (a centred step).
 */
export function resolve(
  ids: { anchor: AnchorId | null; fallbacks?: readonly AnchorId[] },
  options: ResolveOptions = {},
): Promise<Resolution> {
  const { signal, timeoutMs = 4000, fallbackDelayMs = 300, phone = false, aliases = ALIASES, hold, holdMaxMs = 20_000 } = options;
  const { settledTimeoutMs, busy } = options;
  const root = options.root ?? document;
  const fallbacks = ids.fallbacks ?? [];
  if (!ids.anchor && fallbacks.length === 0) return Promise.resolve({ via: 'none' });
  return new Promise<Resolution>((done) => {
    const first = Date.now();
    let started = first;
    let cancel: (() => void) | null = null;
    let finished = false;
    const finish = (result: Resolution) => {
      if (finished) return;
      finished = true;
      cancel?.();
      signal?.removeEventListener('abort', onAbort);
      done(result);
    };
    const onAbort = () => finish({ via: 'none', aborted: true });
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort);
    const tick = () => {
      if (finished) return;
      if (ids.anchor) {
        const el = findVisible(ids.anchor, phone, root, aliases);
        if (el) return finish({ el: target(el), region: el, via: 'anchor' });
      }
      const now = Date.now();
      // The page is still on its way: the wait starts once it has drawn.
      if (hold && now - first < holdMaxMs && hold()) started = now;
      const elapsed = now - started;
      if (elapsed >= fallbackDelayMs || !ids.anchor) {
        for (const id of fallbacks) {
          const el = findVisible(id, phone, root, aliases);
          if (el) return finish({ el: target(el), region: el, via: 'fallback' });
        }
      }
      if (elapsed >= timeoutMs) return finish({ via: 'none' });
      if (settledTimeoutMs !== undefined && elapsed >= settledTimeoutMs && !(busy?.() ?? false)) return finish({ via: 'none' });
      cancel = frame(tick);
    };
    tick();
  });
}

/** True when `el` or an ancestor is `position: fixed` (the navigation, the top bar). */
export function isFixed(el: HTMLElement): boolean {
  for (let node: HTMLElement | null = el; node && node !== document.body; node = node.parentElement) {
    try {
      if (window.getComputedStyle(node).position === 'fixed') return true;
    } catch {
      return false;
    }
  }
  return false;
}

/** The top bar's height: a revealed target sits below it. */
export const TOP_BAR_PX = TOP_BAR_HEIGHT;

/**
 * Scroll `el` into view when it is not fully inside the viewport below the top bar (and,
 * in the sheet layout, above the sheet). A fixed target is never scrolled. Instant, so
 * nothing moves under reduced motion.
 */
export function reveal(el: HTMLElement, options: { sheetHeight?: number } = {}): void {
  if (isFixed(el)) return;
  const sheet = options.sheetHeight ?? 0;
  const box = el.getBoundingClientRect();
  const viewBottom = window.innerHeight - sheet;
  if (box.top >= TOP_BAR_PX && box.bottom <= viewBottom) return;
  const room = viewBottom - TOP_BAR_PX - 16;
  const { scrollMarginTop, scrollMarginBottom } = el.style;
  el.style.scrollMarginTop = '72px';
  el.style.scrollMarginBottom = `${sheet + 16}px`;
  try {
    el.scrollIntoView({ block: box.height > room ? 'start' : 'nearest', inline: 'nearest', behavior: 'auto' });
  } finally {
    el.style.scrollMarginTop = scrollMarginTop;
    el.style.scrollMarginBottom = scrollMarginBottom;
  }
}

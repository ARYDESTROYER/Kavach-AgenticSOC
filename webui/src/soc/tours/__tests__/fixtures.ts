/**
 * Fixture tour definitions for the engine tests (Round 21 TOUR SPEC 12.2). The seven real
 * tours are written in part 2; these exercise every engine path on a fixture page.
 */
import type { TourCatalogEntry } from '../catalog';
import type { TourDef, TourStepDef } from '../types';

export const step = (id: string, extra: Partial<TourStepDef> = {}): TourStepDef => ({
  id,
  anchor: `fx.${id.split('.')[1] ?? id}`,
  copy: { title: `Title ${id}`, body: `Body ${id}` },
  ...extra,
});

/** A catalogue entry with no page and no grant (a tour of the whole Console). */
export const consoleEntry: TourCatalogEntry = {
  id: 'console',
  version: 1,
  title: 'Get to know the Console',
  summary: 'How the Console is laid out, where your queue is and where to find help.',
  minutes: 1,
  page: null,
  view: null,
  requires: null,
  next: 'case-manager',
  keywords: ['console'],
};

export const consoleDef: TourDef = {
  id: 'console',
  steps: [
    step('console.one', { anchor: 'fx.one' }),
    step('console.two', { anchor: 'fx.two', optional: true }),
    step('console.three', { anchor: 'fx.three' }),
  ],
};

export const triageDef: TourDef = {
  id: 'case-manager',
  steps: [
    step('case-manager.queue', { anchor: 'fx.queue' }),
    step('case-manager.open', {
      anchor: 'cm.queue-row',
      fallbacks: ['fx.empty'],
      opensCase: true,
      variants: { fallback: { title: 'Cases appear here', body: 'When cases arrive, each one is a row here.' } },
    }),
    step('case-manager.meta', { anchor: 'fx.meta', needsCase: true }),
    step('case-manager.tabs', { anchor: 'fx.tabs', needsCase: true }),
  ],
};

export const runbooksDef: TourDef = {
  id: 'runbooks',
  steps: [step('runbooks.figures', { anchor: 'fx.figures' }), step('runbooks.library', { anchor: 'fx.library' })],
};

export const huntsDef: TourDef = {
  id: 'hunts',
  steps: [step('hunts.tabs', { anchor: 'fx.tabs' }), step('hunts.state', { anchor: 'fx.state' })],
};

export const chatDef: TourDef = {
  id: 'chat',
  steps: [step('chat.ask', { anchor: 'fx.ask' }), step('chat.scope', { anchor: 'fx.scope' })],
};

/** A list tour that opens on a step centred by design (no anchor), like the Console welcome. */
export const sourcesDef: TourDef = {
  id: 'sources',
  steps: [step('sources.welcome', { anchor: null }), step('sources.list', { anchor: 'fx.list' })],
};

/** Give an element a box on screen (jsdom has no layout). */
export function placeAt(el: Element, box: { top: number; left: number; width: number; height: number }): void {
  const rect = {
    ...box,
    x: box.left,
    y: box.top,
    right: box.left + box.width,
    bottom: box.top + box.height,
    toJSON: () => box,
  } as DOMRect;
  Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => rect });
  Object.defineProperty(el, 'getClientRects', {
    configurable: true,
    value: () => (box.width > 0 && box.height > 0 ? [rect] : []),
  });
}

/** Add an anchored element to the document, on screen. */
export function addAnchor(
  id: string,
  box = { top: 200, left: 300, width: 120, height: 40 },
  attrs: Record<string, string> = {},
  parent: Element = document.body,
): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('data-tour', id);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.textContent = id;
  parent.appendChild(el);
  placeAt(el, box);
  return el;
}

/**
 * The seven tour definitions (Round 21 TOUR SPEC 6, 12.3): their shape, their place in the
 * catalogue, and the first step each tour shows at once (W10).
 */
import { describe, expect, it } from 'vitest';

import { TOUR_CATALOG } from '../catalog';
import { TOUR_DEFS } from '../defs';
import { ALIASES } from '../anchors';
import { planTour } from '../plan';
import { ANCHOR_ID_PATTERN, type TourDef, type TourStepDef } from '../types';

const SIDES = new Set(['top', 'right', 'bottom', 'left']);
const DEFS = Object.values(TOUR_DEFS) as TourDef[];
const allSteps = (): TourStepDef[] => DEFS.flatMap((def) => [...def.steps]);

/** Every anchor a step can resolve: the anchor, the fallbacks and the phone anchor. */
function anchorsOf(step: TourStepDef): string[] {
  return [step.anchor, ...(step.fallbacks ?? []), step.phone].filter((id): id is string => typeof id === 'string');
}

/** Every grant named by a step (its `when`, its grant and no-grant variants). */
function grantsOf(step: TourStepDef): string[] {
  const grants = [
    ...(step.when?.grant ? [step.when.grant] : []),
    ...(step.variants?.grant?.anyOf ?? []),
    ...(step.variants?.noGrant?.anyOf ?? []),
  ];
  return grants.map(([resource, action]) => `${resource}:${action}`);
}

describe('the tour definitions', () => {
  it('cover the catalogue, and only the catalogue', () => {
    expect(Object.keys(TOUR_DEFS).sort()).toEqual(TOUR_CATALOG.map((entry) => entry.id).sort());
    for (const [id, def] of Object.entries(TOUR_DEFS)) expect(def?.id).toBe(id);
  });

  it('keep each tour to at most six steps, ids unique and prefixed by the tour', () => {
    const ids = new Set<string>();
    for (const def of DEFS) {
      expect(def.steps.length).toBeGreaterThanOrEqual(2);
      expect(def.steps.length).toBeLessThanOrEqual(6);
      for (const step of def.steps) {
        expect(step.id.startsWith(`${def.id}.`)).toBe(true);
        expect(step.id.slice(def.id.length + 1)).toMatch(/^[a-z][a-z-]*$/);
        expect(ids.has(step.id)).toBe(false);
        ids.add(step.id);
      }
    }
  });

  it('name valid sides and anchors in the grammar of TOUR-D24', () => {
    for (const step of allSteps()) {
      if (step.side !== undefined) expect(SIDES.has(step.side)).toBe(true);
      for (const id of anchorsOf(step)) {
        expect(ANCHOR_ID_PATTERN.test(id) || id in ALIASES).toBe(true);
      }
      // A centred step has no anchor to fall back from.
      if (step.anchor === null) expect(step.fallbacks ?? []).toEqual([]);
    }
  });

  it('give a fallback copy to a step whose fallback shows something else, and name grants as resource:action', () => {
    // Their copy holds on the fallback too: the navigation panel holds the Case Manager row,
    // and the Browse connectors button and the Demo notice have the no-grant and Demo copies.
    const copyHoldsOnFallback = new Set(['console.case-manager', 'sources.connectors']);
    for (const step of allSteps()) {
      if ((step.fallbacks ?? []).length > 0 && !copyHoldsOnFallback.has(step.id)) {
        expect(step.variants?.fallback, step.id).toBeDefined();
      }
      for (const grant of grantsOf(step)) expect(grant).toMatch(/^[a-z_]+:[a-z_]+$/);
      if (step.variants?.grant) expect(step.variants.grant.anyOf.length).toBeGreaterThan(0);
      if (step.variants?.noGrant) expect(step.variants.noGrant.anyOf.length).toBeGreaterThan(0);
    }
  });

  it('keep a title and a one or two sentence body on every copy', () => {
    for (const step of allSteps()) {
      const copies = [
        step.copy,
        step.variants?.fallback,
        step.variants?.demo,
        step.variants?.phone,
        step.variants?.grant?.copy,
        step.variants?.noGrant?.copy,
      ].filter(Boolean);
      for (const copy of copies) {
        expect(copy!.title.length).toBeGreaterThan(0);
        expect(copy!.title.length).toBeLessThanOrEqual(40);
        expect(copy!.title).toMatch(/^[A-Z]/);
        expect(copy!.title.endsWith('.')).toBe(false);
        expect(copy!.body).toMatch(/[.?]$/);
        expect(copy!.body.length).toBeLessThanOrEqual(320);
      }
    }
  });

  it('the chat tour starts no conversation', () => {
    for (const step of TOUR_DEFS.chat!.steps) {
      expect(Object.keys(step)).not.toContain('newChat');
      expect(Object.keys(step)).not.toContain('opensCase');
    }
  });

  it('make a step depend only on an earlier step of its tour that has a fallback (needsAnchorOf)', () => {
    for (const def of DEFS) {
      def.steps.forEach((step, i) => {
        if (step.needsAnchorOf === undefined) return;
        const at = def.steps.findIndex((other) => other.id === step.needsAnchorOf);
        expect(at, step.id).toBeGreaterThanOrEqual(0);
        expect(at, step.id).toBeLessThan(i);
        expect((def.steps[at].fallbacks ?? []).length, step.id).toBeGreaterThan(0);
      });
    }
    // On a first run the Sources tour goes from the first-run panel to Add source.
    const deps = TOUR_DEFS.sources!.steps.filter((step) => step.needsAnchorOf === 'sources.figures').map((step) => step.id);
    expect(deps).toEqual(['sources.list', 'sources.page', 'sources.test']);
  });

  it('point the triage verdict step at the Summary band on a phone, and the hunts days step at the day list', () => {
    const meta = TOUR_DEFS['case-manager']!.steps.find((step) => step.id === 'case-manager.meta')!;
    expect(meta.anchor).toBe('cm.meta');
    expect(meta.phone).toBe('cm.verdict');
    const days = TOUR_DEFS.hunts!.steps.find((step) => step.id === 'hunts.days')!;
    expect(days.phone).toBeUndefined();
    expect(days.variants?.phone).toBeDefined();
  });

  it('leave the case steps to the triage tour', () => {
    for (const def of DEFS) {
      if (def.id === 'case-manager') continue;
      for (const step of def.steps) {
        expect(step.opensCase).toBeUndefined();
        expect(step.needsCase).toBeUndefined();
      }
    }
  });
});

/**
 * W10: each tour's first step resolves at once, on an anchor drawn on the page's first render
 * (a header, a band, a strip or a field), never on data that has yet to load.
 */
describe('the first step of each tour (W10)', () => {
  const FIRST: Record<string, { demo: string | null; live: string | null }> = {
    console: { demo: null, live: null },
    'case-manager': { demo: 'cm.scopes', live: 'cm.scopes' },
    chat: { demo: 'chat.composer', live: 'chat.composer' },
    logs: { demo: 'logs.query-bar', live: 'logs.query-bar' },
    sources: { demo: 'src.figures', live: 'src.figures' },
    runbooks: { demo: 'rb.figures', live: 'rb.figures' },
    hunts: { demo: 'hunt.demo-note', live: 'page.title' },
  };
  const has = () => true;

  it.each(Object.keys(FIRST))('%s', (id) => {
    const entry = TOUR_CATALOG.find((tour) => tour.id === id)!;
    for (const demo of [false, true]) {
      const plan = planTour(TOUR_DEFS[entry.id], entry, { has, demo, phone: false });
      expect(plan.length).toBeGreaterThan(0);
      expect(plan[0].anchor).toBe(FIRST[id][demo ? 'demo' : 'live']);
    }
  });

  it('the hunts tour opens on the page title outside Demo mode and on the Demo notice in it', () => {
    const steps = TOUR_DEFS.hunts!.steps;
    expect(steps.find((step) => step.anchor === 'page.title')?.when?.demo).toBe(false);
    expect(steps.find((step) => step.anchor === 'hunt.demo-note')?.when?.demo).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';

import { copyFor, planFromOpenCase, planTour, tourAvailable, type PlannedStep } from '../plan';
import type { TourCatalogEntry } from '../catalog';
import type { TourDef } from '../types';
import { consoleEntry, step } from './fixtures';

const has = (grants: string[]) => (resource: string, action: string) => grants.includes(`${resource}:${action}`);
const ctx = (over: Partial<{ grants: string[]; demo: boolean; phone: boolean }> = {}) => ({
  has: has(over.grants ?? []),
  demo: over.demo ?? false,
  phone: over.phone ?? false,
});

const def: TourDef = {
  id: 'console',
  steps: [
    step('console.a'),
    step('console.b', { when: { grant: ['cases', 'read'] } }),
    step('console.c', { when: { demo: true } }),
    step('console.d', { when: { demo: false } }),
    step('console.e', { phone: null }),
    step('console.f', { phone: 'fx.phone-f' }),
  ],
};

describe('planTour', () => {
  it('drops a step whose grant the viewer lacks and keeps it when held', () => {
    expect(planTour(def, consoleEntry, ctx()).map((s) => s.id)).not.toContain('console.b');
    expect(planTour(def, consoleEntry, ctx({ grants: ['cases:read'] })).map((s) => s.id)).toContain('console.b');
  });

  it('keeps a Demo step only in Demo and a not-Demo step only outside it', () => {
    const off = planTour(def, consoleEntry, ctx()).map((s) => s.id);
    const on = planTour(def, consoleEntry, ctx({ demo: true })).map((s) => s.id);
    expect(off).toContain('console.d');
    expect(off).not.toContain('console.c');
    expect(on).toContain('console.c');
    expect(on).not.toContain('console.d');
  });

  it('drops phone: null steps and uses phone anchors only on phones', () => {
    const desk = planTour(def, consoleEntry, ctx());
    const phone = planTour(def, consoleEntry, ctx({ phone: true }));
    expect(desk.map((s) => s.id)).toContain('console.e');
    expect(phone.map((s) => s.id)).not.toContain('console.e');
    expect(desk.find((s) => s.id === 'console.f')?.anchor).toBe('fx.f');
    expect(phone.find((s) => s.id === 'console.f')?.anchor).toBe('fx.phone-f');
  });

  it('picks the copy by precedence demo, noGrant, grant, phone, default', () => {
    const v = {
      demo: { title: 'demo', body: 'd' },
      noGrant: { anyOf: [['cases', 'write'] as const], copy: { title: 'noGrant', body: 'n' } },
      grant: { anyOf: [['settings', 'manage'] as const], copy: { title: 'grant', body: 'g' } },
      phone: { title: 'phone', body: 'p' },
    };
    const one: TourDef = { id: 'console', steps: [step('console.x', { variants: v })] };
    const pick = (c: ReturnType<typeof ctx>) => planTour(one, consoleEntry, c)[0];
    expect(pick(ctx({ demo: true, grants: ['settings:manage'], phone: true }))).toMatchObject({ copyFrom: 'demo' });
    expect(pick(ctx({ grants: ['settings:manage'], phone: true })).copyFrom).toBe('noGrant');
    expect(pick(ctx({ grants: ['cases:write', 'settings:manage'], phone: true })).copyFrom).toBe('grant');
    expect(pick(ctx({ grants: ['cases:write'], phone: true })).copyFrom).toBe('phone');
    expect(pick(ctx({ grants: ['cases:write'] })).copyFrom).toBe('default');
    expect(pick(ctx({ grants: ['cases:write'] })).copy.title).toBe('Title console.x');
  });

  it('uses the fallback copy over grant, phone and default, never over demo or noGrant', () => {
    const fallback = { title: 'fallback', body: 'f' };
    const variants = {
      fallback,
      demo: { title: 'demo', body: 'd' },
      noGrant: { anyOf: [['cases', 'write'] as const], copy: { title: 'noGrant', body: 'n' } },
      phone: { title: 'phone', body: 'p' },
    };
    const one: TourDef = { id: 'console', steps: [step('console.x', { variants })] };
    const planned = (c: ReturnType<typeof ctx>) => planTour(one, consoleEntry, c)[0];
    expect(copyFor(planned(ctx({ grants: ['cases:write'] })), 'fallback')).toBe(fallback);
    expect(copyFor(planned(ctx({ grants: ['cases:write'], phone: true })), 'fallback')).toBe(fallback);
    expect(copyFor(planned(ctx({ demo: true })), 'fallback').title).toBe('demo');
    expect(copyFor(planned(ctx()), 'fallback').title).toBe('noGrant');
    expect(copyFor(planned(ctx({ grants: ['cases:write'] })), 'anchor').title).toBe('Title console.x');
  });

  it('plans nothing for a tour the viewer cannot take', () => {
    const entry: TourCatalogEntry = { ...consoleEntry, id: 'runbooks', page: 'runbooks', requires: 'runbooks:read' };
    const rb: TourDef = { id: 'runbooks', steps: [step('runbooks.a')] };
    expect(planTour(rb, entry, ctx())).toEqual([]);
    expect(planTour(rb, entry, ctx({ grants: ['runbooks:read'] }))).toHaveLength(1);
    expect(planTour(undefined, consoleEntry, ctx())).toEqual([]);
  });

  it('decides availability from the page the navigation offers and the grant', () => {
    expect(tourAvailable(consoleEntry, has([]))).toBe(true);
    expect(tourAvailable('logs', has([]))).toBe(false);
    expect(tourAvailable('logs', has(['sources:read']))).toBe(true);
    expect(tourAvailable('hunts', has(['hunts:read']))).toBe(true);
    expect(tourAvailable('not-a-tour', has(['hunts:read']))).toBe(false);
  });

  it('keeps the step flags and defaults the side to bottom', () => {
    const one: TourDef = {
      id: 'console',
      steps: [step('console.x', { optional: true, opensCase: true, needsCase: true, side: 'left', fallbacks: ['fx.y'] })],
    };
    expect(planTour(one, consoleEntry, ctx())[0]).toMatchObject({
      optional: true,
      opensCase: true,
      needsCase: true,
      side: 'left',
      fallbacks: ['fx.y'],
    });
    expect(planTour({ id: 'console', steps: [step('console.y')] }, consoleEntry, ctx())[0].side).toBe('bottom');
    expect(planTour({ id: 'console', steps: [step('console.y', { needsAnchorOf: 'console.x' })] }, consoleEntry, ctx())[0].needsAnchorOf).toBe(
      'console.x',
    );
  });
});

describe('planFromOpenCase (TR2-C3)', () => {
  const triage: TourDef = {
    id: 'console',
    steps: [
      step('console.scopes', { anchor: 'fx.scopes' }),
      step('console.open', { anchor: 'fx.row', fallbacks: ['fx.empty'], opensCase: true }),
      step('console.meta', { anchor: 'fx.meta', needsCase: true }),
      step('console.tabs', { anchor: 'fx.tabs', needsCase: true }),
    ],
  };
  const planned = (): PlannedStep[] => planTour(triage, consoleEntry, ctx());

  it('starts at the case when no queue step can be on screen', () => {
    expect(planFromOpenCase(planned(), () => false).map((s) => s.id)).toEqual(['console.meta', 'console.tabs']);
  });

  it('keeps the queue steps when one of their anchors or fallbacks is laid out', () => {
    expect(planFromOpenCase(planned(), (id) => id === 'fx.scopes')).toHaveLength(4);
    expect(planFromOpenCase(planned(), (id) => id === 'fx.empty')).toHaveLength(4);
  });

  it('leaves a tour without a case step as it is', () => {
    const plain = planTour(def, consoleEntry, ctx());
    expect(planFromOpenCase(plain, () => false)).toEqual(plain);
  });
});

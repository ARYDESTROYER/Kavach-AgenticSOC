import { describe, expect, it } from 'vitest';

import type { PlannedStep } from '../plan';
import { IDLE, progressOf, tourReducer, type RunEvent, type RunState } from '../runner';

const ps = (id: string, extra: Partial<PlannedStep> = {}): PlannedStep => ({
  id,
  anchor: `fx.${id}`,
  fallbacks: [],
  side: 'bottom',
  optional: false,
  opensCase: false,
  needsCase: false,
  needsAnchorOf: null,
  copy: { title: id, body: id },
  copyFrom: 'default',
  fallbackCopy: null,
  ...extra,
});

const run = (events: RunEvent[], from: RunState = IDLE) => events.reduce(tourReducer, from);
const ids = (s: RunState) => ('plan' in s ? s.plan.map((p) => p.id) : []);
const plan = [ps('a'), ps('b', { optional: true }), ps('c')];

describe('tourReducer', () => {
  it('starts preparing at the given step, travelling forward, and replaces a running tour', () => {
    expect(run([{ type: 'START', plan, at: 1 }])).toMatchObject({ status: 'preparing', index: 1, travel: 'forward' });
    const showing = run([{ type: 'START', plan }, { type: 'RESOLVED', via: 'anchor' }]);
    expect(run([{ type: 'START', plan: [ps('x')] }], showing)).toMatchObject({ status: 'preparing', index: 0 });
    expect(run([{ type: 'START', plan: [] }])).toMatchObject({ status: 'ended', outcome: 'closed' });
  });

  it('shows a resolved step, centred with the missing line when a required anchor is missing', () => {
    expect(run([{ type: 'START', plan }, { type: 'RESOLVED', via: 'anchor' }])).toMatchObject({
      status: 'showing',
      via: 'anchor',
      centred: false,
      missing: false,
    });
    expect(run([{ type: 'START', plan }, { type: 'RESOLVED', via: 'none' }])).toMatchObject({
      status: 'showing',
      centred: true,
      missing: true,
    });
  });

  it('shows a step with no anchor centred by design, without the missing line (review TX-1)', () => {
    const welcome = [ps('welcome', { anchor: null }), ps('b')];
    expect(run([{ type: 'START', plan: welcome }, { type: 'RESOLVED', via: 'none' }])).toMatchObject({
      status: 'showing',
      index: 0,
      centred: true,
      missing: false,
    });
    // Optional or not, a centred step is never removed for want of an anchor.
    const optional = [ps('welcome', { anchor: null, optional: true }), ps('b')];
    expect(run([{ type: 'START', plan: optional }, { type: 'RESOLVED', via: 'none' }])).toMatchObject({
      status: 'showing',
      index: 0,
      missing: false,
    });
    // A null anchor with a fallback still had something to find.
    const withFallback = [ps('welcome', { anchor: null, fallbacks: ['fx.x'] })];
    expect(run([{ type: 'START', plan: withFallback }, { type: 'RESOLVED', via: 'none' }])).toMatchObject({
      status: 'showing',
      missing: true,
    });
  });

  it('removes a missing optional step going forward and going back', () => {
    const atB = run([{ type: 'START', plan }, { type: 'RESOLVED', via: 'anchor' }, { type: 'NEXT' }]);
    expect(atB).toMatchObject({ status: 'preparing', index: 1 });
    const removedForward = tourReducer(atB, { type: 'RESOLVED', via: 'none' });
    expect(ids(removedForward)).toEqual(['a', 'c']);
    expect(removedForward).toMatchObject({ status: 'preparing', index: 1, travel: 'forward' });

    const atC = run([{ type: 'START', plan, at: 2 }, { type: 'RESOLVED', via: 'anchor' }, { type: 'BACK' }]);
    expect(atC).toMatchObject({ status: 'preparing', index: 1, travel: 'back' });
    const removedBack = tourReducer(atC, { type: 'RESOLVED', via: 'none' });
    expect(ids(removedBack)).toEqual(['a', 'c']);
    expect(removedBack).toMatchObject({ status: 'preparing', index: 0, travel: 'back' });
  });

  it('ends closed when the only step is optional and missing', () => {
    expect(run([{ type: 'START', plan: [ps('a', { optional: true })] }, { type: 'RESOLVED', via: 'none' }])).toMatchObject({
      status: 'ended',
      outcome: 'closed',
    });
  });

  it('ends done on Next from the last step', () => {
    const last = run([{ type: 'START', plan, at: 2 }, { type: 'RESOLVED', via: 'anchor' }]);
    expect(tourReducer(last, { type: 'NEXT' })).toMatchObject({ status: 'ended', outcome: 'done' });
  });

  it('drops the case steps when the queue step resolved through its fallback', () => {
    const triage = [ps('q'), ps('open', { opensCase: true }), ps('meta', { needsCase: true }), ps('tabs', { needsCase: true })];
    const s = run([{ type: 'START', plan: triage, at: 1 }, { type: 'RESOLVED', via: 'fallback' }]);
    expect(ids(s)).toEqual(['q', 'open']);
    expect(progressOf(s)).toEqual({ n: 2, total: 2 });
    expect(tourReducer(s, { type: 'NEXT' })).toMatchObject({ status: 'ended', outcome: 'done' });
  });

  it('drops the case steps on Next when no case could be opened, and keeps them when one was', () => {
    const triage = [ps('open', { opensCase: true }), ps('meta', { needsCase: true }), ps('end')];
    const s = run([{ type: 'START', plan: triage }, { type: 'RESOLVED', via: 'anchor' }]);
    const none = tourReducer(s, { type: 'NEXT', caseOpen: false });
    expect(ids(none)).toEqual(['open', 'end']);
    expect(none).toMatchObject({ status: 'preparing', index: 1 });
    const opened = tourReducer(s, { type: 'NEXT', caseOpen: true });
    expect(ids(opened)).toEqual(['open', 'meta', 'end']);
  });

  it('drops the steps that need a step\u2019s anchor when that step resolved through a fallback (TR2-C2)', () => {
    const sources = [
      ps('figures', { fallbacks: ['fx.first-run'] }),
      ps('list', { optional: true, needsAnchorOf: 'figures' }),
      ps('page', { optional: true, needsAnchorOf: 'figures' }),
      ps('add', { optional: true }),
    ];
    const first = run([{ type: 'START', plan: sources }, { type: 'RESOLVED', via: 'fallback' }]);
    expect(ids(first)).toEqual(['figures', 'add']);
    expect(progressOf(first)).toEqual({ n: 1, total: 2 });
    const usual = run([{ type: 'START', plan: sources }, { type: 'RESOLVED', via: 'anchor' }]);
    expect(ids(usual)).toEqual(['figures', 'list', 'page', 'add']);
  });

  it('places a missing step once its anchor appears, without moving focus (TX2-2)', () => {
    const missing = run([{ type: 'START', plan }, { type: 'RESOLVED', via: 'none' }]);
    expect(missing).toMatchObject({ status: 'showing', missing: true, centred: true });
    expect(tourReducer(missing, { type: 'RECOVERED', via: 'anchor' })).toMatchObject({
      status: 'showing',
      index: 0,
      via: 'anchor',
      centred: false,
      missing: false,
      travel: 'recover',
    });
    const placed = run([{ type: 'START', plan }, { type: 'RESOLVED', via: 'anchor' }]);
    expect(tourReducer(placed, { type: 'RECOVERED', via: 'anchor' })).toBe(placed);
    // A queue step that recovers through its fallback still drops the case steps.
    const triage = [ps('open', { opensCase: true, fallbacks: ['fx.empty'] }), ps('meta', { needsCase: true })];
    const lost = run([{ type: 'START', plan: triage }, { type: 'RESOLVED', via: 'none' }]);
    expect(ids(tourReducer(lost, { type: 'RECOVERED', via: 'fallback' }))).toEqual(['open']);
  });

  it('advances quietly when the person opens a case on the queue step', () => {
    const triage = [ps('open', { opensCase: true }), ps('meta', { needsCase: true })];
    const s = run([{ type: 'START', plan: triage }, { type: 'RESOLVED', via: 'anchor' }]);
    expect(tourReducer(s, { type: 'CASE_OPENED' })).toMatchObject({ status: 'preparing', index: 1, travel: 'quiet' });
    const other = run([{ type: 'START', plan }, { type: 'RESOLVED', via: 'anchor' }]);
    expect(tourReducer(other, { type: 'CASE_OPENED' })).toBe(other);
  });

  it('goes back only from a later step', () => {
    const first = run([{ type: 'START', plan }, { type: 'RESOLVED', via: 'anchor' }]);
    expect(tourReducer(first, { type: 'BACK' })).toBe(first);
  });

  it('closes from preparing, showing and hidden', () => {
    const preparing = run([{ type: 'START', plan }]);
    const showing = tourReducer(preparing, { type: 'RESOLVED', via: 'anchor' });
    const hidden = tourReducer(showing, { type: 'DIALOG_OPENED' });
    for (const s of [preparing, showing, hidden]) {
      expect(tourReducer(s, { type: 'CLOSE' })).toMatchObject({ status: 'ended', outcome: 'closed' });
    }
  });

  it('hides under a dialog from preparing and showing, and resumes without moving focus', () => {
    const preparing = run([{ type: 'START', plan, at: 2 }]);
    expect(tourReducer(preparing, { type: 'DIALOG_OPENED' })).toMatchObject({ status: 'hidden', index: 2 });
    const hidden = run([{ type: 'RESOLVED', via: 'anchor' }, { type: 'DIALOG_OPENED' }], preparing);
    expect(hidden).toMatchObject({ status: 'hidden' });
    expect(tourReducer(hidden, { type: 'DIALOG_CLOSED' })).toMatchObject({ status: 'preparing', index: 2, travel: 'resume' });
  });

  it('pauses on leaving the view and ends blocked from preparing', () => {
    const preparing = run([{ type: 'START', plan }]);
    expect(tourReducer(preparing, { type: 'ROUTE_LEFT' })).toMatchObject({ status: 'paused' });
    expect(tourReducer(tourReducer(preparing, { type: 'DIALOG_OPENED' }), { type: 'ROUTE_LEFT' })).toMatchObject({
      status: 'paused',
    });
    expect(tourReducer(preparing, { type: 'BLOCKED' })).toMatchObject({ status: 'ended', outcome: 'blocked' });
    const showing = tourReducer(preparing, { type: 'RESOLVED', via: 'anchor' });
    expect(tourReducer(showing, { type: 'BLOCKED' })).toBe(showing);
  });

  it('ignores everything but START once ended or paused', () => {
    const ended = run([{ type: 'START', plan }, { type: 'CLOSE' }]);
    const paused = run([{ type: 'START', plan }, { type: 'ROUTE_LEFT' }]);
    for (const s of [ended, paused]) {
      for (const e of [{ type: 'NEXT' }, { type: 'RESOLVED', via: 'anchor' }, { type: 'DIALOG_CLOSED' }, { type: 'CLOSE' }] as RunEvent[]) {
        expect(tourReducer(s, e)).toBe(s);
      }
      expect(tourReducer(s, { type: 'START', plan })).toMatchObject({ status: 'preparing' });
    }
    expect(tourReducer(IDLE, { type: 'NEXT' })).toBe(IDLE);
  });

  it('counts progress in the current plan', () => {
    const s = run([{ type: 'START', plan }, { type: 'RESOLVED', via: 'anchor' }]);
    expect(progressOf(s)).toEqual({ n: 1, total: 3 });
    expect(progressOf(IDLE)).toBeNull();
  });
});

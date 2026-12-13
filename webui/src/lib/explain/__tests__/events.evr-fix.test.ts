/**
 * Round 19 (EVR fix round): the events Explain words the reviewers found wrong.
 *
 * X10: the events share is never said to spare a bulk Reinvestigate of Event activity (the job
 * refuses those items while the share is reached). X8: the Sent on a signal figure says a held
 * cluster a drain later sent is counted where it was held. X17: the Event activity count says a
 * case held before a routing change keeps its reason. X11: a clock that started when the case left
 * Event activity says so, never "Detected or opened".
 */
import { describe, expect, it } from 'vitest';

import { explainEventActivityCount, explainEventsShare, explainRoutingFigure } from '../events';
import { explainSla, type SlaReadingWire } from '../sla';

describe('the events Explain words', () => {
  it('says bulk Reinvestigate of Event activity is stopped by the share (X10)', () => {
    const caveats = explainEventsShare({ share: 0.6, sentence: 'Event investigations can start.' }).caveats ?? [];
    expect(caveats.join(' ')).toContain('a bulk Reinvestigate of Event activity is');
    expect(caveats.join(' ')).not.toContain("A person's Investigate or Reinvestigate is never stopped");
  });

  it('says drained holds are counted where they were held (X8)', () => {
    const forwarded = explainRoutingFigure({ key: 'forwarded', value: 0, days: 1 }).caveats ?? [];
    expect(forwarded.join(' ')).toContain('counted where it was held, not here');
    const noSignal = explainRoutingFigure({ key: 'no_signal', value: 3, days: 1 }).caveats ?? [];
    expect(noSignal.join(' ')).not.toContain('counted where it was held');
  });

  it('says a case held before a routing change keeps its reason (X17)', () => {
    const exp = explainEventActivityCount({ total: 4, loaded: 4, mode: 'volume', display: '4' });
    expect((exp.caveats ?? []).join(' ')).toContain('Cases held before a routing change keep their reason');
  });
});

describe('the SLA clock start (X11)', () => {
  const reading = (extra: Partial<SlaReadingWire> = {}): SlaReadingWire => ({
    clock: 'response',
    start_at: '2026-12-13T08:32:09+00:00',
    anchor: 'created',
    responded_at: null,
    target_minutes: 60,
    due_at: '2026-12-13T09:32:09+00:00',
    elapsed_minutes: 5,
    state: 'ok',
    priority: 'P2',
    priority_source: null,
    running: true,
    ...extra,
  });

  it('names the moment the case left Event activity', () => {
    const input = (explainSla(reading({ start_source: 'event_activity_left' }))?.inputs ?? []).find((i) => i.key === 'start_at');
    expect(input?.source).toBe('When someone picked it up from Event activity');
  });

  it('keeps "Detected or opened" otherwise', () => {
    const input = (explainSla(reading())?.inputs ?? []).find((i) => i.key === 'start_at');
    expect(input?.source).toBe('Detected or opened');
  });
});

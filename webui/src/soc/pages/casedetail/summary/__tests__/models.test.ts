/**
 * The visual Summary's pure readings (Round 18): the gate meter, the risk composition and
 * the SLA clocks (`situation-model.ts`), the two Activity lanes (`activity-model.ts`), the
 * Scope (`scope-model.ts`), the Attack chain (`chain-model.ts`), the Related cases
 * (`related-model.ts`) and the triage read's `related` (`readTriageRelated`).
 *
 * Every reading is our own words over recorded numbers and today's policy, labelled as
 * today's; a missing value reads "not recorded" or a reason, never zero.
 */
import { describe, expect, it } from 'vitest';

import type { Case, CaseEventRow, RiskInputs } from '@/lib/types';
import type { SlaReadingWire } from '@/lib/explain/sla';

import { readTriageRelated } from '../../triageReads';
import { caseClockLane, clockRows, clusterMarkers, detectionLane, eventsNote, spanWords, TICK_MAX, terminalAt } from '../activity-model';
import { chainCaption, chainReading, FULL_STRIP_AT } from '../chain-model';
import { CASE_EVENTS_PAGE } from '@/lib/api-case-records';

import { lastSeenAtScoring } from '../model';
import { campaignLabel, MIX_BAR_AT, mixKey, RELATED_ROWS_MAX, relatedReading, relationshipWords } from '../related-model';
import { phaseLabelFor } from '../ResponseModule';
import { copyLabel, destinationOf, SCOPE_MAX, scopeReading, scopeReputation } from '../scope-model';
import {
  contributionText,
  durationWords,
  factorExplanation,
  gateReading,
  pctPair,
  riskComposition,
  slaClockRow,
  slaInstrument,
  storedFactorExplanation,
} from '../situation-model';

const at = (iso: string) => Date.parse(iso);

const INPUTS: RiskInputs = {
  event_count: 9,
  span_seconds: 557.333,
  effective_window_seconds: 557.333,
  rate_per_minute: 0.97,
  velocity_rule: 'rate',
  rule_values: ['LP QRadar: web exploit followed by web shell'],
  rule_type_count: 1,
  reputation_input: 100,
  reputation_source: 'enrichment',
  asset_value: 0,
  asset_match: 'none',
  weights: { volume: 0.25, velocity: 0.2, reputation: 0.3, diversity: 0.15, asset_criticality: 0.1 },
  total_weight: 1,
  zero_weight_fallback: false,
  refs: { volume: 50, velocity: 10, diversity: 5 },
  scored_at: '2026-12-06T07:38:12Z',
  inputs_version: 1,
} as RiskInputs;

const SCORED = {
  case_id: 'c36',
  verdict: 'TRUE_POSITIVE',
  confidence: 0.71,
  risk_score: 49.65,
  status: 'resolved',
  decision_by: 'analyst',
  entity: { type: 'ip', value: '192.0.2.176' },
  member_event_keys: Array.from({ length: 9 }, (_, i) => `k${i}`),
  first_seen_millis: at('2026-12-06T07:27:45Z'),
  created_at: '2026-12-06T07:38:12Z',
  acknowledged_at: '2026-12-06T07:48:12Z',
  status_history: [
    { from_status: 'new', to_status: 'escalated', at: '2026-12-06T07:38:12Z', by: 'system' },
    { from_status: 'escalated', to_status: 'investigating', at: '2026-12-06T07:48:12Z', by: 'asha.iyer' },
    { from_status: 'investigating', to_status: 'resolved', at: '2026-12-06T11:30:12Z', by: 'asha.iyer' },
  ],
  history: [
    { event: 'decision', status: 'needs_human', decision_by: 'system', ts: '2026-12-06T07:38:12Z' },
    { event: 'analyst_action', action: 'resolve', analyst: 'asha.iyer', ts: '2026-12-06T11:30:12Z' },
  ],
  risk_breakdown: { volume: 58.48, velocity: 9.69, reputation: 100, diversity: 20, asset_criticality: 0, inputs: INPUTS },
} as unknown as Case;

describe('gateReading: the confidence against the auto-close bar of today\'s policy', () => {
  const fp = { ...SCORED, verdict: 'FALSE_POSITIVE', confidence: 0.97, risk_score: 22, status: 'closed', decision_by: 'agent' } as unknown as Case;

  it('meets today\'s policy and states both conditions', () => {
    const g = gateReading(fp, { enabled: true, min_confidence: 0.85, max_risk_score: 30 });
    expect(g.kind).toBe('on');
    expect(g.result).toBe('eligible');
    expect(g.bar).toBeCloseTo(85);
    expect(g.barText).toBe('85%');
    expect(g.caption).toBe(
      "Meets today's auto-close policy: confidence 97% is at or above the 85% bar and risk 22 is at or below the 30 ceiling.",
    );
    expect(g.short).toBe('Meets bar 85% and ceiling 30');
    expect(g.name).toContain('Confidence 97 percent');
    expect(g.name).toContain("Today's auto-close bar for false-positive verdicts is 85%");
  });

  it('says which condition held the case for a person, and states the other', () => {
    const low = gateReading({ ...fp, confidence: 0.6 } as Case, { enabled: true, min_confidence: 0.85, max_risk_score: 30 });
    expect(low.result).toBe('held');
    expect(low.caption).toBe(
      "Held for a person by today's policy: confidence 60% is below the 85% bar; risk 22 is at or below the 30 ceiling.",
    );
    const risky = gateReading({ ...fp, risk_score: 50 } as Case, { enabled: true, min_confidence: 0.85, max_risk_score: 30 });
    expect(risky.caption).toBe(
      "Held for a person by today's policy: risk 50 is above the 30 ceiling, though confidence 97% is at or above the 85% bar.",
    );
    const none = gateReading(fp, { enabled: true, min_confidence: 0.85 });
    expect(none.caption).toContain('the policy sets no risk ceiling');
    // The band's one caption line.
    expect(low.short).toBe('Below bar 85%');
    expect(risky.short).toBe('Risk 22 above ceiling 30'.replace('22', '50'));
    expect(none.short).toBe('Meets bar 85%');
    const both = gateReading({ ...fp, confidence: 0.6, risk_score: 50 } as Case, { enabled: true, min_confidence: 0.85, max_risk_score: 30 });
    expect(both.short).toBe('Below bar 85%, risk above ceiling 30');
  });

  it('never prints "85% is below the 85% bar": rounding that would hide the comparison keeps a decimal', () => {
    expect(pctPair(84.9, 85)).toEqual(['84.9%', '85.0%']);
    expect(pctPair(85, 85)).toEqual(['85%', '85%']);
    expect(pctPair(71, 85)).toEqual(['71%', '85%']);
  });

  it('reads an auto-close switched off, needs human, an unknown policy and an unassessed case', () => {
    const off = gateReading(SCORED, { enabled: false, min_confidence: 0.95, max_risk_score: 10 });
    expect(off.kind).toBe('off');
    expect(off.bar).toBeNull();
    // A person has settled the case: "a person decides" would be the wrong tense.
    expect(off.caption).toBe("True-positive auto-close is off in today's policy.");
    expect(off.short).toBe('Auto-close off for true positives');
    const open = gateReading({ ...SCORED, status: 'escalated' } as Case, { enabled: false });
    expect(open.caption).toBe("True-positive auto-close is off in today's policy. A person decides.");
    // Beside a recorded automatic close, today's switch is a fact about today only.
    expect(gateReading(fp, { enabled: false }).caption).toBe("False-positive auto-close is off in today's policy.");
    const nh = gateReading({ ...SCORED, verdict: 'NEEDS_HUMAN' } as Case, { enabled: true, min_confidence: 0.5 });
    expect(nh.kind).toBe('needs_human');
    expect(nh.bar).toBeNull();
    expect(nh.caption).toBe('Needs-human verdicts never close automatically.');
    expect(nh.short).toBe('Never auto-closes');
    expect(gateReading(SCORED, undefined).caption).toBe("Today's auto-close policy is not known.");
    const unassessed = gateReading({ ...SCORED, verdict: null } as unknown as Case, undefined);
    expect(unassessed.kind).toBe('unassessed');
    expect(unassessed.verdictWords).toBe('Awaiting AI');
    expect(unassessed.confidence).toBeNull();
  });
});

describe('riskComposition: five weighted parts that add up to the score', () => {
  it('draws value x weight / total weight per factor, largest first, and names the largest', () => {
    const comp = riskComposition(SCORED, null, { enabled: false });
    expect(comp.recorded).toBe(true);
    expect(comp.shown).toBe(50);
    expect(comp.band).toBe('high');
    expect(comp.segments.map((s) => s.key)).toEqual(['reputation', 'volume', 'diversity', 'velocity', 'asset_criticality']);
    expect(comp.segments.map((s) => contributionText(s.contribution))).toEqual(['30', '14.6', '3', '1.9', '0']);
    const sum = comp.segments.reduce((t, s) => t + s.contribution, 0);
    expect(sum).toBeCloseTo(49.56, 1);
    expect(comp.lead).toBe('Mostly reputation');
    expect(comp.ceiling).toBeNull();
    expect(comp.name).toBe('Risk 50 out of 100, high: reputation 30, volume 14.6, diversity 3, velocity 1.9, asset criticality 0.');
  });

  it('says "Led by" below half, and shows the ceiling of today\'s policy when auto-close is on', () => {
    const spread = { ...SCORED, risk_breakdown: { ...SCORED.risk_breakdown, volume: 80, velocity: 50, reputation: 30, diversity: 40 } } as unknown as Case;
    expect(riskComposition(spread, null, undefined).lead).toBe('Led by volume and velocity');
    const none = { ...SCORED, risk_breakdown: { ...SCORED.risk_breakdown, volume: 0, velocity: 0, reputation: 0, diversity: 0 } } as unknown as Case;
    expect(riskComposition(none, null, undefined).lead).toBe('No factor added to the score');
    const fp = { ...SCORED, verdict: 'FALSE_POSITIVE' } as unknown as Case;
    expect(riskComposition(fp, null, { enabled: true, min_confidence: 0.85, max_risk_score: 30 }).ceiling).toBe(30);
    expect(riskComposition(fp, null, { enabled: false, max_risk_score: 30 }).ceiling).toBeNull();
    expect(riskComposition({ ...SCORED, verdict: 'NEEDS_HUMAN' } as Case, null, { enabled: true, max_risk_score: 30 }).ceiling).toBeNull();
  });

  it('never uses today\'s weights: without recorded weights it draws one part and lists the stored factors', () => {
    const legacy = { ...SCORED, risk_breakdown: { volume: 58, velocity: 9, reputation: 100, diversity: 20, asset_criticality: 0 } } as unknown as Case;
    const comp = riskComposition(legacy, null, undefined);
    expect(comp.recorded).toBe(false);
    expect(comp.segments).toEqual([]);
    // The factors ARE on the case; only the weights in force were not recorded (SUM-R5).
    expect(comp.unrecorded).toBe('The weights in force were not recorded, so the parts cannot be drawn.');
    expect(comp.stored.map((f) => [f.key, f.value])).toEqual([
      ['volume', 58],
      ['velocity', 9],
      ['reputation', 100],
      ['diversity', 20],
      ['asset_criticality', 0],
    ]);
    expect(comp.name).toBe(
      'Risk 50 out of 100, high: the weights in force were not recorded, so the parts cannot be drawn; stored factors, 0 to 100: volume 58, velocity 9, reputation 100, diversity 20, asset criticality 0.',
    );
    expect(comp.name).not.toContain('factors not recorded');
    // No factor at all: then the factors are what is missing.
    const bare = riskComposition({ ...SCORED, risk_breakdown: null } as unknown as Case, null, undefined);
    expect(bare.stored).toEqual([]);
    expect(bare.unrecorded).toBe('The factors were not recorded.');
    expect(riskComposition({ case_id: 'x' } as Case, null, undefined).name).toBe('No risk score recorded.');
    const e = storedFactorExplanation(comp.stored[0], 'What it measures.', '');
    expect(e.summary).toBe('Volume: stored factor 58 of 100. The weight in force was not recorded, so its part of the score cannot be shown.');
    expect(e.provenance).toBe('not_recorded');
  });

  it('lays each part at the sum of the parts before it, so the fill ends exactly at the score (SUM-R1)', () => {
    // CASE-000045 of the seeded demo: risk 29.1 against a ceiling of 30. Drawn by flow with
    // 2px gaps the fill crossed the ceiling tick; laid out by offsets it ends at 29.1.
    const fp = {
      ...SCORED,
      verdict: 'FALSE_POSITIVE',
      risk_score: 29.1,
      risk_breakdown: { volume: 45.6, velocity: 73.5, reputation: 0, diversity: 20, asset_criticality: 0, inputs: INPUTS },
    } as unknown as Case;
    const comp = riskComposition(fp, null, { enabled: true, min_confidence: 0.85, max_risk_score: 30 });
    let edge = 0;
    for (const seg of comp.segments) {
      expect(seg.offset).toBeCloseTo(edge, 9);
      edge = seg.offset + seg.contribution;
    }
    expect(edge).toBeCloseTo(29.1, 9);
    expect(edge).toBeLessThan(comp.ceiling as number);
  });

  it('explains each part as factor x weight over the weights', () => {
    const comp = riskComposition(SCORED, null, undefined);
    const e = factorExplanation(comp.segments[0], comp.denominator, 'What it measures.', 'This case.');
    expect(e.summary).toBe('Reputation: factor 100 x weight 0.3 / 1 = 30 of the score.');
    expect(e.provenance).toBe('recorded');
    expect(e.caveats).toEqual(['What it measures.', 'This case.']);
  });
});

describe('the SLA clocks', () => {
  const now = at('2026-12-08T20:00:00Z');

  it('words a met, a running, an overdue and a late clock, and one that is never due', () => {
    expect(slaClockRow('response', { target_minutes: 120, start_at: null, due_at: null, stopped_at: null, stop_source: null, elapsed_minutes: 10, running: false, state: 'met' }, now)?.words).toBe('Met in 10m of 2h');
    expect(slaClockRow('response', { target_minutes: 480, start_at: null, due_at: null, stopped_at: null, stop_source: null, elapsed_minutes: 0, running: false, state: 'met' }, now)?.words).toBe('Met in under 1m of 8h');
    const running = slaClockRow('response', { target_minutes: 120, start_at: '2026-12-08T19:00:00Z', due_at: '2026-12-08T21:00:00Z', stopped_at: null, stop_source: null, elapsed_minutes: 1, running: true, state: 'ok' }, now);
    // A running clock is read to now, never the elapsed time of the read.
    expect(running?.elapsed).toBeCloseTo(60);
    expect(running?.words).toBe('1h left of 2h');
    const over = slaClockRow('response', { target_minutes: 120, start_at: '2026-12-06T23:43:00Z', due_at: '2026-12-07T01:43:00Z', stopped_at: null, stop_source: null, elapsed_minutes: 1, running: true, state: 'breached' }, now);
    expect(over?.state).toBe('breached');
    expect(over?.words).toBe('Overdue by 42h');
    expect(over?.fraction).toBeGreaterThan(4);
    const late = slaClockRow('resolution', { target_minutes: 60, start_at: null, due_at: null, stopped_at: null, stop_source: null, elapsed_minutes: 240, running: false, state: 'breached' }, now);
    expect(late?.words).toBe('Late by 3h');
    expect(slaClockRow('resolution', { target_minutes: 60, start_at: '2026-12-08T19:00:00Z', due_at: null, stopped_at: null, stop_source: null, elapsed_minutes: 1, running: true, state: 'ok' }, now)?.words).toBe('Not due');
    expect(slaClockRow('response', { target_minutes: null, start_at: null, due_at: null, stopped_at: null, stop_source: null, elapsed_minutes: 1, running: true, state: 'ok' }, now)).toBeNull();
  });

  it('reads the instrument from the server reading: the header\'s phrase, then one row per clock', () => {
    const reading: SlaReadingWire = {
      clock: 'resolution',
      start_at: '2026-12-06T07:38:12Z',
      anchor: 'acknowledged',
      responded_at: '2026-12-06T07:48:12Z',
      target_minutes: 1440,
      due_at: '2026-12-07T07:38:12Z',
      elapsed_minutes: 232,
      state: 'met',
      priority: 'P3',
      priority_source: 'priority_matrix',
      running: false,
      breached: false,
      clocks: {
        response: { target_minutes: 120, start_at: '2026-12-06T07:38:12Z', due_at: '2026-12-06T09:38:12Z', stopped_at: '2026-12-06T07:48:12Z', stop_source: 'acknowledged', elapsed_minutes: 10, running: false, state: 'met' },
        resolution: { target_minutes: 1440, start_at: '2026-12-06T07:38:12Z', due_at: '2026-12-07T07:38:12Z', stopped_at: '2026-12-06T11:30:12Z', stop_source: 'terminal', elapsed_minutes: 232, running: false, state: 'met' },
      },
      computed_by: 'server',
    };
    const sla = slaInstrument(reading, now);
    expect(sla?.headline).toBe('SLA met');
    expect(sla?.priority).toBe('P3');
    expect(sla?.clocks.map((r) => r.words)).toEqual(['Met in 10m of 2h', 'Met in 3h 52m of 24h']);
    expect(sla?.clocks[0].wire?.clock).toBe('response');
    expect(sla?.name).toBe('SLA P3: SLA met. Response clock: Met in 10m of 2h. Resolution clock: Met in 3h 52m of 24h.');
    expect(slaInstrument(null, now)).toBeNull();
  });

  it('prints durations as minutes, hours and minutes, days and hours', () => {
    expect(durationWords(45)).toBe('45m');
    expect(durationWords(120)).toBe('2h');
    expect(durationWords(232)).toBe('3h 52m');
    expect(durationWords(4320)).toBe('3d');
    expect(durationWords(6353)).toBe('4d 10h');
    // Rounded hours never read "2d 24h": they carry into a day.
    expect(durationWords(4320 - 13)).toBe('3d');
  });
});

describe('the Activity lanes: two scales, never one axis', () => {
  const now = at('2026-12-08T20:00:00Z');
  const rows = (n: number, from = '2026-12-06T07:27:45Z', stepSeconds = 60): CaseEventRow[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `e${i}`,
      ts: new Date(at(from) + i * stepSeconds * 1000).toISOString(),
      severity: i === 0 ? 45 : 90,
    }));

  it('draws one tick per event from the events read, weighted by the case\'s own highest severity', () => {
    const lane = detectionLane(SCORED, { status: 'ready', rows: rows(9), expected: 9, truncated: false });
    expect(lane.endSource).toBe('events');
    expect(lane.ticks).toHaveLength(9);
    expect(lane.ticks?.[0].at).toBe(0);
    expect(lane.ticks?.[8].at).toBe(1);
    expect(lane.ticks?.[0].weight).toBeCloseTo(0.5);
    expect(lane.ticks?.[1].weight).toBe(1);
    expect(lane.name).toBe('Detection window: 9 events from 07:27 to 07:35 UTC, over 8m.');
  });

  it(`draws a histogram past ${TICK_MAX} events, which a full page of the events read reaches`, () => {
    // The read asks for one page; the histogram must be reachable inside it (SUM-R2).
    expect(TICK_MAX).toBeLessThan(CASE_EVENTS_PAGE);
    const lane = detectionLane(SCORED, { status: 'ready', rows: rows(TICK_MAX + 1), expected: TICK_MAX + 1, truncated: false });
    expect(lane.ticks).toBeNull();
    expect(lane.buckets).toHaveLength(24);
    expect(lane.buckets?.reduce((t, b) => t + b.count, 0)).toBe(TICK_MAX + 1);
    expect(lane.count).toBe(TICK_MAX + 1);
    expect(lane.sample).toBeNull();
    expect(lane.sampleWords).toBe('');
  });

  it('says when the ticks are only the first page read, and never understates the window (SUM-R2)', () => {
    // 500 member events; the read returns the first 50, all inside the first minute.
    const big = {
      ...SCORED,
      member_event_keys: Array.from({ length: 500 }, (_, i) => `k${i}`),
      risk_breakdown: { ...SCORED.risk_breakdown, inputs: { ...INPUTS, event_count: 500, span_seconds: 4 * 3600 } },
    } as unknown as Case;
    const first50 = rows(CASE_EVENTS_PAGE, '2026-12-06T07:27:45Z', 1);
    const lane = detectionLane(big, { status: 'ready', rows: first50, expected: 500, truncated: true });
    expect(lane.count).toBe(500);
    expect(lane.sample).toBe(CASE_EVENTS_PAGE);
    expect(lane.sampleWords).toBe('first 50 shown');
    // The window runs to the last event at scoring (4 hours), not the 50th event's time.
    expect(lane.end).toBe(at('2026-12-06T07:27:45Z') + 4 * 3600_000);
    expect(lane.endSource).toBe('scoring');
    expect(lane.form).toBe('axis');
    expect(lane.buckets?.reduce((t, b) => t + b.count, 0)).toBe(CASE_EVENTS_PAGE);
    expect(lane.name).toBe('Detection window: 500 events (the first 50 read) from 07:27 to 11:27 UTC at scoring, over 4h.');
    // Without a span at scoring the 50 read collapse to one moment: only the first time is
    // known, said so; never "500 events at 07:27".
    const noSpan = { ...big, risk_breakdown: null } as unknown as Case;
    const burst = rows(CASE_EVENTS_PAGE, '2026-12-06T07:27:45Z', 0);
    const point = detectionLane(noSpan, { status: 'ready', rows: burst, expected: 500, truncated: true });
    expect(point.form).toBe('single');
    expect(point.pointWords).toBe('500 events, the first at 07:27 UTC');
    expect(point.name).toBe('Detection window: 500 events, the first at 07:27 UTC (the first 50 read).');
    // A whole read is never called a sample.
    const whole = detectionLane(SCORED, { status: 'ready', rows: rows(9), expected: 9, truncated: false });
    expect(whole.sample).toBeNull();
    expect(whole.endSource).toBe('events');
  });

  it('without the read, spans the first event to the first event plus the span recorded at scoring, said so', () => {
    expect(lastSeenAtScoring(SCORED)).toBe(at('2026-12-06T07:27:45Z') + 557_333);
    const lane = detectionLane(SCORED, { status: 'off', reason: 'no_access' });
    expect(lane.endSource).toBe('scoring');
    expect(lane.ticks).toBeNull();
    expect(lane.note).toBe('The events need access to read sources.');
    expect(lane.name).toBe('Detection window: 9 events from 07:27 to 07:37 UTC at scoring, over 9m 17s.'.replace('9m 17s', spanWords(557_333)));
    expect(lane.form).toBe('axis');
    // No recorded span: one point and words, never an empty axis or a made-up end.
    const bare = detectionLane({ ...SCORED, risk_breakdown: null } as unknown as Case, null);
    expect(bare.form).toBe('single');
    expect(bare.end).toBeNull();
    expect(bare.pointWords).toBe('9 events, the first at 07:27 UTC');
    expect(bare.name).toBe('Detection window: 9 events, the first at 07:27 UTC; the span was not recorded.');
  });

  it('draws a one-event case as one point with its time, never an empty axis', () => {
    const one = { ...SCORED, member_event_keys: ['k0'], risk_breakdown: { ...SCORED.risk_breakdown, inputs: { ...INPUTS, event_count: 1, span_seconds: 0 } } } as unknown as Case;
    const lane = detectionLane(one, { status: 'ready', rows: rows(1), expected: 1, truncated: false });
    expect(lane.form).toBe('single');
    expect(lane.ticks).toBeNull();
    expect(lane.pointWords).toBe('1 event at 07:27 UTC');
    const scored = detectionLane(one, null);
    expect(scored.form).toBe('single');
    expect(scored.pointWords).toBe('1 event at 07:27 UTC');
  });

  it('says why the events are not drawn', () => {
    expect(eventsNote({ status: 'unavailable', reason: 'aged_out' })).toBe('The source no longer holds these events.');
    expect(eventsNote({ status: 'unavailable', reason: 'push_source_not_retrievable' })).toBe('A push source cannot be read back.');
    expect(eventsNote({ status: 'unavailable', reason: 'source_unavailable' })).toBe('The source is not available.');
    expect(eventsNote({ status: 'failed' })).toBe('The events could not be read from the source.');
    expect(eventsNote({ status: 'ready', rows: [], expected: 0, truncated: false })).toBe('');
  });

  it('runs the case clock from the opening to the close, with the time to detect, to respond and to resolve', () => {
    const lane = caseClockLane(SCORED, now)!;
    expect(lane.open).toBe(false);
    expect(terminalAt(SCORED)).toBe(at('2026-12-06T11:30:12Z'));
    expect(lane.endLabel).toBe('Resolved');
    expect(lane.detect).toBe('10m to detect');
    expect(lane.braces.map((b) => b.label)).toEqual(['10m to first response', '3h 52m to resolve']);
    expect(lane.headline).toBe('Resolved after 3h 52m');
    expect(lane.endedAt).toBe(at('2026-12-06T11:30:12Z'));
    // Every row at its real time; the person's acknowledgement is a marker of its own.
    expect(lane.markers.map((m) => [m.n, m.title, m.who])).toEqual([
      [1, 'Case opened', ''],
      [2, 'Sent to an analyst by the case policy', ''],
      [3, 'Acknowledged', 'asha.iyer'],
      [4, expect.stringMatching(/^Resolved/), 'asha.iyer'],
    ]);
    const span = at('2026-12-06T11:30:12Z') - at('2026-12-06T07:38:12Z');
    expect(lane.markers[1].at).toBe(0);
    expect(lane.markers[2].at).toBeCloseTo(600_000 / span);
    expect(lane.markers[3].at).toBe(1);
    // The first-response brace ends on the acknowledgement marker.
    expect(lane.braces[0].to).toBeCloseTo(lane.markers[2].at);
    expect(lane.instant).toBe(false);
    expect(lane.afterLast).toBe(`${spanWords(at('2026-12-06T07:38:12Z') - (at('2026-12-06T07:27:45Z') + 557_333))} after the last event`);
    expect(lane.name).toContain('10m to detect.');
  });

  it('never pads a close: a case closed at its opening reads so, with one combined marker and no lane', () => {
    const instant = {
      ...SCORED,
      verdict: 'FALSE_POSITIVE',
      status: 'closed',
      decision_by: 'agent',
      acknowledged_at: null,
      status_history: [{ from_status: 'new', to_status: 'closed', at: '2026-12-06T07:38:12Z', by: 'agent' }],
      history: [{ event: 'decision', status: 'closed', decision_by: 'agent', ts: '2026-12-06T07:38:12Z' }],
    } as unknown as Case;
    const lane = caseClockLane(instant, now)!;
    expect(lane.instant).toBe(true);
    expect(lane.endedAt).toBe(at('2026-12-06T07:38:12Z'));
    expect(lane.headline).toBe('Closed at opening');
    // The drawn end keeps a minute so a lane has length, but nothing prints it.
    expect(lane.end - lane.start).toBe(60_000);
    expect(lane.braces).toEqual([]);
    expect(lane.name).toContain('closed at the same moment');
    expect(lane.name).not.toContain('07:39');
    const later = caseClockLane({ ...instant, status_history: [{ to_status: 'closed', at: '2026-12-06T07:38:40Z', by: 'agent' }] } as unknown as Case, now)!;
    expect(later.headline).toBe('Closed in under 1m');
  });

  it('marks the SLA due times inside the lane and hatches the overdue stretch of a running clock', () => {
    const held = { ...SCORED, status: 'escalated', status_history: [], acknowledged_at: null, history: [{ event: 'decision', status: 'needs_human', ts: '2026-12-06T07:38:12Z' }] } as unknown as Case;
    const sla = {
      clock: 'response',
      state: 'breached',
      clocks: {
        response: { target_minutes: 120, start_at: '2026-12-06T07:38:12Z', due_at: '2026-12-06T09:38:12Z', stopped_at: null, stop_source: null, elapsed_minutes: null, running: true, state: 'breached' },
        resolution: { target_minutes: 1440, start_at: '2026-12-06T07:38:12Z', due_at: '2026-12-07T07:38:12Z', stopped_at: null, stop_source: null, elapsed_minutes: null, running: true, state: 'breached' },
      },
    } as unknown as SlaReadingWire;
    const lane = caseClockLane(held, now, sla)!;
    expect(lane.dues.map((d) => [d.key, d.label, d.missed])).toEqual([
      ['response', 'Response due', true],
      ['resolution', 'Resolution due', true],
    ]);
    expect(lane.overdueFrom).toBeCloseTo(lane.dues[0].at);
    expect(lane.name).toContain('Response due at');
    // A due time past the lane's end is not drawn.
    expect(caseClockLane(held, at('2026-12-06T08:00:00Z'), sla)!.dues).toEqual([]);
  });

  it('runs an open case to now, so a four-day hold reads on its own scale', () => {
    const held = { ...SCORED, status: 'on_hold', created_at: '2026-12-04T10:05:00Z', first_seen_millis: at('2026-12-04T09:39:00Z'), status_history: [], acknowledged_at: null, history: [{ event: 'decision', status: 'needs_human', ts: '2026-12-04T10:05:00Z' }] } as unknown as Case;
    const lane = caseClockLane(held, now)!;
    expect(lane.open).toBe(true);
    expect(lane.endLabel).toBe('now');
    expect(lane.end).toBe(now);
    expect(spanWords(lane.end - lane.start)).toBe('4d 10h');
    expect(lane.braces).toEqual([]);
    expect(caseClockLane({ case_id: 'x' } as Case, now)).toBeNull();
  });

  it('merges markers of one moment into one ("1-2") at the first one\'s real time, never moving them', () => {
    const m = (n: number, at: number, kind: 'code' | 'analyst' | 'source' = 'code') => ({ key: `k${n}`, n, at, ms: 0, title: '', who: '', kind, note: '' });
    const clusters = clusterMarkers([m(1, 0), m(2, 0), m(3, 0.004, 'analyst'), m(4, 0.5), m(5, 1, 'analyst')], 0.03);
    expect(clusters.map((c) => [c.label, c.at, c.kind])).toEqual([
      ['1-3', 0, 'analyst'],
      ['4', 0.5, 'code'],
      ['5', 1, 'analyst'],
    ]);
    // A wide lane keeps them apart.
    expect(clusterMarkers([m(1, 0), m(2, 0.004)], 0.001).map((c) => c.label)).toEqual(['1', '2']);
  });

  it('adds a person\'s status moves and the recorded acknowledgement once, never the code\'s moves', () => {
    const rows = clockRows({
      ...SCORED,
      status: 'on_hold',
      acknowledged_at: '2026-12-06T07:50:00Z',
      status_history: [
        { from_status: 'new', to_status: 'escalated', at: '2026-12-06T07:38:12Z', by: 'system' },
        { from_status: 'escalated', to_status: 'on_hold', at: '2026-12-06T08:10:00Z', by: 'meera.pillai' },
      ],
      history: [{ event: 'decision', status: 'needs_human', decision_by: 'system', ts: '2026-12-06T07:38:12Z' }],
    } as unknown as Case);
    expect(rows.map((r) => [r.title, r.who, r.kind])).toEqual([
      ['Case opened', '', 'code'],
      ['Sent to an analyst by the case policy', '', 'code'],
      ['Acknowledged', '', 'analyst'],
      ['Put on hold', 'meera.pillai', 'analyst'],
    ]);
  });
});

describe('scopeReading: the values the case touches, with counts', () => {
  const read = {
    status: 'ready' as const,
    expected: 4,
    truncated: false,
    rows: [
      { id: '1', ts: '', source_ip: '192.0.2.176', user: 'anonymous', host: 'web-api', _raw: { dst: '10.80.0.12' } },
      { id: '2', ts: '', source_ip: '192.0.2.176', user: 'anonymous', host: 'web-api', _raw: { destination: { ip: '10.80.0.13' } } },
      { id: '3', ts: '', source_ip: '192.0.2.176', user: 'svc', host: 'web-api', _raw: {} },
      { id: '4', ts: '', source_ip: '198.51.100.7', user: 'svc', host: 'web-api', _raw: {} },
    ] as CaseEventRow[],
  };

  it('draws who touched what: sources to targets, counted per pair, the primary entity in the flow', () => {
    const scope = scopeReading(SCORED, read);
    expect(scope.counted).toBe(true);
    expect(scope.total).toBe(4);
    expect(scope.uniform).toBe(false);
    const flow = scope.flow!;
    expect(flow.from.map((n) => [n.value, n.primary, n.count])).toEqual([
      ['192.0.2.176', true, 3],
      ['198.51.100.7', false, 1],
    ]);
    expect(flow.to.map((n) => [n.role, n.value])).toEqual([
      ['host', 'web-api'],
      ['destination', '10.80.0.12'],
      ['destination', '10.80.0.13'],
    ]);
    expect(flow.edges.map((e) => e.count).reduce((t, n) => t + n, 0)).toBe(4);
    // The reading names each node's role and scope, and the primary IP's reputation.
    expect(flow.name).toContain(
      '192.0.2.176 (primary source IP, external, reputation malicious at scoring) to 10.80.0.12 (destination, internal), 1 event',
    );
    // The other values: never a value the flow already draws.
    expect(scope.rows.map((r) => [r.role, r.value, r.count])).toEqual([
      ['user', 'anonymous', 2],
      ['user', 'svc', 2],
    ]);
    expect(SCOPE_MAX).toBe(6);
    expect(scope.more).toBe(0);
  });

  it('says it once when every value is in every event, and starts a user case at the user', () => {
    const same = { ...read, expected: 3, rows: read.rows.slice(0, 1).concat(read.rows.slice(0, 1), read.rows.slice(0, 1)).map((r, i) => ({ ...r, id: String(i) })) };
    const scope = scopeReading(SCORED, same);
    expect(scope.uniform).toBe(true);
    const user = scopeReading({ ...SCORED, entity: { type: 'user', value: 'anonymous' } } as unknown as Case, same);
    expect(user.flow!.from.map((n) => [n.role, n.value, n.primary])).toEqual([['user', 'anonymous', true]]);
    expect(user.rows.map((r) => r.value)).toContain('192.0.2.176');
  });

  it('carries the primary IP\'s reputation as recorded at scoring, never a fresh lookup', () => {
    expect(scopeReputation(SCORED)).toMatchObject({ value: 100, tier: 'malicious', words: 'Malicious, at scoring' });
    const off = { ...SCORED, risk_breakdown: { ...SCORED.risk_breakdown, inputs: { ...INPUTS, reputation_source: 'enrichment_off' } } } as unknown as Case;
    expect(scopeReputation(off)).toBeNull();
    expect(scopeReputation({ ...SCORED, entity: { type: 'user', value: 'x' } } as unknown as Case)).toBeNull();
    const low = { ...SCORED, risk_breakdown: { ...SCORED.risk_breakdown, inputs: { ...INPUTS, reputation_input: 17 } } } as unknown as Case;
    expect(scopeReputation(low)?.words).toBe('Low risk, at scoring');
  });

  it('names each Copy button by the role and the value it copies, without a middle dot (A11Y-6)', () => {
    expect(copyLabel('Primary · source IP', '192.0.2.176')).toBe('Copy source IP 192.0.2.176');
    expect(copyLabel('Host', 'vpn01')).toBe('Copy host vpn01');
    expect(copyLabel('Primary · user', 'vpatel')).toBe('Copy user vpatel');
    expect(copyLabel('Destination', '10.0.0.1')).toBe('Copy destination 10.0.0.1');
    expect(copyLabel('Host', 'h'.repeat(200))).toBe(`Copy host ${'h'.repeat(80)}...`);
    const scope = scopeReading(SCORED, read);
    const labels = [...scope.flow!.from, ...scope.flow!.to].map((n) => copyLabel(n.roleWords, n.value));
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels.join(' ')).not.toContain('·');
  });

  it('reads a destination by the ECS path first, then the common short names', () => {
    expect(destinationOf({ id: 'a', ts: '', _raw: { destination: { ip: '10.0.0.1' }, dst: '10.0.0.2' } })).toBe('10.0.0.1');
    expect(destinationOf({ id: 'a', ts: '', _raw: { dest_ip: '10.0.0.3' } })).toBe('10.0.0.3');
    expect(destinationOf({ id: 'a', ts: '', _raw: {} })).toBe('');
    expect(destinationOf({ id: 'a', ts: '' })).toBe('');
  });

  it('without the read, shows the primary entity and the recorded rule values, and says why', () => {
    const scope = scopeReading(SCORED, { status: 'unavailable', reason: 'aged_out' });
    expect(scope.counted).toBe(false);
    expect(scope.rows.map((r) => [r.role, r.value])).toEqual([
      ['source', '192.0.2.176'],
      ['rule', 'LP QRadar: web exploit followed by web shell'],
    ]);
    expect(scope.rows[0].count).toBe(9);
    expect(scope.rows[0].roleWords).toBe('Primary · IP');
    expect(scope.note).toBe('The source no longer holds these events.');
  });
});

describe('chainReading: techniques, never tactics, each drawn once at its home tactic', () => {
  const T1078 = { id: 'T1078', name: 'Valid Accounts', tactics: ['Stealth', 'Persistence', 'Privilege Escalation', 'Initial Access'] };
  const T1566 = { id: 'T1566', name: 'Phishing', tactics: ['Initial Access'] };

  it('reads T1078 alone as one technique listed under four tactics, not a four-step chain', () => {
    const chain = chainReading({ techniques: [T1078], total: 1 });
    expect(chain.form).toBe('compact');
    expect(chain.caption).toBe('1 technique, listed under 4 tactics');
    expect(chain.techniques).toHaveLength(1);
    expect(chain.techniques[0]).toMatchObject({ id: 'T1078', home: 'Initial Access', tactics: ['Initial Access', 'Persistence', 'Privilege Escalation', 'Stealth'] });
    // One chip (no arrow can join the tactics of one technique), one home tick, three also-listed ticks, one bracket.
    expect(chain.groups.map((g) => [g.tactic, g.techniques.map((t) => t.id)])).toEqual([['Initial Access', ['T1078']]]);
    expect(chain.cells.filter((c) => c.state === 'home').map((c) => c.tactic)).toEqual(['Initial Access']);
    expect(chain.cells.filter((c) => c.state === 'also').map((c) => c.tactic)).toEqual(['Persistence', 'Privilege Escalation', 'Stealth']);
    expect(chain.spans).toEqual([{ id: 'T1078', from: 2, to: 6 }]);
    expect(chain.name).toBe(
      'Attack chain: 1 technique, listed under 4 tactics. T1078 Valid Accounts, under Initial Access, also listed under Persistence, Privilege Escalation and Stealth.',
    );
    expect(chain.name).not.toContain('of 15');
  });

  it('reads T1566 with T1078 as two techniques at one home tactic, compact, with the rest in Threat context', () => {
    const chain = chainReading({ techniques: [T1078, T1566], total: 3 });
    expect(FULL_STRIP_AT).toBe(4);
    expect(chain.form).toBe('compact');
    expect(chain.caption).toBe('2 techniques, listed under 4 tactics');
    expect(chain.groups).toHaveLength(1);
    expect(chain.groups[0].techniques.map((t) => t.id)).toEqual(['T1078', 'T1566']);
    expect(chain.cells).toHaveLength(15);
    expect(chain.more).toBe(1);
    expect(chain.name).toContain('1 more technique in Threat context');
    expect(chainCaption(2, 2)).toBe('2 techniques');
    expect(chainCaption(1, 1)).toBe('1 technique');
  });

  it('picks the full strip by the number of techniques, never by lit tactics', () => {
    const four = chainReading({
      techniques: [
        T1566,
        { id: 'T1059', name: 'Command and Scripting Interpreter', tactics: ['Execution'] },
        { id: 'T1003', name: 'OS Credential Dumping', tactics: ['Credential Access'] },
        { id: 'T1041', name: 'Exfiltration Over C2 Channel', tactics: ['Exfiltration'] },
      ],
      total: 4,
    });
    expect(four.form).toBe('full');
    expect(four.groups.map((g) => g.tactic)).toEqual(['Initial Access', 'Execution', 'Credential Access', 'Exfiltration']);
    expect(chainReading({ techniques: [T1078, T1566, { id: 'T1110', name: 'Brute Force', tactics: ['Credential Access'] }], total: 3 }).form).toBe('compact');
  });

  it('draws one or two lit tactics compact, adds a retired tactic in its place, and nothing for no technique', () => {
    const one = chainReading({ techniques: [{ id: 'T1190', name: 'Exploit Public-Facing Application', tactics: ['Initial Access'] }], total: 1 });
    expect(one.form).toBe('compact');
    const legacy = chainReading({ techniques: [{ id: 'T1027', name: 'Obfuscated Files', tactics: ['Defense Evasion'] }], total: 1 });
    expect(legacy.cells).toHaveLength(16);
    expect(legacy.cells.findIndex((c) => c.tactic === 'Defense Evasion')).toBe(6);
    expect(chainReading(null).form).toBe('none');
    expect(chainReading({ techniques: [], total: 0 }).name).toBe('Attack chain: no technique mapped.');
  });
});

describe('the campaign label and the Response phase labels', () => {
  it('never leaves a campaign unnamed', () => {
    const base = { id: 'campaign-fe2d225d', name: '', case_count: 2, entities: [{ entity_type: 'user', value: 'vpatel' }], mitre: ['T1566', 'T1078', 'bad'] };
    expect(campaignLabel(base)).toBe('Campaign of 2 cases: user vpatel, T1566 and T1078');
    expect(campaignLabel({ ...base, entities: [{ entity_type: 'ip', value: '192.0.2.9' }], mitre: [] })).toBe('Campaign of 2 cases: IP 192.0.2.9');
    expect(campaignLabel({ ...base, name: 'Payout fraud wave' })).toBe('Payout fraud wave');
    expect(campaignLabel({ ...base, case_count: 0, entities: [], mitre: [] })).toBe('campaign-fe2d225d');
    expect(MIX_BAR_AT).toBe(4);
  });

  it('fits a phase name to its group: the name, else its short form, never fewer letters (A11Y-4)', () => {
    expect(phaseLabelFor('recover', null)).toBe('Recover');
    expect(phaseLabelFor('recover', 120)).toBe('Recover');
    expect(phaseLabelFor('recover', 42)).toBe('Recov.');
    // Too narrow for the short form: null, and the strip draws one row per phase.
    expect(phaseLabelFor('recover', 28)).toBeNull();
    expect(phaseLabelFor('recover', 12)).toBeNull();
    expect(phaseLabelFor('contain', 40)).toBeNull();
    expect(phaseLabelFor('close', 60)).toBe('Close');
  });
});

describe('related cases', () => {
  it('reads the triage read defensively: no self, no repeats, known relationship tokens, at most five', () => {
    const raw = {
      related: [
        { case_id: 'self' },
        { case_id: 'a', case_number: 'CASE-1', title: 'x', verdict: 'TRUE_POSITIVE', status: 'closed', created_at: null, relationship: ['same_entity', 'bogus', 'same_entity'] },
        { case_id: 'a' },
        { nope: 1 },
        ...Array.from({ length: 6 }, (_, i) => ({ case_id: `b${i}` })),
      ],
    };
    const out = readTriageRelated(raw, 'self')!;
    expect(out).toHaveLength(5);
    expect(out[0]).toEqual({ case_id: 'a', case_number: 'CASE-1', title: 'x', verdict: 'TRUE_POSITIVE', status: 'closed', created_at: null, relationship: ['same_entity'] });
    expect(readTriageRelated({}, 'self')).toBeNull();
    expect(readTriageRelated({ related: 'x' }, 'self')).toBeNull();
  });

  it('words how a case relates, and draws the verdict mix', () => {
    expect(relationshipWords(['same_entity', 'same_rule'], 'user')).toBe('Same user · same rule');
    expect(relationshipWords(['same_entity'], 'ip')).toBe('Same IP');
    expect(relationshipWords(['correlated', 'same_entity'], 'host')).toBe('Same host · linked by correlation');
    expect(relationshipWords(['correlated'], 'user')).toBe('Linked by correlation');
    const reading = relatedReading(
      { case_id: 'me', entity: { type: 'user', value: 'vpatel' }, related_case_ids: ['me', 'linked-only'] } as unknown as Case,
      [
        { case_id: 'c43', case_number: 'CASE-000043', title: 't', verdict: 'NEEDS_HUMAN', status: 'investigating', created_at: null, relationship: ['same_entity'] },
        { case_id: 'c34', case_number: 'CASE-000034', title: 't', verdict: 'FALSE_POSITIVE', status: 'closed', created_at: null, relationship: ['same_entity'] },
      ],
    );
    expect(reading.items.map((i) => [i.label, i.verdictShort, i.relationWords])).toEqual([
      ['CASE-000043', 'Needs human', 'Same user'],
      ['CASE-000034', 'False positive', 'Same user'],
      ['linked-only', 'Not read', 'Linked by correlation'],
    ]);
    // A linked case the read never resolved is "not read", never "not assessed" (SUM-R4).
    expect(reading.mix.map((m) => [m.key, m.count])).toEqual([
      ['NEEDS_HUMAN', 1],
      ['FALSE_POSITIVE', 1],
      ['NOT_READ', 1],
    ]);
    expect(reading.name).toBe('3 related cases: 1 needs human review, 1 false positive, 1 not read.');
    expect(reading.more).toBe(0);
    // A case the read resolved without a verdict is the one "not assessed".
    const unassessed = relatedReading({ case_id: 'me' } as unknown as Case, [
      { case_id: 'c9', case_number: 'CASE-9', title: '', verdict: null, status: 'new', created_at: null, relationship: ['correlated'] },
    ]);
    expect(unassessed.mix).toEqual([{ key: 'NONE', words: 'not assessed', count: 1 }]);
  });

  it('shows at most five rows and counts the rest, the read cases first (SUM-R4)', () => {
    const linked = Array.from({ length: 12 }, (_, i) => `l${i}`);
    const resolved = linked.slice(0, 5).map((id) => ({
      case_id: id,
      case_number: id.toUpperCase(),
      title: '',
      verdict: 'TRUE_POSITIVE',
      status: 'closed',
      created_at: null,
      relationship: ['correlated' as const],
    }));
    const reading = relatedReading({ case_id: 'me', related_case_ids: linked } as unknown as Case, resolved);
    expect(RELATED_ROWS_MAX).toBe(5);
    expect(reading.items.map((i) => i.case_id)).toEqual(['l0', 'l1', 'l2', 'l3', 'l4']);
    expect(reading.items.every((i) => i.read)).toBe(true);
    expect(reading.total).toBe(12);
    expect(reading.more).toBe(7);
    expect(reading.mix.map((m) => [m.key, m.count])).toEqual([
      ['TRUE_POSITIVE', 5],
      ['NOT_READ', 7],
    ]);
    expect(reading.name).toBe('12 related cases: 5 true positive, 7 not read. 5 listed; 7 more on Evidence.');
    // Before the triage read answers, every linked id is "not read", still at most five rows.
    const before = relatedReading({ case_id: 'me', related_case_ids: linked } as unknown as Case, null);
    expect(before.items).toHaveLength(5);
    expect(before.mix).toEqual([{ key: 'NOT_READ', words: 'not read', count: 12 }]);
    expect(before.items.map((i) => mixKey(i))).toEqual(Array(5).fill('NOT_READ'));
  });
});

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
import { caseClockLane, detectionLane, eventsNote, spanWords, TICK_MAX, terminalAt } from '../activity-model';
import { spreadMarkers } from '../ActivityModule';
import { chainReading, FULL_STRIP_AT } from '../chain-model';
import { lastSeenAtScoring } from '../model';
import { relatedReading, relationshipWords } from '../related-model';
import { destinationOf, SCOPE_MAX, scopeReading } from '../scope-model';
import {
  contributionText,
  durationWords,
  factorExplanation,
  gateReading,
  pctPair,
  riskComposition,
  slaClockRow,
  slaInstrument,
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
    expect(off.caption).toBe("True-positive auto-close is off in today's policy. A person decides.");
    // Beside a recorded automatic close, today's switch is a fact about today only.
    expect(gateReading(fp, { enabled: false }).caption).toBe("False-positive auto-close is off in today's policy.");
    const nh = gateReading({ ...SCORED, verdict: 'NEEDS_HUMAN' } as Case, { enabled: true, min_confidence: 0.5 });
    expect(nh.kind).toBe('needs_human');
    expect(nh.bar).toBeNull();
    expect(nh.caption).toBe('Needs-human verdicts never close automatically. A person decides.');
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

  it('never uses today\'s weights: a score without recorded inputs draws one part, "factors not recorded"', () => {
    const legacy = { ...SCORED, risk_breakdown: { volume: 58, velocity: 9, reputation: 100, diversity: 20, asset_criticality: 0 } } as unknown as Case;
    const comp = riskComposition(legacy, null, undefined);
    expect(comp.recorded).toBe(false);
    expect(comp.segments).toEqual([]);
    expect(comp.name).toContain('factors not recorded');
    expect(riskComposition({ case_id: 'x' } as Case, null, undefined).name).toBe('No risk score recorded.');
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

  it(`draws a histogram past ${TICK_MAX} events`, () => {
    const lane = detectionLane(SCORED, { status: 'ready', rows: rows(TICK_MAX + 1), expected: 80, truncated: true });
    expect(lane.ticks).toBeNull();
    expect(lane.buckets).toHaveLength(24);
    expect(lane.buckets?.reduce((t, b) => t + b.count, 0)).toBe(TICK_MAX + 1);
    expect(lane.count).toBe(80);
    expect(lane.name).toContain(`(the first ${TICK_MAX + 1} read)`);
  });

  it('without the read, spans the first event to the first event plus the span recorded at scoring, said so', () => {
    expect(lastSeenAtScoring(SCORED)).toBe(at('2026-12-06T07:27:45Z') + 557_333);
    const lane = detectionLane(SCORED, { status: 'off', reason: 'no_access' });
    expect(lane.endSource).toBe('scoring');
    expect(lane.ticks).toBeNull();
    expect(lane.note).toBe('The events need access to read sources.');
    expect(lane.name).toBe('Detection window: 9 events from 07:27 to 07:37 UTC at scoring, over 9m 17s.'.replace('9m 17s', spanWords(557_333)));
    // No recorded span: only the first time, never a made-up end.
    const bare = detectionLane({ ...SCORED, risk_breakdown: null } as unknown as Case, null);
    expect(bare.end).toBeNull();
    expect(bare.name).toBe('Detection window: 9 events, first seen at 07:27 UTC.');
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
    expect(lane.markers.map((m) => [m.n, m.title])).toEqual([
      [1, 'Case opened'],
      [2, 'Sent to an analyst by the case policy'],
      [3, expect.stringMatching(/^Resolved/)],
    ]);
    expect(lane.markers[2].at).toBe(1);
    expect(lane.name).toContain('10m to detect.');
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

  it('spreads markers that would overlap and keeps them inside the lane', () => {
    expect(spreadMarkers([0, 0, 1])).toEqual([0, 0.06, 1]);
    const crowded = spreadMarkers([0.99, 1, 1]);
    expect(crowded[2]).toBe(1);
    expect(crowded[1]).toBeCloseTo(0.94);
    expect(crowded[0]).toBeCloseTo(0.88);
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

  it('counts each value by role, the primary entity first, then by count', () => {
    const scope = scopeReading(SCORED, read);
    expect(scope.counted).toBe(true);
    expect(scope.total).toBe(4);
    expect(scope.rows[0]).toMatchObject({ role: 'source', value: '192.0.2.176', primary: true, count: 3, scope: 'External', roleWords: 'Primary · source IP' });
    expect(scope.rows[1]).toMatchObject({ role: 'host', value: 'web-api', count: 4 });
    expect(scope.max).toBe(4);
    const values = scope.rows.map((r) => r.value);
    expect(values).toContain('10.80.0.12');
    // Seven distinct values: six rows and one more on Entities.
    expect(scope.rows).toHaveLength(SCOPE_MAX);
    expect(scope.more).toBe(1);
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

describe('chainReading: compact chips for one or two tactics, the full strip from three', () => {
  it('places techniques on their tactics in kill-chain order', () => {
    const chain = chainReading({
      techniques: [
        { id: 'T1078', name: 'Valid Accounts', tactics: ['Stealth', 'Persistence', 'Privilege Escalation', 'Initial Access'] },
        { id: 'T1566', name: 'Phishing', tactics: ['Initial Access'] },
      ],
      total: 3,
    });
    expect(FULL_STRIP_AT).toBe(3);
    expect(chain.form).toBe('full');
    expect(chain.lit.map((l) => l.tactic)).toEqual(['Initial Access', 'Persistence', 'Privilege Escalation', 'Stealth']);
    expect(chain.lit[0].techniques.map((t) => t.id)).toEqual(['T1078', 'T1566']);
    expect(chain.cells).toHaveLength(15);
    expect(chain.more).toBe(1);
    expect(chain.name).toContain('4 of 15 ATT&CK tactics');
    expect(chain.name).toContain('1 more technique in Threat context');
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
    expect(reading.mix.map((m) => [m.key, m.count])).toEqual([
      ['NEEDS_HUMAN', 1],
      ['FALSE_POSITIVE', 1],
      ['NONE', 1],
    ]);
    expect(reading.name).toBe('3 related cases: 1 needs human review, 1 false positive, 1 not assessed.');
  });
});

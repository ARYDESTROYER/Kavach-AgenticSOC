/**
 * Round 21 (UIG1-D9, SPEC 4.3, 4.5 and 11.1): the Case Manager queue rail marks an open
 * Critical or High case that no person has responded to yet, by the SLA response rule
 * (`caseFacts.firstHumanResponse`). Presentation only (#3).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { Case } from '@/lib/types';
import { queueRail } from '../queue-rail';

const CREATED = '2026-12-23T08:00:00Z';

function mk(over: Partial<Case> & Record<string, unknown> = {}): Case {
  return {
    case_id: 'c1',
    case_number: 'CASE-000001',
    title: 'Case',
    status: 'new',
    severity_band: 'critical',
    risk_score: 21,
    origin_role: 'alert',
    verdict: 'NEEDS_HUMAN',
    decision_by: 'system',
    assignee: '',
    acknowledged_at: null,
    first_response_at: null,
    created_at: CREATED,
    status_history: [{ to_status: 'new', by: 'system', at: CREATED }],
    ...over,
  } as unknown as Case;
}

const move = (to_status: string, by: string, at = '2026-12-23T08:10:00Z') => ({ to_status, by, at });

describe('queueRail', () => {
  it('draws the rail for an open Critical or High case nobody has responded to', () => {
    expect(queueRail(mk())).toBe('critical');
    expect(queueRail(mk({ severity_band: 'high', status: 'needs_human' }))).toBe('high');
    // The severity band, else the risk band (the queue's own severity chain).
    expect(queueRail(mk({ severity_band: undefined, risk_score: 80 }))).toBe('critical');
    expect(queueRail(mk({ status: 'escalated', status_history: [move('escalated', 'system')] }))).toBe('critical');
  });

  it('no rail once a person acknowledged, responded or moved the case', () => {
    expect(queueRail(mk({ acknowledged_at: '2026-12-23T08:05:00Z' }))).toBeNull();
    expect(queueRail(mk({ first_response_at: '2026-12-23T08:05:00Z' }))).toBeNull();
    expect(queueRail(mk({ status: 'on_hold', status_history: [move('on_hold', 'asha.iyer')] }))).toBeNull();
    expect(queueRail(mk({ status: 'investigating', status_history: [move('investigating', 'meera.pillai')] }))).toBeNull();
  });

  it('system, agent and analyst policy moves are not a response', () => {
    for (const by of ['system', 'agent', 'analyst_policy', 'SYSTEM']) {
      const c = mk({ status: 'escalated', status_history: [move('escalated', by), move('on_hold', by)] });
      expect(queueRail(c), by).toBe('critical');
    }
  });

  it('a case reopened after a person responded keeps no rail', () => {
    const c = mk({
      status: 'open',
      status_history: [move('investigating', 'asha.iyer', '2026-12-23T08:10:00Z'), move('closed', 'asha.iyer', '2026-12-23T09:00:00Z'), move('open', 'system', '2026-12-23T10:00:00Z')],
    });
    expect(queueRail(c)).toBeNull();
  });

  it('a held case (budget room, free slot) keeps its rail', () => {
    for (const reason of ['deferred:events_share', 'deferred:per_poll_cap']) {
      const c = mk({ origin_role: 'event', verdict: null, decision_by: null, status: 'open', awaiting_reason: reason });
      expect(queueRail(c), reason).toBe('critical');
    }
  });

  it('no rail for Medium, Low, Info, a closed or resolved case, or Event activity', () => {
    expect(queueRail(mk({ severity_band: 'medium' }))).toBeNull();
    expect(queueRail(mk({ severity_band: 'low' }))).toBeNull();
    expect(queueRail(mk({ severity_band: 'info' }))).toBeNull();
    expect(queueRail(mk({ status: 'closed' }))).toBeNull();
    expect(queueRail(mk({ status: 'Resolved' }))).toBeNull();
    const activity = mk({
      origin_role: 'event',
      verdict: null,
      decision_by: null,
      status: 'open',
      awaiting_reason: 'no routing signal: event clusters go to an investigation on a signal, not on volume',
    });
    expect(queueRail(activity)).toBeNull();
  });

  it('is presentation only: never mutates the case', () => {
    const c = mk({ status: 'escalated', status_history: [move('escalated', 'system')] });
    const before = JSON.stringify(c);
    queueRail(c);
    queueRail(mk({ ...c, acknowledged_at: '2026-12-23T08:05:00Z' }));
    expect(JSON.stringify(c)).toBe(before);
    expect(Object.isFrozen(Object.freeze(c)) && queueRail(c)).toBe('critical');
  });

  it("reads each case's history once", () => {
    let reads = 0;
    const counted = (entries: unknown[]) =>
      new Proxy(entries, {
        get(target, prop, receiver) {
          if (prop === Symbol.iterator) reads += 1;
          return Reflect.get(target, prop, receiver);
        },
      });
    const cases = Array.from({ length: 2000 }, (_, i) =>
      mk({
        case_id: `c${i}`,
        severity_band: i % 2 ? 'critical' : 'high',
        status: 'escalated',
        status_history: counted([move('new', 'system'), move('escalated', 'system')]),
      }),
    );
    const rails = cases.map(queueRail);
    expect(rails.filter(Boolean)).toHaveLength(2000);
    expect(reads).toBe(2000);
  });

  it("the seeded Demo's open queue draws the rail on the pinned rows", () => {
    // `capture-facts.mjs --fixture` (docs/research/2026-12-round21/UIG1) wrote this from a freshly
    // seeded Demo: its open cases, reduced to the fields queueRail reads. SIGNOFF S12: the Demo
    // seed change is not built, so every open Critical and High alert case keeps its rail at rest.
    const fixture = JSON.parse(
      readFileSync(path.join(__dirname, 'fixtures', 'demo-open-queue.json'), 'utf8'),
    ) as { cases: Case[] };
    expect(fixture.cases).toHaveLength(18);
    const railed = fixture.cases.filter((c) => queueRail(c) !== null);
    const without = fixture.cases.filter((c) => queueRail(c) === null).map((c) => c.case_number);
    expect(railed).toHaveLength(15);
    // The three Event activity cases are the rows without a rail.
    expect(without).toEqual(['CASE-000078', 'CASE-000079', 'CASE-000080']);
    expect(railed.filter((c) => queueRail(c) === 'high').map((c) => c.case_number)).toEqual(['CASE-000045']);
  });
});

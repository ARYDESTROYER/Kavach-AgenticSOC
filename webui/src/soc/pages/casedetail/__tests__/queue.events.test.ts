/** Round 19 (EVR, SPEC 5.2): the Event activity scope's pure queue helpers. */
import { describe, expect, it } from 'vitest';

import type { Case } from '@/lib/types';
import {
  QUEUE_EVENT_WAITING,
  caseInScope,
  compareQueueOrder,
  queueEventState,
  queueMembership,
  queueQuery,
  queueSortOptions,
  scopeHeading,
  scopeSort,
  scopeSummary,
  type QueueQueryInput,
} from '../queue';

const NO_SIGNAL = 'no routing signal: event clusters go to an investigation on a signal, not on volume';
const SHARE_DAILY = 'deferred: event investigations reached their share of the daily AI budget';
const CAP = 'deferred: per-tick auto-investigation cap reached; drains to investigation on a later poll';

const base: QueueQueryInput = { scope: 'events', search: '', severity: null, status: null, sort: 'member_desc' };

function c(over: Partial<Case> & Record<string, unknown>): Case {
  return { case_id: 'case-1', status: 'new', assignee: '', ...over } as Case;
}

const ACTIVITY = c({ case_id: 'ea', origin_role: 'event', awaiting_reason: NO_SIGNAL, member_count: 312 });
const ALERT = c({ case_id: 'al', origin_role: 'alert', verdict: 'NEEDS_HUMAN', status: 'needs_human' });

describe('queueQuery for the Event activity scope', () => {
  it('lists only Event activity, most events first, compact', () => {
    expect(queueQuery(base)).toEqual({
      sort_field: 'member_count',
      sort_order: 'desc',
      status_group: 'active',
      activity: 'only',
      compact: 'true',
    });
  });

  it('offers Latest beside Most events', () => {
    expect(queueQuery({ ...base, sort: 'updated_desc' })).toMatchObject({ sort_field: 'updated_at', activity: 'only' });
    expect(queueSortOptions('events')).toEqual(['member_desc', 'updated_desc']);
    expect(queueSortOptions('active')).not.toContain('member_desc');
  });

  it('every scope reads compact; only Active and Event activity send activity', () => {
    for (const scope of ['active', 'mine', 'events', 'review', 'all'] as const) {
      expect(queueQuery({ ...base, scope, sort: 'updated_desc' }).compact).toBe('true');
    }
    expect(queueQuery({ ...base, scope: 'mine', sort: 'updated_desc' })).not.toHaveProperty('activity');
    expect(queueQuery({ ...base, scope: 'all', sort: 'updated_desc' })).not.toHaveProperty('activity');
    expect(queueQuery({ ...base, scope: 'review', sort: 'updated_desc' })).not.toHaveProperty('activity');
  });

  it('drops a terminal status in Event activity (it can only be empty)', () => {
    expect(queueQuery({ ...base, status: 'closed' })).toMatchObject({ status_group: 'active' });
  });
});

describe('scope sorts', () => {
  it('Event activity opens on Most events and keeps a chosen Latest', () => {
    expect(scopeSort('events', 'risk_desc', true)).toBe('member_desc');
    expect(scopeSort('events', 'updated_desc', false)).toBe('updated_desc');
  });

  it('another scope never keeps Most events', () => {
    expect(scopeSort('active', 'member_desc', false)).toBe('updated_desc');
    expect(scopeSort('all', 'risk_desc', false)).toBe('risk_desc');
  });

  it('orders by every attached member, a compact row included', () => {
    const busy = c({ case_id: 'b', member_count: 100_000 });
    const quiet = c({ case_id: 'q', member_event_ids: ['x', 'y'] });
    expect(compareQueueOrder(busy, quiet, 'member_desc')).toBeLessThan(0);
  });
});

describe('membership', () => {
  it('Active and Event activity split the open cases', () => {
    expect(caseInScope(ACTIVITY, 'events')).toBe(true);
    expect(caseInScope(ACTIVITY, 'active')).toBe(false);
    expect(caseInScope(ALERT, 'active')).toBe(true);
    expect(caseInScope(ALERT, 'events')).toBe(false);
    expect(caseInScope(ACTIVITY, 'all')).toBe(true);
  });

  it('a share-deferred event cluster stays in Active', () => {
    const deferred = c({ origin_role: 'event', awaiting_reason: SHARE_DAILY });
    expect(caseInScope(deferred, 'active')).toBe(true);
    expect(caseInScope(deferred, 'events')).toBe(false);
  });

  it('a case that gains an assignee leaves Event activity', () => {
    const input = { ...base };
    expect(queueMembership(ACTIVITY, input)).toBe('in');
    expect(queueMembership({ ...ACTIVITY, assignee: 'alice' }, input)).toBe('out');
    expect(queueMembership(ACTIVITY, { ...input, scope: 'active', sort: 'updated_desc' })).toBe('out');
  });
});

describe('row words and headings', () => {
  it('names the scope and counts event clusters', () => {
    expect(scopeHeading('events')).toBe('Event activity');
    expect(scopeSummary('events', 50, 312, null)).toBe('312 event clusters · 50 loaded');
    expect(scopeSummary('events', 1, 1, null)).toBe('1 event cluster · 1 loaded');
    expect(scopeSummary('events', 50, 312, 3)).toBe('3 of 312 event clusters · 50 loaded');
  });

  it('reads Event activity, or why an event cluster a signal sent still waits', () => {
    expect(queueEventState(ACTIVITY)).toBe('event_activity');
    expect(queueEventState(c({ origin_role: 'event', awaiting_reason: SHARE_DAILY }))).toBe('budget_room');
    expect(queueEventState(c({ origin_role: 'event', awaiting_reason: CAP }))).toBe('free_slot');
    expect(QUEUE_EVENT_WAITING.budget_room).toBe('Waiting for budget room');
    expect(QUEUE_EVENT_WAITING.free_slot).toBe('Waiting for a free slot');
  });

  it('says nothing new for alert rows, decided rows and closed rows', () => {
    expect(queueEventState(ALERT)).toBeNull();
    expect(queueEventState(c({ origin_role: 'alert', awaiting_reason: CAP }))).toBeNull();
    expect(queueEventState(c({ origin_role: 'event', awaiting_reason: CAP, verdict: 'FALSE_POSITIVE' }))).toBeNull();
    expect(queueEventState(c({ origin_role: 'event', awaiting_reason: CAP, status: 'closed' }))).toBeNull();
  });
});

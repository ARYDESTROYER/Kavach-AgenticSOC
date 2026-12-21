import { describe, expect, it } from 'vitest';

import {
  caseMemberCount,
  caseMembersRetained,
  isDeferredReason,
  isEventActivity,
  memberRetentionText,
} from '../case-members';
import type { Case } from '../types';

const NO_SIGNAL = 'no routing signal: event clusters go to an investigation on a signal, not on volume';
const SHARE = 'deferred: event investigations reached their share of the daily AI budget';

function activity(over: Partial<Case> & Record<string, unknown> = {}): Case {
  return {
    case_id: 'case-1',
    status: 'new',
    origin_role: 'event',
    assignee: '',
    awaiting_reason: NO_SIGNAL,
    ...over,
  } as Case;
}

describe('caseMemberCount and caseMembersRetained', () => {
  it('reads the list length for a case stored before 0.2.1', () => {
    const legacy = { case_id: 'a', member_event_keys: ['k1', 'k2', 'k3'] } as Case;
    expect(caseMembersRetained(legacy)).toBe(3);
    expect(caseMemberCount(legacy)).toBe(3);
  });

  it('prefers keys, then ids', () => {
    expect(caseMembersRetained({ member_event_ids: ['a', 'b'] })).toBe(2);
    expect(caseMembersRetained({ member_event_keys: ['k'], member_event_ids: ['a', 'b'] })).toBe(1);
  });

  it('counts every attached member above the retained list', () => {
    const busy = { member_count: 100_000, member_event_keys: Array.from({ length: 1000 }, (_, i) => `k${i}`) };
    expect(caseMembersRetained(busy)).toBe(1000);
    expect(caseMemberCount(busy)).toBe(100_000);
  });

  it('reads a compact row (no lists) from member_count', () => {
    expect(caseMembersRetained({ member_count: 312 })).toBe(0);
    expect(caseMemberCount({ member_count: 312 })).toBe(312);
  });

  it('never trusts a bad member_count', () => {
    expect(caseMemberCount({ member_count: Number.NaN, member_event_ids: ['a'] })).toBe(1);
    expect(caseMemberCount({ member_count: -4 })).toBe(0);
    expect(caseMemberCount(null)).toBe(0);
  });
});

describe('memberRetentionText', () => {
  it('states retained against total when references were dropped', () => {
    expect(memberRetentionText(1000, 100_000)).toBe('The case keeps its newest 1,000 of 100,000 events.');
  });

  it('is null when nothing was dropped', () => {
    expect(memberRetentionText(12, 12)).toBeNull();
    expect(memberRetentionText(12, 3)).toBeNull();
    expect(memberRetentionText(Number.NaN, 3)).toBeNull();
  });
});

describe('isEventActivity mirrors engine/events_routing.is_event_activity', () => {
  it('holds for an open, unassigned, undecided event-born case held without a signal', () => {
    expect(isEventActivity(activity())).toBe(true);
    expect(isEventActivity(activity({ status: 'on_hold' }))).toBe(true);
  });

  it('a budget or cap deferral stays in Active', () => {
    expect(isEventActivity(activity({ awaiting_reason: SHARE }))).toBe(false);
    expect(isDeferredReason(SHARE)).toBe(true);
  });

  it('leaves once anything a person or a run did is recorded', () => {
    expect(isEventActivity(activity({ assignee: 'alice' }))).toBe(false);
    expect(isEventActivity(activity({ verdict: 'FALSE_POSITIVE' }))).toBe(false);
    expect(isEventActivity(activity({ verdict: '' }))).toBe(false);
    expect(isEventActivity(activity({ decision_by: 'analyst' }))).toBe(false);
    expect(isEventActivity(activity({ status: 'closed' }))).toBe(false);
  });

  it('needs an event origin and a reason', () => {
    expect(isEventActivity(activity({ origin_role: 'alert' }))).toBe(false);
    expect(isEventActivity(activity({ origin_role: 'mixed' }))).toBe(false);
    expect(isEventActivity(activity({ origin_role: null }))).toBe(false);
    expect(isEventActivity(activity({ awaiting_reason: '' }))).toBe(false);
    expect(isEventActivity(activity({ awaiting_reason: undefined }))).toBe(false);
    expect(isEventActivity(null)).toBe(false);
  });

  it('treats a whitespace-only assignee as unassigned', () => {
    expect(isEventActivity(activity({ assignee: '   ' }))).toBe(true);
  });
});

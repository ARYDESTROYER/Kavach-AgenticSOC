/**
 * Round 19 (EVR, SPEC 5.1): a case's member events and the Event activity predicate.
 *
 * A busy case keeps references to its newest 1,000 member events (`member_event_keys`,
 * `member_event_ids` and `member_event_millis`) and counts every one it ever attached in
 * `member_count`. A case stored before 0.2.1 has no `member_count`, so its list length is
 * the count. A compact queue row (`GET /api/cases?compact=true`) carries `member_count` but
 * no lists: read member data from the case detail, never from a compact row.
 *
 * `isEventActivity` mirrors the server's `engine/events_routing.is_event_activity`: an open
 * case built from event records that no signal sent to an investigation and that nobody
 * has picked up. A budget or cap deferral (`deferred:`) stays in Active. Pure and framework
 * free; nothing here decides anything (#3).
 */
import type { Case } from './types';

/** The server's `CASE_MEMBER_KEYS_MAX`: how many member references a case keeps. */
export const CASE_MEMBER_KEYS_MAX = 1000;

/** The server's `OPEN_CASE_STATUSES` (the queue's `active` lifecycle group), verbatim. */
const OPEN_STATUSES = new Set(['new', 'open', 'needs_human', 'investigating', 'escalated', 'on_hold']);

/** The prefix of every budget or cap hold (`engine/events_routing.DEFERRED_PREFIX`). */
export const DEFERRED_PREFIX = 'deferred:';

type MemberFields = Pick<Case, 'member_count' | 'member_event_keys' | 'member_event_ids'>;

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** The member references the case keeps now (its keys, else its ids). */
export function caseMembersRetained(c: Partial<MemberFields> | null | undefined): number {
  if (!c) return 0;
  const keys = Array.isArray(c.member_event_keys) ? c.member_event_keys.length : 0;
  if (keys) return keys;
  return Array.isArray(c.member_event_ids) ? c.member_event_ids.length : 0;
}

/** Every distinct member event the case attached: `max(member_count, retained)`. */
export function caseMemberCount(c: Partial<MemberFields> | null | undefined): number {
  if (!c) return 0;
  return Math.max(count(c.member_count), caseMembersRetained(c));
}

function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

/**
 * "The case keeps its newest 1,000 of 100,000 events." when the case dropped references,
 * else null (nothing evicted, or the total is not above what it keeps).
 */
export function memberRetentionText(retained: number, total: number): string | null {
  if (!Number.isFinite(retained) || !Number.isFinite(total) || total <= retained || retained < 0) return null;
  return `The case keeps its newest ${fmt(retained)} of ${fmt(total)} events.`;
}

/** The stored hold reason, read defensively (it is not on every case). */
export function caseAwaitingReason(c: unknown): string {
  const value = c && typeof c === 'object' ? (c as { awaiting_reason?: unknown }).awaiting_reason : undefined;
  return typeof value === 'string' ? value : '';
}

/**
 * The case is Event activity: open, `origin_role` `event`, no verdict, no decider, no
 * assignee, and a non-empty hold reason that is not a budget or cap deferral.
 */
export function isEventActivity(c: Case | null | undefined): boolean {
  if (!c) return false;
  if (!OPEN_STATUSES.has(String(c.status ?? '').trim().toLowerCase())) return false;
  if (c.origin_role !== 'event') return false;
  if (c.verdict != null || c.decision_by != null) return false;
  if (String(c.assignee ?? '').trim()) return false;
  const reason = caseAwaitingReason(c);
  return Boolean(reason) && !reason.startsWith(DEFERRED_PREFIX);
}

/**
 * The Summary verdict line for an Event activity case with no run: what happened, and where
 * the case facts say why it waits.
 */
export const EVENT_ACTIVITY_VERDICT_LINE =
  'Event activity: no signal sent these events to an investigation. The case facts say why and what you can do.';

/** The same line's lead, when a control that opens the case facts follows it (X12). */
export const EVENT_ACTIVITY_VERDICT_LEAD = 'Event activity: no signal sent these events to an investigation.';

/** The control that opens the case facts from the Summary line. */
export const EVENT_ACTIVITY_FACTS_LINK = 'Why it waits and what you can do';

/** The stored reason is a budget or cap hold (`deferred:`), which stays in Active. */
export function isDeferredReason(reason: string): boolean {
  return reason.startsWith(DEFERRED_PREFIX);
}

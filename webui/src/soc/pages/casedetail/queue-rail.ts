/**
 * The Case Manager queue row's left rail (Round 21, UIG1-D9, SPEC 4.3).
 *
 * Kept apart from `queue.ts` (an as-built change to SPEC 4.3): `queue.ts` is shared by the
 * Cases list and Case Manager, and the rail reads the SLA response rule from `caseFacts`,
 * so placing it there made every page that reads the queue helpers load the case facts
 * module and its formatters. Only Case Manager draws the rail. Presentation only (#3).
 */
import type { Case } from '@/lib/types';
import { isEventActivity } from '@/lib/case-members';

import { firstHumanResponse } from './caseFacts';
import { queueSeverity, TERMINAL_STATUSES } from './queue';

/** The queue row's left rail (Round 21, UIG1-D9): one band of the two that demand a response. */
export type QueueRail = 'critical' | 'high';

/**
 * The queue row's left rail (UIG1-D9): a Critical or High case, still open, not Event
 * activity, that no person has responded to yet (the SLA response rule,
 * `caseFacts.firstHumanResponse`: no acknowledgement, no first response, and no move by a
 * person into Investigating, Escalated, On hold, Resolved or Closed). A case held by the events
 * share or the per-poll cap keeps it; a case a person responded to keeps none after it is
 * reopened. Null draws no rail. Presentation only (#3): it reads the stored case and walks
 * `status_history` once.
 */
export function queueRail(c: Case): QueueRail | null {
  const band = queueSeverity(c);
  if (band !== 'critical' && band !== 'high') return null;
  if (TERMINAL_STATUSES.has(String(c.status ?? '').trim().toLowerCase())) return null;
  if (isEventActivity(c)) return null;
  if (firstHumanResponse(c) !== null) return null;
  return band;
}

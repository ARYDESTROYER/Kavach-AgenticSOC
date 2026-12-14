/**
 * Round 19 (EVR, SPEC 5.1 and 4.14): the events routing client, the one home of
 * `getEventsRouting`. Lazy-only: imported by the Case Manager, the case's Event activity
 * tools, the Settings Event routing group and the Sources list and source page (the "Role
 * not declared" badge and the mode-aware Events help, which treat a failed read as none),
 * never by an entry module.
 *
 * * `GET /api/events-routing` (`cases:read`; source names need `sources:read`): the
 *   routing mode, whether the upgrade changed it, the sources whose feeds declare no role,
 *   and the open Event activity count.
 * * `POST /api/cases/{id}/event-activity/suppression` (`cases:write`): drafts a pending
 *   suppression proposal for a single-rule Event activity case. Approval stays in
 *   Approvals.
 * * `POST /api/cases/{id}/event-activity/allowlist` (`settings:manage`): adds the case's
 *   single rule to the auto-forward allowlist. Idempotent.
 *
 * Both writes are audited by the server before anything is saved. Every returned string
 * (a source name, a rule, a proposal rationale) is rendered as a text node only (#9).
 */
import { request } from './api';
import type { EventsRoutingSummary, Proposal } from './types';

/** `GET /api/events-routing`. */
export function getEventsRouting(signal?: AbortSignal): Promise<EventsRoutingSummary> {
  return request<EventsRoutingSummary>('GET', 'events-routing', { signal });
}

export interface EventActivitySuppressionResult {
  ok: boolean;
  proposal: Proposal;
}

/** `POST /api/cases/{id}/event-activity/suppression`: a pending suppression proposal. */
export function draftEventActivitySuppression(caseId: string): Promise<EventActivitySuppressionResult> {
  return request<EventActivitySuppressionResult>(
    'POST',
    `cases/${encodeURIComponent(caseId)}/event-activity/suppression`,
    { body: {} },
  );
}

export interface EventActivityAllowlistResult {
  ok: boolean;
  /** The rule added (or already present). Log-derived text: render as plain text. */
  rule: string;
  /** False when the rule was already on the list (nothing was written). */
  added: boolean;
  auto_forward_allowlist: string[];
}

/** `POST /api/cases/{id}/event-activity/allowlist`: send this rule's event clusters on. */
export function allowlistEventActivityRule(caseId: string): Promise<EventActivityAllowlistResult> {
  return request<EventActivityAllowlistResult>(
    'POST',
    `cases/${encodeURIComponent(caseId)}/event-activity/allowlist`,
    { body: {} },
  );
}

/** The refusal codes the two actions answer (`detail.code`). */
export type EventActivityErrorCode =
  | 'case_not_found'
  | 'event_activity_required'
  | 'single_rule_required'
  | 'suppression_not_derivable'
  | 'audit_unavailable'
  | 'proposal_store_unavailable'
  | 'settings_conflict'
  | 'demo_mode_changed';

/** The coded refusal of an Event activity action, or null. */
export function eventActivityErrorCode(error: unknown): EventActivityErrorCode | null {
  const body = (error as { body?: unknown } | null)?.body;
  if (!body || typeof body !== 'object') return null;
  const detail = (body as { detail?: unknown }).detail;
  if (!detail || typeof detail !== 'object') return null;
  const code = (detail as { code?: unknown }).code;
  return typeof code === 'string' && code ? (code as EventActivityErrorCode) : null;
}

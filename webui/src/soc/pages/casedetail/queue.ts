/**
 * Case Manager queue: pure helpers (Round 12, CM-1).
 *
 * The queue is SERVER-backed: scope, status, severity, search, owner and sort all go to
 * `GET /api/cases` and the server pages the whole matching population. Before this the
 * queue loaded the newest 200 cases and filtered in the browser, so an open case older
 * than the newest 200 was silently missing from "Active" and no search could find it.
 *
 * Nothing here decides anything (#3); every case-derived string stays plain data (#9).
 */
import { caseAwaitingReason, caseMemberCount, isEventActivity } from '@/lib/case-members';
import type { Case } from '@/lib/types';
import { severityBand } from '@/soc/components/badges';
import { firstHumanResponse } from './caseFacts';

/**
 * The queue scopes. `events` is Event activity (Round 19 EVR, SPEC 5.2): open cases built
 * from event records that no signal sent to an investigation and nobody picked up. Active
 * leaves them out (`activity=exclude`); the server owns the predicate
 * (`engine/events_routing.is_event_activity`), mirrored by {@link isEventActivity}.
 */
export type QueueScope = 'active' | 'mine' | 'events' | 'review' | 'all';
/**
 * The Review scope's queues (Round 15, SPEC D6.12): `GET /api/cases?review=`. Pending is
 * the default; "Show completed reviews" switches to completed; disagreed and expired are
 * deep links (`#/case_manager?review=disagreed`).
 */
export type QueueReview = 'pending' | 'completed' | 'disagreed' | 'expired';
export const QUEUE_REVIEW_STATES: readonly QueueReview[] = ['pending', 'completed', 'disagreed', 'expired'];

/** A route's `review` key as a Review queue, or null. */
export function asQueueReview(value: unknown): QueueReview | null {
  return typeof value === 'string' && (QUEUE_REVIEW_STATES as readonly string[]).includes(value)
    ? (value as QueueReview)
    : null;
}
export type QueueSort = 'updated_desc' | 'risk_desc' | 'created_desc' | 'title_asc' | 'member_desc';

/** How many rows one queue page fetches. */
export const QUEUE_PAGE_SIZE = 50;
/** The server's page ceiling (`CASE_PAGE_LIMIT`): the largest single request. */
export const QUEUE_MAX_PAGE = 200;
/** "Select all matching" is a server snapshot; the durable job accepts up to 5,000 ids. */
export const QUEUE_SELECT_ALL_LIMIT = 5000;

export const TERMINAL_STATUSES = new Set(['closed', 'resolved']);
/** The server's `active` lifecycle group (`constants.OPEN_CASE_STATUSES`), verbatim. */
export const ACTIVE_STATUSES = new Set(['new', 'open', 'needs_human', 'investigating', 'escalated', 'on_hold']);

/** The full lifecycle taxonomy, in workflow order (the Status filter lists all of it). */
export const QUEUE_STATUS_OPTIONS: ReadonlyArray<{ value: string; label: string; terminal: boolean }> = [
  { value: 'new', label: 'New', terminal: false },
  { value: 'open', label: 'Open', terminal: false },
  { value: 'needs_human', label: 'Open · awaiting analyst', terminal: false },
  { value: 'investigating', label: 'Investigating', terminal: false },
  { value: 'escalated', label: 'Escalated', terminal: false },
  { value: 'on_hold', label: 'On hold', terminal: false },
  { value: 'resolved', label: 'Resolved', terminal: true },
  { value: 'closed', label: 'Closed', terminal: true },
];

export const QUEUE_SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;

/** The view menu's words for each sort (Round 15, D8.1), in menu order. */
export const QUEUE_SORT_LABEL: Readonly<Record<QueueSort, string>> = {
  updated_desc: 'Latest',
  risk_desc: 'Highest risk',
  created_desc: 'Newest',
  title_asc: 'Title, A to Z',
  member_desc: 'Most events',
};

/**
 * The sorts the view menu offers in a scope (Round 19 EVR, SPEC 5.2): Event activity sorts
 * by Most events (its default) or Latest; every other scope keeps the Round 15 four.
 */
export function queueSortOptions(scope: QueueScope): readonly QueueSort[] {
  return scope === 'events'
    ? ['member_desc', 'updated_desc']
    : ['updated_desc', 'risk_desc', 'created_desc', 'title_asc'];
}

/** The sort a scope opens on, or keeps: Event activity opens on Most events. */
export function scopeSort(scope: QueueScope, current: QueueSort, entering: boolean): QueueSort {
  if (scope === 'events') return entering ? 'member_desc' : current;
  return queueSortOptions(scope).includes(current) ? current : 'updated_desc';
}

/** Event activity's bulk Reinvestigate limit (SPEC 5.2, C14). */
export const EVENT_ACTIVITY_BULK_REINVESTIGATE_MAX = 25;

const SORTS: Record<QueueSort, { sort_field: string; sort_order: 'asc' | 'desc' }> = {
  updated_desc: { sort_field: 'updated_at', sort_order: 'desc' },
  risk_desc: { sort_field: 'risk_score', sort_order: 'desc' },
  created_desc: { sort_field: 'created_at', sort_order: 'desc' },
  title_asc: { sort_field: 'title', sort_order: 'asc' },
  // Round 19 (EVR): every member the case attached; a case without the count sorts last.
  member_desc: { sort_field: 'member_count', sort_order: 'desc' },
};

export interface QueueQueryInput {
  scope: QueueScope;
  /** The Review scope's queue (ignored for the other scopes; pending when unset). */
  review?: QueueReview | null;
  /** The signed-in analyst (Mine); ignored for the other scopes. */
  username?: string | null;
  search: string;
  severity: string | null;
  status: string | null;
  sort: QueueSort;
}

/**
 * The `GET /api/cases` parameters for a queue view (without paging). A single status
 * replaces the lifecycle group (the server refuses both at once); a terminal status in
 * an active-only scope is dropped, since that combination can only ever be empty.
 *
 * Round 19 (EVR, SPEC 5.2): every queue read is compact (`compact=true` leaves the member
 * lists out of each row; the open case reads them from `GET /api/cases/{id}`); Active
 * leaves Event activity out and the Event activity scope lists only it.
 */
export function queueQuery(input: QueueQueryInput): Record<string, string> {
  const query: Record<string, string> = { ...SORTS[input.sort] };
  // The Review scope behaves like All for the status options (D6.12): the reviewed
  // cases are ones the agent closed, so an active-only group would always be empty.
  const activeOnly = input.scope === 'active' || input.scope === 'mine' || input.scope === 'events';
  if (input.scope === 'review') query.review = input.review ?? 'pending';
  if (input.scope === 'active') query.activity = 'exclude';
  if (input.scope === 'events') query.activity = 'only';
  query.compact = 'true';
  const status = input.status && !(activeOnly && TERMINAL_STATUSES.has(input.status)) ? input.status : null;
  if (status) query.status = status;
  else if (activeOnly) query.status_group = 'active';
  if (input.scope === 'mine' && input.username) query.assignee = input.username;
  const q = input.search.trim();
  if (q) query.q = q.slice(0, 200);
  if (input.severity) query.severity = input.severity;
  return query;
}

/** Whether a case belongs in a scope (used to keep live updates honest). */
export function caseInScope(c: Case, scope: QueueScope, username?: string | null): boolean {
  const status = String(c.status || '').toLowerCase();
  // Review membership is the ledger's, which only the server reads (D6.12).
  if (scope === 'all' || scope === 'review') return true;
  if (TERMINAL_STATUSES.has(status)) return false;
  if (scope === 'mine') {
    return Boolean(username) && String(c.assignee || '').trim().toLowerCase() === String(username).toLowerCase();
  }
  // Round 19 (EVR): Active and Event activity split the open cases between them.
  if (scope === 'events') return isEventActivity(c);
  return !isEventActivity(c);
}

/**
 * What an event-born row says in place of its status (Round 19 EVR, SPEC 5.2): Event
 * activity, or, in Active, why an event cluster a signal sent is still waiting (the
 * events share of the budget, or the per-poll cap). Null for every other row.
 */
export type QueueEventState = 'event_activity' | 'budget_room' | 'free_slot';

export function queueEventState(c: Case): QueueEventState | null {
  if (isEventActivity(c)) return 'event_activity';
  if (c.origin_role !== 'event' || c.verdict != null || c.decision_by != null) return null;
  if (TERMINAL_STATUSES.has(String(c.status ?? '').trim().toLowerCase())) return null;
  const reason = caseAwaitingReason(c);
  if (!reason.startsWith('deferred:')) return null;
  return /^deferred: event investigations reached their share/.test(reason) ? 'budget_room' : 'free_slot';
}

/** The row words for a {@link QueueEventState} other than Event activity. */
export const QUEUE_EVENT_WAITING: Readonly<Record<Exclude<QueueEventState, 'event_activity'>, string>> = {
  budget_room: 'Waiting for budget room',
  free_slot: 'Waiting for a free slot',
};

/**
 * The short row words beside a clock glyph in a narrow queue (below 30rem), so the default
 * desktop queue never cuts them to "Waitin..."; the title and the accessible name keep the
 * full words (X14).
 */
export const QUEUE_EVENT_WAITING_SHORT: Readonly<Record<Exclude<QueueEventState, 'event_activity'>, string>> = {
  budget_room: 'Budget wait',
  free_slot: 'Slot wait',
};

/** The fields the queue search has always matched, case-folded (the instant pre-filter). */
export function queueHaystack(c: Case): string {
  return [
    c.case_id,
    c.case_number,
    c.title,
    c.summary,
    c.status,
    c.verdict,
    c.entity?.type,
    c.entity?.value,
    c.source_name,
    c.assignee,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

/** True when every search term appears in the case's searchable fields. */
export function matchesSearch(c: Case, search: string): boolean {
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const hay = queueHaystack(c);
  return terms.every((term) => hay.includes(term));
}

/**
 * The band a queue row shows and the server's `severity` filter matches: the read-time
 * severity band, else the risk band, else info (`routes._queue_severity`, same chain).
 */
export function queueSeverity(c: Case): string {
  return severityBand(c.severity_band) ?? severityBand(c.risk_score) ?? 'info';
}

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

/**
 * Does a case belong in the current queue view? A client mirror of the server's
 * `GET /api/cases` predicate for {@link queueQuery}, so a live update or a detail
 * mutation can keep a filtered view honest without waiting for a manual refresh:
 *
 * - `in`: the server would list it.
 * - `out`: the server would not (status, owner, search or severity no longer match).
 * - `unknown`: only the server can say. A lifecycle-action response carries no
 *   read-time severity band, so with a severity filter on its membership is unknown.
 */
export type QueueMembership = 'in' | 'out' | 'unknown';

export function queueMembership(c: Case, input: QueueQueryInput): QueueMembership {
  const query = queueQuery(input);
  const status = String(c.status || '').trim().toLowerCase();
  if (query.status ? status !== query.status : query.status_group === 'active' && !ACTIVE_STATUSES.has(status)) {
    return 'out';
  }
  if (query.assignee && String(c.assignee || '').trim().toLowerCase() !== query.assignee.trim().toLowerCase()) {
    return 'out';
  }
  if (query.q && !matchesSearch(c, query.q)) return 'out';
  if (query.activity === 'only' && !isEventActivity(c)) return 'out';
  if (query.activity === 'exclude' && isEventActivity(c)) return 'out';
  if (query.severity) {
    if (!c.severity_band) return 'unknown';
    if (queueSeverity(c) !== query.severity) return 'out';
  }
  return 'in';
}

function millis(value: string | null | undefined): number {
  const ms = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(ms) ? ms : -1;
}

/** The value the server orders a sort by (`routes._queue_sort_key`, without the tiebreak). */
export function queueSortValue(c: Case, sort: QueueSort): number | string {
  if (sort === 'risk_desc') {
    return typeof c.risk_score === 'number' && Number.isFinite(c.risk_score) ? c.risk_score : -1;
  }
  if (sort === 'title_asc') {
    const title = [c.title, c.summary, c.case_number, c.case_id].find((v) => v !== null && v !== undefined && v !== '');
    return String(title ?? '').toLowerCase();
  }
  if (sort === 'member_desc') return caseMemberCount(c);
  return millis(sort === 'created_desc' ? c.created_at : c.updated_at);
}

/** < 0: `a` lists before `b`; > 0: after; 0: a tie on the sort value (the server orders ties). */
export function compareQueueOrder(a: Case, b: Case, sort: QueueSort): number {
  const va = queueSortValue(a, sort);
  const vb = queueSortValue(b, sort);
  if (va === vb) return 0;
  const ascending = sort === 'title_asc';
  return (va < vb) === ascending ? -1 : 1;
}

/**
 * Where a case the queue has NOT loaded falls against the loaded window:
 * `inside` (the server now lists it among the loaded rows, or everything is loaded),
 * `beyond` (it lists after them, so it is reached with Load more), or `edge` (it ties
 * with the last loaded row, so only the server can place it).
 */
export function windowPlacement(
  c: Case,
  loaded: readonly Case[],
  total: number,
  sort: QueueSort,
): 'inside' | 'beyond' | 'edge' {
  const others = loaded.filter((row) => row.case_id !== c.case_id);
  if (others.length === 0 || others.length >= total) return 'inside';
  // The boundary is the loaded row that lists LAST: not the last row on screen, which
  // may have been updated in place since the window was read.
  const boundary = others.reduce((last, row) => (compareQueueOrder(row, last, sort) > 0 ? row : last));
  const order = compareQueueOrder(c, boundary, sort);
  return order < 0 ? 'inside' : order > 0 ? 'beyond' : 'edge';
}

/**
 * The read-time advisory fields `GET /api/cases` adds. Every single-case mutation now
 * returns them too (Round 12 final review); an older backend's lifecycle-action response
 * is the stored case without them, so a row keeps the ones it was listed with.
 */
const ADVISORY_FIELDS = ['severity_band', 'severity_source', 'impact_band', 'urgency_band', 'priority_level'] as const;

export function mergeQueueRow(previous: Case, next: Case): Case {
  const merged: Case = { ...next };
  for (const field of ADVISORY_FIELDS) {
    if ((merged as Record<string, unknown>)[field] == null && (previous as Record<string, unknown>)[field] != null) {
      (merged as Record<string, unknown>)[field] = (previous as Record<string, unknown>)[field];
    }
  }
  return merged;
}

/**
 * The case detail's guard for the same gap (Round 12 final review). A response for the
 * case on screen that carries NO read-time bands (the backend always resolves a severity
 * band when it adds them, so both severity fields missing means they were never added)
 * keeps the bands already shown, so the header never falls back to the risk-score ladder
 * and relabels a Critical case as Info. A response that carries them is taken as it is:
 * a reinvestigation can legitimately change a band, and a priority the operator turned
 * off is `null` on purpose.
 */
export function keepAdvisoryBands(previous: Case | null, next: Case): Case {
  if (!previous || previous.case_id !== next.case_id) return next;
  if (next.severity_band != null || next.severity_source != null) return next;
  return mergeQueueRow(previous, next);
}

/** The queue heading for a scope. */
export function scopeHeading(scope: QueueScope, review: QueueReview | null = null): string {
  if (scope === 'mine') return 'My cases';
  if (scope === 'all') return 'All cases';
  if (scope === 'events') return 'Event activity';
  if (scope === 'review') return REVIEW_HEADING[review ?? 'pending'];
  return 'Active cases';
}

const REVIEW_HEADING: Readonly<Record<QueueReview, string>> = {
  pending: 'Auto-close reviews waiting',
  completed: 'Completed auto-close reviews',
  disagreed: 'Auto-close reviews that disagreed',
  expired: 'Expired auto-close reviews',
};

/** The word the Review scope's footer line counts in (short: it shares the line with a link). */
const REVIEW_NOUN: Readonly<Record<QueueReview, string>> = {
  pending: 'waiting',
  completed: 'reviewed',
  disagreed: 'disagreed',
  expired: 'expired',
};

/** "23 of 253 active · 50 loaded": the scope line (in the list footer) states loaded against total. */
export function scopeSummary(
  scope: QueueScope,
  loaded: number,
  total: number,
  position: number | null,
  review: QueueReview | null = null,
): string {
  const noun =
    scope === 'all'
      ? 'cases'
      : scope === 'mine'
        ? 'assigned to you'
        : scope === 'review'
          ? REVIEW_NOUN[review ?? 'pending']
          : scope === 'events'
            ? total === 1
              ? 'event cluster'
              : 'event clusters'
            : 'active';
  const lead =
    position !== null
      ? `${position.toLocaleString()} of ${total.toLocaleString()} ${noun}`
      : `${total.toLocaleString()} ${noun}`;
  return `${lead} · ${loaded.toLocaleString()} loaded`;
}

/**
 * Round 15 (SPEC D4.7): the case's FIRST recorded decision closed it automatically (the
 * first `history` entry with `event: "decision"`, the anchor `metrics.decision_record`
 * reads: it survives a reopen and a re-investigation, so a later decision never moves
 * it). Mirrors the server's `auto_close_review.first_decision_is_agent_close`.
 */
export function firstDecisionIsAgentClose(c: Pick<Case, 'history'> | Case): boolean {
  const history = (c as { history?: unknown }).history;
  if (!Array.isArray(history)) return false;
  const first = history.find(
    (entry): entry is Record<string, unknown> =>
      Boolean(entry) && typeof entry === 'object' && (entry as Record<string, unknown>).event === 'decision',
  );
  if (!first) return false;
  return (
    String(first.status ?? '').trim().toLowerCase() === 'closed' &&
    String(first.decision_by ?? '').trim().toLowerCase() === 'agent'
  );
}

/**
 * Round 15 (SPEC D4.7): a case that ended and whose first decision was an automatic
 * close. A person reviews such a case (the auto-close review) rather than re-labelling it
 * in bulk, so the Case Manager's bulk Set status and Set disposition leave it out. The
 * backend verbs are unchanged; this is the Console's choice of which cases to send.
 */
export function isAgentClosedCase(c: Pick<Case, 'status' | 'history'> | Case): boolean {
  return TERMINAL_STATUSES.has(String(c.status ?? '').trim().toLowerCase()) && firstDecisionIsAgentClose(c);
}

/** The words the bulk Set status and Set disposition dialogs use for that rule. */
export const AGENT_CLOSED_LEFT_OUT = 'Cases the AI agent closed are left out; review them instead.';

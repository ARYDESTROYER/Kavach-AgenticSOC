/**
 * Case facts: small, pure helpers shared by the Case Manager queue, the case header
 * meta row and the facts rail (Round 12, WP-CM).
 *
 * Nothing here fetches, decides or mutates (#3). Every value derived from a case is
 * returned as PLAIN DATA for the caller to render as a text node (#9).
 */
import type { Case, CaseRationale, SlaPolicy } from '@/lib/types';
import { fmtDuration, humanizeAge, humanizeToken } from '@/lib/format';
import { displayScore } from '@/lib/explain/rounding';
import { shownSlaClock, type SlaReadingWire } from '@/lib/explain/sla';

/** The AI ran on this case: it carries a verdict (a candidate or a policy close does not). */
export function aiAssessed(c: Pick<Case, 'verdict'>): boolean {
  const v = String(c.verdict ?? '').trim().toLowerCase();
  return Boolean(v) && v !== 'none';
}

/**
 * The AI's own reading of a case (Round 15, G17): the model's reasoning excerpt, else
 * the summary the investigation wrote when the AI assessed the case. NEVER the code's
 * `decision_rationale` (that is the Decision's line), and never a system summary of a
 * case the AI did not assess (a candidate awaiting analysis, an analyst-policy close).
 * Empty when there is none. Plain data (#9).
 */
export function aiAssessmentText(
  c: Pick<Case, 'verdict' | 'summary'>,
  rationale: Pick<CaseRationale, 'reasoning'> | null | undefined,
): string {
  const reasoning = rationale?.reasoning?.trim();
  if (reasoning) return reasoning;
  return aiAssessed(c) ? c.summary?.trim() || '' : '';
}

/** The case's human-facing id (template display id, else the raw id). */
export function caseDisplayId(c: Pick<Case, 'case_id' | 'case_number'>): string {
  return (c.case_number || '').trim() || c.case_id;
}

/** The title chain the queue has always used (title → summary → number → id). */
export function caseTitle(c: Pick<Case, 'case_id' | 'case_number' | 'title' | 'summary'>): string {
  return c.title || c.summary || c.case_number || c.case_id;
}

/**
 * Middle-ellipsise a long identifier so BOTH ends stay readable ("case-dfec…70b4").
 * Short ids are returned unchanged; the full id stays in the accessible name and the
 * hover card, so nothing is lost.
 */
export function middleEllipsis(value: string, head = 9, tail = 4): string {
  const text = String(value ?? '');
  if (text.length <= head + tail + 1) return text;
  return `${text.slice(0, head)}…${text.slice(-tail)}`;
}

/** Entity-type label in sentence case that keeps well-known acronyms intact. */
export function entityTypeLabel(type: string): string {
  const t = type.trim().toLowerCase();
  if (t === 'ip' || t === 'url' || t === 'asn' || t === 'md5' || t === 'sha1' || t === 'sha256') {
    return t.toUpperCase();
  }
  return humanizeToken(type);
}

/** True when an IP sits in a private, link-local or loopback range (best-effort). */
export function isPrivateIp(ip: string): boolean {
  return /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|::1\b|fe80:|f[cd][0-9a-f]{2}:)/i.test(
    ip.trim(),
  );
}

/** The primary entity's scope word, the same on Evidence and the Summary. */
export type EntityScope = 'Internal' | 'External';

/**
 * Where the primary entity sits, best-effort (Round 17: one rule for Evidence's Entities
 * and the Round 17 Summary's Detection module): a host or a user is Internal, an IP is Internal in a
 * private range and External otherwise; any other type, or no value, has no scope.
 */
export function entityScope(type: string | null | undefined, value: string | null | undefined): EntityScope | null {
  const v = (value || '').trim();
  if (!v) return null;
  const t = String(type || '').trim().toLowerCase();
  if (t === 'host' || t === 'user') return 'Internal';
  if (t === 'ip') return isPrivateIp(v) ? 'Internal' : 'External';
  return null;
}

/**
 * The row's secondary fact: primary entity → source name → summary, each shown only
 * when it adds information beyond the title (a redundant candidate falls through).
 */
export function primaryFact(c: Case): string | null {
  const title = caseTitle(c).toLowerCase();
  const value = c.entity?.value ? String(c.entity.value) : '';
  if (value && !title.includes(value.toLowerCase())) {
    const type = c.entity?.type || c.entity_type;
    return type ? `${entityTypeLabel(String(type))} ${value}` : value;
  }
  if (c.source_name && !title.includes(c.source_name.toLowerCase())) return c.source_name;
  const summary = (c.summary || '').trim();
  return summary && summary.toLowerCase() !== title ? summary : null;
}

/** A 0..100 risk score clamped and rounded half up (the one display rule, D4), or null. */
export function riskValue(score: unknown): number | null {
  return displayScore(score);
}

/** Epoch millis for an ISO string, or null. */
export function millis(iso: unknown): number | null {
  if (typeof iso !== 'string' || !iso.trim()) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * "12m", "3h", "2d": a compact duration for SLA phrases. `round` picks the rounding
 * (B32): the time left on a "due in" line is rounded DOWN, so 94 minutes left reads "1h"
 * and the phrase never claims more time than remains.
 */
export function shortDuration(ms: number, round: (n: number) => number = Math.round): string {
  const abs = Math.abs(ms);
  const minutes = round(abs / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)}m`;
  const hours = round(abs / 3_600_000);
  if (hours < 48) return `${hours}h`;
  return `${round(abs / 86_400_000)}d`;
}

/**
 * The time left on a "due in" line: rounded down, never more than remains (B32). Under a
 * minute reads "under 1m": rounded down it would be 0, and "1m" would claim a minute.
 */
export function timeLeft(ms: number): string {
  if (Math.abs(ms) < 60_000) return 'under 1m';
  return shortDuration(ms, Math.floor);
}

/** The first member event's instant (`first_seen_millis`) as an ISO string, or null. */
export function firstEventAt(c: object): string | null {
  const ms = (c as { first_seen_millis?: unknown }).first_seen_millis;
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return null;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * The per-case time to detect: the first member event to the case's opening, the MTTD
 * input of the posture metrics. Null when either instant is missing or the case opened
 * before its first event (the metrics leave such a case out too).
 */
export function timeToDetect(c: Pick<Case, 'created_at'>): string | null {
  const first = (c as { first_seen_millis?: unknown }).first_seen_millis;
  const opened = millis(c.created_at);
  if (typeof first !== 'number' || !Number.isFinite(first) || first <= 0 || opened === null || opened < first) {
    return null;
  }
  const minutes = (opened - first) / 60_000;
  return minutes < 1 ? `${Math.max(0, Math.round((opened - first) / 1000))}s` : fmtDuration(minutes);
}

export interface CaseClock {
  /** Short label, e.g. "Opened", "Acknowledged". */
  label: string;
  /** ISO instant. */
  at: string;
  /** "3h ago": relative age. */
  relative: string;
}

/**
 * The lifecycle clocks a case carries (detected / opened / acknowledged / first response,
 * then closed or resolved for a case that ended, from the status trail's last move into
 * its current terminal status).
 */
export function caseClocks(c: Case): CaseClock[] {
  const rows: CaseClock[] = [];
  const push = (label: string, at: unknown) => {
    if (typeof at === 'string' && at.trim()) rows.push({ label, at, relative: humanizeAge(at) });
  };
  const firstEvent = firstEventAt(c);
  if (firstEvent) push('First event', firstEvent);
  push('Detected', c.detected_at);
  push('Opened', c.created_at);
  const detect = timeToDetect(c);
  if (detect !== null && typeof c.created_at === 'string') {
    rows.push({ label: 'Time to detect', at: c.created_at, relative: detect });
  }
  push('Acknowledged', c.acknowledged_at);
  push('First response', c.first_response_at);
  const status = String(c.status || '').trim().toLowerCase();
  if (status === 'closed' || status === 'resolved') {
    const trail = Array.isArray(c.status_history) ? c.status_history : [];
    const ended = [...trail].reverse().find((entry) => String(entry?.to_status || '').trim().toLowerCase() === status);
    push(status === 'closed' ? 'Closed' : 'Resolved', ended?.at);
  }
  push('Updated', c.updated_at);
  return rows;
}

export type SlaState = 'met' | 'running' | 'due_soon' | 'breached';

export interface SlaReading {
  /** The phrase shown in the meta row ("Response due in 45m", "Response overdue by 2h"). */
  text: string;
  state: SlaState;
  /** The priority level whose target applied ("P2"). */
  priority: string;
  /** The clock the phrase states, for its explanation (`explainSla`). */
  wire?: SlaReadingWire;
}

/** Statuses a person moves a case into that stop the response clock (the metrics' rule). */
const RESPONSE_STATUSES = new Set(['investigating', 'escalated', 'on_hold', 'resolved', 'closed']);
/** Transition authors that are not people (an automatic escalation is not a response). */
const NON_HUMAN_ACTORS = new Set(['system', 'agent', 'analyst_policy']);

/**
 * The first human response to a case, as the server's SLA metrics count it: the earliest
 * of `first_response_at`, `acknowledged_at` and the first move a PERSON made into
 * Investigating, Escalated, On hold, Resolved or Closed. A system or agent move never
 * counts. Null when no person has responded.
 */
export function firstHumanResponse(
  c: Pick<Case, 'acknowledged_at' | 'first_response_at' | 'status_history'>,
): number | null {
  let best: number | null = null;
  const consider = (ms: number | null) => {
    if (ms !== null && (best === null || ms < best)) best = ms;
  };
  consider(millis(c.first_response_at));
  consider(millis(c.acknowledged_at));
  for (const entry of Array.isArray(c.status_history) ? c.status_history : []) {
    const to = String(entry?.to_status || '').trim().toLowerCase();
    const by = String(entry?.by || '').trim().toLowerCase();
    if (!RESPONSE_STATUSES.has(to) || NON_HUMAN_ACTORS.has(by)) continue;
    consider(millis(entry?.at));
  }
  return best;
}

/** The share of a target after which a running clock is at risk (the metrics' rule). */
const AT_RISK_FRACTION = 0.8;

/**
 * The advisory SLA reading for a case (response clock until a person responds, then the
 * resolution clock until terminal). Returns null when the policy is off, has no target
 * for the case's priority, or runs on business hours (the console does not model the
 * business calendar, so it states nothing rather than a wrong countdown).
 *
 * It counts the same human responses as the server's SLA metrics (an acknowledgement,
 * or a person moving the case into Investigating, Escalated or On hold), and a clock is
 * at risk from 80% of its target, so the reading agrees with the dashboards. The time
 * left is rounded down (B32). ADVISORY ONLY: never read by `decide()` (#3).
 */
export function slaReading(
  c: Case,
  policy: SlaPolicy | null | undefined,
  now: number = Date.now(),
): SlaReading | null {
  if (!policy?.enabled || policy.business_hours_only) return null;
  const priority = String(c.priority_level || '').trim().toUpperCase();
  const target = priority ? policy.targets?.[priority] : undefined;
  if (!target) return null;
  const start = millis(c.detected_at) ?? millis(c.created_at);
  if (start === null) return null;
  const status = String(c.status || '').toLowerCase();
  const terminal = status === 'closed' || status === 'resolved';
  const responded = firstHumanResponse(c);

  const phrase = (kind: 'Response' | 'Resolution', minutes: number | undefined): SlaReading | null => {
    if (typeof minutes !== 'number' || minutes <= 0) return null;
    const due = start + minutes * 60_000;
    const left = due - now;
    const soon = now - start >= minutes * 60_000 * AT_RISK_FRACTION;
    const dueDate = new Date(due);
    // The same reading in the server's shape, so the SLA explanation states this clock.
    const wire: SlaReadingWire = {
      clock: kind.toLowerCase(),
      start_at: new Date(start).toISOString(),
      anchor:
        responded === null
          ? 'created'
          : responded === millis(c.acknowledged_at) || responded === millis(c.first_response_at)
            ? 'acknowledged'
            : 'status_history',
      responded_at: responded === null ? null : new Date(responded).toISOString(),
      target_minutes: minutes,
      due_at: Number.isNaN(dueDate.getTime()) ? null : dueDate.toISOString(),
      elapsed_minutes: Math.max(0, (now - start) / 60_000),
      state: left < 0 ? 'breached' : soon ? 'at_risk' : 'ok',
      priority,
      priority_source: 'case_record',
      running: true,
      computed_by: 'console',
    };
    if (left < 0) {
      return { text: `${kind} overdue by ${shortDuration(-left)}`, state: 'breached', priority, wire };
    }
    return {
      text: `${kind} due in ${timeLeft(left)}`,
      state: soon ? 'due_soon' : 'running',
      priority,
      wire,
    };
  };

  if (terminal) {
    return { text: 'SLA closed', state: 'met', priority };
  }
  if (responded === null) return phrase('Response', target.response_minutes);
  return phrase('Resolution', target.resolve_minutes);
}

const SERVER_SLA_STATE: Record<string, SlaState> = {
  ok: 'running',
  running: 'running',
  at_risk: 'due_soon',
  due_soon: 'due_soon',
  breached: 'breached',
  met: 'met',
};

const finiteNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/**
 * The SLA phrase from the server's reading (`GET /api/cases/{id}/triage`, field `sla`):
 * "Response due in 1h", "Resolution overdue by 2h", in the same shape as `slaReading`.
 *
 * * It states the clock `shownSlaClock` picks: a breached clock wins over a stopped
 *   current one that is not (`breached`), so a closed case with a late response reads the
 *   late response, as the SLA metrics count it, never "SLA met". A current clock that
 *   still runs stays the line (the time left to act on); its explanation names the
 *   earlier breach.
 * * A stopped clock (`running: false`) that was breached is late by a fixed amount, its
 *   elapsed time over the target; it is never measured to now.
 * * The time left on a "due in" line is rounded down (B32), and a clock the server marks
 *   as never due (`due_at: null`) reads "not due".
 *
 * Null when the reading names no state or priority, so nothing is claimed that was not
 * read.
 */
export function serverSlaReading(reading: SlaReadingWire | null | undefined, now: number = Date.now()): SlaReading | null {
  const shown = shownSlaClock(reading);
  if (!shown) return null;
  const state = SERVER_SLA_STATE[String(shown.state).toLowerCase()];
  const priority = (shown.priority || '').trim().toUpperCase();
  if (!state || !priority) return null;
  const kind = String(shown.clock).toLowerCase() === 'resolution' ? 'Resolution' : 'Response';
  const target = finiteNumber(shown.target_minutes);
  const elapsed = finiteNumber(shown.elapsed_minutes);
  const due = millis(shown.due_at);
  const stopped = shown.running === false || (shown.running == null && state === 'met');
  const read = { priority, wire: shown };
  const late = (ms: number): SlaReading => ({
    ...read,
    text: `${kind} overdue by ${shortDuration(Math.max(0, ms))}`,
    state: 'breached',
  });

  if (state === 'breached') {
    if (stopped && target !== null && elapsed !== null) return late((elapsed - target) * 60_000);
    if (due !== null) return late(now - due);
    if (target !== null && elapsed !== null) return late((elapsed - target) * 60_000);
    return { ...read, text: `${kind} overdue`, state: 'breached' };
  }
  if (state === 'met' || stopped) return { ...read, text: 'SLA met', state: 'met' };
  if (due === null) return { ...read, text: `${kind} not due`, state: 'running' };
  const left = due - now;
  if (left < 0) return late(-left);
  // The reading was taken a little while ago: the clock may have reached 80% since.
  const soon =
    state === 'due_soon' || (target !== null && target * 60_000 - left >= target * 60_000 * AT_RISK_FRACTION);
  return { ...read, text: `${kind} due in ${timeLeft(left)}`, state: soon ? 'due_soon' : 'running' };
}

/** The analyst-facing word for a status, keeping the legacy alias readable. */
export function statusWords(status: unknown): string {
  const t = String(status || '').trim().toLowerCase();
  if (!t) return 'Unknown';
  if (t === 'needs_human') return 'Open · awaiting analyst';
  return humanizeToken(t);
}

/** Tags on a case as clean strings. */
export function caseTags(c: Case): string[] {
  return Array.isArray(c.tags)
    ? c.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : [];
}

/** Explains why source severity and our risk band can disagree (the "Critical · Risk 7" puzzle). */
export function severityVersusRiskNote(severitySource: string | null | undefined): string {
  const who =
    severitySource === 'source_asserted' ? 'as reported by the source' : 'derived from the risk score';
  return `Severity rates the alert type (${who}). Risk scores this case from its volume, velocity, reputation, diversity and asset criticality, so a critical alert type can still be low risk here.`;
}

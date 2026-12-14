/**
 * The case facts the triage read carries for a person who may not read the settings
 * (Round 16, SPEC §4.4 WP03, C60).
 *
 * Case detail calls `GET /api/settings` only for a holder of `settings:read`. Without it,
 * the auto-close entry for the case's verdict and the SLA reading come from
 * `GET /api/cases/{id}/triage` (WP10 adds `auto_close_policy` and `sla` there). Every
 * field is read defensively: a build whose triage read does not carry it yet, or a value
 * of the wrong shape, reads as "not known" and the fact is left out.
 *
 * Pure: nothing here fetches, decides or mutates (#3). Every value is plain data for the
 * caller to render as text (#9).
 */
import type { AssetRangeReading, SlaClockWire, SlaReadingWire } from '@/lib/explain/builders';
import { isEventActivity } from '@/lib/case-members';
import type { Case, SlaPolicy, TriageRelatedCase, TriageRelationship } from '@/lib/types';

import { serverSlaReading, slaReading, type SlaReading } from './caseFacts';
import type { FpPolicy } from './shared';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const str = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);
const bool = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

/** The triage read's auto-close entry for the case's verdict, or null when it has none. */
export function triageAutoClosePolicy(response: unknown): FpPolicy {
  const entry = record(record(response)?.auto_close_policy);
  if (!entry) return null;
  return {
    enabled: entry.enabled === true,
    min_confidence: num(entry.min_confidence),
    max_risk_score: num(entry.max_risk_score),
    objection_window_minutes: num(entry.objection_window_minutes),
  };
}

/** One clock of the triage read's SLA reading, or null when it is not a clock. */
function slaClock(value: unknown): SlaClockWire | null {
  const clock = record(value);
  if (!clock) return null;
  return {
    target_minutes: num(clock.target_minutes) ?? null,
    start_at: str(clock.start_at),
    due_at: str(clock.due_at),
    stopped_at: str(clock.stopped_at),
    stop_source: str(clock.stop_source),
    elapsed_minutes: num(clock.elapsed_minutes) ?? null,
    running: bool(clock.running),
    state: str(clock.state),
  };
}

/** The triage read's SLA reading, or null when it has none. */
export function triageSla(response: unknown): SlaReadingWire | null {
  const sla = record(record(response)?.sla);
  if (!sla || typeof sla.state !== 'string') return null;
  const clocks = record(sla.clocks);
  return {
    clock: typeof sla.clock === 'string' ? sla.clock : 'response',
    start_at: str(sla.start_at),
    start_source: str(sla.start_source),
    anchor: typeof sla.anchor === 'string' ? sla.anchor : 'created',
    responded_at: str(sla.responded_at),
    target_minutes: num(sla.target_minutes) ?? null,
    due_at: str(sla.due_at),
    elapsed_minutes: num(sla.elapsed_minutes) ?? null,
    state: sla.state,
    priority: str(sla.priority),
    priority_source: str(sla.priority_source),
    running: bool(sla.running),
    breached: bool(sla.breached),
    clocks: clocks ? { response: slaClock(clocks.response), resolution: slaClock(clocks.resolution) } : null,
    computed_by: 'server',
  };
}

/**
 * The triage read's `asset_cidr` (WP10): the internal network range of today's settings
 * that holds the case's entity. The server sends the key only to a `settings:read`
 * holder; it is today's configuration, never the range in force at scoring. Null when it
 * is absent or not of that shape.
 */
export function triageAssetCidr(response: unknown): AssetRangeReading | null {
  const entry = record(record(response)?.asset_cidr);
  const cidr = str(entry?.cidr);
  if (!entry || !cidr) return null;
  return { cidr: cidr.trim(), criticality: num(entry.criticality) ?? null, matchesRecorded: bool(entry.matches_recorded) };
}

/** One MITRE ATT&CK technique as the triage read names it (the bundled corpus's words). */
export interface TriageTechnique {
  id: string;
  name: string;
  tactics: string[];
}

/** The Summary's Attack chain reads these techniques and how many there are in all. */
export interface TriageMitre {
  techniques: TriageTechnique[];
  /** How many the threat context lists; at least `techniques.length`. */
  total: number;
}

/** A technique id: `T` and four digits, optionally a three-digit sub-technique. */
const TECHNIQUE_ID = /^T\d{4}(\.\d{3})?$/;

/**
 * The triage read's `mitre` and `mitre_total` (Round 17), or null when the read carries
 * none (an older server, or a value of the wrong shape). Every entry needs a technique id;
 * the name and tactics are strings or are left empty. A total below the list's length reads
 * as the list's length.
 */
export function readTriageMitre(response: unknown): TriageMitre | null {
  const raw = record(response)?.mitre;
  if (!Array.isArray(raw)) return null;
  const techniques: TriageTechnique[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const entry = record(item);
    const id = typeof entry?.id === 'string' ? entry.id.trim() : '';
    if (!entry || !TECHNIQUE_ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    const tactics = Array.isArray(entry.tactics)
      ? entry.tactics.filter((t): t is string => typeof t === 'string' && Boolean(t.trim()))
      : [];
    techniques.push({ id, name: typeof entry.name === 'string' ? entry.name.trim() : '', tactics });
  }
  const total = num(record(response)?.mitre_total);
  return { techniques, total: Math.max(techniques.length, total !== undefined ? Math.floor(total) : 0) };
}

const RELATIONSHIPS: ReadonlySet<string> = new Set(['correlated', 'same_entity', 'same_rule']);

/**
 * The triage read's `related` (Round 18), or null when the read carries none (an older
 * server, or a value of the wrong shape). Every entry needs a case id; the case itself and
 * a repeated id are dropped; an unknown relationship token is dropped; at most five. Every
 * string stays plain data for the caller to render as text (#9).
 */
export function readTriageRelated(response: unknown, selfId?: string | null): TriageRelatedCase[] | null {
  const raw = record(response)?.related;
  if (!Array.isArray(raw)) return null;
  const out: TriageRelatedCase[] = [];
  const seen = new Set<string>(selfId ? [selfId] : []);
  for (const item of raw) {
    const entry = record(item);
    const id = typeof entry?.case_id === 'string' ? entry.case_id.trim() : '';
    if (!entry || !id || seen.has(id)) continue;
    seen.add(id);
    const relationship = Array.isArray(entry.relationship)
      ? (entry.relationship.filter((t): t is TriageRelationship => typeof t === 'string' && RELATIONSHIPS.has(t)))
      : [];
    out.push({
      case_id: id,
      case_number: str(entry.case_number)?.trim() ?? '',
      title: str(entry.title)?.trim() ?? '',
      verdict: str(entry.verdict),
      status: str(entry.status),
      created_at: str(entry.created_at),
      relationship: [...new Set(relationship)],
    });
    if (out.length >= 5) break;
  }
  return out;
}

/** What the case's rule values name: a detection rule, or the module that logged the events. */
export type TriageRuleKind = 'module' | 'rule';

/**
 * The triage read's `rule_kind` (Round 19, the integration review BE-SEAM-1 and DEMO-2): `module`
 * when the case's rule values name the module that logged the events (the default rule field,
 * event.module), `rule` otherwise, or null when the read does not say (an older server).
 */
export function triageRuleKind(response: unknown): TriageRuleKind | null {
  const value = record(response)?.rule_kind;
  return value === 'module' || value === 'rule' ? value : null;
}

/**
 * The meta strip's SLA phrase from the server's reading ("Response due in 45m",
 * "Resolution overdue by 2h"): `caseFacts.serverSlaReading`, the one formatter, which
 * reads `breached` and `running`, floors the time left (B32) and reads a clock that is
 * never due as "not due".
 */
export function slaFromServer(reading: SlaReadingWire | null | undefined, now: number = Date.now()): SlaReading | null {
  return serverSlaReading(reading, now);
}

/**
 * The SLA reading the meta strip and the inspector show: the server's reading from the
 * triage read when it carries one (it is computed with the clock rules of the SLA
 * metrics), else the reading from the SLA policy when the settings were read. For an
 * ended case (`terminal`) only the server's reading counts: it is the one that knows
 * whether a stopped clock was late, and the Console's own reading of a closed case says
 * nothing ("SLA closed").
 */
export function caseSlaReading(
  c: Case,
  slaPolicy: SlaPolicy | null | undefined,
  serverSla: SlaReadingWire | null | undefined,
  now: number = Date.now(),
  terminal = false,
): SlaReading | null {
  const server = slaFromServer(serverSla, now);
  if (server || terminal) return server;
  // Round 19 (EVR, C11): Event activity has no SLA (the triage read says
  // `sla_not_tracked`), so the policy is not read for it either.
  if (isEventActivity(c)) return null;
  return slaPolicy ? slaReading(c, slaPolicy, now) : null;
}

/** Round 19 (EVR, SPEC 5.3): the words where an Event activity case's SLA would be. */
export const NO_SLA_EVENT_ACTIVITY = 'No SLA: event activity';

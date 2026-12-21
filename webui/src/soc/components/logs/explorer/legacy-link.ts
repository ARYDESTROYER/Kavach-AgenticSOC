/**
 * Round 19 (EVT SPEC 5.10): the Round 14 and Round 18 Logs links, read once and rewritten
 * into the explorer's query. A link may carry `logQuery`, `from`, `to`, `sourceId`, `rule`,
 * `severity`, `severity_gte` and the entity filter (`logEntity`, `logEntityKind`,
 * `logEntityRole`) and, since the review of the Round 20 integration, the alerts role
 * (`logRole`); `parseLogsDeepLink` validates it AGAIN (the router already did, but the
 * page is reachable through a typed-in hash) and ignores the whole link when any part is
 * malformed. A window longer than the 90 days Logs reads keeps every filter and reads the
 * last 90 days of it (`requestedFrom` keeps the asked start for the notice).
 *
 * `legacyQuery` turns a valid link into explorer query text through `@/lib/query-text`,
 * the one value-to-text serialiser (#9): `sourceId` to `@source:"id"`, `rule` to
 * `@rule:"v"`, `severity` to `@level:"high"`, `severity_gte` to `@level>=high`, the entity
 * to `@ip:"v"` (`@ip.source:"v"` with a role), `logRole` to `@role:"alerts"`, `logQuery` to a
 * quoted phrase, joined with AND. A value the serialiser refuses is dropped and the page
 * says so.
 */
import type { NavOpts } from '@/lib/types';
import { andText, conditionText, phraseText } from '@/lib/query-text';
import type { LogEntityKind, LogEntityRole } from '@/soc/chat/blocks/schema';

/** A named severity level. */
export type LogSeverityLevel = 'info' | 'low' | 'medium' | 'high' | 'critical';

/** The router's grammars (router.tsx `DEEP_LINK_KEYS`), re-checked at the point of use. */
const SOURCE_ID_RE = /^[\w.:-]{1,128}$/;
const TIME_RE = /^(now(-\d{1,5}[mhdw])?|\d{4}-\d\d-\d\d[\dTt:.Zz+-]{0,24})$/;
const QUERY_RE = /^[^\p{C}\u2028\u2029]{1,512}$/u;
/** "Rule is": the exact rule value (the `logQuery` rule at 256 characters, SPEC §4.6.6). */
const RULE_RE = /^[^\p{C}\u2028\u2029]{1,256}$/u;
const LEVEL_RE = /^(info|low|medium|high|critical)$/;
const ENTITY_KIND_RE = /^(ip|user|host|domain|hash|url)$/;
const ENTITY_ROLE_RE = /^(any|source|destination)$/;
/** The longest window a linked query may span (the chat's own bound, SPEC §3.1). */
export const MAX_WINDOW_DAYS = 90;
const MAX_WINDOW_MS = MAX_WINDOW_DAYS * 86_400_000;

export interface LogsDeepLink {
  query: string | null;
  from: string | null;
  to: string | null;
  sourceId: string | null;
  /** Round 14: "Rule is", the exact rule value, kept byte for byte (present only when set). */
  rule?: string;
  /** Round 14: "Severity is High", one named level (present only when set). */
  severity?: LogSeverityLevel;
  /** Round 14: "Severity High or above" (present only when set). */
  severityGte?: LogSeverityLevel;
  /**
   * Round 18: the entity filter (the value byte for byte, its kind, and a role other than
   * any). Present only when set.
   */
  entity?: LogEntityFilter;
  /**
   * Review of the Round 20 integration (NP-4): the alerts role (`@role:alerts`), the record
   * kind an alerts breakdown counted. Present only when set.
   */
  role?: 'alerts';
  /**
   * The link asked for a window longer than Logs reads: `from` is the start of its last
   * 90 days and `requestedFrom` the start it asked for (kept in the hash when a chip is
   * removed, so the view and its notice stay the same). Present only when narrowed.
   */
  requestedFrom?: string;
}

/** Round 18 (LOGQ SPEC §2): one entity on every role field of its kind. */
export interface LogEntityFilter {
  value: string;
  kind: LogEntityKind;
  /** Absent: any role. */
  role?: Exclude<LogEntityRole, 'any'>;
}

const UNIT_MS: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };

/** Epoch ms of a bound (`now`, `now-<n><unit>` or ISO-8601), else null. */
export function boundMs(value: string, now: number = Date.now()): number | null {
  if (value === 'now') return now;
  const rel = /^now-(\d{1,5})([mhdw])$/.exec(value);
  if (rel) return now - Number(rel[1]) * UNIT_MS[rel[2]];
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

const isLevel = (value: unknown): value is LogSeverityLevel => typeof value === 'string' && LEVEL_RE.test(value);

/**
 * The validated logs deep link, or null when there is none or ANY part is malformed
 * (a bad link is ignored whole, never half-applied). A window longer than 90 days is not
 * malformed: it is narrowed to its last 90 days (`requestedFrom` keeps the asked start),
 * so a link's exact filters still apply.
 */
export function parseLogsDeepLink(opts: NavOpts | null | undefined, now: number = Date.now()): LogsDeepLink | null {
  if (!opts) return null;
  const { logQuery, from, to, sourceId, rule, severity, severity_gte: severityGte } = opts;
  const { logEntity, logEntityKind, logEntityRole, logRole } = opts;
  if (
    [logQuery, from, to, sourceId, rule, severity, severityGte, logEntity, logEntityKind, logEntityRole, logRole].every(
      (value) => value === undefined,
    )
  ) {
    return null;
  }
  // The entity filter: a value (never trimmed: it is matched exactly) with its kind; a
  // kind or a role without a value names nothing, so the whole link is ignored.
  if (logEntity !== undefined && (typeof logEntity !== 'string' || !QUERY_RE.test(logEntity) || !logEntity.trim())) return null;
  if (logEntityKind !== undefined && (typeof logEntityKind !== 'string' || !ENTITY_KIND_RE.test(logEntityKind))) return null;
  if (logEntityRole !== undefined && (typeof logEntityRole !== 'string' || !ENTITY_ROLE_RE.test(logEntityRole))) return null;
  if (logEntity === undefined ? logEntityKind !== undefined || logEntityRole !== undefined : logEntityKind === undefined) {
    return null;
  }
  if (logQuery !== undefined && (typeof logQuery !== 'string' || !QUERY_RE.test(logQuery) || !logQuery.trim())) return null;
  // Review of the Round 20 integration (NP-4): only `alerts` names a record kind exactly.
  if (logRole !== undefined && logRole !== 'alerts') return null;
  if (from !== undefined && (typeof from !== 'string' || !TIME_RE.test(from))) return null;
  if (to !== undefined && (typeof to !== 'string' || !TIME_RE.test(to))) return null;
  if (sourceId !== undefined && (typeof sourceId !== 'string' || !SOURCE_ID_RE.test(sourceId))) return null;
  // The rule value is matched exactly, so it is never trimmed; a blank one names nothing.
  if (rule !== undefined && (typeof rule !== 'string' || !RULE_RE.test(rule) || !rule.trim())) return null;
  if (severity !== undefined && !isLevel(severity)) return null;
  if (severityGte !== undefined && !isLevel(severityGte)) return null;
  let windowFrom = from;
  if (from !== undefined) {
    const start = boundMs(from, now);
    const end = boundMs(to ?? 'now', now);
    if (start === null || end === null || start >= end) return null;
    if (end - start > MAX_WINDOW_MS) {
      // The last 90 days of the asked window: relative to now when it ends now, else from
      // its absolute end.
      windowFrom = to === undefined || to === 'now' ? `now-${MAX_WINDOW_DAYS}d` : new Date(end - MAX_WINDOW_MS).toISOString();
    }
  } else if (to !== undefined && boundMs(to, now) === null) {
    return null;
  }
  return {
    query: logQuery ?? null,
    from: windowFrom ?? null,
    to: to ?? null,
    sourceId: sourceId ?? null,
    ...(rule !== undefined ? { rule } : {}),
    ...(isLevel(severity) ? { severity } : {}),
    ...(isLevel(severityGte) ? { severityGte } : {}),
    ...(logRole === 'alerts' ? { role: 'alerts' as const } : {}),
    ...(logEntity !== undefined && logEntityKind !== undefined
      ? {
          entity: {
            value: logEntity,
            kind: logEntityKind as LogEntityKind,
            ...(logEntityRole && logEntityRole !== 'any' ? { role: logEntityRole as Exclude<LogEntityRole, 'any'> } : {}),
          },
        }
      : {}),
    ...(windowFrom !== from && from !== undefined ? { requestedFrom: from } : {}),
  };
}

/**
 * The link as router NavOpts (a chip removed, the rest kept exactly). A narrowed window
 * keeps the start the link asked for, so the page narrows it again the same way.
 */
export function logsLinkOpts(link: LogsDeepLink): NavOpts {
  const from = link.requestedFrom ?? link.from;
  return {
    ...(link.query ? { logQuery: link.query } : {}),
    ...(from ? { from } : {}),
    ...(link.to ? { to: link.to } : {}),
    ...(link.sourceId ? { sourceId: link.sourceId } : {}),
    ...(link.rule !== undefined ? { rule: link.rule } : {}),
    ...(link.severity ? { severity: link.severity } : {}),
    ...(link.severityGte ? { severity_gte: link.severityGte } : {}),
    ...(link.role ? { logRole: link.role } : {}),
    ...(link.entity
      ? {
          logEntity: link.entity.value,
          logEntityKind: link.entity.kind,
          ...(link.entity.role ? { logEntityRole: link.entity.role } : {}),
        }
      : {}),
  };
}

/** The legacy keys of a Logs link. */
export const LEGACY_LOG_KEYS = [
  'logQuery',
  'sourceId',
  'rule',
  'severity',
  'severity_gte',
  'logEntity',
  'logEntityKind',
  'logEntityRole',
  'logRole',
] as const;

/** Whether the opts carry any legacy Logs key. */
export function hasLegacyKeys(opts: NavOpts | null | undefined): boolean {
  return !!opts && LEGACY_LOG_KEYS.some((key) => opts[key] !== undefined);
}

/** The kinds a direction (`.source`, `.destination`) means something for. */
const DIRECTED = new Set(['ip', 'user', 'domain']);

/** A legacy link as explorer query text, and whether a part had to be dropped. */
export function legacyQuery(link: LogsDeepLink): { q: string; dropped: boolean } {
  const parts: Array<string | null> = [];
  let dropped = false;
  const push = (text: string | null) => {
    if (text === null) dropped = true;
    else parts.push(text);
  };
  if (link.sourceId) push(conditionText('@source', link.sourceId));
  if (link.entity) {
    const role = link.entity.role && DIRECTED.has(link.entity.kind) ? `.${link.entity.role}` : '';
    push(conditionText(`@${link.entity.kind}${role}`, link.entity.value));
  }
  if (link.role) push(conditionText('@role', link.role));
  if (link.rule !== undefined) push(conditionText('@rule', link.rule));
  if (link.severity) push(conditionText('@level', link.severity));
  // A validated level word, never source data: the comparator form is written directly.
  if (link.severityGte) push(`@level>=${link.severityGte}`);
  if (link.query) push(phraseText(link.query));
  return { q: andText(parts) ?? '', dropped };
}

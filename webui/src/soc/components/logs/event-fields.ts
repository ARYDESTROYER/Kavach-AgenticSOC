/**
 * Round 19 (EVT SPEC 5.8): the pure helpers the event sheet and the tables share. An event
 * record as flat field rows, the field path a row filters on, the entity kind a path holds
 * (`entity_fields.ENTITY_ROLE_FIELDS`), dotted reads and the row a log read projects.
 *
 * Every value is untrusted source data (#9): these functions only move strings; the
 * callers render them as text nodes and turn them into query text only through
 * `@/lib/query-text`.
 */
import type { CaseEventRow, LogEventView } from '@/lib/types';
import { isRecordKind } from '@/lib/record-kind';
import type { LogExploreRow, LogLevel, LogRole } from '@/lib/types-logs';

/** One leaf of a record: the printed path, its text and the leaf value. */
export interface EventField {
  path: string;
  text: string;
  value: unknown;
}

/** A leaf printed for reading: strings as they are, everything else as JSON. */
export function leafValueText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === undefined) return 'undefined';
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** Every leaf of a record as a dotted path, at most `limit` (with the total). */
export function flattenEvent(value: unknown, limit = 500): { fields: EventField[]; total: number } {
  const fields: EventField[] = [];
  let total = 0;
  const visit = (node: unknown, path: string, depth: number) => {
    if (node !== null && typeof node === 'object' && depth < 12) {
      const entries: Array<[string, unknown]> = Array.isArray(node)
        ? node.map((item, i) => [`${path}[${i}]`, item])
        : Object.entries(node).map(([k, v]) => [path ? `${path}.${k}` : k, v]);
      if (!entries.length) {
        total += 1;
        if (fields.length < limit) fields.push({ path: path || '(record)', text: Array.isArray(node) ? '[]' : '{}', value: node });
      }
      for (const [p, v] of entries) visit(v, p, depth + 1);
      return;
    }
    total += 1;
    if (fields.length < limit) fields.push({ path: path || '(record)', text: leafValueText(node), value: node });
  };
  visit(value, '', 0);
  return { fields, total };
}

/** The field a flattened path filters on: list positions dropped (`a.b[0]` reads `a.b`). */
export function filterFieldOf(path: string): string {
  return path.replace(/\[\d+\]/g, '');
}

/** The text a leaf is searched for with, or null for a value that is not a scalar. */
export function filterValueOf(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return null;
}

/** The entity kinds the pivots know. */
export type PivotKind = 'ip' | 'user' | 'host' | 'domain' | 'hash' | 'url';

/** The role fields of each kind (`entity_fields.ENTITY_ROLE_FIELDS`). */
const ENTITY_PATHS: Readonly<Record<PivotKind, readonly string[]>> = {
  ip: ['source.ip', 'destination.ip', 'client.ip', 'server.ip', 'host.ip', 'related.ip'],
  user: ['user.name', 'source.user.name', 'destination.user.name', 'user.target.name', 'related.user'],
  host: ['host.name', 'host.hostname', 'related.hosts'],
  domain: ['url.domain', 'destination.domain', 'dns.question.name', 'source.domain'],
  hash: ['file.hash.sha256', 'file.hash.sha1', 'file.hash.md5', 'process.hash.sha256', 'related.hash'],
  url: ['url.full', 'url.original'],
};

const KIND_OF_PATH: ReadonlyMap<string, PivotKind> = new Map(
  (Object.entries(ENTITY_PATHS) as Array<[PivotKind, readonly string[]]>).flatMap(([kind, paths]) =>
    paths.map((path) => [path, kind] as const),
  ),
);

/** The entity kind a field holds, or null. */
export function entityKindOfPath(field: string): PivotKind | null {
  return KIND_OF_PATH.get(field) ?? null;
}

/** The word a kind reads as in copy ("IP", "user"). */
export const PIVOT_KIND_WORDS: Readonly<Record<PivotKind, string>> = {
  ip: 'IP',
  user: 'user',
  host: 'host',
  domain: 'domain',
  hash: 'hash',
  url: 'URL',
};

/** A dotted read (`destination.ip`), the whole key first (flattened documents). */
export function dottedGet(record: unknown, path: string): unknown {
  if (!record || typeof record !== 'object') return undefined;
  const obj = record as Record<string, unknown>;
  if (path in obj) return obj[path];
  let node: unknown = record;
  for (const part of path.split('.')) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

function text(value: unknown): string | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

const LEVELS: readonly LogLevel[] = ['info', 'low', 'medium', 'high', 'critical'];

/**
 * A log read's row (`GET /api/logs`, case events, `GET /api/logs/event`) as an explorer
 * row, so every surface draws the same table. Destination, action and outcome come from
 * the record when the row does not carry them.
 */
export function eventRowFromLogRow(
  row: Partial<CaseEventRow> & Record<string, unknown>,
  extra: { source_name?: string; raw?: Record<string, unknown> | null } = {},
): LogExploreRow {
  const raw = (extra.raw ?? (row._raw as Record<string, unknown> | undefined)) || undefined;
  const ts = typeof row.ts === 'string' ? row.ts : '';
  const ms = Date.parse(ts);
  const role = row.role === 'alerts' || row.role === 'events' ? (row.role as LogRole) : undefined;
  const level = typeof row.level === 'string' && (LEVELS as readonly string[]).includes(row.level) ? (row.level as LogLevel) : undefined;
  const severity = typeof row.severity === 'number' || typeof row.severity === 'string' ? row.severity : undefined;
  const out: LogExploreRow = {
    id: String(row.id ?? ''),
    ts,
    ts_ms: Number.isFinite(ms) ? ms : 0,
    source_id: String(row.source_id ?? ''),
  };
  const assign = <K extends keyof LogExploreRow>(key: K, value: LogExploreRow[K] | undefined) => {
    if (value !== undefined) out[key] = value;
  };
  assign('index', text(row.index));
  assign('source_name', text(extra.source_name ?? row.source_name));
  assign('role', role);
  // Round 20 (LOGS): the record's kind from its feed's declared role, when the read sent it.
  assign('record_kind', isRecordKind(row.record_kind) ? row.record_kind : undefined);
  assign('feed_id', text(row.feed_id));
  assign('feed_label', text(row.feed_label));
  assign('level', level);
  assign('severity', severity);
  const scale = typeof row.scale_max === 'number' && Number.isFinite(row.scale_max) && row.scale_max > 0 ? row.scale_max : undefined;
  assign('scale_max', scale);
  // The detection's own name first, as Logs' rows read it (the explorer's compact row);
  // a log read's `rule` is the source's rule field, which defaults to the module.
  const ruleName = text(dottedGet(raw, 'rule.name'));
  const ruleValue = text(row.rule);
  const kind = row.rule_kind === 'name' || row.rule_kind === 'field' || row.rule_kind === 'module' ? row.rule_kind : undefined;
  assign('rule', ruleName ?? ruleValue);
  assign('rule_kind', ruleName ? 'name' : (kind as LogExploreRow['rule_kind']));
  // Review DEMO-8: a shown rule name links the rule identity the case counts by (the
  // read's `rule`), unless that value is only the module that logged the event.
  const identity =
    text(row.rule_id) ??
    (ruleName && ruleValue && ruleValue !== ruleName && ruleValue !== text(dottedGet(raw, 'event.module')) ? ruleValue : undefined);
  assign('rule_id', identity);
  assign('source_ip', text(row.source_ip));
  assign('dest_ip', text(row.dest_ip) ?? text(dottedGet(raw, 'destination.ip')));
  assign('dest_port', text(row.dest_port) ?? text(dottedGet(raw, 'destination.port')));
  assign('user', text(row.user));
  assign('host', text(row.host));
  assign('action', text(row.action) ?? text(dottedGet(raw, 'event.action')));
  assign('outcome', text(row.outcome) ?? text(dottedGet(raw, 'event.outcome')));
  assign('message', text(row.message));
  return out;
}

/** The explorer row of an event the sheet read (`GET /api/logs/event`). */
export function eventRowFromView(view: LogEventView): LogExploreRow {
  return eventRowFromLogRow(
    { ...(view.row as Record<string, unknown>), id: view.id, ts: view.ts ?? '', source_id: view.source_id, index: view.index },
    { source_name: view.source_name, raw: view.raw },
  );
}

/** A file-name-safe piece of an id. */
export function safeFileName(value: string, fallback = 'event'): string {
  return value.replace(/[^\w.-]+/g, '_').slice(0, 100) || fallback;
}

/**
 * The Scope module's pure reading (Round 18, the visual case Summary): who and what the
 * case touches, with how many of its events name each value.
 *
 * With the lazy events read (a viewer who may read sources), the distinct source IPs,
 * users, hosts and destinations of the case's events, counted, the primary entity first.
 * Without it, the primary entity and the rule values recorded at scoring, and one muted
 * line saying why (critique 6.2: never one lonely row without a reason).
 *
 * Every value is UNTRUSTED source data, returned as plain strings for the caller to render
 * as text nodes or inside an InlineCode fence (#9). Read only (#3).
 */
import { recordedRiskInputs } from '@/lib/explain/risk';
import type { Case, CaseEventRow } from '@/lib/types';

import { entityScope, entityTypeLabel, type EntityScope } from '../caseFacts';
import { caseEventCount } from '../SignalProfile';
import { eventsNote, type EventsReadState } from './activity-model';

/** The role a value plays in the case's events. */
export type ScopeRole = 'source' | 'destination' | 'user' | 'host' | 'rule';

export interface ScopeRow {
  key: string;
  role: ScopeRole;
  /** The entity-type token for Ask AI (`ip`, `user`, `host`), or empty for a rule. */
  type: string;
  value: string;
  /** The primary entity of the case. */
  primary: boolean;
  /** Events that name the value, or null when not counted. */
  count: number | null;
  scope: EntityScope | null;
  /** "Primary · source IP", "Destination IP", "User", "Rule". */
  roleWords: string;
}

export interface ScopeReading {
  rows: ScopeRow[];
  /** Rows not shown (past {@link SCOPE_MAX}). */
  more: number;
  /** The largest count (the bars' 100%), or 0. */
  max: number;
  /** The events the counts are over, or 0 when not counted. */
  total: number;
  /** Whether the counts come from the events read. */
  counted: boolean;
  /** Why only the recorded values show, or empty. */
  note: string;
}

/** At most this many rows show; the rest are on Evidence's Entities. */
export const SCOPE_MAX = 6;
/** A value longer than this is cut (the whole value stays in its title). */
const VALUE_MAX = 256;

const ROLE_ORDER: readonly ScopeRole[] = ['source', 'user', 'host', 'destination', 'rule'];

const ROLE_TYPE: Readonly<Record<ScopeRole, string>> = {
  source: 'ip',
  destination: 'ip',
  user: 'user',
  host: 'host',
  rule: '',
};

const ROLE_WORDS: Readonly<Record<ScopeRole, string>> = {
  source: 'Source IP',
  destination: 'Destination',
  user: 'User',
  host: 'Host',
  rule: 'Rule',
};

/** The paths a raw record names its destination address by, in order (ECS first). */
const DESTINATION_PATHS: readonly string[][] = [
  ['destination', 'ip'],
  ['destination.ip'],
  ['dest_ip'],
  ['dst_ip'],
  ['destination_ip'],
  ['dst'],
];

/** A string value at a path of a raw record, or empty. */
function pathValue(raw: Record<string, unknown> | undefined, path: string[]): string {
  let node: unknown = raw;
  for (const part of path) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return '';
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node.trim() : typeof node === 'number' ? String(node) : '';
}

function clip(value: string): string {
  return value.length > VALUE_MAX ? value.slice(0, VALUE_MAX) : value;
}

/** The destination a raw record names, or empty. */
export function destinationOf(row: CaseEventRow): string {
  const raw = row._raw && typeof row._raw === 'object' ? (row._raw as Record<string, unknown>) : undefined;
  for (const path of DESTINATION_PATHS) {
    const value = pathValue(raw, path);
    if (value) return clip(value);
  }
  return '';
}

function primaryOf(c: Case): { type: string; value: string } | null {
  const value = c.entity?.value ? String(c.entity.value).trim() : '';
  const type = String(c.entity?.type || c.entity_type || '').trim().toLowerCase();
  return value ? { type, value } : null;
}

/** Whether a (role, value) is the case's primary entity. */
function isPrimary(primary: { type: string; value: string } | null, role: ScopeRole, value: string): boolean {
  if (!primary || primary.value !== value) return false;
  if (primary.type === 'ip') return role === 'source' || role === 'destination';
  return primary.type === ROLE_TYPE[role] || !primary.type;
}

/** A label inside a sentence: its first letter lower case, an acronym ("IP") kept. */
function inSentence(label: string): string {
  const [first, ...rest] = label.split(' ');
  const word = first === first.toUpperCase() ? first : first.toLowerCase();
  return [word, ...rest].join(' ');
}

function roleWords(role: ScopeRole, primary: boolean): string {
  return primary ? `Primary · ${inSentence(ROLE_WORDS[role])}` : ROLE_WORDS[role];
}

/**
 * The Scope reading. From the events read when it is ready (counts per value and role),
 * else from the case's own record (the primary entity, the rule values recorded at
 * scoring) with the reason the events are not drawn.
 */
export function scopeReading(c: Case, read: EventsReadState | null | undefined): ScopeReading {
  const primary = primaryOf(c);
  if (read?.status === 'ready' && read.rows.length) {
    const counts = new Map<string, { role: ScopeRole; value: string; count: number }>();
    const add = (role: ScopeRole, raw: unknown) => {
      const value = clip(typeof raw === 'string' ? raw.trim() : typeof raw === 'number' ? String(raw) : '');
      if (!value) return;
      const key = `${role}\u0000${value}`;
      const entry = counts.get(key);
      if (entry) entry.count += 1;
      else counts.set(key, { role, value, count: 1 });
    };
    for (const row of read.rows) {
      add('source', row.source_ip);
      add('user', row.user);
      add('host', row.host);
      add('destination', destinationOf(row));
    }
    const all: ScopeRow[] = [...counts.values()].map(({ role, value, count }) => {
      const main = isPrimary(primary, role, value);
      const type = ROLE_TYPE[role];
      return {
        key: `${role}:${value}`,
        role,
        type,
        value,
        primary: main,
        count,
        scope: entityScope(type, value),
        roleWords: roleWords(role, main),
      };
    });
    all.sort(
      (a, b) =>
        Number(b.primary) - Number(a.primary) ||
        (b.count ?? 0) - (a.count ?? 0) ||
        ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) ||
        a.value.localeCompare(b.value),
    );
    // The primary entity is always a row, even when no event names it in the read.
    if (primary && !all.some((r) => r.primary)) {
      const role: ScopeRole = primary.type === 'user' ? 'user' : primary.type === 'host' ? 'host' : 'source';
      all.unshift({
        key: `primary:${primary.value}`,
        role,
        type: primary.type,
        value: primary.value,
        primary: true,
        count: null,
        scope: entityScope(primary.type, primary.value),
        roleWords: `Primary · ${primary.type ? inSentence(entityTypeLabel(primary.type)) : 'entity'}`,
      });
    }
    const rows = all.slice(0, SCOPE_MAX);
    return {
      rows,
      more: Math.max(0, all.length - rows.length),
      max: Math.max(0, ...rows.map((r) => r.count ?? 0)),
      total: read.rows.length,
      counted: true,
      note: '',
    };
  }
  const rows: ScopeRow[] = [];
  const count = caseEventCount(c) || recordedRiskInputs(c.risk_breakdown)?.event_count || null;
  if (primary) {
    const role: ScopeRole = primary.type === 'user' ? 'user' : primary.type === 'host' ? 'host' : 'source';
    rows.push({
      key: `primary:${primary.value}`,
      role,
      type: primary.type,
      value: primary.value,
      primary: true,
      count,
      scope: entityScope(primary.type, primary.value),
      roleWords: `Primary · ${primary.type ? inSentence(entityTypeLabel(primary.type)) : 'entity'}`,
    });
  }
  for (const rule of recordedRiskInputs(c.risk_breakdown)?.rule_values ?? []) {
    const value = clip(String(rule ?? '').trim());
    if (!value || rows.length >= SCOPE_MAX) continue;
    rows.push({ key: `rule:${value}`, role: 'rule', type: '', value, primary: false, count: null, scope: null, roleWords: 'Rule' });
  }
  return {
    rows,
    more: 0,
    max: count ?? 0,
    total: count ?? 0,
    counted: false,
    note: eventsNote(read),
  };
}

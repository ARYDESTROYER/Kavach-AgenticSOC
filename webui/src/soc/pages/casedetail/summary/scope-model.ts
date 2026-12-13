/**
 * The Scope module's pure reading (Round 18, the visual case Summary): who and what the
 * case touches, with how many of its events name each value.
 *
 * With the lazy events read (a viewer who may read sources), who touched what: a small
 * flow from the events' sources (source IPs, else users) to their targets (destinations,
 * else hosts), counted per pair (the XSIAM and Falcon pattern), then the other values the
 * events name, counted, the primary entity first. When every value is in every event the
 * counts say it once ("in all 9 events") and no bar is drawn; bars show only when counts
 * differ. Without the read, the primary entity and the rule values recorded at scoring,
 * and one muted line saying why (critique 6.2: never one lonely row without a reason).
 *
 * The primary IP carries its reputation as recorded at scoring (`reputation_input` from
 * enrichment), never a fresh lookup.
 *
 * Every value is UNTRUSTED source data, returned as plain strings for the caller to render
 * as text nodes or inside an InlineCode fence (#9). Read only (#3).
 */
import { recordedRiskInputs } from '@/lib/explain/risk';
import { caseMemberCount, caseMembersRetained, memberRetentionText } from '@/lib/case-members';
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

/** A node of the who-to-what flow (a value the events name, counted). */
export interface ScopeFlowNode {
  key: string;
  role: ScopeRole;
  /** The entity-type token for Ask AI (`ip`, `user`, `host`). */
  type: string;
  value: string;
  primary: boolean;
  count: number;
  scope: EntityScope | null;
  /** "Source IP", "Destination", "User", "Host" (with "Primary · " for the primary). */
  roleWords: string;
}

/** One pair of the flow: how many events go from a source to a target. */
export interface ScopeFlowEdge {
  from: string;
  to: string;
  count: number;
}

/** Who touched what: sources on one side, targets on the other, the pairs between them. */
export interface ScopeFlow {
  from: ScopeFlowNode[];
  to: ScopeFlowNode[];
  edges: ScopeFlowEdge[];
  /** Pairs past {@link FLOW_MAX} nodes a side (on Evidence's Entities). */
  more: number;
  /** The flow's accessible name: the whole reading. */
  name: string;
}

/** The primary IP's reputation as recorded at scoring. */
export interface ScopeReputation {
  value: number;
  tier: 'malicious' | 'suspicious' | 'low' | 'clean';
  /** "Malicious, at scoring". */
  words: string;
  name: string;
}

export interface ScopeReading {
  /** Who touched what, from the events read; null without it or without a pair. */
  flow: ScopeFlow | null;
  /** The primary IP's recorded reputation, or null. */
  reputation: ScopeReputation | null;
  /** Every counted value is in every event: the counts are said once, no bars. */
  uniform: boolean;
  /** The values not drawn in the flow. */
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
/** At most this many nodes a side in the flow. */
export const FLOW_MAX = 3;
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

/** A value longer than this is cut in a Copy button's name (the button copies all of it). */
const COPY_NAME_MAX = 80;

/**
 * A Copy button's accessible name: the role (a row's role words) and the value it copies ("Copy source IP
 * 10.20.30.136", "Copy host vpn01"), so two values of one role never share a name (WCAG
 * 2.4.6) and no separator glyph is read aloud. The value is UNTRUSTED data the caller puts
 * in an attribute, which React escapes (#9).
 */
export function copyLabel(roleWordsText: string, value: string): string {
  const shown = value.length > COPY_NAME_MAX ? `${value.slice(0, COPY_NAME_MAX)}...` : value;
  // "Primary · source IP" names the role "source IP"; the primary mark is on the row.
  const role = inSentence(roleWordsText.replace(/^Primary · /, '').trim() || 'value');
  return `Copy ${role} ${shown}`;
}

/** The tier of a recorded 0 to 100 reputation (100 is the worst). */
function reputationTier(value: number): ScopeReputation['tier'] {
  if (value >= 75) return 'malicious';
  if (value >= 40) return 'suspicious';
  if (value > 0) return 'low';
  return 'clean';
}

const TIER_WORDS: Readonly<Record<ScopeReputation['tier'], string>> = {
  malicious: 'Malicious',
  suspicious: 'Suspicious',
  low: 'Low risk',
  clean: 'No bad reputation',
};

/**
 * The primary IP's reputation as recorded at scoring: only when the entity is an IP and
 * the score looked it up (`reputation_source` `enrichment`). Never a fresh lookup.
 */
export function scopeReputation(c: Case): ScopeReputation | null {
  const primary = primaryOf(c);
  if (!primary || primary.type !== 'ip') return null;
  const inputs = recordedRiskInputs(c.risk_breakdown);
  if (!inputs || inputs.reputation_source !== 'enrichment') return null;
  const value = Math.max(0, Math.min(100, Math.round(inputs.reputation_input)));
  const tier = reputationTier(value);
  const words = `${TIER_WORDS[tier]}, at scoring`;
  return { value, tier, words, name: `Reputation of ${primary.value}: ${value} out of 100, ${TIER_WORDS[tier].toLowerCase()}, recorded at scoring.` };
}

/**
 * The flow's source and target of one event: a source IP else a user, a destination else a
 * host. A case about a user starts its flow at the user, and a case about a host ends it at
 * the host, so the primary entity is a node of the flow.
 */
function flowEnds(
  row: CaseEventRow,
  primaryType: string,
): { from: { role: ScopeRole; value: string } | null; to: { role: ScopeRole; value: string } | null } {
  const text = (v: unknown) => clip(typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
  const ip = text(row.source_ip);
  const user = text(row.user);
  const dest = destinationOf(row);
  const host = text(row.host);
  const fromUser = primaryType === 'user' ? Boolean(user) : !ip;
  const toHost = primaryType === 'host' ? Boolean(host) : !dest;
  return {
    from: fromUser ? (user ? { role: 'user', value: user } : null) : ip ? { role: 'source', value: ip } : null,
    to: toHost ? (host ? { role: 'host', value: host } : null) : dest ? { role: 'destination', value: dest } : null,
  };
}

/**
 * A flow node in words: its value, then its role, where it sits and the primary IP's
 * recorded reputation ("vpn01 (host, internal)", "192.0.2.176 (primary source IP,
 * external, reputation malicious at scoring)").
 */
function nodeWords(n: ScopeFlowNode | undefined, reputation: ScopeReputation | null): string {
  if (!n) return '';
  const role = n.roleWords.replace(/^Primary · /, 'primary ');
  const facts = [inSentence(role), n.scope ? n.scope.toLowerCase() : ''];
  if (n.primary && reputation) facts.push(`reputation ${reputation.words.toLowerCase().replace(',', '')}`);
  return `${n.value} (${facts.filter(Boolean).join(', ')})`;
}

/** Who touched what over the events read, or null when no event names both ends. */
function scopeFlow(
  rows: readonly CaseEventRow[],
  primary: { type: string; value: string } | null,
  reputation: ScopeReputation | null = null,
): ScopeFlow | null {
  const nodes = new Map<string, ScopeFlowNode>();
  const edges = new Map<string, ScopeFlowEdge>();
  const node = (role: ScopeRole, value: string): ScopeFlowNode => {
    const key = `${role}:${value}`;
    let n = nodes.get(key);
    if (!n) {
      const main = isPrimary(primary, role, value);
      const type = ROLE_TYPE[role];
      n = { key, role, type, value, primary: main, count: 0, scope: entityScope(type, value), roleWords: roleWords(role, main) };
      nodes.set(key, n);
    }
    n.count += 1;
    return n;
  };
  for (const row of rows) {
    const { from, to } = flowEnds(row, primary?.type ?? '');
    if (!from || !to || from.value === to.value) continue;
    const a = node(from.role, from.value);
    const b = node(to.role, to.value);
    const key = `${a.key}\u0000${b.key}`;
    const edge = edges.get(key);
    if (edge) edge.count += 1;
    else edges.set(key, { from: a.key, to: b.key, count: 1 });
  }
  if (!edges.size) return null;
  const order = (x: ScopeFlowNode, y: ScopeFlowNode) => Number(y.primary) - Number(x.primary) || y.count - x.count || x.value.localeCompare(y.value);
  const allFrom = [...nodes.values()].filter((n) => n.role === 'source' || n.role === 'user').filter((n) => [...edges.values()].some((e) => e.from === n.key)).sort(order);
  const allTo = [...nodes.values()].filter((n) => [...edges.values()].some((e) => e.to === n.key)).sort(order);
  const from = allFrom.slice(0, FLOW_MAX);
  const to = allTo.slice(0, FLOW_MAX);
  const shown = new Set([...from, ...to].map((n) => n.key));
  const kept = [...edges.values()].filter((e) => shown.has(e.from) && shown.has(e.to)).sort((x, y) => y.count - x.count);
  const more = edges.size - kept.length;
  // The whole reading, the role, the scope (internal or external) and the primary IP's
  // recorded reputation included, so nothing the nodes show is lost to a screen reader.
  const label = (key: string) => nodeWords(nodes.get(key), reputation);
  const name = `Who touched what, over the events read: ${kept
    .map((e) => `${label(e.from)} to ${label(e.to)}, ${e.count.toLocaleString('en-US')} event${e.count === 1 ? '' : 's'}`)
    .join('; ')}${more ? `; ${more.toLocaleString('en-US')} more pair${more === 1 ? '' : 's'} on Entities` : ''}.`;
  return { from, to, edges: kept, more, name };
}

/**
 * Round 19 (EVR, SPEC 5.3): how many member references a busy case keeps against every
 * event it attached, when it dropped some ("The case keeps its newest 1,000 of 100,000
 * events."), else null. `push`: the case's source is a push source, which keeps only its
 * newest events in memory.
 */
export interface ScopeRetention {
  retained: number;
  total: number;
  text: string;
  push: boolean;
}

export function scopeRetention(c: Case, read: EventsReadState | null | undefined): ScopeRetention | null {
  const retained = caseMembersRetained(c);
  const total = caseMemberCount(c);
  const text = memberRetentionText(retained, total);
  if (!text) return null;
  const push = read?.status === 'unavailable' && read.reason === 'push_source_not_retrievable';
  return { retained, total, text, push };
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
    const reputation = scopeReputation(c);
    const flow = scopeFlow(read.rows, primary, reputation);
    const inFlow = new Set(flow ? [...flow.from, ...flow.to].map((n) => n.key) : []);
    const rest = all.filter((r) => !inFlow.has(r.key));
    const rows = rest.slice(0, SCOPE_MAX);
    const total = read.rows.length;
    const counted = [...all.filter((r) => r.count !== null).map((r) => r.count as number), ...(flow ? [...flow.from, ...flow.to].map((n) => n.count) : [])];
    return {
      flow,
      reputation,
      uniform: counted.length > 0 && counted.every((n) => n === total),
      rows,
      more: Math.max(0, rest.length - rows.length),
      max: Math.max(0, ...rows.map((r) => r.count ?? 0)),
      total,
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
    flow: null,
    reputation: scopeReputation(c),
    uniform: false,
    rows,
    more: 0,
    max: count ?? 0,
    total: count ?? 0,
    counted: false,
    note: eventsNote(read),
  };
}

/**
 * Round 19 (EVT SPEC 5.10): the explorer's URL state. The `logs` hash keys are `q` (the
 * query as typed), `from` and `to` (relative, calendar or absolute forms, kept as typed so a
 * link reads the same to whoever opens it), `view` (the columns and sort of a copied link,
 * applied for that visit without saving them) and `ev` (the open event). Every run pushes
 * one history entry, so Back undoes a refinement. The Round 14 and 18 keys are rewritten
 * once into `q` (`legacy-link.ts`). Everything is re-validated here: the page is reachable
 * through a typed-in hash. Pure.
 */
import type { LogEventRef } from '@/lib/api-log-event';
import type { NavOpts } from '@/lib/types';
import { parseDateMath } from '@/soc/components/TimeRangePicker';
import type { ViewerZone } from '@/lib/time';

import { FIXED_EVENT_COLUMNS, MAX_FIELD_COLUMNS, isFieldColumn, type EventColumnId } from '../event-columns';
import { MAX_WINDOW_DAYS, hasLegacyKeys, legacyQuery, parseLogsDeepLink } from './legacy-link';

/** A bound: `now`, `now-<n><unit>` with an optional rounding (`now/d`, `now-1w/w`), or ISO-8601. */
export const TIME_BOUND_RE = /^(now(-\d{1,5}[smhdwM])?(\/[smhdwM])?|\d{4}-\d\d-\d\d[\dTt:.Zz+-]{0,24})$/;
/** The query as typed: at most 2,000 characters, no control or separator character. */
const QUERY_RE = /^[^\p{C}\u2028\u2029]{0,2000}$/u;
const FIELD_PATH_RE = /^[A-Za-z0-9_@][A-Za-z0-9_@.-]{0,199}$/;
const MAX_WINDOW_MS = MAX_WINDOW_DAYS * 86_400_000;

export type ExplorerSort = 'desc' | 'asc';

export interface ExplorerView {
  columns: EventColumnId[];
  sort: ExplorerSort;
}

export interface ExplorerUrlState {
  q: string;
  from: string;
  to: string;
  view: ExplorerView | null;
  ev: LogEventRef | null;
  /** The legacy keys, rewritten: the opts to replace the hash with, and what happened. */
  rewrite: { opts: NavOpts; dropped: boolean } | null;
  /** The link asked for more than 90 days: the start it asked for (the window is narrowed). */
  requestedFrom: string | null;
}

/** `cols=a,b,c;sort=asc`, or null when any part is not one the explorer knows. */
export function parseView(text: string | undefined | null): ExplorerView | null {
  if (!text) return null;
  let columns: EventColumnId[] | null = null;
  let sort: ExplorerSort = 'desc';
  for (const part of text.split(';')) {
    const [key, value = ''] = part.split('=', 2);
    if (key === 'cols') {
      const ids = value.split(',').filter(Boolean);
      const out: EventColumnId[] = [];
      for (const id of ids) {
        if ((FIXED_EVENT_COLUMNS as readonly string[]).includes(id)) out.push(id as EventColumnId);
        else if (isFieldColumn(id) && FIELD_PATH_RE.test(id.slice(6)) && !id.includes('..')) out.push(id as EventColumnId);
        else return null;
      }
      if (!out.length || out.filter(isFieldColumn).length > MAX_FIELD_COLUMNS) return null;
      columns = [...new Set(out)];
    } else if (key === 'sort') {
      if (value !== 'asc' && value !== 'desc') return null;
      sort = value;
    } else {
      return null;
    }
  }
  return columns ? { columns, sort } : null;
}

/** The `view` key of a copied link. */
export function viewText(view: ExplorerView): string {
  return `cols=${view.columns.join(',')};sort=${view.sort}`.slice(0, 512);
}

/** `{source_id}|{index}|{id}` split at the first two bars, or null. */
export function parseEv(text: string | undefined | null): LogEventRef | null {
  if (!text) return null;
  const first = text.indexOf('|');
  const second = first < 0 ? -1 : text.indexOf('|', first + 1);
  if (first <= 0 || second < 0) return null;
  const source_id = text.slice(0, first);
  const index = text.slice(first + 1, second);
  const id = text.slice(second + 1);
  if (!/^[\w.:-]{1,128}$/.test(source_id) || !id || id.length > 512 || index.length > 255) return null;
  return { source_id, id, index: index || null };
}

/** Whether a bound is in the grammar and resolves. */
export function validBound(value: string | undefined | null, now: number, zone: ViewerZone): value is string {
  return typeof value === 'string' && TIME_BOUND_RE.test(value) && parseDateMath(value, now, zone) !== null;
}

/**
 * The explorer's state from the route's opts. A bad `from` or `to` falls back to the
 * defaults; a window longer than 90 days reads its last 90 days (and says so).
 */
export function readExplorerUrl(
  opts: NavOpts | null | undefined,
  defaults: { from: string; to: string },
  now: number,
  zone: ViewerZone,
): ExplorerUrlState {
  const o = opts ?? {};
  let q = typeof o.q === 'string' && QUERY_RE.test(o.q) ? o.q : '';
  let from = validBound(o.from, now, zone) ? o.from : defaults.from;
  let to = validBound(o.to, now, zone) ? o.to : defaults.to;
  let rewrite: ExplorerUrlState['rewrite'] = null;
  let requestedFrom: string | null = null;
  if (hasLegacyKeys(o)) {
    const link = parseLogsDeepLink(o, now);
    if (link) {
      const legacy = legacyQuery(link);
      q = q ? `${q}${legacy.q ? ` AND ${legacy.q}` : ''}` : legacy.q;
      if (link.from) from = link.from;
      if (link.to) to = link.to;
      requestedFrom = link.requestedFrom ?? null;
      rewrite = {
        opts: { ...(q ? { q } : {}), ...(link.requestedFrom ? { from: link.requestedFrom } : from ? { from } : {}), ...(to ? { to } : {}) },
        dropped: legacy.dropped,
      };
    } else {
      rewrite = { opts: { ...(q ? { q } : {}), from, to }, dropped: true };
    }
  }
  // A window longer than Logs reads: its last 90 days.
  const start = parseDateMath(from, now, zone);
  const end = parseDateMath(to, now, zone);
  if (start === null || end === null || start >= end) {
    from = defaults.from;
    to = defaults.to;
  } else if (end - start > MAX_WINDOW_MS && !requestedFrom) {
    requestedFrom = from;
    from = to === 'now' ? `now-${MAX_WINDOW_DAYS}d` : new Date(end - MAX_WINDOW_MS).toISOString();
  }
  return { q, from, to, view: parseView(o.view), ev: parseEv(o.ev), rewrite, requestedFrom };
}

/** The opts a run writes (the query as typed and the window as picked). */
export function explorerOpts(state: { q: string; from: string; to: string }, extra: NavOpts = {}): NavOpts {
  return {
    ...(state.q ? { q: state.q } : {}),
    from: state.from,
    to: state.to,
    ...extra,
  };
}

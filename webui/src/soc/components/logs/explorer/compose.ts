/**
 * Round 19 (EVT SPEC 5.2a): composing a clicked filter into the query. Filter for, Filter
 * out, "Show events that have this field" and the entity band's Remove work on the query's
 * top-level AND terms as the server parsed them (`LogQueryParse.conjuncts`, `top_or`), so a
 * click never changes what the rest of the query means:
 *
 * - an empty query becomes the condition;
 * - the same field and value with the same polarity is already there: nothing changes;
 * - the same field and value with the opposite polarity: that term is replaced (Filter for
 *   replaces `NOT f:"v"`, Filter out replaces `f:"v"`);
 * - otherwise `base AND cond`, or `(base) AND cond` when the top level is an OR (or reads
 *   like one: a lowercase `or` the server warned about).
 *
 * The condition text comes only from `@/lib/query-text` (#9). Spans are UTF-16 code units,
 * which is how JavaScript indexes strings. Pure.
 */
import { conditionText, type ConditionMode } from '@/lib/query-text';
import type { LogQueryConjunct, LogQueryParse } from '@/lib/types-logs';

export type ComposeResult =
  | { kind: 'changed'; text: string }
  /** The filter is already in the query. */
  | { kind: 'unchanged' }
  /** The value cannot be searched for. */
  | { kind: 'refused' };

/** The top-level AND terms in order (an OR at the top has none). */
function conjunctsOf(parse: LogQueryParse | null): LogQueryConjunct[] {
  return [...(parse?.conjuncts ?? [])].sort((a, b) => a.start - b.start);
}

/** Add `field:"value"` (or `NOT field:"value"`) to `base`, as the rules above say. */
export function addCondition(
  base: string,
  parse: LogQueryParse | null,
  field: string,
  value: string,
  mode: ConditionMode,
): ComposeResult {
  const cond = conditionText(field, value, mode);
  if (!cond) return { kind: 'refused' };
  return addText(base, parse, cond, { field, value, negated: mode === 'out' });
}

/** Add a condition already written as text (`f:*`), with its field and value if any. */
export function addText(
  base: string,
  parse: LogQueryParse | null,
  cond: string,
  match: { field?: string; value?: string; negated?: boolean } = {},
): ComposeResult {
  const trimmed = base.trim();
  if (!trimmed) return { kind: 'changed', text: cond };
  if (match.field !== undefined && match.value !== undefined && parse && parse.q === base && !parse.top_or) {
    const twin = conjunctsOf(parse).find((c) => c.field === match.field && c.value === match.value);
    if (twin) {
      if (Boolean(twin.negated) === Boolean(match.negated)) return { kind: 'unchanged' };
      return { kind: 'changed', text: `${base.slice(0, twin.start)}${cond}${base.slice(twin.end)}`.trim() };
    }
  }
  const topOr = parse && parse.q === base ? Boolean(parse.top_or) : /\b(OR|or)\b/.test(trimmed);
  return { kind: 'changed', text: topOr ? `(${trimmed}) AND ${cond}` : `${trimmed} AND ${cond}` };
}

/**
 * Remove the top-level term at `index` and the operator joining it to its neighbour (the
 * `AND` before it; for the first term the `AND` after it; adjacency has none). Nothing
 * left is the empty query.
 */
export function removeConjunct(base: string, parse: LogQueryParse | null, index: number): string {
  const terms = conjunctsOf(parse);
  const term = terms[index];
  if (!term || !parse || parse.q !== base) return base;
  let before = base.slice(0, term.start).replace(/\s+$/, '');
  let after = base.slice(term.end).replace(/^\s+/, '');
  if (index > 0) {
    if (/(^|\s)AND$/.test(before)) before = before.slice(0, -3).replace(/\s+$/, '');
  } else if (/^AND(\s|$)/.test(after)) {
    after = after.slice(3).replace(/^\s+/, '');
  }
  return `${before} ${after}`.replace(/\s{2,}/g, ' ').trim();
}

/** The index of the term whose span is exactly [start, end), or -1. */
export function conjunctAt(parse: LogQueryParse | null, start: number, end: number): number {
  return conjunctsOf(parse).findIndex((c) => c.start <= start && c.end >= end);
}

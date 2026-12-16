/**
 * A record's kind as the chat page reads it (Round 20 CHATUI D18, D32, D33; SPEC 4.3).
 *
 * LOGS owns the data and the words; CHATUI only renders them. Until LOGS part 2 lands
 * `webui/src/lib/record-kind.ts` (`recordKindWord`, the plural `recordKindFilterWord`,
 * `RECORD_KIND_DIMENSION`), this module is the ONE place the chat reads them from, as an
 * ADAPTER over LOGS's contract:
 *
 *  - the cell words are what LOGS's code writes into the Kind column
 *    (`engine.record_kind.kind_label`: "Alert", "Event", "Undeclared"), pinned by the
 *    backend golden test `test_chat_record_kind_golden.py`, whose fixture the Vitest tests
 *    read (so a word LOGS changes fails here, never silently);
 *  - the plural filter words and the dimension are the shapes LOGS's SPEC and the round's
 *    decisions fix (DECISIONS cross-package requests 2, 4 and 6: "Alerts", "Events",
 *    "Undeclared", "All kinds"; the dimension "Record kind").
 *
 * When `record-kind.ts` exists, the integrator re-exports its names here (or switches the
 * importers to it) and drops the `record_kind` dimension fallback, which only matches the
 * categories artifact LOGS part 1 still sends without a `_GROUP_DIMENSIONS` entry.
 */

import type { RecordKind } from '@/lib/types';

// The kind type is LOGS's (`@/lib/types`, synced from `models.py`), never a second copy.
export type { RecordKind };

/** The kinds in LOGS's order. */
export const RECORD_KINDS: readonly RecordKind[] = ['alert', 'event', 'undeclared'];

/** The column key of the Kind cell (LOGS `event_columns`). */
export const RECORD_KIND_COLUMN = 'record_kind';

/** The categories dimension of a count by kind (DECISIONS request 6). */
export const RECORD_KIND_DIMENSION = 'Record kind';

const WORD: Record<RecordKind, string> = { alert: 'Alert', event: 'Event', undeclared: 'Undeclared' };
const FILTER_WORD: Record<RecordKind, string> = { alert: 'Alerts', event: 'Events', undeclared: 'Undeclared' };

/** The kind view's first option (D32). */
export const ALL_KINDS_WORD = 'All kinds';

/** "Alert", "Event", "Undeclared": the cell word (LOGS's `kind_label`). */
export function recordKindWord(kind: RecordKind): string {
  return WORD[kind];
}

/** "Alerts", "Events", "Undeclared": the filter word (run log token, kind view option). */
export function recordKindFilterWord(kind: RecordKind): string {
  return FILTER_WORD[kind];
}

/** The kind a value names: a stored value ("alert") or a cell word ("Alert"), else null. */
export function recordKindOf(value: unknown): RecordKind | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  for (const kind of RECORD_KINDS) {
    if (text === kind || text === WORD[kind]) return kind;
  }
  return null;
}

/** The kind a Kind CELL holds: only LOGS's exact word (any other text renders as text). */
export function recordKindOfCell(value: unknown): RecordKind | null {
  if (typeof value !== 'string') return null;
  for (const kind of RECORD_KINDS) if (value === WORD[kind]) return kind;
  return null;
}

/**
 * A categories block counting records by kind (D33): LOGS's dimension (or, until LOGS
 * part 2 names it, the group key LOGS part 1 falls back to).
 */
export function isRecordKindDimension(dimension: unknown): boolean {
  return dimension === RECORD_KIND_DIMENSION || dimension === RECORD_KIND_COLUMN;
}

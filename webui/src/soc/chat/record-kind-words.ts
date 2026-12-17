/**
 * A record's kind as the chat page reads it (Round 20 CHATUI D18, D32, D33; SPEC 4.3).
 *
 * LOGS owns the data, the words and the type: every kind word, the plural filter words,
 * `RECORD_KINDS`, `RECORD_KIND_DIMENSION` and `ALL_KINDS_WORD` come from `@/lib/record-kind`
 * (the one home of them across the Console), and the glyph from
 * `@/soc/components/logs/RecordKindGlyph`. The chat imports them from there directly; this
 * module keeps only what is the chat's own reading of an answer block:
 *
 *  - the column key of the Kind cell in a chat table (LOGS `event_columns`);
 *  - `recordKindOfCell`, which reads a cell as a kind only when it holds LOGS's exact word
 *    (`recordKindWord`: "Alert", "Event", "Undeclared"), so any other text renders as text;
 *  - `isRecordKindDimension`, a categories block counting records by kind (LOGS's dimension).
 *
 * The cell words are pinned by the backend golden test `test_chat_record_kind_golden.py`,
 * whose fixture the Vitest tests read, so a word LOGS changes fails here, never silently.
 */

import { RECORD_KINDS, RECORD_KIND_DIMENSION, recordKindWord, type RecordKind } from '@/lib/record-kind';

/** The column key of the Kind cell (LOGS `event_columns`). */
export const RECORD_KIND_COLUMN = 'record_kind';

/** The kind a Kind CELL (or a Records by kind label) holds: only LOGS's exact word, else null. */
export function recordKindOfCell(value: unknown): RecordKind | null {
  if (typeof value !== 'string') return null;
  for (const kind of RECORD_KINDS) if (value === recordKindWord(kind)) return kind;
  return null;
}

/** A categories block counting records by kind (D33): LOGS's dimension, "Record kind". */
export function isRecordKindDimension(dimension: unknown): boolean {
  return dimension === RECORD_KIND_DIMENSION;
}

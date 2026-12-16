/**
 * Round 20 (LOGS SPEC 6.3, R20-D4): the ONE place for the words of a record's kind.
 *
 * A log record is an `alert` or an `event` when its feed declares that role, and
 * `undeclared` when its feed (or source) declares none: an undeclared record is never
 * called an alert or an event. The backend stamps `record_kind` on every row it reads
 * (`engine/record_kind.record_kind_of`); an older row without it falls back to its `role`
 * (`alerts` reads Alert, anything else Event, the words the Console used before).
 *
 * The cell words are the backend's `kind_label` ("Alert", "Event", "Undeclared"), the
 * plural filter words name a kind filter ("Alerts", "Events", "Undeclared", "All kinds"),
 * and `RECORD_KIND_DIMENSION` is the categories dimension of a count by kind
 * (`agents/chat_tools/logs.py` `RECORD_KIND_DIMENSION`). CHATUI reads the same names
 * (its requests 6 and 7). The glyph of each kind is in
 * `@/soc/components/logs/RecordKindGlyph`. Every word here is code-built, never a log value.
 */
import type { RecordKind } from './types';

export type { RecordKind };

/** The kinds in their fixed order (alert, event, undeclared). */
export const RECORD_KINDS: readonly RecordKind[] = ['alert', 'event', 'undeclared'];

/** The categories dimension of a count by kind (the backend's `RECORD_KIND_DIMENSION`). */
export const RECORD_KIND_DIMENSION = 'Record kind';

/** The block title of a count by kind (`GROUP_TITLES["record_kind"]`). */
export const RECORD_KIND_BLOCK_TITLE = 'Records by kind';

/** The filter word of a read or question over every kind. */
export const ALL_KINDS_WORD = 'All kinds';

/** The icon names of the one glyph set (lucide), for fixtures and docs. */
export const RECORD_KIND_GLYPH_NAME: Readonly<Record<RecordKind, string>> = {
  alert: 'BellRing',
  event: 'Activity',
  undeclared: 'CircleDashed',
};

const WORD: Readonly<Record<RecordKind, 'Alert' | 'Event' | 'Undeclared'>> = {
  alert: 'Alert',
  event: 'Event',
  undeclared: 'Undeclared',
};

const FILTER_WORD: Readonly<Record<RecordKind, 'Alerts' | 'Events' | 'Undeclared'>> = {
  alert: 'Alerts',
  event: 'Events',
  undeclared: 'Undeclared',
};

/** Whether `value` is one of the three kinds. */
export function isRecordKind(value: unknown): value is RecordKind {
  return value === 'alert' || value === 'event' || value === 'undeclared';
}

/** "Alert", "Event" or "Undeclared": the Kind cell word. */
export function recordKindWord(kind: RecordKind): 'Alert' | 'Event' | 'Undeclared' {
  return WORD[kind];
}

/**
 * "Alerts", "Events", "Undeclared", or "All kinds" for no filter (`any`, null or absent):
 * the word of a kind filter (a read's filter, a run log token, a kind view option).
 */
export function recordKindFilterWord(kind: RecordKind | 'any' | null | undefined): string {
  return isRecordKind(kind) ? FILTER_WORD[kind] : ALL_KINDS_WORD;
}

/** The kind a value names: a stored value (`alert`) or a cell word (`Alert`), else null. */
export function recordKindOf(value: unknown): RecordKind | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  for (const kind of RECORD_KINDS) {
    if (text === kind || text === WORD[kind]) return kind;
  }
  return null;
}

/** What a row needs to tell its kind: `record_kind`, else the older `role`. */
export interface KindedRow {
  record_kind?: string | null;
  role?: string | null;
  feed_id?: string | null;
  feed_label?: string | null;
}

/**
 * A row's kind: `record_kind` when the backend sent one, else the role an older row
 * carries (`alerts` is an alert, anything else an event, as the Console read it before).
 */
export function rowRecordKind(row: KindedRow): RecordKind {
  if (isRecordKind(row.record_kind)) return row.record_kind;
  return row.role === 'alerts' ? 'alert' : 'event';
}

/** Whether a row is an alert (its kind, or its role on an older row). */
export function isAlertRow(row: KindedRow): boolean {
  return rowRecordKind(row) === 'alert';
}

/**
 * The event view's kind line (SPEC 6.3): "Alert, Detections feed", "Event, ECS event logs
 * feed", "Record, Firewall feed (the feed declares no role)", or without a feed "Alert",
 * "Event" or "Record (the source declares no role)". A row without `record_kind` keeps the
 * words of before ("Alert, Detections feed", "Event").
 */
export function recordKindLine(row: KindedRow): string {
  const feed = row.feed_id ? `${row.feed_label || row.feed_id} feed` : '';
  if (!isRecordKind(row.record_kind)) {
    const role = row.role === 'alerts' ? 'Alert' : 'Event';
    return feed ? `${role}, ${feed}` : role;
  }
  if (row.record_kind === 'undeclared') {
    return feed ? `Record, ${feed} (the feed declares no role)` : 'Record (the source declares no role)';
  }
  const word = WORD[row.record_kind];
  return feed ? `${word}, ${feed}` : word;
}

/**
 * The event view's heading by kind: "Alert", "Event", or "Record" for an undeclared record
 * (never called an alert or an event, R20-D4). A row without `record_kind` reads its role.
 */
export function recordKindHeading(row: KindedRow): 'Alert' | 'Event' | 'Record' {
  if (row.record_kind === 'undeclared') return 'Record';
  return rowRecordKind(row) === 'alert' ? 'Alert' : 'Event';
}

/**
 * A record from a source without feeds, by its kind: "Alert from a source without feeds.",
 * "Event from a source without feeds." (a push source or a Demo simulator declares its own
 * records' kind). A row without `record_kind` keeps the sentence of before.
 */
export function noFeedKindText(row: KindedRow): string {
  if (row.record_kind === 'alert') return 'Alert from a source without feeds.';
  if (row.record_kind === 'event') return 'Event from a source without feeds.';
  return 'This source has no feeds, so its records read as events.';
}

/** The sentence an undeclared record's kind explains itself with. */
export const UNDECLARED_KIND_TEXT =
  "Undeclared: this record's feed declares no role, so it is not known whether it is an alert or an event.";

/**
 * Counts by kind as words, in the fixed order, zeros left out: "3 alerts, 38 events",
 * "1 undeclared record". Empty when there is nothing to count.
 */
export function recordKindCountsText(counts: Record<string, number> | null | undefined): string {
  if (!counts) return '';
  const parts: string[] = [];
  for (const kind of RECORD_KINDS) {
    const n = counts[kind];
    if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) continue;
    const count = n.toLocaleString('en-US');
    if (kind === 'undeclared') parts.push(`${count} undeclared record${n === 1 ? '' : 's'}`);
    else parts.push(`${count} ${kind}${n === 1 ? '' : 's'}`);
  }
  return parts.join(', ');
}

/**
 * Round 19 (EVT SPEC 5.7): the one column registry of the event tables (Logs, source
 * Browse, case Evidence). Each column has an id, a header, a fixed width (the Message
 * column takes the rest, at least 220px) and a cell drawn as one truncated line, so a row
 * never changes height. Every value is untrusted source data (#9): text nodes only, a rule
 * through `RuleLink` (which renders its value as text).
 */
import * as React from 'react';

import { cn } from '@/lib/cn';
import { UNDECLARED_KIND_TEXT, isAlertRow, noFeedKindText, recordKindWord, rowRecordKind } from '@/lib/record-kind';
import type { LogExploreRow } from '@/lib/types-logs';

import { SourceMark } from '@/design-system/source-mark';
import { RuleLink, type RuleSheetWindow } from '@/soc/components/RuleLink';
import type { BoundTimeFormat } from '@/soc/appearance';

import { LogLevelBadge } from './LogLevelBadge';
import { RecordKindGlyph, RecordKindLabel } from './RecordKindGlyph';

/** The fixed columns; a requested field column is `field:<path>`. */
export type EventColumnId =
  | 'time'
  | 'source'
  | 'level'
  | 'rule'
  | 'host'
  | 'message'
  | 'role'
  | 'user'
  | 'source_ip'
  | 'dest_ip'
  | 'action'
  | 'outcome'
  | 'matched_as'
  | `field:${string}`;

/**
 * Logs' default columns: 104 + 132 + 112 + 152 + 112 + at least 220 = 832px. The time column
 * is 16px wider than the spec's 88 so its header names a whole-hour zone on one line
 * ("Time (UTC+11)"); a zone with minutes ("Time (UTC+5:30)") wraps its zone onto a second
 * header line, never cut. The level column is 16px wider than its 96 so "Critical" and the
 * alert bell fit whole.
 */
export const DEFAULT_EVENT_COLUMNS: readonly EventColumnId[] = ['time', 'source', 'level', 'rule', 'host', 'message'];
/** The fixed columns the Columns menu offers, in its order. */
export const FIXED_EVENT_COLUMNS: readonly EventColumnId[] = [
  'time',
  'source',
  'level',
  'rule',
  'host',
  'message',
  'role',
  'user',
  'source_ip',
  'dest_ip',
  'action',
  'outcome',
  'matched_as',
];
/** The most field columns a table takes. */
export const MAX_FIELD_COLUMNS = 30;
/** The narrowest the flexible Message column gets. */
export const MESSAGE_MIN_WIDTH = 220;

/** Whether `id` names a field column. */
export function isFieldColumn(id: string): id is `field:${string}` {
  return id.startsWith('field:') && id.length > 6;
}

/** The field path of a field column. */
export function fieldOfColumn(id: string): string {
  return id.slice(6);
}

/** What a cell needs besides its row. */
export interface EventCellContext {
  time: BoundTimeFormat;
  /** `{source_id: source_type}` for the source marks. */
  sourceTypes: Record<string, string>;
  /** `{source_id: display name}`, for rows that carry only the id (case events). */
  sourceNames?: Record<string, string>;
  /** The Kind column (id `role`) is shown, so the Level cell draws no second bell. */
  roleShown?: boolean;
  /** The severity ceiling of a row's source. */
  scaleMax: (row: LogExploreRow) => number;
  /** The rule sheet's window and where it is ("Logs"). */
  ruleWindow?: RuleSheetWindow;
  ruleOrigin?: string;
}

export interface EventColumnDef {
  id: EventColumnId;
  /** The plain label the Columns menu shows. */
  label: string;
  header: (ctx: EventCellContext) => string;
  /** Pixels; undefined for the flexible Message column. */
  width?: number;
  /** The cell's text, for its title and the row's announcement. */
  text: (row: LogExploreRow, ctx: EventCellContext) => string;
  cell: (row: LogExploreRow, ctx: EventCellContext) => React.ReactNode;
  /** Set in the identifier face with tabular figures. */
  mono?: boolean;
}

/**
 * The short name of a source: the part before a space then "(" or ":" (a description tail),
 * kept whole otherwise. Round 21 UIG2-D16: no cut by characters; a cell too narrow for the
 * name truncates it by width, with the whole name in its title.
 */
export function shortSourceName(name: string): string {
  const clean = name.trim();
  return clean.split(/\s[(:]/)[0] || clean;
}

function sourceLabel(row: LogExploreRow, ctx?: EventCellContext): string {
  return row.source_name || ctx?.sourceNames?.[row.source_id] || row.source_id;
}

/**
 * The rule a row shows: none when the value is the module that logged an event (the default
 * rule field `event.module` on an events row), since that is not a detection rule.
 */
export function shownRule(row: LogExploreRow): string {
  if (!row.rule || (row.rule_kind === 'module' && row.role !== 'alerts')) return '';
  return row.rule;
}

/**
 * The rule a row's link opens: the identity cases and the rule sheet count by when the row
 * shows the event's own rule name (`rule_id`, review DEMO-8), else the shown rule.
 */
export function linkedRule(row: LogExploreRow): string {
  const shown = shownRule(row);
  return shown && row.rule_id ? row.rule_id : shown;
}

/** The rule link's tooltip: the shown rule, and the identity when the link opens another value. */
export function ruleTitle(row: LogExploreRow): string {
  const shown = shownRule(row);
  const linked = linkedRule(row);
  return linked !== shown ? `${shown} (${linked})` : shown;
}

/**
 * The rule link's accessible name when it opens another value than it shows: the shown
 * name first, then the identity, so the name contains the visible text (WCAG 2.5.3);
 * undefined keeps the link's own "Open rule <value>".
 */
export function ruleLabel(row: LogExploreRow): string | undefined {
  const shown = shownRule(row);
  const linked = linkedRule(row);
  return linked !== shown ? `Open rule ${shown} (${linked})` : undefined;
}

/**
 * The Kind cell's tooltip: the undeclared sentence for a record whose feed declares no role
 * (Round 20, LOGS SPEC 6.3), else "From the Detections feed.", else, for a source without
 * feeds, its kind ("Alert from a source without feeds."): an alert is never said to read as
 * an event (R20-D4).
 */
export function roleTooltip(row: LogExploreRow): string {
  if (row.record_kind === 'undeclared') return UNDECLARED_KIND_TEXT;
  if (!row.feed_id) return noFeedKindText(row);
  return `From the ${row.feed_label || row.feed_id} feed.`;
}

const plain = (value: string | number | undefined | null): string =>
  value === undefined || value === null ? '' : String(value);

function TextCell({ value, mono = false }: { value: string; mono?: boolean }) {
  return (
    <span className={cn('block truncate', mono && 'font-mono text-xs tabular-nums')} title={value || undefined}>
      {value}
    </span>
  );
}

function destination(row: LogExploreRow): string {
  if (!row.dest_ip) return '';
  return row.dest_port !== undefined && row.dest_port !== '' ? `${row.dest_ip}:${row.dest_port}` : row.dest_ip;
}

const FIXED_DEFS: Record<Exclude<EventColumnId, `field:${string}`>, EventColumnDef> = {
  time: {
    id: 'time',
    label: 'Time',
    header: (ctx) => ctx.time.header('Time'),
    width: 104,
    mono: true,
    text: (row, ctx) => ctx.time.clock(row.ts_ms || row.ts, { seconds: true }),
    // The time cell holds the row's open button, drawn by the table itself.
    cell: (row, ctx) => ctx.time.clock(row.ts_ms || row.ts, { seconds: true }),
  },
  source: {
    id: 'source',
    label: 'Source',
    header: () => 'Source',
    width: 132,
    text: (row, ctx) => sourceLabel(row, ctx),
    cell: (row, ctx) => (
      <span className="flex min-w-0 items-center gap-1.5" title={sourceLabel(row, ctx)}>
        <SourceMark sourceType={ctx.sourceTypes[row.source_id] ?? ''} decorative className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate">{shortSourceName(sourceLabel(row, ctx))}</span>
      </span>
    ),
  },
  level: {
    id: 'level',
    label: 'Level',
    header: () => 'Level',
    width: 112,
    text: (row, ctx) => `${row.level ?? ''}${isAlertRow(row) && !ctx.roleShown ? ', alert' : ''}`,
    // An events row draws the badge alone (one element less in every row of a long table);
    // only an alert draws the bell (Round 20: from its kind, never for an undeclared record).
    cell: (row, ctx) =>
      isAlertRow(row) && !ctx.roleShown ? (
        <span className="flex min-w-0 items-center gap-1">
          <LogLevelBadge level={row.level} severity={row.severity} scaleMax={ctx.scaleMax(row)} />
          <span className="inline-flex shrink-0 text-foreground" title={roleTooltip(row)} data-testid="event-alert-glyph">
            <RecordKindGlyph kind="alert" />
            <span className="sr-only">, alert</span>
          </span>
        </span>
      ) : (
        <LogLevelBadge level={row.level} severity={row.severity} scaleMax={ctx.scaleMax(row)} />
      ),
  },
  rule: {
    id: 'rule',
    label: 'Rule',
    header: () => 'Rule',
    width: 152,
    text: (row) => shownRule(row),
    cell: (row, ctx) =>
      shownRule(row) ? (
        <RuleLink
          rule={linkedRule(row)}
          window={ctx.ruleWindow}
          sourceId={row.source_id}
          origin={ctx.ruleOrigin}
          title={ruleTitle(row)}
          label={ruleLabel(row)}
          className="block max-w-full truncate text-left"
        >
          {linkedRule(row) !== shownRule(row) ? shownRule(row) : undefined}
        </RuleLink>
      ) : null,
  },
  host: {
    id: 'host',
    label: 'Host',
    header: () => 'Host',
    width: 112,
    text: (row) => plain(row.host),
    cell: (row) => <TextCell value={plain(row.host)} />,
  },
  message: {
    id: 'message',
    label: 'Message',
    header: () => 'Message',
    text: (row) => plain(row.message),
    cell: (row) => <TextCell value={plain(row.message)} />,
  },
  // Round 20 (LOGS SPEC 6.3): the Kind column (its id stays `role`, so saved column lists
  // and links keep it): Alert, Event or Undeclared from `record_kind`, else from the role of
  // an older row, each with its glyph.
  role: {
    id: 'role',
    label: 'Kind',
    header: () => 'Kind',
    // "Undeclared" measures 55px in Inter at 12px: with its glyph, gap and padding, 100.
    width: 100,
    text: (row) => recordKindWord(rowRecordKind(row)),
    cell: (row) => <RecordKindLabel kind={rowRecordKind(row)} title={roleTooltip(row)} className="max-w-full" />,
  },
  user: {
    id: 'user',
    label: 'User',
    header: () => 'User',
    width: 120,
    text: (row) => plain(row.user),
    cell: (row) => <TextCell value={plain(row.user)} />,
  },
  source_ip: {
    id: 'source_ip',
    label: 'Source IP',
    header: () => 'Source IP',
    width: 128,
    mono: true,
    text: (row) => plain(row.source_ip),
    cell: (row) => <TextCell value={plain(row.source_ip)} mono />,
  },
  dest_ip: {
    id: 'dest_ip',
    label: 'Destination',
    header: () => 'Destination',
    width: 136,
    mono: true,
    text: (row) => destination(row),
    cell: (row) => <TextCell value={destination(row)} mono />,
  },
  action: {
    id: 'action',
    label: 'Action',
    header: () => 'Action',
    width: 120,
    text: (row) => plain(row.action),
    cell: (row) => <TextCell value={plain(row.action)} />,
  },
  outcome: {
    id: 'outcome',
    label: 'Outcome',
    header: () => 'Outcome',
    width: 96,
    text: (row) => plain(row.outcome),
    cell: (row) => <TextCell value={plain(row.outcome)} />,
  },
  matched_as: {
    id: 'matched_as',
    label: 'Matched as',
    header: () => 'Matched as',
    width: 120,
    text: (row) => (row.matched_as ?? []).join(', '),
    cell: (row) => <TextCell value={(row.matched_as ?? []).join(', ')} />,
  },
};

/** The definition of a column (a field column reads `fields[path]`). */
export function eventColumn(id: EventColumnId): EventColumnDef {
  if (isFieldColumn(id)) {
    const path = fieldOfColumn(id);
    return {
      id,
      label: path,
      header: () => path,
      width: 160,
      text: (row) => row.fields?.[path] ?? '',
      cell: (row) => <TextCell value={row.fields?.[path] ?? ''} />,
    };
  }
  return FIXED_DEFS[id as keyof typeof FIXED_DEFS] ?? FIXED_DEFS.message;
}

/** The Level column without its bell (the Kind column shows the alert instead): "Critical" fits whole. */
export const LEVEL_WIDTH_WITHOUT_BELL = 96;

/** A table's own widths for some columns (a pane that must fit them, such as a case's Evidence). */
export type EventColumnWidths = Readonly<Partial<Record<EventColumnId, number>>>;

/**
 * A column's width among `ids`: a table's own width first, then Level narrower where the
 * Kind column carries the bell, else the registry's.
 */
export function eventColumnWidth(id: EventColumnId, ids: readonly EventColumnId[], widths?: EventColumnWidths): number | undefined {
  const own = widths?.[id];
  if (typeof own === 'number' && own > 0) return own;
  if (id === 'level' && ids.includes('role')) return LEVEL_WIDTH_WITHOUT_BELL;
  return eventColumn(id).width;
}

/** The pixel width the given columns need (Message at its minimum). */
export function eventTableMinWidth(ids: readonly EventColumnId[], widths?: EventColumnWidths): number {
  return ids.reduce((sum, id) => sum + (eventColumnWidth(id, ids, widths) ?? MESSAGE_MIN_WIDTH), 0);
}

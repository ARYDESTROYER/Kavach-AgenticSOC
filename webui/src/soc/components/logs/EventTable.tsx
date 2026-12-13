/**
 * Round 19 (EVT SPEC 5.7, events.md 2.4): the ONE event table. Logs, a source's Browse and
 * a case's Evidence draw their rows here, so an event reads the same everywhere: the time
 * in the viewer's zone (the zone in the header), the source with its mark, the level in
 * the one row severity grammar with a bell for an alert, the rule, the host and the
 * message, plus any column the Columns menu adds (`event-columns.tsx`).
 *
 * The table grammar is `DataTable`'s (fixed layout, one truncated line per cell, sentence
 * case 12px headers, the viewer's Appearance density) drawn on the `ui/table` primitives,
 * because an event table also needs what `DataTable` has no prop for: a `data-testid` and
 * `aria-rowindex` on each row, day group rows, a marked active row and row keys. Rows have
 * a fixed height (38px, 30px compact), so loading, dimming or a swap never moves them.
 *
 * Keyboard: each row's time is its open button ("Open event at 21:12:35 from Splunk"); on
 * a row, `j` or Down and `k` or Up move, `Enter` or `o` opens, and the move is announced
 * ("Row 3 of 200: 21:12:35, Splunk, web_access"). Every value is untrusted source data
 * (#9): text nodes, never markup.
 */
import * as React from 'react';

import { cn } from '@/lib/cn';
import type { LogExploreRow } from '@/lib/types-logs';

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/table';
import { useTableDensity, useTimeFormat } from '@/soc/appearance';
import type { RuleSheetWindow } from '@/soc/components/RuleLink';

import {
  DEFAULT_EVENT_COLUMNS,
  MESSAGE_MIN_WIDTH,
  eventColumn,
  eventTableMinWidth,
  type EventCellContext,
  type EventColumnId,
} from './event-columns';
import { useSourceTypes } from './source-types';

export interface EventTableProps {
  rows: readonly LogExploreRow[];
  /** The visible columns in order (default Logs' six). */
  columns?: readonly EventColumnId[];
  /** The table's accessible name ("Events matching the query"). */
  caption: string;
  onOpenEvent?: (row: LogExploreRow, index: number) => void;
  /** The row the keyboard is on (controlled), and its change. */
  activeIndex?: number | null;
  onActiveIndexChange?: (index: number) => void;
  /** The row whose event is open in the sheet (marked and kept in view). */
  openIndex?: number | null;
  /** Each source's severity ceiling (default 100). */
  scaleMaxBySource?: Readonly<Record<string, number>>;
  /** Shown in one row under the header when there are no rows. */
  emptyText?: string;
  getRowKey?: (row: LogExploreRow, index: number) => string;
  /** A marker drawn before the message ("Cited by finding 2", "This event"). */
  marker?: (row: LogExploreRow, index: number) => React.ReactNode;
  /** Day group rows between days (on by default when the time column shows). */
  dayGroups?: boolean;
  /** The rule sheet's window and origin for the Rule column. */
  ruleWindow?: RuleSheetWindow;
  ruleOrigin?: string;
  /** A full-width row after row `afterIndex` (Live's gap row). */
  gap?: { afterIndex: number; content: React.ReactNode } | null;
  /** Keep the table's own box (default) or sit flush in a panel. */
  className?: string;
  /** A test id for the scroll box. */
  'data-testid'?: string;
}

/** The row's key: source, index and id, with the position as a tie-break. */
export function eventRowKey(row: LogExploreRow, index: number): string {
  return `${row.source_id}\u001f${row.index ?? ''}\u001f${row.id}\u001f${index}`;
}

const ROW_HEIGHT = { default: 'h-[2.375rem]', compact: 'h-[1.875rem]' } as const;

export function EventTable({
  rows,
  columns = DEFAULT_EVENT_COLUMNS,
  caption,
  onOpenEvent,
  activeIndex: activeProp,
  onActiveIndexChange,
  openIndex = null,
  scaleMaxBySource,
  emptyText = 'No events to show.',
  getRowKey = eventRowKey,
  marker,
  dayGroups = true,
  ruleWindow,
  ruleOrigin,
  gap = null,
  className,
  'data-testid': testId,
}: EventTableProps) {
  const time = useTimeFormat();
  const density = useTableDensity();
  const sourceTypes = useSourceTypes();
  const [ownActive, setOwnActive] = React.useState<number | null>(null);
  const active = activeProp !== undefined ? activeProp : ownActive;
  const setActive = React.useCallback(
    (index: number) => {
      setOwnActive(index);
      onActiveIndexChange?.(index);
    },
    [onActiveIndexChange],
  );
  const [announce, setAnnounce] = React.useState('');
  const bodyRef = React.useRef<HTMLTableSectionElement>(null);

  const ctx = React.useMemo<EventCellContext>(
    () => ({
      time,
      sourceTypes,
      scaleMax: (row) => scaleMaxBySource?.[row.source_id] ?? 100,
      ruleWindow,
      ruleOrigin,
    }),
    [time, sourceTypes, scaleMaxBySource, ruleWindow, ruleOrigin],
  );
  const defs = React.useMemo(() => columns.map(eventColumn), [columns]);
  const minWidth = eventTableMinWidth(columns);
  const showDays = dayGroups && columns.includes('time');

  const rowWords = React.useCallback(
    (row: LogExploreRow, index: number) => {
      const parts = [time.clock(row.ts_ms || row.ts, { seconds: true }), row.source_name || row.source_id, row.rule || row.message || ''];
      return `Row ${index + 1} of ${rows.length}: ${parts.filter(Boolean).join(', ')}`;
    },
    [rows.length, time],
  );

  const focusRow = React.useCallback(
    (index: number) => {
      const button = bodyRef.current?.querySelector<HTMLButtonElement>(`[data-event-open="${index}"]`);
      if (!button) return;
      button.focus();
      button.closest('tr')?.scrollIntoView?.({ block: 'nearest' });
      setActive(index);
      const row = rows[index];
      if (row) setAnnounce(rowWords(row, index));
    },
    [rowWords, rows, setActive],
  );

  // The open row stays in view while the sheet is open beside the list.
  React.useEffect(() => {
    if (openIndex === null || openIndex === undefined) return;
    const button = bodyRef.current?.querySelector<HTMLElement>(`[data-event-open="${openIndex}"]`);
    button?.closest('tr')?.scrollIntoView?.({ block: 'nearest' });
  }, [openIndex]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLTableSectionElement>) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
    const tr = target.closest<HTMLElement>('tr[data-row-index]');
    if (!tr) return;
    const index = Number(tr.dataset.rowIndex);
    if (!Number.isFinite(index)) return;
    const key = event.key;
    if (key === 'j' || key === 'ArrowDown') {
      event.preventDefault();
      if (index + 1 < rows.length) focusRow(index + 1);
    } else if (key === 'k' || key === 'ArrowUp') {
      event.preventDefault();
      if (index > 0) focusRow(index - 1);
    } else if ((key === 'o' || (key === 'Enter' && !target.closest('a'))) && onOpenEvent) {
      // Enter on another control in the row (a rule link) keeps that control's meaning.
      if (key === 'Enter' && target.tagName === 'BUTTON' && !target.hasAttribute('data-event-open')) return;
      event.preventDefault();
      const row = rows[index];
      if (row) onOpenEvent(row, index);
    }
  };

  const rowHeight = ROW_HEIGHT[density === 'compact' ? 'compact' : 'default'];
  let lastDay = '';

  return (
    <div
      className={cn('relative min-w-0 overflow-x-auto rounded-md border border-border/80 bg-card', className)}
      data-density={density}
      data-testid={testId}
    >
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announce}
      </p>
      <Table unwrapped layout="fixed" aria-label={caption} style={{ minWidth }}>
        <colgroup>
          {defs.map((def) => (
            <col key={def.id} style={def.width ? { width: def.width } : { minWidth: MESSAGE_MIN_WIDTH }} />
          ))}
        </colgroup>
        <TableHeader>
          <TableRow className="hover:bg-transparent" aria-rowindex={1}>
            {defs.map((def) => (
              <TableHead key={def.id} density="compact" scope="col" className={cn('whitespace-nowrap px-3', def.id === 'time' && 'pl-4 pr-1')}>
                <span className="block truncate">{def.header(ctx)}</span>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody ref={bodyRef} onKeyDown={onKeyDown}>
          {rows.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={defs.length} className="h-24 text-center text-sm text-muted-foreground">
                {emptyText}
              </TableCell>
            </TableRow>
          ) : null}
          {rows.map((row, index) => {
            const day = showDays ? time.day(row.ts_ms || row.ts) : '';
            const dayRow =
              showDays && day !== lastDay && index > 0 ? (
                <TableRow key={`day-${day}-${index}`} className="hover:bg-transparent" data-day-row="">
                  <TableCell colSpan={defs.length} className="h-7 bg-muted/40 px-4 py-0 text-xs font-medium text-muted-foreground">
                    {day}
                  </TableCell>
                </TableRow>
              ) : null;
            if (showDays) lastDay = day;
            const isActive = active === index;
            const isOpen = openIndex === index;
            const instant = time.eventTime(row.ts_ms || row.ts);
            const source = row.source_name || row.source_id;
            return (
              <React.Fragment key={getRowKey(row, index)}>
                {dayRow}
                <TableRow
                  data-testid="event-row"
                  data-row-index={index}
                  data-active={isActive ? '' : undefined}
                  data-open={isOpen ? '' : undefined}
                  aria-rowindex={index + 2}
                  data-state={isOpen ? 'selected' : undefined}
                  className={cn(
                    rowHeight,
                    onOpenEvent && 'cursor-pointer',
                    // The keyboard's row: the 3:1 leading rule in the ring colour, kept in
                    // forced colours by the outline fallback.
                    'has-[:focus-visible]:bg-accent/60 has-[:focus-visible]:shadow-[inset_2px_0_0_0_hsl(var(--ring))]',
                    isOpen && 'shadow-[inset_2px_0_0_0_hsl(var(--ring))]',
                  )}
                  onClick={(event) => {
                    if (!onOpenEvent) return;
                    const target = event.target as Element;
                    if (target.closest('a, input, select, textarea, [role="menuitem"]')) return;
                    const button = target.closest('button');
                    if (button && !button.hasAttribute('data-event-open')) return;
                    setActive(index);
                    onOpenEvent(row, index);
                  }}
                >
                  {defs.map((def) => {
                    if (def.id === 'time') {
                      return (
                        <TableCell key={def.id} density="compact" className="whitespace-nowrap py-0 pl-4 pr-1">
                          <button
                            type="button"
                            data-event-open={index}
                            aria-label={`Open event at ${time.clock(row.ts_ms || row.ts, { seconds: true })} from ${source}`}
                            aria-haspopup="dialog"
                            title={`${instant}\n${time.other(row.ts_ms || row.ts)}`}
                            tabIndex={onOpenEvent ? 0 : -1}
                            onFocus={() => setActive(index)}
                            className="rounded-sm font-mono text-xs tabular-nums text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {time.clock(row.ts_ms || row.ts, { seconds: true })}
                          </button>
                        </TableCell>
                      );
                    }
                    const content = def.cell(row, ctx);
                    return (
                      <TableCell
                        key={def.id}
                        density="compact"
                        className={cn('overflow-hidden whitespace-nowrap text-xs', 'px-3 py-0', def.mono && 'tabular-nums')}
                      >
                        {def.id === 'message' && marker ? (
                          <span className="flex min-w-0 items-center gap-1.5">
                            {marker(row, index)}
                            <span className="min-w-0 flex-1">{content}</span>
                          </span>
                        ) : (
                          content
                        )}
                      </TableCell>
                    );
                  })}
                </TableRow>
                {gap && gap.afterIndex === index ? (
                  <TableRow className="hover:bg-transparent" data-gap-row="">
                    <TableCell colSpan={defs.length} className="bg-warning/10 px-4 py-1.5 text-xs text-foreground">
                      {gap.content}
                    </TableCell>
                  </TableRow>
                ) : null}
              </React.Fragment>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

export default EventTable;

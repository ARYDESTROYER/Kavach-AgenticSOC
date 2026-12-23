/**
 * Round 19 (EVT SPEC 5.7, events.md 2.4): the ONE event table. Logs, a source's Events tab and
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
 * Windowing (D18): up to `WINDOW_FROM` rows every row is drawn. Above it (Logs reaches
 * 2,000 rows with Load more) only the rows in the viewport plus 20 above and below are
 * drawn between two spacer rows, because 2,000 plain rows held scrolling at 30 frames a
 * second in the measurement (`docs/research/2026-12-round19/events/MEASURE.md`). The
 * heights are measured from a drawn row, the table keeps `aria-rowcount` and each row its
 * `aria-rowindex`, and the keyboard and the open row bring a row that is not drawn into
 * view before focusing it.
 *
 * Keyboard: each row's time is its open button ("Open event at 21:12:35 from Splunk", with
 * "on 12 Dec 2026" after the time when the rows span more than one day); on a row, `j` or
 * Down and `k` or Up move, `Enter` or `o` opens, Right and Left move between the row's time
 * and its rule, and the move is announced ("Row 3 of 200: 21:12:35, Splunk, web_access").
 * The table is one tab stop (a roving tab index): only the keyboard's row (the first drawn
 * row until one is chosen) is in the tab order, and a row's rule link is reached with Right,
 * so Tab leaves the table in one press. Every value is untrusted source data (#9): text
 * nodes, never markup.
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
  eventColumnWidth,
  eventTableMinWidth,
  type EventCellContext,
  type EventColumnId,
  type EventColumnWidths,
} from './event-columns';
import { useSourceNames, useSourceTypes } from './source-types';

export interface EventTableProps {
  rows: readonly LogExploreRow[];
  /** The visible columns in order (default Logs' six). */
  columns?: readonly EventColumnId[];
  /** This table's own widths for some columns (a pane that must fit them; Round 20). */
  columnWidths?: EventColumnWidths;
  /** The table's accessible name ("Events matching the query"). */
  caption: string;
  onOpenEvent?: (row: LogExploreRow, index: number) => void;
  /** The row the keyboard is on (controlled), and its change. */
  activeIndex?: number | null;
  onActiveIndexChange?: (index: number) => void;
  /** The row whose event is open in the sheet (marked and kept in view). */
  openIndex?: number | null;
  /** Each source's severity ceiling (default the row's own `scale_max`, else 100). */
  scaleMaxBySource?: Readonly<Record<string, number>>;
  /** Shown in one row under the header when there are no rows. */
  emptyText?: string;
  getRowKey?: (row: LogExploreRow, index: number) => string;
  /** A marker drawn before the message ("Cited by finding 2", "This event"). */
  marker?: (row: LogExploreRow, index: number) => React.ReactNode;
  /** Day group rows between days (on by default when the time column shows). */
  dayGroups?: boolean;
  /**
   * Label the first rows' day too, not only the days after it. For a table with no time
   * range around it (a case's Evidence), so its first rows are never without a date.
   */
  leadingDay?: boolean;
  /** The rule sheet's window and origin for the Rule column. */
  ruleWindow?: RuleSheetWindow;
  ruleOrigin?: string;
  /** Rows Live just added (`liveKey`), drawn with a short highlight (not with reduced motion). */
  flashKeys?: ReadonlySet<string> | null;
  /** A full-width row after row `afterIndex` (Live's gap row). */
  gap?: { afterIndex: number; content: React.ReactNode } | null;
  /** Keep the table's own box (default) or sit flush in a panel. */
  className?: string;
  /** A test id for the scroll box. */
  'data-testid'?: string;
}

/** The key that names an event across sources (Live's `liveKey`). */
export function liveRowKey(row: LogExploreRow): string {
  return `${row.source_id}\u001f${row.index ?? ''}\u001f${row.id}`;
}

/** The row's key: source, index and id, with the position as a tie-break. */
export function eventRowKey(row: LogExploreRow, index: number): string {
  return `${row.source_id}\u001f${row.index ?? ''}\u001f${row.id}\u001f${index}`;
}

const ROW_HEIGHT = { default: 'h-[2.375rem]', compact: 'h-[1.875rem]' } as const;

/** Every row is drawn up to this many rows; above it the table draws a window (D18). */
export const WINDOW_FROM = 400;
/** Rows drawn above and below the viewport while windowed. */
export const WINDOW_OVERSCAN = 20;
/**
 * A table that mounts with more rows than this draws these first and the rest in a
 * transition just after, so the first screen paints sooner and no single task runs long
 * (MEASURE.md). A table already on screen draws a new answer whole.
 */
export const FIRST_DRAW = 60;

type TableEntry =
  | { kind: 'day'; key: string; day: string }
  | { kind: 'row'; key: string; index: number }
  | { kind: 'gap'; key: string };

interface EntryHeights {
  row: number;
  day: number;
  gap: number;
}

/** The nearest ancestor that scrolls vertically, else the window. */
function scrollParentOf(element: HTMLElement | null): HTMLElement | Window {
  let node = element?.parentElement ?? null;
  while (node && node !== document.body && node !== document.documentElement) {
    const overflow = window.getComputedStyle(node).overflowY;
    if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight + 1) return node;
    node = node.parentElement;
  }
  return window;
}

/** The viewport's top and bottom in client coordinates. */
function viewportOf(scroller: HTMLElement | Window): { top: number; bottom: number } {
  if (scroller === window) return { top: 0, bottom: window.innerHeight };
  const rect = (scroller as HTMLElement).getBoundingClientRect();
  return { top: rect.top, bottom: rect.bottom };
}

/** The first entry whose end is past `y` (entry starts are ascending, `starts[n]` the total). */
function entryAt(starts: readonly number[], y: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid + 1] <= y) lo = mid + 1;
    else hi = mid;
  }
  return Math.min(lo, Math.max(0, starts.length - 2));
}

interface EventRowProps {
  row: LogExploreRow;
  index: number;
  active: boolean;
  open: boolean;
  /** The row's time is the table's one tab stop. */
  tabStop: boolean;
  /** Live just added the row. */
  flash: boolean;
  /** The table's rows span more than one day, so the row's name says its day. */
  dayInName: boolean;
  defs: ReturnType<typeof eventColumn>[];
  ctx: EventCellContext;
  heightClass: string;
  openable: boolean;
  marker?: (row: LogExploreRow, index: number) => React.ReactNode;
  /** Stable: opens the row's event (and makes it the keyboard's row). */
  onOpen: (index: number) => void;
  /** Stable: the keyboard's row. */
  onActivate: (index: number) => void;
}

/** One event row. Memoised, so a windowed scroll draws only the rows it adds. */
const EventRow = React.memo(function EventRow({
  row,
  index,
  active,
  open,
  tabStop,
  flash,
  dayInName,
  defs,
  ctx,
  heightClass,
  openable,
  marker,
  onOpen,
  onActivate,
}: EventRowProps) {
  const { time } = ctx;
  const clock = time.clock(row.ts_ms || row.ts, { seconds: true });
  // Rows from more than one day: the day is part of the row's name, so a screen reader or
  // a keyboard user moving row by row can tell 23:44 on one day from 00:20 on the next.
  const when = dayInName ? `${clock} on ${time.day(row.ts_ms || row.ts)}` : clock;
  const source = row.source_name || ctx.sourceNames?.[row.source_id] || row.source_id;
  const rowRef = React.useRef<HTMLTableRowElement>(null);
  // A row's other controls (its rule link) leave the tab order: Right reaches them.
  React.useLayoutEffect(() => {
    rowRef.current?.querySelectorAll<HTMLElement>('a, button:not([data-event-open])').forEach((el) => {
      el.tabIndex = -1;
    });
  });
  return (
    <TableRow
      ref={rowRef}
      data-testid="event-row"
      data-tour="logs.event-row"
      data-row-index={index}
      data-active={active ? '' : undefined}
      data-open={open ? '' : undefined}
      aria-rowindex={index + 2}
      aria-current={open ? 'true' : undefined}
      className={cn(
        heightClass,
        openable && 'cursor-pointer',
        // The keyboard's row: the 3:1 leading rule in the ring colour, kept in
        // forced colours by the outline fallback.
        'has-[:focus-visible]:bg-accent/60 has-[:focus-visible]:shadow-[inset_2px_0_0_0_hsl(var(--ring))]',
        open && 'shadow-[inset_2px_0_0_0_hsl(var(--ring))]',
        // Live's new rows: a short wash that fades (no flash under reduced motion).
        'motion-safe:transition-colors motion-safe:duration-1000',
        flash && 'motion-safe:bg-primary/10',
      )}
      onClick={(event) => {
        if (!openable) return;
        const target = event.target as Element;
        if (target.closest('a, input, select, textarea, [role="menuitem"]')) return;
        const button = target.closest('button');
        if (button && !button.hasAttribute('data-event-open')) return;
        onOpen(index);
      }}
    >
      {defs.map((def) => {
        if (def.id === 'time') {
          return (
            // Plain cells (the table primitive's classes without its checkbox selectors): a
            // windowed scroll mounts these rows often, so each carries as little as it can.
            <td key={def.id} className="whitespace-nowrap py-0 pl-4 pr-1 align-middle text-foreground">
              <button
                type="button"
                data-event-open={index}
                aria-label={`Open event at ${when} from ${source}`}
                aria-haspopup="dialog"
                title={`${time.eventTime(row.ts_ms || row.ts)}\n${time.other(row.ts_ms || row.ts)}`}
                tabIndex={openable && tabStop ? 0 : -1}
                onFocus={() => onActivate(index)}
                className="rounded-sm font-mono text-xs tabular-nums text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {clock}
              </button>
            </td>
          );
        }
        const content = def.cell(row, ctx);
        return (
          <td key={def.id} className={cn('overflow-hidden whitespace-nowrap px-3 py-0 align-middle text-xs text-foreground', def.mono && 'tabular-nums')}>
            {def.id === 'message' && marker ? (
              <span className="flex min-w-0 items-center gap-1.5">
                {marker(row, index)}
                <span className="min-w-0 flex-1">{content}</span>
              </span>
            ) : (
              content
            )}
          </td>
        );
      })}
    </TableRow>
  );
});

export function EventTable({
  rows,
  columns = DEFAULT_EVENT_COLUMNS,
  columnWidths,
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
  leadingDay = false,
  ruleWindow,
  ruleOrigin,
  gap = null,
  flashKeys = null,
  className,
  'data-testid': testId,
}: EventTableProps) {
  const time = useTimeFormat();
  const density = useTableDensity();
  const sourceTypes = useSourceTypes();
  const sourceNames = useSourceNames();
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
  const wrapperRef = React.useRef<HTMLDivElement>(null);
  const bodyRef = React.useRef<HTMLTableSectionElement>(null);

  const ctx = React.useMemo<EventCellContext>(
    () => ({
      time,
      sourceTypes,
      sourceNames,
      roleShown: columns.includes('role'),
      scaleMax: (row) => scaleMaxBySource?.[row.source_id] ?? row.scale_max ?? 100,
      ruleWindow,
      ruleOrigin,
    }),
    [time, sourceTypes, sourceNames, columns, scaleMaxBySource, ruleWindow, ruleOrigin],
  );
  const defs = React.useMemo(() => columns.map(eventColumn), [columns]);
  const minWidth = eventTableMinWidth(columns, columnWidths);
  const showDays = dayGroups && columns.includes('time');
  const gapAfter = gap ? gap.afterIndex : null;

  // The body in drawing order: day rows, event rows and Live's gap row. A day row comes
  // before each new day's rows (and before the first rows' with `leadingDay`).
  const { entries, entryOfRow, multiDay } = React.useMemo(() => {
    const list: TableEntry[] = [];
    const ofRow: number[] = [];
    let lastDay = '';
    let firstDay: string | null = null;
    let spans = false;
    rows.forEach((row, index) => {
      const day = time.day(row.ts_ms || row.ts);
      if (firstDay === null) firstDay = day;
      else if (day !== firstDay) spans = true;
      if (showDays) {
        if (day !== lastDay && (index > 0 || leadingDay)) list.push({ kind: 'day', key: `day-${day}-${index}`, day });
        lastDay = day;
      }
      ofRow.push(list.length);
      list.push({ kind: 'row', key: getRowKey(row, index), index });
      if (gapAfter === index) list.push({ kind: 'gap', key: `gap-${index}` });
    });
    return { entries: list, entryOfRow: ofRow, multiDay: spans };
  }, [rows, showDays, leadingDay, time, getRowKey, gapAfter]);

  const windowed = rows.length > WINDOW_FROM;
  const [drawAll, setDrawAll] = React.useState(() => rows.length <= FIRST_DRAW);
  React.useEffect(() => {
    if (drawAll) return;
    React.startTransition(() => setDrawAll(true));
  }, [drawAll]);
  const compact = density === 'compact';
  const heights = React.useRef<EntryHeights>({ row: compact ? 30 : 38, day: 28, gap: 30 });
  const [heightsVersion, setHeightsVersion] = React.useState(0);
  const starts = React.useMemo(() => {
    if (!windowed) return [] as number[];
    const h = heights.current;
    const out = new Array<number>(entries.length + 1);
    out[0] = 0;
    entries.forEach((entry, i) => {
      out[i + 1] = out[i] + (entry.kind === 'row' ? h.row : entry.kind === 'day' ? h.day : h.gap);
    });
    return out;
    // `heightsVersion` re-reads the measured heights.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowed, entries, heightsVersion]);

  const [range, setRange] = React.useState<[number, number]>([0, 0]);
  const rangeRef = React.useRef(range);
  rangeRef.current = range;

  // The element that scrolls the table, found once each time windowing starts.
  const scrollerRef = React.useRef<HTMLElement | Window | null>(null);
  const scroller = () => {
    if (!scrollerRef.current) scrollerRef.current = scrollParentOf(wrapperRef.current);
    return scrollerRef.current;
  };

  const computeRange = React.useCallback(() => {
    const body = bodyRef.current;
    if (!windowed || !body || starts.length < 2) return;
    const n = entries.length;
    const view = viewportOf(scrollerRef.current ?? window);
    const top = body.getBoundingClientRect().top;
    const first = entryAt(starts, Math.max(0, view.top - top));
    const last = entryAt(starts, Math.max(0, view.bottom - top));
    const [start, end] = rangeRef.current;
    // Keep the drawn window while the viewport is well inside it, so a scroll redraws the
    // rows about once every 15 rows instead of every frame.
    const slack = 5;
    if (end > start && start <= Math.max(0, first - slack) && end >= Math.min(n, last + 1 + slack)) return;
    const next: [number, number] = [Math.max(0, first - WINDOW_OVERSCAN), Math.min(n, last + 1 + WINDOW_OVERSCAN)];
    if (next[0] !== start || next[1] !== end) setRange(next);
  }, [windowed, starts, entries.length]);

  // Measure a drawn row, day row and gap row the first time each is drawn (again when the
  // density changes), so the spacers match the rows without a layout read on every draw.
  const measured = React.useRef({ density: '', row: false, day: false, gap: false });
  React.useLayoutEffect(() => {
    if (!windowed) return;
    const body = bodyRef.current;
    if (!body) return;
    const done = measured.current;
    if (done.density !== density) {
      measured.current = { density, row: false, day: false, gap: false };
      heights.current = { ...heights.current, row: compact ? 30 : 38 };
    }
    const flags = measured.current;
    if (flags.row && flags.day && flags.gap) return;
    const h = heights.current;
    const next = { ...h };
    const measure = (kind: 'row' | 'day' | 'gap', selector: string) => {
      if (flags[kind]) return;
      const height = body.querySelector<HTMLElement>(selector)?.getBoundingClientRect().height ?? 0;
      if (height > 0) {
        next[kind] = height;
        flags[kind] = true;
      }
    };
    measure('row', 'tr[data-testid="event-row"]');
    measure('day', 'tr[data-day-row]');
    measure('gap', 'tr[data-gap-row]');
    if (Math.abs(next.row - h.row) > 0.01 || Math.abs(next.day - h.day) > 0.01 || Math.abs(next.gap - h.gap) > 0.01) {
      heights.current = next;
      setHeightsVersion((v) => v + 1);
    }
  }, [windowed, density, compact, entries, range]);

  // Follow the scroll and the viewport while windowed.
  React.useLayoutEffect(() => {
    if (!windowed) return undefined;
    scrollerRef.current = scrollParentOf(wrapperRef.current);
    const target = scrollerRef.current;
    computeRange();
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        computeRange();
      });
    };
    target.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      target.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [windowed, computeRange]);

  /** Scroll a row that may not be drawn into view and draw the window around it. */
  const revealRow = React.useCallback(
    (index: number) => {
      const body = bodyRef.current;
      const entry = entryOfRow[index];
      if (!windowed || !body || entry === undefined || starts.length < 2) return;
      const target = scroller();
      const view = viewportOf(target);
      const top = body.getBoundingClientRect().top + starts[entry];
      const height = view.bottom - view.top;
      if (top < view.top || top + heights.current.row > view.bottom) {
        const delta = top - view.top - height / 3;
        if (target === window) window.scrollBy(0, delta);
        else (target as HTMLElement).scrollTop += delta;
      }
      const visible = Math.ceil(height / Math.max(1, heights.current.row));
      setRange([Math.max(0, entry - WINDOW_OVERSCAN - visible), Math.min(entries.length, entry + WINDOW_OVERSCAN + visible)]);
    },
    [windowed, entryOfRow, starts, entries.length],
  );

  const rowWords = React.useCallback(
    (row: LogExploreRow, index: number) => {
      const clock = time.clock(row.ts_ms || row.ts, { seconds: true });
      const when = multiDay ? `${clock} on ${time.day(row.ts_ms || row.ts)}` : clock;
      const parts = [when, row.source_name || row.source_id, row.rule || row.message || ''];
      return `Row ${index + 1} of ${rows.length}: ${parts.filter(Boolean).join(', ')}`;
    },
    [rows.length, time, multiDay],
  );

  const pendingFocus = React.useRef<number | null>(null);
  const focusRow = React.useCallback(
    (index: number) => {
      const button = bodyRef.current?.querySelector<HTMLButtonElement>(`[data-event-open="${index}"]`);
      if (!button) {
        // A windowed row that is not drawn: bring it into view, then focus it once drawn.
        pendingFocus.current = index;
        revealRow(index);
        return;
      }
      button.focus();
      button.closest('tr')?.scrollIntoView?.({ block: 'nearest' });
      setActive(index);
      const row = rows[index];
      if (row) setAnnounce(rowWords(row, index));
    },
    [revealRow, rowWords, rows, setActive],
  );

  React.useLayoutEffect(() => {
    const index = pendingFocus.current;
    if (index === null) return;
    if (!bodyRef.current?.querySelector(`[data-event-open="${index}"]`)) return;
    pendingFocus.current = null;
    focusRow(index);
  });

  // The open row stays in view while the sheet is open beside the list.
  React.useEffect(() => {
    if (openIndex === null || openIndex === undefined) return;
    const button = bodyRef.current?.querySelector<HTMLElement>(`[data-event-open="${openIndex}"]`);
    if (button) button.closest('tr')?.scrollIntoView?.({ block: 'nearest' });
    else revealRow(openIndex);
    // Only a change of the open row moves the list, never a redraw of the window.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    } else if (key === 'ArrowRight' || key === 'ArrowLeft') {
      // Between the row's time and its other controls (the rule link), in reading order.
      const controls = Array.from(tr.querySelectorAll<HTMLElement>('button, a'));
      const at = controls.findIndex((el) => el === target || el.contains(target));
      const next = controls[at + (key === 'ArrowRight' ? 1 : -1)];
      if (at >= 0 && next) {
        event.preventDefault();
        next.focus();
      }
    } else if ((key === 'o' || (key === 'Enter' && !target.closest('a'))) && onOpenEvent) {
      // Enter on another control in the row (a rule link) keeps that control's meaning.
      if (key === 'Enter' && target.tagName === 'BUTTON' && !target.hasAttribute('data-event-open')) return;
      event.preventDefault();
      const row = rows[index];
      if (row) onOpenEvent(row, index);
    }
  };

  const rowHeight = ROW_HEIGHT[compact ? 'compact' : 'default'];

  // Stable handlers for the memoised rows: the latest rows and open callback are read
  // through refs, so a parent's new function never redraws every row.
  const latest = React.useRef({ rows, onOpenEvent });
  latest.current = { rows, onOpenEvent };
  const openAt = React.useCallback(
    (index: number) => {
      const { rows: list, onOpenEvent: open } = latest.current;
      const row = list[index];
      if (!open || !row) return;
      setActive(index);
      open(row, index);
    },
    [setActive],
  );

  const renderEntry = (entry: TableEntry) => {
    if (entry.kind === 'day') {
      return (
        <TableRow key={entry.key} className="hover:bg-transparent" data-day-row="">
          <TableCell colSpan={defs.length} className="h-7 bg-muted/40 px-4 py-0 text-xs font-medium text-muted-foreground">
            {entry.day}
          </TableCell>
        </TableRow>
      );
    }
    if (entry.kind === 'gap') {
      return (
        <TableRow key={entry.key} className="hover:bg-transparent" data-gap-row="">
          <TableCell colSpan={defs.length} className="bg-warning/10 px-4 py-1.5 text-xs text-foreground">
            {gap?.content}
          </TableCell>
        </TableRow>
      );
    }
    return (
      <EventRow
        key={entry.key}
        row={rows[entry.index]}
        index={entry.index}
        active={active === entry.index}
        open={openIndex === entry.index}
        tabStop={tabStop === entry.index}
        flash={Boolean(flashKeys?.has(liveRowKey(rows[entry.index])))}
        dayInName={multiDay}
        defs={defs}
        ctx={ctx}
        heightClass={rowHeight}
        openable={Boolean(onOpenEvent)}
        marker={marker}
        onOpen={openAt}
        onActivate={setActive}
      />
    );
  };

  const [start, end] = windowed ? [Math.min(range[0], entries.length), Math.min(Math.max(range[1], range[0]), entries.length)] : [0, entries.length];
  // Before the first measurement a windowed table draws its first screen; a table that
  // mounted with many rows draws its first rows, then the rest.
  const drawEnd = windowed
    ? end === 0
      ? Math.min(entries.length, 2 * WINDOW_OVERSCAN + 20)
      : end
    : drawAll || rows.length <= FIRST_DRAW
      ? end
      : entryOfRow[FIRST_DRAW] ?? end;
  // The one tab stop: the keyboard's row when it is drawn, else the first drawn row.
  const drawnRows = entries.slice(start, drawEnd).filter((e): e is Extract<TableEntry, { kind: 'row' }> => e.kind === 'row');
  const tabStop =
    active !== null && active !== undefined && drawnRows.some((e) => e.index === active)
      ? active
      : (drawnRows[0]?.index ?? null);
  const topPad = windowed ? starts[start] ?? 0 : 0;
  const bottomPad = windowed ? (starts[entries.length] ?? 0) - (starts[drawEnd] ?? 0) : 0;
  const spacer = (height: number, key: string) =>
    height > 0 ? (
      // eslint-disable-next-line jsx-a11y/no-aria-hidden-on-focusable -- a spacer row has no tab stop; it only holds the height of the rows not drawn
      <tr key={key} aria-hidden="true" data-spacer="">
        <td colSpan={defs.length} style={{ height, padding: 0, border: 0 }} />
      </tr>
    ) : null;

  return (
    <div
      ref={wrapperRef}
      // A windowed table contains its layout and paint, so drawing the rows a scroll adds
      // does not lay out or paint the page around it.
      className={cn('relative min-w-0 overflow-x-auto rounded-md border border-border/80 bg-card', windowed && '[contain:content]', className)}
      data-density={density}
      data-row-count={rows.length}
      data-windowed={windowed ? '' : undefined}
      data-testid={testId}
    >
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announce}
      </p>
      <Table
        unwrapped
        layout="fixed"
        aria-label={caption}
        aria-rowcount={windowed ? rows.length + 1 : undefined}
        style={{ minWidth }}
      >
        <colgroup>
          {defs.map((def) => {
            const width = eventColumnWidth(def.id, columns, columnWidths);
            return <col key={def.id} style={width ? { width } : { minWidth: MESSAGE_MIN_WIDTH }} />;
          })}
        </colgroup>
        <TableHeader>
          <TableRow className="hover:bg-transparent" aria-rowindex={1}>
            {defs.map((def) =>
              def.id === 'time' ? (
                // The time header names the zone and is never cut: a zone with minutes
                // ("Time (UTC+5:30)") wraps its zone onto a second line (CON-5).
                <TableHead key={def.id} density="compact" scope="col" className="whitespace-normal py-0.5 pl-4 pr-1" data-time-header="">
                  <span className="block leading-tight">{def.header(ctx)}</span>
                </TableHead>
              ) : (
                <TableHead key={def.id} density="compact" scope="col" className="whitespace-nowrap px-3">
                  <span className="block truncate">{def.header(ctx)}</span>
                </TableHead>
              ),
            )}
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
          {spacer(topPad, 'spacer-top')}
          {entries.slice(start, drawEnd).map(renderEntry)}
          {spacer(bottomPad, 'spacer-bottom')}
        </TableBody>
      </Table>
    </div>
  );
}

export default EventTable;

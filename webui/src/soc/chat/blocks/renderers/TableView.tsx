/**
 * `table` block (BLOCKS.md §5.3 `table`, SPEC §7.4): the console's ONE table primitive
 * (`DataTable`, with its `aria-sort` + announcer contract) over client-side sort and
 * paging. Inline it shows at most 10 rows; "View all N rows" opens a dialog with
 * 25/50/100 paging. All-blank columns are hidden (the old ResultTable rule).
 *
 * Cells are TYPED by the column's enum, never by sniffing the value: badges for
 * severity/verdict/status, `RiskBadge` for risk, a router link for a case id, InlineCode
 * for entities and code, a validated ATT&CK id for mitre, UTC for time, tabular numbers.
 * Untrusted text (log/source-derived, G7) renders mono and is NEVER linkified. A short
 * reference in a cell ("T1078", "CASE-000089", "LP-ES-RISK-1001") never breaks inside,
 * not even in a mono cell set `break-all` (PW4-1: "T107" / "8"); a longer value still may,
 * and a table wider than its frame scrolls inside it, with a fade on the side that has
 * more (PW4-2). Sans text cells are prose: proportional numerals (figures stay tabular).
 * A list of ATT&CK ids in a code or mitre cell ("T1021, T1048, T1078", perhaps "and 2
 * more") is one chip per technique: the chips wrap whole, so a chip's background is never
 * cut at a line end (closing pass: one inline code run over three lines read "T1021," /
 * "T1048," / "T1078" with its fill cut at each end).
 *
 * A blank cell draws nothing (closing pass: no em dash on screen); assistive tech reads
 * "None", or "Not measured" for a figure (a `null` number is not measured, G3).
 *
 * A case list shown as a table ("Show table", Expand) passes its items as `caseRefs`: the
 * Case column then names each case as the list view does, by its number with the internal
 * id in the tooltip (a case without a number shows its id, middle-ellipsised, in full for
 * assistive tech and in print), and links by the id.
 *
 * `staticMode` (print / static export) shows EVERY row with no paging and no "View all"
 * button: a printed page cannot open a dialog. Its headers are plain text (a sortable
 * header is a button, and a printed sort control means nothing), a case id is plain
 * mono text instead of a link, and long text is never clamped (Round 12 WP-REP R6).
 *
 * Round 14 (SPEC §4.6.3, §4.6.5): a row may carry a destination built by the server from
 * a validated value. A rule row names its rule as a `RuleLink` (the label cell opens the
 * rule sheet; the row stays marked while its sheet is open); a row with a route (a Logs
 * view of a severity level) gets one "Open in Logs" link at its end. A click anywhere on
 * the row does what its link does (the link itself is the keyboard and screen reader
 * target, so there is no second row button). A row's `trend` is a sparkline after the
 * label. Print shows the plain cells, with no links.
 *
 * Round 18 (LOGQ SPEC §8, BLOCKS amendment 40): a row of a log events table may carry its
 * raw event (`event_refs`). It gets a "View event" icon at its end (the row's click does
 * the same) that opens the event in a side sheet, read again from its source through
 * `GET /api/logs/event`. The sheet loads on demand (its own chunk); print shows none.
 */
import * as React from 'react';
import { FileJson, ListFilter } from 'lucide-react';

import { cn } from '@/lib/cn';
import { RECORD_KINDS, type RecordKind } from '@/lib/record-kind';
import { useAnnouncer } from '@/soc/components/announcer';
import { scoreBand } from '@/soc/components/palette';
import { Button } from '@/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/dialog';
import { InlineCode } from '@/soc/components/CodeBlock';
import { DataTable, type DataTableColumn, type SortState } from '@/soc/components/DataTable';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';
import { CaseStatus, SeverityBadge, VerdictBadge } from '@/soc/components/badges';
import { isSafeCaseId } from '@/soc/case-result-route';
import { navLabel } from '@/soc/nav';

import { RECORD_KIND_COLUMN, recordKindOfCell } from '../../record-kind-words';
import { softBreakLongTokens as keepShortTokens } from '../../starters/soft-breaks';
import { TABLE_INLINE_ROWS } from '../placeholder-geometry';
import { CaseHoverArm, CaseLink, RefIconLink, shortCaseId, type CaseLinkFacts } from '../context';
import { compactTimeStyle, formatUtc, formatUtcCompact, formatValue, type CompactTimeStyle } from '../format';
import { AnswerRuleLink, RuleDrillScope } from '../rule-drill';
import type { Cell, EventRef, TableBlock, TableColumn } from '../schema';
import { isRuleRef } from '../schema';
import { EventList } from './EventList';
import { KindView, kindViewAnnouncement, type KindChoice } from './KindView';
import { RecordKindCell } from './RecordKind';
import { RowTrend } from './RowTrend';
import { TABLE_SCROLL_FADE, TABLE_SCROLL_FADE_STICKY_END, STICKY_END_EDGE, useTableScrollEdges } from '../scroll-edges';
import { CASE_STATUS_KEYS, PATTERN_SOURCES, SEVERITY_KEYS, VERDICT_KEYS } from '../schema';

export const INLINE_ROWS = TABLE_INLINE_ROWS;

/** A risk score's band fill (D38): the bar beside the score, in its band's colour. */
const RISK_FILL = { low: 'bg-low', medium: 'bg-medium', high: 'bg-high', critical: 'bg-critical' } as const;

/** A risk cell (D38): the score (the data) and a 32 x 4px bar filled to it (decorative). */
export function RiskCell({ score }: { score: number }) {
  const value = Math.max(0, Math.min(100, score));
  return (
    <span className="inline-flex items-center justify-end gap-2 tabular-nums" data-risk-cell="">
      {Number.isInteger(score) ? score : score.toFixed(1)}
      <span className="h-1 w-8 shrink-0 overflow-hidden rounded-full bg-muted forced-colors:border forced-colors:border-[CanvasText]" aria-hidden>
        <span className={cn('block h-full rounded-full', RISK_FILL[scoreBand(value)])} style={{ width: `${value}%` }} />
      </span>
    </span>
  );
}

/** Below this block width an event table reads as the phone list (D34). */
const EVENT_LIST_BELOW_PX = 480;

/** The event sheet, on demand: the JSON tree and its reader never load before a click. */
const EventSheet = React.lazy(() => import('@/soc/components/logs/EventSheet'));

/** A row's open control: a ghost icon named by its label ("Open alert: 15 Dec 05:25:41 UTC"), which is also its tooltip. */
function ViewEventButton({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onClick={(event) => {
            // The row's own click opens the same sheet: never twice.
            event.stopPropagation();
            onOpen();
          }}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-8 [&_svg]:size-4"
          data-testid="view-event"
        >
          <FileJson aria-hidden />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}
const TECHNIQUE_RE = new RegExp(PATTERN_SOURCES.technique);

const has = (list: readonly string[], v: string) => list.includes(v.trim().toLowerCase());

function blank(cell: Cell): boolean {
  return cell === null || cell === '';
}

/**
 * A break opportunity after each underscore of a mono value ("network_<wbr>traffic"), so a
 * rule or action name can wrap in a narrow column instead of widening the table past its
 * panel (review X2). The text is unchanged: copy and assistive tech read it whole.
 */
export function underscoreBreaks(node: React.ReactNode): React.ReactNode {
  if (typeof node !== 'string' || !node.includes('_')) return node;
  const parts = node.split('_');
  return parts.map((part, i) => (
    <React.Fragment key={i}>
      {part}
      {i < parts.length - 1 ? (
        <>
          _<wbr />
        </>
      ) : null}
    </React.Fragment>
  ));
}

/** What a blank cell says to assistive tech: nothing is drawn (no em dash on screen). */
export function blankCellText(type: TableColumn['type']): string {
  return type === 'number' || type === 'risk' ? 'Not measured' : 'None';
}

/** "T1021, T1048 and 2 more": the ATT&CK ids, and the server's count of the rest. */
const MORE_RE = /^(.*\S)\s+and\s+(\d+)\s+more$/;

/**
 * A code or mitre cell that lists ATT&CK ids ("T1021, T1048, T1078", perhaps followed by
 * "and 2 more"), split into the ids and that tail; `null` when it is anything else.
 */
export function techniqueList(text: string): { ids: string[]; more: string | null } | null {
  const trimmed = text.trim();
  const tail = MORE_RE.exec(trimmed);
  const head = tail ? tail[1] : trimmed;
  const ids = head.split(/\s*,\s*/);
  if (ids.length < (tail ? 1 : 2) || !ids.every((id) => TECHNIQUE_RE.test(id))) return null;
  return { ids, more: tail ? `and ${tail[2]} more` : null };
}

/** One chip per technique, wrapping whole; the separators are text for assistive tech. */
function TechniqueChips({ ids, more }: { ids: string[]; more: string | null }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1" data-technique-chips="">
      {ids.map((id, i) => (
        <React.Fragment key={`${id}-${i}`}>
          <InlineCode className="whitespace-nowrap text-xs">{id}</InlineCode>
          {i < ids.length - 1 ? <span className="sr-only">, </span> : null}
        </React.Fragment>
      ))}
      {more ? <span className="whitespace-nowrap text-xs text-muted-foreground">{more}</span> : null}
    </span>
  );
}

/** Columns that carry at least one value (all-blank columns are hidden). */
export function visibleColumns(block: TableBlock): number[] {
  return block.columns.map((_, i) => i).filter((i) => block.rows.some((r) => !blank(r[i] ?? null)));
}

/** Stable sort: numbers numerically, text by locale, null/blank always last. */
export function sortRows(rows: readonly Cell[][], col: number, dir: 'asc' | 'desc'): number[] {
  const idx = rows.map((_, i) => i);
  const sign = dir === 'asc' ? 1 : -1;
  return idx.sort((a, b) => {
    const va = rows[a][col] ?? null;
    const vb = rows[b][col] ?? null;
    const ba = blank(va);
    const bb = blank(vb);
    if (ba || bb) return ba === bb ? a - b : ba ? 1 : -1;
    let c = 0;
    if (typeof va === 'number' && typeof vb === 'number') c = va - vb;
    else c = String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: 'base' });
    return c * sign || a - b;
  });
}

/**
 * A case-list row's case in the table (the list view's `CaseRefText` without the title,
 * which has its own column): the number, the internal id in its tooltip; without a
 * number, the id middle-ellipsised on screen and whole for assistive tech and in print.
 */
function TableCaseRef({ facts, staticMode }: { facts: CaseLinkFacts; staticMode: boolean }) {
  const number = facts.case_number?.trim() || null;
  const short = shortCaseId(facts.case_id);
  const label = number ? (
    <span className="whitespace-nowrap" title={facts.case_id} data-case-ref="number">
      {number}
    </span>
  ) : staticMode || short === facts.case_id ? (
    <span className="break-all" data-case-ref="id">
      {staticMode ? facts.case_id : keepShortTokens(facts.case_id, { all: true, breakLong: false })}
    </span>
  ) : (
    <span className="whitespace-nowrap" title={facts.case_id} data-case-ref="id">
      <span aria-hidden>{short}</span>
      <span className="sr-only">{facts.case_id}</span>
    </span>
  );
  if (staticMode) return <span className="font-mono text-xs">{label}</span>;
  return (
    <CaseLink facts={facts} className="font-mono text-xs">
      {label}
    </CaseLink>
  );
}

export function TypedCell({
  value,
  column,
  untrusted,
  staticMode = false,
  caseRef,
  slack = false,
  timeStyle = null,
}: {
  value: Cell;
  column: TableColumn;
  untrusted: boolean;
  /** Print / static export: no link, no clamp, no forced single line. */
  staticMode?: boolean;
  /** The row's case when the table shows a case list (a `case` column only). */
  caseRef?: CaseLinkFacts;
  /** The column that takes the slack: two lines at most, its whole text in its title (D38). */
  slack?: boolean;
  /** A time column's compact form, the zone named in its header (review X2); else `formatUtc`. */
  timeStyle?: CompactTimeStyle | null;
}) {
  if (column.type === 'case' && caseRef) return <TableCaseRef facts={caseRef} staticMode={staticMode} />;
  if (blank(value)) return <span className="sr-only">{blankCellText(column.type)}</span>;
  if (typeof value === 'boolean') return <span>{value ? 'Yes' : 'No'}</span>;
  // The Kind cell (D18): LOGS's word with its glyph; any other text renders as text.
  const kind = column.key === RECORD_KIND_COLUMN ? recordKindOfCell(value) : null;
  if (kind) return <RecordKindCell kind={kind} />;
  if (typeof value === 'number') {
    if (column.type === 'risk') return staticMode ? <span className="tabular-nums">{value}</span> : <RiskCell score={value} />;
    return <span className="tabular-nums">{formatValue(value, column.unit ?? 'count')}</span>;
  }
  const text = value as string;
  // Short references stay whole on screen (a long value keeps the cell's own wrapping);
  // print wraps every cell anywhere instead.
  const kept = (all: boolean) => (staticMode ? text : keepShortTokens(text, { all, breakLong: false }));
  switch (column.type) {
    case 'severity':
      if (has(SEVERITY_KEYS, text)) return <SeverityBadge severity={text.trim().toLowerCase()} />;
      break;
    case 'verdict':
      if (has(VERDICT_KEYS, text)) return <VerdictBadge verdict={text.trim().toLowerCase()} />;
      break;
    case 'status':
      // The Round 19 status grammar: the glyph and the words, no chip (CaseStatus).
      if (has(CASE_STATUS_KEYS, text)) return <CaseStatus status={text.trim().toLowerCase()} />;
      break;
    case 'case':
      if (isSafeCaseId(text) && !staticMode) return <CaseLink facts={{ case_id: text }} className="font-mono text-xs" />;
      return <span className="break-all font-mono text-xs">{kept(true)}</span>;
    case 'entity':
      // Mono at 12px without the inline-code chip (D38; the chip stays in prose).
      return <span className="break-all font-mono text-xs">{kept(true)}</span>;
    case 'code':
    case 'mitre': {
      const list = techniqueList(text);
      if (list) return <TechniqueChips {...list} />;
      if (column.type === 'mitre' && TECHNIQUE_RE.test(text)) return <InlineCode className="text-xs">{kept(true)}</InlineCode>;
      return <span className="break-all font-mono text-xs">{kept(true)}</span>;
    }
    case 'time':
      if (timeStyle && !staticMode) {
        return (
          <span className="whitespace-nowrap tabular-nums" title={formatUtc(text)}>
            {formatUtcCompact(text, timeStyle)}
          </span>
        );
      }
      return <span className={cn('tabular-nums', !staticMode && 'whitespace-nowrap')}>{formatUtc(text)}</span>;
    default:
      break;
  }
  return (
    <span
      className={cn(
        staticMode ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : slack ? 'line-clamp-2 break-words' : 'line-clamp-3 break-words',
        untrusted ? 'font-mono text-xs' : 'proportional-nums',
      )}
      title={!staticMode && (slack || text.length > 80) ? text : undefined}
    >
      {untrusted && !staticMode ? underscoreBreaks(kept(false)) : kept(false)}
    </span>
  );
}

function columnUntrusted(col: TableColumn, block: TableBlock): boolean {
  return col.untrusted || (block.untrusted && (col.type === 'text' || col.type === 'entity' || col.type === 'code'));
}

export interface TableViewProps {
  block: TableBlock;
  title: string;
  /** Show every row with 25/50/100 paging (the dialog / expand sheet). */
  paged?: boolean;
  compact?: boolean;
  /** Print / static export: every row, no paging, no "View all" button. */
  staticMode?: boolean;
  /**
   * A case list shown as a table: each row's case, by row index. Its Case column then
   * names the case by number and links by the internal id ({@link TypedCell}).
   */
  caseRefs?: readonly CaseLinkFacts[];
}

/** The rows held per kind of a table with a `record_kind` column (D32), else null. */
export function kindCounts(block: TableBlock): { counts: Partial<Record<RecordKind, number>>; at: number; kinds: number } | null {
  const at = block.columns.findIndex((column) => column.key === RECORD_KIND_COLUMN);
  if (at < 0) return null;
  const counts: Partial<Record<RecordKind, number>> = {};
  for (const row of block.rows) {
    const kind = recordKindOfCell(row[at]);
    if (kind) counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return { counts, at, kinds: RECORD_KINDS.filter((kind) => (counts[kind] ?? 0) > 0).length };
}

/** The table's own width, read before the first paint (the phone list, D34). */
function useBlockWidth(ref: React.RefObject<HTMLElement>, enabled: boolean): number | null {
  const [width, setWidth] = React.useState<number | null>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return undefined;
    const read = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setWidth((prev) => (prev === Math.round(w) ? prev : Math.round(w)));
    };
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, enabled]);
  return width;
}

export function TableView({ block, title, paged: pagedProp = false, staticMode = false, caseRefs }: TableViewProps) {
  const paged = pagedProp && !staticMode;
  const announce = useAnnouncer();
  const cols = React.useMemo(() => visibleColumns(block), [block]);
  const initialSort = React.useMemo<SortState | null>(() => {
    if (!block.sort) return null;
    const i = block.columns.findIndex((c) => c.key === block.sort?.key);
    return i >= 0 ? { id: `col-${i}`, dir: block.sort.dir } : null;
  }, [block]);
  const [sort, setSort] = React.useState<SortState | null>(initialSort);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const [viewAll, setViewAll] = React.useState(false);
  // A table wider than its frame scrolls inside it, faded on the side with more (PW4-2).
  const rootRef = React.useRef<HTMLDivElement>(null);
  useTableScrollEdges(rootRef, !staticMode, block);

  // D32: the kind view over the rows held (never stored; reset when the data changes).
  const kinds = React.useMemo(() => kindCounts(block), [block]);
  const [kindChoice, setKindChoice] = React.useState<KindChoice>('all');
  React.useEffect(() => setKindChoice('all'), [block]);
  const kindShown = !staticMode && !!kinds && kinds.kinds >= 2;
  const choice: KindChoice = kindShown ? kindChoice : 'all';

  const order = React.useMemo(() => {
    const all = !sort ? block.rows.map((_, i) => i) : sortRows(block.rows, Number(sort.id.slice(4)), sort.dir);
    if (choice === 'all' || !kinds) return all;
    return all.filter((row) => recordKindOfCell(block.rows[row][kinds.at]) === choice);
  }, [block.rows, sort, choice, kinds]);

  // D34: below a 30rem block an event table reads as a list (never in print or paged).
  const width = useBlockWidth(rootRef, !staticMode && !paged && !!kinds);
  const asList = !!kinds && !staticMode && !paged && width !== null && width < EVENT_LIST_BELOW_PX;

  const shown = staticMode ? order : paged ? order.slice((page - 1) * pageSize, page * pageSize) : order.slice(0, INLINE_ROWS);
  const hasCase = cols.some((i) => block.columns[i].type === 'case');

  // Round 14: each row's destination (never in print: paper has no links) and trend.
  const drill = staticMode ? undefined : block.drill;
  const ruleAt = (row: number) => {
    const ref = drill?.[row];
    return isRuleRef(ref) ? ref : null;
  };
  const routeAt = (row: number) => {
    const ref = drill?.[row];
    return ref && !isRuleRef(ref) ? ref : null;
  };
  const hasRoutes = Boolean(drill?.some((r) => r !== null && !isRuleRef(r)));
  // Round 18: each row's raw event (never in print), and the one sheet that shows it.
  const events = staticMode ? undefined : block.event_refs;
  const hasEvents = Boolean(events?.some((r) => r !== null));
  const [openEvent, setOpenEvent] = React.useState<EventRef | null>(null);
  const labelColumn = cols[0];
  // The element a row's click hands over to: its rule link, else its "Open in" link.
  const rowTargets = React.useRef(new Map<number, HTMLElement>());
  const targetRef = (row: number) => (el: HTMLElement | null) => {
    if (el) rowTargets.current.set(row, el);
    else rowTargets.current.delete(row);
  };

  // Review X2: a time column prints "15 Dec 05:25:41" and names its zone once, in its header.
  const timeStyles = React.useMemo(() => {
    const styles = new Map<number, CompactTimeStyle>();
    if (staticMode) return styles;
    block.columns.forEach((column, i) => {
      if (column.type !== 'time') return;
      const style = compactTimeStyle(block.rows.map((row) => row[i]));
      if (style) styles.set(i, style);
    });
    return styles;
  }, [block, staticMode]);
  const headerOf = (i: number): string => {
    const label = block.columns[i].label;
    return timeStyles.has(i) && !/\butc\b/i.test(label) ? `${label} (UTC)` : label;
  };

  // D38: the last text column takes the slack before the table scrolls.
  const slackAt = staticMode
    ? -1
    : [...cols].reverse().find((i) => {
        const type = block.columns[i].type;
        return (type === 'text' || type === undefined) && block.columns[i].key !== RECORD_KIND_COLUMN;
      }) ?? -1;
  const columns: Array<DataTableColumn<number>> = cols.map((i) => {
    const col = block.columns[i];
    const numeric = col.type === 'number' || col.type === 'risk';
    return {
      id: `col-${i}`,
      header: headerOf(i),
      menuLabel: headerOf(i),
      // A printed table has no sort control: its headers are plain text.
      sortable: !staticMode,
      align: col.align ?? (numeric ? 'right' : 'left'),
      headerClassName: staticMode ? undefined : 'px-2',
      className: cn(
        'align-top text-sm',
        !staticMode && 'px-2 py-2.5',
        // The slack column keeps at least 8.5rem and wraps to two lines before the table
        // scrolls; it no longer claims the whole width (`w-full`), which squeezed every
        // other column to its narrowest and wrapped rule and action names even with room
        // to spare (review X2): the table's own layout shares the room by content.
        i === slackAt && 'min-w-[8.5rem] whitespace-normal',
        i !== slackAt && !staticMode && col.type === 'time' && 'whitespace-nowrap',
      ),
      cell: (row: number) => {
        const value = block.rows[row][i] ?? null;
        const rule = i === labelColumn ? ruleAt(row) : null;
        if (rule && typeof value === 'string' && value) {
          // The rule's name opens its sheet (the display-safe label, the exact value in the ref).
          return (
            <span ref={targetRef(row)} className="contents" data-row-target="">
              <AnswerRuleLink target={rule} className="text-xs">
                {value}
              </AnswerRuleLink>
            </span>
          );
        }
        return (
          <TypedCell
            value={value}
            column={col}
            untrusted={columnUntrusted(col, block)}
            staticMode={staticMode}
            caseRef={caseRefs?.[row]}
            slack={i === slackAt}
            timeStyle={timeStyles.get(i) ?? null}
          />
        );
      },
    };
  });
  // Print and exports draw the one plain table (SPEC §4.7.3): the CSV, Word and Excel
  // files carry no trend column, so the printed table carries none either.
  if (!staticMode && block.trend?.some((t) => t !== null)) {
    // The trend reads beside the name it belongs to: right after the label column.
    columns.splice(Math.min(1, columns.length), 0, {
      id: 'trend',
      header: 'Trend',
      menuLabel: 'Trend',
      sortable: false,
      align: 'left',
      className: 'align-top',
      cell: (row: number) => {
        const points = block.trend?.[row];
        return points ? <RowTrend points={points} /> : <span className="sr-only">No trend</span>;
      },
    });
  }
  if (hasRoutes) {
    columns.push({
      id: 'open',
      header: <span className="sr-only">Open</span>,
      menuLabel: 'Open',
      sortable: false,
      align: 'right',
      className: 'w-14 align-top sm:w-12',
      cell: (row: number) => {
        const ref = routeAt(row);
        if (!ref) return null;
        const label = `Open in ${navLabel(ref.page)}: ${String(block.rows[row][labelColumn] ?? '')}`;
        return (
          <span ref={ruleAt(row) ? undefined : targetRef(row)} className="contents" data-row-target="">
            <RefIconLink refValue={ref} label={label} icon={<ListFilter aria-hidden />} />
          </span>
        );
      },
    });
  }
  if (hasEvents) {
    columns.push({
      id: 'event',
      header: <span className="sr-only">Raw event</span>,
      menuLabel: 'Raw event',
      sortable: false,
      align: 'right',
      // Pinned to the right edge, so a wide log table never scrolls its one action away;
      // the cell repaints the row's hover wash itself (as the Logs table's Raw event does).
      // While columns pass under it, a hairline and a fade before it say so (review X2).
      headerClassName: cn('sticky right-0 z-[1] bg-card', STICKY_END_EDGE),
      className: cn(
        'sticky right-0 z-[1] w-14 bg-card px-1 py-1 align-top sm:w-12 [tr:hover>&]:shadow-[inset_0_0_0_100vmax_hsl(var(--muted)/0.4)]',
        STICKY_END_EDGE,
      ),
      cell: (row: number) => {
        const ref = events?.[row];
        if (!ref) return <span className="sr-only">No raw event</span>;
        const label = openRecordLabel(row);
        return (
          <span ref={drill?.[row] ? undefined : targetRef(row)} className="contents" data-row-target="">
            <ViewEventButton label={label} onOpen={() => setOpenEvent(ref)} />
          </span>
        );
      },
    });
  }
  // Review X10: "Open alert: 15 Dec 05:25:41 UTC", by the row's kind and its shown time
  // (an undeclared row, or a table without a Kind column, opens a "record").
  const timeAt = cols.find((i) => block.columns[i].type === 'time');
  const openRecordLabel = (row: number): string => {
    const kind = kinds ? recordKindOfCell(block.rows[row][kinds.at]) : null;
    const noun = kind === 'alert' ? 'alert' : kind === 'event' ? 'event' : 'record';
    const at = timeAt ?? labelColumn;
    const value = block.rows[row][at];
    if (value === null || value === undefined || value === '') return `Open ${noun}`;
    const style = timeAt !== undefined ? timeStyles.get(timeAt) : undefined;
    const text =
      timeAt === undefined ? String(value) : style ? `${formatUtcCompact(String(value), style)} UTC` : formatUtc(String(value));
    return `Open ${noun}: ${text}`;
  };
  const linked = Boolean(drill?.some((r) => r !== null)) || hasEvents;
  const onRowClick = linked
    ? (row: number) => {
        rowTargets.current.get(row)?.querySelector<HTMLElement>('button, a')?.click();
      }
    : undefined;

  if (cols.length === 0) {
    return <p className="text-sm text-muted-foreground">No values to show.</p>;
  }

  const table = (
    <DataTable<number>
      columns={columns}
      rows={shown}
      getRowId={(row) => `r${row}`}
      sort={sort}
      onSortChange={(s) => {
        setSort(s);
        setPage(1);
      }}
      density="compact"
      // On the block's panel: hairline rows and no box of its own (D6).
      surface={staticMode ? undefined : 'panel'}
      ariaLabel={title}
      empty="No rows"
      onRowClick={onRowClick}
      // The rule or "Open in" link in the row is its named control (no second button).
      showRowAction={false}
      {...(paged
        ? {
            page,
            pageSize,
            total: order.length,
            onPageChange: setPage,
            onPageSizeChange: (s: number) => {
              setPageSize(s);
              setPage(1);
            },
            pageSizeOptions: [25, 50, 100],
          }
        : {})}
    />
  );

  const onKind = (next: KindChoice) => {
    setKindChoice(next);
    setPage(1);
    const shownRows = next === 'all' || !kinds ? block.rows.length : kinds.counts[next] ?? 0;
    announce(kindViewAnnouncement(shownRows, block.rows.length, next));
  };
  const kindControl =
    kindShown && kinds ? <KindView counts={kinds.counts} total={block.rows.length} value={choice} onChange={onKind} /> : null;

  return (
    <div
      ref={rootRef}
      className={cn(
        'min-w-0',
        // Bleed to the panel's edges so a sideways scroll reaches them (6.9); the first
        // and last cells sit on the panel's text edges.
        !staticMode && '-mx-[var(--frame-px,0px)] [&_td:first-child]:!ps-[var(--frame-px,0.5rem)] [&_td:last-child]:!pe-[var(--frame-px,0.5rem)] [&_th:first-child]:!ps-[var(--frame-px,0.5rem)] [&_th:last-child]:!pe-[var(--frame-px,0.5rem)]',
        !staticMode && (hasEvents ? TABLE_SCROLL_FADE_STICKY_END : TABLE_SCROLL_FADE),
        // The row whose rule sheet is open stays marked (the RuleLink's own opened tint).
        '[&_tr:has([data-rule-link][aria-current=true])]:bg-primary/10',
        // Only a row with something to open looks clickable: a value the server could not
        // link (a `null` drill) is plain, never a pointer that does nothing.
        '[&_tbody_tr:not(:has([data-row-target]))]:cursor-auto',
      )}
      data-testid="block-table"
      data-static={staticMode || undefined}
    >
      {kindControl ? <div className="px-[var(--frame-px,0px)]">{kindControl}</div> : null}
      {asList ? (
        <div className="px-[var(--frame-px,0px)]">
          <EventList block={block} rows={shown} onOpenEvent={setOpenEvent} />
        </div>
      ) : hasCase && !staticMode ? (
        <CaseHoverArm>{table}</CaseHoverArm>
      ) : (
        table
      )}
      {openEvent ? (
        <React.Suspense fallback={null}>
          <EventSheet eventRef={openEvent} onOpenChange={(open) => (open ? undefined : setOpenEvent(null))} />
        </React.Suspense>
      ) : null}
      {!paged && !staticMode && order.length > INLINE_ROWS ? (
        <div className="mt-1.5 flex items-center justify-between gap-2 px-[var(--frame-px,0px)] text-xs text-muted-foreground">
          <span>
            Showing {INLINE_ROWS} of {order.length} rows
          </span>
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setViewAll(true)}>
            View all {order.length} rows
          </Button>
        </div>
      ) : null}
      {viewAll ? (
        <Dialog open onOpenChange={(o) => setViewAll(o)}>
          <DialogContent className="max-h-[90dvh] w-[min(96vw,72rem)] max-w-none overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>
                {order.length} rows{block.truncated ? ' (the source returned more; this is the bounded set)' : ''}.
              </DialogDescription>
            </DialogHeader>
            {/* The dialog is a modal layer: a rule opened in it opens over it. */}
            <RuleDrillScope layer>
              <TableView block={block} title={title} paged caseRefs={caseRefs} />
            </RuleDrillScope>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

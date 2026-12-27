/**
 * Round 19 (EVT SPEC 5): the Logs explorer, the page an analyst can live in when millions
 * of events a day arrive. One query language (the HUNT-04 filter grammar) over every source
 * that can be browsed; a volume chart with click and drag to zoom; the field sidebar with
 * top values; the one `EventTable` and the one `EventSheet`; paging to 2,000 rows; URL
 * state (`explorer-url.ts`); Live; keyboard use.
 *
 * Smooth by construction (5.13): a refinement (query, window, split, sort) starts a new run
 * whose lanes abort the older run's; the previous rows, chart and fields stay on screen,
 * dimmed, with `aria-busy` and the loading bar, until each part's own answer lands and swaps
 * in place. Rows, the chart and the sidebar have fixed heights, so nothing jumps. Only a
 * first load shows skeletons.
 *
 * Every value, field name and server sentence renders as a text node (#9). A clicked value
 * becomes query text only through `@/lib/query-text`. Nothing goes to a model; every read is
 * on a read-only client and writes the coalesced `logs.searched` audit row on the server.
 */
import * as React from 'react';
import { Keyboard, PanelLeftClose, PanelLeftOpen, SlidersHorizontal } from 'lucide-react';

import { cn } from '@/lib/cn';
import { LOGS_ROWS_MAX, isDroppedLogsError, searchLogs } from '@/lib/api-logs';
import type { LogEventRef } from '@/lib/api-log-event';
import { localZoneName } from '@/lib/time';
import type { NavOpts } from '@/lib/types';
import type { LogExploreRow, LogHistogramSplit, LogQueryEntity, LogQueryParse } from '@/lib/types-logs';
import type { ConditionMode } from '@/lib/query-text';

import { Callout, LoadingBar, LoadingGlyph, PANEL_PADDING_X, Panel } from '@/design-system';
import { ExplainTrigger } from '@/design-system/explain';
import { Button } from '@/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/dialog';
import { SheetTitle } from '@/ui/sheet';
import { SideSheet, SideSheetContent } from '@/ui/side-sheet';
import { useViewerZone } from '@/soc/appearance';
import { answerOrigin, clearAnswerOrigin, type AnswerOrigin } from '@/soc/answer-origin';
import { useDemo } from '@/soc/demo';
import { useOptionalPrefs } from '@/soc/prefs';
import { pageHash, useNavigateOptional } from '@/soc/router';
import { useIsMobile, useMediaQuery } from '@/soc/hooks/useMediaQuery';
import { ColumnsMenu } from '@/soc/components/ColumnsMenu';
import type { ColumnState } from '@/soc/components/DataTable';
import { DemoNotice } from '@/soc/components/DemoNotice';
import { EmptyState } from '@/soc/components/EmptyState';
import { IconButton } from '@/soc/components/IconButton';
import { PageContainer } from '@/soc/components/PageContainer';
import { PageHeader } from '@/soc/components/PageHeader';
import { TourStart } from '@/soc/tours/TourStart';
import { RefreshButton } from '@/soc/components/RefreshButton';
import { RuleSheetScope, useRuleSheet } from '@/soc/components/RuleLink';
import { TimeRangePicker, labelForRange, type RefreshValue, type TimeRange } from '@/soc/components/TimeRangePicker';

import { EventSheet, eventKey } from '../EventSheet';
import { EventTable } from '../EventTable';
import { estimateCellText, measureCellText, sourceColumnWidth, SOURCE_COL_MIN } from './source-width';
import { useElementWidth } from '@/soc/hooks/useElementWidth';
import { EventPhoneList } from '../EventPhoneList';
import {
  DEFAULT_EVENT_COLUMNS,
  FIXED_EVENT_COLUMNS,
  MAX_FIELD_COLUMNS,
  eventColumn,
  fieldOfColumn,
  isFieldColumn,
  type EventColumnId,
  eventTableMinWidth,
  shortSourceName,
} from '../event-columns';
import { useSourceTypes } from '../source-types';
import { addCondition, addText, conjunctAt, removeConjunct, type ComposeResult } from './compose';
import { EntityBand } from './EntityBand';
import { chartNoun, eventWord, eventsText, explainLiveRate, explainPosition, explainTotal, totalText } from './explain';
import { explorerOpts, readExplorerUrl, viewText } from './explorer-url';
import { FieldSidebar } from './FieldSidebar';
import { MAX_WINDOW_DAYS } from './legacy-link';
import {
  LIVE_ASCENDING_REASON,
  LIVE_INTERVAL_MS,
  LIVE_MAX_FAILURES,
  LIVE_TAIL_FIXED_WINDOW_REASON,
  liveKey,
  liveRate,
  prependLive,
  windowEndsNow,
} from './live-tail';
import { QueryBar } from './QueryBar';
import { SourceStrip } from './SourceStrip';
import { useExplorer } from './useExplorer';
import { VolumeChart } from './VolumeChart';
import { RegionLoadingState } from '@/soc/components/RegionLoadingState';

/** The veil over results that a refinement is replacing. */
export const STALE_VEIL = 'pointer-events-none absolute inset-0 z-[1] rounded-md bg-background/45 motion-safe:animate-in motion-safe:fade-in-0';

/** The per-user column state of the Logs table. */
export const LOGS_TABLE_ID = 'logs.events';
/** The viewer's sidebar choice (per browser). */
const SIDEBAR_KEY = 'soc.logs.fields';

/** Logs' time ranges. */
export const LOGS_PRESETS: readonly TimeRange[] = [
  { from: 'now-15m', to: 'now', label: 'Last 15 minutes' },
  { from: 'now-1h', to: 'now', label: 'Last 1 hour' },
  { from: 'now-4h', to: 'now', label: 'Last 4 hours' },
  { from: 'now-24h', to: 'now', label: 'Last 24 hours' },
  { from: 'now-7d', to: 'now', label: 'Last 7 days' },
  { from: 'now-14d', to: 'now', label: 'Last 14 days' },
  { from: 'now-30d', to: 'now', label: 'Last 30 days' },
];
const REFRESH: readonly RefreshValue[] = ['off', 'live'];
/** "Widen to" steps for an empty answer. */
const WIDEN: ReadonlyArray<[string, string]> = [
  ['now-1h', 'now-24h'],
  ['now-15m', 'now-24h'],
  ['now-4h', 'now-24h'],
  ['now-24h', 'now-7d'],
  ['now-7d', 'now-30d'],
  ['now-14d', 'now-30d'],
];

function readSidebarChoice(): boolean | null {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_KEY);
    return raw === 'shown' ? true : raw === 'hidden' ? false : null;
  } catch {
    return null;
  }
}
function writeSidebarChoice(shown: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_KEY, shown ? 'shown' : 'hidden');
  } catch {
    /* a private window: the choice lasts for this visit */
  }
}

/** The height the source strip's chips took last time (per browser, wide and phone apart). */
const STRIP_HEIGHT_KEY = 'soc.logs.strip-height';
/** One line of chips. */
const STRIP_LINE_PX = 28;
export function readStripHeight(phone: boolean): number {
  try {
    const raw = window.localStorage.getItem(`${STRIP_HEIGHT_KEY}.${phone ? 'phone' : 'wide'}`);
    const value = raw === null ? NaN : Number(raw);
    return Number.isFinite(value) && value >= STRIP_LINE_PX && value <= 240 ? value : STRIP_LINE_PX;
  } catch {
    return STRIP_LINE_PX;
  }
}
function writeStripHeight(phone: boolean, height: number): void {
  try {
    window.localStorage.setItem(`${STRIP_HEIGHT_KEY}.${phone ? 'phone' : 'wide'}`, String(Math.round(height)));
  } catch {
    /* a private window: the first answer may move the rows once */
  }
}

/**
 * The table cell's font before a cell is drawn (Round 21 UIG2): the cells' text-xs, three
 * quarters of the root font size, in the page's font, so a viewer's root size and text zoom
 * are followed from the first answer.
 */
function fallbackCellFont(): { font: string; size: number } {
  let root = 16;
  let family = 'sans-serif';
  try {
    const rootSize = Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize);
    if (Number.isFinite(rootSize) && rootSize > 0) root = rootSize;
    family = window.getComputedStyle(document.body).fontFamily || family;
  } catch {
    /* no layout engine: the defaults */
  }
  const size = root * 0.75;
  return { font: `${size}px ${family}`, size };
}

/** "the last 24 hours" or the range's own words. */
export function windowWords(from: string, to: string, zone: 'local' | 'utc'): string {
  const label = labelForRange(from, to, LOGS_PRESETS, zone);
  return /^Last /.test(label) ? `the ${label.charAt(0).toLowerCase()}${label.slice(1)}` : label;
}

/** The visible columns from the per-user state, the copied view and the entity term. */
export function visibleColumns(state: ColumnState | undefined, view: EventColumnId[] | null, entity: boolean): EventColumnId[] {
  if (view) return view;
  const hidden = new Set(state?.hidden ?? []);
  const order = (state?.order ?? []).filter(
    (id) => (FIXED_EVENT_COLUMNS as readonly string[]).includes(id) || isFieldColumn(id),
  ) as EventColumnId[];
  const defaults = DEFAULT_EVENT_COLUMNS.filter((id) => !order.includes(id));
  let out = [...order, ...defaults].filter((id) => !hidden.has(id));
  // Optional fixed columns appear only when the person turned them on (they are in order).
  out = out.filter((id) => DEFAULT_EVENT_COLUMNS.includes(id) || order.includes(id));
  if (entity && !out.includes('matched_as')) {
    // Matched as takes the default Rule column's room, so Message stays in view; a Rule
    // column the person placed stays.
    if (!order.includes('rule')) out = out.filter((id) => id !== 'rule');
    const at = Math.max(0, out.indexOf('message'));
    out = [...out.slice(0, at), 'matched_as', ...out.slice(at)];
  }
  return out.length ? out : [...DEFAULT_EVENT_COLUMNS];
}

/** The columns while the event is open beside the list (wide screens): the sheet covers the rest. */
export const BESIDE_SHEET_COLUMNS: readonly EventColumnId[] = ['time', 'level', 'host', 'message'];
/** From this width the event sheet sits beside the list (`ui/side-sheet`, inspector). */
const BESIDE_SHEET_QUERY = '(min-width: 1280px)';
/** The `record` sheet's width (`ui/sheet`, 35rem), kept clear on the list's right. */
const BESIDE_SHEET_PAD = 'pr-[35rem]';

/** Focus the table's tab stop (the keyboard's row, else the first row) or the phone list's first event. */
export function focusResults(): boolean {
  const target =
    document.querySelector<HTMLElement>('[data-testid="logs-table"] [data-event-open][tabindex="0"]') ??
    document.querySelector<HTMLElement>('[data-testid="logs-table"] [data-event-open]') ??
    document.querySelector<HTMLElement>('[data-testid="event-phone-list"] button');
  target?.focus();
  return Boolean(target);
}

/** The keys of the `?` list. */
const KEYS: ReadonlyArray<[string, string]> = [
  ['/', 'Focus the query'],
  ['g', 'Go to the results (the first row, or the row last used)'],
  ['?', 'Show these keys'],
  ['j or Down, k or Up', 'Next or previous row'],
  ['Right, Left', "Move between a row's time and its rule"],
  ['Enter or o', 'Open the event'],
  ['[ and ]', 'Previous or next event, with the event open'],
  ['f and F', 'Filter for or out the focused field of the event'],
  ['c', 'Add the focused field as a column'],
  ['Escape', 'Close the innermost layer'],
  ['Shift+L', 'Turn Live on or off'],
];

export interface LogsExplorerProps {
  /** NavOpts to read instead of the router's (an embed or a test). */
  opts?: NavOpts;
}

interface OpenEvent {
  ref: LogEventRef;
  hint: LogExploreRow | null;
  index: number | null;
}

export function LogsExplorer({ opts }: LogsExplorerProps) {
  const navigate = useNavigateOptional();
  const zone = useViewerZone();
  const ianaZone = zone === 'utc' ? 'UTC' : localZoneName();
  const demo = useDemo();
  // The per-user column state lives in the prefs provider (absent in an embed: kept here).
  const prefs = useOptionalPrefs();
  const [localColumns, setLocalColumns] = React.useState<ColumnState | undefined>(undefined);
  const isPhone = useIsMobile();
  // Below 640px the header leaves out Shortcuts (UIG2-D8), by the query Audit uses.
  const smallScreen = useMediaQuery('(max-width: 639.98px)');
  const stripRef = React.useRef<HTMLDivElement>(null);
  const stripReserve = React.useMemo(() => readStripHeight(isPhone), [isPhone]);
  const wide = useMediaQuery('(min-width: 1400px)');
  const besideSheet = useMediaQuery(BESIDE_SHEET_QUERY);
  const sourceTypes = useSourceTypes();
  const ruleSheet = useRuleSheet();
  const queryRef = React.useRef<HTMLInputElement | null>(null);
  const tableRegion = React.useRef<HTMLDivElement | null>(null);

  const defaults = React.useMemo(() => ({ from: demo.active ? 'now-24h' : 'now-1h', to: 'now' }), [demo.active]);
  const url = React.useMemo(() => readExplorerUrl(opts, defaults, Date.now(), zone), [opts, defaults, zone]);

  // The legacy keys are rewritten once into `q`, replacing the entry (no Back step).
  const [droppedNote, setDroppedNote] = React.useState(false);
  React.useEffect(() => {
    if (!url.rewrite) return;
    setDroppedNote(url.rewrite.dropped);
    try {
      window.history.replaceState(window.history.state, '', pageHash('logs', url.rewrite.opts));
    } catch {
      /* a sandboxed frame: the state below is already right */
    }
  }, [url.rewrite]);

  const [applied, setApplied] = React.useState(() => ({ q: url.q, from: url.from, to: url.to }));
  React.useEffect(() => {
    setApplied((prev) => (prev.q === url.q && prev.from === url.from && prev.to === url.to ? prev : { q: url.q, from: url.from, to: url.to }));
  }, [url.q, url.from, url.to]);
  const [draft, setDraft] = React.useState(applied.q);
  React.useEffect(() => setDraft(applied.q), [applied.q]);
  const [parse, setParse] = React.useState<LogQueryParse | null>(null);
  const [sort, setSort] = React.useState<'desc' | 'asc'>(url.view?.sort ?? 'desc');
  const [split, setSplit] = React.useState<LogHistogramSplit>('level');
  const [retry, setRetry] = React.useState(0);
  const [zoomStack, setZoomStack] = React.useState<TimeRange[]>([]);
  const [note, setNote] = React.useState('');
  const [refresh, setRefresh] = React.useState<RefreshValue>('off');
  const refreshRef = React.useRef(refresh);
  refreshRef.current = refresh;
  const [keysOpen, setKeysOpen] = React.useState(false);
  // The keys dialog has no Radix trigger, so it hands focus back itself: to Shortcuts when that
  // opened it, to whatever held focus when `?` did.
  const keysReturnRef = React.useRef<HTMLElement | null>(null);
  const [fieldsSheet, setFieldsSheet] = React.useState(false);
  const [sidebarChoice, setSidebarChoice] = React.useState<boolean | null>(() => readSidebarChoice());
  const [open, setOpen] = React.useState<OpenEvent | null>(() => (url.ev ? { ref: url.ev, hint: null, index: null } : null));
  const [origin] = React.useState<AnswerOrigin | null>(() => (url.rewrite ? answerOrigin() : null));

  // Columns: the per-user state (`logs.events`), or a copied link's view for this visit.
  const columnState = prefs ? prefs.tableColumns(LOGS_TABLE_ID) : localColumns;
  const [viewOverride, setViewOverride] = React.useState<EventColumnId[] | null>(url.view?.columns ?? null);
  const baseColumns = React.useMemo(() => visibleColumns(columnState, viewOverride, false), [columnState, viewOverride]);
  const fieldColumns = React.useMemo(() => baseColumns.filter(isFieldColumn).map(fieldOfColumn), [baseColumns]);
  // The sidebar stays mounted while an event is open (hidden), so its search, its expanded
  // field and its counts survive the sheet, and the layout never switches between row and
  // column on open and close.
  const sidebarEnabled = !isPhone && (sidebarChoice ?? wide);
  const sidebarShown = sidebarEnabled && open === null;

  const reads = useExplorer({
    q: applied.q,
    from: applied.from,
    to: applied.to,
    sort,
    fieldColumns,
    split,
    zone,
    ianaZone,
    fieldsWanted: sidebarEnabled || fieldsSheet,
    retry,
  });
  const { search, chart, rows, run, setRows } = reads;
  const ranQuery = search.data?.query ?? null;
  // What the status line and the chart count in: records under the Kind split, alerts when the
  // query that ran keeps only alerts (an alerts answer's Open in Logs, ruling INT-R11), else events.
  const noun = chartNoun(split, ranQuery);
  const entity =
    ranQuery?.entity && typeof (ranQuery.entity as LogQueryEntity).value === 'string' ? (ranQuery.entity as LogQueryEntity) : null;
  const columns = React.useMemo(() => visibleColumns(columnState, viewOverride, Boolean(entity)), [columnState, viewOverride, entity]);
  // With the event open beside the list, the list keeps its readable columns clear of the sheet.
  const sheetBeside = open !== null && besideSheet && !isPhone;
  const tableColumns = React.useMemo<EventColumnId[]>(
    () => (sheetBeside ? [...BESIDE_SHEET_COLUMNS] : columns),
    [sheetBeside, columns],
  );
  const sources = React.useMemo(() => search.data?.sources ?? [], [search.data]);
  // Remember the chips' height for the next visit's first draw.
  React.useEffect(() => {
    if (!sources.length) return;
    const chips = stripRef.current?.querySelector('ul[aria-label="Sources searched"]');
    const height = chips?.getBoundingClientRect().height ?? 0;
    if (height > 0) writeStripHeight(isPhone, height);
  }, [sources, isPhone]);
  // The Source column fits the searched sources' names (Round 21 UIG2-D16): it follows the
  // strip's source list, not each answer's rows, so it holds across searches of the same sources.
  const regionWidth = useElementWidth(tableRegion);
  // Keyed on the names' text, so an answer naming the same sources keeps the same list.
  const sourceKey = sources.map((s) => shortSourceName(s.source_name || s.source_id)).join('\u001f');
  const sourceNames = React.useMemo(() => (sourceKey ? sourceKey.split('\u001f') : []), [sourceKey]);
  // The font of a rendered body cell (else the table), read once per page visit after a commit
  // has drawn one: during render the first answer's table is not in the page yet. A layout
  // effect, so the corrected width is drawn before the first paint of the table.
  const [cellFont, setCellFont] = React.useState<{ font: string; size: number } | null>(null);
  React.useLayoutEffect(() => {
    if (cellFont || typeof window === 'undefined') return;
    // A selector list answers in document order, which puts the table before its cells: ask
    // for a body cell first.
    const region = tableRegion.current;
    const cell = region?.querySelector('[data-testid="logs-table"] td') ?? region?.querySelector('[data-testid="logs-table"]');
    if (!cell) return;
    const style = window.getComputedStyle(cell);
    const size = Number.parseFloat(style.fontSize);
    if (!style.fontFamily || !Number.isFinite(size) || size <= 0) return;
    // Built from the longhands: the computed `font` shorthand reads empty when a longhand it
    // cannot spell is set, as the time cell's tabular figures are.
    setCellFont({ font: `${style.fontStyle || 'normal'} ${style.fontWeight || '400'} ${size}px ${style.fontFamily}`, size });
    // Each answer and each layout may be the first commit with a table in it.
  }, [cellFont, search.data, isPhone]);
  const widthCache = React.useRef(new Map<string, number>());
  const sourceWidth = React.useMemo(() => {
    if (!tableColumns.includes('source') || !sourceNames.length) return SOURCE_COL_MIN;
    const font = cellFont ?? fallbackCellFont();
    const measure = (text: string) => {
      const key = `${font.font}\u001f${text}`;
      const hit = widthCache.current.get(key);
      if (hit !== undefined) return hit;
      const width = measureCellText(text, font.font) ?? estimateCellText(text, font.size);
      widthCache.current.set(key, width);
      return width;
    };
    const others = tableColumns.filter((id) => id !== 'source');
    // One pixel of slack: the measured width is rounded, so it can read up to half a pixel wide.
    const available = regionWidth === null ? null : regionWidth - eventTableMinWidth(others) - 1;
    return sourceColumnWidth(sourceNames, available, measure);
  }, [sourceNames, regionWidth, tableColumns, cellFont]);
  const columnWidths = React.useMemo(() => ({ source: sourceWidth }), [sourceWidth]);
  const scaleMaxBySource = React.useMemo(() => {
    const out: Record<string, number> = {};
    for (const s of sources) out[s.source_id] = s.scale_max ?? 100;
    return out;
  }, [sources]);

  const commit = React.useCallback(
    (next: { q: string; from: string; to: string }) => {
      setApplied(next);
      setDroppedNote(false);
      setOpen(null);
      navigate('logs', explorerOpts(next));
    },
    [navigate],
  );
  const runQuery = React.useCallback(
    (text: string) => {
      if (text === applied.q) setRetry((n) => n + 1);
      else commit({ ...applied, q: text });
    },
    [applied, commit],
  );
  const tryAgain = React.useCallback(() => setRetry((n) => n + 1), []);

  // Composition (5.2a): the bar's text when its latest parse is for it and clean,
  // otherwise the query that last ran.
  const composeBase = (): [string, LogQueryParse | null] => {
    const clean = parse && parse.q === draft && !(parse.issues ?? []).some((i) => (i.severity ?? 'error') === 'error');
    return clean ? [draft, parse] : [ranQuery?.q ?? applied.q, ranQuery];
  };
  const applyCompose = (result: ComposeResult) => {
    if (result.kind === 'unchanged') setNote('This filter is already in the query.');
    else if (result.kind === 'changed') {
      setNote('');
      setDraft(result.text);
      runQuery(result.text);
    }
  };
  const onFilter = (field: string, value: string, mode: ConditionMode) => {
    const [base, p] = composeBase();
    applyCompose(addCondition(base, p, field, value, mode));
  };
  const onExists = (field: string) => {
    const [base, p] = composeBase();
    applyCompose(addText(base, p, `${field}:*`));
  };
  const removeEntity = () => {
    if (!entity || !ranQuery) return;
    const index = conjunctAt(ranQuery, entity.start, entity.end);
    if (index < 0) return;
    const text = removeConjunct(ranQuery.q, ranQuery, index);
    setDraft(text);
    runQuery(text);
  };

  // Columns.
  const saveColumns = (state: ColumnState) => {
    setViewOverride(null);
    if (prefs) void prefs.updateTableColumns(LOGS_TABLE_ID, state);
    else setLocalColumns(state);
  };
  const addColumn = (path: string) => {
    const id = `field:${path}` as EventColumnId;
    if (columns.includes(id) || fieldColumns.length >= MAX_FIELD_COLUMNS) return;
    saveColumns({ ...(columnState ?? {}), order: [...columns.filter((c) => c !== 'matched_as' || !entity), id], hidden: columnState?.hidden });
  };
  const removeColumn = (path: string) => {
    const id = `field:${path}`;
    saveColumns({ ...(columnState ?? {}), order: columns.filter((c) => c !== id && (c !== 'matched_as' || !entity)) });
  };
  const menuColumns = React.useMemo(
    () => [...FIXED_EVENT_COLUMNS, ...fieldColumns.map((f) => `field:${f}` as EventColumnId)].map((id) => ({ id, label: eventColumn(id).label, lockVisible: id === 'time' })),
    [fieldColumns],
  );
  const menuState = React.useMemo<ColumnState>(
    () => ({ order: columns, hidden: menuColumns.map((c) => c.id).filter((id) => !columns.includes(id as EventColumnId)) }),
    [columns, menuColumns],
  );

  // The window.
  const rangeLabel = labelForRange(applied.from, applied.to, LOGS_PRESETS, zone);
  const range: TimeRange = { from: applied.from, to: applied.to, label: rangeLabel };
  const onRange = (next: TimeRange) => {
    setZoomStack([]);
    commit({ ...applied, from: next.from, to: next.to });
  };
  const onZoom = (fromMs: number, toMs: number) => {
    setZoomStack((stack) => [...stack, range]);
    commit({ ...applied, from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString() });
  };
  const zoomBack = zoomStack.length
    ? {
        label: `Back to ${zoomStack[zoomStack.length - 1].label}`,
        onClick: () => {
          const prev = zoomStack[zoomStack.length - 1];
          setZoomStack((stack) => stack.slice(0, -1));
          commit({ ...applied, from: prev.from, to: prev.to });
        },
      }
    : null;
  const words = windowWords(applied.from, applied.to, zone);

  // Open events: the sheet beside the list; the open row stays marked.
  const openRow = (row: LogExploreRow, index: number) => {
    const ref: LogEventRef = { source_id: row.source_id, id: row.id, index: row.index ?? null };
    setOpen({ ref, hint: row, index });
    try {
      window.history.replaceState(window.history.state, '', pageHash('logs', explorerOpts(applied, { ev: eventKey(ref) })));
    } catch {
      /* the sheet still opens */
    }
  };
  // The row whose event was open last: focus returns to it when the sheet closes, even after
  // Prev and Next moved far from the row that opened it (the table keeps it drawn).
  const lastOpenIndex = React.useRef<number | null>(null);
  React.useEffect(() => {
    if (open) lastOpenIndex.current = open.index ?? null;
  }, [open]);
  const focusQueryOnClose = React.useRef(false);
  const returnFocusToRow = (event: Event) => {
    if (focusQueryOnClose.current) {
      focusQueryOnClose.current = false;
      if (queryRef.current) {
        event.preventDefault();
        queryRef.current.focus();
        return;
      }
    }
    const index = lastOpenIndex.current;
    const button =
      index === null ? null : document.querySelector<HTMLElement>(`[data-testid="logs-table"] [data-event-open="${index}"]`);
    if (!button) return;
    event.preventDefault();
    button.focus();
  };
  const closeSheet = (isOpen: boolean) => {
    if (isOpen) return;
    setOpen(null);
    try {
      window.history.replaceState(window.history.state, '', pageHash('logs', explorerOpts(applied)));
    } catch {
      /* nothing to undo */
    }
  };
  const step = (delta: number) => {
    if (!open || open.index === null) return;
    const next = open.index + delta;
    const row = rows[next];
    if (row) openRow(row, next);
  };

  // Live (5.9). It follows the newest events, so it runs on a window that ends now and with
  // the rows Newest first; otherwise the reason shows beside the picker.
  const live = refresh === 'live';
  const liveReason = !windowEndsNow(applied.to) ? LIVE_TAIL_FIXED_WINDOW_REASON : sort === 'asc' ? LIVE_ASCENDING_REASON : null;
  const liveAllowed = liveReason === null;
  const [liveNote, setLiveNote] = React.useState<string | null>(null);
  const askLive = React.useCallback(
    (value: RefreshValue) => {
      if (value !== 'live' || liveReason === null) {
        setLiveNote(null);
        setRefresh(value);
      } else {
        setLiveNote(liveReason);
      }
    },
    [liveReason],
  );
  // Turning to Oldest first or a fixed window while Live runs turns it off and says why.
  React.useEffect(() => {
    if (refresh === 'live' && liveReason) {
      setRefresh('off');
      setLiveNote(liveReason);
    }
  }, [refresh, liveReason]);
  const [livePaused, setLivePaused] = React.useState(false);
  const [rowFocusPaused, setRowFocusPaused] = React.useState(false);
  const [liveState, setLiveState] = React.useState<{ failures: number; gap: { after: number; count: number; relation: string; from: string; to: string } | null; dropped: boolean; rate: { count: number; seconds: number } | null; waiting: number }>({
    failures: 0,
    gap: null,
    dropped: false,
    rate: null,
    waiting: 0,
  });
  // The rows Live just added flash once (not with reduced motion).
  const [flashKeys, setFlashKeys] = React.useState<ReadonlySet<string> | null>(null);
  React.useEffect(() => {
    if (!flashKeys) return undefined;
    const timer = window.setTimeout(() => setFlashKeys(null), 1_500);
    return () => window.clearTimeout(timer);
  }, [flashKeys]);
  // Live waits while the person reads: the pointer on the rows, a row focused, an event or a
  // rule open. While it waits it only counts the new events, so the pause line can say how many.
  const paused = livePaused || rowFocusPaused || open !== null || ruleSheet.isOpen;
  const pausedRef = React.useRef(paused);
  pausedRef.current = paused;
  React.useEffect(() => {
    if (!paused) setLiveState((prev) => (prev.waiting ? { ...prev, waiting: 0 } : prev));
  }, [paused]);
  // A focused row pauses Live too (a keyboard reader), until focus leaves the rows.
  React.useEffect(() => {
    const region = tableRegion.current;
    if (!region || !live) return undefined;
    const ROWS = '[data-testid="logs-table"] tbody, [data-testid="event-phone-list"]';
    const onIn = (event: FocusEvent) => {
      if ((event.target as HTMLElement | null)?.closest(ROWS)) setRowFocusPaused(true);
    };
    const onOut = (event: FocusEvent) => {
      const next = event.relatedTarget as HTMLElement | null;
      if (!next || !next.closest(ROWS)) setRowFocusPaused(false);
    };
    region.addEventListener('focusin', onIn);
    region.addEventListener('focusout', onOut);
    return () => {
      region.removeEventListener('focusin', onIn);
      region.removeEventListener('focusout', onOut);
    };
  }, [live]);
  const rowsRef = React.useRef(rows);
  rowsRef.current = rows;
  React.useEffect(() => {
    if (!live || !liveAllowed || search.phase !== 'ready') return undefined;
    let controller: AbortController | null = null;
    const tick = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const held = rowsRef.current;
      const newest = held.reduce((max, r) => Math.max(max, r.ts_ms || 0), 0) || run.nowMs;
      const since = new Date(newest).toISOString();
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      const started = Date.now();
      const waiting = pausedRef.current;
      searchLogs(
        { q: run.q, from: since, to: 'now', lane: 'live', sort: 'desc', size: waiting ? 1 : 200, since, columns: waiting ? [] : fieldColumns },
        signal,
      )
        .then((res) => {
          const fresh = res.rows ?? [];
          if (waiting) {
            // Paused: count only. The rows held at the newest instant are already on screen.
            const atNewest = held.filter((r) => r.ts_ms === newest).length;
            const count = Math.max(0, (res.newer?.count ?? fresh.length) - atNewest);
            setLiveState((prev) => ({ ...prev, failures: 0, waiting: count }));
            return;
          }
          const merged = prependLive(held, fresh);
          const newer = res.newer?.count ?? fresh.length;
          const oldestNew = fresh.length ? Math.min(...fresh.map((r) => r.ts_ms)) : null;
          setRows(merged.rows);
          if (merged.added) setFlashKeys(new Set(merged.rows.slice(0, merged.added).map(liveKey)));
          setLiveState((prev) => ({
            failures: 0,
            dropped: prev.dropped || merged.dropped > 0,
            rate: { count: merged.added, seconds: Math.max(1, (Date.now() - started + LIVE_INTERVAL_MS) / 1000) },
            waiting: 0,
            gap:
              newer > fresh.length && merged.added > 0 && oldestNew !== null
                ? { after: merged.added - 1, count: newer - fresh.length, relation: res.newer?.relation ?? 'eq', from: since, to: new Date(oldestNew).toISOString() }
                : prev.gap && merged.added > 0
                  ? { ...prev.gap, after: prev.gap.after + merged.added }
                  : prev.gap,
          }));
        })
        .catch((error: unknown) => {
          if (isDroppedLogsError(error, signal)) return;
          setLiveState((prev) => ({ ...prev, failures: prev.failures + 1 }));
        });
    };
    const timer = window.setInterval(tick, LIVE_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
      controller?.abort();
    };
  }, [live, liveAllowed, search.phase, run, setRows, fieldColumns]);
  React.useEffect(() => {
    if (liveState.failures >= LIVE_MAX_FAILURES) setRefresh('off');
  }, [liveState.failures]);
  React.useEffect(() => {
    setLiveState({ failures: 0, gap: null, dropped: false, rate: null, waiting: 0 });
    setLiveNote(null);
  }, [run]);

  // Page keys (5.11): `/`, `?` and Shift+L, never while typing or with a modifier held.
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [data-sheet-kind]')) return;
      if (event.key === '/') {
        event.preventDefault();
        queryRef.current?.focus();
      } else if (event.key === 'g') {
        if (focusResults()) event.preventDefault();
      } else if (event.key === '?') {
        event.preventDefault();
        const active = document.activeElement;
        keysReturnRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
        setKeysOpen(true);
      } else if (event.key === 'L' && event.shiftKey) {
        event.preventDefault();
        askLive(refreshRef.current === 'live' ? 'off' : 'live');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [askLive]);

  const noSources = search.phase === 'error' && search.code === 'logs_no_sources';
  const searched = sources.filter((s) => !s.skipped);
  const failed = searched.filter((s) => s.ok === false || s.error || s.left_out_after);
  const allFailed = search.phase === 'ready' && searched.length > 0 && failed.length === searched.length;
  const firstLoad = search.data === null && search.phase === 'loading';
  // Held from the very first draw (before the search starts), never after an error.
  const stripPending = search.data === null && search.phase !== 'error';
  const refining = reads.refining;
  const total = search.data?.total ?? null;
  const chartTotal = chart.data?.total ?? null;
  // "At least 10,000" until the chart's exact count lands.
  const shownTotal = total?.relation === 'gte' && chartTotal?.relation === 'eq' && !chart.phase.startsWith('load') ? chartTotal : total;
  const leftOut = sources.filter((s) => s.left_out_after);
  const moreCode = reads.more.code;

  const header = (
    <PageHeader
      title="Logs"
      help="Search every event your sources hold. Values are source data, shown as text."
      helpFooter={<TourStart tour="logs" variant="help-tip" />}
      controls={
        // Round 21 UIG2 (H1, UIG2-D21): 32px controls, so the title sits where every page's
        // does; the shared RefreshButton (UIL L6: it turns only after its own press).
        <div className="flex flex-wrap items-center gap-1.5">
          <TimeRangePicker
            value={range}
            onChange={onRange}
            presets={LOGS_PRESETS}
            calendar
            custom
            showCodes
            chrome="command"
            size="sm"
            refresh={liveAllowed ? refresh : 'off'}
            onRefreshChange={askLive}
            refreshOptions={REFRESH}
            zone={zone}
          />
          <RefreshButton display="icon" label="Refresh results" onClick={tryAgain} refreshing={search.phase === 'loading'} />
        </div>
      }
      actions={
        origin ? (
          // H2: it opens another page, so outline.
          <Button asChild variant="outline" size="sm">
            <a href={origin.hash} onClick={() => clearAnswerOrigin()}>
              Back to the answer
            </a>
          </Button>
        ) : undefined
      }
      menu={
        // H3 and UIG2-D8: a visible word, from 640px only (a phone has no keyboard, and no
        // empty slot is drawn there).
        smallScreen ? undefined : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5"
            aria-keyshortcuts="?"
            aria-haspopup="dialog"
            onClick={(event) => {
              keysReturnRef.current = event.currentTarget;
              setKeysOpen(true);
            }}
          >
            <Keyboard aria-hidden />
            Shortcuts
          </Button>
        )
      }
    />
  );

  const statusLine = (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm" data-testid="logs-status" aria-live="polite">
      <span className="font-medium tabular-nums text-foreground">
        {search.data ? (
          <ExplainTrigger explanation={explainTotal(shownTotal, sources, words, noun)}>{eventsText(shownTotal, noun)}</ExplainTrigger>
        ) : (
          `Counting ${noun}`
        )}
      </span>
      {refining ? <span className="text-muted-foreground">Searching</span> : null}
      <span className="text-muted-foreground" aria-hidden>
        ·
      </span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 px-2"
        onClick={() => setSort((s) => (s === 'desc' ? 'asc' : 'desc'))}
        aria-label={sort === 'desc' ? 'Newest first. Change to oldest first' : 'Oldest first. Change to newest first'}
      >
        {sort === 'desc' ? 'Newest first' : 'Oldest first'}
      </Button>
      {rows.length ? (
        <>
          <span className="text-muted-foreground" aria-hidden>
            ·
          </span>
          <span className="tabular-nums text-muted-foreground">
            <ExplainTrigger explanation={explainPosition(1, rows.length, shownTotal, sort)}>
              {`Rows 1 to ${rows.length.toLocaleString('en-US')} of ${totalText(shownTotal)}`}
            </ExplainTrigger>
          </span>
        </>
      ) : null}
      <span className="ml-auto flex items-center gap-1">
        {!isPhone ? (
          <IconButton
            label={sidebarShown ? 'Hide fields' : 'Show fields'}
            variant="ghost"
            size="sm"
            onClick={() => {
              const next = !sidebarShown;
              setSidebarChoice(next);
              writeSidebarChoice(next);
            }}
          >
            {sidebarShown ? <PanelLeftClose className="size-4" aria-hidden /> : <PanelLeftOpen className="size-4" aria-hidden />}
          </IconButton>
        ) : (
          <Button type="button" variant="outline" size="sm" className="h-7 gap-1.5 px-2" onClick={() => setFieldsSheet(true)}>
            <SlidersHorizontal className="size-3.5" aria-hidden />
            Fields
          </Button>
        )}
        {isPhone ? null : <ColumnsMenu columns={menuColumns} state={menuState} onChange={saveColumns} />}
      </span>
    </div>
  );

  const liveLine =
    live && liveAllowed ? (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground" data-testid="logs-live" aria-live="polite">
        {paused ? (
          <>
            <span data-testid="logs-live-paused">
              {`Live paused while you read.${
                liveState.waiting ? ` ${liveState.waiting.toLocaleString('en-US')} new ${eventWord(liveState.waiting)}.` : ''
              }`}
            </span>
            {livePaused || rowFocusPaused ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs"
                onClick={() => {
                  setLivePaused(false);
                  setRowFocusPaused(false);
                }}
              >
                Resume
              </Button>
            ) : null}
          </>
        ) : liveState.failures > 0 ? (
          <span>Live could not refresh. It tries again in 5 seconds.</span>
        ) : liveState.rate ? (
          <span>
            {'Live: '}
            <ExplainTrigger
              explanation={explainLiveRate(
                liveState.rate.count,
                liveState.rate.seconds,
                liveRate(liveState.rate.count, liveState.rate.seconds),
              )}
            >
              {`about ${liveRate(liveState.rate.count, liveState.rate.seconds)} events a second`}
            </ExplainTrigger>
            .
          </span>
        ) : (
          <span>Live is on. New events appear at the top every 5 seconds.</span>
        )}
        {liveState.dropped ? <span>Older rows left the list while Live was on.</span> : null}
      </div>
    ) : refresh === 'off' && liveState.failures >= LIVE_MAX_FAILURES ? (
      <p className="text-xs text-muted-foreground">Live stopped because the sources did not answer. Turn it on again to retry.</p>
    ) : liveNote ? (
      <p className="text-xs text-muted-foreground" data-testid="logs-live-reason" role="status">
        {liveNote}
      </p>
    ) : null;

  const gap = liveState.gap
    ? {
        afterIndex: liveState.gap.after,
        content: (
          <span className="flex flex-wrap items-center gap-2">
            {`${liveState.gap.relation === 'gte' ? 'At least ' : ''}${liveState.gap.count.toLocaleString('en-US')} ${eventWord(liveState.gap.count)} between these rows ${liveState.gap.count === 1 && liveState.gap.relation !== 'gte' ? 'is' : 'are'} not shown.`}
            <button
              type="button"
              className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                const g = liveState.gap;
                if (!g) return;
                setRefresh('off');
                commit({ ...applied, from: g.from, to: g.to });
              }}
            >
              Show them
            </button>
          </span>
        ),
      }
    : null;

  const table = isPhone ? (
    // Flush in the results panel as the table is (UIG2-D15): no card of its own inside it.
    <EventPhoneList flush rows={rows} caption="Events matching the query" onOpenEvent={openRow} scaleMaxBySource={scaleMaxBySource} />
  ) : (
    <EventTable
      rows={rows}
      // Flush in the results panel (UIG2-D15): the panel draws the surface.
      className="rounded-none border-0 bg-transparent"
      columnWidths={columnWidths}
      columns={tableColumns}
      caption="Events matching the query"
      onOpenEvent={openRow}
      openIndex={open?.index ?? null}
      flashKeys={flashKeys}
      scaleMaxBySource={scaleMaxBySource}
      ruleOrigin="Logs"
      ruleWindow={{ from: applied.from, to: applied.to, label: rangeLabel }}
      gap={gap}
      data-testid="logs-table"
    />
  );

  const emptyBody = (() => {
    if (noSources) {
      return (
        <EmptyState
          title="No source to search"
          description="Add a log source in Sources. Logs then searches every source that can be browsed."
          action={
            <Button asChild size="sm">
              <a href={pageHash('sources')}>Open Sources</a>
            </Button>
          }
        />
      );
    }
    if (allFailed && !rows.length) {
      return (
        <EmptyState
          state="error"
          title="The sources did not answer"
          description="None of the sources answered this search. Each source above says why."
          action={
            <Button size="sm" onClick={tryAgain}>
              Try again
            </Button>
          }
        />
      );
    }
    if (search.phase === 'error' && !search.data) {
      return (
        <EmptyState
          state="error"
          title="The search could not run"
          description={search.error ?? 'The search could not run.'}
          action={
            <Button size="sm" onClick={tryAgain}>
              Try again
            </Button>
          }
        />
      );
    }
    if (search.phase === 'ready' && !rows.length) {
      const widen = WIDEN.find(([from]) => from === applied.from && applied.to === 'now')?.[1];
      const widenLabel = widen ? LOGS_PRESETS.find((p) => p.from === widen)?.label : null;
      return (
        <EmptyState
          title="No events match"
          description={`Nothing in ${words} matches this query.`}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {widen && widenLabel ? (
                <Button size="sm" onClick={() => commit({ ...applied, from: widen, to: 'now' })}>
                  {`Widen to ${widenLabel.replace(/^Last /, 'the last ')}`}
                </Button>
              ) : null}
              {applied.q ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setDraft('');
                    commit({ ...applied, q: '' });
                  }}
                >
                  Clear query
                </Button>
              ) : null}
            </div>
          }
        />
      );
    }
    return null;
  })();

  const sidebarProps = {
    catalog: reads.catalog.data,
    catalogFailed: reads.catalog.phase === 'error',
    shown: reads.shownFields.data,
    total: chartTotal?.relation === 'eq' ? chartTotal : total,
    selected: fieldColumns,
    base: search.data ? { q: reads.run.q, from: reads.run.fromIso, to: reads.run.toIso, now_ms: reads.run.nowMs } : null,
    onAddColumn: addColumn,
    onRemoveColumn: removeColumn,
    onFilter,
    onExists,
  };
  // The phone's Fields sheet keeps the sidebar's own heading; on the wide screen's panel the
  // panel's title names it.
  const sidebarInPanel = <FieldSidebar {...sidebarProps} heading={false} />;
  const sidebar = <FieldSidebar {...sidebarProps} />;

  return (
    <PageContainer variant="wide">
      <RuleSheetScope host={ruleSheet}>
        {/* With an event open beside the list (wide screens), the page keeps clear of the sheet. */}
        <div className={cn('flex min-w-0 flex-col gap-3', sheetBeside && BESIDE_SHEET_PAD)} data-testid="logs-explorer">
          {header}
          {demo.active ? (
            <DemoNotice>
              these are seeded events over the 14 days before the Demo started, so Logs opens on the last 24 hours. Nothing
              here is polled into cases.
            </DemoNotice>
          ) : null}
          {url.requestedFrom ? (
            <p className="text-xs text-muted-foreground" data-testid="logs-window-narrowed">
              {`Logs reads at most ${MAX_WINDOW_DAYS} days, so this shows the last ${MAX_WINDOW_DAYS} days of the linked window.`}
            </p>
          ) : null}
          {droppedNote ? <p className="text-xs text-muted-foreground">Part of this link could not be turned into a query.</p> : null}
          <QueryBar
            value={draft}
            onChange={setDraft}
            onSubmit={runQuery}
            parse={parse}
            onParse={setParse}
            runIssues={reads.issues}
            lastRanQ={reads.lastRanQ}
            catalog={reads.catalog.data}
            catalogFailed={reads.catalog.phase === 'error'}
            window={search.data ? { from: reads.run.fromIso, to: reads.run.toIso, now_ms: reads.run.nowMs } : null}
            inputRef={queryRef}
          />
          <button
            type="button"
            className="sr-only focus:not-sr-only focus:w-fit focus:rounded-sm focus:px-2 focus:py-1 focus:text-sm focus:text-primary focus:outline-none focus:ring-2 focus:ring-ring"
            onClick={() => focusResults()}
          >
            Skip to the results
          </button>
          <p className="sr-only" role="status">
            {note}
          </p>
          {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
          {/* Until the first answer names the sources, the strip's height from the last visit
              (one line at first) is kept for them, so the chart and the rows below do not
              jump when the chips arrive. */}
          <div ref={stripRef} className={cn(!sources.length && !stripPending && 'hidden')}>
            {!sources.length && stripPending ? (
              <div aria-hidden style={{ height: stripReserve }} data-testid="logs-source-strip-pending" />
            ) : (
              <SourceStrip sources={sources} running={search.phase === 'loading'} sourceTypes={sourceTypes} onRetry={tryAgain} />
            )}
          </div>
          {failed.length && !allFailed ? (
            <Callout
              intent="warning"
              action={
                <Button type="button" size="sm" variant="outline" onClick={tryAgain}>
                  Try again
                </Button>
              }
            >
              {`${failed.length} of ${searched.length} sources did not answer, so these results leave them out.`}
            </Callout>
          ) : null}
          <div className={cn('flex min-w-0 gap-4', sidebarEnabled ? 'flex-row' : 'flex-col')}>
            {sidebarEnabled ? (
              <aside className={cn('w-60 shrink-0', !sidebarShown && 'hidden')} data-testid="logs-sidebar">
                {/* On a panel (Round 21 UIG2-D15); the panel's title names the field lists. */}
                <Panel title="Fields" as="div" data-tour="logs.fields">
                  {sidebarInPanel}
                </Panel>
              </aside>
            ) : null}
            <div
              ref={tableRegion}
              className="relative flex min-w-0 flex-1 flex-col gap-3"
              aria-busy={refining || firstLoad}
              onPointerEnter={() => live && setLivePaused(true)}
              onPointerLeave={() => setLivePaused(false)}
            >
              <LoadingBar active={refining} size="sm" label="Searching" className="absolute inset-x-0 -top-1.5" />
              {entity ? (
                // The band is its own named section ("IP 10.40.1.16"), so the panel is a plain
                // div: two nested regions would name one thing twice.
                <Panel as="div" data-testid="logs-entity-panel">
                  <EntityBand
                    entity={entity}
                    firstMs={chart.data?.first_ms}
                    lastMs={chart.data?.last_ms}
                    pending={chart.phase === 'loading'}
                    matched={reads.matched.data}
                    matchedError={reads.matched.error}
                    onRemove={removeEntity}
                  />
                </Panel>
              ) : null}
              <VolumeChart
                result={chart.data}
                phase={chart.phase}
                error={chart.error}
                split={split}
                onSplit={setSplit}
                onZoom={onZoom}
                onRetry={tryAgain}
                back={zoomBack}
                height={isPhone ? 72 : 112}
                dimmed={chart.phase === 'loading' && chart.data !== null}
                noun={noun}
              />
              {/* The results on a panel (Round 21 UIG2-D15): the status and Live lines on the
                  panel inset, the event table flush to its edges. */}
              <Panel as="section" aria-label="Results" padding="none" data-testid="logs-results">
              <div className={cn('space-y-1 pb-3 pt-4 xl:pt-5 3xl:pt-6', PANEL_PADDING_X)}>
                {statusLine}
                {liveLine}
              </div>
              {/* While a refinement reads, a veil dims the rows on screen (no transition under
                  reduced motion); the rows stay readable and in place until the answer lands. */}
              <div className="relative min-w-0">
                {refining ? <div aria-hidden className={STALE_VEIL} data-testid="logs-stale-veil" /> : null}
                {firstLoad ? (
                  // Round 21 (UIL L1, L2): eight static rows at the table's row height under
                  // the page's one ring, the primary region of the Logs wait.
                  <div className={cn('relative space-y-1.5 pb-4', PANEL_PADDING_X)} data-testid="logs-rows-skeleton">
                    {Array.from({ length: 8 }, (_, i) => (
                      <div key={i} aria-hidden className="h-[2.375rem] rounded-sm bg-muted/60" />
                    ))}
                    <RegionLoadingState
                      page="logs"
                      primary
                      layout="table"
                      label="Loading events"
                      className="pointer-events-none absolute inset-0 min-h-0"
                    />
                  </div>
                ) : emptyBody ? (
                  <div className={cn('pb-4', PANEL_PADDING_X)}>{emptyBody}</div>
                ) : (
                  table
                )}
              </div>
              <footer
                className={cn('flex flex-wrap items-center gap-2 pb-4 pt-3 text-sm empty:hidden xl:pb-5 3xl:pb-6', PANEL_PADDING_X)}
                data-testid="logs-footer"
              >
                {search.data?.position_approximate ? (
                  <p className="w-full text-xs text-muted-foreground">Some events that share one millisecond were skipped while paging.</p>
                ) : null}
                {leftOut.map((s) => (
                  <p key={s.source_id} className="w-full text-xs text-muted-foreground">
                    {`Rows from ${s.source_name || s.source_id} stop at row ${(s.left_out_after ?? 0).toLocaleString('en-US')} because it did not answer.`}{' '}
                    <button type="button" className="font-medium text-primary hover:underline" onClick={tryAgain}>
                      Try again
                    </button>
                  </p>
                ))}
                {live && liveAllowed ? null : rows.length >= LOGS_ROWS_MAX ? (
                  <p className="text-xs text-muted-foreground">
                    Showing the first 2,000 rows. Narrow the time range or the query to reach the rest.
                  </p>
                ) : search.data?.more && rows.length ? (
                  // aria-disabled, not disabled: focus stays on the button while the rows load.
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (reads.more.phase !== 'loading') reads.loadMore();
                    }}
                    aria-disabled={reads.more.phase === 'loading' || undefined}
                    aria-busy={reads.more.phase === 'loading' || undefined}
                    className={cn(reads.more.phase === 'loading' && 'cursor-progress opacity-70')}
                    data-testid="logs-load-more"
                  >
                    {reads.more.phase === 'loading' ? <LoadingGlyph size="xs" /> : null}
                    Load 200 more
                  </Button>
                ) : null}
                {reads.more.phase === 'error' ? (
                  moreCode === 'cursor_expired' ? (
                    <p className="text-xs text-muted-foreground">
                      This page is older than a day. Search again.{' '}
                      <button type="button" className="font-medium text-primary hover:underline" onClick={tryAgain}>
                        Search again
                      </button>
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {`The next 200 rows could not be loaded. ${reads.more.error ?? ''}`}{' '}
                      <button type="button" className="font-medium text-primary hover:underline" onClick={reads.loadMore}>
                        Try again
                      </button>
                    </p>
                  )
                ) : null}
              </footer>
              </Panel>
            </div>
          </div>
        </div>
        <EventSheet
          eventRef={open?.ref ?? null}
          hint={open?.hint ?? null}
          scaleMax={open ? scaleMaxBySource[open.ref.source_id] : undefined}
          onOpenChange={closeSheet}
          onFilter={(field, value, mode) => {
            // The filter runs a new search and closes the sheet: focus goes to the query.
            focusQueryOnClose.current = true;
            onFilter(field, value, mode);
          }}
          onAddColumn={addColumn}
          onPrev={open?.index ? () => step(-1) : undefined}
          onNext={open?.index !== null && open?.index !== undefined && open.index + 1 < rows.length ? () => step(1) : undefined}
          onOpenEvent={(ref, hint) => setOpen({ ref, hint, index: null })}
          linkOpts={open ? explorerOpts(applied, { ev: eventKey(open.ref), view: viewText({ columns, sort }) }) : undefined}
          onCloseAutoFocus={returnFocusToRow}
        />
        <SideSheet kind="task" open={fieldsSheet} onOpenChange={setFieldsSheet}>
          <SideSheetContent className="overflow-y-auto p-5" aria-describedby={undefined}>
            <SheetTitle className="sr-only">Fields</SheetTitle>
            {sidebar}
          </SideSheetContent>
        </SideSheet>
        <Dialog open={keysOpen} onOpenChange={setKeysOpen}>
          <DialogContent
            className="max-w-md"
            onCloseAutoFocus={(event) => {
              const back = keysReturnRef.current;
              keysReturnRef.current = null;
              if (back && back.isConnected) {
                event.preventDefault();
                back.focus();
              }
            }}
          >
            <DialogHeader>
              <DialogTitle>Keyboard shortcuts</DialogTitle>
              <DialogDescription>Keys work while you are not typing in a field.</DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              {KEYS.map(([key, what]) => (
                <React.Fragment key={key}>
                  <dt>
                    <kbd className="rounded border border-border bg-muted px-1.5 font-mono text-xs">{key}</kbd>
                  </dt>
                  <dd className="text-muted-foreground">{what}</dd>
                </React.Fragment>
              ))}
            </dl>
          </DialogContent>
        </Dialog>
      </RuleSheetScope>
    </PageContainer>
  );
}

export default LogsExplorer;

/**
 * Round 19 (EVT SPEC 4.4, 5.13): the explorer's reads, one lane each. A run is one query,
 * window and sort; the window resolves to absolute bounds once per run (`now_ms` fixed), so
 * every lane and every page of a run read the same instant. Each lane (rows, chart,
 * chart-matched, fields-shown, fields-other, fields-top) is an effect with its own abort:
 * a refinement aborts every lane of the older run at once, and an answer of an aborted lane
 * is dropped, never painted. The server's own supersede (`409 logs_superseded`) is dropped
 * the same way.
 *
 * While a lane reads, its last answer stays (the page dims it); a first load has no answer
 * yet, so the page shows its skeleton. A first load sends at most six calls, so the page
 * never trips its own in-flight bound.
 */
import * as React from 'react';

import { errorMessage } from '@/lib/errorMessage';
import {
  LOGS_PAGE_SIZE,
  LOGS_ROWS_MAX,
  isDroppedLogsError,
  logsCatalog,
  logsErrorCode,
  logsErrorDetail,
  logsFields,
  logsHistogram,
  searchLogs,
} from '@/lib/api-logs';
import type { ViewerZone } from '@/lib/time';
import type {
  LogExploreResult,
  LogExploreRow,
  LogFieldCatalog,
  LogFieldsResult,
  LogHistogramResult,
  LogHistogramSplit,
  LogQueryIssue,
} from '@/lib/types-logs';
import { parseDateMath } from '@/soc/components/TimeRangePicker';

export type LanePhase = 'idle' | 'loading' | 'ready' | 'error';

export interface Lane<T> {
  data: T | null;
  phase: LanePhase;
  error: string | null;
  /** The error code of a coded refusal (`logs_no_sources`, `logs_busy`). */
  code?: string | null;
}

const IDLE: Lane<never> = { data: null, phase: 'idle', error: null, code: null };

/** One run: the query, the window as typed and resolved, and its clock. */
export interface ExplorerRun {
  id: number;
  q: string;
  from: string;
  to: string;
  fromIso: string;
  toIso: string;
  nowMs: number;
}

export interface ExplorerInputs {
  q: string;
  from: string;
  to: string;
  sort: 'desc' | 'asc';
  /** The field columns the rows carry (`fields`). */
  fieldColumns: readonly string[];
  split: LogHistogramSplit;
  zone: ViewerZone;
  /** Field statistics wanted at all (the sidebar is shown). */
  fieldsWanted: boolean;
  /** Bumped by Try again: a new run of the same query. */
  retry: number;
  /** Injectable clock (tests). */
  now?: () => number;
  /** The IANA zone name the chart's calendar intervals use. */
  ianaZone: string;
}

export interface ExplorerReads {
  run: ExplorerRun;
  search: Lane<LogExploreResult>;
  /** Every row shown (the first page and each Load more). */
  rows: LogExploreRow[];
  chart: Lane<LogHistogramResult>;
  matched: Lane<LogHistogramResult>;
  shownFields: Lane<LogFieldsResult>;
  catalog: Lane<LogFieldCatalog>;
  /** The issues of a refused query (400 `logs_query_invalid`). */
  issues: LogQueryIssue[] | null;
  /** The query of the last search that answered. */
  lastRanQ: string | null;
  loadMore: () => void;
  more: Lane<LogExploreResult>;
  /** Replace the rows (Live prepends, keeping the first page's envelope). */
  setRows: React.Dispatch<React.SetStateAction<LogExploreRow[]>>;
  /** True while any lane of this run reads and an answer is already on screen. */
  refining: boolean;
}

/** Resolve the window of a run (absolute ISO bounds against one clock). */
export function resolveRun(id: number, q: string, from: string, to: string, nowMs: number, zone: ViewerZone): ExplorerRun {
  const start = parseDateMath(from, nowMs, zone) ?? nowMs - 3_600_000;
  const end = parseDateMath(to, nowMs, zone) ?? nowMs;
  return { id, q, from, to, fromIso: new Date(start).toISOString(), toIso: new Date(end).toISOString(), nowMs };
}

function useLane<T>(): [Lane<T>, React.Dispatch<React.SetStateAction<Lane<T>>>] {
  return React.useState<Lane<T>>(IDLE);
}

/** The start of a read: the last answer stays, the phase says it is reading. */
const reading = <T,>(prev: Lane<T>): Lane<T> => ({ ...prev, phase: 'loading', error: null, code: null });

export function useExplorer(inputs: ExplorerInputs): ExplorerReads {
  const { q, from, to, sort, split, zone, retry, fieldsWanted, ianaZone } = inputs;
  const clock = inputs.now ?? Date.now;
  const runCounter = React.useRef(0);
  const run = React.useMemo(() => {
    runCounter.current += 1;
    return resolveRun(runCounter.current, q, from, to, clock(), zone);
    // A run is the query, the window and Try again; the clock is read once per run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, from, to, zone, retry]);
  const columnsKey = inputs.fieldColumns.join('\u0000');

  const [search, setSearch] = useLane<LogExploreResult>();
  const [rows, setRows] = React.useState<LogExploreRow[]>([]);
  const [chart, setChart] = useLane<LogHistogramResult>();
  const [matched, setMatched] = useLane<LogHistogramResult>();
  const [shownFields, setShownFields] = useLane<LogFieldsResult>();
  const [catalog, setCatalog] = useLane<LogFieldCatalog>();
  const [more, setMore] = useLane<LogExploreResult>();
  const [issues, setIssues] = React.useState<LogQueryIssue[] | null>(null);
  const [lastRanQ, setLastRanQ] = React.useState<string | null>(null);
  const moreController = React.useRef<AbortController | null>(null);
  // The run's one entity term (from the server's parse of the query that ran).
  const ranEntity = search.data?.query?.entity as { kind?: string; value?: string; role?: string } | null | undefined;
  const entityKey =
    search.data?.query?.q === run.q && ranEntity && typeof ranEntity.value === 'string'
      ? `${ranEntity.kind}\u0000${ranEntity.role}\u0000${ranEntity.value}`
      : '';
  // Presence loads for the Selected and Common fields (at most 40).
  const shownKey = React.useMemo(
    () => [...new Set([...inputs.fieldColumns, ...(catalog.data?.common ?? [])])].slice(0, 40).join('\u0000'),
    [inputs.fieldColumns, catalog.data],
  );

  const base = React.useMemo(
    () => ({ q: run.q, from: run.fromIso, to: run.toIso, now_ms: run.nowMs }),
    [run],
  );

  // Rows: the first page of the run.
  React.useEffect(() => {
    const controller = new AbortController();
    moreController.current?.abort();
    setMore(IDLE);
    setSearch(reading);
    searchLogs(
      { ...base, lane: 'rows', sort, size: LOGS_PAGE_SIZE, columns: columnsKey ? columnsKey.split('\u0000') : [] },
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setSearch({ data: result, phase: 'ready', error: null, code: null });
        setRows(result.rows ?? []);
        setIssues(null);
        setLastRanQ(run.q);
      })
      .catch((error: unknown) => {
        if (isDroppedLogsError(error, controller.signal)) return;
        const detail = logsErrorDetail(error);
        if (detail?.code === 'logs_query_invalid') {
          setIssues(Array.isArray(detail.issues) ? (detail.issues as LogQueryIssue[]) : []);
          setSearch((prev) => ({ ...prev, phase: prev.data ? 'ready' : 'idle', error: null }));
          return;
        }
        setSearch((prev) => ({
          ...prev,
          phase: 'error',
          error: errorMessage(error, 'The search could not run.'),
          code: logsErrorCode(error),
        }));
      });
    return () => controller.abort();
  }, [base, run.q, sort, columnsKey, setSearch, setMore]);

  // The volume chart.
  React.useEffect(() => {
    const controller = new AbortController();
    setChart(reading);
    logsHistogram({ ...base, lane: 'chart', split, zone: ianaZone }, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setChart({ data: result, phase: 'ready', error: null, code: null });
      })
      .catch((error: unknown) => {
        if (isDroppedLogsError(error, controller.signal)) return;
        if (logsErrorCode(error) === 'logs_query_invalid') {
          setChart((prev) => ({ ...prev, phase: prev.data ? 'ready' : 'idle' }));
          return;
        }
        setChart((prev) => ({ ...prev, phase: 'error', error: errorMessage(error, 'The chart could not be drawn.'), code: logsErrorCode(error) }));
      });
    return () => controller.abort();
  }, [base, split, ianaZone, setChart]);

  // Matched as (the entity band), only with one entity term.
  React.useEffect(() => {
    if (!entityKey) {
      setMatched(IDLE);
      return undefined;
    }
    const controller = new AbortController();
    setMatched(reading);
    logsHistogram({ ...base, lane: 'chart-matched', split: 'matched_as', zone: ianaZone }, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setMatched({ data: result, phase: 'ready', error: null, code: null });
      })
      .catch((error: unknown) => {
        if (isDroppedLogsError(error, controller.signal)) return;
        setMatched((prev) => ({ ...prev, phase: 'error', error: errorMessage(error, 'Matched as could not be counted.') }));
      });
    return () => controller.abort();
  }, [base, entityKey, ianaZone, setMatched]);

  // Presence of the shown fields (Selected and Common).
  React.useEffect(() => {
    if (!fieldsWanted || !shownKey) return undefined;
    const controller = new AbortController();
    setShownFields(reading);
    logsFields({ ...base, lane: 'fields-shown', paths: shownKey.split('\u0000').slice(0, 40), top: [] }, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setShownFields({ data: result, phase: 'ready', error: null, code: null });
      })
      .catch((error: unknown) => {
        if (isDroppedLogsError(error, controller.signal)) return;
        setShownFields((prev) => ({ ...prev, phase: 'error', error: errorMessage(error, 'The fields could not be counted.') }));
      });
    return () => controller.abort();
  }, [base, fieldsWanted, shownKey, setShownFields]);

  // The field catalog: once a page.
  React.useEffect(() => {
    const controller = new AbortController();
    setCatalog(reading);
    logsCatalog(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setCatalog({ data: result, phase: 'ready', error: null, code: null });
      })
      .catch((error: unknown) => {
        if (isDroppedLogsError(error, controller.signal)) return;
        setCatalog({ data: null, phase: 'error', error: 'Field names could not be loaded.', code: logsErrorCode(error) });
      });
    return () => controller.abort();
  }, [setCatalog]);

  const loadMore = React.useCallback(() => {
    const cursor = search.data?.cursor;
    if (!cursor || rows.length >= LOGS_ROWS_MAX) return;
    moreController.current?.abort();
    const controller = new AbortController();
    moreController.current = controller;
    setMore(reading);
    searchLogs(
      { ...base, lane: 'rows', sort, size: LOGS_PAGE_SIZE, cursor, columns: columnsKey ? columnsKey.split('\u0000') : [] },
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setMore({ data: result, phase: 'ready', error: null, code: null });
        setRows((prev) => [...prev, ...(result.rows ?? [])]);
        // The envelope moves on (cursor, position, sources); the first page's total stays.
        setSearch((prev) => (prev.data ? { ...prev, data: { ...result, total: prev.data.total ?? result.total } } : prev));
      })
      .catch((error: unknown) => {
        if (isDroppedLogsError(error, controller.signal)) return;
        const detail = logsErrorDetail(error);
        setMore((prev) => ({
          ...prev,
          phase: 'error',
          error: detail?.message ?? errorMessage(error, 'The next rows could not be loaded.'),
          code: detail?.code === 'logs_cursor_invalid' ? `cursor_${String(detail.reason ?? 'mismatch')}` : detail?.code ?? null,
        }));
      });
  }, [base, columnsKey, rows.length, search.data, setMore, setSearch, sort]);

  React.useEffect(() => () => moreController.current?.abort(), []);

  const refining =
    (search.phase === 'loading' && search.data !== null) || (chart.phase === 'loading' && chart.data !== null);

  return {
    run,
    search,
    rows,
    chart,
    matched,
    shownFields,
    catalog,
    issues,
    lastRanQ,
    loadMore,
    more,
    setRows,
    refining,
  };
}

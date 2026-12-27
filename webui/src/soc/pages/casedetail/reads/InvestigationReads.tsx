/**
 * Round 20 (LOGS SPEC 6.1): "What the investigator read", on the AI investigation tab
 * between the findings and the trace. One investigation run's source reads from `GET
 * /api/cases/{id}/investigation-reads` (`useInvestigationReads`): a header line (reads used of
 * the cap, the sources, the case window in the viewer's zone), a run picker when the case
 * has more than one run, a row per source read, and the grounding footer.
 *
 * Each row: the read id, the tool's words, the source, the kind filter, the window, the
 * result and the counts by kind, a Cited badge, and its actions: Open in Logs (only when the
 * route sent `logs_link`: an alerts read opens `@role:"alerts"`, while the Logs page cannot
 * express an event or undeclared filter, LOGS-D28 and INT-R11), Query (a
 * disclosure with the window, the entity, the full reason and the query in its language,
 * with Copy) and View events (the one event sheet on the read's references, Previous and
 * Next between them). Queries, Logs links and events need `sources:read`; without it the
 * route leaves them out and the module says so.
 *
 * The rows are one grid with one tab stop (the EVT event table's pattern): Up and Down move
 * between rows, Left and Right between a row's cells and actions, Enter opens the row's
 * disclosure, `o` opens Logs, `v` opens View events, Escape returns from a cell or the
 * disclosure to its row. At a phone's width the rows stack and the actions sit in one menu.
 *
 * Every figure has an Explain (`reads-explain`): the header's read count (naming the setting
 * its cap comes from), and each read's result and counts by kind (a mouse hover on the row,
 * and the full calculation in the row's disclosure, where the keyboard reaches it).
 *
 * SECURITY (#9): an entity value, a query and the AI's widen note are untrusted text: text
 * nodes and `CodeBlock` only. Every sentence around them is built in code (reads-model).
 * Nothing here changes the case (#3) or reaches a model (#7).
 */
import * as React from 'react';
import { ChevronDown, ExternalLink, ListTree, MoreHorizontal } from 'lucide-react';

import { ExplainTrigger } from '@/design-system/explain';
import { cn } from '@/lib/cn';
import { recordKindOf } from '@/lib/record-kind';
import type { InvestigationRead, InvestigationReadsView } from '@/lib/types';

import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { SourceMark } from '@/design-system/source-mark';
import { useTimeFormat } from '@/soc/appearance';
import { CodeBlock } from '@/soc/components/CodeBlock';
import { DelayedLoadingState } from '@/soc/components/DelayedLoadingState';
import { useElementWidth } from '@/soc/hooks/useElementWidth';
import { RecordKindGlyph } from '@/soc/components/logs/RecordKindGlyph';
import { useSourceNames, useSourceTypes } from '@/soc/components/logs/source-types';
import { pageHash, settingsSectionHash, useNavigateOptional } from '@/soc/router';

import { PanelSection } from '../shared';
import { RefsEventSheet, useRefsSheet } from './RefsEventSheet';
import { explainKindCounts, explainReadResult, explainReadsUsed } from './reads-explain';
import {
  ERROR_TEXT,
  FAIL_SAFE_TEXT,
  NO_READS_RECORDED_TEXT,
  NO_RUN_TEXT,
  NO_SOURCES_READ_TEXT,
  PARTIAL_TEXT,
  RUNNING_TEXT,
  V1_NOTE,
  headerParts,
  kindCountsWords,
  kindFilterWord,
  languageWord,
  logsLinkOpts,
  readNothingText,
  readRefs,
  readSourceName,
  resultIsQuiet,
  resultWords,
  readEntity,
  rowName,
  runLabel,
  toolWord,
  ungroundedText,
  widenText,
  windowWord,
} from './reads-model';
import type { InvestigationReadsState } from './useInvestigationReads';

/** Below this pane width the rows stack and the actions sit in one menu (390px phones). */
const NARROW_BELOW = 600;

/** The Settings anchor of the Investigator log access group. */
export const INVESTIGATOR_LOGS_SETTINGS_HASH = settingsSectionHash('advanced', 'advanced-investigator-logs');

const WIDE_COLUMNS = 'grid-cols-[2.75rem_minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1fr)_auto]';
/** Every wide row shares the grid's tracks, so the Actions column lines up across rows whose
 *  action sets differ (an Open in Logs link only where the read has one). */
const SUBGRID_ROW = 'col-span-full grid grid-cols-subgrid gap-x-3';

export interface InvestigationReadsProps {
  caseId: string;
  reads: InvestigationReadsState;
  /** An AI run is queued or running on the case: the header reads "Reading…". */
  running?: boolean;
  /** The viewer holds `settings:manage`: a v1 run offers "Read all sources". */
  canManageSettings?: boolean;
  /**
   * The AI did investigate the case (it has a verdict): with no run in its audit rows the
   * module says no reads were recorded, never that no investigation ran.
   */
  investigated?: boolean;
}

function rowKey(read: InvestigationRead, index: number): string {
  return `${read.read_id}|${read.source_id ?? ''}|${index}`;
}

/** The focusable stops of a row: its cells and actions, in order. */
function stopsOf(row: HTMLElement): HTMLElement[] {
  return Array.from(row.querySelectorAll<HTMLElement>('[data-grid-stop]'));
}

export function InvestigationReads({
  caseId,
  reads,
  running = false,
  canManageSettings = false,
  investigated = false,
}: InvestigationReadsProps) {
  const canManage = canManageSettings;
  const time = useTimeFormat();
  const navigate = useNavigateOptional();
  const sourceTypes = useSourceTypes();
  const sourceNames = useSourceNames();
  const sheet = useRefsSheet();
  const [boxEl, setBoxEl] = React.useState<HTMLElement | null>(null);
  const width = useElementWidth(boxEl);
  const narrow = width !== null && width < NARROW_BELOW;
  const [active, setActive] = React.useState(0);
  const [openRows, setOpenRows] = React.useState<ReadonlySet<string>>(() => new Set());
  const rowRefs = React.useRef<Array<HTMLDivElement | null>>([]);

  const { view, loading, error, retry, runId, setRunId } = reads;
  const list = React.useMemo(() => view?.reads ?? [], [view]);
  const runs = view?.runs ?? [];

  // A new run on screen closes every disclosure and starts at its first row, in the render that
  // draws the run (I25). An effect after it drew the new run's rows once with the old run's
  // disclosures open, and left one more render for after the rows were on screen.
  const viewKey = `${caseId}|${view?.run_id ?? ''}`;
  const [shownKey, setShownKey] = React.useState(viewKey);
  if (shownKey !== viewKey) {
    setShownKey(viewKey);
    setOpenRows(new Set());
    setActive(0);
  }

  const toggle = React.useCallback((key: string) => {
    setOpenRows((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const focusRow = (index: number) => {
    const bounded = Math.max(0, Math.min(list.length - 1, index));
    setActive(bounded);
    rowRefs.current[bounded]?.focus();
  };

  const openLogs = (read: InvestigationRead) => {
    const opts = logsLinkOpts(read);
    if (opts) navigate('logs', opts);
  };

  const onRowKeyDown = (event: React.KeyboardEvent<HTMLDivElement>, index: number, read: InvestigationRead) => {
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
    const row = rowRefs.current[index];
    if (!row) return;
    const target = event.target as HTMLElement;
    const onRow = target === row;
    const inDisclosure = Boolean(target.closest('[data-read-disclosure]'));
    const key = event.key;
    if (key === 'Escape') {
      if (!onRow) {
        event.preventDefault();
        event.stopPropagation();
        row.focus();
      }
      return;
    }
    if (inDisclosure) return;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      focusRow(index + (key === 'ArrowDown' ? 1 : -1));
      return;
    }
    if (key === 'Home' || key === 'End') {
      event.preventDefault();
      focusRow(key === 'Home' ? 0 : list.length - 1);
      return;
    }
    if (key === 'ArrowRight' || key === 'ArrowLeft') {
      event.preventDefault();
      const stops = stopsOf(row);
      if (!stops.length) return;
      const at = onRow ? -1 : stops.indexOf(target.closest<HTMLElement>('[data-grid-stop]') ?? target);
      const next = key === 'ArrowRight' ? at + 1 : at - 1;
      if (next < 0) row.focus();
      else stops[Math.min(next, stops.length - 1)]?.focus();
      return;
    }
    if (target.tagName === 'BUTTON' || target.tagName === 'A') return;
    if (key === 'Enter') {
      event.preventDefault();
      toggle(rowKey(read, index));
      return;
    }
    if (key === 'o' && logsLinkOpts(read)) {
      event.preventDefault();
      openLogs(read);
      return;
    }
    if (key === 'v' && readRefs(read).length) {
      event.preventDefault();
      sheet.open(readRefs(read));
    }
  };

  const picker =
    runs.length > 1 ? (
      <Select value={runId ?? runs[0]?.run_id ?? ''} onValueChange={(value) => setRunId(value === runs[0]?.run_id ? null : value)}>
        <SelectTrigger className="h-8 w-auto min-w-[12rem] max-w-full text-xs" aria-label="Investigation run">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {runs.map((run, index) => (
            <SelectItem key={run.run_id} value={run.run_id} className="text-xs">
              {runLabel(run, index, (ts) => time.dayTime(ts))}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    ) : null;

  let body: React.ReactNode;
  let header: React.ReactNode = null;
  if (running) {
    header = 'Reading…';
    body = <p className="text-sm text-muted-foreground">{RUNNING_TEXT}</p>;
  } else if (loading && !view) {
    body = <DelayedLoadingState label="Loading the reads" layout="inline" shape="rows" shapeRows={3} className="min-h-32 w-full" />;
  } else if (error && !view) {
    body = (
      <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
        <span className="text-critical-text">{ERROR_TEXT}</span>
        <Button type="button" variant="outline" size="sm" className="h-7" onClick={retry}>
          Retry
        </Button>
      </div>
    );
  } else if (!view || !view.run_id) {
    body = (
      <p className="text-sm text-muted-foreground" data-testid="reads-no-run">
        {investigated ? NO_READS_RECORDED_TEXT : NO_RUN_TEXT}
      </p>
    );
  } else {
    const nothing = readNothingText(view);
    if (list.length) {
      const parts = headerParts(view, (from, to) => time.range(from, to), sourceNames);
      header = (
        <span data-testid="reads-header">
          <ExplainTrigger explanation={explainReadsUsed(view)}>{parts.count}</ExplainTrigger>
          {parts.rest.length ? ` · ${parts.rest.join(' · ')}` : null}
        </span>
      );
    }
    body = (
      <div className={cn('space-y-3', loading && 'opacity-60 motion-safe:transition-opacity')} aria-busy={loading || undefined}>
        {nothing ? <p className="text-sm text-muted-foreground">{nothing}</p> : null}
        {list.length ? (
          <div
            role="grid"
            aria-label="Reads of this investigation"
            aria-rowcount={list.length + 1}
            className={cn('overflow-hidden rounded-md border border-border/70', !narrow && cn('grid', WIDE_COLUMNS))}
            data-testid="reads-grid"
          >
            <div
              role="row"
              aria-rowindex={1}
              className={cn(
                narrow ? 'sr-only' : SUBGRID_ROW + ' border-b border-border/70 bg-muted/40 px-3 py-1.5',
                'text-xs font-medium text-muted-foreground',
              )}
            >
              <span role="columnheader">Read</span>
              <span role="columnheader">Tool and source</span>
              <span role="columnheader">Kinds and window</span>
              <span role="columnheader">Result</span>
              <span role="columnheader">
                <span className="sr-only">Actions</span>
              </span>
            </div>
            {list.map((read, index) => {
              const key = rowKey(read, index);
              const open = openRows.has(key);
              const link = logsLinkOpts(read);
              const refs = readRefs(read);
              const kindFilter = recordKindOf(read.record_kind);
              const counts = kindCountsWords(read);
              const widened = widenText(read);
              const quiet = resultIsQuiet(read);
              const entity = readEntity(read);
              const detailsLabel = read.query && view.sources_visible ? 'Query' : 'Details';
              const actions = narrow ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0"
                      aria-label={`Actions for ${read.read_id}`}
                      tabIndex={-1}
                      data-grid-stop=""
                    >
                      <MoreHorizontal className="size-4" aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {link ? <DropdownMenuItem onSelect={() => openLogs(read)}>Open in Logs</DropdownMenuItem> : null}
                    <DropdownMenuItem onSelect={() => toggle(key)}>{open ? `Hide ${detailsLabel.toLowerCase()}` : detailsLabel}</DropdownMenuItem>
                    {refs.length ? <DropdownMenuItem onSelect={() => sheet.open(refs)}>View events</DropdownMenuItem> : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <div className="flex items-center justify-end gap-1">
                  {link ? (
                    <a
                      href={pageHash('logs', link)}
                      tabIndex={-1}
                      data-grid-stop=""
                      className="inline-flex h-7 items-center gap-1 rounded-sm px-1.5 text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ExternalLink className="size-3.5" aria-hidden />
                      Open in Logs
                    </a>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1 px-1.5 text-xs"
                    aria-expanded={open}
                    tabIndex={-1}
                    data-grid-stop=""
                    onClick={() => toggle(key)}
                  >
                    <ChevronDown className={cn('size-3.5 motion-safe:transition-transform', open && 'rotate-180')} aria-hidden />
                    {detailsLabel}
                  </Button>
                  {refs.length ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 gap-1 px-1.5 text-xs"
                      tabIndex={-1}
                      data-grid-stop=""
                      onClick={() => sheet.open(refs)}
                    >
                      <ListTree className="size-3.5" aria-hidden />
                      View events
                    </Button>
                  ) : null}
                </div>
              );
              return (
                <div
                  key={key}
                  ref={(el) => {
                    rowRefs.current[index] = el;
                  }}
                  role="row"
                  aria-rowindex={index + 2}
                  data-expanded={open || undefined}
                  aria-label={rowName(read, sourceNames)}
                  tabIndex={index === active ? 0 : -1}
                  onFocus={(event) => {
                    if (event.target === event.currentTarget) setActive(index);
                  }}
                  onKeyDown={(event) => onRowKeyDown(event, index, read)}
                  className={cn(
                    'gap-y-1 border-b border-border/60 px-3 py-2 text-sm last:border-b-0',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                    narrow ? 'grid grid-cols-[2.75rem_minmax(0,1fr)_auto] gap-x-3' : SUBGRID_ROW,
                  )}
                  data-testid="read-row"
                  data-read-status={read.status ?? 'no_outcome'}
                >
                  <div role="gridcell" tabIndex={-1} data-grid-stop="" className="font-mono text-xs tabular-nums text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {read.read_id}
                  </div>
                  <div role="gridcell" tabIndex={-1} data-grid-stop="" className="min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="shrink-0 font-medium text-foreground">{toolWord(read.tool)}</span>
                      {/* UNTRUSTED entity value: a text node, so two reads on one source tell apart. */}
                      {entity ? (
                        <span
                          className="min-w-0 truncate font-mono text-xs text-muted-foreground"
                          title={entity.kind ? `${entity.kind}: ${entity.value}` : entity.value}
                          data-testid="read-entity"
                        >
                          {entity.value}
                        </span>
                      ) : null}
                      {read.cited ? (
                        <Badge variant="info" size="sm" className="shrink-0" data-testid="read-cited">
                          Cited
                        </Badge>
                      ) : null}
                    </span>
                    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" title={readSourceName(read, sourceNames)}>
                      <SourceMark sourceType={sourceTypes[read.source_id ?? ''] ?? ''} decorative className="size-3.5 shrink-0" />
                      {/* A source name is operator text: plain text. */}
                      <span className="truncate">{readSourceName(read, sourceNames)}</span>
                    </span>
                  </div>
                  {narrow ? (
                    <div role="gridcell" className="row-span-3 flex items-start justify-end">
                      {actions}
                    </div>
                  ) : null}
                  <div
                    role="gridcell"
                    tabIndex={-1}
                    data-grid-stop=""
                    className={cn('min-w-0 text-xs text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', narrow && 'col-start-2')}
                  >
                    <span className="flex min-w-0 items-center gap-1">
                      {kindFilter ? <RecordKindGlyph kind={kindFilter} /> : null}
                      <span className="truncate">{kindFilterWord(read)}</span>
                    </span>
                    <span className="block truncate" title={widened ?? undefined}>
                      {windowWord(read)}
                    </span>
                  </div>
                  <div
                    role="gridcell"
                    tabIndex={-1}
                    data-grid-stop=""
                    className={cn('min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', narrow && 'col-start-2')}
                  >
                    {/* The figures explain on hover here; the row's disclosure holds the same
                        explanations for the keyboard (one tab stop per grid). */}
                    <ExplainTrigger explanation={explainReadResult(read)} mode="row-hover">
                      <span
                        className={cn('block truncate text-xs', quiet ? 'text-muted-foreground' : 'font-medium tabular-nums text-foreground')}
                        data-testid="read-result"
                      >
                        {resultWords(read)}
                      </span>
                    </ExplainTrigger>
                    {counts ? (
                      <ExplainTrigger explanation={explainKindCounts(read)} mode="row-hover">
                        <span className="block truncate text-xs tabular-nums text-muted-foreground" data-testid="read-kind-counts">
                          {counts}
                        </span>
                      </ExplainTrigger>
                    ) : null}
                  </div>
                  {narrow ? null : (
                    <div role="gridcell" className="flex items-center justify-end">
                      {actions}
                    </div>
                  )}
                  {open ? (
                    <div role="gridcell" className="col-span-full" data-read-disclosure="" data-testid="read-disclosure">
                      <ReadDetails read={read} view={view} rangeText={(from, to) => time.range(from, to)} />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}
        {view.mode === 'v1' && list.length ? (
          <p className="text-xs text-muted-foreground" data-testid="reads-v1-note">
            {V1_NOTE}{' '}
            {canManage ? (
              <a href={INVESTIGATOR_LOGS_SETTINGS_HASH} className="font-medium text-primary underline-offset-2 hover:underline">
                Read all sources
              </a>
            ) : null}
          </p>
        ) : null}
        {!view.sources_visible && list.length ? (
          <p className="text-xs text-muted-foreground" data-testid="reads-no-sources-read">
            {NO_SOURCES_READ_TEXT}
          </p>
        ) : null}
        {view.partial ? (
          <p className="text-xs text-muted-foreground" data-testid="reads-partial">
            {PARTIAL_TEXT}{' '}
            <a href={pageHash('audit', { case: caseId, scope: 'all' })} className="font-medium text-primary underline-offset-2 hover:underline">
              Open the Audit log
            </a>
          </p>
        ) : null}
        <ReadsFooter view={view} />
      </div>
    );
  }

  return (
    <PanelSection
      title="What the investigator read"
      testId="investigation-reads"
      actions={running ? null : picker}
      description={header ?? undefined}
    >
      <div ref={setBoxEl} className="max-w-4xl">
        {body}
      </div>
      <RefsEventSheet state={sheet.state} onChange={sheet.setState} />
    </PanelSection>
  );
}

function ReadsFooter({ view }: { view: InvestigationReadsView }) {
  const ungrounded = ungroundedText(view.ungrounded);
  if (!ungrounded && !view.fail_safe) return null;
  return (
    <div className="space-y-1 text-xs text-muted-foreground" data-testid="reads-footer">
      {ungrounded ? <p>{ungrounded}</p> : null}
      {view.fail_safe ? <p className="font-medium text-foreground">{FAIL_SAFE_TEXT}</p> : null}
    </div>
  );
}

/** A read's disclosure: its window, entity, kind counts, reason and query. */
function ReadDetails({
  read,
  view,
  rangeText,
}: {
  read: InvestigationRead;
  view: InvestigationReadsView;
  rangeText: (from: string, to: string) => string;
}) {
  const widened = widenText(read);
  const counts = kindCountsWords(read);
  const entity = read.entity && typeof read.entity === 'object' ? read.entity : null;
  const reason = (read.reason || '').trim();
  const rows: Array<{ label: string; value: React.ReactNode; mono?: boolean }> = [];
  if (read.window_from && read.window_to) rows.push({ label: 'Window', value: rangeText(read.window_from, read.window_to) });
  if (widened) rows.push({ label: 'Widened', value: widened });
  // UNTRUSTED model text: plain text.
  if (read.widen_note) rows.push({ label: 'The AI’s note', value: read.widen_note });
  // UNTRUSTED entity value: plain text.
  if (entity?.value) rows.push({ label: entity.kind ? `Entity (${entity.kind})` : 'Entity', value: entity.value, mono: true });
  rows.push({ label: 'Kinds read', value: kindFilterWord(read) });
  // Each trigger is at least 24px tall (WCAG 2.5.8): two sit on neighbouring lines of the list.
  rows.push({
    label: 'Result',
    value: (
      <ExplainTrigger explanation={explainReadResult(read)} className="min-h-6">
        {resultWords(read)}
      </ExplainTrigger>
    ),
  });
  if (counts) {
    rows.push({
      label: 'Counts by kind',
      value: (
        <ExplainTrigger explanation={explainKindCounts(read)} className="min-h-6">
          {counts}
        </ExplainTrigger>
      ),
    });
  }
  if (read.status !== 'ok' && reason) rows.push({ label: 'Reason', value: reason });
  return (
    <div className="mt-1 space-y-2 rounded-md bg-muted/40 p-3" data-testid="read-details">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
        {rows.map((row) => (
          <React.Fragment key={row.label}>
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className={cn('min-w-0 [overflow-wrap:anywhere]', row.mono && 'font-mono')}>{row.value}</dd>
          </React.Fragment>
        ))}
      </dl>
      {view.sources_visible && read.query ? (
        /* UNTRUSTED query: inside a CodeBlock fence, copyable. */
        <CodeBlock value={read.query} caption={languageWord(read.language)} copyable wrap maxHeightClassName="max-h-40" />
      ) : null}
    </div>
  );
}

export default InvestigationReads;

/**
 * Round 19 (EVT SPEC 5.8): the ONE event sheet. Logs, a source's Events tab, a case's Evidence
 * and a chat answer's "Matching events" open an event here (it replaces the Round 18
 * `LogEventSheet`, which is gone).
 *
 * The sheet is an inspector (`SideSheet kind="inspector"`, width `record`): beside the list
 * from 1280px, so the list stays live. It reads the event again through `GET
 * /api/logs/event`, or shows the record a host already holds at once (`initial`, case
 * events) with "Read again from the source". Facts first (time in the viewer's zone, the
 * source, index and id, role and feed, level, rule, addresses, user, host, action, outcome,
 * message), then the record as a Table (every field with Filter for, Filter out, Add as
 * column, Search in any role, Ask AI and Copy value) or as JSON (searchable, Copy JSON,
 * Download). A clicked value becomes query text ONLY through `@/lib/query-text` (#9): a
 * value it refuses leaves the action disabled with the reason. On Logs the host composes
 * the filter into its query (`onFilter`); elsewhere the actions open Logs.
 *
 * Keys are handled on the sheet's own element, only with focus inside it, and never reach a
 * host's document listener (Case Manager's `[`, `/`, `j`, `k`): `[` and `]` move to the
 * previous or next event when the host offers them (from anywhere in the sheet, its Close
 * button included); on a focused field row `f` filters for the value, `F` filters it out and
 * `c` adds it as a column. Every value is untrusted source data: text nodes, never markup,
 * never a link. Nothing reaches a model.
 *
 * Moving to another event keeps the current one on screen, dimmed, until the next one lands,
 * so focus stays on Previous or Next; when focus would fall to the page (a button that went
 * away), it moves to the event's heading. A row of Surrounding events opens in the host
 * (Logs moves its open row) or, where the host has no list to move (case Evidence, source
 * Browse, chat), in place, with "Back to the first event".
 */
import * as React from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Copy, ExternalLink, Link2, ListTree, MoreHorizontal, RotateCw } from 'lucide-react';

import { copyText } from '@/lib/clipboard';
import { errorMessage } from '@/lib/errorMessage';
import { getLogEvent, logEventReasonText, type LogEventRef } from '@/lib/api-log-event';
import { REFUSED_VALUE_TEXT, andText, conditionText, type ConditionMode } from '@/lib/query-text';
import { UNDECLARED_KIND_TEXT, isAlertRow, recordKindHeading, recordKindLine, rowRecordKind } from '@/lib/record-kind';
import type { LogEventView, NavOpts } from '@/lib/types';
import type { LogExploreRow } from '@/lib/types-logs';
import { cn } from '@/lib/cn';

import { Callout, LoadingState } from '@/design-system';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { SheetDescription, SheetHeader, SheetTitle } from '@/ui/sheet';
import { SideSheet, SideSheetContent } from '@/ui/side-sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';
import { useTimeFormat } from '@/soc/appearance';
import { JsonViewer } from '@/soc/components/JsonTree';
import { RuleLink } from '@/soc/components/RuleLink';
import { SegmentedControl } from '@/soc/components/SegmentedControl';
import { IconButton } from '@/soc/components/IconButton';
import { pageHash, useNavigateOptional } from '@/soc/router';

import {
  PIVOT_KIND_WORDS,
  entityKindOfPath,
  eventRowFromLogRow,
  eventRowFromView,
  filterFieldOf,
  filterValueOf,
  flattenEvent,
  safeFileName,
  type EventField,
} from './event-fields';
import { LazyAskAi } from './LazyAskAi';
import { LogLevelBadge } from './LogLevelBadge';
import { RecordKindGlyph } from './RecordKindGlyph';
import { linkedRule, ruleLabel, ruleTitle, shownRule } from './event-columns';
import { useSourceNames } from './source-types';
import { SurroundingEvents } from './SurroundingEvents';

/** What a host already holds for the event (a case event row and its record). */
export interface EventSheetInitial {
  row: Record<string, unknown>;
  raw: Record<string, unknown>;
}

export interface EventSheetBodyProps {
  eventRef: LogEventRef;
  /** The record the host holds: render at once, no read. */
  initial?: EventSheetInitial;
  /** The explorer row the event was opened from (its source name, feed and level). */
  hint?: LogExploreRow | null;
  /** The source's severity ceiling, when the host knows it (Logs' source statuses). */
  scaleMax?: number;
  /** On Logs: compose a filter into the query. Absent: the actions open Logs. */
  onFilter?: (field: string, value: string, mode: ConditionMode) => void;
  /** On Logs: add a field column. */
  onAddColumn?: (path: string) => void;
  onPrev?: () => void;
  onNext?: () => void;
  /** Open another event (Surrounding events' rows). */
  onOpenEvent?: (ref: LogEventRef, hint: LogExploreRow) => void;
  /** The Logs link "Copy link" copies (default: this event's source around its time). */
  linkOpts?: NavOpts;
  /** Injectable for tests. */
  load?: (ref: LogEventRef, signal?: AbortSignal) => Promise<LogEventView>;
  /** Draw no title (a host that has its own). */
  headless?: boolean;
  /** A back control the host draws above the event (the surrounding event opened in place). */
  back?: React.ReactNode;
  /** Told when Surrounding events opens or closes (the sheet widens for its table). */
  onWideChange?: (wide: boolean) => void;
  /** Why an event cannot be shown, in the host's words (default `logEventReasonText`). */
  reasonText?: (reason: LogEventView['reason']) => string;
}

export interface EventSheetProps extends Omit<EventSheetBodyProps, 'eventRef' | 'headless' | 'back' | 'onWideChange'> {
  /** The event to show, or null when the sheet is closed. */
  eventRef: LogEventRef | null;
  onOpenChange: (open: boolean) => void;
  /**
   * Return focus yourself (prevent the default). Logs focuses the row whose event is open,
   * which Prev and Next may have moved far from the opener in a windowed table.
   */
  onCloseAutoFocus?: (event: Event) => void;
}

type Loaded =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  /** `ref` and `hint` belong to `view`; `pending` while the next event is read. */
  | { state: 'ready'; view: LogEventView; ref: LogEventRef; hint: LogExploreRow | null; pending?: boolean };

type SheetView = 'table' | 'json';

/** Keys a host binds on the document, kept inside the sheet. */
const HOST_KEYS: ReadonlySet<string> = new Set(['[', ']', '/', '?', 'j', 'k', 'J', 'K', 'f', 'F', 'c', 'o']);

/** The minutes either side of an event that "Open in Logs" reads. */
const AROUND_MS = 5 * 60_000;

function iso(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19)}Z`;
}

/** The `ev` key of an event (`{source_id}|{index}|{id}`). */
export function eventKey(ref: LogEventRef): string {
  return `${ref.source_id}|${ref.index ?? ''}|${ref.id}`.slice(0, 1024);
}

/** The Logs view of one event's source around its time, with the event open. */
export function logsOptsAround(ref: LogEventRef, ts: number | null, query?: string | null): NavOpts {
  const at = ts && Number.isFinite(ts) ? ts : Date.now();
  const q = andText([conditionText('@source', ref.source_id), query ?? null]);
  return {
    ...(q ? { q } : {}),
    from: iso(at - AROUND_MS),
    to: iso(at + AROUND_MS),
    ev: eventKey(ref),
  };
}

/** The view a host gave as `initial`, as the event read would answer it. */
function viewFromInitial(ref: LogEventRef, initial: EventSheetInitial): LogEventView {
  const row = initial.row;
  return {
    source_id: ref.source_id,
    source_name: typeof row.source_name === 'string' ? row.source_name : '',
    id: ref.id,
    index: ref.index ?? null,
    available: true,
    reason: null,
    ts: typeof row.ts === 'string' ? row.ts : null,
    row: row as LogEventView['row'],
    raw: initial.raw,
  };
}

/**
 * The kind line (Round 20, LOGS SPEC 6.3, `@/lib/record-kind`): "Alert, Detections feed",
 * "Event, ECS event logs feed", "Record, Firewall feed (the feed declares no role)" or
 * "Record (the source declares no role)"; an older row without `record_kind` keeps its words
 * ("Alert, Detections feed", "Event").
 */
export function roleAndFeed(row: LogExploreRow): string {
  return recordKindLine(row);
}

interface Fact {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
  title?: string;
}

function EventView({
  eventRef,
  initial,
  hint = null,
  scaleMax,
  onFilter,
  onAddColumn,
  onPrev,
  onNext,
  onOpenEvent,
  linkOpts,
  load = getLogEvent,
  headless = false,
  back,
  onWideChange,
  reasonText = logEventReasonText,
}: EventSheetBodyProps) {
  const time = useTimeFormat();
  const navigate = useNavigateOptional();
  const sourceNames = useSourceNames();
  const [loaded, setLoaded] = React.useState<Loaded>(() =>
    initial ? { state: 'ready', view: viewFromInitial(eventRef, initial), ref: eventRef, hint } : { state: 'loading' },
  );
  const latest = React.useRef({ eventRef, hint });
  latest.current = { eventRef, hint };
  const rootRef = React.useRef<HTMLDivElement>(null);
  // Back from Surrounding events returns focus to the button that opened them.
  const backToEvent = React.useRef(false);
  const [reload, setReload] = React.useState(0);
  const [announce, setAnnounce] = React.useState('');
  const [view, setView] = React.useState<SheetView>('table');
  const [find, setFind] = React.useState('');
  const [surrounding, setSurrounding] = React.useState(false);
  React.useEffect(() => onWideChange?.(surrounding), [surrounding, onWideChange]);

  const refKey = `${eventRef.source_id}\u0000${eventRef.index ?? ''}\u0000${eventRef.id}`;
  React.useEffect(() => {
    setSurrounding(false);
    if (initial && reload === 0) {
      setLoaded({ state: 'ready', view: viewFromInitial(eventRef, initial), ref: eventRef, hint: latest.current.hint });
      return undefined;
    }
    const controller = new AbortController();
    // The event on screen stays, dimmed, until the next one lands (focus stays on Next).
    setLoaded((prev) => (prev.state === 'ready' ? { ...prev, pending: true } : { state: 'loading' }));
    let pending: Promise<LogEventView>;
    try {
      pending = load(eventRef, controller.signal);
    } catch (error) {
      setLoaded({ state: 'error', message: errorMessage(error, 'The event could not be loaded.') });
      return () => controller.abort();
    }
    pending
      .then((next) => {
        if (!controller.signal.aborted) {
          setLoaded({ state: 'ready', view: next, ref: latest.current.eventRef, hint: latest.current.hint });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoaded({ state: 'error', message: errorMessage(error, 'The event could not be loaded.') });
      });
    return () => controller.abort();
    // `refKey` names the ref; the object itself may be rebuilt by a render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refKey, load, reload]);

  const ready = loaded.state === 'ready' ? loaded.view : null;
  const busy = loaded.state === 'ready' && Boolean(loaded.pending);
  // The ref and hint of the event on screen (the next one may still be reading).
  const shownRef = loaded.state === 'ready' ? loaded.ref : eventRef;
  const shownHint = loaded.state === 'ready' ? loaded.hint : hint;
  const record = React.useMemo(() => (ready?.available ? ready.raw ?? {} : {}), [ready]);
  const row = React.useMemo<LogExploreRow | null>(() => {
    if (!ready) return shownHint;
    const fromView = eventRowFromView(ready);
    return { ...fromView, ...(shownHint ?? {}), ...stripEmpty(fromView) };
  }, [ready, shownHint]);
  const levelScale = row?.scale_max ?? scaleMax ?? 100;

  // Focus that fell to the page (the control that held it went away) moves to the event's
  // heading, or to the host's Back control when the sheet draws no heading.
  React.useLayoutEffect(() => {
    const root = rootRef.current;
    if (backToEvent.current && !surrounding) {
      const opener = root?.querySelector<HTMLElement>('[data-surrounding-open]');
      if (opener) {
        backToEvent.current = false;
        opener.focus({ preventScroll: true });
        return;
      }
    }
    const active = document.activeElement as (HTMLElement & { disabled?: boolean }) | null;
    if (active && active !== document.body && active.isConnected && !active.disabled) return;
    const target =
      root?.querySelector<HTMLElement>('[data-event-heading]') ??
      root?.querySelector<HTMLElement>('[data-event-back]') ??
      root;
    target?.focus({ preventScroll: true });
  }, [refKey, surrounding, loaded.state, ready]);
  const ts = row ? row.ts_ms || Date.parse(row.ts) : null;
  const sourceName =
    row?.source_name || ready?.source_name || shownHint?.source_name || sourceNames[shownRef.source_id] || shownRef.source_id;
  const flat = React.useMemo(() => flattenEvent(record), [record]);
  const needle = find.trim().toLowerCase();
  const fields = needle
    ? flat.fields.filter((f) => f.path.toLowerCase().includes(needle) || f.text.toLowerCase().includes(needle))
    : flat.fields;

  const ownLink = linkOpts ?? logsOptsAround(shownRef, ts);
  const filterAway = (field: string, value: string, mode: ConditionMode) => {
    const cond = conditionText(field, value, mode);
    if (!cond) return;
    if (onFilter) {
      onFilter(field, value, mode);
      return;
    }
    navigate('logs', logsOptsAround(shownRef, ts, cond));
  };
  const addColumn = (path: string) => {
    if (onAddColumn) onAddColumn(path);
  };
  const copy = async (value: string, what: string) => {
    const ok = await copyText(value);
    setAnnounce(ok ? `Copied the ${what}.` : `Could not copy the ${what}.`);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const key = event.key;
    // A host's page keys (Case Manager's `[`, `/`, `?`, `j`, `k`) never see a key pressed
    // inside the sheet, handled here or not.
    if (HOST_KEYS.has(key)) event.stopPropagation();
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if ((key === '[' && onPrev) || (key === ']' && onNext)) {
      event.preventDefault();
      event.stopPropagation();
      (key === '[' ? onPrev : onNext)?.();
      return;
    }
    if (key !== 'f' && key !== 'F' && key !== 'c') return;
    const fieldRow = target.closest<HTMLElement>('[data-field-row]');
    if (!fieldRow) return;
    const field = fieldRow.dataset.field ?? '';
    const value = fieldRow.dataset.value;
    event.preventDefault();
    event.stopPropagation();
    if (key === 'c') {
      if (onAddColumn) addColumn(field);
      return;
    }
    if (value !== undefined) filterAway(field, value, key === 'F' ? 'out' : 'for');
  };

  const facts: Fact[] = row
    ? [
        { label: 'Time', value: time.eventTime(ts), mono: true, title: time.other(ts) },
        { label: 'Source', value: sourceName },
        ...(row.index ? [{ label: 'Index', value: row.index, mono: true }] : []),
        { label: 'Event id', value: row.id, mono: true },
        {
          label: 'Kind and feed',
          value: (
            <span className="inline-flex min-w-0 items-start gap-1.5" data-testid="event-kind-line">
              <RecordKindGlyph kind={rowRecordKind(row)} className={cn('mt-0.5', isAlertRow(row) ? 'text-foreground' : 'text-muted-foreground')} />
              <span>{roleAndFeed(row)}</span>
            </span>
          ),
          title: row.record_kind === 'undeclared' ? UNDECLARED_KIND_TEXT : undefined,
        },
        ...(row.level || row.severity !== undefined
          ? [{ label: 'Level', value: <LogLevelBadge level={row.level} severity={row.severity} scaleMax={levelScale} /> }]
          : []),
        ...(shownRule(row)
          ? [
              {
                label: 'Rule',
                value: (
                  <RuleLink
                    rule={linkedRule(row)}
                    sourceId={row.source_id}
                    origin="Logs"
                    title={ruleTitle(row)}
                    label={ruleLabel(row)}
                  >
                    {linkedRule(row) !== shownRule(row) ? shownRule(row) : undefined}
                  </RuleLink>
                ),
              },
            ]
          : row.rule && row.rule_kind === 'module'
            ? [{ label: 'Module', value: row.rule }]
            : []),
        ...(row.source_ip ? [{ label: 'Source IP', value: row.source_ip, mono: true }] : []),
        ...(row.dest_ip
          ? [{ label: 'Destination', value: row.dest_port ? `${row.dest_ip}:${row.dest_port}` : row.dest_ip, mono: true }]
          : []),
        ...(row.user ? [{ label: 'User', value: row.user }] : []),
        ...(row.host ? [{ label: 'Host', value: row.host }] : []),
        ...(row.action ? [{ label: 'Action', value: row.action }] : []),
        ...(row.outcome ? [{ label: 'Outcome', value: row.outcome }] : []),
        ...(row.message ? [{ label: 'Message', value: row.message }] : []),
      ]
    : [];

  if (surrounding && row) {
    return (
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- delegates the sheet's keys of its focusable rows (SPEC 5.11); not itself a control
      <div ref={rootRef} tabIndex={-1} className="flex min-h-0 flex-col gap-3 p-5 pt-4 outline-none" onKeyDown={onKeyDown}>
        {headless ? back : null}
        <SurroundingEvents
          anchor={shownRef}
          anchorRow={row}
          onBack={() => {
            setSurrounding(false);
            backToEvent.current = true;
          }}
          onOpenEvent={(ref, next) => {
            setSurrounding(false);
            onOpenEvent?.(ref, next);
          }}
        />
      </div>
    );
  }

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- delegates the sheet's keys of its focusable rows (SPEC 5.11); not itself a control
    <div ref={rootRef} tabIndex={-1} className="flex min-h-0 flex-col gap-4 p-5 pt-4 outline-none" onKeyDown={onKeyDown} data-testid="event-sheet-body">
      {back}
      {headless ? null : (
        <SheetHeader className="pr-12 text-left">
          {/* Titled by kind (R20-D4): an alert's sheet is never headed "Event". */}
          <SheetTitle tabIndex={-1} data-event-heading="" className="outline-none">
            {row ? recordKindHeading(row) : 'Event'}
          </SheetTitle>
          <SheetDescription>
            {row ? `${sourceName}, ${time.eventTime(ts)}. ` : null}
            Values are source data, shown as text and never run.
          </SheetDescription>
        </SheetHeader>
      )}
      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
      {loaded.state === 'loading' ? <LoadingState label="Loading the event" layout="panel" shape="rows" shapeRows={6} /> : null}
      {loaded.state === 'error' ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <p role="alert" className="text-critical-text">
            {loaded.message}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => setReload((n) => n + 1)}>
            Try again
          </Button>
        </div>
      ) : null}
      {ready && !ready.available ? (
        <Callout
          intent="warning"
          title="Event not available"
          data-testid="log-event-unavailable"
          data-reason={ready.reason ?? 'not_found'}
          action={
            ready.reason === 'source_unavailable' ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setReload((n) => n + 1)}>
                Try again
              </Button>
            ) : undefined
          }
        >
          {reasonText(ready.reason)}
        </Callout>
      ) : null}
      {/* Round 20 (LOGS): a list of references steps on past one that cannot be shown. */}
      {(loaded.state === 'error' || (ready && !ready.available)) && (onPrev || onNext) ? (
        <span className="flex items-center justify-end gap-1" data-testid="event-sheet-steps">
          <IconButton label="Previous event" variant="outline" size="sm" disabled={!onPrev} onClick={onPrev}>
            <ChevronLeft className="size-4" aria-hidden />
          </IconButton>
          <IconButton label="Next event" variant="outline" size="sm" disabled={!onNext} onClick={onNext}>
            <ChevronRight className="size-4" aria-hidden />
          </IconButton>
        </span>
      ) : null}
      {ready?.available && row ? (
        <div
          className={cn('flex min-w-0 flex-col gap-4', busy && 'opacity-60 motion-safe:transition-opacity')}
          aria-busy={busy || undefined}
          data-testid="event-sheet-ready"
        >
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm" data-testid="log-event-facts">
            {facts.map((fact) => (
              <React.Fragment key={fact.label}>
                <dt className="text-muted-foreground">{fact.label}</dt>
                <dd
                  className={cn(
                    'min-w-0',
                    fact.mono ? 'break-all font-mono text-xs leading-5' : '[overflow-wrap:anywhere]',
                  )}
                  title={fact.title}
                >
                  {fact.value}
                </dd>
              </React.Fragment>
            ))}
          </dl>
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl<SheetView>
              size="sm"
              aria-label="Show the event as"
              value={view}
              onValueChange={setView}
              options={[
                { value: 'table', label: 'Table' },
                { value: 'json', label: 'JSON' },
              ]}
            />
            {initial ? (
              <Button type="button" variant="ghost" size="sm" className="ml-auto gap-1.5" onClick={() => setReload((n) => n + 1)}>
                <RotateCw className="size-3.5" aria-hidden />
                Read again from the source
              </Button>
            ) : null}
          </div>
          {view === 'table' ? (
            <div className="min-w-0 space-y-2" data-testid="event-fields">
              <Input
                type="search"
                value={find}
                onChange={(e) => setFind(e.target.value)}
                placeholder="Find a field or value"
                aria-label="Find a field or value"
                className="h-8 text-sm"
              />
              <ul className="divide-y divide-border/70 rounded-md border border-border bg-card" aria-label="Event fields">
                {fields.map((field, index) => (
                  <FieldRow
                    key={`${field.path}-${index}`}
                    field={field}
                    onFilter={filterAway}
                    onAddColumn={onAddColumn ? addColumn : undefined}
                    onSearchAnyRole={(kind, value) => {
                      const cond = conditionText(`@${kind}`, value, 'for');
                      if (!cond) return;
                      if (onFilter) onFilter(`@${kind}`, value, 'for');
                      else navigate('logs', { q: cond, from: 'now-7d', to: 'now' });
                    }}
                    onCopy={(value) => void copy(value, 'value')}
                  />
                ))}
                {!fields.length ? (
                  <li className="px-3 py-2 text-sm text-muted-foreground">No field or value matches.</li>
                ) : null}
              </ul>
              {flat.total > flat.fields.length ? (
                <p className="text-xs text-muted-foreground">
                  {`and ${(flat.total - flat.fields.length).toLocaleString('en-US')} more fields; the JSON view has them all.`}
                </p>
              ) : null}
            </div>
          ) : (
            <JsonViewer
              value={record}
              label="Raw event"
              filename={`${safeFileName(eventRef.id)}.json`}
              onCopied={(ok) => setAnnounce(ok ? 'Copied the event.' : 'Could not copy the event.')}
            />
          )}
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3" data-testid="event-sheet-footer">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => void copy(`${window.location.origin}${window.location.pathname}${pageHash('logs', ownLink)}`, 'link')}
            >
              <Link2 className="size-3.5" aria-hidden />
              Copy link
            </Button>
            <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => setSurrounding(true)} data-surrounding-open="">
              <ListTree className="size-3.5" aria-hidden />
              Surrounding events
            </Button>
            {onFilter ? null : (
              <Button asChild variant="ghost" size="sm" className="gap-1.5">
                <a href={pageHash('logs', logsOptsAround(shownRef, ts))}>
                  <ExternalLink className="size-3.5" aria-hidden />
                  Open in Logs
                </a>
              </Button>
            )}
            {onPrev || onNext ? (
              <span className="ml-auto flex items-center gap-1">
                <IconButton label="Previous event" variant="outline" size="sm" disabled={!onPrev} onClick={onPrev}>
                  <ChevronLeft className="size-4" aria-hidden />
                </IconButton>
                <IconButton label="Next event" variant="outline" size="sm" disabled={!onNext} onClick={onNext}>
                  <ChevronRight className="size-4" aria-hidden />
                </IconButton>
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The event body of the sheet. A row of Surrounding events opens in the host when the host
 * moves its own list (`onOpenEvent`, Logs); otherwise it opens here, in place, with "Back to
 * the first event" (case Evidence, a source's Events tab, chat), so every host's sheet can
 * walk the neighbours.
 */
export function EventSheetBody(props: EventSheetBodyProps) {
  const hostKey = `${props.eventRef.source_id}\u0000${props.eventRef.index ?? ''}\u0000${props.eventRef.id}`;
  const [inner, setInner] = React.useState<{ host: string; ref: LogEventRef; hint: LogExploreRow } | null>(null);
  // A new event from the host (its Previous, Next or another row) drops the one opened here.
  const shown = inner && inner.host === hostKey ? inner : null;
  const openHere = React.useCallback((ref: LogEventRef, hint: LogExploreRow) => setInner({ host: hostKey, ref, hint }), [hostKey]);
  const onOpenEvent = props.onOpenEvent ?? openHere;
  if (!shown) return <EventView {...props} onOpenEvent={onOpenEvent} />;
  return (
    <EventView
      {...props}
      eventRef={shown.ref}
      initial={undefined}
      hint={shown.hint}
      linkOpts={undefined}
      onOpenEvent={onOpenEvent}
      back={
        <div className="flex flex-wrap items-center gap-1">
          {props.back}
          <EventBackButton label="Back to the first event" onClick={() => setInner(null)} />
        </div>
      }
    />
  );
}

/** The fields a read actually carried, so a host's hint never hides a fresher value. */
function stripEmpty(row: LogExploreRow): Partial<LogExploreRow> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value !== undefined && value !== '' && !(key === 'ts_ms' && value === 0)) out[key] = value;
  }
  return out as Partial<LogExploreRow>;
}

function FieldRow({
  field,
  onFilter,
  onAddColumn,
  onSearchAnyRole,
  onCopy,
}: {
  field: EventField;
  onFilter: (field: string, value: string, mode: ConditionMode) => void;
  onAddColumn?: (path: string) => void;
  onSearchAnyRole: (kind: NonNullable<ReturnType<typeof entityKindOfPath>>, value: string) => void;
  onCopy: (value: string) => void;
}) {
  const path = filterFieldOf(field.path);
  const value = filterValueOf(field.value);
  const forText = value !== null ? conditionText(path, value, 'for') : null;
  const kind = entityKindOfPath(path);
  const anyRole = kind && value !== null ? conditionText(`@${kind}`, value, 'for') : null;
  const refused = forText === null;
  return (
    <li
      className="group/ask grid grid-cols-1 gap-x-3 gap-y-0.5 px-3 py-1.5 text-xs focus-within:bg-accent/40 sm:grid-cols-[minmax(8rem,40%)_minmax(0,1fr)_auto]"
      data-field-row=""
      data-field={path}
      {...(value !== null && !refused ? { 'data-value': value } : {})}
    >
      {/* Long paths wrap at dots; the value keeps at least half the width. */}
      <span className="min-w-0 font-mono text-muted-foreground [overflow-wrap:anywhere]">{field.path}</span>
      <span className="flex min-w-0 items-start gap-1.5">
        <span className="min-w-0 font-mono text-foreground [overflow-wrap:anywhere]">{field.text}</span>
        {kind && value !== null ? <LazyAskAi kind={kind} value={value} /> : null}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Actions for ${field.path}`}
            className="inline-flex size-6 items-center justify-center self-start rounded-sm text-muted-foreground hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MoreHorizontal className="size-4" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuItem disabled={refused} onSelect={() => value !== null && onFilter(path, value, 'for')} title={refused ? REFUSED_VALUE_TEXT : undefined}>
            Filter for this value
          </DropdownMenuItem>
          <DropdownMenuItem disabled={refused} onSelect={() => value !== null && onFilter(path, value, 'out')} title={refused ? REFUSED_VALUE_TEXT : undefined}>
            Filter out this value
          </DropdownMenuItem>
          {onAddColumn ? <DropdownMenuItem onSelect={() => onAddColumn(path)}>Add as column</DropdownMenuItem> : null}
          {kind ? (
            <DropdownMenuItem
              disabled={anyRole === null}
              title={anyRole === null ? REFUSED_VALUE_TEXT : undefined}
              onSelect={() => value !== null && onSearchAnyRole(kind, value)}
            >
              {`Search this ${PIVOT_KIND_WORDS[kind]} in any role`}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => onCopy(value ?? field.text)}>
            <Copy className="size-3.5" aria-hidden />
            Copy value
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {refused && value !== null ? <span className="sr-only">{REFUSED_VALUE_TEXT}</span> : null}
    </li>
  );
}

/** The event in an inspector beside the list (modal below 1280px). Focus returns to the opener. */
export function EventSheet({ eventRef, onOpenChange, onCloseAutoFocus, ...body }: EventSheetProps) {
  const open = eventRef !== null;
  // Keep the last event while the sheet animates closed.
  const [shown, setShown] = React.useState<LogEventRef | null>(eventRef);
  const [wide, setWide] = React.useState(false);
  React.useEffect(() => {
    if (eventRef) setShown(eventRef);
  }, [eventRef]);
  // `[` and `]` from anywhere in the sheet, its Close button included (the sheet puts focus
  // there when it opens); the body handles them first for focus inside it.
  const onSheetKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
    if (HOST_KEYS.has(event.key)) event.stopPropagation();
    if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]')) return;
    const step = event.key === '[' ? body.onPrev : event.key === ']' ? body.onNext : undefined;
    if (!step) return;
    event.preventDefault();
    step();
  };
  return (
    <SideSheet kind="inspector" open={open} onOpenChange={onOpenChange}>
      <SideSheetContent
        width={wide ? 'wide' : 'record'}
        className="gap-0 overflow-y-auto p-0"
        data-testid="log-event-sheet"
        onCloseAutoFocus={onCloseAutoFocus}
        onKeyDown={onSheetKeyDown}
      >
        {shown ? <EventSheetBody eventRef={shown} {...body} onWideChange={setWide} /> : null}
      </SideSheetContent>
    </SideSheet>
  );
}

/** A Back control for an event shown in place of another ("Back to the first event"). */
export function EventBackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="sm" className="-ml-2 w-fit gap-1.5" onClick={onClick} data-event-back="">
      <ArrowLeft className="size-4" aria-hidden />
      {label}
    </Button>
  );
}

export { eventRowFromLogRow };
export default EventSheet;

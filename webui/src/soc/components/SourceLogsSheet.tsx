/**
 * SourceLogsSheet: a source's "Browse logs" (Round 19, EVT SPEC 5.12). An inspector
 * (`SideSheet kind="inspector"`, width `wide`) with the source's events of the last 24 hours,
 * read through the Logs explorer's search (`POST /api/logs/explore/search` with
 * `@source:"<id>"`, 50 rows, written by the one value-to-text serialiser) and drawn in the
 * one `EventTable` (time, level, rule, host, message). Opening a row shows that event in
 * place of the list (the `EventSheet` body, with "Back to recent events"), never a second
 * inspector on top. "Open in Logs" opens the same query in the explorer.
 *
 * Props and the export name are unchanged, so the Sources page keeps its call. Every value is
 * untrusted source data, shown as text (#9). The read is audited on the server
 * (`logs.searched`); nothing here writes, and nothing reaches a model.
 */
import * as React from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';

import { conditionText } from '@/lib/query-text';
import { errorMessage } from '@/lib/errorMessage';
import { isDroppedLogsError, searchLogs } from '@/lib/api-logs';
import type { LogEventRef } from '@/lib/api-log-event';
import type { SourceInstance } from '@/lib/types';
import type { LogExploreResult, LogExploreRow } from '@/lib/types-logs';

import { LoadingState } from '@/design-system';
import { Button } from '@/ui/button';
import { SheetDescription, SheetHeader, SheetTitle } from '@/ui/sheet';
import { SideSheet, SideSheetContent } from '@/ui/side-sheet';
import { pageHash } from '@/soc/router';

import { EventBackButton, EventSheetBody } from './logs/EventSheet';
import { EventTable } from './logs/EventTable';
import type { EventColumnId } from './logs/event-columns';

/** The rows a Browse reads (the newest of the last 24 hours). */
export const SOURCE_BROWSE_ROWS = 50;
/** The window a Browse reads. */
const BROWSE_FROM = 'now-24h';
const BROWSE_COLUMNS: readonly EventColumnId[] = ['time', 'level', 'rule', 'host', 'message'];

export interface SourceLogsSheetProps {
  /** The source whose logs to browse; null/undefined keeps the sheet closed. */
  source: SourceInstance | null;
  onClose: () => void;
  /**
   * The sheet opens from state (a row menu item), so it has no Radix trigger to hand focus
   * back to. The host passes its opener-focus handler (SPEC 3.3: Esc returns focus to the
   * element that opened the layer).
   */
  onCloseAutoFocus?: (event: Event) => void;
  /** Injectable for tests. */
  search?: typeof searchLogs;
}

type Loaded =
  | { state: 'loading'; previous: LogExploreResult | null }
  | { state: 'ready'; result: LogExploreResult }
  | { state: 'error'; message: string };

export const SourceLogsSheet: React.FC<SourceLogsSheetProps> = ({ source, onClose, onCloseAutoFocus, search = searchLogs }) => {
  const open = !!source;
  const [shown, setShown] = React.useState<SourceInstance | null>(source);
  React.useEffect(() => {
    if (source) setShown(source);
  }, [source]);
  return (
    <SideSheet kind="inspector" open={open} onOpenChange={(next) => !next && onClose()}>
      <SideSheetContent
        width="wide"
        className="flex flex-col gap-0 overflow-y-auto p-0"
        aria-describedby={undefined}
        onCloseAutoFocus={onCloseAutoFocus}
        data-testid="source-logs-sheet"
      >
        {shown ? <SourceBrowse key={shown.id} source={shown} search={search} /> : null}
      </SideSheetContent>
    </SideSheet>
  );
};

function SourceBrowse({ source, search }: { source: SourceInstance; search: typeof searchLogs }) {
  const name = source.display_name || source.id;
  const query = conditionText('@source', source.id) ?? '';
  const [loaded, setLoaded] = React.useState<Loaded>({ state: 'loading', previous: null });
  const [reload, setReload] = React.useState(0);
  const [event, setEvent] = React.useState<{ ref: LogEventRef; row: LogExploreRow; index: number } | null>(null);
  const listFocus = React.useRef<number | null>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    setLoaded((prev) => ({ state: 'loading', previous: prev.state === 'ready' ? prev.result : null }));
    const now = Date.now();
    search(
      {
        q: query,
        from: new Date(now - 86_400_000).toISOString(),
        to: new Date(now).toISOString(),
        now_ms: now,
        lane: 'browse',
        sort: 'desc',
        size: SOURCE_BROWSE_ROWS,
      },
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted) setLoaded({ state: 'ready', result });
      })
      .catch((error: unknown) => {
        if (isDroppedLogsError(error, controller.signal)) return;
        setLoaded({ state: 'error', message: errorMessage(error, 'The events could not be loaded.') });
      });
    return () => controller.abort();
  }, [query, reload, search]);

  // Back to the list puts focus on the row that was open.
  React.useLayoutEffect(() => {
    if (event || listFocus.current === null) return;
    const index = listFocus.current;
    listFocus.current = null;
    document.querySelector<HTMLElement>(`[data-testid="source-logs-sheet"] [data-event-open="${index}"]`)?.focus();
  }, [event]);

  const result = loaded.state === 'ready' ? loaded.result : loaded.state === 'loading' ? loaded.previous : null;
  const rows = result?.rows ?? [];
  const status = result?.sources?.find((s) => s.source_id === source.id);
  const logsHref = pageHash('logs', { ...(query ? { q: query } : {}), from: BROWSE_FROM, to: 'now' });

  if (event) {
    return (
      <EventSheetBody
        eventRef={event.ref}
        hint={event.row}
        back={
          <EventBackButton
            label="Back to recent events"
            onClick={() => {
              listFocus.current = event.index;
              setEvent(null);
            }}
          />
        }
        onPrev={event.index > 0 ? () => setEvent({ ref: refOf(rows[event.index - 1]), row: rows[event.index - 1], index: event.index - 1 }) : undefined}
        onNext={
          event.index + 1 < rows.length
            ? () => setEvent({ ref: refOf(rows[event.index + 1]), row: rows[event.index + 1], index: event.index + 1 })
            : undefined
        }
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-col gap-4 p-5 pt-4" data-testid="source-browse">
      <SheetHeader className="pr-12 text-left">
        <SheetTitle>{`${name}: recent events`}</SheetTitle>
        <SheetDescription>
          The newest events of the last 24 hours. Values are source data, shown as text and never run.
        </SheetDescription>
      </SheetHeader>
      {source.enabled === false ? (
        <p className="text-sm text-muted-foreground" data-testid="source-browse-off">
          This source is turned off, so nothing new arrives from it. These are the events it still holds.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {status?.total ? (
          <span className="tabular-nums text-muted-foreground" data-testid="source-browse-count">
            {`${rows.length.toLocaleString('en-US')} of ${status.total.relation === 'gte' ? 'at least ' : ''}${(status.total.count ?? 0).toLocaleString('en-US')} events`}
            {status.mode === 'ring' ? ', held in memory' : ''}
          </span>
        ) : null}
        <span className="ml-auto flex items-center gap-1">
          <Button type="button" variant="ghost" size="sm" className="gap-1.5" onClick={() => setReload((n) => n + 1)}>
            <RefreshCw className="size-3.5" aria-hidden />
            Refresh
          </Button>
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <a href={logsHref}>
              <ExternalLink className="size-3.5" aria-hidden />
              Open in Logs
            </a>
          </Button>
        </span>
      </div>
      {loaded.state === 'loading' && !result ? <LoadingState label="Loading the events" layout="panel" shape="rows" shapeRows={6} /> : null}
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
      {status && (status.error || status.ok === false) ? (
        <p className="text-sm text-muted-foreground" role="status">
          {status.error === 'timeout' ? 'The source did not answer in time.' : 'The source could not be read.'}
        </p>
      ) : null}
      {result ? (
        <div className={loaded.state === 'loading' ? 'opacity-60' : undefined} aria-busy={loaded.state === 'loading'}>
          <EventTable
            rows={rows}
            columns={BROWSE_COLUMNS}
            caption={`Recent events from ${name}`}
            scaleMaxBySource={{ [source.id]: status?.scale_max ?? source.severity_scale_max ?? 100 }}
            emptyText="No events in the last 24 hours."
            ruleOrigin={name}
            onOpenEvent={(row, index) => setEvent({ ref: refOf(row), row, index })}
          />
        </div>
      ) : null}
    </div>
  );
}

function refOf(row: LogExploreRow): LogEventRef {
  return { source_id: row.source_id, id: row.id, index: row.index ?? null };
}

export default SourceLogsSheet;

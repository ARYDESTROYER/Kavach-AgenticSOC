/**
 * "View event": one raw log event in a side sheet (Round 18, LOGQ SPEC §8, BLOCKS
 * amendment 40). A chat answer's "Matching events" table carries, per row, a reference
 * to the event it shows (`event_refs`); this sheet reads the whole event again through
 * `GET /api/logs/event` when it opens and shows its main fields and the full document in
 * the shared searchable JSON tree, with Copy JSON and Download.
 *
 * Every value is untrusted source data (#9): text nodes in the tree and the field list,
 * never markup, never a link. The sheet only reads: nothing changes and nothing reaches
 * a model. When the source no longer holds the event (aged out of a live-tail ring, past
 * its retention) or does not answer, the sheet says so in words, with Try again for a
 * source that did not answer. Closing returns focus to the row's button.
 */
import * as React from 'react';

import { getLogEvent, logEventReasonText, type LogEventRef } from '@/lib/api-log-event';
import { errorMessage } from '@/lib/errorMessage';
import type { LogEventView } from '@/lib/types';

import { Callout, LoadingState } from '@/design-system';
import { Button } from '@/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/sheet';

import { JsonViewer } from '@/soc/components/JsonTree';

export interface LogEventSheetProps {
  /** The event to show, or null when the sheet is closed. */
  eventRef: LogEventRef | null;
  onOpenChange: (open: boolean) => void;
  /** Injectable for tests. */
  load?: (ref: LogEventRef, signal?: AbortSignal) => Promise<LogEventView>;
}

type Loaded =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; view: LogEventView };

const pad = (n: number) => String(n).padStart(2, '0');

/** An event time in UTC to the second ("2026-12-07 19:33:23 UTC"), as written when unreadable. */
export function eventTimeUtc(ts: string): string {
  const ms = Date.parse(ts);
  if (!Number.isFinite(ms)) return ts;
  const d = new Date(ms);
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`
  );
}

/** The main fields of the row projection, in reading order, as `[label, value]`. */
export function eventFacts(view: LogEventView): Array<[string, string]> {
  const row = view.row ?? {};
  const text = (value: unknown): string =>
    value === null || value === undefined || value === '' ? '' : typeof value === 'string' ? value : String(value);
  const facts: Array<[string, string]> = [
    ['Time', view.ts ? eventTimeUtc(view.ts) : ''],
    ['Source', view.source_name || view.source_id],
    ['Index', view.index ?? ''],
    ['Event id', view.id],
    ['Source IP', text(row.source_ip)],
    ['User', text(row.user)],
    ['Host', text(row.host)],
    ['Rule', text(row.rule)],
    ['Message', text(row.message)],
  ];
  return facts.filter(([, value]) => value !== '');
}

/** A file name for Download built from the event id (letters, digits, dot, dash, underscore). */
function eventFilename(view: LogEventView): string {
  const stem = view.id.replace(/[^\w.-]+/g, '_').slice(0, 100) || 'event';
  return `${stem}.json`;
}

export const LogEventSheet: React.FC<LogEventSheetProps> = ({ eventRef, onOpenChange, load = getLogEvent }) => {
  const open = eventRef !== null;
  const [loaded, setLoaded] = React.useState<Loaded>({ state: 'loading' });
  const [reload, setReload] = React.useState(0);
  const [announce, setAnnounce] = React.useState('');
  // Where focus was when the sheet opened (the row's View event button): the sheet opens
  // from state, so Radix has no trigger to return focus to.
  const opener = React.useRef<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    if (open && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
      opener.current = document.activeElement;
    }
  }, [open]);

  const refKey = eventRef ? `${eventRef.source_id}\u0000${eventRef.index ?? ''}\u0000${eventRef.id}` : '';
  React.useEffect(() => {
    if (!eventRef) return undefined;
    const controller = new AbortController();
    setLoaded({ state: 'loading' });
    let pending: Promise<LogEventView>;
    try {
      pending = load(eventRef, controller.signal);
    } catch (error) {
      setLoaded({ state: 'error', message: errorMessage(error, 'The event could not be loaded.') });
      return () => controller.abort();
    }
    pending
      .then((view) => {
        if (!controller.signal.aborted) setLoaded({ state: 'ready', view });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoaded({ state: 'error', message: errorMessage(error, 'The event could not be loaded.') });
      });
    return () => controller.abort();
    // `refKey` names the ref; the object itself may be rebuilt by a render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refKey, load, reload]);

  const view = loaded.state === 'ready' ? loaded.view : null;
  const facts = view?.available ? eventFacts(view) : [];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        size="lg"
        className="gap-0 overflow-y-auto p-0"
        data-testid="log-event-sheet"
        onCloseAutoFocus={(event) => {
          const target = opener.current;
          if (target?.isConnected) {
            event.preventDefault();
            target.focus();
          }
        }}
      >
        <div className="flex min-h-0 flex-col gap-4 p-5 pt-4">
          <SheetHeader className="pr-12 text-left">
            <SheetTitle>Raw event</SheetTitle>
            <SheetDescription>
              The event exactly as {view?.source_name || eventRef?.source_id || 'the source'} holds it, read again
              from the source. Values are untrusted source data, shown as text and never run.
            </SheetDescription>
          </SheetHeader>
          <p aria-live="polite" className="sr-only">
            {announce}
          </p>
          {loaded.state === 'loading' ? (
            <LoadingState label="Loading the event" layout="panel" shape="rows" shapeRows={6} />
          ) : null}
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
          {view && !view.available ? (
            <Callout
              intent="warning"
              title="Event not available"
              data-testid="log-event-unavailable"
              data-reason={view.reason ?? 'not_found'}
              action={
                view.reason === 'source_unavailable' ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => setReload((n) => n + 1)}>
                    Try again
                  </Button>
                ) : undefined
              }
            >
              {logEventReasonText(view.reason)}
            </Callout>
          ) : null}
          {view?.available ? (
            <>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm" data-testid="log-event-facts">
                {facts.map(([label, value]) => (
                  <React.Fragment key={label}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className={label === 'Message' ? 'min-w-0 [overflow-wrap:anywhere]' : 'min-w-0 break-all font-mono text-xs leading-5'}>
                      {value}
                    </dd>
                  </React.Fragment>
                ))}
              </dl>
              <JsonViewer
                value={view.raw}
                label="Raw event"
                filename={eventFilename(view)}
                onCopied={(ok) => setAnnounce(ok ? 'Copied the event.' : 'Could not copy the event.')}
              />
            </>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default LogEventSheet;

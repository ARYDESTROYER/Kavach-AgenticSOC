/**
 * Round 19 (EVT SPEC 5.9): the events around one event, inside the event sheet. "Around"
 * picks the same source, the same host or the same user; the table shows the earlier
 * events, the event itself marked "This event" and kept in view, and the later ones, read
 * through `GET /api/logs/explore/context` (which writes the coalesced `logs.event_viewed`
 * row). "Show 5 earlier" and "Show 5 later" grow each side (then 25 at a time, up to 100).
 * A day row names the first rows' day and each day after it, so rows that cross midnight
 * never read as one day. Every value is untrusted source data (#9): text nodes only.
 */
import * as React from 'react';
import { ArrowLeft } from 'lucide-react';

import { errorMessage } from '@/lib/errorMessage';
import { isDroppedLogsError, logsContext } from '@/lib/api-logs';
import type { LogEventRef } from '@/lib/api-log-event';
import type { LogContextResult, LogContextSame, LogExploreRow } from '@/lib/types-logs';

import { LoadingState } from '@/design-system';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { SegmentedControl } from '@/soc/components/SegmentedControl';

import { EventTable } from './EventTable';
import type { EventColumnId } from './event-columns';

const COLUMNS: readonly EventColumnId[] = ['time', 'level', 'host', 'user', 'message'];
/** Each side starts at 10 (the route's default) and grows to 100. */
const START = 10;
const MAX = 100;

/** The next count of a side: 5 more at first, then 25 at a time, never past 100. */
export function nextSideCount(current: number): number {
  return Math.min(MAX, current + (current < START + 5 ? 5 : 25));
}

const SAME_WORDS: Record<LogContextSame, string> = { source: 'source', host: 'host', user: 'user' };
/** "in this source", "on this host", "for this user". */
const SIDE_WORDS: Record<LogContextSame, string> = { source: 'in this source', host: 'on this host', user: 'for this user' };

export interface SurroundingEventsProps {
  anchor: LogEventRef;
  anchorRow: LogExploreRow;
  onBack: () => void;
  /** Open one of the surrounding events in the sheet. */
  onOpenEvent?: (ref: LogEventRef, row: LogExploreRow) => void;
  /** Injectable for tests. */
  load?: typeof logsContext;
}

function asRows(list: ReadonlyArray<unknown> | undefined): LogExploreRow[] {
  return (list ?? []).filter((row): row is LogExploreRow => !!row && typeof row === 'object' && 'id' in row);
}

export function SurroundingEvents({ anchor, anchorRow, onBack, onOpenEvent, load = logsContext }: SurroundingEventsProps) {
  const [same, setSame] = React.useState<LogContextSame>('source');
  const [before, setBefore] = React.useState(START);
  const [after, setAfter] = React.useState(START);
  const [result, setResult] = React.useState<LogContextResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [retry, setRetry] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    load({ source_id: anchor.source_id, id: anchor.id, index: anchor.index ?? null, before, after, same, lane: 'context' }, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setResult(next);
      })
      .catch((e: unknown) => {
        if (isDroppedLogsError(e, controller.signal)) return;
        setError(errorMessage(e, 'The surrounding events could not be loaded.'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [anchor.source_id, anchor.id, anchor.index, before, after, same, load, retry]);

  const earlier = asRows(result?.before);
  const later = asRows(result?.after);
  const anchorShown = (result?.anchor as LogExploreRow | null | undefined) ?? anchorRow;
  // The table reads oldest first: the earlier events (sent newest first) reversed.
  const rows = React.useMemo(() => [...[...earlier].reverse(), anchorShown, ...later], [earlier, anchorShown, later]);
  const anchorIndex = earlier.length;
  const word = SAME_WORDS[same];

  return (
    <section aria-labelledby="surrounding-title" className="flex min-h-0 flex-col gap-3" data-testid="surrounding-events">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="ghost" size="sm" className="-ml-2 gap-1.5" onClick={onBack}>
          <ArrowLeft className="size-4" aria-hidden />
          Back to the event
        </Button>
      </div>
      <h3 id="surrounding-title" className="text-sm font-semibold text-foreground">
        Surrounding events
      </h3>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground" aria-hidden>
          Around
        </span>
        <SegmentedControl<LogContextSame>
          size="sm"
          aria-label="Around"
          value={same}
          onValueChange={(next) => {
            setSame(next);
            setBefore(START);
            setAfter(START);
          }}
          options={[
            { value: 'source', label: 'Same source' },
            { value: 'host', label: 'Same host' },
            { value: 'user', label: 'Same user' },
          ]}
        />
      </div>
      {result?.same_unavailable ? (
        <p className="text-sm text-muted-foreground">{`This event has no ${word}, so these are the source's events.`}</p>
      ) : null}
      {error ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <p role="alert" className="text-critical-text">
            {error}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => setRetry((n) => n + 1)}>
            Try again
          </Button>
        </div>
      ) : null}
      {!result && loading ? <LoadingState label="Loading the surrounding events" layout="inline" /> : null}
      {result && result.available === false ? (
        <p className="text-sm text-muted-foreground">The source no longer holds this event, so its neighbours cannot be read.</p>
      ) : null}
      {result && result.available !== false ? (
        <div className="space-y-2" aria-busy={loading}>
          {result.before_more && before < MAX ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setBefore(nextSideCount(before))}>
              {`Show ${nextSideCount(before) - before} earlier`}
            </Button>
          ) : null}
          {!earlier.length ? (
            <p className="text-xs text-muted-foreground">{`No earlier events ${SIDE_WORDS[same]}.`}</p>
          ) : null}
          <EventTable
            rows={rows}
            columns={COLUMNS}
            caption="Surrounding events"
            openIndex={anchorIndex}
            leadingDay
            onOpenEvent={(row, index) => {
              if (index === anchorIndex) return;
              onOpenEvent?.({ source_id: row.source_id, id: row.id, index: row.index ?? null }, row);
            }}
            marker={(_row, index) =>
              index === anchorIndex ? (
                <Badge variant="outline" size="sm" className="shrink-0">
                  This event
                </Badge>
              ) : null
            }
          />
          {!later.length ? (
            <p className="text-xs text-muted-foreground">{`No later events ${SIDE_WORDS[same]}.`}</p>
          ) : null}
          {result.after_more && after < MAX ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setAfter(nextSideCount(after))}>
              {`Show ${nextSideCount(after) - after} later`}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export default SurroundingEvents;

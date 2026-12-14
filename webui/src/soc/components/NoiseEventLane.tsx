/**
 * Round 19 (EVR, SPEC 5.6): the noise flow's records from event feeds.
 *
 * * The role split: "Records ingested 12,450, of which 12,000 from event feeds", with
 *   " from {date}" while hours before the upgrade carry no split.
 * * The Event activity lane, only when the server sends `event_lane`: records from event
 *   feeds, event clusters, open Event activity and event clusters sent on a signal, each
 *   with an Explain.
 *
 * Every figure is an aggregate count from `GET /api/metrics/noise-reduction` (#7), as text.
 */
import { fmtNumber } from '@/lib/format';
import { explainEventLaneFigure } from '@/lib/explain/events';
import { formatDay } from '@/lib/time';
import type { NoiseReduction } from '@/lib/types';
import { ExplainTrigger } from '@/design-system/explain';
import { Button } from '@/ui/button';
import { useViewerZone } from '@/soc/appearance';
import { useNavigateOptional } from '@/soc/router';

/** "of which 12,000 from event feeds" (and " from 6 Dec 2026" when the split is partial). */
export function roleSplitText(data: NoiseReduction, zone: 'local' | 'utc' = 'local'): string | null {
  const split = data.role_split;
  if (!split?.available || typeof split.events_ingested !== 'number' || split.events_ingested <= 0) return null;
  const since = !split.complete && split.from ? ` from ${formatDay(split.from, { zone })}` : '';
  return `of which ${fmtNumber(split.events_ingested)} from event feeds${since}`;
}

/** The first stage's total (every record ingested in the window), or null. */
function ingestedStage(data: NoiseReduction): number | null {
  const stage = (data.stages ?? []).find((s) => s && s.key === 'ingested');
  return typeof stage?.total === 'number' && Number.isFinite(stage.total) ? stage.total : null;
}

const LANE: ReadonlyArray<{ key: 'records' | 'clusters' | 'event_activity_open' | 'forwarded_on_signal'; label: string }> = [
  { key: 'records', label: 'Records from event feeds' },
  { key: 'clusters', label: 'Event clusters' },
  { key: 'event_activity_open', label: 'Open Event activity' },
  { key: 'forwarded_on_signal', label: 'Sent on a signal' },
];

export function NoiseEventLane({ data }: { data: NoiseReduction }) {
  const zone = useViewerZone();
  const navigate = useNavigateOptional();
  const split = roleSplitText(data, zone);
  const lane = data.event_lane ?? null;
  if (!split && !lane) return null;
  return (
    <div className="mt-3 space-y-2" data-testid="noise-event-notes">
      {split ? (
        <p className="text-xs tabular-nums text-muted-foreground" data-testid="noise-role-split">
          {`Records ingested ${fmtNumber(ingestedStage(data))}, ${split}.`}
        </p>
      ) : null}
      {lane ? (
        <section
          aria-label="Event activity"
          data-testid="noise-event-lane"
          className="@container/lane rounded-md border border-border/70 px-3 py-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="text-xs font-medium text-foreground">Event activity</p>
            {/* A link button, not PanelLink: the panel-link module would join the preload list
                of every route that draws the noise flow, in the entry chunk (D36). */}
            <Button
              variant="link"
              size="sm"
              data-testid="noise-event-lane-open"
              className="h-auto min-h-6 px-0 text-xs"
              onClick={() => navigate('case_manager', { queueScope: 'events' })}
            >
              Open Event activity
            </Button>
          </div>
          <dl className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-2 @[32rem]/lane:grid-cols-4">
            {LANE.map(({ key, label }) => (
              <div key={key} className="flex min-w-0 flex-col" data-lane-figure={key}>
                <dt className="flex-1 break-words text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm font-semibold tabular-nums text-foreground">
                  {typeof lane[key] === 'number' ? (
                    <ExplainTrigger explanation={explainEventLaneFigure({ key, value: lane[key] })}>
                      <span>{fmtNumber(lane[key])}</span>
                    </ExplainTrigger>
                  ) : (
                    // The store could not count it now: a dash, never a figure from the window.
                    <span>{fmtNumber(null)}</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </div>
  );
}

export default NoiseEventLane;

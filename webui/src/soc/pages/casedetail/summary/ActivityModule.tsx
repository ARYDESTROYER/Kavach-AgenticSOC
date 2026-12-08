/**
 * The Summary's "Activity" module (Round 18; the Round 17 Timeline list before it): two
 * lanes with their own scales, never one axis (critique 6.1), so a ten-minute burst of
 * events and a four-day hold both read correctly.
 *
 *   DETECTION WINDOW  the events behind the case on their own time axis: one tick per event
 *                     from the lazy events read (taller and darker for a higher source
 *                     severity among the case's own events), a histogram past 60 events, or
 *                     without the read a span bar from the first event to the first event
 *                     plus the span recorded at scoring, labelled "at scoring";
 *   "Xm to detect"    the first event to the case's opening, between the lanes;
 *   CASE CLOCK        the case's life from its opening to its close or to now, with braces
 *                     for the time to the first response and to the close, and numbered
 *                     markers for the case history (the code, people, arriving events),
 *                     listed under the lane with their times in UTC.
 *
 * Each lane is `role="img"` with the whole reading; the marker list and a visually hidden
 * list carry the data in words. "All activity" opens Activity (Alt+5); "How this case was
 * built" opens the six-stage story beside the case.
 *
 * SECURITY (#9): a person's name and every event value are UNTRUSTED, rendered as text
 * nodes; titles are Console words. Read only (#3).
 */
import * as React from 'react';
import { ArrowDown } from 'lucide-react';

import type { Case } from '@/lib/types';
import { cn } from '@/lib/cn';

import { severityBand } from '@/soc/components/badges';
import { ProvenanceTag } from '@/soc/components/ProvenanceTag';

import {
  caseClockLane,
  clockUtc,
  dayClockUtc,
  detectionLane,
  laneLabel,
  spanWords,
  type CaseClockLane,
  type ClockMarker,
  type DetectionLane,
  type EventsReadState,
} from './activity-model';
import { detectionLead } from './model';
import { SrList } from './parts';
import { QUIET_LINK, SummaryLink, SummaryModule } from './SummaryModule';

/** The tick ink for the case's severity band (the severity axis, `SEVERITY_COLOR`). */
const SEVERITY_FILL: Record<string, string> = {
  critical: 'bg-critical',
  high: 'bg-high',
  medium: 'bg-medium',
  low: 'bg-low',
  info: 'bg-info',
};

/** A marker's disk by who produced the row (the source, the code or a person). */
const MARKER_TONE: Record<ClockMarker['kind'], string> = {
  source: 'border-info bg-info/15 text-foreground',
  code: 'border-border-strong bg-panel text-foreground',
  analyst: 'border-foreground bg-foreground text-background',
};

/** The case clock's markers are 20px disks: their centres stay this far inside the lane. */
const LANE_INSET = 10;

/** A 0 to 1 position on the case clock as a CSS left, kept inside the lane's inset. */
function onLane(at: number): string {
  return `calc(${LANE_INSET}px + (100% - ${2 * LANE_INSET}px) * ${Math.max(0, Math.min(1, at))})`;
}

/** Spread marker positions so two never overlap: at least `gap` apart, kept inside 0 to 1. */
export function spreadMarkers(positions: readonly number[], gap = 0.06): number[] {
  const out: number[] = [];
  for (const at of positions) {
    const prev = out[out.length - 1];
    out.push(prev !== undefined && at - prev < gap ? prev + gap : at);
  }
  // Past the end: walk back from the end so the last sits at 1 and the rest keep the gap.
  for (let i = out.length - 1; i >= 0; i -= 1) {
    const limit = i === out.length - 1 ? 1 : out[i + 1] - gap;
    if (out[i] > limit) out[i] = limit;
  }
  return out.map((v) => Math.max(0, Math.min(1, v)));
}

function DetectionLaneView({ lane, band, lead }: { lane: DetectionLane; band: string | null; lead: string }) {
  const fill = SEVERITY_FILL[band ?? ''] ?? 'bg-muted-foreground';
  const start = lane.start;
  const end = lane.end;
  return (
    <div className="min-w-0" data-testid="summary-detection-lane" data-lane-source={lane.endSource}>
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          Detection window
          <ProvenanceTag kind="source" variant="icon" />
        </p>
        <p className="min-w-0 text-xs text-foreground tabular-nums" data-summary-value="count">
          {lane.count ? `${lane.count.toLocaleString('en-US')} event${lane.count === 1 ? '' : 's'}` : ''}
          {lead ? <span className="text-muted-foreground" data-summary-value="quoted">{lane.count ? ' · ' : ''}{lead}</span> : null}
        </p>
      </div>
      <div
        role="img"
        aria-label={lane.name}
        data-testid="summary-detection-graphic"
        className="relative mt-2 h-12 w-full"
      >
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-px bg-border" />
        {lane.ticks
          ? lane.ticks.map((t) => (
              <span
                key={t.key}
                aria-hidden
                data-tick=""
                className={cn('absolute bottom-0 w-0.5 rounded-t-sm', fill)}
                style={{ left: `calc(${t.at * 100}% - 1px)`, height: `${Math.round(14 + 32 * t.weight)}px`, opacity: 0.45 + 0.55 * t.weight }}
              />
            ))
          : lane.buckets
            ? lane.buckets.map((b, i) => (
                <span
                  key={b.key}
                  aria-hidden
                  data-bucket=""
                  className={cn('absolute bottom-0 rounded-t-sm', fill)}
                  style={{
                    left: `${(i / lane.buckets!.length) * 100}%`,
                    width: `calc(${100 / lane.buckets!.length}% - 2px)`,
                    height: `${b.count ? Math.max(3, Math.round(46 * b.height)) : 0}px`,
                    opacity: 0.45 + 0.55 * b.weight,
                  }}
                />
              ))
            : start !== null ? (
                <span
                  aria-hidden
                  data-span={lane.endSource}
                  className={cn('absolute bottom-1 h-3 rounded-full opacity-70', fill)}
                  style={{ left: 0, width: end !== null ? '100%' : '6px' }}
                />
              ) : null}
      </div>
      {start !== null ? (
        <div className="mt-1 flex min-w-0 justify-between gap-2 text-2xs tabular-nums text-muted-foreground">
          <span data-summary-value="time">{dayClockUtc(start)}</span>
          {end !== null ? <span className="text-foreground" data-summary-value="span">{spanWords(end - start)}</span> : null}
          <span data-summary-value="time">{end !== null ? `${laneLabel(end, start)} UTC${lane.endSource === 'scoring' ? ', at scoring' : ''}` : 'UTC'}</span>
        </div>
      ) : null}
      {lane.note ? (
        <p className="mt-1 text-xs text-muted-foreground" data-testid="summary-events-note">
          {lane.note}
        </p>
      ) : null}
      {lane.ticks ? (
        <SrList
          label="Event times, UTC"
          items={lane.ticks.map((t) => `${clockUtc(t.ms)}${t.severity ? `, source severity ${t.severity}` : ''}`)}
        />
      ) : null}
    </div>
  );
}

function CaseClockView({ lane }: { lane: CaseClockLane }) {
  const spread = spreadMarkers(lane.markers.map((m) => m.at));
  const multiDay = new Date(lane.start).toISOString().slice(0, 10) !== new Date(lane.end).toISOString().slice(0, 10);
  return (
    <div className="min-w-0" data-testid="summary-case-clock">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          Case clock
          <ProvenanceTag kind="code" variant="icon" />
        </p>
        <p className="text-xs tabular-nums text-foreground" data-summary-value="span">
          {lane.open ? `Open ${spanWords(lane.end - lane.start)}` : `${lane.endLabel} after ${spanWords(lane.end - lane.start)}`}
        </p>
      </div>
      <div role="img" aria-label={lane.name} data-testid="summary-clock-graphic" className="mt-2 w-full">
        {lane.braces.map((b) => (
          <div key={b.key} className="relative mb-1 h-4" data-brace={b.key}>
            <span
              aria-hidden
              className="absolute bottom-0 h-2 rounded-t-sm border-x border-t border-muted-foreground/60"
              style={{ left: onLane(b.from), width: `max(6px, calc((100% - ${2 * LANE_INSET}px) * ${b.to - b.from}))` }}
            />
            <span
              className="absolute bottom-2 whitespace-nowrap px-1 text-2xs font-medium text-foreground"
              data-summary-value="span"
              // A short brace's label starts at the brace; a long one's sits over its middle.
              style={b.to - b.from < 0.35 ? { left: onLane(b.from) } : { left: onLane((b.from + b.to) / 2), transform: 'translateX(-50%)' }}
            >
              {b.label}
            </span>
          </div>
        ))}
        <div className="relative h-8">
          <span aria-hidden className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-muted" />
          {lane.open ? (
            <span aria-hidden className="absolute inset-y-1 w-0.5 rounded-full bg-foreground/70" style={{ left: onLane(1) }} title="now" />
          ) : null}
          {lane.markers.map((m, i) => (
            <span
              key={m.key}
              aria-hidden
              data-marker={m.kind}
              data-summary-value="id"
              className={cn(
                'absolute top-1/2 inline-flex size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 text-2xs font-semibold tabular-nums',
                MARKER_TONE[m.kind],
              )}
              style={{ left: onLane(spread[i]) }}
            >
              {m.n}
            </span>
          ))}
        </div>
      </div>
      <div className="mt-1 flex justify-between gap-2 text-2xs tabular-nums text-muted-foreground">
        <span data-summary-value="time">{dayClockUtc(lane.start)}</span>
        <span data-summary-value="time">{lane.open ? 'now' : `${lane.endLabel} ${laneLabel(lane.end, lane.start)}`}</span>
      </div>
      <ol className="mt-3 grid gap-x-6 gap-y-1.5 @[36rem]/activity:grid-cols-2" aria-label="Case clock events, oldest first, times in UTC" data-testid="summary-clock-legend">
        {lane.markers.map((m) => (
          <li key={m.key} className="flex min-w-0 items-start gap-2 text-sm" data-timeline-row={m.key} data-kind={m.kind}>
            <span
              aria-hidden
              data-summary-value="id"
              className={cn('mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full border text-2xs font-semibold tabular-nums', MARKER_TONE[m.kind])}
            >
              {m.n}
            </span>
            <time
              dateTime={m.ms !== null ? new Date(m.ms).toISOString() : undefined}
              className="mt-px shrink-0 text-xs tabular-nums text-muted-foreground"
              data-summary-value="time"
            >
              {m.ms !== null ? (multiDay ? dayClockUtc(m.ms) : clockUtc(m.ms)) : ''}
            </time>
            <span className="min-w-0 text-foreground">
              {/* Events that arrived: the title carries their raw count. */}
              <span data-summary-value={m.key.endsWith('-attach') ? 'count' : undefined}>{m.title}</span>
              {m.who ? (
                <>
                  <span className="text-muted-foreground"> by </span>
                  {/* UNTRUSTED name: plain text. */}
                  {m.who}
                </>
              ) : null}
              {m.note ? (
                <span className="block text-xs text-muted-foreground" data-testid="summary-timeline-note">
                  {m.note}
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Whether the Activity module has something to draw. */
export function hasActivity(c: Case): boolean {
  return caseClockLane(c) !== null || detectionLane(c, null).start !== null;
}

export interface ActivityModuleProps {
  c: Case;
  events: EventsReadState | null;
  now: number;
  onOpenActivity?: () => void;
  onOpenBuildStory?: (opener: HTMLElement | null) => void;
  className?: string;
}

export function ActivityModule({ c, events, now, onOpenActivity, onOpenBuildStory, className }: ActivityModuleProps) {
  const detection = detectionLane(c, events);
  const clock = caseClockLane(c, now);
  const band = severityBand(c.severity_band) ?? severityBand(c.risk_score);
  const lead = detectionLead(c);
  return (
    <SummaryModule
      id="activity"
      title="Activity"
      caption={<span>Times in UTC</span>}
      link={
        <SummaryLink onClick={onOpenActivity} shortcut="Alt+5" testId="summary-link-activity">
          All activity
        </SummaryLink>
      }
      className={className}
    >
      <div className="@container/activity space-y-3">
        {detection.start !== null ? <DetectionLaneView lane={detection} band={band} lead={lead} /> : null}
        {clock?.detect ? (
          <p className="flex items-center gap-1.5 text-xs font-medium text-foreground" data-testid="summary-time-to-detect">
            <ArrowDown className="size-3.5 text-muted-foreground" aria-hidden />
            <span data-summary-value="span">{clock.detect}</span>
          </p>
        ) : null}
        {clock ? <CaseClockView lane={clock} /> : null}
      </div>
      {onOpenBuildStory ? (
        <div className="mt-auto pt-3">
          <button
            type="button"
            aria-haspopup="dialog"
            data-testid="summary-build-story"
            onClick={(event: React.MouseEvent<HTMLButtonElement>) => onOpenBuildStory(event.currentTarget)}
            className={QUIET_LINK}
          >
            How this case was built
          </button>
        </div>
      ) : null}
    </SummaryModule>
  );
}

export default ActivityModule;

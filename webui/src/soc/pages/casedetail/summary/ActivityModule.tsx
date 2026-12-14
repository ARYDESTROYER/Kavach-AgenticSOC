/**
 * The Summary's "Activity" module (Round 18; the Round 17 Timeline list before it): two
 * lanes with their own scales, never one axis (critique 6.1), so a ten-minute burst of
 * events and a four-day hold both read correctly, joined by a connector.
 *
 *   DETECTION WINDOW  the events behind the case on their own time axis: one tick per event
 *                     from the lazy events read (taller for a higher source severity among
 *                     the case's own events), a histogram past 40 events, or
 *                     without the read a muted span bar with severity caps from the first
 *                     event to the first event plus the span recorded at scoring ("at
 *                     scoring"); a bracket under the axis carries the span. When the case
 *                     holds more events than the read returned, the ticks are the first
 *                     page and the header says so ("500 events · first 50 shown"), and the
 *                     window runs to the last event at scoring when that is later. Fewer than two
 *                     distinct times draw one point and words ("1 event at 21:19 UTC"),
 *                     never an empty axis. Every time is in the viewer's Appearance zone,
 *                     named in the caption and beside the times (Round 19 review fix CON-6);
 *   CONNECTOR         from the window's end to the case's opening: "16m to detect";
 *   CASE CLOCK        the case's life from its opening to its close or to now: braces for
 *                     the time to the first response and to the close, the SLA's due times
 *                     with the overdue stretch hatched, and numbered markers for the case
 *                     history (the code, people, arriving events) at their REAL times; rows
 *                     of one moment merge into one marker ("1-2"), never moved along the
 *                     axis. A case closed within a minute of opening draws one combined
 *                     marker and no lane. The rows are listed under it with their times.
 *
 * Each graphic is `role="img"` with the whole reading; the marker list and a visually
 * hidden list carry the data in words. "All activity" opens Activity (Alt+5); "How this case
 * was built" opens the six-stage story beside the case.
 *
 * SECURITY (#9): a person's name and every event value are UNTRUSTED, rendered as text
 * nodes; titles are Console words. Read only (#3).
 */
import * as React from 'react';

import type { SlaReadingWire } from '@/lib/explain/sla';
import type { Case } from '@/lib/types';
import { cn } from '@/lib/cn';
import { zoneLabel, type ViewerZone } from '@/lib/time';

import { useViewerZone } from '@/soc/appearance';

import { isAutoClosedByAI, severityBand } from '@/soc/components/badges';
import { ProvenanceTag } from '@/soc/components/ProvenanceTag';
import { useElementWidth } from '@/soc/hooks/useElementWidth';

import {
  caseClockLane,
  clusterMarkers,
  detectionLane,
  laneClock,
  laneDayClock,
  laneLabel,
  sameDay,
  spanWords,
  zoneCaption,
  type CaseClockLane,
  type ClockMarker,
  type DetectionLane,
  type EventsReadState,
} from './activity-model';
import { detectionLead } from './model';
import { HATCH_CRITICAL, SrList, TRACK } from './parts';
import { QUIET_LINK, SummaryLink, SummaryModule } from './SummaryModule';

/**
 * The tick ink for the case's severity band (the severity axis, `SEVERITY_COLOR`), each at
 * 3:1 or more on the panel in both themes (the contrast gate's Summary fills): the light
 * theme's medium fill is under it, so medium ticks take its panel text step.
 */
const SEVERITY_FILL: Record<string, string> = {
  critical: 'bg-critical',
  high: 'bg-high',
  medium: 'bg-medium-text',
  low: 'bg-low',
  info: 'bg-info',
};

/** A marker's disk by who produced the row (the source, the code or a person). */
const MARKER_TONE: Record<ClockMarker['kind'], string> = {
  source: 'border-info bg-info/15 text-foreground',
  code: 'border-border-strong bg-panel text-foreground',
  analyst: 'border-foreground bg-foreground text-background',
};

/** The case clock's markers are 20px high: their centres stay this far inside the lane. */
const LANE_INSET = 12;
/** A marker's widest box ("10-12") plus a little air, in pixels: closer markers merge. */
const MARKER_ROOM = 30;
/** A due label's room, in pixels: a closer due label gives its words to the later one. */
const DUE_LABEL_ROOM = 96;

/** A 0 to 1 position on the case clock as a CSS left, kept inside the lane's inset. */
function onLane(at: number): string {
  return `calc(${LANE_INSET}px + (100% - ${2 * LANE_INSET}px) * ${Math.max(0, Math.min(1, at))})`;
}

function DetectionLaneView({ lane, band, lead, zone }: { lane: DetectionLane; band: string | null; lead: string; zone: ViewerZone }) {
  const fill = SEVERITY_FILL[band ?? ''] ?? 'bg-muted-foreground';
  const start = lane.start;
  const end = lane.end;
  return (
    <div className="min-w-0" data-testid="summary-detection-lane" data-lane-source={lane.endSource} data-lane-form={lane.form}>
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          Detection window
          <ProvenanceTag kind="source" variant="icon" />
        </p>
        <p className="min-w-0 text-xs text-foreground tabular-nums" data-summary-value="count">
          {lane.form === 'axis' && lane.count ? `${lane.count.toLocaleString('en-US')} event${lane.count === 1 ? '' : 's'}` : ''}
          {lane.form === 'axis' && lane.sampleWords ? (
            // The ticks are the first page read, never the whole window: said where it shows.
            <span className="text-muted-foreground" data-testid="summary-detection-sample">
              {` · ${lane.sampleWords}`}
            </span>
          ) : null}
          {lead ? (
            <span className="text-muted-foreground" data-summary-value="quoted">
              {lane.form === 'axis' && lane.count ? ' · ' : ''}
              {lead}
            </span>
          ) : null}
        </p>
      </div>
      {lane.form === 'single' && start !== null ? (
        <div
          role="img"
          aria-label={lane.name}
          data-summary-graphic=""
          data-testid="summary-detection-graphic"
          className="mt-2 flex min-w-0 items-center gap-2"
        >
          <span aria-hidden className={cn('ml-1.5 size-3 shrink-0 rounded-full ring-2 ring-panel', fill)} data-tick="" data-summary-fill="" />
          <span className="min-w-0 text-sm text-foreground tabular-nums" data-summary-value="count">
            {lane.pointWords}
          </span>
        </div>
      ) : (
        <>
          <div
            role="img"
            aria-label={lane.name}
            data-summary-graphic=""
            data-testid="summary-detection-graphic"
            // Ticks and bars need their height; the span recorded at scoring is one band.
            className={cn('relative mt-2 w-full', lane.ticks || lane.buckets ? 'h-12' : 'h-5')}
          >
            <span aria-hidden className="absolute inset-x-0 bottom-0 h-px bg-border-strong" data-summary-fill="muted" />
            {lane.ticks
              ? lane.ticks.map((t) => (
                  // A higher source severity is a taller tick, never a fainter one: every
                  // tick keeps its full ink (3:1 or more on the panel, WCAG 1.4.11).
                  <span
                    key={t.key}
                    aria-hidden
                    data-tick=""
                    data-summary-fill=""
                    className={cn('absolute bottom-0 w-0.5 rounded-t-sm', fill)}
                    style={{ left: `calc(${t.at * 100}% - 1px)`, height: `${Math.round(14 + 32 * t.weight)}px` }}
                  />
                ))
              : lane.buckets
                ? lane.buckets.map((b, i) => (
                    <span
                      key={b.key}
                      aria-hidden
                      data-bucket=""
                      data-summary-fill=""
                      className={cn('absolute bottom-0 rounded-t-sm', fill)}
                      style={{
                        left: `${(i / lane.buckets!.length) * 100}%`,
                        width: `calc(${100 / lane.buckets!.length}% - 2px)`,
                        height: `${b.count ? Math.max(3, Math.round(46 * b.height)) : 0}px`,
                      }}
                    />
                  ))
                : start !== null ? (
                    // At scoring: a muted span with the severity as its caps, not an alarm bar.
                    <span aria-hidden data-span={lane.endSource} className="absolute inset-x-0 bottom-1 flex h-2.5 items-stretch">
                      <span className={cn('w-1.5 shrink-0 rounded-l-full', fill)} data-summary-fill="" />
                      <span className="flex-1 bg-border-strong" data-summary-fill="muted" />
                      <span className={cn('w-1.5 shrink-0 rounded-r-full', fill)} data-summary-fill="" />
                    </span>
                  ) : null}
          </div>
          {start !== null && end !== null ? (
            <div className="relative mt-1.5 h-3" aria-hidden data-testid="summary-detection-span">
              {/* The span as a bracket under the axis, never a tick label in its middle. */}
              <span className="absolute inset-x-0 top-0 h-1.5 rounded-b-sm border-x border-b border-border-strong" />
              <span className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-0.5 bg-panel px-1.5 text-xs leading-none text-foreground" data-summary-value="span">
                span {spanWords(end - start)}
              </span>
            </div>
          ) : null}
          {start !== null ? (
            <div className="mt-1 flex min-w-0 justify-between gap-2 text-2xs tabular-nums text-muted-foreground">
              <span data-summary-value="time">{laneDayClock(start, zone)}</span>
              <span data-summary-value="time">
                {end !== null
                  ? `${laneLabel(end, start, zone)} ${zoneLabel(zone, end)}${lane.endSource === 'scoring' ? ', at scoring' : ''}`
                  : zoneLabel(zone, start)}
              </span>
            </div>
          ) : null}
        </>
      )}
      {lane.note ? (
        <p className="mt-1 text-xs text-muted-foreground" data-testid="summary-events-note">
          {lane.note}
        </p>
      ) : null}
      {lane.ticks ? (
        <SrList
          label={`Event times, ${zone === 'utc' ? 'UTC' : zoneLabel(zone, start ?? Date.now())}`}
          items={lane.ticks.map((t) => `${laneClock(t.ms, zone)}${t.severity ? `, source severity ${t.severity}` : ''}`)}
        />
      ) : null}
    </div>
  );
}

/**
 * The connector between the lanes: from the detection window's end (right) down, across
 * and into the case's opening (left), with the time to detect on it. A single point (on
 * the left) drops straight down.
 */
function DetectBridge({ lane, fromEnd }: { lane: CaseClockLane; fromEnd: boolean }) {
  const words = [lane.detect, lane.afterLast].filter(Boolean).join(' · ');
  return (
    <div className="relative h-8" data-testid="summary-time-to-detect" data-bridge={fromEnd ? 'elbow' : 'drop'}>
      {fromEnd ? (
        <span
          aria-hidden
          className="absolute right-px top-0 h-4 rounded-br-md border-b border-r border-dashed border-border-strong"
          style={{ left: `${LANE_INSET - 1}px` }}
        />
      ) : null}
      <span
        aria-hidden
        className={cn('absolute bottom-0 border-l border-dashed border-border-strong', fromEnd ? 'top-4' : 'top-0')}
        style={{ left: `${LANE_INSET - 1}px` }}
      />
      <span
        className={cn(
          'absolute whitespace-nowrap bg-panel px-1.5 text-xs font-medium leading-4 text-foreground',
          fromEnd ? 'left-1/2 top-2 -translate-x-1/2' : 'top-2',
        )}
        style={fromEnd ? undefined : { left: `${LANE_INSET + 6}px` }}
        data-summary-value="span"
      >
        {words}
      </span>
    </div>
  );
}

function CaseClockView({ lane, auto, zone }: { lane: CaseClockLane; auto: boolean; zone: ViewerZone }) {
  const [trackEl, setTrackEl] = React.useState<HTMLDivElement | null>(null);
  const width = useElementWidth(trackEl);
  const inner = Math.max(1, (width ?? 600) - 2 * LANE_INSET);
  const clusters = clusterMarkers(lane.markers, MARKER_ROOM / inner);
  const multiDay = !sameDay(lane.start, lane.endedAt, zone);
  // A due label too close to the next one gives its words to it.
  const dueGap = DUE_LABEL_ROOM / inner;
  const dueLabels = lane.dues.map((d, i) => {
    const next = lane.dues[i + 1];
    if (next && Math.abs(next.at - d.at) < dueGap) return '';
    const prev = lane.dues[i - 1];
    if (prev && Math.abs(d.at - prev.at) < dueGap) return 'Response and resolution due';
    return d.label;
  });
  return (
    <div className="min-w-0" data-testid="summary-case-clock" data-clock-form={lane.instant ? 'instant' : 'lane'}>
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          Case clock
          <ProvenanceTag kind="code" variant="icon" />
        </p>
        <p className="text-xs tabular-nums text-foreground" data-summary-value="span" data-testid="summary-clock-headline">
          {lane.headline}
        </p>
      </div>
      {lane.instant ? (
        <div
          role="img"
          aria-label={lane.name}
          data-summary-graphic=""
          data-testid="summary-clock-graphic"
          className="mt-2 flex min-w-0 items-center gap-2"
        >
          <span
            aria-hidden
            data-marker="combined"
            data-summary-value="id"
            className={cn(
              'inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border-2 px-1 text-2xs font-semibold tabular-nums',
              MARKER_TONE.code,
            )}
          >
            {lane.markers.length > 1 ? `1-${lane.markers.length}` : '1'}
          </span>
          <span className="min-w-0 text-sm text-foreground">
            {`Opened and ${lane.endLabel.toLowerCase()}${auto ? ' automatically by the case policy' : ''} at `}
            <time dateTime={new Date(lane.endedAt).toISOString()} className="tabular-nums" data-summary-value="time">
              {`${laneClock(lane.endedAt, zone)} ${zoneLabel(zone, lane.endedAt)}`}
            </time>
          </span>
        </div>
      ) : (
        <div role="img" aria-label={lane.name} data-summary-graphic="" data-testid="summary-clock-graphic" className="mt-2 w-full">
          {lane.braces.map((b) => (
            <div key={b.key} className="relative mb-1 h-5" data-brace={b.key}>
              <span
                aria-hidden
                className="absolute bottom-0 h-2 rounded-t-sm border-x border-t border-border-strong"
                style={{ left: onLane(b.from), width: `max(6px, calc((100% - ${2 * LANE_INSET}px) * ${b.to - b.from}))` }}
              />
              <span
                className="absolute bottom-2 whitespace-nowrap px-1 text-xs font-medium leading-4 text-foreground"
                data-summary-value="span"
                // A short brace's label starts at the brace; a long one's sits over its middle.
                style={b.to - b.from < 0.35 ? { left: onLane(b.from) } : { left: onLane((b.from + b.to) / 2), transform: 'translateX(-50%)' }}
              >
                {b.label}
              </span>
            </div>
          ))}
          <div ref={setTrackEl} className="relative h-8">
            <span aria-hidden className={cn('absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2', TRACK)} />
            {lane.overdueFrom !== null ? (
              <span
                aria-hidden
                data-testid="summary-clock-overdue"
                data-summary-hatch="critical"
                className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-r-full"
                style={{ left: onLane(lane.overdueFrom), right: 0, backgroundImage: HATCH_CRITICAL }}
              />
            ) : null}
            {lane.dues.map((d) => (
              <span
                key={d.key}
                aria-hidden
                data-due={d.key}
                data-summary-fill=""
                className={cn('absolute top-1 bottom-1 w-0.5 -translate-x-1/2 rounded-full', d.missed ? 'bg-critical' : 'bg-foreground/70')}
                style={{ left: onLane(d.at) }}
              />
            ))}
            {lane.open ? (
              <span aria-hidden data-summary-fill="" className="absolute inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground/70" style={{ left: onLane(1) }} title="now" />
            ) : null}
            {/* Round 19 (EVR, C16): an hourly attach row spans its first to its last attach. */}
            {lane.markers.map((m) =>
              typeof m.from === 'number' && m.from < m.at ? (
                <span
                  key={`span-${m.key}`}
                  aria-hidden
                  data-attach-span=""
                  data-summary-fill=""
                  className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-info/50"
                  style={{ left: onLane(m.from), width: `calc((100% - ${2 * LANE_INSET}px) * ${m.at - m.from})` }}
                />
              ) : null,
            )}
            {clusters.map((cluster) => (
              <span
                key={cluster.key}
                aria-hidden
                data-marker={cluster.kind}
                data-marker-count={cluster.markers.length}
                data-summary-value="id"
                className={cn(
                  'absolute top-1/2 inline-flex h-5 min-w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 px-1 text-2xs font-semibold tabular-nums',
                  MARKER_TONE[cluster.kind],
                )}
                style={{ left: onLane(cluster.at) }}
              >
                {cluster.label}
              </span>
            ))}
          </div>
          {lane.dues.length ? (
            <div className="relative h-4" data-testid="summary-clock-dues">
              {lane.dues.map((d, i) =>
                dueLabels[i] ? (
                  <span
                    key={d.key}
                    className={cn(
                      'absolute top-0 whitespace-nowrap text-2xs font-medium leading-4',
                      d.missed ? 'text-critical-text' : 'text-muted-foreground',
                      d.at > 0.8 ? '-translate-x-full' : d.at < 0.2 ? '' : '-translate-x-1/2',
                    )}
                    style={{ left: onLane(d.at) }}
                    data-summary-value="policy"
                  >
                    {dueLabels[i]}
                  </span>
                ) : null,
              )}
            </div>
          ) : null}
        </div>
      )}
      {!lane.instant ? (
        <div className="mt-1 flex justify-between gap-2 text-2xs tabular-nums text-muted-foreground">
          <span data-summary-value="time">{laneDayClock(lane.start, zone)}</span>
          <span data-summary-value="time">{lane.open ? 'now' : `${lane.endLabel} ${laneLabel(lane.endedAt, lane.start, zone)}`}</span>
        </div>
      ) : null}
      {/* The combined marker of a case closed at its opening already says its two rows
          (the opening and the close), so they are listed only when there are more. */}
      {lane.instant && lane.markers.length <= 2 ? null : (
        <ol className="mt-3 grid gap-x-6 gap-y-1.5 @[36rem]/activity:grid-cols-2" aria-label={`Case clock events, oldest first, times in ${zone === 'utc' ? 'UTC' : zoneLabel(zone, lane.start)}`} data-testid="summary-clock-legend">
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
                {m.ms !== null ? (multiDay ? laneDayClock(m.ms, zone) : laneClock(m.ms, zone)) : ''}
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
      )}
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
  /** The server's SLA reading (the triage read): the due times on the case clock. */
  sla?: SlaReadingWire | null;
  onOpenActivity?: () => void;
  onOpenBuildStory?: (opener: HTMLElement | null) => void;
  className?: string;
}

export function ActivityModule({ c, events, now, sla = null, onOpenActivity, onOpenBuildStory, className }: ActivityModuleProps) {
  // The viewer's Appearance zone, as the case's Evidence tab and Logs use (CON-6).
  const zone = useViewerZone();
  const detection = detectionLane(c, events, zone);
  const clock = caseClockLane(c, now, sla, zone);
  const band = severityBand(c.severity_band) ?? severityBand(c.risk_score);
  const lead = detectionLead(c);
  return (
    <SummaryModule
      id="activity"
      title="Activity"
      caption={
        <span data-testid="summary-activity-zone" data-summary-value="time">
          {zoneCaption(zone, now)}
        </span>
      }
      link={
        <SummaryLink onClick={onOpenActivity} shortcut="Alt+5" testId="summary-link-activity">
          All activity
        </SummaryLink>
      }
      className={className}
    >
      <div className="@container/activity">
        {detection.start !== null ? <DetectionLaneView lane={detection} band={band} lead={lead} zone={zone} /> : null}
        {clock?.detect && detection.start !== null ? (
          <DetectBridge lane={clock} fromEnd={detection.form === 'axis'} />
        ) : clock?.detect ? (
          <p className="mb-2 text-xs font-medium text-foreground" data-testid="summary-time-to-detect">
            <span data-summary-value="span">{clock.detect}</span>
          </p>
        ) : detection.start !== null ? (
          <div className="h-3" aria-hidden />
        ) : null}
        {clock ? <CaseClockView lane={clock} auto={isAutoClosedByAI(c.status, c.decision_by)} zone={zone} /> : null}
        {onOpenBuildStory ? (
          <button
            type="button"
            aria-haspopup="dialog"
            data-testid="summary-build-story"
            onClick={(event: React.MouseEvent<HTMLButtonElement>) => onOpenBuildStory(event.currentTarget)}
            className={cn(QUIET_LINK, 'mt-2')}
          >
            How this case was built
          </button>
        ) : null}
      </div>
    </SummaryModule>
  );
}

export default ActivityModule;

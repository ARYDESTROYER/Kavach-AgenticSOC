/**
 * The Activity module's pure readings (Round 18, the visual case Summary): two lanes with
 * their own scales, never one axis (critique 6.1: a ten-minute burst beside a four-day hold
 * must read correctly).
 *
 *   - The DETECTION WINDOW: the events behind the case on their own time axis, from the
 *     lazy events read when the viewer may read sources, else a span bar from the first
 *     event to the first event plus the span recorded at scoring ("at scoring").
 *   - The CASE CLOCK: the case's life from its opening to its close (or to now), with the
 *     case history's markers (the code, people, arriving events) at their real times, a
 *     person's acknowledgement and status moves among them, and the SLA's due times.
 *
 * "Xm to detect" joins the two. A case closed within a minute of its opening has no lane:
 * one combined marker says so, and its close time is the real one, never padded. Times are
 * in the viewer's Appearance zone (`zone`, UTC when none is passed), named where they are
 * printed (Round 19 review fix CON-6), as on the case's Evidence tab. Event values are
 * UNTRUSTED source data;
 * every value here is plain data for the caller to render as text (#9). Read only (#3).
 */
import type { SlaClockWire, SlaReadingWire } from '@/lib/explain/sla';
import type { Case, CaseEventRow } from '@/lib/types';

import { isTerminalStatus } from '@/soc/components/outcome';

import { firstHumanResponse, millis, statusWords } from '../caseFacts';
import { caseEventCount } from '../SignalProfile';
import { epochField, lastSeenAtScoring, summaryTimeline, type TimelineRow } from './model';
import { durationWords } from './situation-model';
import { formatClock, formatDay, zoneLabel, zoneName, type ViewerZone } from '@/lib/time';

/* ------------------------------------------------------------------ times -- */

/** A short duration from milliseconds: "40s", "9m", "3h 52m", "4d 2h". */
export function spanWords(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  return durationWords(s / 60);
}

/** "06:33" in `zone` (UTC by default). */
export function laneClock(ms: number, zone: ViewerZone = 'utc'): string {
  return formatClock(ms, { zone, seconds: false });
}

/** "6 Dec 06:33" in `zone` (the lane's end labels when the lane spans days; `@/lib/time`). */
export function laneDayClock(ms: number, zone: ViewerZone = 'utc'): string {
  return `${formatDay(ms, { zone, year: 'auto', now: ms })} ${laneClock(ms, zone)}`;
}

/** Whether two instants fall on one day in `zone`. */
export function sameDay(a: number, b: number, zone: ViewerZone = 'utc'): boolean {
  return formatDay(a, { zone }) === formatDay(b, { zone });
}

/** A lane end label: the clock alone when both ends share a day in `zone`, else the day too. */
export function laneLabel(ms: number, other: number, zone: ViewerZone = 'utc'): string {
  return sameDay(ms, other, zone) ? laneClock(ms, zone) : laneDayClock(ms, zone);
}

/** The module's caption: "Times in UTC", or "Times in Asia/Kolkata (UTC+5:30)". */
export function zoneCaption(zone: ViewerZone, at: number = Date.now()): string {
  return zone === 'utc' ? 'Times in UTC' : `Times in ${zoneName('local')} (${zoneLabel('local', at)})`;
}

/* ----------------------------------------------------- the detection lane -- */

/** The events read as the Summary holds it. */
export type EventsReadState =
  | { status: 'off'; reason: 'no_access' }
  | { status: 'loading' }
  | { status: 'ready'; rows: CaseEventRow[]; expected: number; truncated: boolean }
  | { status: 'unavailable'; reason: string }
  | { status: 'failed' };

/** One event tick: where it sits and how severe it reads against the case's others. */
export interface EventTick {
  key: string;
  ms: number;
  /** 0 to 1 along the lane. */
  at: number;
  /** The source's raw severity, as text, or empty. */
  severity: string;
  /** 0 to 1 of the case's highest raw severity (1 when the source gives none). */
  weight: number;
}

/** One histogram bucket (past {@link TICK_MAX} events). */
export interface EventBucket {
  key: string;
  from: number;
  to: number;
  count: number;
  /** 0 to 1 of the busiest bucket. */
  height: number;
  /** 0 to 1 of the case's highest raw severity inside it. */
  weight: number;
}

/**
 * Past this many events the lane draws a histogram instead of ticks. Below the events
 * read's page (`CASE_EVENTS_PAGE`, 50), so a case whose read fills the page draws one.
 */
export const TICK_MAX = 40;
/** How many buckets the histogram has. */
export const BUCKETS = 24;

export interface DetectionLane {
  /**
   * How the lane draws: an `axis` from the first to the last event, a `single` point (one
   * event, or the events' times collapse to one, or only the first time is known), or
   * `none` when no event time is recorded.
   */
  form: 'axis' | 'single' | 'none';
  start: number | null;
  end: number | null;
  /** Where the end comes from: the events read, or the span recorded at scoring. */
  endSource: 'events' | 'scoring' | 'none';
  /** How many events the case holds (its member count, or the count recorded at scoring). */
  count: number;
  /**
   * How many of them the lane draws when it draws only the first page read (the case holds
   * more than the read returned), else null: the ticks are a sample and the lane says so.
   */
  sample: number | null;
  /** The sample in words for the lane's header ("first 50 shown", "7 shown"), or empty. */
  sampleWords: string;
  ticks: EventTick[] | null;
  buckets: EventBucket[] | null;
  /** "1 event at 21:19 UTC", "9 events, the first at 08:52 UTC" for a single point, else empty. */
  pointWords: string;
  /** The muted line under a lane drawn without the events read, or empty. */
  note: string;
  /** The lane's accessible name: the whole reading. */
  name: string;
}

/** A raw severity as a number, or null. */
function rawSeverity(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

/** Why the events behind the case could not be drawn, in a short line. */
export function eventsNote(read: EventsReadState | null | undefined): string {
  if (!read) return '';
  if (read.status === 'off') return 'The events need access to read sources.';
  if (read.status === 'loading') return 'Reading the events from the source.';
  if (read.status === 'failed') return 'The events could not be read from the source.';
  if (read.status === 'unavailable') {
    if (read.reason === 'aged_out') return 'The source no longer holds these events.';
    if (read.reason === 'push_source_not_retrievable') return 'A push source cannot be read back.';
    return 'The source is not available.';
  }
  return '';
}

function eventWords(n: number): string {
  return `${n.toLocaleString('en-US')} event${n === 1 ? '' : 's'}`;
}

/** The words of a single-point lane: one event at a time, or many with only the first known. */
function pointWords(count: number, at: number, firstOnly: boolean, zone: ViewerZone): string {
  const when = `${laneClock(at, zone)} ${zoneLabel(zone, at)}`;
  if (count <= 1) return `1 event at ${when}`;
  return firstOnly ? `${eventWords(count)}, the first at ${when}` : `${eventWords(count)} at ${when}`;
}

/**
 * The detection lane: the events on their own scale. With the events read, one tick per
 * event (a histogram past {@link TICK_MAX}); without it, the span from the first event to
 * the first event plus the span recorded at scoring. Fewer than two distinct times draw a
 * single point and no axis (a one-event case never shows an empty axis).
 */
export function detectionLane(c: Case, read: EventsReadState | null | undefined, zone: ViewerZone = 'utc'): DetectionLane {
  const first = epochField(c.first_seen_millis) ?? epochField(c.detected_at);
  const recordedCount = caseEventCount(c);
  if (read?.status === 'ready' && read.rows.length) {
    const times = read.rows
      .map((row, i) => ({ row, i, ms: millis(row.ts) }))
      .filter((x): x is { row: CaseEventRow; i: number; ms: number } => x.ms !== null)
      .sort((a, b) => a.ms - b.ms);
    if (times.length) {
      const start = Math.min(times[0].ms, first ?? times[0].ms);
      const lastRead = times[times.length - 1].ms;
      const count = Math.max(read.expected || 0, times.length, recordedCount);
      // The read returns the first page of the case's members: when the case holds more,
      // the ticks are a sample, and the window runs to the later of the last event read and
      // the last event at scoring, so the span is never understated.
      const sampled = read.truncated || count > times.length;
      const scoringEnd = sampled ? lastSeenAtScoring(c) : null;
      const end = scoringEnd !== null && scoringEnd > lastRead ? scoringEnd : lastRead;
      const endSource: DetectionLane['endSource'] = end > lastRead ? 'scoring' : 'events';
      const sample = sampled ? times.length : null;
      const n = times.length.toLocaleString('en-US');
      // A truncated read is the first page; otherwise some members did not come back.
      const sampleWords = sampled ? (read.truncated ? `first ${n} shown` : `${n} shown`) : '';
      const shownWords = sampled ? (read.truncated ? ` (the first ${n} read)` : ` (${n} read)`) : '';
      if (end - start < 1000) {
        // Only the first time is known for the events past the read.
        const words = pointWords(count, start, sampled, zone);
        return {
          form: 'single',
          start,
          end: null,
          endSource: 'events',
          count,
          sample,
          sampleWords,
          ticks: null,
          buckets: null,
          pointWords: words,
          note: '',
          name: `Detection window: ${words}${shownWords}.`,
        };
      }
      const span = end - start;
      const severities = times.map((t) => rawSeverity(t.row.severity));
      const top = Math.max(0, ...severities.map((s) => s ?? 0));
      const weightOf = (s: number | null) => (top > 0 && s !== null ? Math.max(0.25, s / top) : 1);
      let ticks: EventTick[] | null = null;
      let buckets: EventBucket[] | null = null;
      if (times.length <= TICK_MAX) {
        ticks = times.map((t, idx) => ({
          key: `${String(t.row.id ?? t.i)}-${idx}`,
          ms: t.ms,
          at: (t.ms - start) / span,
          severity: severities[idx] !== null ? String(severities[idx]) : '',
          weight: weightOf(severities[idx]),
        }));
      } else {
        const width = span / BUCKETS;
        const raw = Array.from({ length: BUCKETS }, (_, b) => ({ count: 0, top: 0, from: start + b * width, to: start + (b + 1) * width }));
        times.forEach((t, idx) => {
          const b = Math.min(BUCKETS - 1, Math.floor((t.ms - start) / width));
          raw[b].count += 1;
          raw[b].top = Math.max(raw[b].top, severities[idx] ?? 0);
        });
        const busiest = Math.max(1, ...raw.map((b) => b.count));
        buckets = raw.map((b, i) => ({
          key: `b${i}`,
          from: b.from,
          to: b.to,
          count: b.count,
          height: b.count / busiest,
          weight: top > 0 ? Math.max(0.25, b.top / top) : 1,
        }));
      }
      return {
        form: 'axis',
        start,
        end,
        endSource,
        count,
        sample,
        sampleWords,
        ticks,
        buckets,
        pointWords: '',
        note: '',
        name: `Detection window: ${eventWords(count)}${shownWords} from ${laneClock(start, zone)} to ${laneLabel(end, start, zone)} ${zoneLabel(zone, end)}${
          endSource === 'scoring' ? ' at scoring' : ''
        }, over ${spanWords(end - start)}.`,
      };
    }
  }
  const last = lastSeenAtScoring(c);
  const inputsCount = recordedCount;
  const note = eventsNote(read);
  if (first === null) {
    return {
      form: 'none',
      start: null,
      end: null,
      endSource: 'none',
      count: inputsCount,
      sample: null,
      sampleWords: '',
      ticks: null,
      buckets: null,
      pointWords: '',
      note,
      name: 'Detection window: no event time recorded.',
    };
  }
  const end = last !== null && last - first >= 1000 ? last : null;
  if (end === null) {
    const words = pointWords(inputsCount, first, inputsCount > 1, zone);
    return {
      form: 'single',
      start: first,
      end: null,
      endSource: 'none',
      count: inputsCount,
      sample: null,
      sampleWords: '',
      ticks: null,
      buckets: null,
      pointWords: words,
      note,
      name: `Detection window: ${words}${inputsCount > 1 ? '; the span was not recorded' : ''}.`,
    };
  }
  const countWords = inputsCount ? eventWords(inputsCount) : 'Events';
  return {
    form: 'axis',
    start: first,
    end,
    endSource: 'scoring',
    count: inputsCount,
    sample: null,
    sampleWords: '',
    ticks: null,
    buckets: null,
    pointWords: '',
    note,
    name: `Detection window: ${countWords} from ${laneClock(first, zone)} to ${laneLabel(end, first, zone)} ${zoneLabel(zone, end)} at scoring, over ${spanWords(end - first)}.`,
  };
}

/* ---------------------------------------------------------- the case clock -- */

/** One marker on the case clock. Titles are Console words; `who` is UNTRUSTED. */
export interface ClockMarker extends TimelineRow {
  /** 1-based, in time order: the number the legend shows beside the marker. */
  n: number;
  /** 0 to 1 along the lane: the marker's real time, never moved. */
  at: number;
  /** Round 19 (EVR, C16): 0 to 1, where an hourly attach row's span starts. */
  from?: number;
}

/** A brace over the case clock between two of its times. */
export interface ClockBrace {
  key: 'respond' | 'resolve';
  from: number;
  to: number;
  label: string;
}

/** An SLA due time inside the case clock's span. */
export interface ClockDue {
  key: 'response' | 'resolution';
  ms: number;
  /** 0 to 1 along the lane. */
  at: number;
  /** "Response due", "Resolution due". */
  label: string;
  /** The clock ran past it (still running, or stopped late). */
  missed: boolean;
}

export interface CaseClockLane {
  start: number;
  /** The lane's drawn end: the close or now, at least a minute after the opening. */
  end: number;
  /** The real end: the time the case closed, or now while it is open. Never padded. */
  endedAt: number;
  /** "now" for an open case, else what ended it ("Resolved", "Closed"). */
  endLabel: string;
  open: boolean;
  /** Closed within a minute of opening: one combined marker, no lane. */
  instant: boolean;
  /** "Open 44h 20m", "Resolved after 3h 52m", "Closed in under 1m", "Closed at opening". */
  headline: string;
  markers: ClockMarker[];
  braces: ClockBrace[];
  /** The SLA's due times that fall inside the lane. */
  dues: ClockDue[];
  /** Where the overdue stretch of a running, missed clock starts (0 to 1), or null. */
  overdueFrom: number | null;
  /** "10m to detect": the first event to the case's opening, or empty. */
  detect: string;
  /** "2m after the last event" when the last event is known and before the opening, else empty. */
  afterLast: string;
  name: string;
}

/** The time the case reached its current terminal status, or null. */
export function terminalAt(c: Case): number | null {
  const status = String(c.status || '').toLowerCase();
  if (!isTerminalStatus(status)) return null;
  const trail = Array.isArray(c.status_history) ? c.status_history : [];
  const ended = [...trail].reverse().find((entry) => String(entry?.to_status || '').toLowerCase() === status);
  return millis(ended?.at) ?? millis(c.updated_at);
}

/** Authors of a status move that are not people (an automatic move is the code's). */
const NON_PERSON = new Set(['system', 'agent', 'analyst_policy', '']);

/** Two rows this close in time are the same moment (a history row and its status move). */
const SAME_MOMENT_MS = 2_000;

/** A person's status move in words: "Acknowledged", "Put on hold", "Moved to escalated". */
function statusMoveTitle(to: string, firstResponse: boolean): string {
  if (to === 'investigating') return firstResponse ? 'Acknowledged' : 'Back to investigating';
  if (to === 'on_hold') return 'Put on hold';
  if (to === 'escalated') return 'Escalated';
  if (to === 'resolved') return 'Resolved';
  if (to === 'closed') return 'Closed';
  return `Moved to ${statusWords(to).toLowerCase()}`;
}

/**
 * The case clock's rows: the history's rows (the Summary Timeline's words, every row
 * kept), plus the moves a PERSON made on the status timeline and the recorded
 * acknowledgement and first response, each once (a history row and its status move at the
 * same moment are one row), oldest first. The first event is the detection lane's, not
 * the clock's.
 */
export function clockRows(c: Case): TimelineRow[] {
  const rows = summaryTimeline(c, Number.MAX_SAFE_INTEGER).rows.filter((r) => r.key !== 'first-event' && r.ms !== null);
  const people = () => rows.filter((r) => r.kind === 'analyst' && r.ms !== null);
  const taken = (ms: number) => people().some((r) => Math.abs((r.ms as number) - ms) <= SAME_MOMENT_MS);
  const firstResponse = firstHumanResponse(c);
  const moves = Array.isArray(c.status_history) ? c.status_history : [];
  moves.forEach((move, i) => {
    const by = String(move?.by ?? '').trim();
    const ms = millis(move?.at);
    if (ms === null || NON_PERSON.has(by.toLowerCase()) || taken(ms)) return;
    const to = String(move?.to_status ?? '').trim().toLowerCase();
    const first = firstResponse !== null && Math.abs(ms - firstResponse) <= SAME_MOMENT_MS;
    rows.push({ key: `status-${i}`, ms, title: statusMoveTitle(to, first), who: by, kind: 'analyst', note: '' });
  });
  const acknowledged = millis(c.acknowledged_at);
  if (acknowledged !== null && !taken(acknowledged)) {
    rows.push({ key: 'acknowledged', ms: acknowledged, title: 'Acknowledged', who: '', kind: 'analyst', note: '' });
  }
  const responded = millis(c.first_response_at);
  if (responded !== null && !taken(responded)) {
    rows.push({ key: 'first-response', ms: responded, title: 'First response', who: '', kind: 'analyst', note: '' });
  }
  // Oldest first; rows of one moment keep their recorded order (the opening first).
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => (a.row.ms as number) - (b.row.ms as number) || a.i - b.i)
    .map(({ row }) => row);
}

/** One drawn marker: one row, or rows of one moment merged ("1-2"). */
export interface MarkerCluster {
  key: string;
  /** "3", or "1-2" for merged rows. */
  label: string;
  /** Where it is drawn: the first row's real time. */
  at: number;
  kind: ClockMarker['kind'];
  markers: ClockMarker[];
}

/**
 * Merge markers that would overlap: a marker closer than `minGap` (a 0 to 1 share of the
 * lane, a marker's width over the lane's) to the one before it joins its cluster. A cluster
 * is drawn at its first marker's real time and labelled with its numbers ("1-2"); nothing
 * is moved along the time axis.
 */
export function clusterMarkers(markers: readonly ClockMarker[], minGap: number): MarkerCluster[] {
  const out: MarkerCluster[] = [];
  let prevAt = -Infinity;
  for (const m of markers) {
    const last = out[out.length - 1];
    if (last && m.at - prevAt < minGap) {
      last.markers.push(m);
      // A cluster with a person's row reads as the person's; else the code's, else the source's.
      if (m.kind === 'analyst' || (m.kind === 'code' && last.kind === 'source')) last.kind = m.kind;
    } else {
      out.push({ key: m.key, label: '', at: m.at, kind: m.kind, markers: [m] });
    }
    prevAt = m.at;
  }
  for (const cluster of out) {
    const first = cluster.markers[0].n;
    const lastN = cluster.markers[cluster.markers.length - 1].n;
    cluster.label = first === lastN ? String(first) : `${first}-${lastN}`;
  }
  return out;
}

/** A clock's due time: its recorded `due_at`, else its start plus its target. */
function dueOf(clock: SlaClockWire | null | undefined): number | null {
  if (!clock) return null;
  const due = millis(clock.due_at);
  if (due !== null) return due;
  const start = millis(clock.start_at);
  const target = typeof clock.target_minutes === 'number' && Number.isFinite(clock.target_minutes) ? clock.target_minutes : null;
  return start !== null && target !== null && target > 0 ? start + target * 60_000 : null;
}

/** Whether a clock ran past its due time (still running past it, or stopped late). */
function missedDue(clock: SlaClockWire, due: number, now: number): boolean {
  const state = String(clock.state ?? '').toLowerCase();
  if (state === 'breached' || state === 'late') return true;
  if (clock.running) return now > due;
  const stopped = millis(clock.stopped_at);
  return stopped !== null && stopped > due;
}

/**
 * The case clock: from the case's opening to its close, or to `now` while it is open, with
 * every row at its real time, braces for the time to the first person's response and to
 * the close, and the SLA's due times that fall inside it (`sla`, the triage read). A case
 * closed within a minute of its opening is `instant`: its close time stays the real one
 * (the drawn end alone keeps a minute, so the lane has length). Null without an opening
 * time.
 */
export function caseClockLane(
  c: Case,
  now: number = Date.now(),
  sla: SlaReadingWire | null = null,
  zone: ViewerZone = 'utc',
): CaseClockLane | null {
  const opened = epochField(c.created_at);
  if (opened === null) return null;
  const terminal = terminalAt(c);
  const open = terminal === null;
  const rows = clockRows(c);
  const latest = Math.max(opened, ...rows.map((r) => r.ms as number));
  const endedAt = open ? Math.max(now, opened) : Math.max(terminal as number, opened);
  // The drawn end only: a lane needs length, so it reaches at least a minute past opening.
  const end = Math.max(open ? Math.max(now, latest) : Math.max(endedAt, latest), opened + 60_000);
  const span = end - opened;
  const markers: ClockMarker[] = rows.map((r, i) => {
    const marker: ClockMarker = { ...r, n: i + 1, at: Math.max(0, Math.min(1, ((r.ms as number) - opened) / span)) };
    if (typeof r.fromMs === 'number') marker.from = Math.max(0, Math.min(1, (r.fromMs - opened) / span));
    return marker;
  });
  const instant = !open && endedAt - opened < 60_000;
  const status = String(c.status || '').toLowerCase();
  const endLabel = open ? 'now' : status === 'resolved' ? 'Resolved' : 'Closed';
  const headline = open
    ? `Open ${spanWords(now - opened)}`
    : endedAt - opened < 1_000
      ? `${endLabel} at opening`
      : instant
        ? `${endLabel} in under 1m`
        : `${endLabel} after ${spanWords(endedAt - opened)}`;
  const braces: ClockBrace[] = [];
  const responded = firstHumanResponse(c);
  if (!instant && responded !== null && responded > opened) {
    braces.push({ key: 'respond', from: 0, to: Math.min(1, (responded - opened) / span), label: `${spanWords(responded - opened)} to first response` });
  }
  if (!open && !instant) {
    braces.push({ key: 'resolve', from: 0, to: Math.min(1, (endedAt - opened) / span), label: `${spanWords(endedAt - opened)} to ${status === 'resolved' ? 'resolve' : 'close'}` });
  }
  const dues: ClockDue[] = [];
  let overdueFrom: number | null = null;
  if (!instant) {
    for (const key of ['response', 'resolution'] as const) {
      const clock = sla?.clocks?.[key] ?? null;
      const due = dueOf(clock);
      if (!clock || due === null || due <= opened || due > end) continue;
      const at = (due - opened) / span;
      const missed = missedDue(clock, due, now);
      dues.push({ key, ms: due, at, label: key === 'response' ? 'Response due' : 'Resolution due', missed });
      if (missed && clock.running && open && (overdueFrom === null || at < overdueFrom)) overdueFrom = at;
    }
  }
  const first = epochField(c.first_seen_millis);
  const detect = first !== null && opened >= first ? `${spanWords(opened - first)} to detect` : '';
  const last = lastSeenAtScoring(c);
  const afterLast = last !== null && first !== null && last > first && opened > last && opened - first >= 1000 ? `${spanWords(opened - last)} after the last event` : '';
  // A case closed at its opening with nothing else on its clock is said in one line by its
  // combined marker; its rows are named here rather than listed again under it.
  const listed = instant && markers.length <= 2
    ? `${markers.map((m) => m.title).join('; ')}.`
    : `${markers.length.toLocaleString('en-US')} event${markers.length === 1 ? '' : 's'} on the clock, listed below.`;
  const at = (ms: number) => `${laneDayClock(ms, zone)} ${zoneLabel(zone, ms)}`;
  const name = [
    instant
      ? `Case clock: opened at ${at(opened)} and ${endLabel.toLowerCase()} ${endedAt - opened < 1_000 ? 'at the same moment' : 'within a minute'}.`
      : `Case clock: opened at ${at(opened)}, ${open ? `open for ${spanWords(now - opened)} so far` : `${endLabel.toLowerCase()} at ${at(endedAt)}`}.`,
    detect ? `${detect[0].toUpperCase()}${detect.slice(1)}.` : '',
    ...braces.map((b) => `${b.label[0].toUpperCase()}${b.label.slice(1)}.`),
    ...dues.map((d) => `${d.label} at ${at(d.ms)}${d.missed ? ', missed' : ''}.`),
    listed,
  ]
    .filter(Boolean)
    .join(' ');
  return { start: opened, end, endedAt, endLabel, open, instant, headline, markers, braces, dues, overdueFrom, detect, afterLast, name };
}

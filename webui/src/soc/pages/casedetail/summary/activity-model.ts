/**
 * The Activity module's pure readings (Round 18, the visual case Summary): two lanes with
 * their own scales, never one axis (critique 6.1: a ten-minute burst beside a four-day hold
 * must read correctly).
 *
 *   - The DETECTION WINDOW: the events behind the case on their own time axis, from the
 *     lazy events read when the viewer may read sources, else a span bar from the first
 *     event to the first event plus the span recorded at scoring ("at scoring").
 *   - The CASE CLOCK: the case's life from its opening to its close (or to now), with the
 *     case history's markers (the code, people, arriving events) in order.
 *
 * "Xm to detect" joins the two. Times are UTC. Event values are UNTRUSTED source data;
 * every value here is plain data for the caller to render as text (#9). Read only (#3).
 */
import type { Case, CaseEventRow } from '@/lib/types';

import { isTerminalStatus } from '@/soc/components/outcome';

import { firstHumanResponse, millis } from '../caseFacts';
import { caseEventCount } from '../SignalProfile';
import { epochField, lastSeenAtScoring, summaryTimeline, type TimelineRow } from './model';
import { durationWords } from './situation-model';

/* ------------------------------------------------------------------ times -- */

/** A short duration from milliseconds: "40s", "9m", "3h 52m", "4d 2h". */
export function spanWords(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  return durationWords(s / 60);
}

/** "06:33" in UTC. */
export function clockUtc(ms: number): string {
  return new Date(ms).toISOString().slice(11, 16);
}

/** "Dec 6 06:33" in UTC (the lane's end labels when the lane spans days). */
export function dayClockUtc(ms: number): string {
  const d = new Date(ms);
  const month = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  return `${month} ${d.getUTCDate()} ${clockUtc(ms)}`;
}

/** A lane end label: the clock alone when both ends share a UTC day, else the day too. */
export function laneLabel(ms: number, other: number): string {
  return new Date(ms).toISOString().slice(0, 10) === new Date(other).toISOString().slice(0, 10) ? clockUtc(ms) : dayClockUtc(ms);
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

/** Past this many events the lane draws a histogram instead of ticks. */
export const TICK_MAX = 60;
/** How many buckets the histogram has. */
export const BUCKETS = 24;

export interface DetectionLane {
  start: number | null;
  end: number | null;
  /** Where the end comes from: the events read, or the span recorded at scoring. */
  endSource: 'events' | 'scoring' | 'none';
  /** How many events the case holds (its member count, or the count recorded at scoring). */
  count: number;
  ticks: EventTick[] | null;
  buckets: EventBucket[] | null;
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

/**
 * The detection lane: the events on their own scale. With the events read, one tick per
 * event (a histogram past {@link TICK_MAX}); without it, the span from the first event to
 * the first event plus the span recorded at scoring.
 */
export function detectionLane(c: Case, read: EventsReadState | null | undefined): DetectionLane {
  const first = epochField(c.first_seen_millis) ?? epochField(c.detected_at);
  const recordedCount = caseEventCount(c);
  if (read?.status === 'ready' && read.rows.length) {
    const times = read.rows
      .map((row, i) => ({ row, i, ms: millis(row.ts) }))
      .filter((x): x is { row: CaseEventRow; i: number; ms: number } => x.ms !== null)
      .sort((a, b) => a.ms - b.ms);
    if (times.length) {
      const start = Math.min(times[0].ms, first ?? times[0].ms);
      const end = times[times.length - 1].ms;
      const span = Math.max(1, end - start);
      const severities = times.map((t) => rawSeverity(t.row.severity));
      const top = Math.max(0, ...severities.map((s) => s ?? 0));
      const weightOf = (s: number | null) => (top > 0 && s !== null ? Math.max(0.25, s / top) : 1);
      const count = Math.max(read.expected || 0, times.length, recordedCount);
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
      const shownWords = read.truncated ? ` (the first ${times.length.toLocaleString('en-US')} read)` : '';
      return {
        start,
        end,
        endSource: 'events',
        count,
        ticks,
        buckets,
        note: '',
        name: `Detection window: ${count.toLocaleString('en-US')} event${count === 1 ? '' : 's'}${shownWords} from ${clockUtc(start)} to ${laneLabel(end, start)} UTC, over ${spanWords(end - start)}.`,
      };
    }
  }
  const last = lastSeenAtScoring(c);
  const inputsCount = recordedCount;
  const note = eventsNote(read);
  if (first === null) {
    return { start: null, end: null, endSource: 'none', count: inputsCount, ticks: null, buckets: null, note, name: 'Detection window: no event time recorded.' };
  }
  const end = last !== null && last > first ? last : null;
  const countWords = inputsCount ? `${inputsCount.toLocaleString('en-US')} event${inputsCount === 1 ? '' : 's'}` : 'Events';
  return {
    start: first,
    end,
    endSource: end !== null ? 'scoring' : 'none',
    count: inputsCount,
    ticks: null,
    buckets: null,
    note,
    name:
      end !== null
        ? `Detection window: ${countWords} from ${clockUtc(first)} to ${laneLabel(end, first)} UTC at scoring, over ${spanWords(end - first)}.`
        : `Detection window: ${countWords}, first seen at ${clockUtc(first)} UTC.`,
  };
}

/* ---------------------------------------------------------- the case clock -- */

/** One marker on the case clock. Titles are Console words; `who` is UNTRUSTED. */
export interface ClockMarker extends TimelineRow {
  /** 1-based, in time order: the number the legend shows beside the marker. */
  n: number;
  /** 0 to 1 along the lane. */
  at: number;
}

/** A brace over the case clock between two of its times. */
export interface ClockBrace {
  key: 'respond' | 'resolve';
  from: number;
  to: number;
  label: string;
}

export interface CaseClockLane {
  start: number;
  end: number;
  /** "now" for an open case, else what ended it ("Resolved", "Closed"). */
  endLabel: string;
  open: boolean;
  markers: ClockMarker[];
  braces: ClockBrace[];
  /** "10m to detect": the first event to the case's opening, or empty. */
  detect: string;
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

/**
 * The case clock: from the case's opening to its close, or to `now` while it is open, with
 * the history's markers in time order (the Summary Timeline's words, every row kept) and
 * braces for the time to the first person's response and to the close. Null without an
 * opening time.
 */
export function caseClockLane(c: Case, now: number = Date.now()): CaseClockLane | null {
  const opened = epochField(c.created_at);
  if (opened === null) return null;
  const endedAt = terminalAt(c);
  const open = endedAt === null;
  const rows = summaryTimeline(c, Number.MAX_SAFE_INTEGER).rows.filter((r) => r.key !== 'first-event' && r.ms !== null);
  const latest = Math.max(opened, ...rows.map((r) => r.ms as number));
  const end = Math.max(open ? Math.max(now, latest) : Math.max(endedAt as number, latest), opened + 60_000);
  const span = end - opened;
  const markers: ClockMarker[] = rows
    .slice()
    .sort((a, b) => (a.ms as number) - (b.ms as number))
    .map((r, i) => ({ ...r, n: i + 1, at: Math.max(0, Math.min(1, ((r.ms as number) - opened) / span)) }));
  const braces: ClockBrace[] = [];
  const responded = firstHumanResponse(c);
  if (responded !== null && responded > opened) {
    braces.push({ key: 'respond', from: 0, to: Math.min(1, (responded - opened) / span), label: `${spanWords(responded - opened)} to first response` });
  }
  if (!open && endedAt !== null && endedAt > opened + 60_000) {
    const status = String(c.status || '').toLowerCase();
    braces.push({ key: 'resolve', from: 0, to: 1, label: `${spanWords(endedAt - opened)} to ${status === 'resolved' ? 'resolve' : 'close'}` });
  }
  const first = epochField(c.first_seen_millis);
  const detect = first !== null && opened >= first ? `${spanWords(opened - first)} to detect` : '';
  const endLabel = open ? 'now' : String(c.status || '').toLowerCase() === 'resolved' ? 'Resolved' : 'Closed';
  const name = [
    `Case clock: opened at ${dayClockUtc(opened)} UTC, ${open ? `open for ${spanWords(now - opened)} so far` : `${endLabel.toLowerCase()} at ${dayClockUtc(end)} UTC`}.`,
    detect ? `${detect[0].toUpperCase()}${detect.slice(1)}.` : '',
    ...braces.map((b) => `${b.label[0].toUpperCase()}${b.label.slice(1)}.`),
    `${markers.length.toLocaleString('en-US')} event${markers.length === 1 ? '' : 's'} on the clock, listed below.`,
  ]
    .filter(Boolean)
    .join(' ');
  return { start: opened, end, endLabel, open, markers, braces, detect, name };
}

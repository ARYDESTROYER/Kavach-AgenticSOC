/**
 * The Hunts page's shared reads (Round 20, HUNT SPEC 6.2, 4.9.1): the schedule (state, plan,
 * expected reads, readiness, the day ring and the active run) and the reports index, kept
 * fresh by the `hunts` topic's frames (`hunt.schedule`, `hunt.run`, `hunt.lead`) with a poll
 * while a run is active and the stream is not live. A frame is a nudge: the page re-reads.
 * `hunt.lead` frames are handed to the tab that shows the lead (`leadFrame`).
 */
import * as React from 'react';

import { getHuntSchedule, listHuntReports } from '@/lib/api-hunts';
import type { HuntGrade, HuntLeadState, HuntReportSummary, HuntScheduleState } from '@/lib/types-hunts';
import { useEventStream, type StreamEvent } from '@/lib/useEventStream';

/** A `hunt.lead` frame (ids and enums only). */
export interface HuntLeadFrame {
  lead_id: string;
  state?: HuntLeadState;
  grade?: HuntGrade | null;
  case_id?: string | null;
  /** Increments per frame, so a repeat of the same values still reaches the tabs. */
  seq: number;
}

export interface HuntsData {
  schedule: HuntScheduleState | null;
  scheduleError: unknown;
  scheduleLoading: boolean;
  reports: HuntReportSummary[] | null;
  reportsError: unknown;
  /** Read the schedule and the reports again. */
  reload: () => void;
  /** Replace the schedule with a write's answer. */
  setSchedule: (next: HuntScheduleState) => void;
  /** The latest `hunt.lead` frame. */
  leadFrame: HuntLeadFrame | null;
  /** The latest `hunt.run` frame's run id (a report to re-read when it is the one shown). */
  runFrame: { run_id: string; seq: number } | null;
  live: boolean;
}

/** While a run is active and the stream is not live, the schedule is read this often. */
export const RUNNING_POLL_MS = 15_000;

/** At most this many pages of 100 (the index keeps at most 200 reports over 90 days). */
const REPORT_PAGES = 3;

function dayAfter(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Every report the index lists (the last 90 days, at most 200), newest first: the day list
 * follows `next`. The route pages by reviewed date (`before` is exclusive), so a page that ends
 * part way through a date is continued from the day after it and repeated runs are dropped.
 */
export async function listAllHuntReports(signal?: AbortSignal): Promise<HuntReportSummary[]> {
  const out: HuntReportSummary[] = [];
  const seen = new Set<string>();
  let before: string | null = null;
  for (let page = 0; page < REPORT_PAGES; page += 1) {
    const res = await listHuntReports({ limit: 100, before }, signal);
    let added = 0;
    for (const item of res.items ?? []) {
      if (seen.has(item.run_id)) continue;
      seen.add(item.run_id);
      out.push(item);
      added += 1;
    }
    if (!res.next || !added) break;
    before = dayAfter(res.next);
  }
  return out;
}

export function useHuntsData(): HuntsData {
  const [schedule, setSchedule] = React.useState<HuntScheduleState | null>(null);
  const [scheduleError, setScheduleError] = React.useState<unknown>(null);
  const [scheduleLoading, setScheduleLoading] = React.useState(true);
  const [reports, setReports] = React.useState<HuntReportSummary[] | null>(null);
  const [reportsError, setReportsError] = React.useState<unknown>(null);
  const [nonce, setNonce] = React.useState(0);
  const [leadFrame, setLeadFrame] = React.useState<HuntLeadFrame | null>(null);
  const [runFrame, setRunFrame] = React.useState<{ run_id: string; seq: number } | null>(null);
  const seq = React.useRef(0);

  React.useEffect(() => {
    const controller = new AbortController();
    setScheduleLoading(true);
    getHuntSchedule(controller.signal).then(
      (s) => {
        if (controller.signal.aborted) return;
        setSchedule(s);
        setScheduleError(null);
        setScheduleLoading(false);
      },
      (e: unknown) => {
        if (controller.signal.aborted) return;
        setScheduleError(e);
        setScheduleLoading(false);
      },
    );
    listAllHuntReports(controller.signal).then(
      (items) => {
        if (controller.signal.aborted) return;
        setReports(items);
        setReportsError(null);
      },
      (e: unknown) => {
        if (!controller.signal.aborted) setReportsError(e);
      },
    );
    return () => controller.abort();
  }, [nonce]);

  // Frames come in bursts (a slot end, the run end): one re-read per burst.
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const reload = React.useCallback(() => setNonce((n) => n + 1), []);
  const nudge = React.useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      reload();
    }, 300);
  }, [reload]);
  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const onEvent = React.useCallback(
    (ev: StreamEvent) => {
      const data = (ev.data ?? {}) as Record<string, unknown>;
      if (ev.type === 'hunt.lead' && typeof data.lead_id === 'string') {
        seq.current += 1;
        setLeadFrame({
          lead_id: data.lead_id,
          state: data.state as HuntLeadState | undefined,
          grade: (data.grade as HuntGrade | null | undefined) ?? null,
          case_id: (data.case_id as string | null | undefined) ?? null,
          seq: seq.current,
        });
        return;
      }
      if (ev.type === 'hunt.run' || ev.type === 'hunt.schedule') {
        if (ev.type === 'hunt.run' && typeof data.run_id === 'string') {
          seq.current += 1;
          setRunFrame({ run_id: data.run_id, seq: seq.current });
        }
        nudge();
      }
    },
    [nudge],
  );
  const { live } = useEventStream(['hunts'], { enabled: true, onEvent });

  // The fallback: a run in flight is followed by polling while the stream is not live.
  const running = Boolean(schedule?.active_run);
  React.useEffect(() => {
    if (!running || live) return undefined;
    const id = setInterval(reload, RUNNING_POLL_MS);
    return () => clearInterval(id);
  }, [running, live, reload]);

  return { schedule, scheduleError, scheduleLoading, reports, reportsError, reload, setSchedule, leadFrame, runFrame, live };
}

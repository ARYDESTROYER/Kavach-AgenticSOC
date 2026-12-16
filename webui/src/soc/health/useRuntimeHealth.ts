/**
 * Health (Round 20, HEALTH SPEC 6.3, 6.8, HEALTH-D8, HEALTH-D13, HEALTH-D22): the page's
 * one read, polled.
 *
 * - **Polling.** One read on mount, then one every `HEALTH_POLL_MS` (15 s) while the tab is
 *   visible; a hidden tab stops the timer and a shown one reads at once. A manual refresh
 *   or a trend window change reads at once and restarts the timer. A read in flight is
 *   aborted by the next one, so an old answer never lands over a newer one.
 * - **Failures.** With no figures on screen a failure is the page's error (network, or the
 *   `503 health_unavailable` the server answers when the reading itself could not be
 *   assembled). With figures on screen they stay, and only the Checked line says the
 *   refresh failed (nothing is inserted, so nothing moves).
 * - **Restarts and processes (HEALTH-D13).** Each answer names its process (`instance`).
 *   An id that replaces another and stays is a restart: the status panel says so once,
 *   until the page is reloaded or the uptime passes 15 minutes. An id seen again after a
 *   different one within 5 minutes means two processes answer in turn: the panel shows a
 *   warning row until 5 minutes after the last alternation.
 * - **Verdict changes (HEALTH-D22).** A change between two reads sets one polite sentence;
 *   the first read and a refresh that keeps the verdict set nothing.
 */
import * as React from 'react';

import { ApiError } from '@/lib/api';
import { HEALTH_POLL_MS, HEALTH_UNAVAILABLE, getRuntimeHealth } from '@/lib/api-health';
import type { HealthHistory, HealthHistoryWindow, RuntimeHealth } from '@/lib/types-health';

import { HEALTH_COPY, VERDICT_WORDS } from './copy';

/** How long an alternation of process ids keeps the second-process warning. */
export const ALTERNATION_WINDOW_MS = 5 * 60_000;
/** The restart sentence stays until the new process has run this long. */
export const RESTART_NOTE_SECONDS = 15 * 60;

export interface InstanceSeen {
  id: string;
  at: number;
}

export interface InstanceTracking {
  seen: InstanceSeen[];
  /** When a restart was seen, the new process's start time (ISO). */
  restartAt: string | null;
  /** When ids last alternated (epoch milliseconds). */
  alternatedAt: number | null;
}

export const NO_TRACKING: InstanceTracking = { seen: [], restartAt: null, alternatedAt: null };

/**
 * Fold one answer's process id into what this page session has seen (pure, for tests).
 * Only the last 20 answers are kept: an alternation is judged inside 5 minutes, which at
 * one read per 15 s is 20 reads.
 */
export function trackInstance(
  prev: InstanceTracking,
  id: string,
  startedAt: string,
  now: number,
): InstanceTracking {
  const last = prev.seen[prev.seen.length - 1];
  let { restartAt, alternatedAt } = prev;
  if (last && last.id !== id) {
    const earlier = [...prev.seen].reverse().find((s) => s.id === id);
    if (earlier && now - earlier.at <= ALTERNATION_WINDOW_MS) {
      // Two processes answer in turn: not a restart.
      alternatedAt = now;
      restartAt = null;
    } else {
      restartAt = startedAt;
    }
  }
  const seen = [...prev.seen, { id, at: now }].slice(-20);
  return { seen, restartAt, alternatedAt };
}

export interface RuntimeHealthState {
  data: RuntimeHealth | null;
  /** The failure of the read that left no figures on screen. */
  error: unknown;
  /** That failure was the server's `503 health_unavailable`. */
  unavailable: boolean;
  /** The newest refresh failed while older figures are on screen. */
  refreshFailed: boolean;
  /** A read is in flight. */
  refreshing: boolean;
  /**
   * A read the viewer asked for (Refresh, Try again) is in flight. Only this one spins the
   * Refresh button: the button is disabled while it spins, and a 15 s poll must never take
   * a focused button away from the keyboard.
   */
  manualRefreshing: boolean;
  /** The restart line's time (the new process's start), while it applies. */
  restartAt: string | null;
  /** Two processes answer in turn (the warning row). */
  secondProcess: boolean;
  /**
   * The hour trends. In the Day window the reading carries only the eight series that have
   * a day form, so the hour series of the rest (connected browsers, running investigations,
   * chat turns, model call latency) come from a second, hour read.
   */
  hourHistory: HealthHistory | null;
  /** The verdict live region's sentence (empty until the verdict changes). */
  announcement: string;
  /** Read now, and restart the 15 s timer. */
  refresh: () => void;
}

function isUnavailable(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 503) return false;
  const body = error.body as { detail?: { code?: unknown } } | undefined;
  return body?.detail?.code === HEALTH_UNAVAILABLE;
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

export interface UseRuntimeHealthOptions {
  /** The trend window (`hour` or `day`). */
  window: Exclude<HealthHistoryWindow, 'none'>;
  /** The read (injectable for tests). */
  read?: typeof getRuntimeHealth;
  pollMs?: number;
}

export function useRuntimeHealth({
  window: trendWindow,
  read = getRuntimeHealth,
  pollMs = HEALTH_POLL_MS,
}: UseRuntimeHealthOptions): RuntimeHealthState {
  const [data, setData] = React.useState<RuntimeHealth | null>(null);
  const [error, setError] = React.useState<unknown>(null);
  const [refreshFailed, setRefreshFailed] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const [manualRefreshing, setManualRefreshing] = React.useState(false);
  const [tracking, setTracking] = React.useState<InstanceTracking>(NO_TRACKING);
  const [announcement, setAnnouncement] = React.useState('');
  const [hourHistory, setHourHistory] = React.useState<HealthHistory | null>(null);
  const [clock, setClock] = React.useState(() => Date.now());

  const dataRef = React.useRef<RuntimeHealth | null>(null);
  const verdictRef = React.useRef<string | null>(null);
  const controllerRef = React.useRef<AbortController | null>(null);
  const timerRef = React.useRef<number | null>(null);
  const windowRef = React.useRef(trendWindow);
  windowRef.current = trendWindow;
  const readRef = React.useRef(read);
  readRef.current = read;

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const load = React.useCallback(async (manual = false) => {
    clearTimer();
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setRefreshing(true);
    setManualRefreshing(manual);
    try {
      const day = windowRef.current === 'day';
      const [next, hour] = await Promise.all([
        readRef.current(windowRef.current, controller.signal),
        day ? readRef.current('hour', controller.signal).catch(() => null) : Promise.resolve(null),
      ]);
      if (controller.signal.aborted) return;
      setHourHistory(day ? (hour?.history ?? null) : next.history);
      const now = Date.now();
      dataRef.current = next;
      setData(next);
      setError(null);
      setRefreshFailed(false);
      setClock(now);
      setTracking((prev) => trackInstance(prev, next.summary.instance, next.summary.started_at, now));
      const verdict = next.summary.verdict;
      if (verdictRef.current !== null && verdictRef.current !== verdict) {
        setAnnouncement(HEALTH_COPY.verdictChanged(VERDICT_WORDS[verdict]));
      }
      verdictRef.current = verdict;
    } catch (e) {
      if (controller.signal.aborted || isAbort(e)) return;
      if (dataRef.current) {
        setRefreshFailed(true);
      } else {
        setError(e);
      }
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setRefreshing(false);
        setManualRefreshing(false);
        if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
          timerRef.current = window.setTimeout(() => void loadRef.current(), pollMs);
        }
      }
    }
  }, [pollMs]);

  const loadRef = React.useRef(load);
  loadRef.current = load;

  // The first read, and a read whenever the trend window changes.
  React.useEffect(() => {
    void loadRef.current();
  }, [trendWindow]);

  // Pause while hidden; read at once when shown again.
  React.useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        clearTimer();
      } else {
        void loadRef.current();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Stop everything on unmount.
  React.useEffect(
    () => () => {
      clearTimer();
      controllerRef.current?.abort();
      controllerRef.current = null;
    },
    [],
  );

  const refresh = React.useCallback(() => void loadRef.current(true), []);

  const uptime = data?.application.uptime_seconds ?? 0;
  const restartAt = tracking.restartAt && uptime < RESTART_NOTE_SECONDS ? tracking.restartAt : null;
  const secondProcess = tracking.alternatedAt !== null && clock - tracking.alternatedAt < ALTERNATION_WINDOW_MS;

  return {
    data,
    error,
    unavailable: isUnavailable(error),
    refreshFailed,
    refreshing,
    manualRefreshing,
    restartAt,
    secondProcess,
    hourHistory,
    announcement,
    refresh,
  };
}

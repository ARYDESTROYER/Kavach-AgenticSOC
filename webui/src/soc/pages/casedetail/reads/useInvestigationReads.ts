/**
 * Round 20 (LOGS SPEC 6.1, 4.14): the reads of one case's investigation runs. Reads the
 * newest run on mount and when a run ends (the case's AI run goes from running to done: the
 * `case.investigation` frame that ends it, through `useAiRun`), never on every `case.changed`
 * frame. Picking an older run reads that run; the newest run's view is kept apart so a
 * finding's query can link the read it came from.
 */
import * as React from 'react';

import { getInvestigationReads } from '@/lib/api-investigator-logs';
import type { InvestigationReadsView } from '@/lib/types';

export type LoadReads = (caseId: string, runId?: string | null, signal?: AbortSignal) => Promise<InvestigationReadsView>;

export interface InvestigationReadsState {
  /** The run on screen (null: the newest). */
  runId: string | null;
  setRunId: (runId: string | null) => void;
  view: InvestigationReadsView | null;
  /** The newest run's view (for a finding's Logs link). */
  latest: InvestigationReadsView | null;
  loading: boolean;
  error: unknown;
  retry: () => void;
}

export function useInvestigationReads(
  caseId: string,
  { running = false, load = getInvestigationReads }: { running?: boolean; load?: LoadReads } = {},
): InvestigationReadsState {
  const [runId, setRunId] = React.useState<string | null>(null);
  const [view, setView] = React.useState<InvestigationReadsView | null>(null);
  const [latest, setLatest] = React.useState<InvestigationReadsView | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);
  const [tick, setTick] = React.useState(0);

  // A new case starts at its newest run.
  React.useEffect(() => {
    setRunId(null);
    setView(null);
    setLatest(null);
  }, [caseId]);

  // A run that ends reads again (the newest run: the one that just ended).
  const wasRunning = React.useRef(running);
  React.useEffect(() => {
    if (wasRunning.current && !running) {
      setRunId(null);
      setTick((n) => n + 1);
    }
    wasRunning.current = running;
  }, [running]);

  React.useEffect(() => {
    if (!caseId) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    let pending: Promise<InvestigationReadsView>;
    try {
      pending = load(caseId, runId, controller.signal);
    } catch (err) {
      setError(err);
      setLoading(false);
      return () => controller.abort();
    }
    pending
      .then((next) => {
        if (controller.signal.aborted) return;
        setView(next);
        if (!runId) setLatest(next);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err);
        setLoading(false);
      });
    return () => controller.abort();
  }, [caseId, runId, tick, load]);

  const retry = React.useCallback(() => setTick((n) => n + 1), []);
  return { runId, setRunId, view, latest, loading, error, retry };
}

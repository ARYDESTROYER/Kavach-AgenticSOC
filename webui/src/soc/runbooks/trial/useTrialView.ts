/**
 * The Trial view's data (Round 17): `GET /api/runbooks/{id}/trial`, read when the editor
 * opens, again when the window regains focus and every 60 seconds while the page is
 * visible (no SSE frame: the entry chunk's event stream stays untouched), and at once
 * after a trial write (`reload`). A viewer without `cases:read` never asks (the route
 * needs it); a refusal or an outage keeps the last view and says so.
 */
import * as React from 'react';

import { getRunbookTrial } from '@/lib/api-runbooks';
import type { RunbookTrialView } from '@/lib/types-runbooks';

import { runbookFailure } from '../shared/errors';

export const TRIAL_REFRESH_MS = 60_000;

export interface TrialViewState {
  view: RunbookTrialView | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  reload: () => void;
}

export function useTrialView(runbookId: string | null, enabled: boolean): TrialViewState {
  const [view, setView] = React.useState<RunbookTrialView | null>(null);
  const [status, setStatus] = React.useState<TrialViewState['status']>('idle');
  const [error, setError] = React.useState<string | null>(null);
  const [tick, setTick] = React.useState(0);
  const reload = React.useCallback(() => setTick((t) => t + 1), []);

  React.useEffect(() => {
    setView(null);
    setStatus('idle');
    setError(null);
  }, [runbookId]);

  React.useEffect(() => {
    if (!enabled || !runbookId) return undefined;
    const ctrl = new AbortController();
    setStatus((s) => (s === 'ready' ? s : 'loading'));
    getRunbookTrial(runbookId, ctrl.signal)
      .then((next) => {
        if (ctrl.signal.aborted) return;
        setView(next);
        setStatus('ready');
        setError(null);
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setError(runbookFailure(err, 'The trial could not be read right now.').message);
        setStatus('error');
      });
    return () => ctrl.abort();
  }, [runbookId, enabled, tick]);

  // Refresh on focus and on a 60 s cadence while the page is visible.
  React.useEffect(() => {
    if (!enabled || !runbookId) return undefined;
    const onFocus = () => {
      if (document.visibilityState === 'visible') reload();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') reload();
    }, TRIAL_REFRESH_MS);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [enabled, runbookId, reload]);

  return { view, status, error, reload };
}

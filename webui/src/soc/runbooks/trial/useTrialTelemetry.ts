/**
 * The Trial view's telemetry (Round 19, SPEC §5.2): `GET /api/runbooks/{id}/trial/telemetry`,
 * read once when a sub-view first needs it, again on focus and every 60 seconds while the page
 * is visible (the cadence of the main view), and at once on `reload`. A refusal or an outage
 * keeps the last figures and says so; row-level data scope reads as `scope`.
 */
import * as React from 'react';

import { getRunbookTrialTelemetry } from '@/lib/api-runbooks';
import type { RunbookTrialTelemetry } from '@/lib/types-runbooks';

import { isCaseFiguresHidden, runbookFailure } from '../shared/errors';
import { TRIAL_REFRESH_MS } from './useTrialView';

export interface TrialTelemetryState {
  telemetry: RunbookTrialTelemetry | null;
  status: 'idle' | 'loading' | 'ready' | 'error' | 'scope';
  error: string | null;
  reload: () => void;
}

export function useTrialTelemetry(runbookId: string, trialId: string | null, enabled: boolean, refreshKey = 0): TrialTelemetryState {
  const [telemetry, setTelemetry] = React.useState<RunbookTrialTelemetry | null>(null);
  const [status, setStatus] = React.useState<TrialTelemetryState['status']>('idle');
  const [error, setError] = React.useState<string | null>(null);
  const [tick, setTick] = React.useState(0);
  const reload = React.useCallback(() => setTick((t) => t + 1), []);

  React.useEffect(() => {
    setTelemetry(null);
    setStatus('idle');
    setError(null);
  }, [runbookId, trialId]);

  React.useEffect(() => {
    if (!enabled || !trialId) return undefined;
    const ctrl = new AbortController();
    setStatus((s) => (s === 'ready' ? s : 'loading'));
    getRunbookTrialTelemetry(runbookId, trialId, ctrl.signal)
      .then((next) => {
        if (ctrl.signal.aborted) return;
        setTelemetry(next);
        setStatus('ready');
        setError(null);
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        const failure = runbookFailure(err, 'The trial figures could not be read right now.');
        if (isCaseFiguresHidden(failure) === 'scope') {
          setTelemetry(null);
          setStatus('scope');
          return;
        }
        setError(failure.message);
        setStatus('error');
      });
    return () => ctrl.abort();
  }, [runbookId, trialId, enabled, tick, refreshKey]);

  React.useEffect(() => {
    if (!enabled || !trialId) return undefined;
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
  }, [enabled, trialId, reload]);

  return { telemetry, status, error, reload };
}

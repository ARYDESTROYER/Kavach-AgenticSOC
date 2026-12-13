/**
 * The Event routing panel's lazy mount (Round 19 EVR, SPEC 5.7): the Metrics page imports
 * this one small wrapper. It reads the routing counters (`GET /api/metrics/noise-reduction`)
 * and loads the panel with its chart only once they answer; when they cannot be read the
 * panel stays out of the page rather than showing an error beside the metrics.
 */
import * as React from 'react';

import { api } from '@/lib/api';
import type { NoiseRoutingDay } from '@/lib/types';

const Panel = React.lazy(() => import('./EventRoutingPanel'));

export function EventRoutingPanelLazy({ hours }: { hours: number }) {
  const windowHours = Math.max(24, Math.round(hours || 24));
  const [days, setDays] = React.useState<NoiseRoutingDay[] | null>(null);
  React.useEffect(() => {
    if (typeof api.noiseReduction !== 'function') return undefined;
    let live = true;
    Promise.resolve()
      .then(() => api.noiseReduction(windowHours))
      .then((data) => {
        if (live && Array.isArray(data?.routing_by_day)) setDays(data.routing_by_day);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [windowHours]);
  if (!days) return null;
  return (
    <React.Suspense fallback={null}>
      <Panel hours={windowHours} days={days} />
    </React.Suspense>
  );
}

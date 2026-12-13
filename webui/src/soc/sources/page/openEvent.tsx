/**
 * Round 19 SRC (sources SPEC 5.2 Events, R-EVT-2): the one adapter the source page opens
 * an event through. It renders today's `LogEventSheet` (lazy); INT points it at EVT's
 * `EventSheet` when the two merge, so no other source file changes.
 */
import * as React from 'react';

import type { LogEventRef } from '@/lib/api-log-event';

const LogEventSheet = React.lazy(() =>
  import('@/soc/components/logs/LogEventSheet').then((m) => ({ default: m.LogEventSheet })),
);

export function SourceEventSheet({ eventRef, onOpenChange }: { eventRef: LogEventRef | null; onOpenChange: (open: boolean) => void }) {
  if (!eventRef) return null;
  return (
    <React.Suspense fallback={null}>
      <LogEventSheet eventRef={eventRef} onOpenChange={onOpenChange} />
    </React.Suspense>
  );
}

export default SourceEventSheet;

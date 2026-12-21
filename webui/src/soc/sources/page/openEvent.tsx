/**
 * Round 19 SRC (sources SPEC 5.2 Events, R-EVT-2): the one adapter the source page opens
 * an event through. It renders the one event sheet, EVT's `EventSheet` (lazy), so no other
 * source file names the sheet.
 */
import * as React from 'react';

import type { LogEventRef } from '@/lib/api-log-event';

const EventSheet = React.lazy(() => import('@/soc/components/logs/EventSheet'));

export function SourceEventSheet({ eventRef, onOpenChange }: { eventRef: LogEventRef | null; onOpenChange: (open: boolean) => void }) {
  if (!eventRef) return null;
  return (
    <React.Suspense fallback={null}>
      <EventSheet eventRef={eventRef} onOpenChange={onOpenChange} />
    </React.Suspense>
  );
}

export default SourceEventSheet;

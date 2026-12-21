/**
 * Round 20 (LOGS SPEC 6.1, 6.2): the one event sheet over a list of event references (a
 * read's events, a finding's events on one source). Each reference is read again through
 * `GET /api/logs/event`, which answers `not_found`, `aged_out` or `source_unavailable` per
 * reference; Previous and Next (and `[` `]`) step through the list. The sheet returns focus
 * to its opener when it closes. Every value is untrusted source data (#9).
 */
import * as React from 'react';

import type { EvidenceEventRef, LogEventView } from '@/lib/types';
import { logEventReasonText, type LogEventRef } from '@/lib/api-log-event';
import { EventSheet } from '@/soc/components/logs/EventSheet';

export interface RefsSheetState {
  refs: readonly EvidenceEventRef[];
  index: number;
}

/** The sheet's state and its opener: `open(refs)` shows the first reference. */
export function useRefsSheet(): {
  state: RefsSheetState | null;
  open: (refs: readonly EvidenceEventRef[], index?: number) => void;
  setState: (next: RefsSheetState | null) => void;
} {
  const [state, setState] = React.useState<RefsSheetState | null>(null);
  const open = React.useCallback((refs: readonly EvidenceEventRef[], index = 0) => {
    const usable = refs.filter((ref) => ref && ref.source_id && ref.id);
    if (usable.length) setState({ refs: usable, index: Math.min(Math.max(index, 0), usable.length - 1) });
  }, []);
  return { state, open, setState };
}

/** An aged-out reference is a push source's: its ring keeps the newest 500 events (SPEC 6.2). */
export const REF_AGED_OUT_TEXT = 'This source keeps only its newest 500 events, and this one is no longer among them.';

export function refReasonText(reason: LogEventView['reason']): string {
  return reason === 'aged_out' ? REF_AGED_OUT_TEXT : logEventReasonText(reason);
}

export function refAsLogEventRef(ref: EvidenceEventRef): LogEventRef {
  return { source_id: ref.source_id, id: ref.id, index: ref.index || null };
}

export function RefsEventSheet({
  state,
  onChange,
}: {
  state: RefsSheetState | null;
  onChange: (next: RefsSheetState | null) => void;
}) {
  const current = state ? state.refs[state.index] : null;
  const eventRef = React.useMemo(() => (current ? refAsLogEventRef(current) : null), [current]);
  const onPrev = state && state.index > 0 ? () => onChange({ ...state, index: state.index - 1 }) : undefined;
  const onNext = state && state.index < state.refs.length - 1 ? () => onChange({ ...state, index: state.index + 1 }) : undefined;
  return (
    <EventSheet
      eventRef={eventRef}
      onOpenChange={(open) => (open ? undefined : onChange(null))}
      onPrev={onPrev}
      onNext={onNext}
      reasonText={refReasonText}
    />
  );
}

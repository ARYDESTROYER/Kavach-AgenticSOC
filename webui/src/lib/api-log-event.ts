/**
 * Round 18 (LOGQ SPEC §8): one raw log event for the analyst's "View event".
 *
 * `GET /api/logs/event?source_id=&id=&index=` (`sources:read`) reads the event again from
 * its source: by index and id together on a pull source's read-only client, from a push
 * source's live-tail ring, or from a Demo source while Demo Mode is on. Lazy only: the
 * chat answer's table and the Logs page import it, never an entry module.
 *
 * Every value in `row` and `raw` is untrusted source data: render it as text nodes,
 * `CodeBlock` or `JsonTree` only (#9). Nothing here reaches a model.
 */
import { request } from './api';
import type { LogEventView } from './types';

/** The reference a chat table row carries for its event (`event_refs`). */
export interface LogEventRef {
  source_id: string;
  id: string;
  index?: string | null;
}

/** `GET /api/logs/event`: the event, or `available: false` with the reason. */
export function getLogEvent(ref: LogEventRef, signal?: AbortSignal): Promise<LogEventView> {
  const query: Record<string, unknown> = { source_id: ref.source_id, id: ref.id };
  if (ref.index) query.index = ref.index;
  return request<LogEventView>('GET', 'logs/event', { query, signal });
}

/** Why an event could not be shown, in words (the route's `reason`). */
export function logEventReasonText(reason: LogEventView['reason']): string {
  switch (reason) {
    case 'aged_out':
      return 'This source keeps only its most recent events in memory, and this one is no longer held.';
    case 'source_unavailable':
      return 'The source did not answer in time or could not be read. Try again in a moment.';
    case 'not_found':
    default:
      return 'The source no longer holds this event. It may have aged out under the source’s retention.';
  }
}

/**
 * The Summary's one read of its own (Round 18, D2): the case's events, once per case and
 * member count, after first paint, only for a viewer who holds `sources:read`.
 *
 * `GET /api/cases/{id}/events?limit=50` re-reads the events on the source's read-only
 * client (#1) and writes one coalesced `case.events_viewed` audit row per viewer, case and
 * ten minutes (#2). The Summary never reads the threat context (it can call enrichment
 * providers). A read for a case that is no longer shown is aborted and dropped.
 *
 * Every row is UNTRUSTED source data: the Summary renders it as text (#9) and never sends
 * it to a model (#7).
 */
import * as React from 'react';

import { CASE_EVENTS_PAGE, getCaseEvents } from '@/lib/api-case-records';
import type { CaseEventsPage } from '@/lib/types';

import type { EventsReadState } from './activity-model';

/** A page of the shape the route answers, or null. */
function validPage(value: unknown): CaseEventsPage | null {
  if (!value || typeof value !== 'object') return null;
  const page = value as Partial<CaseEventsPage>;
  if (typeof page.available !== 'boolean' || !Array.isArray(page.rows)) return null;
  return page as CaseEventsPage;
}

/** The events read for `caseId` (`enabled`: the viewer holds `sources:read`). */
export function useSummaryEvents(caseId: string, enabled: boolean, memberCount: number): EventsReadState {
  const [state, setState] = React.useState<EventsReadState>(() =>
    enabled ? { status: 'loading' } : { status: 'off', reason: 'no_access' },
  );

  React.useEffect(() => {
    if (!enabled || !caseId) {
      setState({ status: 'off', reason: 'no_access' });
      return undefined;
    }
    const controller = new AbortController();
    let live = true;
    setState({ status: 'loading' });
    let pending: Promise<CaseEventsPage>;
    try {
      pending = getCaseEvents(caseId, { limit: CASE_EVENTS_PAGE, signal: controller.signal });
    } catch {
      // A client that cannot even start the read: the Summary draws without the events.
      setState({ status: 'failed' });
      return () => controller.abort();
    }
    pending
      .then((response) => {
        if (!live) return;
        const page = validPage(response);
        if (!page) {
          setState({ status: 'failed' });
          return;
        }
        if (!page.available || !page.rows.length) {
          setState({ status: 'unavailable', reason: page.reason || 'source_unavailable' });
          return;
        }
        setState({ status: 'ready', rows: page.rows, expected: page.expected || page.rows.length, truncated: Boolean(page.truncated) });
      })
      .catch(() => {
        if (live) setState({ status: 'failed' });
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [caseId, enabled, memberCount]);

  return state;
}

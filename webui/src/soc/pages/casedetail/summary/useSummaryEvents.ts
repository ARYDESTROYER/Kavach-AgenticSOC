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

/** A read held with the case it belongs to, so it is never shown beside another case. */
interface HeldRead {
  caseId: string;
  read: EventsReadState;
}

const OFF: EventsReadState = { status: 'off', reason: 'no_access' };
const LOADING: EventsReadState = { status: 'loading' };

/**
 * The events read for `caseId` (`enabled`: the viewer holds `sources:read`).
 *
 * The read is held with its case id: on the first render after a case switch (before the
 * effect runs) the previous case's rows are never returned; the new case reads "loading"
 * until its own read answers, so the Summary never draws one case's events beside another
 * case's times.
 */
export function useSummaryEvents(caseId: string, enabled: boolean, memberCount: number): EventsReadState {
  const [held, setHeld] = React.useState<HeldRead>(() => ({ caseId, read: enabled ? LOADING : OFF }));

  React.useEffect(() => {
    const hold = (read: EventsReadState) => setHeld({ caseId, read });
    if (!enabled || !caseId) {
      hold(OFF);
      return undefined;
    }
    const controller = new AbortController();
    let live = true;
    hold(LOADING);
    let pending: Promise<CaseEventsPage>;
    try {
      pending = Promise.resolve(getCaseEvents(caseId, { limit: CASE_EVENTS_PAGE, signal: controller.signal }));
    } catch {
      // A client that cannot even start the read: the Summary draws without the events.
      hold({ status: 'failed' });
      return () => controller.abort();
    }
    pending
      .then((response) => {
        if (!live) return;
        const page = validPage(response);
        if (!page) {
          hold({ status: 'failed' });
          return;
        }
        if (!page.available || !page.rows.length) {
          hold({ status: 'unavailable', reason: page.reason || 'source_unavailable' });
          return;
        }
        hold({ status: 'ready', rows: page.rows, expected: page.expected || page.rows.length, truncated: Boolean(page.truncated) });
      })
      .catch(() => {
        if (live) hold({ status: 'failed' });
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [caseId, enabled, memberCount]);

  if (!enabled) return OFF;
  // A read held for another case (the render before this case's effect) is never shown.
  if (held.caseId !== caseId) return LOADING;
  return held.read;
}

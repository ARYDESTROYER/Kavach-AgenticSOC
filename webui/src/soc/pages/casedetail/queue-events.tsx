/**
 * Round 19 (EVR, SPEC 5.2): the Case Manager's Event activity pieces: the scope segment's
 * label, the scope's intro note, the row words and the bulk Reinvestigate share line.
 *
 * Event activity is the open cases built from event records that no signal sent to an
 * investigation and that nobody picked up. They are not in Active or the SLA. Every
 * string here is the Console's own (numbers and configuration words), never a stored
 * reason or a log value (#9). Lazy: only the Case Manager route imports it.
 */
import * as React from 'react';
import { CircleDashed } from 'lucide-react';

import { api } from '@/lib/api';
import { eventsShareSentence } from '@/lib/events-share';
import type { EventsShareStatus } from '@/lib/types';
import { Callout } from '@/design-system';
import { Button } from '@/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';
import { useViewerZone } from '@/soc/appearance';

/** The segment's badge: the count up to 99, then "99+". */
export function eventActivityBadge(count: number): string {
  return count > 99 ? '99+' : count.toLocaleString('en-US');
}

/** The segment's accessible name and tooltip. */
export function eventActivityScopeName(count: number | null): string {
  return count === null ? 'Event activity' : `Event activity, ${count.toLocaleString('en-US')} not investigated`;
}

/**
 * The scope segment's label. From a 34rem queue it reads "Event activity" with the badge;
 * narrower, the dashed circle and the badge; below a 22.5rem queue the glyph alone. The
 * accessible name is one string in every form, "Event activity, {n} not investigated"
 * (the visible parts are hidden from assistive technology, so no browser splits it).
 */
export const EventActivityScopeLabel: React.FC<{ count: number | null }> = ({ count }) => {
  const n = count ?? 0;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span data-testid="case-queue-events-scope" className="inline-flex items-center">
          <span className="sr-only">{eventActivityScopeName(count)}</span>
          <CircleDashed aria-hidden className="size-3.5 shrink-0 @[34rem]/queue:hidden" />
          <span aria-hidden className="hidden @[34rem]/queue:inline">
            Event activity
          </span>
          {n > 0 ? (
            <span
              aria-hidden
              data-testid="case-queue-events-badge"
              className="ml-1.5 hidden rounded-sm bg-muted px-1.5 py-px text-2xs font-medium tabular-nums text-muted-foreground @[22.5rem]/queue:inline"
            >
              {eventActivityBadge(n)}
            </span>
          ) : null}
        </span>
      </TooltipTrigger>
      <TooltipContent>{eventActivityScopeName(count)}</TooltipContent>
    </Tooltip>
  );
};

/** The row's words for an Event activity case: "Event activity · 312 events". */
export function eventActivityRowWords(memberTotal: number): string {
  if (memberTotal <= 0) return 'Event activity';
  return `Event activity · ${memberTotal.toLocaleString('en-US')} event${memberTotal === 1 ? '' : 's'}`;
}

/** The count part of the row words ("312 events"), or null without a count. */
export function eventActivityRowCount(memberTotal: number): string | null {
  if (memberTotal <= 0) return null;
  return `${memberTotal.toLocaleString('en-US')} event${memberTotal === 1 ? '' : 's'}`;
}

/** The same words for an accessible name (a comma instead of the dot). */
export function eventActivityRowName(memberTotal: number): string {
  if (memberTotal <= 0) return 'Event activity';
  return `Event activity, ${memberTotal.toLocaleString('en-US')} event${memberTotal === 1 ? '' : 's'}`;
}

export const EVENT_ACTIVITY_EMPTY_TITLE = 'No event activity';
export const EVENT_ACTIVITY_EMPTY_DESCRIPTION =
  'Event clusters that no signal sent to an investigation show here. None are waiting.';
export const EVENT_ACTIVITY_BULK_LIMIT_TEXT = 'Investigate up to 25 event clusters at a time.';

const INTRO_TAIL =
  'Nothing here has an AI verdict, and none of it counts toward Active or the SLA. Open one to read its events, tune it, start an investigation or close it.';

/** The intro's first sentence by routing mode (SPEC 5.2). */
export function eventActivityIntroText(mode: 'signal' | 'volume' | null, floor: number | null): string {
  if (mode === 'volume') {
    const lead =
      floor !== null
        ? `Correlated event clusters whose routing score is below the floor of ${floor.toLocaleString('en-US', { maximumFractionDigits: 2 })}.`
        : 'Correlated event clusters whose routing score is below the floor for an automatic investigation.';
    return `${lead} ${INTRO_TAIL}`;
  }
  return `Correlated event clusters that no signal sent to an investigation. ${INTRO_TAIL}`;
}

export const EventActivityIntro: React.FC<{
  mode: 'signal' | 'volume' | null;
  floor: number | null;
  changedOnUpgrade: boolean;
  canManageSettings: boolean;
  onOpenSettings: () => void;
}> = ({ mode, floor, changedOnUpgrade, canManageSettings, onOpenSettings }) => (
  <div className="px-3 pt-3">
    <Callout
      intent="intro"
      introId="event-activity-scope"
      title="Event activity"
      data-testid="event-activity-intro"
      action={
        changedOnUpgrade && canManageSettings ? (
          <Button variant="link" size="sm" className="h-auto px-0 text-xs" onClick={onOpenSettings}>
            Event routing settings
          </Button>
        ) : undefined
      }
    >
      <p>{eventActivityIntroText(mode, floor)}</p>
      {changedOnUpgrade ? (
        <p className="mt-1">Since version 0.2.1 event clusters go to an investigation on a signal, not on volume.</p>
      ) : null}
    </Callout>
  </div>
);

/** The generic share line when the budget cannot be read. */
export const EVENT_SHARE_GENERIC =
  'Investigations of event clusters stop once the AI spend reaches the share of the budget kept for them; a case they cannot start fails with that reason.';

interface BudgetStatusRead {
  events_share?: EventsShareStatus | null;
  daily?: { cap?: number | null };
  monthly?: { cap?: number | null };
}

/**
 * The bulk Reinvestigate confirm's share line in Event activity: the budget's events
 * share state, read when the dialog opens (`GET /api/budget/status`, `models:read`), else
 * the generic sentence.
 */
export const EventShareConfirmLine: React.FC<{ canReadBudget: boolean }> = ({ canReadBudget }) => {
  const zone = useViewerZone();
  const [state, setState] = React.useState<{
    share: EventsShareStatus;
    dailyCap: number | null;
    monthlyCap: number | null;
  } | null>(null);
  React.useEffect(() => {
    if (!canReadBudget) return undefined;
    let live = true;
    api
      .get<BudgetStatusRead>('budget/status')
      .then((status) => {
        if (!live || !status?.events_share) return;
        setState({
          share: status.events_share,
          dailyCap: status.daily?.cap ?? null,
          monthlyCap: status.monthly?.cap ?? null,
        });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [canReadBudget]);
  return (
    <p className="text-sm text-muted-foreground" data-testid="event-share-confirm-line">
      {state ? eventsShareSentence({ ...state, zone }) : EVENT_SHARE_GENERIC}
    </p>
  );
};

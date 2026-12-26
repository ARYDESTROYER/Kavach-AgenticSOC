/**
 * The Help Center's Guided tours panel (Round 21 TOUR SPEC 5.8 item 1, W11): one row per tour
 * the viewer can take, in catalogue order, with its title, summary, length, state and one
 * button (Take the tour, Take it again or Resume). The panel's link goes to the personal switch
 * in Settings, where a person who chose Don't show again turns the offer back on (W13).
 *
 * Lazy: drawn by the Help Center page only. It reads the catalogue and this person's tour state;
 * a start loads the tour host and asks for the tour, with the row's button as the invoker.
 */
import * as React from 'react';

import { Panel } from '@/design-system';
import { PanelLink } from '@/design-system/panel-link';
import { Button } from '@/ui/button';
import { useOptionalAuth } from '../auth';
import { useNavigateOptional } from '../router';
import { TOUR_CATALOG, type TourCatalogEntry } from './catalog';
import { TOUR_COPY, tourMinutesText } from './copy';
import { startTour, tourAvailable, useTourState, type TourState } from './entry';

/** The state word a row shows. */
export const TOUR_STATE_WORDS: Record<TourState, string> = {
  'not-taken': TOUR_COPY.notTaken,
  taken: TOUR_COPY.taken,
  'in-progress': TOUR_COPY.inProgress,
  updated: TOUR_COPY.updated,
};

/** The button a row shows for a state. */
export function tourButtonText(state: TourState): string {
  if (state === 'in-progress') return TOUR_COPY.resume;
  if (state === 'taken') return TOUR_COPY.takeAgain;
  return TOUR_COPY.take;
}

const noGrant = (): boolean => false;

function TourRow({ entry, user }: { entry: TourCatalogEntry; user: string | null | undefined }): React.ReactElement {
  const state = useTourState(entry.id, user);
  const text = tourButtonText(state);
  return (
    <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6" data-tour-row={entry.id}>
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{entry.title}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{entry.summary}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {tourMinutesText(entry.minutes)}
          <span aria-hidden> · </span>
          <span className="sr-only">, </span>
          <span data-tour-state={state}>{TOUR_STATE_WORDS[state]}</span>
        </p>
      </div>
      <Button
        type="button"
        // A list never shows a column of filled buttons (the UI standard's H2).
        variant="outline"
        size="sm"
        className="shrink-0 self-start sm:self-center"
        aria-label={`${text}: ${entry.title}`}
        onClick={(event) => void startTour(entry.id, { invoker: event.currentTarget, resume: state === 'in-progress' })}
      >
        {text}
      </Button>
    </li>
  );
}

export function ToursPanel(): React.ReactElement | null {
  // The Help Center also renders alone (its tests): with no sign-in context, only the tours
  // that need no grant are listed.
  const auth = useOptionalAuth();
  const hasPermission = auth?.hasPermission ?? noGrant;
  const navigate = useNavigateOptional();
  const tours = TOUR_CATALOG.filter((entry) => tourAvailable(entry.id, hasPermission));
  if (!tours.length) return null;
  return (
    <Panel
      title={TOUR_COPY.panelTitle}
      caption={TOUR_COPY.panelCaption}
      data-testid="docs-tours"
      actions={
        <PanelLink onClick={() => navigate('settings', { section: 'customization', anchor: 'tours-auto' })}>
          {TOUR_COPY.settingsLink}
        </PanelLink>
      }
    >
      <ul className="divide-y divide-border/70" aria-label={TOUR_COPY.panelTitle}>
        {tours.map((entry) => (
          <TourRow key={entry.id} entry={entry} user={auth?.username} />
        ))}
      </ul>
    </Panel>
  );
}

export default ToursPanel;

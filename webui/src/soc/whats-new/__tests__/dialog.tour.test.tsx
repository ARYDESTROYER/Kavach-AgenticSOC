/**
 * "Take the tour" in the What's new dialog (Round 21 TOUR-D14, SPEC 12.3): a highlight that
 * names a tour the viewer can take offers it in place of Open, and choosing it closes the
 * dialog with the tour as the target (the host writes the marker, then starts it).
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { WhatsNewPlan } from '../decide';
import type { NotesHighlight, NotesRelease } from '../notes';
import { WhatsNewDialog } from '../WhatsNewDialog';
import { isTourId, type TourId } from '../../tours/catalog';
import type { PageId } from '../../nav';

const highlight = (id: string, title: string, tour: string | null, open: string | null): NotesHighlight => ({
  id,
  kind: 'new',
  area: 'platform',
  title,
  summary: 'A new thing.',
  details: [],
  featured: true,
  requires: null,
  open,
  tour,
  help: null,
  screenshot: null,
});

const release = {
  version: '0.2.2', status: 'unreleased', date: null, title: 'Round 21', summary: 'Tours.', docs: 'releases/0.2.2/', records: [], updates: [],
} as unknown as NotesRelease;

const plan = (highlights: NotesHighlight[]): WhatsNewPlan => ({ kind: 'updates', release, updates: [], highlights });

const canOpen = (page: string | null): page is PageId => page === 'case_manager';

function renderDialog(highlights: NotesHighlight[], canTour?: (tour: string | null) => tour is TourId) {
  const onClose = vi.fn();
  render(
    <WhatsNewDialog
      open
      plan={plan(highlights)}
      runningVersion="0.2.2"
      channelLabel="Testing"
      canOpen={canOpen}
      canTour={canTour}
      onClose={onClose}
    />,
  );
  return onClose;
}

describe('the What\u2019s new dialog and guided tours', () => {
  it('offers Take the tour in place of Open and closes with the tour as the target', () => {
    const onClose = renderDialog(
      [highlight('tours', 'Guided tours', 'console', 'case_manager'), highlight('queue', 'A calmer queue', null, 'case_manager')],
      (tour): tour is TourId => isTourId(tour),
    );
    const take = screen.getByRole('button', { name: 'Take the tour: Guided tours' });
    expect(screen.queryByRole('link', { name: 'Open Guided tours' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Open A calmer queue' })).toBeVisible();
    fireEvent.click(take);
    expect(onClose).toHaveBeenCalledWith({ tour: 'console' });
  });

  it('falls back to Open when the viewer cannot take the tour', () => {
    renderDialog([highlight('tours', 'Guided tours', 'logs', 'case_manager')], (tour): tour is TourId => tour === 'console');
    expect(screen.queryByRole('button', { name: /Take the tour/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Open Guided tours' })).toBeVisible();
  });

  it('offers no tour without the host\u2019s check (the default)', () => {
    renderDialog([highlight('tours', 'Guided tours', 'console', null)]);
    expect(screen.queryByRole('button', { name: /Take the tour/ })).toBeNull();
  });
});

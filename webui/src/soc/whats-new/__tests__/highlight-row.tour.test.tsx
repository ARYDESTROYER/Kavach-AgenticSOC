/**
 * A highlight's Take the tour on the What's new page (Round 21 TOUR-D14, SPEC 12.3): shown only
 * for a catalogue tour the viewer can take, named by the highlight, labelled by the tour's state
 * and starting that tour.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { startTourMock } = vi.hoisted(() => ({ startTourMock: vi.fn() }));

vi.mock('@/soc/auth', async () => (await import('../../tours/__tests__/harness')).authModule);
vi.mock('@/soc/tours/entry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/tours/entry')>()),
  startTour: startTourMock,
}));

import { env, resetEnv } from '../../tours/__tests__/harness';
import { HighlightRow } from '../HighlightRow';
import type { NotesHighlight } from '../notes';

const highlight = (tour: string | null): NotesHighlight => ({
  id: 'tours',
  kind: 'new',
  area: 'platform',
  title: 'Guided tours',
  summary: 'Short tours of the Console.',
  details: [],
  featured: true,
  requires: null,
  open: null,
  tour,
  help: null,
  screenshot: null,
});

const renderRow = (tour: string | null) =>
  render(
    <HighlightRow highlight={highlight(tour)} version="0.2.2" runningVersion="0.2.2" isNew={false} openable={false} eagerFigure={false} highlighted={false} />,
  );

beforeEach(() => {
  resetEnv();
  startTourMock.mockReset();
  startTourMock.mockResolvedValue(true);
  window.sessionStorage.clear();
});

describe('a highlight that names a tour', () => {
  it('offers the tour, named by the highlight, and starts it', () => {
    renderRow('case-manager');
    const take = screen.getByRole('button', { name: 'Take the tour: Guided tours' });
    fireEvent.click(take);
    expect(startTourMock).toHaveBeenCalledWith('case-manager', { invoker: take, resume: false });
  });

  it('says Resume while that tour is paused in this tab', () => {
    window.sessionStorage.setItem('soc.tour.progress:ana', JSON.stringify({ id: 'case-manager', version: 1, step: 'case-manager.open' }));
    renderRow('case-manager');
    expect(screen.getByRole('button', { name: 'Resume the tour: Guided tours' })).toBeVisible();
  });

  it('shows nothing for a tour the viewer cannot take, or for no tour', () => {
    env.grants = new Set();
    const { unmount } = renderRow('case-manager');
    expect(screen.queryByRole('button', { name: /^(Take|Resume) the tour/ })).toBeNull();
    unmount();
    renderRow(null);
    expect(screen.queryByRole('button', { name: /^(Take|Resume) the tour/ })).toBeNull();
  });
});

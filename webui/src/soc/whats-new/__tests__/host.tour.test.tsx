/**
 * "Take the tour" from the What's new welcome (Round 21 TOUR-D14, review TR2-C1): closing the
 * dialog with a highlight's tour writes the marker first and starts the tour only once that
 * write has settled; a re-open on demand (the marker already current) starts it at once and
 * writes nothing.
 */
import * as React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReleaseNotes } from '../notes';

const { state, FIXTURE, startTour } = vi.hoisted(() => {
  const FIXTURE: ReleaseNotes = {
    schema: 1,
    latest: '0.2.2.2027-01-10',
    releases: [
      {
        version: '0.2.2', status: 'unreleased', date: null, title: 'Tours', summary: 'Guided tours.',
        docs: 'releases/0.2.2/', records: [],
        updates: [
          {
            id: '0.2.2.2027-01-10', date: '2027-01-10', title: 'January', highlights: [
              { id: 'guided-tours', kind: 'new', area: 'help', title: 'Guided tours', summary: 'Short tours of the Console.',
                details: [], featured: true, requires: null, open: null, tour: 'console', help: null, screenshot: null },
            ],
          },
        ],
      },
    ],
  };
  return {
    state: { misc: {} as Record<string, unknown>, patchMisc: vi.fn() },
    FIXTURE,
    startTour: vi.fn(async () => true),
  };
});

vi.mock('../notes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../notes')>()),
  RELEASE_NOTES: FIXTURE,
}));
vi.mock('../../prefs', () => ({ usePrefs: () => ({ prefs: { misc: state.misc }, patchMisc: state.patchMisc }) }));
vi.mock('../../auth', () => ({ useAuth: () => ({ username: 'ana', hasPermission: () => true }) }));
vi.mock('../../theme', () => ({ useTheme: () => ({ isDark: false }) }));
vi.mock('../../router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../router')>()),
  useNavigateOptional: () => vi.fn(),
  useRoute: () => ({ page: 'overview', opts: undefined, navigate: vi.fn() }),
}));
vi.mock('../../tours/entry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../tours/entry')>()),
  startTour,
}));

import WhatsNewHost from '../WhatsNewHost';
import { resetWhatsNewOutcome } from '../../onboarding';

beforeEach(() => {
  resetWhatsNewOutcome();
  window.sessionStorage.clear();
  window.localStorage.clear();
  state.misc = {};
  state.patchMisc.mockReset();
  startTour.mockClear();
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('Take the tour in the What\u2019s new welcome', () => {
  it('writes the marker, then starts the tour once the write has settled', async () => {
    let settle: (saved: boolean) => void = () => {};
    state.patchMisc.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          settle = resolve;
        }),
    );
    render(<WhatsNewHost openDelayMs={0} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Take the tour: Guided tours' }));
    expect(state.patchMisc).toHaveBeenCalledTimes(1);
    expect(state.patchMisc).toHaveBeenCalledWith({ whats_new_seen: FIXTURE.latest });
    // The write is still on its way: the tour waits for it.
    await act(async () => {});
    expect(startTour).not.toHaveBeenCalled();
    await act(async () => {
      settle(true);
    });
    expect(startTour).toHaveBeenCalledTimes(1);
    expect(startTour).toHaveBeenCalledWith('console');
  });

  it('starts the tour after a failed write too, keeping this browser\u2019s copy of the marker', async () => {
    state.patchMisc.mockResolvedValue(false);
    render(<WhatsNewHost openDelayMs={0} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Take the tour: Guided tours' }));
    await act(async () => {});
    expect(startTour).toHaveBeenCalledWith('console');
    expect(window.localStorage.getItem('soc.whatsNew.seen:ana')).toBe(FIXTURE.latest);
  });

  it('starts it at once, writing nothing, from a re-open with the marker current', async () => {
    state.misc = { whats_new_seen: FIXTURE.latest };
    render(<WhatsNewHost force openDelayMs={0} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Take the tour: Guided tours' }));
    expect(startTour).toHaveBeenCalledTimes(1);
    expect(startTour).toHaveBeenCalledWith('console');
    expect(state.patchMisc).not.toHaveBeenCalled();
  });
});

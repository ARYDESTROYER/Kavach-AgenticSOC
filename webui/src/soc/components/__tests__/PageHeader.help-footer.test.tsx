/**
 * The page help tip's footer (Round 21 TOUR SPEC 5.8 item 3, 12.3): a page passes "Take the
 * tour of this page" as `helpFooter`; it shows in the open help tip, only for a tour the viewer
 * can take, and the tip closes before the tour starts.
 */
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const { startTourMock } = vi.hoisted(() => ({ startTourMock: vi.fn() }));

vi.mock('@/soc/auth', async () => (await import('../../tours/__tests__/harness')).authModule);
vi.mock('@/soc/tours/entry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/tours/entry')>()),
  startTour: startTourMock,
}));

import { TooltipProvider } from '@/ui/tooltip';
import { RouterProvider } from '../../router';
import { env, resetEnv } from '../../tours/__tests__/harness';
import { TourStart } from '../../tours/TourStart';
import { PageHeader } from '../PageHeader';

function renderHeader(ui: React.ReactElement) {
  return render(
    <TooltipProvider>
      <RouterProvider>{ui}</RouterProvider>
    </TooltipProvider>,
  );
}

const header = () => (
  <PageHeader title="Logs" help="Search every source with one query." helpFooter={<TourStart tour="logs" variant="help-tip" />} />
);

beforeEach(() => {
  resetEnv();
  startTourMock.mockReset();
  startTourMock.mockResolvedValue(true);
  window.sessionStorage.clear();
});

describe('PageHeader helpFooter', () => {
  it('shows the tour start in the open help tip, with the tour length', () => {
    renderHeader(header());
    fireEvent.click(screen.getByRole('button', { name: 'About Logs' }));
    expect(screen.getByText('Search every source with one query.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Take the tour of this page' })).toBeVisible();
    expect(screen.getByText('About 1 minute')).toBeVisible();
  });

  it('closes the help tip, then starts the tour, returning focus to the help button (TX2-8)', () => {
    renderHeader(header());
    const help = screen.getByRole('button', { name: 'About Logs' });
    fireEvent.click(help);
    const take = screen.getByRole('button', { name: 'Take the tour of this page' });
    fireEvent.click(take);
    // The start button goes with the tip, so the invoker is the tip's trigger.
    expect(startTourMock).toHaveBeenCalledWith('logs', { invoker: help, resume: false });
    expect(help.isConnected).toBe(true);
    expect(screen.queryByText('Search every source with one query.')).toBeNull();
  });

  it('leaves the footer out for a viewer who cannot take the tour', () => {
    env.grants = new Set(['cases:read']);
    renderHeader(header());
    fireEvent.click(screen.getByRole('button', { name: 'About Logs' }));
    expect(screen.queryByRole('button', { name: 'Take the tour of this page' })).toBeNull();
  });

  it('draws no footer when the page passes none', () => {
    renderHeader(<PageHeader title="Logs" help="Search every source with one query." />);
    fireEvent.click(screen.getByRole('button', { name: 'About Logs' }));
    expect(screen.queryByText('About 1 minute')).toBeNull();
  });
});

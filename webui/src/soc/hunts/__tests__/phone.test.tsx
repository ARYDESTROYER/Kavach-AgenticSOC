/**
 * The phone layout (HUNT SPEC 6.6, 390 px): the day list is a select above the report, the
 * lead cards keep their actions in one overflow menu, the Leads tab is a list of rows that open
 * the lead sheet, and the Schedule tab is one column.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { api, grants, demo, stream } = vi.hoisted(() => ({
  api: {
    getHuntSchedule: vi.fn(),
    listHuntReports: vi.fn(),
    getHuntLibrary: vi.fn(),
    getHuntReport: vi.fn(),
    runHuntNow: vi.fn(),
    disableHuntSchedule: vi.fn(),
    listHuntLeads: vi.fn(),
    listHuntSuppressions: vi.fn(),
    getHuntMetrics: vi.fn(),
    previewHuntPlan: vi.fn(),
  },
  grants: { current: null as Set<string> | null },
  demo: { active: false },
  stream: { onEvent: null as null | ((ev: { type: string; data: unknown }) => void), topics: [] as string[] },
}));

vi.mock('@/lib/api-hunts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-hunts')>();
  return { ...actual, ...api };
});
vi.mock('@/soc/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/auth')>();
  const hasPermission = (resource: string, action: string) => grants.current === null || grants.current.has(`${resource}:${action}`);
  return { ...actual, useAuth: () => ({ hasPermission }), useOptionalAuth: () => ({ hasPermission, username: 'alice' }) };
});
vi.mock('@/soc/demo', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/demo')>();
  return { ...actual, useDemo: () => ({ status: {}, active: demo.active, loading: false, expected: false, refresh: async () => ({}) }) };
});
vi.mock('@/lib/useEventStream', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/useEventStream')>();
  return {
    ...actual,
    useEventStream: (topics: string[], opts: { onEvent?: (ev: { type: string; data: unknown }) => void }) => {
      stream.topics = topics;
      stream.onEvent = opts.onEvent ?? null;
      return { live: true, status: 'open' };
    },
  };
});

import { TooltipProvider } from '@/ui/tooltip';
import { RouterProvider } from '@/soc/router';

import HuntsPage, { PHONE_QUERY } from '../HuntsPage';
import {
  leadsSample,
  librarySample,
  metricsSample,
  previewSample,
  reportSample,
  reportsSample,
  scheduleSample,
  suppressionsSample,
} from './fixtures';

const realMatchMedia = window.matchMedia;

function phoneWidth() {
  window.matchMedia = ((query: string) => ({
    matches: query === PHONE_QUERY,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

function renderPage(hash = '#/hunts') {
  window.location.hash = hash;
  return render(
    <TooltipProvider>
      <RouterProvider>
        <HuntsPage />
      </RouterProvider>
    </TooltipProvider>,
  );
}

beforeEach(() => {
  phoneWidth();
  grants.current = null;
  demo.active = false;
  for (const fn of Object.values(api)) fn.mockReset();
  api.getHuntLibrary.mockResolvedValue(librarySample());
  api.getHuntReport.mockResolvedValue(reportSample());
  api.listHuntReports.mockResolvedValue(reportsSample());
  api.getHuntSchedule.mockResolvedValue(scheduleSample());
  api.listHuntLeads.mockResolvedValue(leadsSample());
  api.listHuntSuppressions.mockResolvedValue(suppressionsSample());
  api.getHuntMetrics.mockResolvedValue(metricsSample());
  api.previewHuntPlan.mockResolvedValue(previewSample());
});

afterEach(() => {
  window.matchMedia = realMatchMedia;
  window.location.hash = '';
});

describe('at 390 px', () => {
  it('the day list is a select above the report, the zone named in its label', async () => {
    renderPage();
    const select = await screen.findByRole('combobox', { name: 'Report (dates in UTC)' });
    expect(select).toHaveTextContent('Tue 15 Dec 2026, Succeeded');
    expect(screen.queryByTestId('hunt-day-list')).toBeNull();
    expect(await screen.findByTestId('hunt-report')).toBeInTheDocument();
  });

  it('each lead card keeps its actions in one menu', async () => {
    renderPage();
    const cards = await screen.findAllByTestId('lead-card');
    expect(within(cards[0]).queryByTestId('lead-actions')).toBeNull();
    expect(within(cards[0]).getByRole('button', { name: /^Actions for the lead on / })).toBeInTheDocument();
  });

  it('the Leads tab is a list whose rows open the lead sheet', async () => {
    renderPage('#/hunts?tab=leads');
    const list = await screen.findByTestId('hunt-leads-phone');
    expect(screen.queryByTestId('hunt-leads-table')).toBeNull();
    const first = within(list).getAllByRole('button')[0];
    fireEvent.click(first);
    const sheet = await screen.findByTestId('hunt-lead-sheet');
    await waitFor(() => expect(within(sheet).getByTestId('lead-state')).toBeInTheDocument());
  });

  it('the Schedule tab keeps its form in one column', async () => {
    renderPage('#/hunts?tab=schedule');
    const when = await screen.findByTestId('hunt-schedule-when');
    const grid = when.querySelector('.grid');
    expect(grid?.className).toMatch(/(^| )gap-4( |$)/);
    expect(grid?.className).toContain('sm:grid-cols-2');
    expect(grid?.className).not.toMatch(/(^| )grid-cols-2/);
  });
});

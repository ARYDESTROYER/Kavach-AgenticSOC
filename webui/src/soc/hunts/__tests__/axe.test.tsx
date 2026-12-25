/**
 * Accessibility (HUNT SPEC 6.6): axe reads 0 violations on every tab, with the lead sheet
 * open, and in the Demo, with the `dark` class and without it (jsdom checks structure, names
 * and roles; colour contrast is the design gates' job and the measurement script's).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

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
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, api: { ...actual.api, listSources: async () => ({ sources: [{ id: 'demo-elastic', display_name: 'Elasticsearch (ECS logs)' }] }) } };
});
vi.mock('@/lib/api-audit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-audit')>();
  return { ...actual, listAuditPage: async () => ({ records: [] }) };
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

import HuntsPage from '../HuntsPage';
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

expect.extend(toHaveNoViolations);

function renderPage(hash: string) {
  window.location.hash = hash;
  return render(
    <TooltipProvider>
      <RouterProvider>
        <main>
          <HuntsPage />
        </main>
      </RouterProvider>
    </TooltipProvider>,
  );
}

beforeEach(() => {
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
  document.documentElement.classList.remove('dark');
  window.location.hash = '';
});

describe.each([
  ['light', false],
  ['dark', true],
])('axe in the %s theme', (_name, dark) => {
  beforeEach(() => {
    document.documentElement.classList.toggle('dark', dark);
  });

  it('Reports has no violations', async () => {
    const { container } = renderPage('#/hunts');
    await screen.findAllByTestId('lead-card');
    await screen.findAllByTestId('hunt-slot');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('Leads has no violations, and neither has the open lead sheet', async () => {
    const { container } = renderPage('#/hunts?tab=leads');
    const rows = await screen.findAllByTestId('hunt-lead-row');
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(rows[0]);
    const sheet = await screen.findByTestId('hunt-lead-sheet');
    await waitFor(() => expect(within(sheet).getByTestId('lead-state')).toBeInTheDocument());
    expect(await axe(document.body)).toHaveNoViolations();
  });

  // I37: the whole Schedule form renders and axe reads its 480 nodes twice a file, all CPU, so
  // under load the case nears Vitest's 5 s limit; a timeout is not an assertion.
  it('Schedule has no violations', { timeout: 15_000 }, async () => {
    const { container } = renderPage('#/hunts?tab=schedule');
    await within(await screen.findByTestId('hunt-library')).findByText('Password spraying from one source');
    // The expected reads are read again 400 ms after the form settles: wait for that answer to
    // draw (the preview reads "0 of 60" where the schedule read "10 of 60") inside the async
    // wrapper, rather than sleep a fixed 500 ms, so it never lands while axe runs (I37).
    const { needed, cap } = previewSample().plan_reads;
    await waitFor(() => expect(within(screen.getByTestId('hunt-expected-reads')).getByText(`${needed} of ${cap}`)).toBeInTheDocument(), {
      timeout: 5_000,
    });
    expect(await axe(container)).toHaveNoViolations();
  });

  it('Metrics has no violations', async () => {
    const { container } = renderPage('#/hunts?tab=metrics');
    await screen.findByTestId('hunt-metrics');
    // Leads per day comes from the reports, a second read, and its axes measure themselves once
    // the chart's container has a size. Wait for the drawn axis inside the async wrapper, so that
    // render never lands outside act while axe runs (the axes then warned), and axe reads the
    // settled tab (I25 sweep).
    await waitFor(() => expect(screen.getByTestId('hunt-leads-per-day').querySelector('.recharts-yAxis')).not.toBeNull());
    expect(await axe(container)).toHaveNoViolations();
  });

  it('the Demo page has no violations', async () => {
    demo.active = true;
    const { container } = renderPage('#/hunts');
    await screen.findAllByTestId('lead-card');
    expect(await axe(container)).toHaveNoViolations();
  });
});

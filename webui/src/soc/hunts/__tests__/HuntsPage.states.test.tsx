/**
 * The Hunts page's states (HUNT SPEC 6.2, 6.5): the title row's chip and one primary action
 * for each schedule state, the banners, the never-run state, the load and store errors, the
 * Demo notice, the page-access explanation, and the `hunts` topic's frames re-reading the page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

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

import HuntsPage, { headerState } from '../HuntsPage';
import { DEMO_SENTENCE, LOAD_ERROR, NEVER_RUN, OFF_BANNER, RUNNING_TOOLTIP, STORE_DOWN } from '../text';
import {
  leadsSample,
  librarySample,
  metricsSample,
  neverOnSchedule,
  previewSample,
  refused,
  reportSample,
  reportsSample,
  scheduleSample,
  suppressionsSample,
} from './fixtures';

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
  window.location.hash = '';
});

describe('the title row (6.2)', () => {
  it('names each schedule state with its chip and one primary action', () => {
    const s = scheduleSample();
    expect(headerState(neverOnSchedule(), false)).toMatchObject({ chip: 'Off', action: 'setup' });
    expect(headerState({ ...neverOnSchedule(), enabled_at: '2026-12-01T06:00:00Z' }, false)).toMatchObject({ chip: 'Off', action: 'turn_on' });
    expect(headerState(s, false)).toMatchObject({ chip: 'On · next run Thu 06:00 (UTC)', action: 'run_now', running: false });
    expect(headerState({ ...s, state: 'paused' }, false)).toMatchObject({ chip: 'Paused', action: 'turn_on_again' });
    const running = { ...s, active_run: { run_id: 'hunt-0123456789ab', kind: 'scheduled' as const, reviewed_date: '2026-12-15', slot: 3, of: 7 } };
    expect(headerState(running, false)).toMatchObject({ chip: 'Running · Rare values, 3 of 7', action: 'run_now', running: true });
    expect(headerState(s, true)).toMatchObject({ chip: 'Demo', action: null });
  });

  it('Run now stays focusable while a review runs, with its reason', async () => {
    api.getHuntSchedule.mockResolvedValue({
      ...scheduleSample(),
      active_run: { run_id: 'hunt-0123456789ab', kind: 'scheduled', reviewed_date: '2026-12-15', slot: 2, of: 7 },
    });
    renderPage();
    const button = await screen.findByRole('button', { name: 'Run now' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();
    fireEvent.click(button);
    expect(api.runHuntNow).not.toHaveBeenCalled();
    expect(screen.getByTestId('hunt-running')).toHaveTextContent('Reviewing 15 Dec 2026 (UTC): First-seen pairs, step 2 of 7.');
    expect(RUNNING_TOOLTIP).toBe('A daily event review is running.');
  });

  it('Run now starts a manual run and reads the page again', async () => {
    api.runHuntNow.mockResolvedValue({ run_id: 'hunt-0123456789ab', job_id: 'job-1' });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Run now' }));
    await waitFor(() => expect(api.runHuntNow).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(api.getHuntSchedule).toHaveBeenCalledTimes(2));
  });

  it('a viewer who may only read sees the chip and no action', async () => {
    grants.current = new Set(['hunts:read']);
    renderPage();
    expect(await screen.findByTestId('hunt-state-chip')).toHaveTextContent('On · next run Thu 06:00 (UTC)');
    expect(screen.queryByRole('button', { name: 'Run now' })).toBeNull();
  });
});

describe('every state with its copy (6.5)', () => {
  it('never run and off: the empty state and Set up the review', async () => {
    api.getHuntSchedule.mockResolvedValue(neverOnSchedule());
    api.listHuntReports.mockResolvedValue({ items: [], next: null });
    renderPage();
    expect(await screen.findByText(NEVER_RUN.title)).toBeInTheDocument();
    expect(screen.getByText(NEVER_RUN.body)).toBeInTheDocument();
    // The title row's primary action and the empty state's quieter one.
    expect(screen.getAllByRole('button', { name: 'Set up the review' })).toHaveLength(2);
  });

  it('never run, for a viewer who cannot turn it on: ask a SOC manager', async () => {
    grants.current = new Set(['hunts:read']);
    api.getHuntSchedule.mockResolvedValue(neverOnSchedule());
    api.listHuntReports.mockResolvedValue({ items: [], next: null });
    renderPage();
    expect(await screen.findByText(NEVER_RUN.ask)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set up the review' })).toBeNull();
  });

  it('off with reports: the banner says reports are kept for 90 days', async () => {
    api.getHuntSchedule.mockResolvedValue({ ...scheduleSample(), state: 'off', next_fire: null });
    renderPage();
    expect(await screen.findByTestId('hunts-off-banner')).toHaveTextContent(OFF_BANNER);
    expect(screen.getByRole('button', { name: 'Turn on' })).toBeInTheDocument();
  });

  it('paused: the pause sentence and Turn on again', async () => {
    api.getHuntSchedule.mockResolvedValue({
      ...scheduleSample(),
      state: 'paused',
      paused_reason: 'owner_lost',
      paused_sentence: 'The daily event review is paused: Alice can no longer run it.',
      next_fire: null,
    });
    renderPage();
    expect(await screen.findByTestId('hunts-paused')).toHaveTextContent('Alice can no longer run it.');
    expect(screen.getByRole('button', { name: 'Turn on again' })).toBeInTheDocument();
  });

  it('on, before its first run: the first review and the day it covers', async () => {
    api.getHuntSchedule.mockResolvedValue({ ...scheduleSample(), last_attempt: null });
    renderPage();
    expect(await screen.findByTestId('hunts-first-run')).toHaveTextContent(
      'The first review runs Thursday 17 Dec 2026 at 06:00 (UTC) and covers Wednesday 16 Dec 2026.',
    );
  });

  it('a load error offers Try again', async () => {
    api.getHuntSchedule.mockRejectedValueOnce(refused(500, 'internal', 'Boom.')).mockResolvedValue(scheduleSample());
    renderPage();
    expect(await screen.findByText(LOAD_ERROR)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('hunt-state-chip')).toBeInTheDocument();
  });

  it('a store that cannot be read says so', async () => {
    api.getHuntSchedule.mockRejectedValue(refused(503, 'hunt_store_unavailable'));
    renderPage();
    expect(await screen.findByTestId('hunts-store-down')).toHaveTextContent(STORE_DOWN);
  });

  it('Demo: the notice, the Demo chip and no primary action', async () => {
    demo.active = true;
    renderPage();
    expect(await screen.findByTestId('hunts-demo-note')).toHaveTextContent(DEMO_SENTENCE);
    expect(screen.getByTestId('hunt-state-chip')).toHaveTextContent('Demo');
    expect(screen.queryByRole('button', { name: 'Run now' })).toBeNull();
  });

  it('without hunts:read the page explains the access it needs', async () => {
    grants.current = new Set(['cases:read']);
    renderPage();
    expect(await screen.findByText('You do not have access to the daily event review.')).toBeInTheDocument();
    expect(api.getHuntSchedule).not.toHaveBeenCalled();
  });
});

describe('the tabs and the live frames (6.2, 4.9.1)', () => {
  it('opens the tab the address names, and Right moves to the next tab', async () => {
    renderPage('#/hunts?tab=metrics');
    const metrics = await screen.findByRole('tab', { name: 'Metrics' });
    expect(metrics).toHaveAttribute('aria-selected', 'true');
    const reports = screen.getByRole('tab', { name: 'Reports' });
    act(() => reports.focus());
    fireEvent.keyDown(reports, { key: 'ArrowRight' });
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Leads' })).toHaveFocus());
  });

  it('listens on the hunts topic and reads the page again after a schedule frame', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPage();
      await screen.findByTestId('hunt-state-chip');
      expect(stream.topics).toEqual(['hunts']);
      expect(api.getHuntSchedule).toHaveBeenCalledTimes(1);
      act(() => stream.onEvent?.({ type: 'hunt.schedule', data: { state: 'off', generation: 2 } }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      await waitFor(() => expect(api.getHuntSchedule).toHaveBeenCalledTimes(2));
    } finally {
      vi.useRealTimers();
    }
  });

  it('a hunt.lead frame updates the lead in the open report', async () => {
    renderPage();
    const states = await screen.findAllByTestId('lead-state');
    const first = reportSample().leads?.[0];
    act(() => stream.onEvent?.({ type: 'hunt.lead', data: { lead_id: first?.lead_id, state: 'graded', grade: 'useful', case_id: null } }));
    await waitFor(() => expect(states[0]).toHaveTextContent('Useful'));
  });
});

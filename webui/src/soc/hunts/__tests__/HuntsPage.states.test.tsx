/**
 * The Hunts page's states (HUNT SPEC 6.2, 6.5): the title row's chip and one primary action
 * for each schedule state, the banners, the never-run state, the load and store errors, the
 * Demo notice, the page-access explanation, and the `hunts` topic's frames re-reading the page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { api, grants, authState, demo, stream } = vi.hoisted(() => ({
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
  // Sign-in on with role-based access off: the server's role floors apply (HUNT-D23).
  authState: { current: {} as { authEnabled?: boolean; rbacEnabled?: boolean; role?: string } },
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
  return {
    ...actual,
    useAuth: () => ({ hasPermission, ...authState.current }),
    useOptionalAuth: () => ({ hasPermission, username: 'alice', ...authState.current }),
  };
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

import { layerReady } from '@/test/radix-layer';
import HuntsPage, { headerState } from '../HuntsPage';
import { listAllHuntReports } from '../useHunts';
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
  authState.current = {};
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
    // Round 21 UIG2-D10: no Demo chip; the page's Demo notice says it.
    expect(headerState(s, true)).toMatchObject({ chip: null, action: null });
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

  it('Demo: the notice, no state chip and no primary action (UIG2-D10)', async () => {
    demo.active = true;
    renderPage();
    expect(await screen.findByTestId('hunts-demo-note')).toHaveTextContent(DEMO_SENTENCE);
    expect(screen.queryByTestId('hunt-state-chip')).toBeNull();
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

describe('the role floors while role-based access is off (HUNT-D23, C3R-1)', () => {
  it('a tier 1 analyst gets Run now but never the set-up or Turn on actions', async () => {
    authState.current = { authEnabled: true, rbacEnabled: false, role: 'analyst_tier1' };
    api.getHuntSchedule.mockResolvedValue(neverOnSchedule());
    renderPage();
    await screen.findByTestId('hunt-state-chip');
    expect(screen.queryByRole('button', { name: 'Set up the review' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
  });

  it('a tier 1 analyst may run the review; an auditor may not', async () => {
    authState.current = { authEnabled: true, rbacEnabled: false, role: 'analyst_tier1' };
    renderPage();
    expect(await screen.findByRole('button', { name: 'Run now' })).toBeInTheDocument();
  });

  it('an auditor sees the chip and no action', async () => {
    authState.current = { authEnabled: true, rbacEnabled: false, role: 'auditor' };
    renderPage();
    await screen.findByTestId('hunt-state-chip');
    expect(screen.queryByRole('button', { name: 'Run now' })).toBeNull();
  });

  it('with role-based access on, the grants alone decide', async () => {
    authState.current = { authEnabled: true, rbacEnabled: true, role: 'analyst_tier1' };
    api.getHuntSchedule.mockResolvedValue(neverOnSchedule());
    renderPage();
    expect(await screen.findByRole('button', { name: 'Set up the review' })).toBeInTheDocument();
  });
});

describe('the never-enabled state on the Schedule tab (X3X-2)', () => {
  it('the save bar offers Turn on, which opens the enable dialog; the title row holds no action (UIG2-D27)', async () => {
    api.getHuntSchedule.mockResolvedValue(neverOnSchedule());
    renderPage('#/hunts?tab=schedule');
    const turnOn = await screen.findByTestId('hunt-schedule-turn-on');
    expect(turnOn).toHaveTextContent('Turn on');
    expect(screen.queryByTestId('hunt-header-turn-on')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Set up the review' })).toBeNull();
    fireEvent.click(turnOn);
    expect(await screen.findByTestId('hunt-enable-dialog')).toBeInTheDocument();
  });

  it('on any other tab it is still Set up the review, which opens the Schedule tab', async () => {
    api.getHuntSchedule.mockResolvedValue(neverOnSchedule());
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Set up the review' }));
    await waitFor(() => expect(window.location.hash).toContain('tab=schedule'));
  });
});

describe('Turn on needs sources:read beside hunts:manage (C3R-5)', () => {
  it('the title row keeps Turn on focusable with its reason and opens nothing', async () => {
    grants.current = new Set(['hunts:read', 'hunts:manage', 'hunts:run']);
    api.getHuntSchedule.mockResolvedValue({ ...neverOnSchedule(), enabled_at: '2026-12-01T06:00:00Z' });
    renderPage();
    const turnOn = await screen.findByTestId('hunt-header-turn-on');
    expect(turnOn).toHaveAttribute('aria-disabled', 'true');
    expect(turnOn).toHaveAttribute('aria-describedby', 'hunt-turn-on-tip');
    fireEvent.click(turnOn);
    expect(screen.queryByTestId('hunt-enable-dialog')).toBeNull();
  });
});

describe('focus returns to the control that opened the enable dialog (X3X-5)', () => {
  it("the Schedule tab's Turn on gets focus back on Escape", async () => {
    api.getHuntSchedule.mockResolvedValue({ ...neverOnSchedule(), enabled_at: '2026-12-01T06:00:00Z' });
    renderPage('#/hunts?tab=schedule');
    const bar = await screen.findByTestId('hunt-schedule-actions');
    const bottom = within(bar).getByRole('button', { name: 'Turn on' });
    bottom.focus();
    fireEvent.click(bottom);
    const dialog = await screen.findByTestId('hunt-enable-dialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('hunt-enable-dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(bottom));
  });
});

describe('a lead in the address on the Leads tab (X3X-7)', () => {
  it('lead= opens that lead\'s sheet once the rows load, and closing it clears the address', async () => {
    const row = leadsSample().items![0];
    const key = row.lead_id.slice(row.lead_id.lastIndexOf('.') + 1);
    renderPage(`#/hunts?tab=leads&lead=${key}`);
    // I52: the sheet opens once the rows load, outside act, so Escape waits until it is the top
    // layer.
    const sheet = await layerReady(await screen.findByTestId('hunt-lead-sheet'));
    fireEvent.keyDown(sheet, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('hunt-lead-sheet')).toBeNull());
    await waitFor(() => expect(window.location.hash).not.toContain('lead='));
  });

  it('opening a lead writes its run and key to the address', async () => {
    const row = leadsSample().items![0];
    const key = row.lead_id.slice(row.lead_id.lastIndexOf('.') + 1);
    renderPage('#/hunts?tab=leads');
    const rows = await screen.findAllByTestId('hunt-lead-row');
    const first = rows.find((r) => (r.getAttribute('aria-label') ?? '').startsWith('User rmenon')) ?? rows[0];
    fireEvent.click(first.querySelectorAll('td')[2] ?? first);
    await waitFor(() => expect(window.location.hash).toContain(`lead=${key}`));
    expect(window.location.hash).toContain(`run=${row.run_id}`);
  });
});

describe('the day list reads every page of the index (C3R-4)', () => {
  it('follows next from the day after it and drops repeated runs', async () => {
    const all = reportsSample().items!;
    api.listHuntReports
      .mockResolvedValueOnce({ items: all.slice(0, 3), next: all[2].reviewed_date })
      .mockResolvedValueOnce({ items: all.slice(2), next: null });
    const out = await listAllHuntReports();
    expect(out.map((r) => r.run_id)).toEqual(all.map((r) => r.run_id));
    expect(api.listHuntReports).toHaveBeenNthCalledWith(1, { limit: 100, before: null }, undefined);
    const day = new Date(`${all[2].reviewed_date}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + 1);
    expect(api.listHuntReports).toHaveBeenNthCalledWith(2, { limit: 100, before: day.toISOString().slice(0, 10) }, undefined);
  });

  it('a linked run that the list does not hold opens that run, never the newest', async () => {
    renderPage('#/hunts?run=hunt-000000000000');
    await waitFor(() => expect(api.getHuntReport).toHaveBeenCalledWith('hunt-000000000000', expect.anything()));
  });
});

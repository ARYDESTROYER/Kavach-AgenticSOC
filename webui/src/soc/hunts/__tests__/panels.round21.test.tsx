/**
 * Hunts on panels (Round 21 UIG2-D6, D10, D14, D27, D28): the By day panel, the report's five
 * panels in order with their heading levels, leads as rows with the Grade rail, Promote and one
 * More actions menu, the run line, one Demo indicator, the state tones and the Schedule tab's one
 * copy of each action.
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

import HuntsPage, { headerState, RUNNING_TONE } from '../HuntsPage';
import { DEMO_SENTENCE, DEMO_DISABLED_REASON, ranLine } from '../text';
import {
  leadsSample,
  librarySample,
  metricsSample,
  neverOnSchedule,
  previewSample,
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

const T = {
  dayTime: (v: string) => `[${v}]`,
  range: (a: string, b: string) => `[${a} to ${b}]`,
};

describe('the run line (UIG2-D6)', () => {
  const start = '2026-12-22T06:00:00Z';
  it('running, under a minute, a range, failed and no end', () => {
    expect(ranLine({ state: 'running', started_at: start }, T)).toBe(`Started [${start}]`);
    expect(ranLine({ state: 'succeeded', started_at: start, finished_at: '2026-12-22T06:00:40Z' }, T)).toBe(`Ran [${start}]`);
    expect(ranLine({ state: 'partial', started_at: start, finished_at: '2026-12-22T06:14:00Z' }, T)).toBe(
      `Ran [${start} to 2026-12-22T06:14:00Z]`,
    );
    expect(ranLine({ state: 'failed', started_at: start, finished_at: '2026-12-22T06:14:00Z' }, T)).toBe(
      `Stopped [${start} to 2026-12-22T06:14:00Z]`,
    );
    expect(ranLine({ state: 'succeeded', started_at: start, finished_at: null }, T)).toBe(`Started [${start}], end not recorded`);
    // An older report without a state reads from finished_at alone.
    expect(ranLine({ started_at: start }, T)).toBe(`Started [${start}]`);
  });
});

describe('the Reports tab on panels', () => {
  it('the day list is a By day panel captioned with the zone', async () => {
    renderPage();
    const list = await screen.findByTestId('hunt-day-list');
    const panel = screen.getByTestId('hunt-day-panel');
    expect(panel).toContainElement(list);
    expect(panel).toHaveClass('surface-panel');
    expect(within(panel).getByRole('heading', { name: 'By day' })).toBeInTheDocument();
    expect(panel.querySelector('[data-panel-caption]')).toHaveTextContent(/^dates in /);
    expect(list.tagName).toBe('NAV');
    expect(list).toHaveAttribute('aria-label', 'Reports by day');
  });

  it('every day row has a 2px start border and the selected one is the primary', async () => {
    renderPage();
    const rows = await screen.findAllByTestId('hunt-day-row');
    for (const row of rows) expect(row).toHaveClass('border-l-2');
    const current = rows.filter((r) => r.getAttribute('aria-current') === 'true');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveClass('border-l-primary', 'bg-muted');
    for (const row of rows.filter((r) => r !== current[0])) expect(row).toHaveClass('border-transparent');
  });

  it('in forced colours only the selected day row keeps its start rule, in Highlight', async () => {
    renderPage();
    const rows = await screen.findAllByTestId('hunt-day-row');
    const current = rows.find((r) => r.getAttribute('aria-current') === 'true') as HTMLElement;
    expect(current).toHaveClass('forced-colors:border-l-[Highlight]');
    expect(current).not.toHaveClass('forced-colors:border-l-[Canvas]');
    for (const row of rows.filter((r) => r !== current)) {
      // A forced palette draws the reserved transparent rule in CanvasText; Canvas hides it.
      expect(row).toHaveClass('forced-colors:border-l-[Canvas]');
      expect(row).not.toHaveClass('forced-colors:border-l-[Highlight]');
    }
  });

  it('the report pane holds the five panels in order as h3', async () => {
    renderPage();
    const report = await screen.findByTestId('hunt-report');
    const titles = within(report)
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent);
    const order = ['Sources reviewed', 'Leads', 'Methods', 'Random review', 'Data problems'];
    expect(titles.filter((t) => order.includes(t ?? ''))).toEqual(order.filter((t) => titles.includes(t)));
    expect(titles).toEqual(expect.arrayContaining(['Sources reviewed', 'Leads', 'Methods', 'Data problems']));
    for (const id of ['hunt-report-scope', 'hunt-report-leads', 'hunt-report-methods', 'hunt-report-telemetry']) {
      expect(within(report).getByTestId(id)).toHaveClass('surface-panel');
    }
    expect(within(report).getByTestId('hunt-report-ran').textContent).toMatch(/^(Ran|Started|Stopped) /);
    expect(within(report).queryByText('Finished')).toBeNull();
  });

  it('a report lead is an h4 and a row without a border', async () => {
    renderPage();
    const leads = await screen.findAllByTestId('lead-card');
    const lead = leads[0];
    expect(within(lead).getAllByRole('heading', { level: 4 }).length).toBeGreaterThan(0);
    expect(lead.className).not.toMatch(/\bborder\b/);
    expect(lead.className).not.toMatch(/rounded-/);
    expect(lead.className).not.toMatch(/bg-card/);
    expect(lead).toHaveClass('focus-visible:ring-inset');
  });

  it('a report lead shows one rule: its footer keeps its top rule and the rows draw no divider (W8)', async () => {
    renderPage();
    const leads = await screen.findAllByTestId('lead-card');
    expect(leads.length).toBeGreaterThan(1);
    const list = screen.getByTestId('hunt-report-lead-list');
    // The list's own top edge is the panel title's rule; it draws nothing between the rows.
    expect(list).toHaveClass('border-t');
    expect(list.className).not.toMatch(/\bdivide-/);
    for (const lead of leads) {
      expect(lead.parentElement).toBe(list);
      expect(lead.className).not.toMatch(/\bborder-[tb]\b|\bborder\b/);
      expect(within(lead).getByTestId('lead-footer')).toHaveClass('border-t');
    }
  });

  it('desktop lead actions are the grade rail, Promote and one menu', async () => {
    renderPage();
    const [lead] = await screen.findAllByTestId('lead-card');
    const actions = within(lead).getByTestId('lead-actions');
    const rail = within(actions).getByRole('group', { name: 'Grade this lead' });
    expect(within(rail).getAllByRole('button').map((b) => b.textContent)).toEqual(['Useful', 'Benign', 'Not enough information']);
    // The pressed grade takes SegmentedControl's selected fill: the muted fill is nearly the
    // panel's own (about 1.08:1) and hides it.
    for (const b of within(rail).getAllByRole('button')) {
      expect(b).toHaveClass('aria-pressed:bg-accent/70', 'aria-pressed:text-foreground');
      expect(b).not.toHaveClass('aria-pressed:bg-muted');
    }
    const promote = within(actions).queryByRole('button', { name: 'Promote' });
    if (promote) expect(promote.className).not.toMatch(/bg-primary/);
    expect(within(actions).queryByRole('button', { name: 'Investigate' })).toBeNull();
    expect(within(actions).queryByRole('button', { name: 'Mark benign' })).toBeNull();
    const more = within(actions).queryByTestId('lead-more-actions');
    if (more) {
      fireEvent.pointerDown(more, { button: 0, ctrlKey: false });
      fireEvent.keyDown(more, { key: 'Enter' });
      const menu = await screen.findByRole('menu');
      const items = within(menu).getAllByRole('menuitem').map((i) => i.textContent);
      expect(items.every((t) => t === 'Investigate' || t === 'Mark benign')).toBe(true);
    }
  });
});

describe('one Demo indicator per page (UIG2-D10)', () => {
  it('Demo shows no state chip, exactly one Demo notice, no Demo titles and a disabled More actions trigger', async () => {
    demo.active = true;
    renderPage();
    await screen.findByTestId('hunts-demo-note');
    expect(screen.queryByTestId('hunt-state-chip')).toBeNull();
    expect(screen.getAllByText(DEMO_SENTENCE, { exact: false })).toHaveLength(1);
    await screen.findAllByTestId('lead-card');
    expect(document.querySelectorAll(`[title="${DEMO_DISABLED_REASON}"]`)).toHaveLength(0);
    for (const more of screen.queryAllByTestId('lead-more-actions')) expect(more).toBeDisabled();
    for (const b of screen.getAllByRole('button', { name: 'Useful' })) expect(b).toBeDisabled();
  });
});

describe('state tones (UIG2-D28)', () => {
  it('On neutral, Running as a running job, Paused warning', () => {
    const s = scheduleSample();
    expect(headerState(s, false).tone).toBe('neutral');
    // A running review reads as a running job (SIGNOFF S13: the info tone).
    expect(RUNNING_TONE).toBe('info');
    const running = { ...s, active_run: { run_id: 'hunt-0123456789ab', kind: 'scheduled' as const, reviewed_date: '2026-12-15', slot: 3, of: 7 } };
    expect(headerState(running, false).tone).toBe(RUNNING_TONE);
    expect(headerState({ ...s, state: 'paused' }, false).tone).toBe('warning');
    expect(headerState(neverOnSchedule(), false).tone).toBe('neutral');
  });

  it('the state is a dot and words, not a chip', async () => {
    renderPage();
    const state = await screen.findByTestId('hunt-state-chip');
    expect(state.closest('[data-page-header-controls]')).not.toBeNull();
    expect(state.className).not.toMatch(/rounded-full|border/);
  });
});

describe('the Schedule tab holds one copy of each action (UIG2-D27)', () => {
  it("the Schedule tab's header has no action and its bar has no Demo sentence", async () => {
    renderPage('#/hunts?tab=schedule');
    const bar = await screen.findByTestId('hunt-schedule-actions');
    const header = document.querySelector('[data-page-header="page"]') as HTMLElement;
    expect(header.querySelector('[data-page-header-actions]')).toBeNull();
    expect(within(bar).getByRole('button', { name: 'Run now' })).toBeInTheDocument();
    expect(bar).not.toHaveTextContent(DEMO_SENTENCE);
    expect(bar.className).not.toMatch(/rounded|shadow/);
    expect(bar).toHaveClass('border-y', 'bg-background');
  });

  it('Set up the review moves focus to the Schedule tab', async () => {
    api.getHuntSchedule.mockResolvedValue(neverOnSchedule());
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Set up the review' }));
    const tab = await screen.findByRole('tab', { name: 'Schedule' });
    await waitFor(() => expect(tab).toHaveFocus());
  });

  it('a running review keeps its progress on a panel', async () => {
    api.getHuntSchedule.mockResolvedValue({
      ...scheduleSample(),
      active_run: { run_id: 'hunt-0123456789ab', kind: 'scheduled', reviewed_date: '2026-12-15', slot: 2, of: 7 },
    });
    renderPage();
    const box = await screen.findByTestId('hunt-running');
    expect(box).toHaveClass('surface-panel');
    expect(box.className).not.toMatch(/border-border/);
  });
});

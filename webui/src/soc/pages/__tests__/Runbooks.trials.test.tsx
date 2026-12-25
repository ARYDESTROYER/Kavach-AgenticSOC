/**
 * The Runbooks library's Round 19 additions (TRIAL SPEC §5.1 and §5.6): the state cell's trial
 * line, the row menu, the Completed and Median to complete columns, the Trials panel above the
 * library and the Agent effectiveness landing (`runbookPanel: 'trials'`).
 *
 * Pins: a runbook in trial reads its reading, progress and day under its state; a published
 * runbook with a next version in trial says which; the row menu offers only what the viewer may
 * do and the runbook allows (Open trial, Start trial, Move back to trial, Stop trial), and each
 * opens the editor with an in-memory request whose href carries the id only; the menu shows in
 * Demo too (the dialogs hold the submit back there); Completed and Median to complete come from
 * the metrics read and are sortable; the Trials panel is drawn only with `cases:read`; the
 * landing focuses the Trials heading.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  grants: new Set<string>(),
  demo: false,
  listRunbookLibrary: vi.fn(),
  getRunbookMetrics: vi.fn(),
  getRunbookTrials: vi.fn(),
  editorProps: [] as Array<Record<string, unknown>>,
  phone: false,
}));

vi.mock('@/soc/hooks/useMediaQuery', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/hooks/useMediaQuery')>();
  return { ...actual, useMediaQuery: (query: string) => (query === '(max-width: 767px)' ? mocks.phone : actual.useMediaQuery(query)) };
});

vi.mock('@/lib/api-runbooks', () => ({
  listRunbookLibrary: mocks.listRunbookLibrary,
  getRunbookTrials: mocks.getRunbookTrials,
  getRunbookMetrics: mocks.getRunbookMetrics,
  importRunbook: vi.fn(),
  exportRunbookMarkdown: vi.fn(),
}));

vi.mock('@/soc/components/Can', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/components/Can')>();
  return { ...actual, useCan: (resource: string, action: string) => mocks.grants.has(`${resource}:${action}`) };
});

vi.mock('@/soc/demo', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/demo')>();
  return { ...actual, useDemo: () => ({ status: 'off', active: mocks.demo, loading: false, confirmed: true, refresh: async () => 'off' }) };
});

vi.mock('@/soc/runbooks/editor/RunbookEditor', () => ({
  default: (props: { runbookId: string; nav?: Record<string, unknown>; onNavApplied?: (view: string) => void }) => {
    mocks.editorProps.push({ runbookId: props.runbookId, nav: props.nav });
    return (
      <div data-testid="editor-stub">
        {`editor ${props.runbookId}`}
        <button type="button" onClick={() => props.onNavApplied?.('trial')}>
          stub applied
        </button>
      </div>
    );
  },
}));

import type { RunbookMetrics, RunbookSummary, RunbookTrialsOverview } from '@/lib/types-runbooks';
import type { NavOpts } from '@/soc/nav-types';
import { RouterProvider, useNavigate } from '@/soc/router';
import { TooltipProvider } from '@/ui/tooltip';

import Runbooks, { trialLine } from '../Runbooks';
import { makeSummary } from '@/soc/runbooks/editor/__tests__/fixtures';
import { sample } from '@/soc/runbooks/trial/__tests__/samples';

const TRIALS = sample<RunbookTrialsOverview>('runbook-trials.json');

const startedAt = new Date(Date.now() - 18 * 86_400_000).toISOString();

const IN_TRIAL = makeSummary({
  id: 'scanner-triage-tuned',
  title: 'Scanner triage with the approved scanner list',
  state: 'trial',
  live_version: null,
  draft_version: null,
  in_review_version: 1,
  trial: { trial_id: 'trial-1', version: 1, phase: 'collecting', started_at: startedAt, started_by: 'asha', paired: 31, reading: 'not_enough_evidence', target_pairs: 100, min_days: 14 },
});
const PUBLISHED_WITH_TRIAL = makeSummary({
  id: 'phishing-sender-checks',
  title: 'Phishing sender checks',
  state: 'published',
  live_version: 1,
  draft_version: null,
  in_review_version: 2,
  trial: { trial_id: 'trial-2', version: 2, phase: 'collecting', started_at: startedAt, started_by: 'asha', paired: 4, reading: 'not_enough_evidence', target_pairs: 100, min_days: 14 },
});
const PUBLISHED = makeSummary({ id: 'brute-force-tuned', title: 'Brute force, tuned', state: 'published', live_version: 2, draft_version: null });
const DRAFT = makeSummary({ id: 'vpn-draft', title: 'VPN sign-ins', state: 'draft', live_version: null, draft_version: 1 });
const BUILTIN = makeSummary({ id: 'brute-force-password-spray', title: 'Brute force and password spray', origin: 'builtin', state: 'published', live_version: 1, draft_version: null });

const LIBRARY: RunbookSummary[] = [IN_TRIAL, PUBLISHED_WITH_TRIAL, PUBLISHED, DRAFT, BUILTIN];

const METRICS: RunbookMetrics = {
  window_label: 'Last 30 days',
  partial: false,
  per_runbook: [
    { id: 'brute-force-password-spray', title: 'Brute force and password spray', started: 6, completed: 6, abandoned: 0, median_minutes_to_complete: 100 },
    { id: 'brute-force-tuned', title: 'Brute force, tuned', started: 3, completed: 2, abandoned: 0, median_minutes_to_complete: 12.5 },
  ],
  per_phase: [],
  per_step: [],
  coverage: { cases_with_run: 8, human_handled_cases: 10 },
  rules_without_runbook: [],
  cohorts: { with_completed_run: { cases: 7, mttr_p50_minutes: 30 }, without: { cases: 5, mttr_p50_minutes: 60 }, note: 'comparison, not cause' },
  recent_runs: [],
};

/** The router's navigate, held so a test can send an in-memory request as a link would. */
let navigateTo: ((opts: NavOpts) => void) | null = null;

function NavGrabber() {
  const navigate = useNavigate();
  navigateTo = (opts) => navigate('runbooks', opts);
  return null;
}

/**
 * I35: the Trials panel is its own lazy chunk (`React.lazy` in Runbooks.tsx). Each case waits
 * inside itself for the panel to draw its read (for a viewer with `cases:read`), so the chunk's
 * load and the panel's first render never land after the case has ended, outside act.
 */
async function renderPage() {
  const view = render(
    <TooltipProvider>
      <RouterProvider>
        <NavGrabber />
        <Runbooks />
      </RouterProvider>
    </TooltipProvider>,
  );
  if (mocks.grants.has('cases:read')) {
    await waitFor(() => expect(document.querySelector('[data-trials-panel="ready"]')).not.toBeNull());
  }
  return view;
}

function words(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replace(/, explain/g, '');
}

/** The library row of a runbook (the Trials panel names the same runbook too). */
function rowOf(title: string): HTMLElement | null {
  return (
    screen
      .queryAllByText(title)
      .map((el) => el.closest('tr'))
      .find((tr): tr is HTMLTableRowElement => !!tr?.querySelector('[data-runbook-steps]')) ?? null
  );
}

async function libraryRow(title: string): Promise<HTMLElement> {
  await waitFor(() => expect(rowOf(title)).toBeTruthy());
  return rowOf(title)!;
}

async function openMenu(title: string) {
  const trigger = await screen.findByRole('button', { name: `Actions for ${title}` });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  fireEvent.keyDown(trigger, { key: 'Enter' });
  return screen.findByRole('menu');
}

// I35: load the Trials panel's chunk once before the file, so its first load is not paid inside
// a case's one second wait.
beforeAll(async () => {
  await import('@/soc/runbooks/library/TrialsPanel');
});

beforeEach(() => {
  window.location.hash = '#/runbooks';
  mocks.grants = new Set(['runbooks:read', 'runbooks:manage', 'runbooks:publish', 'cases:read']);
  mocks.demo = false;
  mocks.phone = false;
  mocks.editorProps = [];
  mocks.listRunbookLibrary.mockReset().mockResolvedValue({ runbooks: LIBRARY, migration: null });
  mocks.getRunbookMetrics.mockReset().mockResolvedValue(METRICS);
  mocks.getRunbookTrials.mockReset().mockResolvedValue(TRIALS);
});

afterEach(() => {
  window.location.hash = '';
  vi.restoreAllMocks();
});

describe('the state cell', () => {
  it('reads a running trial under its state', async () => {
    await renderPage();
    const row = await libraryRow('Scanner triage with the approved scanner list');
    expect(row.querySelector('[data-trial-line]')?.textContent).toBe('Not enough evidence yet · 31 of 100 paired · day 18 of at least 14');
  });

  it('says which next version of a published runbook is in trial', async () => {
    await renderPage();
    const row = await libraryRow('Phishing sender checks');
    expect(row.querySelector('[data-trial-chip]')?.textContent).toBe('v2 in trial');
  });

  it('reads nothing of a trial without its figures', () => {
    expect(trialLine({ ...IN_TRIAL, trial: { ...IN_TRIAL.trial!, paired: null, reading: null } })).toBeNull();
    expect(trialLine(PUBLISHED)).toBeNull();
  });
});

describe('a phone row', () => {
  it('reads a running trial and offers the row actions, as the table does (TRIAL-X14)', async () => {
    mocks.phone = true;
    await renderPage();
    const rows = await screen.findByRole('list', { name: 'Runbooks' });
    const row = within(rows)
      .getAllByRole('listitem')
      .find((li) => li.textContent?.includes('Scanner triage with the approved scanner list')) as HTMLElement;
    expect(row.querySelector('[data-trial-line]')?.textContent).toBe('Not enough evidence yet · 31 of 100 paired · day 18 of at least 14');
    const menu = await openMenu('Scanner triage with the approved scanner list');
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Open trial', 'Stop trial']);
  });
});

describe('the row menu', () => {
  it('offers Open trial and Stop trial on a running trial', async () => {
    await renderPage();
    const menu = await openMenu('Scanner triage with the approved scanner list');
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Open trial', 'Stop trial']);
  });

  it('offers Move back to trial on a published runbook, Start trial on a draft, nothing on a built-in', async () => {
    await renderPage();
    let menu = await openMenu('Brute force, tuned');
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Move back to trial']);
    fireEvent.keyDown(menu, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    menu = await openMenu('VPN sign-ins');
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Start trial']);
    expect(screen.queryByRole('button', { name: 'Actions for Brute force and password spray' })).toBeNull();
  });

  it('opens the editor with the request in memory, the href carrying the id only', async () => {
    await renderPage();
    const menu = await openMenu('Brute force, tuned');
    await act(async () => {
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Move back to trial' }));
    });
    await screen.findByTestId('editor-stub');
    expect(window.location.hash).toBe('#/runbooks?id=brute-force-tuned');
    expect(mocks.editorProps.at(-1)).toEqual({ runbookId: 'brute-force-tuned', nav: { view: undefined, trialTab: undefined, action: 'return-to-trial' } });
    // Once applied, the request is dropped and no history entry is added.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'stub applied' }));
    });
    expect(window.location.hash).toBe('#/runbooks?id=brute-force-tuned');
    expect(mocks.editorProps.at(-1)?.nav).toEqual({ view: 'trial', trialTab: undefined, action: undefined });
  });

  it('offers only Open trial to a viewer who cannot publish', async () => {
    mocks.grants = new Set(['runbooks:read', 'cases:read']);
    await renderPage();
    const menu = await openMenu('Scanner triage with the approved scanner list');
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Open trial']);
    expect(screen.queryByRole('button', { name: 'Actions for Brute force, tuned' })).toBeNull();
  });

  it('shows the menu in Demo mode too: the dialogs hold the submit back there', async () => {
    mocks.demo = true;
    await renderPage();
    const menu = await openMenu('Brute force, tuned');
    expect(within(menu).getByRole('menuitem', { name: 'Move back to trial' })).toBeTruthy();
  });
});

describe('Completed and Median to complete', () => {
  it('come from the metrics read, with None yet for a runbook without a median', async () => {
    await renderPage();
    const builtin = await libraryRow('Brute force and password spray');
    await waitFor(() => expect(words(builtin)).toContain('100 min'));
    const draft = await libraryRow('VPN sign-ins');
    expect(draft.textContent).toContain('None yet');
    expect(screen.getByRole('columnheader', { name: /Completed/ })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: /Median to complete/ })).toBeTruthy();
  });

  it('sort the rows by Median to complete', async () => {
    await renderPage();
    await waitFor(() => expect(screen.getAllByText(/min$/).length).toBeGreaterThan(0));
    const header = screen.getByRole('columnheader', { name: /Median to complete/ });
    fireEvent.click(within(header).getByRole('button'));
    const titles = () =>
      screen
        .getAllByRole('row')
        .slice(1)
        .map((r) => (r.querySelector('[data-runbook-steps]')?.parentElement?.firstElementChild?.textContent ?? '').trim())
        .filter(Boolean);
    await waitFor(() => {
      const order = titles();
      expect(order.indexOf('Brute force, tuned')).toBeLessThan(order.indexOf('Brute force and password spray'));
    });
  });
});

describe('the Trials panel and its landing', () => {
  it('draws the Trials panel above the library with cases:read, and not without', async () => {
    const { unmount } = await renderPage();
    expect(await screen.findByRole('heading', { name: /^Trials/ })).toBeTruthy();
    unmount();
    mocks.grants = new Set(['runbooks:read', 'runbooks:publish']);
    mocks.getRunbookTrials.mockClear();
    await renderPage();
    await libraryRow('Scanner triage with the approved scanner list');
    expect(screen.queryByRole('heading', { name: /^Trials/ })).toBeNull();
    expect(mocks.getRunbookTrials).not.toHaveBeenCalled();
  });

  it('lands on the Trials heading from Agent effectiveness', async () => {
    await renderPage();
    await libraryRow('Scanner triage with the approved scanner list');
    // The in-memory request the Agent effectiveness link sends.
    await act(async () => {
      navigateTo?.({ runbookPanel: 'trials' });
    });
    await waitFor(() => expect(document.activeElement?.id).toBe('runbook-trials-heading'));
    expect(window.location.hash).toBe('#/runbooks');
  });
});

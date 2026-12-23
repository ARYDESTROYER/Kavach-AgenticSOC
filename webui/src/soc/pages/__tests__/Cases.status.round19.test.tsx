/**
 * Cases in the Round 19 grammar (UIX SPEC 5.3, sweep 3, 11 and 13):
 * - a row's status is `CaseStatus` (a glyph and the word, no tinted chip) and its severity
 *   is `SeverityWord`, in the table and in the phone rows; the Outcome stays a badge;
 * - before the first page lands the header reads "Loading cases" and the strip keeps its
 *   place with loading numerals; a failed first load reads the dash beside the error;
 * - Demo mode is one Demo line above the table, never an amber badge on the panel title.
 */
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const { listCasesMock, demoState, progressMock, caseActionMock } = vi.hoisted(() => ({
  listCasesMock: vi.fn(),
  demoState: { active: false },
  progressMock: vi.fn(),
  caseActionMock: vi.fn(),
}));

vi.mock('@/lib/api-runbooks', () => ({ getRunbookProgress: progressMock }));

vi.mock('@/lib/api', () => {
  const ok = (value: unknown) => vi.fn().mockResolvedValue(value);
  return {
    setUnauthorizedHandler: vi.fn(),
    setReauthHandler: vi.fn(),
    ApiError: class ApiError extends Error {},
    api: {
      auth: { me: ok({ authenticated: false, auth_enabled: false, user: null }) },
      roles: { get: ok({ roles: [], default_role: '', rbac_enabled: false, matrix: {} }) },
      getBranding: ok({
        org_name: '', product_name: '', logo_data_url: '', favicon_data_url: '',
        accent_color: '', accent_color2: '', theme: '', login_subtitle: '',
      }),
      prefs: {
        effective: ok({
          terminology: {}, theme_mode: 'dark', saved_views: [], pinned_view_ids: [],
          tables: {}, last_list_state: {}, misc: {},
          org: { terminology: {}, default_theme: 'dark', default_saved_views: [], default_pinned_view_ids: [] },
        }),
        putUser: ok({}),
      },
      views: { list: ok({ views: [], count: 0 }) },
      demo: {
        status: vi.fn(async () =>
          demoState.active
            ? { mode: 'live', active: true, run_id: 'run-1' }
            : { mode: 'off', active: false, run_id: null },
        ),
      },
      listCases: listCasesMock,
      caseActionExec: caseActionMock,
      cases: { bulk: vi.fn().mockResolvedValue({ results: [] }) },
    },
  };
});

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
  Toaster: () => null,
}));

import { ThemeProvider } from '../../theme';
import { PrefsProvider } from '../../prefs';
import { AuthProvider } from '../../auth';
import { DemoProvider } from '../../demo';
import { RouterProvider } from '../../router';
import { TooltipProvider } from '@/ui/tooltip';
import Cases from '../Cases';
import { DASH } from '@/lib/format';

const CASES = [
  { case_id: 'c-1', case_number: 'CASE-000001', title: 'Brute force on vpn', status: 'investigating', risk_score: 90, assignee: 'dsingh', updated_at: '2026-06-29T03:00:00Z', tags: [], comments: [] },
  { case_id: 'c-2', case_number: 'CASE-000002', title: 'Phishing link clicked', status: 'open', risk_score: 60, updated_at: '2026-06-29T02:00:00Z', tags: [], comments: [] },
  { case_id: 'c-3', case_number: 'CASE-000003', title: 'Noisy scanner', status: 'closed', risk_score: 10, decision_by: 'agent', verdict: 'FALSE_POSITIVE', updated_at: '2026-06-29T01:00:00Z', tags: [], comments: [] },
];

const PHONE = '(max-width: 767.98px)';

function mockViewport(phone: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: phone && query === PHONE,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

function renderCases() {
  return render(
    <ThemeProvider>
      <TooltipProvider>
        <AuthProvider>
          <PrefsProvider>
            <DemoProvider>
              <RouterProvider>
                <Cases />
              </RouterProvider>
            </DemoProvider>
          </PrefsProvider>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>,
  );
}


beforeEach(() => {
  listCasesMock.mockReset().mockResolvedValue({ cases: CASES, total: CASES.length });
  progressMock.mockReset().mockResolvedValue({});
  caseActionMock.mockReset().mockResolvedValue({});
  demoState.active = false;
  window.localStorage.clear();
  window.location.hash = '#/cases';
  mockViewport(false);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Cases rows (Round 19)', () => {
  it('reads status with CaseStatus and severity with SeverityWord in the table', async () => {
    listCasesMock.mockResolvedValue({
      cases: CASES.map((c, i) => ({ ...c, severity_band: ['critical', 'high', 'low'][i] })),
      total: CASES.length,
    });
    renderCases();
    await screen.findByText('Brute force on vpn');
    const table = screen.getByRole('table');
    const statuses = table.querySelectorAll('tbody [data-case-status]');
    expect([...statuses].map((el) => el.getAttribute('data-case-status'))).toEqual(['investigating', 'open', 'closed']);
    expect(statuses[0]).toHaveTextContent('Investigating');
    // A glyph and the word: no tinted chip (no border, no fill).
    expect(statuses[0].className).not.toMatch(/\bborder\b|bg-/);
    const severities = table.querySelectorAll('tbody [data-severity]');
    expect([...severities].map((el) => el.getAttribute('data-severity'))).toEqual(['critical', 'high', 'low']);
    expect(severities[0]).toHaveTextContent('Critical');
    expect(severities[0].className).toContain('text-critical-text');
    // The Updated column is a relative time that names its full instant.
    expect(table.querySelector('tbody time[data-time-kind="relative"]')).not.toBeNull();
  });

  it('uses the same grammar in the phone rows', async () => {
    mockViewport(true);
    renderCases();
    const list = await screen.findByRole('list', { name: 'Cases' });
    expect(list.querySelectorAll('[data-case-status]')).toHaveLength(3);
    expect(list.querySelector('[data-case-status="investigating"]')).toHaveTextContent('Investigating');
    expect(list.querySelector('time[data-time-kind="relative"]')).not.toBeNull();
  });
});

describe('Cases search (Round 21, W16)', () => {
  it('matches the case number the ID column shows, as "Search by ID" promises', async () => {
    const user = userEvent.setup();
    renderCases();
    await screen.findByText('Brute force on vpn');
    const search = screen.getByRole('searchbox', { name: 'Search cases' });
    // The case number, not the internal case id: "c-2" is never typed by a person.
    await user.type(search, 'case-000002');
    await waitFor(() => expect(screen.queryByText('Brute force on vpn')).toBeNull());
    expect(screen.getByText('Phishing link clicked')).toBeInTheDocument();
    expect(screen.queryByText('Noisy scanner')).toBeNull();
    // A part of the number matches too, as every other searched field does.
    await user.clear(search);
    await user.type(search, '000003');
    await waitFor(() => expect(screen.queryByText('Phishing link clicked')).toBeNull());
    expect(screen.getByText('Noisy scanner')).toBeInTheDocument();
  });
});

describe('Cases phone first load (Round 21, UIL L1, L2, L6)', () => {
  it('draws static list rows under one ring, never the slim bar', async () => {
    mockViewport(true);
    listCasesMock.mockImplementation(() => new Promise(() => {}));
    renderCases();
    const frame = await screen.findByTestId('cases-phone-frame');
    expect(frame.querySelectorAll('[data-loading-row]')).toHaveLength(6);
    expect(frame.querySelector('ul')).toHaveAttribute('aria-hidden', 'true');
    // The primary region of the page's wait: one ring and its words, no progress bar.
    expect(within(frame).getByRole('status', { name: 'Loading cases' })).toBeInTheDocument();
    expect(within(frame).getAllByTestId('console-loading-glyph')).toHaveLength(1);
    expect(screen.queryByRole('progressbar', { name: 'Loading cases' })).toBeNull();
    expect(frame.querySelector('.animate-pulse')).toBeNull();
  });
});

describe('Cases loading geometry (Round 19)', () => {
  it('says "Loading cases" and shows loading numerals before the first page', async () => {
    let release: (value: unknown) => void = () => undefined;
    listCasesMock.mockImplementation(() => new Promise((resolve) => (release = resolve)));
    renderCases();
    await waitFor(() => expect(screen.getByTestId('cases-count-total')).toHaveTextContent('Loading cases'));
    const strip = screen.getByRole('group', { name: 'Case summary' });
    expect(strip.querySelectorAll('[data-loading-numeral]').length).toBe(7);
    // Round 21 (UIL L5): no "Loading" caption in a tile; the strip says it once.
    expect(within(strip).queryByText('Loading')).toBeNull();
    expect(within(strip).getByRole('status')).toHaveTextContent('Loading figures');
    expect(screen.getByTestId('cases-count-total')).not.toHaveTextContent(/\d/);
    await act(async () => {
      release({ cases: CASES, total: CASES.length });
    });
    await screen.findByText('Brute force on vpn');
    expect(strip.querySelector('[data-loading-numeral]')).toBeNull();
    expect(screen.getByTestId('cases-count-total')).toHaveTextContent('3 cases · all time');
  });

  it('holds the filter band and, in Demo mode, the Demo line in place before the first page', async () => {
    // Mounted only once the rows arrived, the two pushed the table 70px down (CLS, P0 (g)).
    demoState.active = true;
    let release: (value: unknown) => void = () => undefined;
    listCasesMock.mockImplementation(() => new Promise((resolve) => (release = resolve)));
    renderCases();
    await waitFor(() => expect(screen.getByTestId('cases-demo-notice')).toBeInTheDocument());
    expect(screen.getByTestId('cases-filter-band')).toBeInTheDocument();
    await act(async () => {
      release({ cases: CASES.map((c) => ({ ...c, case_id: `demo-${c.case_id}`, tags: ['demo'] })), total: CASES.length });
    });
    await screen.findByText('Brute force on vpn');
    expect(screen.getByTestId('cases-demo-notice')).toBeInTheDocument();
    expect(screen.getByTestId('cases-filter-band')).toBeInTheDocument();
  });

  it('reads the dash in every tile beside the error on a failed first load', async () => {
    listCasesMock.mockRejectedValue(new Error('down'));
    renderCases();
    expect(await screen.findByText("Couldn't load cases")).toBeInTheDocument();
    const strip = screen.getByRole('group', { name: 'Case summary' });
    for (const id of ['open', 'terminal', 'needs-human', 'critical', 'high', 'medium', 'low']) {
      expect(within(strip).getByTestId(`cases-summary-${id}`)).toHaveTextContent(DASH);
    }
    expect(strip.querySelector('[data-loading-numeral]')).toBeNull();
    expect(within(strip).queryByText('Loading')).toBeNull();
    // The header gives no figure it does not have: never "0 cases · all time".
    const count = screen.getByTestId('cases-count-total');
    expect(count).toHaveTextContent('');
    expect(count.textContent).not.toMatch(/\d|all time/);
  });
});

describe('Cases in Demo mode (Round 19)', () => {
  it('shows one Demo line and no amber Demo badge', async () => {
    demoState.active = true;
    listCasesMock.mockResolvedValue({
      cases: CASES.map((c) => ({ ...c, case_id: `demo-${c.case_id}`, tags: ['demo'] })),
      total: CASES.length,
    });
    renderCases();
    await screen.findByText('Brute force on vpn');
    const note = screen.getByTestId('cases-demo-notice');
    expect(note).toHaveAttribute('data-demo-notice');
    expect(note).toHaveTextContent('Demo mode: These cases are synthetic, not from a real environment.');
    expect(document.querySelector('.bg-warning\\/10, [class*="variant-warning"]')).toBeNull();
    const queue = screen.getByRole('region', { name: 'Case queue' });
    expect(within(queue).queryByText(/^Demo$/)).toBeNull();
  });

  it('shows no Demo line for real cases', async () => {
    renderCases();
    await screen.findByText('Brute force on vpn');
    expect(screen.queryByTestId('cases-demo-notice')).toBeNull();
  });
});

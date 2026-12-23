/**
 * Round 21 (UIG1, SPEC 4.4.1 and 11.1): the Cases fact columns draw words and figures, not
 * chips. The Outcome column is the compact outcome words at the Status column's size; a
 * pending disposition keeps its axis colour and its note; the optional Verdict, Risk,
 * Confidence and Urgency columns are words and figures; the default columns keep their sum.
 *
 * Fully mocked (offline); presentation only (#3).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';

const { listCasesMock, prefsState } = vi.hoisted(() => ({
  listCasesMock: vi.fn(),
  // Mutable so a test can seed a STORED per-table column state (proving the curated
  // default only applies when nothing is stored).
  prefsState: { tables: {} as Record<string, unknown> },
}));

vi.mock('@/lib/api', () => {
  const ok = (value: unknown) => vi.fn().mockResolvedValue(value);
  return {
    setUnauthorizedHandler: vi.fn(),
    setReauthHandler: vi.fn(),
    api: {
      auth: { me: ok({ authenticated: false, auth_enabled: false, user: null }) },
      roles: { get: ok({ roles: [], default_role: '', rbac_enabled: false, matrix: {} }) },
      getBranding: ok({
        org_name: '', product_name: '', logo_data_url: '', favicon_data_url: '',
        accent_color: '', accent_color2: '', theme: '', login_subtitle: '',
      }),
      prefs: {
        effective: vi.fn().mockImplementation(async () => ({
          terminology: {}, theme_mode: 'dark', saved_views: [], pinned_view_ids: [],
          tables: prefsState.tables, last_list_state: {}, misc: {},
          org: { terminology: {}, default_theme: 'dark', default_saved_views: [], default_pinned_view_ids: [] },
        })),
        putUser: ok({}),
        tables: { put: ok({}) },
      },
      views: { list: ok({ views: [], count: 0 }) },
      demo: { status: ok({ mode: 'off', active: false, run_id: null }) },
      listCases: listCasesMock,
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

type CaseRow = Record<string, unknown>;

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

function seed(cases: CaseRow[]) {
  listCasesMock.mockReset().mockResolvedValue({ cases, total: cases.length });
}

function rowFor(title: string): HTMLElement {
  const row = screen.getByText(title).closest('tr');
  if (!row) throw new Error(`row for ${title} not found`);
  return row;
}


function headerWidth(name: string): string {
  const th = screen.getAllByRole('columnheader').find((el) => el.textContent?.trim().startsWith(name));
  if (!th) throw new Error(`header ${name} not found`);
  return (th as HTMLElement).style.width;
}

const remOf = (w: string) => Number(w.replace('rem', ''));

describe('Cases fact columns (Round 21, UIG1)', () => {
  beforeEach(() => {
    prefsState.tables = {};
    window.localStorage.clear();
  });

  it('the Outcome column draws words, not chips, at the Status column\'s size', async () => {
    seed([
      {
        case_id: 'c-ai', case_number: 'T-AI', title: 'AiClosed', status: 'closed', verdict: 'FALSE_POSITIVE',
        decision_by: 'agent', risk_score: 12, updated_at: '2026-06-29T00:00:00Z', tags: [], comments: [],
      },
      {
        case_id: 'c-tp', case_number: 'T-TP', title: 'AnalystTp', status: 'closed', decision_by: 'analyst',
        disposition: 'true_positive', risk_score: 44,
        history: [{ event: 'analyst_action', action: 'close', classified_disposition: 'true_positive', analyst: 'a', ts: '2026-06-29T02:00:00Z' }],
        updated_at: '2026-06-29T02:00:00Z', tags: [], comments: [],
      },
    ]);
    renderCases();
    await waitFor(() => expect(screen.getByText('AiClosed')).toBeInTheDocument());
    const ai = within(rowFor('AiClosed')).getByTestId('case-outcome');
    expect(ai).toHaveClass('text-xs', 'text-info-text');
    expect(ai.querySelector('svg')).toHaveClass('lucide-bot');
    const tp = within(rowFor('AnalystTp')).getByTestId('case-outcome');
    expect(tp).toHaveClass('text-xs', 'text-critical-text');
    expect(tp.querySelector('svg')).toHaveClass('lucide-user-check');
    for (const cell of screen.getAllByTestId('case-outcome')) {
      for (const el of [cell, ...cell.querySelectorAll('*')]) {
        expect(el.getAttribute('class') ?? '').not.toMatch(/(^|\s)(bg-|border|rounded|px-)/);
      }
    }
    // The status cell beside it is the same word size.
    const status = rowFor('AiClosed').querySelector('[data-case-status]');
    expect(status).toHaveClass('text-xs');
  });

  it('a pending disposition keeps its axis colour and its note', async () => {
    seed([
      {
        case_id: 'c-sus', case_number: 'T-SU', title: 'OpenSuspicious', status: 'escalated', verdict: 'NEEDS_HUMAN',
        disposition: 'suspicious', risk_score: 20, updated_at: '2026-06-29T04:00:00Z', tags: [], comments: [],
      },
      {
        case_id: 'c-und', case_number: 'T-UN', title: 'OpenUndetermined', status: 'on_hold', verdict: 'NEEDS_HUMAN',
        disposition: 'undetermined', risk_score: 20, updated_at: '2026-06-29T03:00:00Z', tags: [], comments: [],
      },
    ]);
    renderCases();
    await waitFor(() => expect(screen.getByText('OpenSuspicious')).toBeInTheDocument());
    const pending = rowFor('OpenSuspicious').querySelector('[data-outcome-source="pending"]') as HTMLElement;
    // The note (pendingDispositionNote) says where the value came from, in its title and read text.
    const note = pending.getAttribute('title') ?? '';
    expect(note).toMatch(/no analyst has classified/);
    const word = pending.querySelector('[data-disposition]') as HTMLElement;
    expect(word).toHaveAttribute('data-disposition', 'suspicious');
    expect(word).toHaveClass('text-high-text', 'text-xs');
    expect(word.querySelector('svg')).toHaveClass('lucide-triangle-alert');
    expect(word.className).not.toMatch(/(^|\s)(bg-|border|rounded|px-)/);
    expect(pending.querySelector('.sr-only')?.textContent?.toLowerCase()).toContain(note.toLowerCase().slice(0, 20));
    const und = rowFor('OpenUndetermined').querySelector('[data-disposition]') as HTMLElement;
    expect(und).toHaveClass('text-muted-foreground');
    expect(und.textContent).toBe('Undetermined');
  });

  it('the optional Verdict, Risk, Confidence and Urgency columns draw words and figures', async () => {
    prefsState.tables = { cases: { hidden: ['entity', 'category', 'alerts', 'enrichments'] } };
    seed([
      {
        case_id: 'c-1', case_number: 'T-1', title: 'Alpha', status: 'escalated', verdict: 'NEEDS_HUMAN', confidence: 0.55,
        risk_score: 21, created_at: '2026-06-29T00:00:00Z', updated_at: '2026-06-29T00:00:00Z', tags: [], comments: [],
      },
    ]);
    renderCases();
    // The stored column state arrives with the preferences, which can land after the first
    // rows: wait for the optional columns themselves, not only the row.
    await waitFor(() => expect(within(rowFor('Alpha')).getByTestId('case-ai-verdict')).toBeInTheDocument());
    const row = rowFor('Alpha');
    const verdict = within(row).getByTestId('case-ai-verdict');
    expect(verdict.textContent).toBe('Needs human review');
    // UIG1-D16: a cut verdict reads whole on hover.
    expect(verdict).toHaveAttribute('title', 'Needs human review');
    expect(verdict.className).not.toMatch(/(^|\s)(bg-|border|rounded|px-)/);
    const risk = row.querySelector('[data-risk-band]') as HTMLElement;
    expect(risk.textContent).toBe('21 Low');
    expect(risk).toHaveAttribute('data-risk-band', 'low');
    const confidence = row.querySelector('[data-confidence]') as HTMLElement;
    expect(confidence.textContent).toBe('55%');
    const urgency = row.querySelector('[data-urgency]') as HTMLElement;
    expect(urgency).not.toBeNull();
    expect(urgency.className).not.toMatch(/(^|\s)(bg-|border|rounded-full|px-)/);
    expect(headerWidth('Verdict')).toBe('11rem');
    expect(headerWidth('Risk')).toBe('7rem');
    expect(headerWidth('Confidence')).toBe('7rem');
    expect(headerWidth('Urgency')).toBe('6.5rem');
  });

  it("the default columns keep the table's sum", async () => {
    seed([
      { case_id: 'c-1', case_number: 'T-1', title: 'Alpha', status: 'open', risk_score: 80, updated_at: '2026-06-29T00:00:00Z', tags: [], comments: [] },
    ]);
    renderCases();
    await waitFor(() => expect(screen.getByText('Alpha')).toBeInTheDocument());
    expect(headerWidth('Outcome')).toBe('9.75rem');
    expect(headerWidth('Status')).toBe('11.5rem');
    expect(headerWidth('Severity')).toBe('6.25rem');
    // Before Round 21: Outcome 9.25rem, Status 11.75rem, Severity 6.5rem.
    const sum = remOf(headerWidth('Outcome')) + remOf(headerWidth('Status')) + remOf(headerWidth('Severity'));
    expect(sum).toBe(9.25 + 11.75 + 6.5);
  });
});

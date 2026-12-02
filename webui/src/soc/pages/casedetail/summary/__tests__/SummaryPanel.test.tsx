/**
 * SummaryPanel: the case Summary tab (Round 17; ported from the Round 16 Brief's tests).
 *
 * The AI summary leads with the model's own reading (G17: never the code's decision text),
 * the recommended action while the case is open, then the Next step, the Decision, the
 * Detection, the Context and a short Timeline, most with one quiet link. The Summary never
 * shows the header's current values (S6): no verdict words, confidence, "Risk N", status or
 * outcome words, owner; what happened appears as Timeline events. A pending review sample and an investigation
 * error are notices above the grid. Every case-derived value renders as text (#9); the
 * Summary never decides (#3).
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render as testingRender, screen, within } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import type { ComponentProps, ReactElement } from 'react';
import { TooltipProvider } from '@/ui/tooltip';

import type { Case, CaseRationale, InvestigationView } from '@/lib/types';
import type { RunbookRun } from '@/lib/types-runbooks';

import { REVIEW_BAND_TEXT } from '../../review/review-plan';
import { RECOMMENDED_ACTION_LABEL, aiRunLine } from '../AiSummaryModule';
import { SummaryPanel } from '../SummaryPanel';

expect.extend(toHaveNoViolations);

function render(ui: ReactElement) {
  return testingRender(<TooltipProvider>{ui}</TooltipProvider>);
}

const CASE = {
  case_id: 'c1',
  status: 'open',
  verdict: 'true_positive',
  risk_score: 40,
  confidence: 0.9,
  assignee: 'lee',
  recommended_action: 'Reset the affected credentials and monitor for re-use.',
  summary: 'Repeated failed logons from 10.0.0.5. Then a success from a new ASN.',
  rule_ids: ['ssh_bruteforce'],
  source_name: 'IBM QRadar SIEM',
  severity_band: 'high',
  decision_by: 'system',
  mitre: ['T1110'],
  member_event_keys: ['k1', 'k2', 'k3'],
  entity: { type: 'user', value: 'pnair' },
  trigger_reason: { sentence: '5 failed logins in 2 minutes for one user.' },
  first_seen_millis: Date.parse('2026-11-03T08:05:00Z'),
  created_at: '2026-11-03T08:08:00Z',
  history: [{ event: 'decision', status: 'needs_human', decision_by: 'system', ts: '2026-11-03T08:09:00Z' }],
} as unknown as Case;

const RATIONALE = {
  case_id: 'c1',
  reasoning:
    'Five failed logons then a success from a new ASN. The pattern matches credential stuffing. The account has no travel on file. Recommend a reset.',
  decision_rationale: 'No confident close decision; routing to human (fail-safe).',
} as unknown as CaseRationale;

const RUN = {
  run_id: 'run-1',
  status: 'active',
  title: 'Account compromise',
  version: 3,
  attached_at: '2026-11-01T09:00:00Z',
  snapshot: {
    steps: [
      { id: 's1', phase: 'triage', title: 'Confirm the sign-in', kind: 'check', required: true },
      { id: 's2', phase: 'investigate', title: 'Reputation of the sign-in IP', kind: 'lookup', required: true },
    ],
  },
  steps: { s1: { status: 'done' } },
} as unknown as RunbookRun;

function renderSummary(c: Case = CASE, extra: Partial<ComponentProps<typeof SummaryPanel>> = {}) {
  return render(<SummaryPanel c={c} rationale={RATIONALE} onOpenTab={vi.fn()} onOpenSection={vi.fn()} {...extra} />);
}

const run = (state: InvestigationView['state']) =>
  ({ run_id: 'r1', case_id: 'c1', state, phase: 'investigating', trigger: 'manual' }) as unknown as InvestigationView;

describe('SummaryPanel: the case Summary (Round 17)', () => {
  it('reads its modules in one order, each with an h3 title, inside the first block', () => {
    renderSummary(CASE, { runbookRun: RUN, onOpenRunbook: vi.fn(), onOpenDecisionRecord: vi.fn(), onOpenBuildStory: vi.fn() });
    const first = screen.getByTestId('case-tab-first');
    const modules = Array.from(first.querySelectorAll('[data-summary-module]'));
    expect(modules.map((m) => m.getAttribute('data-summary-module'))).toEqual(['ai-summary', 'next-step', 'decision', 'detection', 'timeline']);
    expect(modules.map((m) => m.querySelector('h3')?.textContent)).toEqual(['AI summary', 'Next step', 'Decision', 'Detection', 'Timeline']);
    // Each module is a region named by its own heading.
    for (const m of modules) expect(m).toHaveAttribute('aria-labelledby', m.querySelector('h3')?.id);
  });

  it('tags each single-author module with who produced it', () => {
    renderSummary();
    expect(screen.getByTestId('summary-ai-summary').querySelector('[data-provenance="ai"]')).not.toBeNull();
    expect(screen.getByTestId('summary-decision').querySelector('[data-provenance="code"]')).not.toBeNull();
    expect(screen.getByTestId('summary-detection').querySelector('[data-provenance="source"]')).not.toBeNull();
    // The Timeline's rows carry their own icon tags; the module carries none of its own.
    expect(screen.getByTestId('summary-timeline-rows')).toBeInTheDocument();
    expect(screen.getByTestId('summary-timeline-rows').closest('[data-summary-module]')).not.toHaveAttribute('data-provenance-module');
  });

  it("shows none of the header's current values; what happened appears only as Timeline events (S6)", () => {
    // An escalated case with an owner, an assignment and a decision row: the history the
    // seeded Demo's cases carry.
    const c = {
      ...CASE,
      status: 'escalated',
      decision_by: 'system',
      history: [
        { event: 'decision', status: 'needs_human', decision_by: 'system', escalate: true, ts: '2026-11-03T08:09:00Z' },
        { event: 'assigned', assignee: 'lee', analyst: 'meera', ts: '2026-11-03T08:12:00Z' },
      ],
    } as unknown as Case;
    renderSummary(c, { policy: { enabled: true, min_confidence: 0.85, max_risk_score: 30 } });
    const summary = screen.getByTestId('case-tab-first');
    const rows = screen.getByTestId('summary-timeline-rows');
    // Everything but the Timeline's event rows.
    const outside = (summary.textContent ?? '').replace(rows.textContent ?? '', '');
    expect(outside).not.toMatch(/90%/);
    expect(outside).not.toMatch(/True[- ]positive/i);
    expect(outside).not.toMatch(/Risk 40|40\/100/);
    expect(outside).not.toMatch(/\b(Open|Escalated|Needs human|Investigating|Not classified)\b/);
    expect(outside).not.toMatch(/\blee\b/);
    expect(outside).not.toMatch(/severity/i);
    // The Timeline names what happened: the assignment as an event, and the decision in
    // the Decision module's words, never the status word "Escalated".
    expect(rows).toHaveTextContent('Assigned to lee');
    expect(rows).toHaveTextContent('Sent to an analyst by the case policy');
    expect(summary).not.toHaveTextContent(/Escalated/);
  });

  it('leads with the model reading in at most three sentences, never the code text (G17)', () => {
    renderSummary();
    const ai = screen.getByTestId('summary-ai-summary');
    expect(screen.getByTestId('summary-ai-text')).toHaveTextContent(
      /^Five failed logons then a success from a new ASN\. The pattern matches credential stuffing\. The account has no travel on file\.$/,
    );
    expect(ai).not.toHaveTextContent('Recommend a reset');
    expect(ai).not.toHaveTextContent('routing to human');
    // Clamped, with the whole reading on AI investigation; a phone-width pane allows more
    // lines, so three sentences still read whole there.
    expect(screen.getByTestId('summary-ai-text')).toHaveClass('line-clamp-[8]', '@[30rem]/hero:line-clamp-5');
    const recommended = screen.getByTestId('summary-recommended');
    expect(recommended).toHaveTextContent(`${RECOMMENDED_ACTION_LABEL}${CASE.recommended_action}`);
    expect(RECOMMENDED_ACTION_LABEL).toBe('Recommended action');
  });

  it('falls back to the summary the investigation wrote, and never to the decision text', () => {
    renderSummary(CASE, { rationale: { case_id: 'c1', reasoning: '', decision_rationale: 'CODE TEXT' } as unknown as CaseRationale });
    expect(screen.getByTestId('summary-ai-text')).toHaveTextContent('Repeated failed logons from 10.0.0.5. Then a success from a new ASN.');
    expect(screen.getByTestId('summary-ai-summary')).not.toHaveTextContent('CODE TEXT');
  });

  it('shows the recommendation once when it says what the summary says', () => {
    renderSummary({ ...CASE, recommended_action: 'Five failed logons then a success from a new ASN' } as unknown as Case, {
      rationale: { case_id: 'c1', reasoning: 'Five failed logons then a success from a new ASN.' } as unknown as CaseRationale,
    });
    expect(screen.queryByTestId('summary-recommended')).toBeNull();
  });

  it('says a case the AI has not assessed so, untagged, with its system summary', () => {
    const pending = { ...CASE, verdict: undefined, decision_by: undefined, summary: 'Candidate awaiting analysis: queued for the investigator.' } as unknown as Case;
    const { unmount } = renderSummary(pending, { rationale: null });
    const ai = screen.getByTestId('summary-ai-summary');
    expect(within(ai).getByRole('heading', { level: 3 })).toHaveTextContent(/^Summary$/);
    expect(ai.querySelector('[data-provenance]')).toBeNull();
    expect(ai).toHaveTextContent('The AI has not assessed this case yet.');
    expect(ai).toHaveTextContent('Candidate awaiting analysis');
    expect(screen.queryByTestId('summary-recommended')).toBeNull();
    // Nothing decided yet: the Decision says so.
    expect(screen.getByTestId('decision-pending')).toHaveTextContent("No decision yet. The code decides after the AI's verdict.");
    unmount();

    // On a case that ended without an assessment the words are past tense.
    renderSummary({ ...pending, status: 'closed' } as unknown as Case, { rationale: null });
    expect(screen.getByTestId('summary-ai-summary')).toHaveTextContent('The AI did not assess this case.');
  });

  it('shows no recommendation and no Next step on a case that ended', () => {
    renderSummary({ ...CASE, status: 'closed', decision_by: 'analyst' } as unknown as Case, { runbookRun: RUN, onOpenRunbook: vi.fn() });
    expect(screen.queryByTestId('summary-recommended')).toBeNull();
    expect(screen.queryByTestId('summary-next-step')).toBeNull();
  });

  it('says a queued or running AI run in the queue words, and that the reading is from the last run', () => {
    const { rerender } = renderSummary(CASE, { aiRun: run('running') });
    expect(screen.getByTestId('summary-ai-run')).toHaveTextContent(
      'AI investigation running. This summary is from the last completed run.',
    );
    rerender(
      <TooltipProvider>
        <SummaryPanel c={CASE} rationale={RATIONALE} aiRun={run('queued')} />
      </TooltipProvider>,
    );
    expect(screen.getByTestId('summary-ai-run')).toHaveTextContent(/^AI investigation waiting\./);
    // Never a live region: the header's chip announces the run.
    expect(screen.getByTestId('summary-ai-run')).not.toHaveAttribute('aria-live');
    expect(aiRunLine(run('running'), false)).toBe('AI investigation running. Its reading appears here when it completes.');
    expect(aiRunLine(run('finished'), true)).toBeNull();
    expect(aiRunLine(null, true)).toBeNull();
  });

  it('starts with the review note on a pending auto-close sample', () => {
    renderSummary(CASE, { reviewPending: true });
    const note = screen.getByTestId('summary-review-note');
    expect(note).toHaveTextContent(REVIEW_BAND_TEXT);
    expect(note).toHaveAttribute('role', 'note');
    expect(screen.getByTestId('case-tab-first').firstElementChild).toBe(note);
  });

  it('shows an investigation error as a destructive alert above the grid', () => {
    renderSummary({ ...CASE, error: 'The model timed out.' } as unknown as Case);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Investigation error');
    expect(alert).toHaveTextContent('The model timed out.');
    expect(Boolean(alert.compareDocumentPosition(screen.getByTestId('summary-grid')) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  });

  it('makes the AI summary the one headline: the only large text on the Summary (D5)', () => {
    renderSummary(CASE, { runbookRun: RUN, onOpenRunbook: vi.fn(), policy: { enabled: true, min_confidence: 0.85 } });
    const hero = screen.getByTestId('summary-ai-text');
    expect(hero).toHaveClass('text-lg', 'font-medium');
    const LARGE = /(^|\s)text-(lg|xl|2xl|3xl|md)(\s|$)/;
    const large = Array.from(screen.getByTestId('case-tab-first').querySelectorAll<HTMLElement>('[class]')).filter((el) =>
      LARGE.test(el.className),
    );
    expect(large).toEqual([hero]);
    expect(screen.getByTestId('decision-line')).not.toHaveClass('font-medium');
  });

  it('puts the recommendation beside the reading when the hero is wide, under it otherwise', () => {
    renderSummary();
    const recommended = screen.getByTestId('summary-recommended');
    expect(recommended.parentElement?.className).toContain('@[52rem]/hero:grid-cols-[minmax(0,1fr)_minmax(14rem,20rem)]');
    expect(recommended.className).toContain('@[52rem]/hero:border-l');
    expect(recommended.closest('.\\@container\\/hero')).not.toBeNull();
  });

  it('names the Next step plainly: its link is a quiet title-row link, and no constant word rides on it', () => {
    const onOpenRunbook = vi.fn();
    renderSummary(CASE, { runbookRun: RUN, onOpenRunbook });
    const next = screen.getByTestId('summary-next-step');
    // Only required steps are ever next, so "Required" said nothing.
    expect(next).not.toHaveTextContent(/Required|Optional/);
    expect(next).toHaveTextContent('Investigate · Step 2 of 2');
    const link = within(next).getByTestId('summary-open-step');
    expect(link).toHaveTextContent(/^Open step$/);
    // Alt+4 opens the Response tab, never this step: the link names no shortcut.
    expect(link).not.toHaveAttribute('aria-keyshortcuts');
    expect(link.querySelector('svg')).not.toBeNull();
    expect(within(next).queryByRole('button', { name: 'Open step' })).toBe(link);
    fireEvent.click(link);
    expect(onOpenRunbook).toHaveBeenCalledWith('s2');
  });

  it('names the Context "+N more" by what it counts and where it goes', () => {
    renderSummary(CASE, {
      triageMitre: {
        techniques: [
          { id: 'T1110', name: 'Brute Force', tactics: ['Credential Access'] },
          { id: 'T1078', name: 'Valid Accounts', tactics: ['Persistence'] },
        ],
        total: 7,
      },
    });
    const more = screen.getByTestId('summary-mitre-more');
    expect(more).toHaveTextContent(/^\+5 more$/);
    expect(more).toHaveAccessibleName('+5 more techniques in Threat context');
  });

  it('keeps the titles of modules side by side on one line: an untagged module keeps the tag box', () => {
    renderSummary(CASE, { triageMitre: { techniques: [{ id: 'T1110', name: 'Brute Force', tactics: [] }], total: 1 } });
    const context = screen.getByTestId('summary-context');
    expect(context.querySelector('[data-provenance]:not([role="img"])')).toBeNull();
    const strut = context.querySelector('[data-summary-tag-strut]');
    expect(strut).not.toBeNull();
    expect(strut).toHaveAttribute('aria-hidden');
    // The tagged modules carry the tag, not the strut.
    expect(screen.getByTestId('summary-decision').querySelector('[data-summary-tag-strut]')).toBeNull();
  });

  it('links each module to the tab or section that holds the whole of it', () => {
    const onOpenTab = vi.fn();
    const onOpenSection = vi.fn();
    renderSummary(
      { ...CASE, related_case_ids: ['c2', 'c3', 'c1'] } as unknown as Case,
      { onOpenTab, onOpenSection, triageMitre: { techniques: [{ id: 'T1110', name: 'Brute Force', tactics: ['Credential Access'] }], total: 1 } },
    );
    fireEvent.click(screen.getByTestId('summary-link-investigation'));
    fireEvent.click(screen.getByTestId('summary-link-evidence'));
    fireEvent.click(screen.getByTestId('summary-link-activity'));
    expect(onOpenTab.mock.calls.map(([tab]) => tab)).toEqual(['investigation', 'evidence', 'collab']);
    fireEvent.click(screen.getByTestId('summary-entity-link'));
    fireEvent.click(screen.getByTestId('summary-link-threat'));
    fireEvent.click(within(screen.getByTestId('summary-related')).getByRole('button'));
    expect(onOpenSection.mock.calls).toEqual([
      ['evidence', 'entities'],
      ['evidence', 'threat-context'],
      ['evidence', 'related-cases'],
    ]);
    // The case itself is never its own related case.
    expect(screen.getByTestId('summary-related')).toHaveTextContent('2 related cases');
    expect(screen.getByTestId('summary-link-investigation')).toHaveAttribute('aria-keyshortcuts', 'Alt+3');
    expect(screen.getByTestId('summary-link-evidence')).toHaveAttribute('aria-keyshortcuts', 'Alt+2');
    expect(screen.getByTestId('summary-link-activity')).toHaveAttribute('aria-keyshortcuts', 'Alt+5');
  });

  it('renders hostile values as text, never markup (#9)', () => {
    const hostile = '<img src=x onerror="alert(1)">';
    const { container } = renderSummary(
      {
        ...CASE,
        summary: hostile,
        recommended_action: `Do ${hostile}`,
        entity: { type: 'user', value: hostile },
        trigger_reason: { sentence: `Trigger ${hostile}` },
        rule_ids: [hostile],
        error: hostile,
        history: [{ event: 'analyst_action', action: 'acknowledge', analyst: hostile, ts: '2026-11-03T08:10:00Z' }],
      } as unknown as Case,
      { rationale: { case_id: 'c1', reasoning: `Reading ${hostile}` } as unknown as CaseRationale },
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByTestId('summary-ai-text')).toHaveTextContent(`Reading ${hostile}`);
    expect(screen.getByTestId('summary-trigger')).toHaveTextContent(`Trigger ${hostile}`);
    expect(screen.getByTestId('summary-entity')).toHaveTextContent(hostile);
    expect(screen.getByTestId('summary-timeline-rows')).toHaveTextContent(hostile);
  });

  it('labels every module in sentence case, without tracked capitals or cards', () => {
    const { container } = renderSummary();
    expect(container.querySelectorAll('.uppercase, .tracking-tight, .tracking-wide')).toHaveLength(0);
    expect(container.querySelector('.rounded-xl.border')).toBeNull();
  });

  it('has no automated accessibility violations, in the light and the dark theme', async () => {
    for (const theme of ['light', 'dark']) {
      document.documentElement.setAttribute('data-theme', theme);
      const { container, unmount } = renderSummary(
        { ...CASE, related_case_ids: ['c2'] } as unknown as Case,
        {
          runbookRun: RUN,
          onOpenRunbook: vi.fn(),
          reviewPending: true,
          onOpenDecisionRecord: vi.fn(),
          onOpenBuildStory: vi.fn(),
          triageMitre: { techniques: [{ id: 'T1110', name: 'Brute Force', tactics: ['Credential Access'] }], total: 3 },
          aiRun: run('running'),
        },
      );
      expect(await axe(container)).toHaveNoViolations();
      unmount();
    }
    document.documentElement.removeAttribute('data-theme');
  });
});

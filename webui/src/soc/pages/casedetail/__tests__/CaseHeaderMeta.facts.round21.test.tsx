/**
 * Round 21 (UIG1, SPEC 4.4.4): the case header's meta strip draws its facts as glyphs and
 * words, never chips: the severity word, the outcome's actor glyph and words, the risk figure
 * with its band word and the AI verdict's words. Every container-query class, shrink weight
 * and data attribute of the strip stays (UIG1-D13), which the priority and give-way suites pin.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), caseAssign: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));

import type { Case } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';
import { caseOutcome } from '@/soc/components/outcome';

import { CaseHeaderMeta, META_OUTCOME } from '../CaseHeaderMeta';

function renderMeta(over: Partial<Case> = {}) {
  const c = {
    case_id: 'case-facts',
    case_number: 'CASE-000046',
    status: 'needs_human',
    severity_band: 'critical',
    verdict: 'TRUE_POSITIVE',
    confidence: 0.86,
    risk_score: 21,
    assignee: 'analyst.one',
    ...over,
  } as unknown as Case;
  return render(
    <TooltipProvider>
      <CaseHeaderMeta
        c={c}
        outcome={caseOutcome(c)}
        users={[]}
        canAssign={false}
        slaPolicy={null}
        onCaseChange={vi.fn()}
        ownerOpen={false}
        onOwnerOpenChange={vi.fn()}
      />
    </TooltipProvider>,
  );
}

const CHIP = ['border', 'rounded-sm', 'px-1.5'];

function expectNoChip(el: Element) {
  for (const cls of CHIP) expect(el).not.toHaveClass(cls);
}

describe('the meta strip draws its facts as words (UIG1)', () => {
  it('reads the severity as a word with the strip glyph, at both pane widths', () => {
    renderMeta();
    const item = document.querySelector('[data-meta-item="severity"]') as HTMLElement;
    const words = item.querySelectorAll('[data-severity="critical"]');
    expect(words).toHaveLength(2);
    const [wide, narrow] = Array.from(words);
    expect(wide).toHaveTextContent('Critical severity');
    expect(wide).toHaveClass('hidden', '@[36rem]/case:inline-flex', '[&_svg]:size-3.5');
    expect(narrow).toHaveTextContent(/^Critical$/);
    expect(narrow.parentElement).toHaveClass('@[36rem]/case:hidden');
    expect(narrow.parentElement).toHaveTextContent('Critical severity');
    for (const w of words) expectNoChip(w);
  });

  it('reads the risk as "Risk 21 Low", the band word in its colour, inside the same item', () => {
    renderMeta();
    const risk = screen.getByTestId('case-detail-risk');
    expect(risk).toHaveTextContent(/^Risk 21 Low$/);
    expect(risk).toHaveAttribute('data-risk-band', 'low');
    expectNoChip(risk);
    expect(within(risk).getByText('21')).toHaveClass('text-foreground', 'font-medium');
    expect(within(risk).getByText('Low')).toHaveClass('text-low-text');
    expect(risk.closest('[data-meta-item="risk"]')).toHaveClass('hidden', '@[30rem]/case:inline-flex');
  });

  it('names a Critical-band risk by the one rounding rule', () => {
    renderMeta({ risk_score: 99.6 } as Partial<Case>);
    const risk = screen.getByTestId('case-detail-risk');
    expect(risk).toHaveTextContent(/^Risk 100 Critical$/);
    expect(within(risk).getByText('Critical')).toHaveClass('text-critical-text');
  });

  it('hides the band word below a 44rem pane and keeps the figure (UIG1-D13 fallback)', () => {
    // Measured on the fixture at a risk of 100: "Risk 100 Critical" cut the status words at a
    // 30rem pane, where the chip it replaced did not, so the band word gives way first.
    renderMeta({ risk_score: 100 } as Partial<Case>);
    const risk = screen.getByTestId('case-detail-risk');
    expect(within(risk).getByText('Critical')).toHaveClass('hidden', '@[44rem]/case:inline');
    expect(within(risk).getByText('100')).not.toHaveClass('hidden');
    expect(within(risk).getByText('Risk')).not.toHaveClass('hidden');
  });

  it('reads the AI verdict as the AI glyph and words, no chip', () => {
    renderMeta();
    const verdict = screen.getByTestId('case-ai-verdict');
    expect(verdict).toHaveAttribute('data-verdict-state', 'current');
    expectNoChip(verdict);
    expect(verdict).toHaveTextContent('True positive');
    expect(verdict).toHaveTextContent('86%');
    expect(within(verdict).getByText('True positive')).toHaveClass('text-foreground');
  });

  const CLASSIFIED = {
    status: 'closed',
    decision_by: 'analyst',
    disposition: 'true_positive',
    history: [
      {
        event: 'analyst_action',
        action: 'set_disposition',
        classified_disposition: 'true_positive',
        analyst: 'asha',
        ts: '2026-11-20T10:00:00Z',
      },
    ],
  } as unknown as Partial<Case>;
  const AUTO_CLOSED = { status: 'closed', decision_by: 'agent', verdict: 'FALSE_POSITIVE' } as Partial<Case>;
  const UNRECORDED = { status: 'closed', decision_by: 'analyst', disposition: 'false_positive' } as Partial<Case>;

  it("draws an ended case's outcome as its actor glyph and words", () => {
    renderMeta(CLASSIFIED);
    const item = document.querySelector('[data-meta-item="outcome"]') as HTMLElement;
    const outcome = within(item).getByTestId('case-outcome');
    expectNoChip(outcome);
    expect(outcome).toHaveClass(...META_OUTCOME.word.split(' '));
    expect(outcome).toHaveTextContent('True positive');
    expect(outcome.querySelector('[data-outcome-glyph="analyst"]')).not.toBeNull();
    expect(META_OUTCOME).not.toHaveProperty('badge');
    expect(META_OUTCOME).not.toHaveProperty('wrapped');
  });

  it('draws the phone word in the outcome colour with its actor glyph, no border (UIG1-D3)', () => {
    const cases: Array<[Partial<Case>, string, string]> = [
      [CLASSIFIED, 'TP', 'analyst'],
      [AUTO_CLOSED, 'Auto-closed', 'agent_auto'],
      // "Not recorded" draws the question glyph, as the Cases cell does (it drew the person).
      [UNRECORDED, 'Not recorded', 'analyst_unrecorded'],
    ];
    for (const [record, word, glyph] of cases) {
      const { unmount } = renderMeta(record);
      const short = screen.getByTestId('case-outcome-short');
      expect(short).toHaveTextContent(word);
      expectNoChip(short);
      expect(short).not.toHaveClass('text-foreground');
      expect(short.querySelector(`[data-outcome-glyph="${glyph}"]`)).not.toBeNull();
      unmount();
    }
    renderMeta(AUTO_CLOSED);
    expect(screen.getByTestId('case-outcome-short')).toHaveClass('text-info-text');
  });
});

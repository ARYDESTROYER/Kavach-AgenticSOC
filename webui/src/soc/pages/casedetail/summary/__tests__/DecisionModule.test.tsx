/**
 * DecisionModule: the Summary's Decision (Round 17; ported from the Round 16 Decision lane).
 *
 * What settled the case, from the code or a person, never the model (#3): the decision
 * line (a person's own decision on a person's close), what the code did before it, and the
 * auto-close reading in ONE explain trigger, the authority sentence ONCE, and
 * "View record" (with the automation count), which opens the Decision record beside the
 * case. The Policy inputs and Automation applied disclosures moved into that sheet.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render as testingRender, screen } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import type { ComponentProps, ReactElement } from 'react';
import { TooltipProvider } from '@/ui/tooltip';

import type { Case, CaseRationale } from '@/lib/types';

import { DecisionModule, viewRecordLabel } from '../DecisionModule';

expect.extend(toHaveNoViolations);

function render(ui: ReactElement) {
  return testingRender(<TooltipProvider>{ui}</TooltipProvider>);
}

const CASE = {
  case_id: 'c1',
  verdict: 'true_positive',
  status: 'escalated',
  decision_by: 'agent',
  risk_score: 72,
} as unknown as Case;

function renderModule(over: Partial<ComponentProps<typeof DecisionModule>> = {}) {
  return render(
    <DecisionModule
      c={CASE}
      rationale={{ case_id: 'c1', decision_rationale: 'Escalated for a person to review.' } as unknown as CaseRationale}
      onOpenRecord={vi.fn()}
      {...over}
    />,
  );
}

const body = () => screen.getByTestId('summary-decision-body');

describe('DecisionModule', () => {
  it('writes the decision record as a sentence, and never shows other text as it is (XFCM, FXA1)', () => {
    const record =
      'verdict=TRUE_POSITIVE status=escalated decision_by=system risk=7.41 cost=0.02 confidence=0.9 auto_close_gate=class_disabled';
    const { unmount } = renderModule({ rationale: { decision_rationale: record } as unknown as CaseRationale });
    const line = screen.getByTestId('decision-line');
    // One phrasing for a routing to a person, whichever record the module reads (Round 17).
    expect(line).toHaveTextContent(/^Sent to an analyst by the case policy\. Auto-close is off for this verdict\.$/);
    expect(line).not.toHaveClass('font-mono');
    // Body size and weight: the AI summary is the Summary's only large text (D5).
    expect(line).toHaveClass('text-base');
    expect(line).not.toHaveClass('font-medium');
    for (const token of ['verdict=', 'risk=', 'cost=', 'confidence=', 'auto_close_gate=']) {
      expect(body().textContent).not.toContain(token);
    }
    unmount();
    // Text that is neither the record nor an engine template reads as the neutral line.
    renderModule();
    expect(screen.getByTestId('decision-line')).toHaveTextContent(
      /^The server-side case policy recorded the outcome shown for this case\.$/,
    );
  });

  it('words the rationale decide() wrote, never the raw engine string (FXA1)', () => {
    const auto = 'FALSE_POSITIVE auto-closed: confidence 0.87 >= 0.85 and risk 13.6 <= 30.0; objection window 1440m.';
    renderModule({
      c: { ...CASE, verdict: 'FALSE_POSITIVE', status: 'closed', decision_by: 'agent', confidence: 0.87, risk_score: 13.6 } as Case,
      rationale: { decision_rationale: auto } as unknown as CaseRationale,
      policy: { enabled: true, min_confidence: 0.85, max_risk_score: 30 },
    });
    expect(screen.getByTestId('decision-line')).toHaveTextContent(/^Closed automatically by the case policy\.$/);
    expect(screen.getByTestId('decision-auto-close')).toHaveTextContent(/^Eligible for auto-close/);
    for (const raw of ['FALSE_POSITIVE', '>=', '<=', '1440m', 'auto-closed:']) expect(body().textContent).not.toContain(raw);
    // The record word for word is the Decision record's, never the module's.
    expect(screen.queryByText(auto)).toBeNull();
  });

  it('says the authority sentence once, with the auto-close reading against the verdict entry (B27)', () => {
    renderModule({
      c: { ...CASE, verdict: 'false_positive', status: 'needs_human', decision_by: 'system', confidence: 0.6 } as Case,
      policy: { enabled: true, min_confidence: 0.85, max_risk_score: 30 },
    });
    expect(screen.getByTestId('decision-authority')).toHaveTextContent('Made by code against the auto-close policy, never by the model.');
    expect(screen.getAllByText(/never by the model/i)).toHaveLength(1);
    expect(screen.getByTestId('decision-auto-close')).toHaveTextContent('Below the 0.85 auto-close confidence bar');
  });

  it('puts the decision line and the auto-close reading in one explain trigger (critique 8)', () => {
    renderModule({
      c: { ...CASE, verdict: 'false_positive', status: 'needs_human', decision_by: 'system', confidence: 0.6 } as Case,
      policy: { enabled: true, min_confidence: 0.85, max_risk_score: 30 },
    });
    const trigger = screen.getByTestId('decision-line').closest('[data-explain-trigger]');
    expect(trigger).not.toBeNull();
    expect(screen.getByTestId('decision-auto-close').closest('[data-explain-trigger]')).toBe(trigger);
    expect(screen.getByTestId('decision-authority').closest('[data-explain-trigger]')).toBeNull();
  });

  it('never says the AI closed a case under a Code tag (Round 17 review, #3)', () => {
    const { container } = renderModule({
      c: { ...CASE, verdict: 'FALSE_POSITIVE', status: 'closed', decision_by: 'agent', confidence: 0.97, risk_score: 8 } as Case,
      rationale: {
        decision_rationale:
          'verdict=FALSE_POSITIVE status=closed decision_by=agent risk=8.0 cost=0.01 confidence=0.97 auto_close_gate=cleared',
      } as unknown as CaseRationale,
      policy: { enabled: true, min_confidence: 0.85, max_risk_score: 30 },
    });
    expect(container.querySelector('[data-provenance="code"]')).not.toBeNull();
    expect(screen.getByTestId('decision-line')).toHaveTextContent(/^Closed automatically by the case policy\.$/);
    expect(body().textContent).not.toMatch(/by the AI|AI agent/);
  });

  it("leads a person's close with the person's decision, the code's routing muted under it (Round 17 review)", () => {
    const { container } = renderModule({
      rationale: { decision_rationale: 'No confident close decision; routing to human (fail-safe).' } as unknown as CaseRationale,
      c: {
        ...CASE,
        verdict: 'NEEDS_HUMAN',
        confidence: 0.75,
        status: 'closed',
        decision_by: 'analyst',
        disposition: 'false_positive',
        history: [
          { event: 'analyst_action', action: 'close', analyst: 'aryan', ts: '2026-10-09T10:00:00Z', classified_disposition: 'false_positive' },
        ],
      } as unknown as Case,
    });
    expect(body()).toHaveAttribute('data-decided-by', 'analyst');
    expect(container.querySelector('[data-provenance="analyst"]')).not.toBeNull();
    expect(container.querySelector('[data-provenance="code"]')).toBeNull();
    // Who closed it, never the disposition (the header's outcome has it).
    expect(screen.getByTestId('decision-line')).toHaveTextContent(/^Closed by aryan\.$/);
    expect(body()).not.toHaveTextContent('Closed as false positive');
    expect(body()).not.toHaveTextContent(/false positive/i);
    const secondary = screen.getByTestId('decision-secondary');
    expect(secondary).toHaveTextContent(/^Before that: Sent to an analyst by the case policy\. This verdict never closes automatically\.$/);
    expect(secondary).toHaveClass('text-muted-foreground');
    expect(screen.getByTestId('decision-authority')).toHaveTextContent(/^A person closed this case, not the case policy\.$/);
    expect(screen.queryByTestId('decision-auto-close')).toBeNull();
  });

  it("names the person on a resolve with no policy record, and nothing before it (XFCM)", () => {
    renderModule({
      c: {
        ...CASE,
        status: 'resolved',
        decision_by: 'analyst',
        history: [{ event: 'analyst_action', action: 'resolve', analyst: 'aryan', ts: '2026-10-09T10:00:00Z' }],
      } as unknown as Case,
      rationale: null,
    });
    expect(screen.getByTestId('decision-line')).toHaveTextContent(/^Resolved by aryan\.$/);
    expect(screen.queryByTestId('decision-secondary')).toBeNull();
    expect(screen.getByTestId('decision-authority')).toHaveTextContent('A person resolved this case, not the case policy.');
  });

  it('opens the Decision record from "View record", naming the automation applied, and hands over the opener', () => {
    const onOpenRecord = vi.fn();
    renderModule({
      c: { ...CASE, automation_actions: [{ action: 'tag', detail: 'tag=vpn', rule_id: 'r1' }] } as unknown as Case,
      onOpenRecord,
    });
    const link = screen.getByTestId('summary-view-record');
    expect(link).toHaveTextContent(/^View record · 1 automation$/);
    expect(link).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(link);
    expect(onOpenRecord).toHaveBeenCalledWith(link);
    // The disclosures of the Round 16 lane are gone: the sheet holds them.
    expect(screen.queryByRole('button', { name: /Policy inputs/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Automation applied/ })).toBeNull();
    expect(viewRecordLabel(0)).toBe('View record');
    expect(viewRecordLabel(2)).toBe('View record · 2 automations');
  });

  it('says a case nobody decided yet is waiting for the code, with nothing to open', () => {
    renderModule({ c: { case_id: 'c2', status: 'new' } as unknown as Case, rationale: null });
    expect(screen.getByTestId('decision-pending')).toHaveTextContent("No decision yet. The code decides after the AI's verdict.");
    expect(body()).toHaveAttribute('data-state', 'no-data');
    expect(screen.queryByTestId('summary-view-record')).toBeNull();
    expect(screen.queryByTestId('decision-authority')).toBeNull();
  });

  it('titles an operator rule close "Analyst policy", tagged as the code', () => {
    const { container } = renderModule({
      c: { case_id: 'c3', status: 'closed', decision_by: 'analyst_policy', disposition: 'benign' } as unknown as Case,
      rationale: null,
    });
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Analyst policy');
    expect(container.querySelector('[data-provenance="code"]')).not.toBeNull();
    expect(screen.getByTestId('decision-authority')).toHaveTextContent('Closed by an operator rule that declared this detection benign.');
  });

  it('keeps its foot right under the decision, with no stretch gap (Round 17 review)', () => {
    renderModule({ policy: { enabled: false } });
    const foot = screen.getByTestId('decision-authority').parentElement as HTMLElement;
    expect(foot.className).not.toMatch(/\bmt-auto\b/);
    expect(body().className).not.toMatch(/\bflex-1\b/);
  });

  it('has no axe violations', async () => {
    const { container } = renderModule({ policy: { enabled: false } });
    expect(await axe(container)).toHaveNoViolations();
  });
});

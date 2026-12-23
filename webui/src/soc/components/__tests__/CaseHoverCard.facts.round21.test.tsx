/**
 * Round 21 (UIG1, SPEC 4.4.2 and 11.1): the hover card's facts row is glyph and words. An
 * automatic close reads its outcome words with the AI verdict labelled, a person's close
 * without a classification reads "Outcome not recorded", and the risk and the confidence show
 * only when they are numbers. The Radix primitive is mocked as in the provenance test.
 */
import * as React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@radix-ui/react-hover-card', () => {
  const Content = React.forwardRef<HTMLDivElement, Record<string, unknown>>((props, ref) =>
    React.createElement('div', { ref }, props.children as React.ReactNode),
  );
  Content.displayName = 'HoverCardContent';
  // CaseHoverCard holds a ref on its trigger (it closes the card when the trigger is
  // activated), so the stand-in must accept one like the real Radix Trigger does.
  const Trigger = React.forwardRef<HTMLElement, { children?: React.ReactNode }>(({ children }, _ref) =>
    React.createElement(React.Fragment, null, children),
  );
  Trigger.displayName = 'HoverCardTrigger';
  return {
    Root: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    Trigger,
    Portal: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    Content,
  };
});

import { CaseHoverCard } from '../CaseHoverCard';
import type { Case } from '@/lib/types';

function mk(overrides: Partial<Case> & Record<string, unknown>): Case {
  return { case_id: 'c1', status: 'open', title: 'A case', ...overrides } as unknown as Case;
}

const card = (c: Case) =>
  render(
    <CaseHoverCard case={c}>
      <span>trigger</span>
    </CaseHoverCard>,
  );

describe('CaseHoverCard facts (Round 21, UIG1)', () => {
  it('an automatic close reads its outcome words and labels the AI verdict', () => {
    card(mk({ status: 'closed', decision_by: 'agent', verdict: 'FALSE_POSITIVE', confidence: 0.93, risk_score: 12 }));
    const outcome = screen.getByTestId('case-outcome');
    expect(outcome).toHaveTextContent('Auto-closed as false positive');
    expect(outcome.querySelector('svg')).toHaveClass('lucide-bot');
    const verdict = screen.getByTestId('case-ai-verdict');
    // The confidence rides with the verdict it qualifies, as in the case header, so it never
    // wraps onto a line of its own after the risk (the review's X2).
    expect(verdict).toHaveTextContent(/^AI verdictFalse positive93%$/);
    expect(document.querySelector('[data-confidence]')).toBeNull();
    const facts = screen.getByTestId('case-hover-facts');
    expect(facts).toHaveClass('gap-x-3');
    for (const el of facts.querySelectorAll('[data-testid="case-outcome"], [data-testid="case-ai-verdict"], [data-risk-band], [data-confidence]')) {
      expect(el.className).not.toMatch(/(^|\s)(bg-|border|rounded|px-)/);
    }
  });

  it("a person's close without a classification reads Outcome not recorded", () => {
    card(mk({ status: 'closed', decision_by: 'analyst', verdict: 'NEEDS_HUMAN' }));
    expect(screen.getByTestId('case-outcome')).toHaveTextContent('Outcome not recorded');
    expect(screen.getByTestId('case-outcome').querySelector('svg')).toHaveClass('lucide-circle-help');
  });

  it('an open case shows no outcome, and its AI verdict without the label', () => {
    card(mk({ status: 'escalated', decision_by: 'system', verdict: 'NEEDS_HUMAN' }));
    expect(screen.queryByTestId('case-outcome')).toBeNull();
    expect(screen.getByTestId('case-ai-verdict')).toHaveTextContent(/^Needs human review/);
  });

  it('risk and confidence show only when they are numbers', () => {
    const first = card(mk({ status: 'escalated', verdict: 'NEEDS_HUMAN', risk_score: 21, confidence: 0.55 }));
    expect(document.querySelector('[data-risk-band]')).toHaveTextContent('Risk 21 Low');
    expect(screen.getByTestId('case-ai-verdict')).toHaveTextContent(/^Needs human review55%$/);
    expect(document.querySelector('[data-confidence]')).toBeNull();
    first.unmount();
    const second = card(mk({ status: 'escalated', verdict: 'NEEDS_HUMAN' }));
    expect(document.querySelector('[data-risk-band]')).toBeNull();
    expect(screen.getByTestId('case-ai-verdict')).toHaveTextContent(/^Needs human review$/);
    second.unmount();
    // With no verdict to qualify, a confidence is its own figure.
    card(mk({ status: 'escalated', confidence: 0.4 }));
    expect(screen.queryByTestId('case-ai-verdict')).toBeNull();
    expect(document.querySelector('[data-confidence]')).toHaveTextContent('40% confidence');
  });

  it('the severity is the severity word beside its provenance tag', () => {
    card(mk({ severity_band: 'critical', severity_source: 'source_asserted' }));
    const word = document.querySelector('[data-severity="critical"]');
    expect(word).toHaveTextContent('Critical');
    expect(word?.className).not.toMatch(/(^|\s)(bg-|border)/);
    expect(document.querySelector('[data-provenance="source"]')).not.toBeNull();
  });
});

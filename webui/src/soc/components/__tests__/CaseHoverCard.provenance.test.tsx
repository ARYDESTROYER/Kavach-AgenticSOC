/**
 * CaseHoverCard — provenance + auto-closed adoption (Round-7 #12, W2.d).
 *
 * The hover preview must tell the SAME provenance story as the Cases list / CaseDetail:
 *   - a SEVERITY chip carries a per-case ProvenanceTag (SIEM-asserted vs code-derived),
 *   - an automatic close reads its outcome words ("Auto-closed as false positive") only when
 *     the AI auto-closed it (Round 21, UIG1: words in place of the "Auto-closed by AI" chip).
 *
 * Radix HoverCard portals its content and only mounts it when OPEN, so we mock the
 * primitive to render the content unconditionally (same approach as
 * `ui-glitch-fixes.test.tsx`). This file is intentionally separate from
 * `CaseHoverCard.test.tsx`, which exercises the REAL Radix `asChild` trigger
 * focusability and must not be mocked.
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

function mk(overrides: Partial<Case>): Case {
  return { case_id: 'c1', status: 'open', title: 'A case', ...overrides } as unknown as Case;
}

describe('CaseHoverCard provenance + auto-closed (#12)', () => {
  it('shows a SIEM ProvenanceTag beside the severity chip when the source graded severity', () => {
    render(
      <CaseHoverCard case={mk({ severity_band: 'high', severity_source: 'source_asserted', risk_score: 60 })}>
        <span>trigger</span>
      </CaseHoverCard>,
    );
    // The severity word renders its band label (Round 21: the risk figure beside it says
    // "Risk 60 High" too, so the severity is found by its own attribute)...
    expect(document.querySelector('[data-severity="high"]')).toHaveTextContent('High');
    // ...and its provenance flips to `source` (SIEM-asserted).
    const tag = document.querySelector('[data-provenance="source"]');
    expect(tag).not.toBeNull();
    expect(tag).toHaveAttribute('aria-label', expect.stringMatching(/SIEM-asserted/i));
  });

  it('falls back to a code (derived) ProvenanceTag when severity is derived from risk', () => {
    render(
      <CaseHoverCard case={mk({ risk_score: 30 })}>
        <span>trigger</span>
      </CaseHoverCard>,
    );
    // No explicit severity_band/severity_source → derived from risk_score → `code`.
    expect(document.querySelector('[data-provenance="code"]')).not.toBeNull();
    expect(document.querySelector('[data-provenance="source"]')).toBeNull();
  });

  it('reads the automatic close as its outcome words only when the AI auto-closed the case', () => {
    render(
      <CaseHoverCard case={mk({ status: 'closed', decision_by: 'agent' })}>
        <span>trigger</span>
      </CaseHoverCard>,
    );
    const outcome = screen.getByTestId('case-outcome');
    expect(outcome).toHaveAttribute('data-outcome-source', 'agent_auto');
    expect(outcome).toHaveTextContent(/^Auto-closed/);
    expect(screen.queryByText('Auto-closed by AI')).toBeNull();
  });

  it('shows no automatic close for an analyst-closed or open case', () => {
    const { rerender } = render(
      <CaseHoverCard case={mk({ status: 'closed', decision_by: 'analyst' })}>
        <span>trigger</span>
      </CaseHoverCard>,
    );
    expect(screen.queryByText(/^Auto-closed/)).toBeNull();

    rerender(
      <CaseHoverCard case={mk({ status: 'open', decision_by: 'agent' })}>
        <span>trigger</span>
      </CaseHoverCard>,
    );
    expect(screen.queryByText(/^Auto-closed/)).toBeNull();
    expect(screen.queryByTestId('case-outcome')).toBeNull();
  });
});

describe('CaseHoverCard outcome (Round 12, D15)', () => {
  it('a NEEDS_HUMAN case closed as false positive previews the analyst outcome, AI verdict secondary', () => {
    render(
      <CaseHoverCard
        case={mk({
          status: 'closed',
          verdict: 'NEEDS_HUMAN',
          confidence: 0.75,
          decision_by: 'analyst',
          disposition: 'false_positive',
          history: [
            { event: 'analyst_action', action: 'close', analyst: 'aryan', classified_disposition: 'false_positive' },
          ],
        } as unknown as Partial<Case>)}
      >
        <span>trigger</span>
      </CaseHoverCard>,
    );
    expect(screen.getByTestId('case-hover-outcome')).toHaveTextContent('Closed as false positive');
    expect(screen.getByTestId('case-outcome')).toHaveAttribute('data-outcome-source', 'analyst');
    expect(document.querySelector('[data-provenance="analyst"]')).not.toBeNull();
    expect(screen.getByTestId('case-ai-verdict')).toHaveTextContent(/needs human review/i);
    expect(screen.queryByText(/^Undetermined$/)).toBeNull();
  });
});

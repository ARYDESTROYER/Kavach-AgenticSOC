/**
 * A case hover card with a guided tour step shown (Round 21 TOUR SPEC 10, 12.3): the step is a
 * non-modal dialog marked `data-tour-step`, never `data-state="open"`, so the card's modal rule
 * (it refuses to open over a modal dialog, CM-9) does not hold it back.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { CaseHoverCard } from '../CaseHoverCard';
import type { Case } from '@/lib/types';

const CASE = { case_id: 'c1', status: 'open', title: 'Preview title' } as unknown as Case;

afterEach(() => {
  document.body.innerHTML = '';
});

describe('CaseHoverCard with a tour step shown', () => {
  it('opens on focus while a step shows', async () => {
    const step = document.createElement('div');
    step.setAttribute('role', 'dialog');
    step.setAttribute('data-tour-step', '');
    step.textContent = 'Triage a case \u00b7 Step 2 of 6';
    document.body.appendChild(step);
    render(
      <CaseHoverCard case={CASE} openDelay={0} closeDelay={0}>
        <button type="button" data-testid="trg">
          Case c1
        </button>
      </CaseHoverCard>,
    );
    fireEvent.focus(screen.getByTestId('trg'));
    expect(await screen.findByText('Preview title')).toBeInTheDocument();
  });
});

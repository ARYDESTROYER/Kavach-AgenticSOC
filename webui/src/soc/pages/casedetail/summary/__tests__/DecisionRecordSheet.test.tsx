/**
 * The Summary's two sheets (Round 17, spec §4.5 and critique 3): the Decision record and
 * "How this case was built". Both are non-blocking (a click on the case beside them never
 * closes them), open on their title, and give focus back to the control that opened them,
 * explicitly, because they open from state (Radix has no trigger to return to).
 */
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { TooltipProvider } from '@/ui/tooltip';

import type { Case, CaseRationale } from '@/lib/types';
import type { TimelineResponse, TimelineStagesResponse } from '@/soc/pages/CaseDetail.api';

import { BuildStorySheet } from '../BuildStorySheet';
import { DECISION_RECORD_DESCRIPTION, DecisionRecordSheet } from '../DecisionRecordSheet';

expect.extend(toHaveNoViolations);

const RECORD =
  'verdict=TRUE_POSITIVE status=escalated decision_by=system risk=7.41 cost=0.02 confidence=0.9 auto_close_gate=class_disabled';

const CASE = {
  case_id: 'c1',
  verdict: 'TRUE_POSITIVE',
  status: 'escalated',
  decision_by: 'system',
  confidence: 0.9,
  risk_score: 20,
  automation_actions: [{ action: 'tag', detail: 'tag=vpn', rule_id: 'r1', at: '2026-10-28T13:00:00Z' }],
} as unknown as Case;

const TIMELINE: TimelineResponse = { case_id: 'c1', total: 0, totals: { cost: 0, tokens: 0 }, spans: [] };

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  errorSpy = vi.spyOn(console, 'error');
});
afterEach(() => {
  expect(errorSpy).not.toHaveBeenCalled();
  errorSpy.mockRestore();
});

function RecordHost({ caseData = CASE }: { caseData?: Case }) {
  const [open, setOpen] = React.useState(false);
  const opener = React.useRef<HTMLElement | null>(null);
  return (
    <TooltipProvider>
      <button
        type="button"
        onClick={(event) => {
          opener.current = event.currentTarget;
          setOpen(true);
        }}
      >
        View record
      </button>
      <p>The case the analyst reads</p>
      <DecisionRecordSheet
        open={open}
        onOpenChange={setOpen}
        caseData={caseData}
        rationale={{ case_id: 'c1', decision_rationale: RECORD } as unknown as CaseRationale}
        timeline={TIMELINE}
        returnFocusRef={opener}
      />
    </TooltipProvider>
  );
}

describe('DecisionRecordSheet', () => {
  it('opens non-modal on its title with the policy inputs word for word and the automation applied', async () => {
    render(<RecordHost />);
    fireEvent.click(screen.getByRole('button', { name: 'View record' }));
    const sheet = await screen.findByRole('dialog', { name: 'Decision record' });
    expect(within(sheet).getByText(DECISION_RECORD_DESCRIPTION)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Decision record' })).toHaveFocus());
    expect(within(sheet).getByRole('heading', { level: 3, name: 'Policy inputs' })).toBeInTheDocument();
    // The decision card keeps the record word for word.
    expect(within(sheet).getByText(RECORD)).toBeInTheDocument();
    expect(within(sheet).getByRole('heading', { level: 3, name: 'Automation applied' })).toBeInTheDocument();
    expect(within(sheet).getByTestId('automation-applied')).toHaveTextContent('Tagged');

    // Non-modal: the case beside it stays readable and a click on it never closes it.
    const outside = screen.getByText('The case the analyst reads');
    fireEvent.pointerDown(outside);
    fireEvent.mouseDown(outside);
    fireEvent.focus(outside);
    expect(screen.getByRole('dialog', { name: 'Decision record' })).toBeInTheDocument();
  });

  it('leaves the automation section out when none ran', async () => {
    render(<RecordHost caseData={{ ...CASE, automation_actions: [] } as unknown as Case} />);
    fireEvent.click(screen.getByRole('button', { name: 'View record' }));
    const sheet = await screen.findByRole('dialog', { name: 'Decision record' });
    expect(within(sheet).queryByRole('heading', { name: 'Automation applied' })).toBeNull();
  });

  it('gives focus back to "View record" on Escape', async () => {
    render(<RecordHost />);
    const opener = screen.getByRole('button', { name: 'View record' });
    fireEvent.click(opener);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Decision record' })).toHaveFocus());
    fireEvent.keyDown(screen.getByRole('heading', { name: 'Decision record' }), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Decision record' })).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('is a case-owned sheet: it carries the attribute the case uses to keep it beside itself', async () => {
    render(<RecordHost />);
    fireEvent.click(screen.getByRole('button', { name: 'View record' }));
    const sheet = await screen.findByRole('dialog', { name: 'Decision record' });
    expect(sheet).toHaveAttribute('data-case-sheet');
  });

  it('lets the case decide where focus goes when something else closes it', async () => {
    const onCloseFocus = vi.fn((event: Event) => event.preventDefault());
    function Host() {
      const [open, setOpen] = React.useState(true);
      return (
        <TooltipProvider>
          <button type="button" onClick={() => setOpen(false)}>
            Elsewhere
          </button>
          <DecisionRecordSheet
            open={open}
            onOpenChange={setOpen}
            caseData={CASE}
            rationale={null}
            timeline={TIMELINE}
            onCloseFocus={onCloseFocus}
          />
        </TooltipProvider>
      );
    }
    render(<Host />);
    await screen.findByRole('dialog', { name: 'Decision record' });
    fireEvent.click(screen.getByRole('button', { name: 'Elsewhere' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Decision record' })).toBeNull());
    await waitFor(() => expect(onCloseFocus).toHaveBeenCalledTimes(1));
  });

  it('has no axe violations with the real decision record, in the light and the dark theme', async () => {
    for (const theme of ['light', 'dark']) {
      document.documentElement.setAttribute('data-theme', theme);
      const { unmount } = render(<RecordHost />);
      fireEvent.click(screen.getByRole('button', { name: 'View record' }));
      const sheet = await screen.findByRole('dialog', { name: 'Decision record' });
      expect(within(sheet).getByTestId('decision-card')).toBeInTheDocument();
      expect(await axe(sheet)).toHaveNoViolations();
      unmount();
    }
    document.documentElement.removeAttribute('data-theme');
  });

  it('gives focus back on Close', async () => {
    render(<RecordHost />);
    const opener = screen.getByRole('button', { name: 'View record' });
    fireEvent.click(opener);
    const sheet = await screen.findByRole('dialog', { name: 'Decision record' });
    fireEvent.click(within(sheet).getByRole('button', { name: /close/i }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Decision record' })).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  });
});

const STAGES = { case_id: 'c1', stages: [] } as unknown as TimelineStagesResponse;

function StoryHost({ onOpenInvestigation = vi.fn() }: { onOpenInvestigation?: () => void }) {
  const [open, setOpen] = React.useState(false);
  const opener = React.useRef<HTMLElement | null>(null);
  return (
    <TooltipProvider>
      <button
        type="button"
        onClick={(event) => {
          opener.current = event.currentTarget;
          setOpen(true);
        }}
      >
        How this case was built
      </button>
      <p>The case the analyst reads</p>
      <BuildStorySheet
        open={open}
        onOpenChange={setOpen}
        stages={STAGES}
        stagesLoading={false}
        stagesError={null}
        onRetryStages={vi.fn()}
        onOpenInvestigation={onOpenInvestigation}
        returnFocusRef={opener}
      />
    </TooltipProvider>
  );
}

describe('BuildStorySheet', () => {
  it('opens non-modal on its title, and gives focus back to "How this case was built" on Escape', async () => {
    render(<StoryHost />);
    const opener = screen.getByRole('button', { name: 'How this case was built' });
    fireEvent.click(opener);
    const sheet = await screen.findByRole('dialog', { name: 'How this case was built' });
    expect(sheet).toHaveAttribute('data-testid', 'summary-build-story-sheet');
    const title = within(sheet).getByRole('heading', { name: 'How this case was built' });
    await waitFor(() => expect(title).toHaveFocus());
    const outside = screen.getByText('The case the analyst reads');
    fireEvent.pointerDown(outside);
    fireEvent.mouseDown(outside);
    expect(screen.getByRole('dialog', { name: 'How this case was built' })).toBeInTheDocument();
    fireEvent.keyDown(title, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'How this case was built' })).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  });
});

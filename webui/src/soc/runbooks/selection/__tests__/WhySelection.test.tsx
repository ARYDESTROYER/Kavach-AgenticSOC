/**
 * Why this runbook, the popover (Round 21, R21-RBS SPEC 8.4, 9.3, 10 and 12.4): each method's
 * summary, the posture worded as an attachment, each guidance line, the AI failure words, an
 * older run without a selection record reads as before, Rules with a record adds the method
 * line, and Details and Start another runbook close the popover first and hand focus back to
 * the strip's Why button.
 */
import * as React from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ getCaseRunbookSelection: vi.fn() }));
vi.mock('@/lib/api-runbooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-runbooks')>()),
  getCaseRunbookSelection: h.getCaseRunbookSelection,
}));

import type { RunbookRun } from '@/lib/types-runbooks';
import { makeRun } from '@/soc/runbooks/run/__tests__/fixtures';
import { WhyAttachedButton, WhyAttachedContent } from '@/soc/runbooks/run/WhyAttached';
import { layerReady } from '@/test/radix-layer';

import { WhySelection } from '../WhySelection';
import { AI, CASE_SELECTION, PEOPLE_ONLY, SCORED, SIMILAR, record } from './fixtures';

const EXPLANATION = { tier: 3, matched: [{ criterion: 'rule_ids', value: ['auth-failures'] }], missed: [], tie: false } as const;

function runWith(selection: unknown, over: Partial<RunbookRun> = {}): RunbookRun {
  return makeRun({ attached_reason: { ...EXPLANATION, selection } as unknown as RunbookRun['attached_reason'], ...over });
}

beforeEach(() => {
  h.getCaseRunbookSelection.mockReset().mockResolvedValue(CASE_SELECTION);
});

// I43: the selection details sheet is a lazy chunk. Load it once before the file, so a case's one
// second wait for the sheet never covers the chunk's first, cold load.
beforeAll(async () => {
  await import('@/soc/runbooks/selection/SelectionDetailsSheet');
});

describe('WhySelection', () => {
  it('summarises a Weighted score pick', () => {
    render(<WhySelection record={SCORED} title="Brute force" />);
    expect(screen.getByText('Chosen by Weighted score.')).toBeInTheDocument();
    expect(screen.getByText('Score 0.51 against a bar of 0.40.')).toBeInTheDocument();
    expect(screen.getByText('Attached automatically: a confident choice.')).toBeInTheDocument();
    expect(screen.getByText('The investigation was guided by this runbook.')).toBeInTheDocument();
  });

  it('summarises a Similar description pick and names the runbook that guided instead', () => {
    render(<WhySelection record={SIMILAR} title="Brute force" titleOf={(id) => (id === 'account-takeover' ? 'Account takeover' : null)} />);
    expect(screen.getByText('Chosen by Similar description.')).toBeInTheDocument();
    expect(screen.getByText('6.40 against 2.10 for the next runbook.')).toBeInTheDocument();
    expect(screen.getByText('The investigation was guided by Account takeover, not this runbook.')).toBeInTheDocument();
  });

  it("summarises the AI's choice and the case when code decided", () => {
    const { rerender } = render(<WhySelection record={AI} title="Brute force" />);
    expect(screen.getByText('Chosen by the AI from a shortlist.')).toBeInTheDocument();
    expect(screen.getByText('AI choice: Brute force, medium confidence.')).toBeInTheDocument();
    rerender(<WhySelection record={{ ...AI, decided_by: 'scored', score: 0.6, bar: 0.4, ai: null }} title="Brute force" />);
    expect(
      screen.getByText('Chosen by Weighted score. AI picks from a shortlist did not need the AI here: code was confident.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Score 0.60 against a bar of 0.40.')).toBeInTheDocument();
  });

  it('words each AI failure', () => {
    for (const [reason, words] of [
      ['budget', 'the AI budget for today is used up'],
      ['timeout', 'it took too long'],
      ['provider', 'the AI service did not answer'],
      ['invalid', 'its answer was not on the shortlist'],
      ['parse', 'its answer could not be read'],
    ] as const) {
      const { unmount } = render(
        <WhySelection record={{ ...AI, decided_by: 'scored', fallback_reason: reason, ai: { ...AI.ai!, outcome: reason } }} title="Brute force" />,
      );
      expect(screen.getByText(`The AI could not answer (${words}), so Weighted score chose.`)).toBeInTheDocument();
      unmount();
    }
  });

  it('words a people-only pick as an attachment for people, never guidance', () => {
    render(<WhySelection record={PEOPLE_ONLY} title="Account takeover" />);
    expect(
      screen.getByText(
        'Attached for people only: the choice was not confident, so it is a checklist for people and never guidance for the agent.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('The investigation was not given a runbook.')).toBeInTheDocument();
  });

  it('says when the case does not record which runbook guided it, and the exact match line', () => {
    render(<WhySelection record={{ ...SCORED, guided_investigation: null, exact_matches: 2 }} title="Brute force" />);
    expect(screen.getByText('This case does not record which runbook guided its investigation.')).toBeInTheDocument();
    expect(
      screen.getByText('Its Applies when conditions match this case, so every method chooses among the runbooks that match.'),
    ).toBeInTheDocument();
  });
});

describe('Why this runbook popover', () => {
  it('reads as before for an older run without a selection record', () => {
    render(<WhyAttachedContent run={makeRun()} />);
    expect(screen.getByText('Why this runbook')).toBeInTheDocument();
    expect(screen.queryByText(/^Chosen by/)).not.toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Criteria' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'A runbook that guides the agent can change what it concludes. A runbook never closes or escalates a case: code decides that against your auto-close policy.',
      ),
    ).toBeInTheDocument();
  });

  it('adds the method line to a Rules record and keeps the criteria', () => {
    render(<WhyAttachedContent run={runWith(record({ guided_investigation: true }))} />);
    expect(screen.getByText('Chosen by Rules.')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Criteria' })).toBeInTheDocument();
  });

  it('replaces the criteria with the summary under another method', () => {
    render(<WhyAttachedContent run={runWith(SCORED)} />);
    expect(screen.getByText('Score 0.51 against a bar of 0.40.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Criteria' })).not.toBeInTheDocument();
  });

  it('opens the details sheet after closing the popover, and hands focus back to the Why button', async () => {
    const user = userEvent.setup();
    render(<WhyAttachedButton run={runWith(SCORED)} />);
    const why = screen.getByRole('button', { name: 'Why this runbook' });
    await user.click(why);
    const popover = await screen.findByRole('dialog', { name: 'Why this runbook' });
    await user.click(within(popover).getByRole('button', { name: 'Details' }));
    // I52: the details sheet is a lazy chunk that draws outside act, so Escape waits until it is
    // the top layer (its focused title says nothing about that).
    const sheet = await layerReady(await screen.findByTestId('selection-details-sheet'));
    expect(screen.queryByRole('dialog', { name: 'Why this runbook' })?.closest('[data-radix-popper-content-wrapper]') ?? null).toBeNull();
    await waitFor(() => expect(within(sheet).getByRole('heading', { name: 'Why this runbook' })).toHaveFocus());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('selection-details-sheet')).not.toBeInTheDocument());
    await waitFor(() => expect(why).toHaveFocus());
  });

  it('offers Start another runbook to a person who may, closing the popover first', async () => {
    const user = userEvent.setup();
    const onStartAnother = vi.fn();
    render(<WhyAttachedButton run={runWith(SCORED)} onStartAnother={onStartAnother} />);
    const why = screen.getByRole('button', { name: 'Why this runbook' });
    await user.click(why);
    await user.click(await screen.findByRole('button', { name: 'Wrong runbook? Start another runbook.' }));
    await waitFor(() => expect(onStartAnother).toHaveBeenCalledWith(why));
    expect(screen.queryByRole('button', { name: 'Wrong runbook? Start another runbook.' })).not.toBeInTheDocument();
  });

  it('has no Start another runbook without the grant', async () => {
    const user = userEvent.setup();
    render(<WhyAttachedButton run={runWith(SCORED)} />);
    await user.click(screen.getByRole('button', { name: 'Why this runbook' }));
    await screen.findByRole('button', { name: 'Details' });
    expect(screen.queryByRole('button', { name: /Start another runbook/ })).not.toBeInTheDocument();
  });
});

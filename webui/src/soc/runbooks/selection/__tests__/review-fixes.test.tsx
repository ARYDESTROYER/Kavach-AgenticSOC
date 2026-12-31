/**
 * The RBS review fixes on the Console (Round 21, R21-RBS, review lens X and RBS-A7): each case
 * names the finding it holds.
 */
import * as React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({
  demo: false,
  getRunbookSelectionTrialsAffected: vi.fn(),
  compareRunbookSelection: vi.fn(),
  getCaseRunbookSelection: vi.fn(),
  listRunbookLibrary: vi.fn(),
}));

vi.mock('@/lib/api-runbooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-runbooks')>()),
  getRunbookSelectionTrialsAffected: h.getRunbookSelectionTrialsAffected,
  compareRunbookSelection: h.compareRunbookSelection,
  getCaseRunbookSelection: h.getCaseRunbookSelection,
  listRunbookLibrary: h.listRunbookLibrary,
}));
vi.mock('@/soc/demo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/demo')>()),
  useDemo: () => ({ status: null, active: h.demo, loading: false, expected: h.demo, refresh: async () => null }),
}));
vi.mock('@/soc/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/auth')>()),
  useOptionalAuth: () => null,
}));

import { explainSelectionScore } from '@/lib/explain/selection';
import type { Preferences } from '@/lib/types';
import { RunbooksSection } from '@/soc/pages/settings/runbooks';
import { PreviewMethodChoice } from '@/soc/runbooks/editor/MatchPanel';
import { WhyAttachedContent } from '@/soc/runbooks/run/WhyAttached';
import { makeRun } from '@/soc/runbooks/run/__tests__/fixtures';
import { TooltipProvider } from '@/ui/tooltip';

import { CompareMethodsBody } from '../CompareMethodsSheet';
import { ConfirmMethodChange } from '../ConfirmMethodChange';
import { CHECKING_DELAY_MS, SelectionCards } from '../SelectionCards';
import { SelectionDetailsSheet } from '../SelectionDetailsSheet';
import { affected, CASE_SELECTION, COMPARISON, SCORED } from './fixtures';

beforeEach(() => {
  h.demo = false;
  h.getRunbookSelectionTrialsAffected.mockReset().mockResolvedValue(affected());
  h.compareRunbookSelection.mockReset().mockResolvedValue(COMPARISON);
  h.getCaseRunbookSelection.mockReset().mockResolvedValue(CASE_SELECTION);
  h.listRunbookLibrary.mockReset().mockResolvedValue({ runbooks: [], over_guidance_budget: null });
});

afterEach(() => {
  vi.useRealTimers();
});

function renderCards(over: Partial<React.ComponentProps<typeof SelectionCards>> = {}) {
  const onChange = vi.fn();
  const utils = render(
    <SelectionCards value="rules" saved="rules" shortlistSize={3} available={['rules', 'scored']} onChange={onChange} {...over} />,
  );
  return { onChange, ...utils };
}

// I43: How a runbook is chosen is a lazy chunk of the Runbooks section. Load it once before the
// file, so a case's one second wait for its rows never covers the chunk's first, cold load.
beforeAll(async () => {
  await import('@/soc/pages/settings/runbooks-selection');
});

describe('the method cards', () => {
  it('names each radio once, by the method (RBS-X2)', () => {
    renderCards();
    expect(screen.getByRole('radio', { name: 'Weighted score' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Rules Default' })).toBeChecked();
    const similar = screen.getByRole('radio', { name: 'Similar description' });
    expect(similar).toHaveAccessibleDescription(/Compares the detection's name/);
    expect(similar).toHaveAccessibleDescription(/Not available in this release/);
  });

  it('marks the chosen card with a 2px edge in forced colours and keeps the chips outlined on hover (RBS-X8, RBS-X10)', () => {
    const { container } = renderCards();
    const chosen = container.querySelector('[data-method-card="rules"]') as HTMLElement;
    expect(chosen.className).toContain('forced-colors:border-2');
    const other = container.querySelector('[data-method-card="scored"]') as HTMLElement;
    // Wave 3 (W16, X8): a width alone barely tells the cards apart; the chosen edge is the
    // system's selected colour too, and no other card carries either.
    expect(chosen.className.split(/\s+/)).toContain('forced-colors:border-[Highlight]');
    expect(other.className).not.toContain('forced-colors:border-2');
    expect(other.className).not.toContain('forced-colors:border-[Highlight]');
    expect(other.className).not.toContain('hover:bg-hover');
    expect(other.className).toContain('hover:border-border-strong');
  });

  it('asks which trials end for the method chosen (RBS-A7)', async () => {
    const user = userEvent.setup();
    const readAffected = vi.fn().mockResolvedValue(affected());
    const { onChange } = renderCards({ readAffected });
    await user.click(screen.getByRole('radio', { name: 'Weighted score' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('scored'));
    expect(readAffected).toHaveBeenCalledWith('scored');
  });

  it('says it is checking when the read is still pending after 200 ms (RBS-X11)', async () => {
    vi.useFakeTimers();
    let resolve: (value: unknown) => void = () => undefined;
    const readAffected = vi.fn().mockReturnValue(new Promise((r) => (resolve = r)));
    const { container } = renderCards({ readAffected });
    fireEvent.click(screen.getByRole('radio', { name: 'Weighted score' }));
    const line = container.querySelector('[data-selection-checking]') as HTMLElement;
    expect(line).toHaveTextContent('');
    act(() => vi.advanceTimersByTime(CHECKING_DELAY_MS - 10));
    expect(line).toHaveTextContent('');
    act(() => vi.advanceTimersByTime(20));
    expect(line).toHaveTextContent('Checking running runbook trials');
    await act(async () => resolve(affected()));
    expect(line).toHaveTextContent('');
  });

  it('in the Demo, neither reads the trials nor asks (RBS-X12)', async () => {
    h.demo = true;
    const user = userEvent.setup();
    const readAffected = vi.fn().mockRejectedValue(new Error('unreadable'));
    const { onChange } = renderCards({ readAffected });
    await user.click(screen.getByRole('radio', { name: 'Weighted score' }));
    expect(onChange).toHaveBeenCalledWith('scored');
    expect(readAffected).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

describe('the confirm', () => {
  it('names the change first when the trials cannot be read (RBS-X12)', () => {
    render(<ConfirmMethodChange open from="scored" to="rules" affected={null} onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      'From Weighted score to Rules. Running runbook trials, if there are any, end when you save.',
    );
  });
});

describe('Settings, Runbooks on cases', () => {
  function renderSection(draft: string, saved: string) {
    const prefs = { runbooks: { selection: { mode: draft } } } as unknown as Preferences;
    const persisted = { runbooks: { selection: { mode: saved } } } as unknown as Preferences;
    return render(
      <TooltipProvider>
        <RunbooksSection prefs={prefs} update={vi.fn()} persistedPrefs={persisted} />
      </TooltipProvider>,
    );
  }

  it('captions the group with the method saved, never an unsaved choice (RBS-X3)', async () => {
    renderSection('scored', 'rules');
    expect(screen.getByText(/Runbooks are chosen by their Applies when conditions/)).toBeInTheDocument();
    expect(screen.queryByText(/Runbooks are chosen by a weighted score/)).toBeNull();
    await screen.findByRole('radiogroup', { name: 'How a runbook is chosen' });
  });

  it('keeps the anchor on the page while the rows load (RBS-X4)', async () => {
    const { container } = renderSection('rules', 'rules');
    const anchor = container.querySelector('#runbooks-selection') as HTMLElement;
    expect(anchor).not.toBeNull();
    // The frame or the rows: either way inside the one anchor.
    expect(anchor.querySelector('[data-selection-frame], [data-selection-cards]')).not.toBeNull();
    await screen.findByRole('radiogroup', { name: 'How a runbook is chosen' });
    expect(container.querySelectorAll('#runbooks-selection')).toHaveLength(1);
  });
});

describe('Compare methods', () => {
  it('marks the saved method in use and the draft chosen, not saved (RBS-X3)', async () => {
    // The server compares with the draft, so the draft is its method in force.
    h.compareRunbookSelection.mockResolvedValue({ ...COMPARISON, in_force: 'scored' });
    render(<CompareMethodsBody draft={{ mode: 'scored' }} active saved="rules" />);
    const summary = (await screen.findAllByRole('table'))[0];
    expect(within(summary).getByRole('rowheader', { name: /^Rules \(in use\)/ })).toBeInTheDocument();
    expect(
      within(summary).getByRole('rowheader', { name: /^Weighted score \(chosen, not saved\)/ }),
    ).toBeInTheDocument();
  });

  it('aligns the numbers right and keeps the detection one box (RBS-X7)', async () => {
    render(<CompareMethodsBody draft={{ mode: 'rules' }} active />);
    const [summary, differences] = await screen.findAllByRole('table');
    const head = within(summary).getAllByRole('columnheader');
    expect(head[1].className).toContain('text-right');
    expect(head[5].className).not.toContain('text-right');
    const firstRow = within(summary).getAllByRole('row')[1];
    expect(within(firstRow).getAllByRole('cell')[0].className).toContain('text-right');
    const rule = within(differences).getByText('LP QRadar: SSH brute force');
    expect(rule).toHaveAttribute('title', 'LP QRadar: SSH brute force');
    expect(rule.className).toContain('truncate');
  });

  it('shows the Demo line in the Demo notice (RBS-X17)', async () => {
    h.demo = true;
    h.compareRunbookSelection.mockResolvedValue({ ...COMPARISON, note: 'Demo mode: compared on the built-in runbooks.' });
    render(<CompareMethodsBody draft={{ mode: 'rules' }} active />);
    const note = await screen.findByText('compared on the built-in runbooks.');
    expect(note.closest('[data-demo-notice]')).not.toBeNull();
    expect(note.closest('[data-demo-notice]')?.textContent).toBe('Demo mode: compared on the built-in runbooks.');
  });
});

describe('Why this runbook', () => {
  it('explains the method that chose the run under its disclosure (RBS-X5)', async () => {
    const user = userEvent.setup();
    const run = makeRun({ attached_by: 'rule', attached_reason: { tier: 3, matched: [], missed: [], tie: false, selection: SCORED } as never });
    render(<WhyAttachedContent run={run} />);
    const toggle = screen.getByRole('button', { name: 'How Weighted score works' });
    await user.click(toggle);
    const panel = document.getElementById(toggle.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(panel).toHaveTextContent("When runbooks' Applies when conditions match the case");
    expect(panel).not.toHaveTextContent('The most specific match wins');
  });

  it('hands focus back to the strip button when the details sheet closes, even while the popover button is still on the page (RBS-X1)', async () => {
    const user = userEvent.setup();
    function Host() {
      const [open, setOpen] = React.useState(false);
      const strip = React.useRef<HTMLButtonElement | null>(null);
      return (
        <>
          <button ref={strip} type="button">
            Why this runbook
          </button>
          {/* The popover's Details button, kept on the page by its exit animation. */}
          <button type="button" onClick={() => setOpen(true)}>
            Details
          </button>
          <SelectionDetailsSheet
            open={open}
            onOpenChange={setOpen}
            run={makeRun()}
            record={SCORED}
            explanation={null}
            returnFocusRef={strip}
          />
        </>
      );
    }
    render(<Host />);
    await user.click(screen.getByRole('button', { name: 'Details' }));
    await screen.findByRole('list', { name: 'What each method would choose now' });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Why this runbook' })).toHaveFocus());
  });
});

describe('the editor preview', () => {
  it('marks a method this release holds back (RBS-X6)', () => {
    // SIGNOFF I104: Rules, Weighted score and AI picks may be chosen in this release; Similar
    // description, held back, shows the note.
    const { rerender, container } = render(<PreviewMethodChoice method="rules" onMethodChange={vi.fn()} />);
    expect(container.querySelector('[data-preview-unavailable]')).toBeNull();
    for (const method of ['scored', 'ai_shortlist'] as const) {
      rerender(<PreviewMethodChoice method={method} onMethodChange={vi.fn()} />);
      expect(container.querySelector('[data-preview-unavailable]')).toBeNull();
    }
    rerender(<PreviewMethodChoice method="similar" onMethodChange={vi.fn()} />);
    expect(container.querySelector('[data-preview-unavailable]')).toHaveTextContent(
      'Not available in this release. This shows what it would choose.',
    );
  });
});

describe('the score explanation', () => {
  it('writes the formula in plain words, the rounding in its own row (RBS-X18)', () => {
    const explanation = explainSelectionScore(SCORED, { labelOf: (f) => f.name });
    expect(explanation?.formula).toBe("Sum of each factor's weight");
    expect(explanation?.rounding).toBe('Each weight to 4 decimals half up, then the sum to 4 decimals half up');
  });
});

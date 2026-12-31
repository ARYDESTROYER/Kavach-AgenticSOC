/**
 * Settings, How a runbook is chosen (Round 21, R21-RBS SPEC 8.1, 10 and 12.4): four cards in
 * one radio group, Rules the default; the arrows move; a method this release holds back says
 * why and cannot be chosen; the fields follow the method; the Demo notice says the choice lasts
 * for the Demo session (SIGNOFF W2) and, with the trial-ending sentence, shows only while another
 * method can be chosen (I4); Compare needs runbooks and cases read; no axe violation in either
 * theme. An older server without the selection block renders the defaults.
 */
import * as React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';

expect.extend(toHaveNoViolations);

const h = vi.hoisted(() => ({
  demo: false,
  auth: null as null | { hasPermission: (resource: string, action: string) => boolean },
  getRunbookSelectionTrialsAffected: vi.fn(),
  compareRunbookSelection: vi.fn(),
  listRunbookLibrary: vi.fn(),
}));

vi.mock('@/lib/api-runbooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-runbooks')>()),
  getRunbookSelectionTrialsAffected: h.getRunbookSelectionTrialsAffected,
  compareRunbookSelection: h.compareRunbookSelection,
  listRunbookLibrary: h.listRunbookLibrary,
}));
vi.mock('@/soc/demo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/demo')>()),
  useDemo: () => ({ status: null, active: h.demo, loading: false, expected: h.demo, refresh: async () => null }),
}));
vi.mock('@/soc/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/auth')>()),
  useOptionalAuth: () => h.auth,
}));

import type { Preferences } from '@/lib/types';
import type { RunbookSelectionMethod } from '@/lib/types-runbooks';
import { RunbooksSection } from '@/soc/pages/settings/runbooks';
import { layerReady } from '@/test/radix-layer';
import { TooltipProvider } from '@/ui/tooltip';

import { SELECTION_METHODS_AVAILABLE_FALLBACK } from '../config';
import { SelectionCards } from '../SelectionCards';
import { affected, OFFERED_WITH_WEIGHTED_SCORE } from './fixtures';

/** A server that offers Rules alone (as this release did before SIGNOFF I104). */
const RULES_ALONE: readonly RunbookSelectionMethod[] = ['rules'];

// I35: how a runbook is chosen is a lazy chunk. Load it once before the file, so a case's first
// render never waits on a cold chunk that finishes loading after the case has ended, outside act.
// I43: the Compare methods sheet is a lazy chunk too, so a case's one second wait for it never
// covers its first, cold load.
beforeAll(async () => {
  await Promise.all([
    import('@/soc/pages/settings/runbooks-selection'),
    import('@/soc/runbooks/selection/CompareMethodsSheet'),
  ]);
});

beforeEach(() => {
  h.demo = false;
  h.auth = null;
  h.getRunbookSelectionTrialsAffected.mockReset().mockResolvedValue(affected());
  h.compareRunbookSelection.mockReset().mockReturnValue(new Promise(() => undefined));
  h.listRunbookLibrary.mockReset().mockResolvedValue({ runbooks: [], over_guidance_budget: null });
});

afterEach(() => {
  document.documentElement.classList.remove('dark');
});

/**
 * The cards beside a server where Weighted score may be chosen beside Rules and the other two are
 * held back, so the change flow (the arrows, the confirm, going back) has a second method to move
 * to and two cards say why they cannot be chosen. This release offers Rules, Weighted score and
 * AI picks (SIGNOFF I104); the tests below render that too.
 */
function renderCards(over: Partial<React.ComponentProps<typeof SelectionCards>> = {}) {
  const onChange = vi.fn();
  const utils = render(
    <SelectionCards
      value="rules"
      saved="rules"
      shortlistSize={3}
      available={OFFERED_WITH_WEIGHTED_SCORE}
      onChange={onChange}
      {...over}
    />,
  );
  return { onChange, ...utils };
}

function renderSection(runbooks?: Record<string, unknown>) {
  const update = vi.fn<[Partial<Preferences>], void>();
  const prefs = (runbooks ? { runbooks } : {}) as unknown as Preferences;
  const utils = render(
    <TooltipProvider>
      <RunbooksSection prefs={prefs} update={update} />
    </TooltipProvider>,
  );
  const lastSelection = () =>
    (update.mock.calls.at(-1)?.[0] as { runbooks: { selection: Record<string, unknown> } }).runbooks.selection;
  return { update, lastSelection, ...utils };
}

describe('SelectionCards', () => {
  it('shows four cards in one radio group, Rules chosen and marked Default', () => {
    renderCards();
    const group = screen.getByRole('radiogroup', { name: 'How a runbook is chosen' });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(4);
    expect(within(group).getByRole('radio', { name: /^Rules/ })).toBeChecked();
    const rules = group.querySelector('[data-method-card="rules"]') as HTMLElement;
    expect(rules).toHaveTextContent('Default');
    expect(rules).toHaveTextContent('No model call');
    expect(within(group).getByRole('radio', { name: /^Rules/ })).toHaveAccessibleDescription(
      /The runbook whose Applies when conditions match/,
    );
  });

  it('holds back the methods this release does not offer, with the reason, and never chooses one', async () => {
    const user = userEvent.setup();
    const { onChange } = renderCards();
    const similar = screen.getByRole('radio', { name: /^Similar description/ });
    const ai = screen.getByRole('radio', { name: /^AI picks from a shortlist/ });
    expect(similar).toBeDisabled();
    expect(ai).toBeDisabled();
    // SIGNOFF I104: each held-back card gives its own reason.
    expect(similar).toHaveAccessibleDescription(
      /Not available in this release\. In testing before release it chose better than Rules, but not by the margin set before testing, so it is held back\. Compare methods still shows what it would choose\./,
    );
    expect(ai).toHaveAccessibleDescription(
      /Not available in this release\. In testing before release it did not pass every quality check, so it is held back\./,
    );
    expect(similar).not.toHaveAccessibleDescription(/misled/);
    await user.click(similar);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: /^Weighted score/ })).toBeEnabled();
  });

  it('offers Rules, Weighted score and AI picks in this release: Similar description says why and cannot be chosen', async () => {
    const user = userEvent.setup();
    const { onChange, container } = renderCards({ available: SELECTION_METHODS_AVAILABLE_FALLBACK });
    for (const name of [/^Rules/, /^Weighted score/, /^AI picks from a shortlist/]) {
      expect(screen.getByRole('radio', { name })).toBeEnabled();
    }
    const similar = screen.getByRole('radio', { name: /^Similar description/ });
    expect(similar).toBeDisabled();
    expect(similar).toHaveAccessibleDescription(
      /Not available in this release\. In testing before release it chose better than Rules, but not by the margin set before testing/,
    );
    // Only the held-back card carries a reason.
    expect(container.querySelectorAll('[data-unavailable-reason]')).toHaveLength(1);
    await user.click(similar);
    expect(onChange).not.toHaveBeenCalled();
    // AI picks says on its card that it calls a model on close calls, in the daily AI budget.
    const ai = screen.getByRole('radio', { name: /^AI picks from a shortlist/ });
    expect(ai).toHaveAccessibleDescription(/A model call on close calls/);
    expect(ai).toHaveAccessibleDescription(/In the daily AI budget/);
    await user.click(ai);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('ai_shortlist'));
    expect(h.getRunbookSelectionTrialsAffected).toHaveBeenCalledWith(undefined, 'ai_shortlist');
  });

  it('moves with the arrow keys and asks the server about trials before a change', async () => {
    const user = userEvent.setup();
    const { onChange } = renderCards();
    act(() => screen.getByRole('radio', { name: /^Rules/ }).focus());
    // Held down as a person presses it: Radix moves focus a tick after keydown and checks
    // the radio it lands on while the key is still down.
    await user.keyboard('{ArrowDown>}');
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('scored'));
    await user.keyboard('{/ArrowDown}');
    expect(h.getRunbookSelectionTrialsAffected).toHaveBeenCalledTimes(1);
    // One tab stop for the group (roving focus).
    const stops = screen.getAllByRole('radio').filter((r) => r.getAttribute('tabindex') !== '-1' && !r.hasAttribute('disabled'));
    expect(stops).toHaveLength(1);
  });

  it('goes straight back to the saved method without asking', async () => {
    const user = userEvent.setup();
    const { onChange } = renderCards({ value: 'scored', saved: 'rules' });
    await user.click(screen.getByRole('radio', { name: /^Rules/ }));
    expect(onChange).toHaveBeenCalledWith('rules');
    expect(h.getRunbookSelectionTrialsAffected).not.toHaveBeenCalled();
  });

  it('confirms when running trials would end, and Keep leaves the old card chosen', async () => {
    const user = userEvent.setup();
    h.getRunbookSelectionTrialsAffected.mockResolvedValue(
      affected({ total: 2, trials: [{ runbook_id: 'phishing', title: 'Phishing', version: 3 }], hidden: 1 }),
    );
    const { onChange } = renderCards();
    await user.click(screen.getByRole('radio', { name: /^Weighted score/ }));
    // I57: the confirmation draws after the trials read, outside act; a click inside it waits
    // until it is the top layer.
    const dialog = await layerReady(await screen.findByRole('alertdialog', { name: 'Change how runbooks are chosen?' }));
    expect(dialog).toHaveTextContent('Phishing, version 3');
    expect(dialog).toHaveTextContent('and 1 more you cannot open');
    await user.click(within(dialog).getByRole('button', { name: 'Keep Rules' }));
    expect(onChange).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.getByRole('radio', { name: /^Rules/ })).toBeChecked();
  });

  it('shows the Demo notice and keeps the cards live (SIGNOFF W2)', () => {
    h.demo = true;
    renderCards();
    expect(screen.getByTestId('selection-demo-notice')).toHaveTextContent(
      'The method you choose here lasts for this Demo session and changes nothing stored.',
    );
    const group = screen.getByRole('radiogroup', { name: 'How a runbook is chosen' });
    expect(group).toHaveAccessibleDescription(/lasts for this Demo session/);
    expect(screen.getByRole('radio', { name: /^Weighted score/ })).toBeEnabled();
  });

  // SIGNOFF I4 (CON-4, EXP-3, REC-2): beside a server that offers Rules alone nothing can be
  // chosen, so no save ends a trial and the Demo holds no choice: one line says so instead, and
  // the radio group's description reads it. This release offers three methods (SIGNOFF I104).
  it.each([true, false])('with Rules alone says it is the only method, never a trial-ending save or a Demo choice (Demo %s)', (demoOn) => {
    h.demo = demoOn;
    const { container } = renderCards({ available: RULES_ALONE });
    expect(screen.queryByTestId('selection-demo-notice')).toBeNull();
    expect(container).not.toHaveTextContent(/lasts for this Demo session/);
    expect(container).not.toHaveTextContent(/Saving a different method/);
    expect(container).toHaveTextContent(
      'Rules is the only method that can be chosen, and Compare methods shows what the others would choose.',
    );
    const group = screen.getByRole('radiogroup', { name: 'How a runbook is chosen' });
    expect(group).toHaveAccessibleDescription(
      'Applies to new investigations and new attachments. Runs already on a case keep the reason they were attached. Rules is the only method that can be chosen, and Compare methods shows what the others would choose.',
    );
  });

  it.each([true, false])('with a second method says a save ends trials, and the Demo notice in the Demo (Demo %s)', (demoOn) => {
    h.demo = demoOn;
    const { container } = renderCards();
    expect(container).toHaveTextContent(
      'Applies to new investigations and new attachments. Runs already on a case keep the reason they were attached. Saving a different method ends running runbook trials.',
    );
    expect(container).not.toHaveTextContent(/is the only method that can be chosen/);
    const group = screen.getByRole('radiogroup', { name: 'How a runbook is chosen' });
    expect(group).toHaveAccessibleDescription(/Saving a different method ends running runbook trials\./);
    if (demoOn) {
      expect(screen.getByTestId('selection-demo-notice')).toHaveTextContent(/lasts for this Demo session/);
      expect(group).toHaveAccessibleDescription(/lasts for this Demo session/);
    } else {
      expect(screen.queryByTestId('selection-demo-notice')).toBeNull();
      expect(group).not.toHaveAccessibleDescription(/lasts for this Demo session/);
    }
  });

  it('a saved second method left for Rules keeps the trial-ending sentence: Rules can still be chosen back', () => {
    renderCards({ value: 'scored', saved: 'scored', available: OFFERED_WITH_WEIGHTED_SCORE });
    expect(screen.getByRole('radiogroup', { name: 'How a runbook is chosen' })).toHaveAccessibleDescription(
      /Saving a different method ends running runbook trials\./,
    );
  });

  it('disables every card with the section when runbooks are off, and shows a refused save', () => {
    renderCards({ disabled: true, error: 'runbooks.selection.mode similar is not available in this release' });
    for (const radio of screen.getAllByRole('radio')) expect(radio).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('runbooks.selection.mode similar is not available');
  });

  it.each(['light', 'dark'])('has no accessibility violations (%s)', async (theme) => {
    if (theme === 'dark') document.documentElement.classList.add('dark');
    h.demo = true;
    const { container } = renderCards();
    expect(await axe(container)).toHaveNoViolations();
  });

  it.each(['light', 'dark'])('has no accessibility violations with Rules alone in the Demo (%s)', async (theme) => {
    if (theme === 'dark') document.documentElement.classList.add('dark');
    h.demo = true;
    const { container } = renderCards({ available: RULES_ALONE });
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('Runbooks on cases, the selection rows', () => {
  it('captions the group for the stored method and shows no field under Rules', async () => {
    renderSection();
    await act(async () => undefined);
    expect(screen.getByText(/Runbooks are chosen by their Applies when conditions/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Least score to guide the agent')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Use techniques the source reports')).not.toBeInTheDocument();
  });

  it('shows the Weighted score fields and keeps the values in bounds', async () => {
    const { update, lastSelection } = renderSection({ selection: { mode: 'scored', min_score: 0.4, future_key: 1 } });
    await act(async () => undefined);
    // The group caption reads the Console's own list, which ships with the server's and offers
    // Weighted score since SIGNOFF I104, so it names the stored method.
    expect(screen.getByText(/Runbooks are chosen by a weighted score/)).toBeInTheDocument();
    const field = screen.getByLabelText('Least score to guide the agent');
    expect(screen.getByRole('switch', { name: 'Use techniques the source reports' })).toBeChecked();
    fireEvent.change(field, { target: { value: '5' } });
    fireEvent.blur(field);
    expect(update).toHaveBeenCalled();
    const sel = lastSelection();
    expect(sel.min_score).toBe(0.9);
    // A key this editor does not know is kept.
    expect(sel.future_key).toBe(1);
    expect(screen.queryByLabelText('Least similarity')).not.toBeInTheDocument();
  });

  it('reads a stored method this release holds back as Rules, as the server does', async () => {
    renderSection({ selection: { mode: 'similar' } });
    await act(async () => undefined);
    expect(screen.getByRole('radio', { name: /^Rules/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /^Similar description/ })).toBeDisabled();
    expect(screen.queryByLabelText('Least similarity')).not.toBeInTheDocument();
    expect(screen.getByText(/Runbooks are chosen by their Applies when conditions/)).toBeInTheDocument();
  });

  // SIGNOFF I104: a stored choice of a method that joined the list reads as stored.
  it('reads a stored Weighted score or AI picks as stored, with its fields', async () => {
    const { unmount } = renderSection({ selection: { mode: 'scored' } });
    await act(async () => undefined);
    expect(screen.getByRole('radio', { name: /^Weighted score/ })).toBeChecked();
    expect(screen.getByLabelText('Least score to guide the agent')).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Ask the AI only on close calls' })).not.toBeInTheDocument();
    unmount();
    renderSection({ selection: { mode: 'ai_shortlist', ai_shortlist_size: 4 } });
    await act(async () => undefined);
    expect(screen.getByRole('radio', { name: /^AI picks from a shortlist/ })).toBeChecked();
    expect(screen.getByText(/Code shortlists runbooks and, on close calls, the AI picks one\./)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Ask the AI only on close calls' })).toBeChecked();
    expect(screen.getByLabelText('Least score to guide the agent')).toBeInTheDocument();
    expect(screen.getByLabelText('Least similarity')).toBeInTheDocument();
  });

  // SIGNOFF I104: choosing either method that joined the list, from Rules, reads the trials it
  // would end and writes it into the page's unsaved settings for the page's Save.
  it.each([
    ['ai_shortlist', /^AI picks from a shortlist/],
    ['scored', /^Weighted score/],
  ] as const)('chooses %s from Rules into the unsaved settings', async (method, name) => {
    const user = userEvent.setup();
    const { update, lastSelection } = renderSection();
    await act(async () => undefined);
    expect(screen.getByRole('radio', { name: /^Rules/ })).toBeChecked();
    await user.click(screen.getByRole('radio', { name }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(h.getRunbookSelectionTrialsAffected).toHaveBeenCalledWith(undefined, method);
    expect(lastSelection().mode).toBe(method);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('disables Compare with its reason without runbooks or cases read', async () => {
    h.auth = { hasPermission: (resource: string) => resource !== 'cases' };
    renderSection({ selection: { mode: 'scored' } });
    await act(async () => undefined);
    const button = screen.getByRole('button', { name: 'Compare' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Comparing needs permission to read runbooks and cases.');
  });

  it('opens Compare methods with the unsaved draft', async () => {
    const user = userEvent.setup();
    renderSection({ selection: { mode: 'scored', min_score: 0.55 } });
    await act(async () => undefined);
    await user.click(screen.getByRole('button', { name: 'Compare' }));
    await screen.findByRole('dialog', { name: 'Compare methods' });
    expect(h.compareRunbookSelection).toHaveBeenCalledWith(
      { settings: { runbooks: { selection: expect.objectContaining({ mode: 'scored', min_score: 0.55 }) } } },
      expect.anything(),
    );
  });
});

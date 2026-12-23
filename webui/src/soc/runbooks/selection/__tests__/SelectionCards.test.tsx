/**
 * Settings, How a runbook is chosen (Round 21, R21-RBS SPEC 8.1, 10 and 12.4): four cards in
 * one radio group, Rules the default; the arrows move; a method this release holds back says
 * why and cannot be chosen; the fields follow the method; the Demo notice says the choice lasts
 * for the Demo session (SIGNOFF W2); Compare needs runbooks and cases read; no axe violation in
 * either theme. An older server without the selection block renders the defaults.
 */
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { RunbooksSection } from '@/soc/pages/settings/runbooks';
import { TooltipProvider } from '@/ui/tooltip';

import { SELECTION_METHODS_AVAILABLE_FALLBACK } from '../config';
import { SelectionCards } from '../SelectionCards';
import { affected, OFFERED_WITH_WEIGHTED_SCORE } from './fixtures';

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
 * The cards in a release where Weighted score may be chosen beside Rules, so the change flow (the
 * arrows, the confirm, going back) has a second method to move to. This release offers Rules
 * alone (SIGNOFF W6); the test below renders that too.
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
    expect(similar).toHaveAccessibleDescription(
      /Not available in this release\. In testing before release it gave the investigator a runbook that would have misled it/,
    );
    await user.click(similar);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: /^Weighted score/ })).toBeEnabled();
  });

  it('offers Rules alone in this release: the other three cards say why and cannot be chosen', async () => {
    const user = userEvent.setup();
    const { onChange } = renderCards({ available: SELECTION_METHODS_AVAILABLE_FALLBACK });
    expect(screen.getByRole('radio', { name: /^Rules/ })).toBeEnabled();
    for (const name of [/^Weighted score/, /^Similar description/, /^AI picks from a shortlist/]) {
      const radio = screen.getByRole('radio', { name });
      expect(radio).toBeDisabled();
      expect(radio).toHaveAccessibleDescription(/Not available in this release\./);
      await user.click(radio);
    }
    expect(onChange).not.toHaveBeenCalled();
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
    const dialog = await screen.findByRole('alertdialog', { name: 'Change how runbooks are chosen?' });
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
    // A server that offers Weighted score (this release offers Rules alone, SIGNOFF W6).
    h.getRunbookSelectionTrialsAffected.mockResolvedValue(affected({ available_methods: [...OFFERED_WITH_WEIGHTED_SCORE] }));
    const { update, lastSelection } = renderSection({ selection: { mode: 'scored', min_score: 0.4, future_key: 1 } });
    await act(async () => undefined);
    // The group caption reads the Console's own list, which ships with the server's: Rules alone.
    expect(screen.getByText(/Runbooks are chosen by their Applies when conditions/)).toBeInTheDocument();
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
    const { unmount } = renderSection({ selection: { mode: 'similar' } });
    await act(async () => undefined);
    expect(screen.getByRole('radio', { name: /^Rules/ })).toBeChecked();
    expect(screen.queryByLabelText('Least similarity')).not.toBeInTheDocument();
    unmount();
    // Weighted score too, since the second holdout (SIGNOFF W6).
    renderSection({ selection: { mode: 'scored' } });
    await act(async () => undefined);
    expect(screen.getByRole('radio', { name: /^Rules/ })).toBeChecked();
    expect(screen.queryByLabelText('Least score to guide the agent')).not.toBeInTheDocument();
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
    h.getRunbookSelectionTrialsAffected.mockResolvedValue(affected({ available_methods: [...OFFERED_WITH_WEIGHTED_SCORE] }));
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

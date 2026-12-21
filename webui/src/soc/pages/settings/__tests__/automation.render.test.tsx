/**
 * Round-6 de-dup — the slimmed Automation settings section.
 *
 * Two surfaces used to edit the SAME `threshold_automation.rules` (this legacy section
 * AND the G6 "Detection & rules" home). The Detection & rules home is now THE editor.
 * This spec proves the de-dup:
 *
 *   (a) the section keeps the NON-rule master switch — toggling it patches
 *       `threshold_automation.enabled` (and NEVER touches `.rules`, #3-safe);
 *   (b) the former embedded per-rule editor is GONE — no "Add rule" button, no verdict
 *       condition dropdown (that editor now lives in RuleEditor, covered by the rules specs);
 *   (c) a clear link card routes to the Detection & rules home via `onOpenRules`
 *       (wired by the Settings page to `setSection('detection_rules')`).
 *
 * The section's one read (Round 20: the daily event review's line reads the schedule through
 * the shared request helper) is held pending here, so the test stays offline and nothing
 * updates after an assertion; the line itself is covered by the Hunts mirrors spec.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

import { request } from '@/lib/api';
import { TooltipProvider } from '@/ui/tooltip';
import type { AutomationRule, Preferences } from '@/lib/types';

import { AutomationSection } from '../automation';
import { scheduleSample } from '@/soc/hunts/__tests__/fixtures';

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, request: vi.fn(() => new Promise(() => {})) };
});

function prefsWithRules(rules: AutomationRule[], enabled = false): Preferences {
  return { threshold_automation: { enabled, rules } } as unknown as Preferences;
}

function renderSection(prefs: Preferences, onOpenRules = vi.fn()) {
  const update = vi.fn<[Partial<Preferences>], void>();
  const utils = render(
    <TooltipProvider>
      <AutomationSection prefs={prefs} update={update} onOpenRules={onOpenRules} />
    </TooltipProvider>,
  );
  return { update, onOpenRules, ...utils };
}

const A_RULE: AutomationRule = {
  id: 'rule-1',
  enabled: true,
  priority: 100,
  conditions: { verdict: 'true_positive' },
  action: 'tag',
  payload: { tags: ['auto'] },
};

describe('Round-6 — Automation section is de-duplicated (no embedded rule editor)', () => {
  it('keeps the master switch: toggling it patches threshold_automation.enabled only', () => {
    const { update } = renderSection(prefsWithRules([A_RULE], false));
    const sw = screen.getByRole('switch', { name: /threshold automation enabled/i });
    fireEvent.click(sw);

    expect(update).toHaveBeenCalledTimes(1);
    const patch = update.mock.calls[0][0] as {
      threshold_automation?: { enabled?: boolean; rules?: AutomationRule[] };
    };
    expect(patch.threshold_automation?.enabled).toBe(true);
    // #3-safe: the master toggle never rewrites the rules list.
    expect(patch.threshold_automation?.rules).toEqual([A_RULE]);
  });

  it('no longer renders the embedded per-rule editor (moved to Detection & rules)', () => {
    renderSection(prefsWithRules([A_RULE]));
    // The old editor exposed an "Add rule" button + a per-rule verdict-condition dropdown.
    expect(screen.queryByRole('button', { name: /add rule/i })).toBeNull();
    expect(screen.queryByRole('combobox', { name: /verdict/i })).toBeNull();
    // …and the impossible-verdict migrate affordance is gone from here too.
    expect(screen.queryByRole('button', { name: /migrate/i })).toBeNull();
  });

  it('links to the Detection & rules home and reports the current rule count', () => {
    const { onOpenRules } = renderSection(prefsWithRules([A_RULE]));
    // The count of existing case-automation rules is surfaced (plain text, #9).
    expect(screen.getByText(/1 case-automation rule\b/i)).toBeTruthy();
    const link = screen.getByRole('button', { name: /open detection & rules/i });
    fireEvent.click(link);
    expect(onOpenRules).toHaveBeenCalledTimes(1);
  });

  it('renders without a link button when onOpenRules is absent (standalone render)', () => {
    const update = vi.fn();
    render(
      <TooltipProvider>
        <AutomationSection prefs={prefsWithRules([])} update={update} />
      </TooltipProvider>,
    );
    expect(screen.queryByRole('button', { name: /open detection & rules/i })).toBeNull();
    // The empty-count copy still renders.
    expect(screen.getByText(/no case-automation rules yet/i)).toBeTruthy();
  });
});

describe('Round 20: the Daily event review row while its schedule is read (CX-9)', () => {
  function reviewGroup() {
    return screen.getByRole('group', { name: 'Daily event review' });
  }

  it('shows a loading state, keeps its name and Open schedule, and never says "not loaded"', async () => {
    // The default mock holds the read pending (the Demo's first read takes about ten seconds).
    renderSection(prefsWithRules([]));
    const group = reviewGroup();
    expect(group).not.toHaveTextContent(/not loaded/i);
    expect(within(group).getByText('Daily event review', { selector: 'p' })).toBeTruthy();
    expect(within(group).getByRole('button', { name: /open schedule/i })).toBeTruthy();
    const status = within(group).getByRole('status', { name: 'Reading the schedule' });
    // The delayed grammar: invisible for its first 200ms, then shown, the row's place kept.
    await waitFor(() => expect(status).toHaveAttribute('data-loading-delayed', 'shown'));
    expect(group).not.toHaveTextContent(/not loaded/i);
  });

  it('says the next run once the schedule is read, and "could not be read" after a failure', async () => {
    vi.mocked(request).mockResolvedValueOnce(scheduleSample());
    const { unmount } = renderSection(prefsWithRules([]));
    expect(await within(reviewGroup()).findByText('Daily event review: On, next run Thursday at 06:00 (UTC)')).toBeTruthy();
    expect(within(reviewGroup()).queryByRole('status')).toBeNull();
    unmount();

    vi.mocked(request).mockRejectedValueOnce(new Error('down'));
    renderSection(prefsWithRules([]));
    expect(await within(reviewGroup()).findByText('Daily event review: could not be read')).toBeTruthy();
    expect(within(reviewGroup()).queryByRole('status')).toBeNull();
  });
});

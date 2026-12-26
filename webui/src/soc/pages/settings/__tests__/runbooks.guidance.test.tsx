/**
 * The investigator guidance limit in Settings (Round 17): `runbooks.investigator_guidance_
 * max_chars`, 3,000 to 30,000 characters, default 6,000, under the guidance switch, with
 * the count of Published runbooks the value leaves to people only. The count is the
 * server's (`GET /api/runbooks?guidance_budget=`), asked once the value settles, and shown
 * only to a viewer who may read the library.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

const mocks = vi.hoisted(() => ({
  listRunbookLibrary: vi.fn(),
  auth: null as null | { hasPermission: (resource: string, action: string) => boolean },
}));

vi.mock('@/lib/api-runbooks', () => ({
  listRunbookLibrary: mocks.listRunbookLibrary,
  // Round 21 (R21-RBS): the selection cards ask which methods this release offers.
  getRunbookSelectionTrialsAffected: () => Promise.reject(new Error('not asked here')),
}));

vi.mock('@/soc/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/auth')>();
  return { ...actual, useOptionalAuth: () => mocks.auth };
});

import type { Preferences } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';

import {
  GUIDANCE_COUNT_DEBOUNCE_MS,
  RUNBOOK_GUIDANCE_CHARS_BOUNDS,
  RunbooksSection,
  guidanceOverCountText,
  runbooksConfig,
} from '../runbooks';

expect.extend(toHaveNoViolations);

function renderSection(runbooks?: Record<string, unknown>) {
  const update = vi.fn<[Partial<Preferences>], void>();
  const prefs = (runbooks ? { runbooks } : {}) as unknown as Preferences;
  const utils = render(
    <TooltipProvider>
      <RunbooksSection prefs={prefs} update={update} />
    </TooltipProvider>,
  );
  const lastPatch = () => (update.mock.calls.at(-1)?.[0] as { runbooks: Record<string, unknown> }).runbooks;
  return { update, lastPatch, ...utils };
}

function library(count: number, budget: number) {
  return {
    runbooks: [],
    migration: null,
    migrated_procedures: {},
    prompt_budget: 6_000,
    over_guidance_budget: { budget, count, runbook_ids: Array.from({ length: count }, (_, i) => `rb-${i}`) },
  };
}

/**
 * I35: how a runbook is chosen is its own lazy chunk (loaded before the file). A case that renders
 * the section lets it draw inside the case's own act, so it never lands after the case has ended.
 */
async function selectionDrawn() {
  await act(async () => {});
  expect(document.querySelector('[data-selection-frame]')).toBeNull();
}

async function settle() {
  await act(async () => {
    vi.advanceTimersByTime(GUIDANCE_COUNT_DEBOUNCE_MS);
  });
  await act(async () => {
    await Promise.resolve();
  });
}

// I35: how a runbook is chosen is a lazy chunk. Load it once before the file, so a case's first
// render never waits on a cold chunk that finishes loading after the case has ended, outside act.
beforeAll(async () => {
  await import('@/soc/pages/settings/runbooks-selection');
});

beforeEach(() => {
  vi.useFakeTimers();
  mocks.auth = { hasPermission: (resource, action) => resource === 'runbooks' && action === 'read' };
  mocks.listRunbookLibrary.mockReset().mockImplementation((query: { guidance_budget: number }) =>
    Promise.resolve(library(query.guidance_budget < 6_000 ? 3 : 1, query.guidance_budget)),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the investigator guidance limit', () => {
  it('repairs a stored value the way the backend does', () => {
    const [lo, hi] = RUNBOOK_GUIDANCE_CHARS_BOUNDS;
    expect(runbooksConfig({} as Preferences).investigator_guidance_max_chars).toBe(6_000);
    expect(runbooksConfig({ runbooks: { investigator_guidance_max_chars: 100 } } as never).investigator_guidance_max_chars).toBe(lo);
    expect(runbooksConfig({ runbooks: { investigator_guidance_max_chars: 99_999 } } as never).investigator_guidance_max_chars).toBe(hi);
    expect(runbooksConfig({ runbooks: { investigator_guidance_max_chars: '8000' } } as never).investigator_guidance_max_chars).toBe(8_000);
    expect(runbooksConfig({ runbooks: { investigator_guidance_max_chars: 'lots' } } as never).investigator_guidance_max_chars).toBe(6_000);
    expect(runbooksConfig({ runbooks: { investigator_guidance_max_chars: true } } as never).investigator_guidance_max_chars).toBe(6_000);
  });

  it('shows the field under the guidance switch, at the stored value, and clamps what is typed', async () => {
    const { lastPatch } = renderSection({ investigator_guidance_max_chars: 9_000, future_key: 'kept' });
    await selectionDrawn();
    const field = screen.getByLabelText('Investigator guidance limit') as HTMLInputElement;
    expect(field.value.replace(/\D/g, '')).toBe('9000');
    expect(field).toHaveAccessibleDescription(expect.stringContaining('from 3,000 to 30,000 characters'));
    expect(field).toHaveAccessibleDescription(expect.stringContaining('raise the per-case token cap with it'));
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '1000' } });
    fireEvent.blur(field);
    expect(lastPatch().investigator_guidance_max_chars).toBe(3_000);
    expect(lastPatch().future_key).toBe('kept');
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '45000' } });
    fireEvent.blur(field);
    expect(lastPatch().investigator_guidance_max_chars).toBe(30_000);
  });

  it('stores only a whole number, as the server accepts', async () => {
    const { lastPatch } = renderSection();
    await selectionDrawn();
    const field = screen.getByLabelText('Investigator guidance limit') as HTMLInputElement;
    for (const [typed, stored] of [['4500.5', 4_501], ['4500.4', 4_500], ['29999.9', 30_000]] as const) {
      fireEvent.focus(field);
      fireEvent.change(field, { target: { value: typed } });
      fireEvent.blur(field);
      expect(lastPatch().investigator_guidance_max_chars).toBe(stored);
      expect(Number.isInteger(lastPatch().investigator_guidance_max_chars)).toBe(true);
    }
  });

  it('is disabled with the guidance switch off, and with Runbooks off', async () => {
    const { unmount } = renderSection({ investigator_guidance: false });
    await selectionDrawn();
    expect(screen.getByLabelText('Investigator guidance limit')).toBeDisabled();
    unmount();
    renderSection({ enabled: false });
    expect(screen.getByLabelText('Investigator guidance limit')).toBeDisabled();
    expect(mocks.listRunbookLibrary).not.toHaveBeenCalled();
  });

  it('counts the Published runbooks over the value, from the server, once the value settles', async () => {
    const { rerender } = renderSection({ investigator_guidance_max_chars: 6_000 });
    expect(mocks.listRunbookLibrary).not.toHaveBeenCalled();
    await settle();
    expect(mocks.listRunbookLibrary).toHaveBeenCalledTimes(1);
    expect(mocks.listRunbookLibrary.mock.calls[0][0]).toEqual({ guidance_budget: 6_000 });
    const line = document.querySelector('[data-guidance-over-count]') as HTMLElement;
    expect(line).toHaveTextContent('1 Published runbook is over this limit and guides people only.');
    expect(line).toHaveAttribute('aria-live', 'polite');
    // A new stored value asks again, once.
    rerender(
      <TooltipProvider>
        <RunbooksSection prefs={{ runbooks: { investigator_guidance_max_chars: 4_000 } } as unknown as Preferences} update={vi.fn()} />
      </TooltipProvider>,
    );
    await settle();
    expect(mocks.listRunbookLibrary).toHaveBeenCalledTimes(2);
    expect(mocks.listRunbookLibrary.mock.calls[1][0]).toEqual({ guidance_budget: 4_000 });
    expect(line).toHaveTextContent('3 Published runbooks are over this limit and guide people only.');
  });

  it('words the count plainly', () => {
    expect(guidanceOverCountText(0)).toBe('No Published runbook is over this limit.');
    expect(guidanceOverCountText(1)).toBe('1 Published runbook is over this limit and guides people only.');
    expect(guidanceOverCountText(1_234)).toBe('1,234 Published runbooks are over this limit and guide people only.');
  });

  it('shows no count without access to the library, or when it cannot be read', async () => {
    mocks.auth = { hasPermission: () => false };
    const { unmount } = renderSection();
    await settle();
    expect(mocks.listRunbookLibrary).not.toHaveBeenCalled();
    expect(document.querySelector('[data-guidance-over-count]')).toBeNull();
    unmount();
    mocks.auth = { hasPermission: () => true };
    mocks.listRunbookLibrary.mockRejectedValue(new Error('403'));
    renderSection();
    await settle();
    expect(document.querySelector('[data-guidance-over-count]')).toHaveTextContent('');
  });

  it('has no accessibility violations and never says playbook', async () => {
    const { container } = renderSection();
    // The count has arrived (inside act) before the page is checked.
    await settle();
    expect(document.querySelector('[data-guidance-over-count]')).toHaveTextContent('1 Published runbook');
    vi.useRealTimers();
    expect(container.textContent?.toLowerCase()).not.toContain('playbook');
    expect(container.textContent).not.toMatch(/[\u2013\u2014]/);
    expect(await axe(container)).toHaveNoViolations();
  });
});

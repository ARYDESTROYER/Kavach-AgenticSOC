/**
 * The rule sheet's window, Round 19 (UIX SPEC 5.13): the shared picker with calendar and
 * custom ranges. Each calendar preset is resolved in the viewer's zone (the zone the picker
 * names, as on the Audit log) and sent as its instants (`A..B`), a custom range as `A..B`
 * (ISO), and the sheet stays a modal destination at desktop width (Round 14, C4 A).
 */
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const { summaryMock, logsMock, navigate, authState, demoState } = vi.hoisted(() => ({
  summaryMock: vi.fn(),
  logsMock: vi.fn(),
  navigate: vi.fn(),
  authState: { denied: new Set<string>() },
  demoState: {
    value: {
      status: { mode: 'off', active: false, run_id: null } as { mode: string; active: boolean; run_id: string | null },
      active: false,
      loading: false,
      confirmed: true as boolean | undefined,
      refresh: async () => ({ mode: 'off', active: false, run_id: null }),
    },
  },
}));

vi.mock('@/lib/api-rules', () => ({ getRuleSummary: summaryMock }));
vi.mock('@/soc/UnifiedLogs.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/UnifiedLogs.api')>()),
  fetchUnifiedLogs: logsMock,
}));
vi.mock('@/soc/auth', () => {
  const auth = () => ({
    username: 'analyst',
    hasPermission: (resource: string, action: string) => !authState.denied.has(`${resource}:${action}`),
  });
  return { useAuth: auth, useOptionalAuth: auth };
});
vi.mock('@/soc/router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/router')>()),
  useNavigateOptional: () => navigate,
}));
vi.mock('@/soc/demo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/demo')>()),
  useDemo: () => demoState.value,
}));

import { TooltipProvider } from '@/ui/tooltip';
import { RuleSheet, isCalendarRange, windowParam } from '../RuleSheet';
import { CALENDAR_PRESETS } from '../TimeRangePicker';
import type { RuleSheetRequest } from '../rule-sheet-store';
import { RULE, latestFixture, summaryFixture } from './rule-sheet.fixtures';

const REQUEST: RuleSheetRequest = { rule: RULE, origin: 'your answer', hostId: 'host-1', seq: 1 };

function renderSheet(request: Partial<RuleSheetRequest> = {}, onOpenChange = vi.fn()) {
  const utils = render(
    <TooltipProvider>
      <RuleSheet id="rule-sheet-test" request={{ ...REQUEST, ...request }} open onOpenChange={onOpenChange} />
    </TooltipProvider>,
  );
  return { ...utils, onOpenChange };
}

async function openSheet(summary: RuleSummary = summaryFixture(), request: Partial<RuleSheetRequest> = {}) {
  summaryMock.mockResolvedValue(summary);
  const utils = renderSheet(request);
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByRole('group', { name: 'Rule key figures' });
  return { ...utils, dialog };
}

beforeEach(() => {
  logsMock.mockResolvedValue(latestFixture());
});

afterEach(() => {
  summaryMock.mockReset();
  logsMock.mockReset();
  navigate.mockReset();
  authState.denied = new Set();
  demoState.value = {
    ...demoState.value,
    status: { mode: 'off', active: false, run_id: null },
    active: false,
    confirmed: true,
  };
});

describe('the window the sheet sends', () => {
  it('resolves each calendar preset in the viewer zone and sends its instants', () => {
    // Saturday 13 Dec 2026, 08:05 UTC; in UTC "today" starts at midnight UTC.
    const now = Date.UTC(2026, 11, 13, 8, 5);
    const sent = CALENDAR_PRESETS.map((p) => [p.label, windowParam(p, now, 'utc'), isCalendarRange(p)]);
    expect(sent).toEqual([
      ['Today', '2026-12-13T00:00:00.000Z..now', true],
      ['Yesterday', '2026-12-12T00:00:00.000Z..2026-12-13T00:00:00.000Z', true],
      ['This week', '2026-12-07T00:00:00.000Z..now', true],
      ['Last week', '2026-11-30T00:00:00.000Z..2026-12-07T00:00:00.000Z', true],
      ['This month', '2026-12-01T00:00:00.000Z..now', true],
    ]);
  });

  it('sends a custom range as A..B, and a relative window as itself', () => {
    expect(windowParam({ from: '2026-12-11T09:00:00.000Z', to: '2026-12-11T17:00:00.000Z' })).toBe(
      '2026-12-11T09:00:00.000Z..2026-12-11T17:00:00.000Z',
    );
    expect(windowParam({ from: 'now-3d', to: 'now' })).toBe('now-3d');
    expect(isCalendarRange({ from: 'now-3d', to: 'now' })).toBe(false);
  });
});

describe('the sheet', () => {
  it('stays a modal at desktop width and offers calendar and custom ranges', async () => {
    summaryMock.mockResolvedValue(summaryFixture());
    renderSheet();
    const dialog = await screen.findByRole('dialog');
    // A modal Sheet (Radix hides the rest of the page), never a non-modal inspector.
    expect(dialog).toHaveAttribute('data-testid', 'rule-sheet');
    expect(dialog).not.toHaveAttribute('data-sheet-modal', 'false');
    expect(dialog).not.toHaveAttribute('data-sheet-kind');
    await within(dialog).findByRole('group', { name: 'Rule key figures' });
    await userEvent.click(within(dialog).getByRole('button', { name: /, time range$/ }));
    expect(screen.getByRole('group', { name: 'Calendar ranges' })).toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Custom range' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Yesterday' }));
    await waitFor(() =>
      expect(summaryMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ window: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z\.\.\d{4}-\d\d-\d\dT[\d:.]+Z$/) }),
        expect.anything(),
      ),
    );
    // The sheet names the range by its own word (the picker names the zone), never the
    // server's dates.
    expect(within(dialog).getByRole('button', { name: /, time range$/ })).toHaveTextContent('Yesterday');
  });

  it('reads the latest alerts of a calendar range over the window the server resolved', async () => {
    const summary = summaryFixture();
    summaryMock.mockResolvedValue({
      ...summary,
      window: { label: 'Yesterday (Asia/Kolkata)', from: '2026-12-10T18:30:00Z', to: '2026-12-11T18:30:00Z' },
    });
    renderSheet();
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('group', { name: 'Rule key figures' });
    await userEvent.click(within(dialog).getByRole('button', { name: /, time range$/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Yesterday' }));
    await waitFor(() =>
      expect(logsMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ from: '2026-12-10T18:30:00Z', to: '2026-12-11T18:30:00Z' }),
      ),
    );
  });
});

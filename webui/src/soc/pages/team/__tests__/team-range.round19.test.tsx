/**
 * Team activity's range (Round 19 UIX 5.6): the shared `TimeRangePicker` in its days mode.
 *
 * - A preset sends its server token; a custom range of days sends `A..B`, and the To day is
 *   the day the viewer entered (30 Nov stays 30 Nov).
 * - A token read back (a link or a reload) becomes the picker's value and label.
 * - A pick over 92 days keeps its last 92, rewrites the token and the label, and says so.
 * - The zone line shows only when the SLA time zone differs from the viewer's.
 * - An event at 23:30 operator time is listed under the operator day that counted it, and the
 *   person sheet names the zone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import type { PersonActivity, TeamActivity, TeamEvents } from '@/lib/types-team';

const h = vi.hoisted(() => ({
  misc: { time_zone: 'utc' } as Record<string, unknown>,
  activity: vi.fn(),
  events: vi.fn(),
}));

vi.mock('@/soc/prefs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/prefs')>()),
  useOptionalPrefs: () => ({ prefs: { misc: h.misc } }),
}));

vi.mock('@/soc/auth', () => {
  const auth = () => ({
    hasPermission: () => true,
    username: 'manager',
    authEnabled: true,
    isAuthenticated: true,
    rbacEnabled: true,
    refresh: vi.fn(),
  });
  return { useOptionalAuth: () => auth(), useAuth: auth };
});

vi.mock('@/lib/api-team', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/api-team')>();
  return { ...real, getTeamActivity: h.activity, getTeamPersonEvents: h.events };
});

import TeamActivityPage from '../../TeamActivity';
import { TooltipProvider } from '@/ui/tooltip';
import { RouterProvider, useRoute } from '@/soc/router';
import {
  TEAM_CLAMP_WARNING,
  TEAM_RANGES,
  rangeWindow,
  teamCustomLabel,
  teamPickerValue,
  teamRangeFromPicker,
  teamRangeFromToken,
} from '../team-format';

const zeros = {
  acknowledged: 0, closed: 0, reopened: 0, escalated: 0, commented: 0, assigned: 0,
  screenshot_added: 0, reviewed: 0, runbook_step_done: 0, signed_in: 0,
};
const reviews = {
  completed: 0, agreed: 0, disagreed: 0, unsure: 0, answered: 0,
  agreement_rate: null, time_spent_median_ms: null, time_to_review_median_seconds: null,
};

function person(key: string, over: Partial<PersonActivity> = {}): PersonActivity {
  return {
    key,
    username: key,
    display_name: '',
    role: 'analyst_tier1',
    active: true,
    kind: 'account',
    counts: { ...zeros, closed: 1 },
    closed_by: { true_positive: 0, false_positive: 1, benign: 0, duplicate: 0, other: 0 },
    bulk: { acknowledged: 0, closed: 0, reopened: 0, escalated: 0, assigned: 0 },
    daily: [{ date: '2026-11-23', counts: { ...zeros, closed: 1 } }],
    last_active: '2026-11-23T18:00:00Z',
    median_ack_seconds: null,
    ack_samples: 0,
    reviews: { ...reviews },
    ...over,
  };
}

function data(timezone: string): TeamActivity {
  return {
    window: { token: 'today', label: 'today', start: '2026-11-23T00:00:00+05:30', end: '2026-11-24T00:00:00+05:30' },
    timezone,
    days: ['2026-11-23'],
    people: [person('zoe')],
    team: {
      people_active: 1,
      counts: { ...zeros, closed: 1 },
      closed_by: { true_positive: 0, false_positive: 1, benign: 0, duplicate: 0, other: 0 },
      bulk: { acknowledged: 0, closed: 0, reopened: 0, escalated: 0, assigned: 0 },
      daily: [{ date: '2026-11-23', counts: { closed: 1, acknowledged: 0, commented: 0, reviewed: 0, escalated: 0, reopened: 0, other: 0 } }],
      median_ack_seconds: null,
      ack_samples: 0,
      ack_status: 'measured',
      reviews: { ...reviews },
    },
    exact: true,
    partial_reason: null,
    scanned_rows: 1,
    auth_enabled: true,
    rbac_enabled: true,
    demo: false,
    generated_at: new Date().toISOString(),
  };
}

// 23:30 on 23 Nov in Asia/Kolkata is 18:00 UTC: the viewer (UTC) would call it the 23rd too,
// but a later event, 00:30 on the 24th operator time, is 19:00 UTC on the 23rd.
const EVENTS: TeamEvents = {
  username: 'zoe',
  window: { token: 'today', label: 'today', start: null, end: '2026-11-24T00:00:00+05:30' },
  events: [
    { ts: '2026-11-23T18:00:00Z', kind: 'closed', label: 'Closed a case', case_id: 'case-1', case_number: 'CASE-0001', detail: null },
  ],
  total: 1,
  next_cursor: null,
  exact: true,
  partial_reason: null,
};

function renderPage() {
  return render(
    <TooltipProvider>
      <TeamActivityPage />
    </TooltipProvider>,
  );
}

async function applyCustom(from: string, to: string) {
  fireEvent.click(screen.getByRole('button', { name: /time range$/ }));
  const form = await screen.findByRole('form', { name: 'Custom range' });
  // Days mode: a date per end, no time fields.
  expect(within(form).queryByLabelText('From time')).toBeNull();
  expect(within(form).queryByLabelText('To time')).toBeNull();
  fireEvent.change(within(form).getByLabelText('From date'), { target: { value: from } });
  fireEvent.change(within(form).getByLabelText('To date'), { target: { value: to } });
  fireEvent.click(within(form).getByRole('button', { name: 'Apply' }));
}

beforeEach(() => {
  h.misc = { time_zone: 'utc' };
  h.activity.mockReset();
  h.events.mockReset();
  h.activity.mockResolvedValue(data('Asia/Kolkata'));
  h.events.mockResolvedValue(EVENTS);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the codec between the picker and the server', () => {
  it('sends each preset as its token', () => {
    for (const r of TEAM_RANGES) {
      const pick = teamRangeFromPicker({ from: r.from, to: r.to, label: r.label }, 'utc');
      expect(rangeWindow(pick.range)).toBe(r.token);
      expect(pick.clamped).toBe(false);
    }
  });

  it('sends a custom range of days as A..B with the To day kept', () => {
    // The days mode emits the start of the From day and the start of the day after the To day.
    const pick = teamRangeFromPicker(
      { from: '2026-11-01T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z', label: 'x' },
      'utc',
    );
    expect(rangeWindow(pick.range)).toBe('2026-11-01..2026-11-30');
  });

  it('reads a token back into the picker value and label', () => {
    const pick = teamRangeFromToken('2026-09-01..2026-11-30');
    expect(pick.clamped).toBe(false);
    const value = teamPickerValue(pick.range, 'utc', 'Asia/Kolkata');
    expect(value.from).toBe('2026-09-01T00:00:00.000Z');
    expect(value.to).toBe('2026-12-01T00:00:00.000Z');
    expect(value.label).toBe('1 Sep to 30 Nov 2026, days in Asia/Kolkata');
    expect(value.shortLabel).toBe('1 Sep to 30 Nov');
    expect(teamRangeFromToken('now-7d').range).toEqual({ kind: 'preset', preset: '7d' });
    expect(teamRangeFromToken('nonsense').range).toEqual({ kind: 'preset', preset: 'today' });
  });

  it('keeps the last 92 days of a longer token', () => {
    // 1 Aug to 30 Nov is 122 days: the last 92 start on 31 Aug.
    const long = teamRangeFromToken('2026-08-01..2026-11-30');
    expect(long.clamped).toBe(true);
    expect(rangeWindow(long.range)).toBe('2026-08-31..2026-11-30');
    expect(teamPickerValue(long.range, 'utc', 'Asia/Kolkata').label).toBe('31 Aug to 30 Nov 2026, days in Asia/Kolkata');
    expect(teamRangeFromToken('2026-09-01..2026-11-30').clamped).toBe(false);
  });

  it('writes the label with the year once, and both years across a new year', () => {
    expect(teamCustomLabel('2026-08-31', '2026-11-30', 'Asia/Kolkata')).toBe('31 Aug to 30 Nov 2026, days in Asia/Kolkata');
    expect(teamCustomLabel('2025-12-30', '2026-01-02', 'UTC')).toBe('30 Dec 2025 to 2 Jan 2026, days in UTC');
    expect(teamCustomLabel('2026-11-30', '2026-11-30', null)).toBe('30 Nov 2026');
  });
});

describe('the page', () => {
  it('sends a custom range of days as A..B and names it on the trigger', async () => {
    renderPage();
    await screen.findByTestId('team-kpis');
    await applyCustom('2026-11-01', '2026-11-30');
    await waitFor(() => expect(h.activity).toHaveBeenLastCalledWith('2026-11-01..2026-11-30', expect.anything()));
    expect(screen.queryByTestId('team-clamped')).toBeNull();
    expect(
      await screen.findByRole('button', { name: '1 Nov to 30 Nov 2026, days in Asia/Kolkata, time range' }),
    ).toBeInTheDocument();
  });

  it('keeps the last 92 days of a longer pick, relabels it and says so', async () => {
    renderPage();
    await screen.findByTestId('team-kpis');
    await applyCustom('2026-08-01', '2026-11-30');
    await waitFor(() => expect(h.activity).toHaveBeenLastCalledWith('2026-08-31..2026-11-30', expect.anything()));
    expect(screen.getByTestId('team-clamped')).toHaveTextContent(TEAM_CLAMP_WARNING);
    expect(
      await screen.findByRole('button', { name: '31 Aug to 30 Nov 2026, days in Asia/Kolkata, time range' }),
    ).toBeInTheDocument();
    // A later pick within the bound clears the warning.
    fireEvent.click(screen.getByRole('button', { name: /time range$/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Last 7 days/ }));
    await waitFor(() => expect(h.activity).toHaveBeenLastCalledWith('now-7d', expect.anything()));
    expect(screen.queryByTestId('team-clamped')).toBeNull();
  });

  it('lists the ranges as plain words in two columns, never the date math (UIX-R-8)', async () => {
    renderPage();
    await screen.findByTestId('team-kpis');
    fireEvent.click(screen.getByRole('button', { name: /time range$/ }));
    const quick = await screen.findByRole('group', { name: 'Quick ranges' });
    const calendar = screen.getByRole('group', { name: 'Calendar ranges' });
    expect(within(quick).getAllByRole('button').map((b) => b.textContent)).toEqual(['Last 7 days', 'Last 30 days']);
    expect(within(calendar).getAllByRole('button').map((b) => b.textContent)).toEqual(['Today', 'Yesterday']);
    const menu = screen.getByRole('dialog', { name: 'Time range' });
    expect(menu.textContent).not.toMatch(/now[-/]/);
    // A calendar pick still sends the server's day token.
    fireEvent.click(within(calendar).getByRole('button', { name: 'Yesterday' }));
    await waitFor(() => expect(h.activity).toHaveBeenLastCalledWith('yesterday', expect.anything()));
  });

  it('opens the range its link names and keeps a picked range in the hash (UIX 6)', async () => {
    // As the registry renders it: the route's `range` opt is the page's prop.
    function Routed() {
      return <TeamActivityPage range={useRoute().opts?.range} />;
    }
    window.location.hash = '#/team?range=now-30d';
    const { unmount } = render(
      <TooltipProvider>
        <RouterProvider>
          <Routed />
        </RouterProvider>
      </TooltipProvider>,
    );
    await screen.findByTestId('team-kpis');
    expect(h.activity).toHaveBeenLastCalledWith('now-30d', expect.anything());
    fireEvent.click(screen.getByRole('button', { name: /time range$/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Last 7 days/ }));
    await waitFor(() => expect(h.activity).toHaveBeenLastCalledWith('now-7d', expect.anything()));
    expect(window.location.hash).toBe('#/team?range=now-7d');
    // Today, the default, leaves the hash bare.
    fireEvent.click(screen.getByRole('button', { name: /time range$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Today' }));
    await waitFor(() => expect(h.activity).toHaveBeenLastCalledWith('today', expect.anything()));
    expect(window.location.hash).toBe('#/team');
    // A link to another range (Back, Forward or a typed link) opens it.
    act(() => {
      window.location.hash = '#/team?range=yesterday';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await waitFor(() => expect(h.activity).toHaveBeenLastCalledWith('yesterday', expect.anything()));
    unmount();
    window.location.hash = '';
  });

  it('refuses a start after the end in the form', async () => {
    renderPage();
    await screen.findByTestId('team-kpis');
    await applyCustom('2026-11-30', '2026-11-01');
    expect(await screen.findByText('The start must be on or before the end.')).toBeInTheDocument();
  });

  it('names the SLA time zone only when it differs from the viewer zone', async () => {
    const { unmount } = renderPage();
    await screen.findByTestId('team-kpis');
    expect(screen.getByTestId('team-zone-line')).toHaveTextContent('Days are counted in Asia/Kolkata, the SLA time zone.');
    unmount();
    h.activity.mockResolvedValue(data('UTC'));
    renderPage();
    await screen.findByTestId('team-kpis');
    expect(screen.queryByTestId('team-zone-line')).toBeNull();
  });

  it('lists an event at 23:30 operator time under the operator day, and names the zone', async () => {
    // The day is this year's, so its cell reads "23 Nov" without a year: the clock is the
    // fixture's today (23 Nov in Asia/Kolkata, just after the event), only `Date`.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-23T18:15:00Z'));
    // The page's update time is built again on that clock, not the run's.
    h.activity.mockResolvedValue(data('Asia/Kolkata'));
    renderPage();
    await screen.findByTestId('team-kpis');
    fireEvent.click(screen.getByRole('button', { name: 'Open the activity of zoe' }));
    const sheet = await screen.findByTestId('team-person-sheet');
    // The per-day table counts the 23rd in Asia/Kolkata; the event reads 23 Nov, 23:30 there.
    expect(within(sheet).getByText('Days in Asia/Kolkata.')).toBeInTheDocument();
    expect(within(sheet).getByRole('cell', { name: '23 Nov' })).toBeInTheDocument();
    expect(await within(sheet).findByText('23 Nov, 23:30')).toBeInTheDocument();
    expect(within(sheet).getByText('Times in Asia/Kolkata.')).toBeInTheDocument();
    // An inspector: the sheet carries the kind.
    expect(sheet).toHaveAttribute('data-sheet-kind', 'inspector');
  });
});

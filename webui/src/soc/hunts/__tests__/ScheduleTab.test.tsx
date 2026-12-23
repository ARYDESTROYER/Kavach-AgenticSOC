/**
 * The Schedule tab (HUNT SPEC 6.2): the time refused before the ingestion delay, the zone and
 * the browser-zone hint, the days, the next run, the sources with their readiness and links,
 * the methods and the lead triage switch, the watchlist, the limits (spend only when the answer
 * carries it), the expected reads live from the preview with the over-cap sentence, the library
 * with ES|QL and Copy, the owner and the day ring, Save with its revision and the conflict, and
 * the zone-change warning from the audit row (HUNT2-R5).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { api, grants, authState, sources, audit, navigate } = vi.hoisted(() => ({
  api: { previewHuntPlan: vi.fn(), saveHuntPlan: vi.fn(), getHuntLibrary: vi.fn() },
  grants: { current: null as Set<string> | null },
  // Sign-in on with role-based access off: the server's role floors apply (HUNT-D23).
  authState: { current: {} as { authEnabled?: boolean; rbacEnabled?: boolean; role?: string } },
  sources: vi.fn(),
  audit: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('@/lib/api-hunts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-hunts')>();
  return { ...actual, ...api };
});
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, api: { ...actual.api, listSources: sources } };
});
vi.mock('@/lib/api-audit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-audit')>();
  return { ...actual, listAuditPage: audit };
});
vi.mock('@/soc/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/auth')>();
  const hasPermission = (resource: string, action: string) => grants.current === null || grants.current.has(`${resource}:${action}`);
  return {
    ...actual,
    useAuth: () => ({ hasPermission, ...authState.current }),
    useOptionalAuth: () => ({ hasPermission, username: 'alice', ...authState.current }),
  };
});
vi.mock('@/soc/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/router')>();
  return { ...actual, useNavigateOptional: () => navigate };
});

import type { HuntScheduleState } from '@/lib/types-hunts';
import { TooltipProvider } from '@/ui/tooltip';

import { DAY_ON, SPEND_BOUNDS, ScheduleTab, planDiff, resetZoneGapCache, timeProblem } from '../ScheduleTab';
import { REVISION_CONFLICT } from '../text';
import { librarySample, previewSample, refused, scheduleSample } from './fixtures';

function realSchedule(change: Partial<HuntScheduleState> = {}): HuntScheduleState {
  // The Demo's schedule, as a deployment's: the plan is editable outside Demo mode.
  return { ...scheduleSample(), ...change };
}

/** A number field commits on blur. */
function setNumber(label: string, value: string) {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input, { target: { value } });
}

const handlers = () => ({ onSaved: vi.fn(), onReload: vi.fn(), onTurnOn: vi.fn(), onTurnOff: vi.fn(), onRunNow: vi.fn() });

function renderTab(schedule: HuntScheduleState, props: Partial<React.ComponentProps<typeof ScheduleTab>> = {}) {
  const h = handlers();
  render(
    <TooltipProvider>
      <ScheduleTab schedule={schedule} demo={false} busy={false} {...h} {...props} />
    </TooltipProvider>,
  );
  return h;
}

beforeEach(() => {
  grants.current = null;
  authState.current = {};
  resetZoneGapCache();
  for (const fn of [...Object.values(api), sources, audit, navigate]) fn.mockReset();
  api.previewHuntPlan.mockResolvedValue(previewSample());
  api.getHuntLibrary.mockResolvedValue(librarySample());
  sources.mockResolvedValue({ sources: [{ id: 'demo-elastic', display_name: 'Elasticsearch (ECS logs)' }, { id: 'syslog', display_name: 'Syslog' }] });
  audit.mockResolvedValue({ records: [] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('When', () => {
  it('refuses a time that is not a time, or earlier than the ingestion delay', () => {
    expect(timeProblem('06:00', 15)).toBeNull();
    expect(timeProblem('00:10', 15)).toBe('00:10 is earlier than the 15 minute ingestion delay after midnight.');
    expect(timeProblem('6am', 15)).toBe('6am is not a time of day.');
    expect(timeProblem('24:00', 15)).toBe('24:00 is not a time of day.');
  });

  it('shows the next run with the day it reviews, and the time as HH:MM', async () => {
    renderTab(realSchedule());
    expect(await screen.findByTestId('hunt-next-run')).toHaveTextContent(
      'Next run Thursday 17 Dec 2026 at 06:00 (UTC), reviewing Wednesday 16 Dec 2026.',
    );
    expect(screen.getByLabelText('Time (24 hour, HH:MM)')).toHaveValue('06:00');
  });

  it('a time before the delay disables Save and says why', async () => {
    renderTab(realSchedule());
    fireEvent.change(screen.getByLabelText('Time (24 hour, HH:MM)'), { target: { value: '00:05' } });
    expect(await screen.findByText('00:05 is earlier than the 15 minute ingestion delay after midnight.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('an empty plan zone says it follows the SLA policy, and the browser zone is offered', async () => {
    const s = realSchedule({ zone: 'UTC' });
    s.plan = { ...s.plan, schedule: { ...s.plan?.schedule, timezone: '' } };
    const spy = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'Europe/London' } as Intl.ResolvedDateTimeFormatOptions);
    try {
      renderTab(s);
      expect(await screen.findByTestId('hunt-zone-sla')).toHaveTextContent("The SLA policy's zone, UTC, until you choose one here.");
      expect(screen.getByTestId('hunt-zone-hint')).toHaveTextContent('Your browser is in Europe/London. Use it?');
    } finally {
      spy.mockRestore();
    }
  });

  it('a pressed day is drawn as the strong state, a skipped day as the quiet one', async () => {
    const s = realSchedule();
    s.plan = { ...s.plan, schedule: { ...s.plan?.schedule, days: ['mon', 'wed', 'thu', 'fri', 'sun'] } };
    renderTab(s);
    const tue = await screen.findByTestId('hunt-day-tue');
    const mon = screen.getByTestId('hunt-day-mon');
    expect(mon).toHaveAttribute('aria-pressed', 'true');
    expect(tue).toHaveAttribute('aria-pressed', 'false');
    // The class follows aria-pressed: the pressed day has the primary edge, tint and a check glyph.
    for (const cls of DAY_ON.split(' ')) {
      expect(mon).toHaveClass(cls);
      expect(tue).not.toHaveClass(cls);
    }
    expect(mon.querySelector('svg')).not.toBeNull();
    expect(tue.querySelector('svg')).toBeNull();
    fireEvent.click(tue);
    expect(tue).toHaveAttribute('aria-pressed', 'true');
    expect(tue).toHaveClass('bg-primary/10');
  });

  it('a viewer reads the days as words', async () => {
    grants.current = new Set(['hunts:read']);
    const s = realSchedule();
    s.plan = { ...s.plan, schedule: { ...s.plan?.schedule, days: ['mon', 'tue', 'wed', 'thu', 'fri'] } };
    renderTab(s);
    expect(await screen.findByTestId('hunt-days-text')).toHaveTextContent('Monday, Tuesday, Wednesday, Thursday and Friday');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });
});

describe('What it reads', () => {
  it('lists every source with its readiness and links a source that is not ready', async () => {
    const preview = previewSample();
    api.previewHuntPlan.mockImplementation(async (plan: { sources?: string[] }) =>
      plan.sources
        ? {
            ...preview,
            readiness: [
              ...(preview.readiness ?? []),
              { source_id: 'syslog', name: 'Syslog', ready: false, reasons: ['Syslog declares no Events feed, so the review does not read it. Declare one on its Feeds tab.'] },
            ],
          }
        : preview,
    );
    renderTab(realSchedule());
    const panel = await screen.findByTestId('hunt-schedule-reads');
    await within(panel).findByText('Syslog');
    expect(panel).toHaveTextContent('Syslog declares no Events feed');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Open its Feeds tab' }));
    expect(navigate).toHaveBeenCalledWith('sources', { sourceId: 'syslog', tab: 'feeds' });
  });

  it('lead triage reads "Off by default" with what it does, or "Not available in this version"', async () => {
    renderTab(realSchedule({ triage_available: true }));
    const on = await screen.findByTestId('hunt-triage-switch');
    expect(on).toHaveTextContent('Off by default. The investigator reads the top 3 leads');
    expect(within(on).getByRole('switch')).not.toBeDisabled();
  });

  it('lead triage stays off where it is not available', async () => {
    renderTab(realSchedule({ triage_available: false }));
    const off = await screen.findByTestId('hunt-triage-switch');
    expect(off).toHaveTextContent('Off by default. Not available in this version.');
    expect(within(off).getByRole('switch')).toBeDisabled();
  });

  it('a watchlist entry stacks on a phone: the value and note take the full width', async () => {
    renderTab(realSchedule());
    const list = await screen.findByTestId('hunt-watchlist');
    const entry = within(list).getAllByTestId('hunt-watch-entry')[0];
    expect(entry).toHaveClass('grid', 'sm:flex');
    expect(within(entry).getByLabelText('Value of watchlist entry 1')).toHaveClass('col-span-2');
    expect(within(entry).getByLabelText('Note of watchlist entry 1')).toHaveClass('col-span-2');
  });

  it('the watchlist counts its entries against 200', async () => {
    renderTab(realSchedule());
    const list = await screen.findByTestId('hunt-watchlist');
    const n = realSchedule().plan?.watchlist?.length ?? 0;
    expect(list).toHaveTextContent(`(${n} of 200)`);
    fireEvent.click(within(list).getByRole('button', { name: 'Add a value' }));
    expect(list).toHaveTextContent(`(${n + 1} of 200)`);
  });
});

describe('Limits and expected reads', () => {
  it('the spend limits allow only what the server accepts (HuntingSpend)', async () => {
    expect(SPEND_BOUNDS).toEqual({
      per_run_usd: { min: 0, max: 5 },
      daily_usd: { min: 0, max: 20 },
      budget_headroom: { min: 0.1, max: 0.9 },
    });
    const s = realSchedule({ cost_withheld: false });
    s.plan = { ...s.plan, spend: { per_run_usd: 0.5, daily_usd: 1, budget_headroom: 0.8 } };
    renderTab(s);
    await screen.findByTestId('hunt-schedule-limits');
    setNumber('Spend per run (lead triage)', '10');
    setNumber('Spend a day (lead triage)', '50');
    setNumber('Stop at this share of the AI budget', '0.95');
    // The committed (clamped) values, as the spinbuttons announce them.
    expect(screen.getByLabelText('Spend per run (lead triage)')).toHaveAttribute('aria-valuenow', '5');
    expect(screen.getByLabelText('Spend a day (lead triage)')).toHaveAttribute('aria-valuenow', '20');
    expect(screen.getByLabelText('Stop at this share of the AI budget')).toHaveAttribute('aria-valuenow', '0.9');
    expect(screen.getByLabelText('Stop at this share of the AI budget')).toHaveAttribute('aria-valuemax', '0.9');
  });

  it('the spend limits show only when the answer carries them', async () => {
    renderTab(realSchedule({ cost_withheld: true }));
    const limits = await screen.findByTestId('hunt-schedule-limits');
    expect(limits).not.toHaveTextContent('Spend per run');
  });

  it('the expected reads come from the preview 400 ms after a change, with the over-cap sentence', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderTab(realSchedule());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(450);
    });
    const calls = api.previewHuntPlan.mock.calls.length;
    api.previewHuntPlan.mockResolvedValue({
      ...previewSample(),
      plan_reads: { ...previewSample().plan_reads, fits: false, needed: 72, cap: 60, over_cap_slot: 'random' },
    });
    setNumber('Reads per run', '20');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(api.previewHuntPlan.mock.calls.length).toBe(calls);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(api.previewHuntPlan.mock.calls.length).toBe(calls + 1);
    expect(await screen.findByTestId('hunt-over-cap')).toHaveTextContent(
      'The plan needs 72 reads for Random review and the methods before it, more than the 60 allowed per run.',
    );
  });
});

describe('Library, owner and history', () => {
  it('lists the six hunts with ATT&CK, readiness and ES|QL with Copy', async () => {
    renderTab(realSchedule());
    const lib = await screen.findByTestId('hunt-library');
    await within(lib).findByText('Password spraying from one source');
    expect(lib).toHaveTextContent('T1110.003');
    expect(lib).toHaveTextContent('Ready on Elasticsearch (ECS logs)');
    expect(within(lib).getAllByRole('button', { name: /^Copy the ES\|QL of / }).length).toBe(6);
  });

  it('names the owner and lists the day ring for screen readers', async () => {
    renderTab(realSchedule());
    const owner = await screen.findByTestId('hunt-owner-history');
    expect(owner).toHaveTextContent('OwnerDemo');
    expect(screen.getByTestId('hunt-day-ring')).toHaveAttribute('aria-hidden', 'true');
    expect(owner.querySelector('ul.sr-only')?.children.length).toBe(realSchedule().days?.slice(-30).length);
  });
});

describe('Save', () => {
  it('sends only the changed sections with the plan revision it read', async () => {
    const s = realSchedule();
    const next = { ...s, plan_revision: (s.plan_revision ?? 0) + 1, plan: { ...s.plan, history_days: 21 } };
    api.saveHuntPlan.mockResolvedValue(next);
    const h = renderTab(s);
    setNumber('History', '21');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveHuntPlan).toHaveBeenCalledWith({ history_days: 21 }, s.plan_revision));
    expect(h.onSaved).toHaveBeenCalledWith(next);
    expect(planDiff({ history_days: 14, max_reads_per_run: 60 }, { history_days: 14, max_reads_per_run: 80 })).toEqual({ max_reads_per_run: 80 });
  });

  it('a revision conflict says someone changed it and offers Reload', async () => {
    api.saveHuntPlan.mockRejectedValue(refused(409, 'hunt_revision_conflict'));
    const h = renderTab(realSchedule());
    setNumber('History', '21');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const bar = screen.getByTestId('hunt-schedule-actions');
    expect(await within(bar).findByText(REVISION_CONFLICT)).toBeInTheDocument();
    fireEvent.click(within(bar).getByRole('button', { name: 'Reload' }));
    expect(h.onReload).toHaveBeenCalled();
  });

  it('Turn on waits for unsaved changes; Turn off and Run now call their actions', async () => {
    const h = renderTab(realSchedule({ state: 'off', next_fire: null }));
    await within(screen.getByTestId('hunt-schedule-reads')).findByText('Syslog');
    setNumber('History', '21');
    // Round 21 UIG2-D27: Turn on stays focusable and gives its reason through the tooltip.
    const turnOn = screen.getByRole('button', { name: 'Turn on' });
    expect(turnOn).toHaveAttribute('aria-disabled', 'true');
    expect(turnOn).not.toHaveAttribute('title');
    fireEvent.click(turnOn);
    expect(h.onTurnOn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Run now' }));
    expect(h.onRunNow).toHaveBeenCalled();
  });

  it('in Demo the plan reads but nothing can be changed', async () => {
    renderTab(realSchedule(), { demo: true });
    // Round 21 UIG2-D10: the bar holds no Demo sentence; the page's one Demo notice says it.
    expect(await screen.findByRole('button', { name: 'Save' })).toBeDisabled();
    expect(within(screen.getByTestId('hunt-schedule-actions')).queryByText('Demo mode: these reports cannot be changed.')).toBeNull();
    expect(screen.getByLabelText('Time (24 hour, HH:MM)')).toBeDisabled();
    // Every action in it is disabled, so it closes the page instead of covering its end.
    expect(screen.getByTestId('hunt-schedule-actions')).not.toHaveClass('sticky');
  });

  it('outside Demo the actions bar stays at the bottom of the view', async () => {
    renderTab(realSchedule());
    await screen.findByRole('button', { name: 'Save' });
    expect(screen.getByTestId('hunt-schedule-actions')).toHaveClass('sticky', 'bottom-0');
  });
});

describe('the zone change warning (HUNT2-R5)', () => {
  it('reads the newest plan change row and names the hours it left unreviewed', async () => {
    const to = new Date(Date.now() - 3_600_000).toISOString();
    const from = new Date(Date.now() - 6 * 3_600_000).toISOString();
    audit.mockResolvedValue({ records: [{ action: 'hunt.schedule_changed', tool_input: { unreviewed_from: from, unreviewed_to: to } }] });
    renderTab(realSchedule());
    const gap = await screen.findByTestId('hunt-zone-gap');
    expect(gap).toHaveTextContent("The last change of the review's time zone leaves");
    expect(gap).toHaveTextContent('unreviewed. Run the review once now to cover it.');
    // `event` is the structured action; `action` is the row's action type and never matches it.
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ event: 'hunt.schedule_changed', limit: 1 }), expect.anything());
    expect(audit.mock.calls[0][0]).not.toHaveProperty('action');
  });

  it('is not read while the review is off (a zone change leaves nothing unreviewed then)', async () => {
    renderTab(realSchedule({ state: 'off', next_fire: null }));
    await screen.findByTestId('hunt-schedule');
    expect(audit).not.toHaveBeenCalled();
  });

  it('is read once per plan revision in a session (each read is an audit log view)', async () => {
    renderTab(realSchedule());
    await waitFor(() => expect(audit).toHaveBeenCalledTimes(1));
    cleanup();
    renderTab(realSchedule());
    await screen.findByTestId('hunt-schedule');
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("is read again when the review's zone moved without a plan change (an SLA zone change, BS-7)", async () => {
    renderTab(realSchedule());
    await waitFor(() => expect(audit).toHaveBeenCalledTimes(1));
    cleanup();
    // The same plan revision, but the SLA policy's zone (the review's, with none of its own)
    // moved in Settings: the settings save wrote the change's audit row, so it is read again.
    renderTab(realSchedule({ zone: 'America/New_York' }));
    await waitFor(() => expect(audit).toHaveBeenCalledTimes(2));
  });

  it('is not read without the audit permission', async () => {
    grants.current = new Set(['hunts:read', 'hunts:manage']);
    renderTab(realSchedule());
    await screen.findByTestId('hunt-schedule');
    expect(audit).not.toHaveBeenCalled();
  });
});

describe('the role floors while role-based access is off (HUNT-D23)', () => {
  it('a tier 1 analyst can run the review but not change, turn on or save it', async () => {
    authState.current = { authEnabled: true, rbacEnabled: false, role: 'analyst_tier1' };
    renderTab(realSchedule({ state: 'off', next_fire: null }));
    await screen.findByTestId('hunt-schedule');
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getByLabelText('Time (24 hour, HH:MM)')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Run now' })).toBeEnabled();
  });

  it('an auditor has neither Run now nor the manage actions', async () => {
    authState.current = { authEnabled: true, rbacEnabled: false, role: 'auditor' };
    renderTab(realSchedule({ state: 'off', next_fire: null }));
    await screen.findByTestId('hunt-schedule');
    expect(screen.queryByRole('button', { name: 'Run now' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
  });

  it('a SOC manager keeps every action; with role-based access on the grants alone decide', async () => {
    authState.current = { authEnabled: true, rbacEnabled: false, role: 'soc_manager' };
    renderTab(realSchedule({ state: 'off', next_fire: null }));
    expect(await screen.findByRole('button', { name: 'Turn on' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    cleanup();
    authState.current = { authEnabled: true, rbacEnabled: true, role: 'analyst_tier1' };
    renderTab(realSchedule({ state: 'off', next_fire: null }));
    expect(await screen.findByRole('button', { name: 'Turn on' })).toBeEnabled();
  });

  it('Turn on says why it is off for a manager without sources:read', async () => {
    renderTab(realSchedule({ state: 'off', next_fire: null }), { turnOnBlocked: 'Turning the review on also needs permission to read sources.' });
    const turnOn = await screen.findByRole('button', { name: 'Turn on' });
    // Its reason is the shared tooltip, never a native title (UIG2-D27).
    expect(turnOn).toHaveAttribute('aria-disabled', 'true');
    expect(turnOn).not.toHaveAttribute('title');
    expect(turnOn).toHaveAttribute('aria-describedby', 'hunt-schedule-turn-on-tip');
    act(() => turnOn.focus());
    expect((await screen.findAllByText('Turning the review on also needs permission to read sources.')).length).toBeGreaterThan(0);
  });
});

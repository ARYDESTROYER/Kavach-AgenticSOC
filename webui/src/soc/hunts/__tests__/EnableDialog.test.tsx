/**
 * The enable flow (HUNT SPEC 6.4, R20-D3): the dialog says when it runs and where, about how
 * many reads and at most how many, that it never closes a case or sends a log value outside,
 * who becomes its owner, and when the first review runs; each source reads "Tested {date}:
 * Ready" or links to its Test tab with the confirm off and its reason; "Turn on" is one click
 * with both revisions; "Run once now (optional)" starts a manual run; focus returns on close.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { api, grants, report, navigate } = vi.hoisted(() => ({
  api: { enableHuntSchedule: vi.fn(), runHuntNow: vi.fn() },
  grants: { current: null as Set<string> | null },
  report: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('@/lib/api-hunts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-hunts')>();
  return { ...actual, ...api };
});
vi.mock('@/lib/api-sources', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-sources')>();
  return { ...actual, getSourceTestReport: report };
});
vi.mock('@/soc/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/auth')>();
  const hasPermission = (resource: string, action: string) => grants.current === null || grants.current.has(`${resource}:${action}`);
  return { ...actual, useAuth: () => ({ hasPermission }), useOptionalAuth: () => ({ hasPermission, username: 'alice' }) };
});
vi.mock('@/soc/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/router')>();
  return { ...actual, useNavigateOptional: () => navigate };
});

import type { HuntScheduleState } from '@/lib/types-hunts';

import { EnableDialog, enableSentence } from '../EnableDialog';
import { refused, scheduleSample } from './fixtures';

function offSchedule(change: Partial<HuntScheduleState> = {}): HuntScheduleState {
  return { ...scheduleSample(), state: 'off', next_fire: null, state_revision: 7, plan_revision: 3, ...change };
}

function renderDialog(schedule: HuntScheduleState) {
  const onEnabled = vi.fn();
  const onOpenChange = vi.fn();
  const opener = document.createElement('button');
  document.body.appendChild(opener);
  render(<EnableDialog open schedule={schedule} onEnabled={onEnabled} onOpenChange={onOpenChange} returnFocusRef={{ current: opener }} />);
  return { onEnabled, onOpenChange, opener };
}

// I43: the dialog reads each source's last test through a lazily loaded module. Load it once
// before the file, so a case's one second wait for the test line never covers its first, cold
// load.
beforeAll(async () => {
  await import('@/lib/api-sources');
});

beforeEach(() => {
  grants.current = null;
  for (const fn of [...Object.values(api), report, navigate]) fn.mockReset();
  report.mockResolvedValue({ finished_at: '2026-12-15T09:30:00Z' });
});

describe('what the dialog says (6.4)', () => {
  it('names the time and zone, the sources, the reads, the promises, the owner and the first run', () => {
    const now = Date.parse('2026-12-16T10:00:00Z');
    expect(enableSentence(offSchedule(), now)).toBe(
      "Every day at 06:00 (UTC) this reads the previous day's event logs on Elasticsearch (ECS logs): about 10 reads, at most 60. " +
        'It never closes a case or sends a log value outside. You become its owner, and reads are audited as made for you. ' +
        'The first review runs Thursday 17 Dec 2026 at 06:00 (UTC).',
    );
  });

  it('an empty plan zone is named by the schedule (the SLA policy zone), never "()"', () => {
    const s = offSchedule({ zone: 'Europe/London' });
    s.plan = { ...s.plan, schedule: { ...s.plan?.schedule, timezone: '' } };
    const text = enableSentence(s, Date.parse('2026-12-16T10:00:00Z'));
    expect(text).toContain('Every day at 06:00 (Europe/London)');
    expect(text).not.toContain('()');
  });

  it('before a source is chosen it counts no reads', () => {
    const text = enableSentence(offSchedule({ readiness: [] }));
    expect(text).toContain("the previous day's event logs on the sources you choose, at most 60 reads a run.");
  });

  it('a tested source reads "Tested {date}: Ready", and the methods say which fields they read', async () => {
    renderDialog(offSchedule());
    const source = await screen.findByTestId('hunt-enable-source');
    await waitFor(() => expect(source).toHaveTextContent('Tested 15 Dec 2026: Ready'));
    const dialog = screen.getByTestId('hunt-enable-dialog');
    expect(dialog).toHaveTextContent('First-seen pairs: user.name with source.ip on sign-ins, and user.name with host.name');
  });
});

describe('the one click (R20-D3)', () => {
  it('Turn on sends both revisions and closes', async () => {
    const next = { ...offSchedule(), state: 'on' as const };
    api.enableHuntSchedule.mockResolvedValue(next);
    const { onEnabled, onOpenChange } = renderDialog(offSchedule());
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(api.enableHuntSchedule).toHaveBeenCalledWith(7, 3));
    expect(onEnabled).toHaveBeenCalledWith(next);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('a source that is not tested keeps Turn on off, with the reason and a link to its Test tab', async () => {
    const s = offSchedule({
      readiness: [{ source_id: 'siem', name: 'SIEM', ready: false, reasons: ['Test this source first.'] }],
    });
    const { onOpenChange } = renderDialog(s);
    expect(screen.getByRole('button', { name: 'Turn on' })).toBeDisabled();
    expect(screen.getByTestId('hunt-enable-blocked')).toHaveTextContent('Test each source first.');
    fireEvent.click(screen.getByRole('button', { name: 'Test this source first' }));
    expect(navigate).toHaveBeenCalledWith('sources', { sourceId: 'siem', tab: 'test' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('a plan over the read limit keeps Turn on off', () => {
    const s = offSchedule();
    s.plan_reads = { ...s.plan_reads, fits: false };
    renderDialog(s);
    expect(screen.getByTestId('hunt-enable-blocked')).toHaveTextContent('The plan needs more reads than the review allows per run.');
  });

  it('a refused enable shows the server sentence', async () => {
    api.enableHuntSchedule.mockRejectedValue(refused(409, 'hunt_source_not_ready', 'SIEM has not passed a source test.'));
    renderDialog(offSchedule());
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('SIEM has not passed a source test.');
  });

  it('Run once now (optional) starts a manual run without turning the review on', async () => {
    api.runHuntNow.mockResolvedValue({ run_id: 'hunt-0123456789ab', job_id: 'j' });
    renderDialog(offSchedule());
    fireEvent.click(screen.getByRole('button', { name: 'Run once now (optional)' }));
    await waitFor(() => expect(api.runHuntNow).toHaveBeenCalled());
    expect(api.enableHuntSchedule).not.toHaveBeenCalled();
  });

  it('before a source is chosen, Run once now waits with Turn on', () => {
    renderDialog(offSchedule({ readiness: [] }));
    expect(screen.getByRole('button', { name: 'Run once now (optional)' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Turn on' })).toBeDisabled();
    expect(screen.getByTestId('hunt-enable-blocked')).toHaveTextContent('Choose at least one source that holds event logs.');
  });

  it('without the right to run, Run once now is not offered', () => {
    grants.current = new Set(['hunts:read', 'hunts:manage']);
    renderDialog(offSchedule());
    expect(screen.queryByRole('button', { name: 'Run once now (optional)' })).toBeNull();
    expect(report).not.toHaveBeenCalled();
  });

  it('the time limit sentence when the plan may reach it', () => {
    const s = offSchedule();
    s.plan_reads = { ...s.plan_reads, may_hit_time_limit: true };
    renderDialog(s);
    expect(within(screen.getByTestId('hunt-enable-dialog')).getByText('The run may stop at its 30 minute limit before every read is made.')).toBeInTheDocument();
  });
});

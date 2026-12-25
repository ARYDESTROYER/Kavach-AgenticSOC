/**
 * The Health section (HEALTH SPEC 6, A33, A36, A38 to A42, A44, A49): the status panel, the
 * subsystem strip, the eight groups and their states, polling and the verdict announcement,
 * restarts and a second process, Demo mode and the daily event review's schedule. The read
 * is mocked with the part 1 samples; the viewer's grants are a set.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { readMock, grants } = vi.hoisted(() => ({
  readMock: vi.fn(),
  grants: { current: null as Set<string> | null },
}));

vi.mock('@/lib/api-health', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-health')>();
  return { ...actual, getRuntimeHealth: readMock, getHealthSupport: vi.fn() };
});

vi.mock('@/soc/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/auth')>();
  const hasPermission = (resource: string, action: string) =>
    grants.current === null || grants.current.has(`${resource}:${action}`);
  return { ...actual, useAuth: () => ({ hasPermission }), useOptionalAuth: () => ({ hasPermission }) };
});

import { ApiError } from '@/lib/api';
import type { RuntimeHealth } from '@/lib/types-health';
import { TooltipProvider } from '@/ui/tooltip';

import HealthSection from '../HealthSection';
import { NO_TRACKING, trackInstance } from '../useRuntimeHealth';
import { check, demoSample, healthySample, realSample, withChecks } from './fixtures';

function renderSection() {
  return render(
    <TooltipProvider>
      <HealthSection />
    </TooltipProvider>,
  );
}

async function loaded() {
  return screen.findByTestId('health-verdict');
}

// I43: the section draws its figures only once its groups, a second chunk, have loaded. Load
// it once before the file, so a case's one second wait for the verdict never covers its first,
// cold load.
beforeAll(async () => {
  await import('@/soc/health/HealthGroups');
});

beforeEach(() => {
  grants.current = null;
  readMock.mockReset();
  window.localStorage.clear();
  window.location.hash = '#/settings?s=health';
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the status panel (A33)', () => {
  it('shows the verdict, the sentence, each problem in the Console words, the notes and what was not measured', async () => {
    readMock.mockResolvedValue(realSample());
    renderSection();
    expect((await loaded()).textContent).toBe('Degraded');
    expect(screen.getByTestId('health-sentence').textContent).toBe('4 checks need attention. 1 could not be measured.');
    const problems = within(screen.getByRole('list', { name: 'Problems' })).getAllByRole('listitem');
    expect(problems).toHaveLength(4);
    expect(problems[2].textContent).toContain('1 source is failing to collect');
    expect(problems[2].textContent).toContain('The first reason: The key was rejected (HTTP 401).');
    expect(problems[2].textContent).toMatch(/Since 16 Dec 2026, \d\d:\d\d UTC/);
    expect(problems[3].textContent).toContain('Threshold tuning is failing');
    expect(problems[3].textContent).toContain('It has not succeeded since this server started.');
    // A data onset reads Since, an observed one Noticed.
    expect(problems[1].textContent).toContain('Noticed');
    // The server's own sentences (UTC) never reach the page.
    expect(document.body.textContent).not.toContain('server title');
    const notes = within(screen.getByRole('list', { name: 'Notes' })).getAllByRole('listitem');
    expect(notes).toHaveLength(4);
    expect(screen.getByTestId('health-not-measured').textContent).toBe(
      'Not measured: Event loop delay (the event loop monitor is not running in this process).',
    );
    expect(screen.getByRole('heading', { name: 'Status', level: 3 })).toBeInTheDocument();
  });

  it('collapses notes past four behind a disclosure', async () => {
    const h = realSample();
    h.summary.checks = [
      ...h.summary.checks,
      check({ id: 'jobs_failed', key: 'jobs_failed', severity: 'note', section: 'background', args: { count: 2 } }),
    ];
    readMock.mockResolvedValue(h);
    renderSection();
    await loaded();
    const more = screen.getByRole('button', { name: 'Show 1 more note' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    const list = document.getElementById(more.getAttribute('aria-controls') as string) as HTMLElement;
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    fireEvent.click(more);
    expect(screen.getByRole('button', { name: 'Show fewer notes' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
  });

  it('reads Healthy with every check passed', async () => {
    readMock.mockResolvedValue(healthySample());
    renderSection();
    expect((await loaded()).textContent).toBe('Healthy');
    expect(screen.queryByRole('list', { name: 'Problems' })).toBeNull();
  });
});

describe('the subsystem strip (A36)', () => {
  it('has eight tiles in section order with their states', async () => {
    readMock.mockResolvedValue(realSample());
    renderSection();
    await loaded();
    const strip = screen.getByRole('group', { name: 'Health by subsystem' });
    const tiles = within(strip).getAllByRole('button');
    expect(tiles.map((t) => t.textContent?.split(/(OK|Needs attention|Not measured|Failed|Hidden)/)[0])).toEqual([
      'Application',
      'State store',
      'Sources',
      'AI and models',
      'Background work',
      'Live updates',
      'Caches',
      'Audit trail',
    ]);
    expect(tiles[0].textContent).toContain('Not measured');
    expect(tiles[2].textContent).toContain('Needs attention');
  });

  it('only a Failed tile carries tone, and a Hidden tile is not a button', async () => {
    const h = withChecks(realSample(), [check({ id: 'store_unreachable', section: 'store', severity: 'unhealthy' })], 'unhealthy');
    h.summary.sections = h.summary.sections.map((s) =>
      s.id === 'store' ? { ...s, state: 'failed' } : s.id === 'audit' ? { ...s, state: 'hidden' } : s,
    );
    h.audit = null;
    readMock.mockResolvedValue(h);
    renderSection();
    await loaded();
    const strip = screen.getByRole('group', { name: 'Health by subsystem' });
    expect(within(strip).getAllByRole('button')).toHaveLength(7);
    const failed = strip.querySelector('[data-health-state="failed"]') as HTMLElement;
    expect(failed.className).toContain('text-critical-text');
    expect(strip.querySelectorAll('.text-critical-text')).toHaveLength(1);
    expect(strip.textContent).toContain('Not shown to your role');
  });

  it('a tile moves focus to its group, which a screen reader names', async () => {
    readMock.mockResolvedValue(realSample());
    renderSection();
    await loaded();
    const strip = screen.getByRole('group', { name: 'Health by subsystem' });
    fireEvent.click(within(strip).getAllByRole('button')[1]);
    const group = document.getElementById('health-store') as HTMLElement;
    expect(document.activeElement).toBe(group);
    expect(group).toHaveAttribute('role', 'group');
    expect(group).toHaveAccessibleName('State store');
  });

  it('a View link scrolls to its group in place and focuses it', async () => {
    readMock.mockResolvedValue(realSample());
    renderSection();
    await loaded();
    const view = screen.getByRole('link', { name: 'View State store' });
    fireEvent.click(view);
    expect(document.activeElement).toBe(document.getElementById('health-store'));
  });
});

describe('the groups (A38)', () => {
  it('renders every group with its state word in the title row', async () => {
    readMock.mockResolvedValue(realSample());
    renderSection();
    await loaded();
    for (const [id, word] of [
      ['application', 'Not measured'],
      ['store', 'Needs attention'],
      ['sources', 'Needs attention'],
      ['realtime', 'OK'],
      ['audit', 'OK'],
    ] as const) {
      expect(screen.getByTestId(`health-group-state-${id}`).textContent).toBe(word);
    }
    expect(screen.getByRole('table', { name: 'Sources' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Background workers' })).toBeInTheDocument();
    expect(screen.queryByTestId('health-restricted')).toBeNull();
  });

  it('a withheld group is not drawn and the restricted line names it; missing grants say so', async () => {
    const h = realSample();
    h.audit = null;
    h.sources.rows = null;
    h.background.workers = null;
    h.ai.providers = null;
    h.ai.runtime_provider = null;
    h.restricted = ['source_rows', 'providers', 'workers', 'audit'];
    h.summary.sections = h.summary.sections.map((s) => (s.id === 'audit' ? { ...s, state: 'hidden' } : s));
    readMock.mockResolvedValue(h);
    renderSection();
    await loaded();
    expect(document.getElementById('health-audit')).toBeNull();
    expect(screen.getByTestId('health-restricted').textContent).toBe(
      'Hidden for your role: Source list, Model providers, Background workers, Audit trail.',
    );
    expect(screen.getByText('The source list needs access to Sources.')).toBeInTheDocument();
    expect(screen.getByText('The worker list needs access to Automation.')).toBeInTheDocument();
    expect(within(document.getElementById('health-ai') as HTMLElement).getByText('No usable key')).toBeInTheDocument();
  });

  it('says so with no workers, no jobs and no pull sources', async () => {
    const h = healthySample();
    h.background.workers = [];
    h.background.jobs = { ...h.background.jobs, running: 0, queued: 0, failed_24h: 0, succeeded_24h: 0, partial_24h: 0, cancelled_24h: 0 };
    h.sources.collection = { ...h.sources.collection, paused_reason: null, pull_sources: 0 };
    readMock.mockResolvedValue(h);
    renderSection();
    await loaded();
    expect(screen.getByText('No background workers in this process.')).toBeInTheDocument();
    expect(screen.getByText('No jobs in the last 24 hours')).toBeInTheDocument();
    expect(screen.getByText('No pull sources · receivers collect on their own')).toBeInTheDocument();
  });

  it('reads the daily event review schedule in the viewer zone (A49)', async () => {
    const h = realSample();
    readMock.mockResolvedValue(h);
    renderSection();
    await loaded();
    const row = document.querySelector('[data-worker="daily_event_review"]') as HTMLElement;
    expect(row.textContent).toMatch(/Daily at 06:00 Europe\/London, next 17 Dec 2026, \d\d:\d\d UTC/);
  });

  it('a paused review whose owner left says so, and a raw cadence is never printed', async () => {
    const h = realSample();
    h.background.workers = [
      { id: 'daily_event_review', state: 'paused', paused_reason: 'owner_lost', cadence: 'other', scope: 'process' },
    ];
    readMock.mockResolvedValue(h);
    renderSection();
    await loaded();
    const row = document.querySelector('[data-worker="daily_event_review"]') as HTMLElement;
    expect(row.textContent).toContain('Its owner can no longer run it');
    expect(row.textContent).toContain('Custom schedule');
  });
});

describe('first load and failures (A39)', () => {
  it('shows the delayed loading box until the first reading', async () => {
    let resolve!: (h: RuntimeHealth) => void;
    readMock.mockReturnValue(new Promise<RuntimeHealth>((r) => (resolve = r)));
    renderSection();
    expect(screen.getByTestId('health-loading')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Copy diagnostics/ })).toBeDisabled();
    await act(async () => resolve(realSample()));
    expect(screen.queryByTestId('health-loading')).toBeNull();
  });

  it('a network failure with no figures reads Could not read health', async () => {
    readMock.mockRejectedValue(new ApiError(0, 'Cannot reach backend'));
    renderSection();
    expect(await screen.findByText('Could not read health')).toBeInTheDocument();
    expect(screen.getByText(/The backend did not answer/)).toBeInTheDocument();
    readMock.mockResolvedValue(realSample());
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await loaded();
  });

  it('a 503 health_unavailable says the reading could not be assembled', async () => {
    readMock.mockRejectedValue(new ApiError(503, 'unavailable', { detail: { code: 'health_unavailable' } }));
    renderSection();
    expect(await screen.findByText('Health could not be assembled. The backend recorded the error.')).toBeInTheDocument();
  });

  it('a failed refresh with figures on screen changes only the Checked line', async () => {
    readMock.mockResolvedValue(realSample());
    renderSection();
    await loaded();
    const section = screen.getByTestId('health-section');
    const before = section.querySelectorAll('*').length;
    readMock.mockRejectedValue(new ApiError(0, 'down'));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh health' }));
    await screen.findByText(/Refresh failed · figures from/);
    expect(screen.getByTestId('health-verdict').textContent).toBe('Degraded');
    // Only the Checked line's words changed: the same block count, give or take its parts.
    expect(Math.abs(section.querySelectorAll('*').length - before)).toBeLessThanOrEqual(6);
    expect(screen.getByTestId('health-checked').textContent).toMatch(/Refresh failed · figures from .*Try again/);
  });

  it('a planned update says the figures will return', async () => {
    const main = document.createElement('main');
    main.id = 'socMain';
    main.setAttribute('data-updating', 'true');
    document.body.appendChild(main);
    try {
      readMock.mockResolvedValueOnce(realSample()).mockRejectedValue(new ApiError(0, 'down'));
      renderSection();
      await loaded();
      fireEvent.click(screen.getByRole('button', { name: 'Refresh health' }));
      expect(
        await screen.findByText('Reconnecting after a planned update. Figures will return when the backend is back.'),
      ).toBeInTheDocument();
    } finally {
      main.remove();
    }
  });
});

describe('polling (A40) and the verdict announcement (A41)', () => {
  it('reads every 15 s while visible, stops while hidden, reads once on return', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    readMock.mockResolvedValue(realSample());
    renderSection();
    await loaded();
    expect(readMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(readMock).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(readMock).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(readMock).toHaveBeenCalledTimes(3);
  });

  it('a trend window change reads at once, and Day reads the hour trends too', async () => {
    readMock.mockResolvedValue(realSample());
    renderSection();
    await loaded();
    readMock.mockClear();
    fireEvent.click(screen.getByRole('radio', { name: 'Day' }));
    await waitFor(() => expect(readMock).toHaveBeenCalledWith('day', expect.anything()));
    expect(readMock).toHaveBeenCalledWith('hour', expect.anything());
    expect(window.localStorage.getItem('soc.health.trend-window')).toBe('day');
  });

  it('announces a verdict change once, and nothing on the first read or an unchanged one', async () => {
    readMock.mockResolvedValue(realSample());
    renderSection();
    await loaded();
    const live = screen.getByTestId('health-announcement');
    expect(live).toHaveAttribute('role', 'status');
    expect(live.textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh health' }));
    await waitFor(() => expect(readMock).toHaveBeenCalledTimes(2));
    expect(live.textContent).toBe('');
    readMock.mockResolvedValue(healthySample());
    fireEvent.click(screen.getByRole('button', { name: 'Refresh health' }));
    await waitFor(() => expect(live.textContent).toBe('Health changed to Healthy.'));
  });
});

describe('restarts and a second process (A42)', () => {
  const start = '2026-12-16T10:00:00+00:00';
  it('a replaced id that stays is a restart, never a second process', () => {
    let t = trackInstance(NO_TRACKING, 'aaaaaaaaaaaa', start, 0);
    t = trackInstance(t, 'bbbbbbbbbbbb', '2026-12-16T10:05:00+00:00', 15_000);
    t = trackInstance(t, 'bbbbbbbbbbbb', '2026-12-16T10:05:00+00:00', 30_000);
    expect(t.restartAt).toBe('2026-12-16T10:05:00+00:00');
    expect(t.alternatedAt).toBeNull();
  });

  it('ids that alternate within 5 minutes are a second process', () => {
    let t = trackInstance(NO_TRACKING, 'aaaaaaaaaaaa', start, 0);
    t = trackInstance(t, 'bbbbbbbbbbbb', start, 15_000);
    t = trackInstance(t, 'aaaaaaaaaaaa', start, 30_000);
    expect(t.alternatedAt).toBe(30_000);
    expect(t.restartAt).toBeNull();
  });

  it('shows the restart sentence, then the warning row when ids alternate', async () => {
    const a = realSample();
    const b = realSample();
    b.summary.instance = 'bbbbbbbbbbbb';
    b.summary.started_at = '2026-12-16T10:29:00+00:00';
    b.application.uptime_seconds = 30;
    readMock.mockResolvedValueOnce(a).mockResolvedValueOnce(b).mockResolvedValueOnce({ ...a, application: { ...a.application, uptime_seconds: 30 } });
    renderSection();
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh health' }));
    await waitFor(() => expect(screen.getByTestId('health-sentence').textContent).toMatch(/This server restarted at/));
    expect(document.querySelector('[data-health-problem="second_process"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh health' }));
    await screen.findByText('More than one backend process is answering');
    expect(screen.getByTestId('health-sentence').textContent).not.toMatch(/restarted/);
  });
});

describe('Demo mode (A44)', () => {
  it('names the split between the Demo and the real server', async () => {
    readMock.mockResolvedValue(demoSample());
    renderSection();
    await loaded();
    const notice = screen.getByTestId('health-demo').textContent ?? '';
    expect(notice).toBe(
      "Demo mode: Sources, model calls and investigations are the Demo's; its simulated spend is on the Cost page. The AI budget and spend, the server, store, API, cache, notifications and audit figures are real.",
    );
    // Review DEMO-4: the budget gate reads the real ledger, so spend is never listed among the
    // Demo's figures, and the notice names the AI budget and spend as real.
    const demosPart = notice.slice(0, notice.indexOf("are the Demo's"));
    expect(demosPart).not.toMatch(/spend/i);
    expect(notice).toMatch(/The AI budget and spend, .* are real\.$/);
    expect(screen.getByText('Ready (Demo)')).toBeInTheDocument();
  });
});

describe('provider names (review CX-10)', () => {
  it('names a provider by its display name in the AI group, never its raw id', async () => {
    readMock.mockResolvedValue(realSample());
    renderSection();
    await loaded();
    const ai = within(document.getElementById('health-ai') as HTMLElement);
    expect(ai.getByText('No usable key for OpenAI')).toBeInTheDocument();
    expect(ai.getByText(/^OpenAI completions · /)).toBeInTheDocument();
    expect(ai.queryByText(/\bopenai\b/)).toBeNull();
  });
});

describe('a deep link to a group (HEALTH SPEC 6.9)', () => {
  it('moves focus to the group once the figures arrive', async () => {
    window.location.hash = '#/settings?s=health&a=health-caches';
    readMock.mockResolvedValue(realSample());
    renderSection();
    await loaded();
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('health-caches')));
  });
});

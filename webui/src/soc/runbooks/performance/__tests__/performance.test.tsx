/**
 * Runbook Performance (Round 19 TRIAL, SPEC §5.5 and §5.3): the panel and its explanations,
 * against the seeded Demo's figures for a built-in runbook.
 *
 * Pins: nothing is read without `cases:read`; the window control reads again; row-level scope
 * and an error with Retry are said once; a p90 with fewer than ten completed runs reads "Not
 * yet" with the reason; the cohort line never compares with an empty cohort; every
 * explanation is server-computed with sourced inputs, singular counts read in the singular,
 * and a missing minute figure reads as words; no em or en dash and never the retired word.
 */
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

const mocks = vi.hoisted(() => ({ getRunbookPerformance: vi.fn() }));

vi.mock('@/lib/api-runbooks', () => ({ getRunbookPerformance: mocks.getRunbookPerformance }));

import { ApiError } from '@/lib/api';
import type { RunbookPerformance } from '@/lib/types-runbooks';
import { TooltipProvider } from '@/ui/tooltip';

import * as X from '../explain';
import { NO_CASES_TEXT, PerformancePanel, PerformanceView, SCOPE_TEXT } from '../PerformancePanel';
import { sample } from '../../trial/__tests__/samples';

expect.extend(toHaveNoViolations);

const DATA = sample<RunbookPerformance>('performance-brute-force-password-spray.json');

function data(over: Partial<RunbookPerformance> = {}): RunbookPerformance {
  return { ...structuredClone(DATA), ...over };
}

function wrap(node: ReactNode) {
  return render(<TooltipProvider>{node}</TooltipProvider>);
}

function words(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replace(/, explain/g, '');
}

beforeEach(() => {
  mocks.getRunbookPerformance.mockReset();
  mocks.getRunbookPerformance.mockResolvedValue(data());
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the Performance panel', () => {
  it('reads nothing without permission to read cases, and says so', () => {
    wrap(<PerformancePanel runbookId="brute-force-password-spray" canCases={false} />);
    expect(screen.getByText(NO_CASES_TEXT)).toBeTruthy();
    expect(mocks.getRunbookPerformance).not.toHaveBeenCalled();
  });

  it('reads the last 30 days, then the window chosen', async () => {
    wrap(<PerformancePanel runbookId="brute-force-password-spray" canCases />);
    await waitFor(() => expect(document.querySelector('[data-performance-panel="ready"]')).toBeTruthy());
    expect(mocks.getRunbookPerformance).toHaveBeenCalledWith('brute-force-password-spray', 'now-30d', expect.anything());
    fireEvent.click(screen.getByRole('radio', { name: '90 days' }));
    await waitFor(() => expect(mocks.getRunbookPerformance).toHaveBeenLastCalledWith('brute-force-password-spray', 'now-90d', expect.anything()));
  });

  it('says row-level scope once, with no figures', async () => {
    mocks.getRunbookPerformance.mockRejectedValue(new ApiError(409, 'scope', { detail: { code: 'runbook_scope_unsupported', message: 'Hidden.' } }));
    wrap(<PerformancePanel runbookId="r" canCases />);
    await waitFor(() => expect(document.querySelector('[data-performance-panel="scope"]')).toBeTruthy());
    expect(screen.getByText(SCOPE_TEXT)).toBeTruthy();
    expect(document.querySelector('[data-performance]')).toBeNull();
  });

  it('offers Retry after a failed read', async () => {
    mocks.getRunbookPerformance.mockRejectedValueOnce(new Error('offline'));
    wrap(<PerformancePanel runbookId="r" canCases />);
    const alert = await screen.findByRole('alert');
    mocks.getRunbookPerformance.mockResolvedValue(data());
    await act(async () => {
      fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    });
    await waitFor(() => expect(document.querySelector('[data-performance-panel="ready"]')).toBeTruthy());
  });
});

describe('the Performance figures', () => {
  it('says how many automatic runs were attached for people only (Round 21, R21-RBS 8.5)', () => {
    wrap(<PerformanceView data={data({ attached_people_only: 2 })} noneLive={false} />);
    const attached = document.querySelector('[data-performance-attached]') as HTMLElement;
    expect(words(attached)).toContain('2 for people only');
    const explained = X.explainAttached('rule', 5, false, 2);
    expect(explained.summary).toBe('5 runs were attached by an automatic match by the selection method. 2 of them were attached for people only.');
    expect(explained.inputs.map((i) => i.label)).toEqual(['Runs', 'For people only']);
  });

  it('adds no people-only line when there are none, or an older server says nothing', () => {
    wrap(<PerformanceView data={data({ attached_people_only: 0 })} noneLive={false} />);
    expect(words(document.querySelector('[data-performance-attached]'))).not.toContain('for people only');
  });

  it('reads a p90 below ten completed runs as Not yet, with the reason', () => {
    wrap(<PerformanceView data={data()} noneLive={false} />);
    const runs = document.querySelector('[data-performance-runs]') as HTMLElement;
    expect(words(runs)).toContain('Not yet');
    expect(words(runs)).toContain('Needs 10 completed runs');
    expect(words(runs)).toContain('100 min');
  });

  it('never compares with an empty cohort', () => {
    wrap(<PerformanceView data={data()} noneLive={false} />);
    expect(words(document.querySelector('[data-performance-cohorts] p'))).toBe(
      'Median time to resolve with a completed run: 102.5 min over 6 cases; every guided case people handled had a completed run.',
    );
  });

  it('says once that nothing was guided or completed, never a sentence over 0 cases', () => {
    const empty = data({
      steps: DATA.steps.map((st) => ({ ...st, median_minutes: null, skipped: 0 })),
      phases: [],
      cohorts: {
        with_completed_run: { ...DATA.cohorts.with_completed_run, cases: 0, mttr_p50_minutes: null },
        without: { ...DATA.cohorts.without, cases: 0, mttr_p50_minutes: null },
      },
    });
    wrap(<PerformanceView data={empty} noneLive={false} />);
    expect(words(document.querySelector('[data-performance-cohorts]'))).toContain('No case was guided by this runbook in this window.');
    expect(words(document.querySelector('[data-performance-cohorts]'))).not.toContain('over 0 cases');
    const steps = document.querySelector('[data-performance-steps]') as HTMLElement;
    expect(steps.querySelectorAll('li')).toHaveLength(0);
    expect(steps.textContent).toContain('No completed run in this window.');
  });

  it('says when no version is live and the figures are from earlier versions', () => {
    wrap(<PerformanceView data={data()} noneLive />);
    expect(document.querySelector('[data-performance-none-live]')).toBeTruthy();
  });

  it('says when some figures are lower bounds', () => {
    wrap(<PerformanceView data={data({ partial: true })} noneLive={false} />);
    expect(document.querySelector('[data-performance-partial]')?.textContent).toBe('Some figures are lower bounds: the read reached its limit.');
  });

  it('lists the steps in step order, and the guided cases', () => {
    wrap(<PerformanceView data={data()} noneLive={false} />);
    const steps = document.querySelector('[data-performance-steps]') as HTMLElement;
    expect(steps.querySelectorAll('li')).toHaveLength(DATA.steps.length);
    expect(steps.textContent).toContain('Is the source internal or external?');
    expect(words(document.querySelector('[data-performance-guided]'))).toContain('6 of 6');
  });

  it('has no axe violations and no dash or retired word', async () => {
    const { container } = wrap(<PerformanceView data={data()} noneLive={false} />);
    expect(container.textContent).not.toMatch(/[–—]/);
    expect((container.textContent ?? '').toLowerCase()).not.toContain('playbook');
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('the Performance explanations', () => {
  const g = DATA.guided;
  const all = [
    X.explainLibraryCompleted(1, 'Brute force', 'Last 30 days', false),
    X.explainLibraryCompleted(6, 'Brute force', 'Last 30 days', true),
    X.explainMedianToComplete(1, 100, 6, null, false),
    X.explainMedianToComplete(null, null, 0, null, false),
    X.explainMedianToComplete(2, 12, 10, 30, false),
    ...(['started', 'completed', 'abandoned', 'active'] as const).flatMap((k) => [
      X.explainRunCount(DATA.by_version[0], k, 'Last 30 days', false),
      X.explainRunCount({ ...DATA.by_version[0], [k]: 1 }, k, 'Last 30 days', false),
    ]),
    ...(['rule', 'fallback', 'person', 'suggestion'] as const).map((k) => X.explainAttached(k, DATA.attached_by[k] ?? 0, false)),
    X.explainAttached('person', 1, false),
    ...DATA.phases.map((ph) => X.explainPhase(ph, false)),
    X.explainPhase({ ...DATA.phases[0], median_minutes: null, runs: 1 }, false),
    ...DATA.steps.map((s) => X.explainStep(s, false)),
    X.explainStep({ ...DATA.steps[0], median_minutes: null, done: 1, skipped: 1 }, false),
    X.explainGuided(g, 'Last 30 days', false),
    ...(['auto_closed', 'escalated', 'left_for_person'] as const).map((k) => X.explainGuidedOutcome(g, k, false)),
    X.explainConfirmed(g, false),
    X.explainAutoClosedThreats(g, false),
    X.explainAutoClosedThreats({ ...g, auto_closed_threats: 1 }, false),
    X.explainAgreed(g.agreed, false),
    X.explainMttr(g.mttr_p50_minutes, g.mttr_cases, false),
    X.explainMttr(null, 1, false),
    X.explainCohorts(102.5, 6, null, 0, false),
  ];

  it('builds server-computed explanations with sourced inputs', () => {
    for (const e of all) {
      expect(e.provenance).toBe('server_computed');
      expect(e.summary.length).toBeGreaterThan(0);
      for (const input of e.inputs) expect(input.source).toBeTruthy();
    }
  });

  it('reads one in the singular and a missing figure as words', () => {
    for (const e of all) {
      const text = [e.summary, e.display, ...e.caveats].join(' ');
      expect(text, e.metric).not.toMatch(/(^|[^\d.,])1 [a-z ]*?(cases|runs|times)\b/);
      expect(text, e.metric).not.toMatch(/1 run [a-z ]*\bwere\b/);
      expect(text, e.metric).not.toMatch(/Not enough (runs|cases) min/i);
      expect(text, e.metric).not.toMatch(/[–—]/);
      expect(text.toLowerCase(), e.metric).not.toContain('playbook');
    }
  });

  it('pins the sentences to the server figures', () => {
    expect(X.explainLibraryCompleted(1, 'Brute force', 'Last 30 days', false).summary).toBe('1 run of Brute force completed in last 30 days.');
    expect(X.explainMedianToComplete(2, 12, 10, 30, false).summary).toBe('Median time to complete v2: 12 minutes over 10 completed runs. Nine in ten within 30 minutes.');
    expect(X.explainRunCount({ ...DATA.by_version[0], abandoned: 1 }, 'abandoned', 'Last 30 days', false).summary).toBe('1 run of v1 was abandoned in last 30 days.');
    expect(X.explainMttr(null, 1, false).summary).toBe('No median time to resolve yet: people handled 1 guided case.');
    expect(X.explainCohorts(102.5, 6, null, 0, false).summary).toBe('With a completed run: 102.5 minutes over 6 cases; without: not enough cases over 0 cases.');
    expect(X.explainLibraryCompleted(6, 'Brute force', 'Last 30 days', true).caveats.length).toBeGreaterThan(0);
  });
});

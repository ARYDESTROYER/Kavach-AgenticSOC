/**
 * The library's Trials panel (Round 19 TRIAL, SPEC §5.6), against the seeded Demo's list.
 *
 * Pins: nothing is fetched and nothing drawn without `cases:read`; the empty panel shows only
 * to a publisher; a row names its runbook, version, stored reading, progress and days; the
 * link's href carries the runbook id only and a click opens its Trial view; Spend is a column
 * only when costs are not withheld; a returned trial says so; row-level scope and an error
 * with Retry are said once; titles render as text; no axe violations.
 */
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

const mocks = vi.hoisted(() => ({ getRunbookTrials: vi.fn(), navigate: vi.fn(), phone: false }));

vi.mock('@/lib/api-runbooks', () => ({ getRunbookTrials: mocks.getRunbookTrials }));
vi.mock('@/soc/router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/router')>()),
  useNavigateOptional: () => mocks.navigate,
}));
vi.mock('@/soc/hooks/useMediaQuery', () => ({ useMediaQuery: () => mocks.phone }));

import { ApiError } from '@/lib/api';
import type { RunbookTrialsOverview } from '@/lib/types-runbooks';
import { TooltipProvider } from '@/ui/tooltip';

import { TRIALS_HEADING_ID, TrialsPanel, readingText } from '../TrialsPanel';
import { sample } from '../../trial/__tests__/samples';

expect.extend(toHaveNoViolations);

const LIST = sample<RunbookTrialsOverview>('runbook-trials.json');

function list(over: Partial<RunbookTrialsOverview> = {}): RunbookTrialsOverview {
  return { ...structuredClone(LIST), ...over };
}

function wrap(node: ReactNode) {
  return render(<TooltipProvider>{node}</TooltipProvider>);
}

function words(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replace(/, explain/g, '');
}

beforeEach(() => {
  mocks.getRunbookTrials.mockReset();
  mocks.getRunbookTrials.mockResolvedValue(list());
  mocks.navigate.mockReset();
  mocks.phone = false;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the Trials panel', () => {
  it('fetches nothing and draws nothing without permission to read cases', () => {
    const { container } = wrap(<TrialsPanel canCases={false} canPublish username="admin" />);
    expect(container.textContent).toBe('');
    expect(mocks.getRunbookTrials).not.toHaveBeenCalled();
  });

  it('lists a running trial with its stored reading, progress and days', async () => {
    wrap(<TrialsPanel canCases canPublish username="asha.iyer" />);
    await waitFor(() => expect(document.querySelector('[data-trials-panel="ready"]')).toBeTruthy());
    const heading = document.getElementById(TRIALS_HEADING_ID) as HTMLElement;
    expect(heading.textContent).toContain('Trials');
    const panel = document.querySelector('[data-trials-panel]') as HTMLElement;
    expect(panel.textContent).toContain('Running and ended in the last 90 days; 1 of at most 5 running now.');
    const row = within(panel).getAllByRole('row')[1];
    expect(words(row)).toContain('Scanner triage with the approved scanner list');
    expect(words(row)).toContain('v1');
    expect(words(row)).toContain('Not enough evidence yet');
    expect(words(row)).toContain('31 of 100 paired');
    expect(words(row)).toContain('18 of at least 14');
    // To the minute, so two trials started on one day read apart.
    expect(words(row)).toMatch(/25 Nov 2026, \d\d:\d\d \S+ by you/);
    const bar = within(row).getByRole('progressbar', { name: 'Paired cases of Scanner triage with the approved scanner list' });
    expect(bar).toHaveAttribute('aria-valuenow', '31');
    expect(within(panel).getByRole('columnheader', { name: 'Spend' })).toBeTruthy();
  });

  it('links to the runbook by id and opens its Trial view on a click', async () => {
    wrap(<TrialsPanel canCases canPublish username={null} />);
    const link = await screen.findByRole('link', { name: 'Scanner triage with the approved scanner list' });
    expect(link.getAttribute('href')).toBe('#/runbooks?id=scanner-triage-tuned');
    fireEvent.click(link);
    expect(mocks.navigate).toHaveBeenCalledWith('runbooks', { id: 'scanner-triage-tuned', runbookView: 'trial' });
  });

  it('leaves Spend out when costs are withheld', async () => {
    mocks.getRunbookTrials.mockResolvedValue(list({ cost_withheld: true, trials: LIST.trials.map((t) => ({ ...t, spend_usd: null })) }));
    wrap(<TrialsPanel canCases canPublish username={null} />);
    await waitFor(() => expect(document.querySelector('[data-trials-panel="ready"]')).toBeTruthy());
    expect(screen.queryByRole('columnheader', { name: 'Spend' })).toBeNull();
    expect(document.querySelector('[data-trials-panel]')?.textContent).not.toMatch(/\$/);
  });

  it('says a trial was moved back from Published, and how an ended trial ended', async () => {
    const returned = { ...LIST.trials[0], trial_id: 't-2', trial_origin: 'returned' as const, returned_from_version: null };
    const ended = { ...LIST.trials[0], trial_id: 't-3', phase: 'ended' as const, ended_at: '2026-12-01T10:00:00Z', end_reason: 'stopped' as const, reading: 'trial_ahead' as const };
    mocks.getRunbookTrials.mockResolvedValue(list({ trials: [returned, ended] }));
    wrap(<TrialsPanel canCases canPublish username={null} />);
    await waitFor(() => expect(document.querySelector('[data-trials-panel="ready"]')).toBeTruthy());
    expect(screen.getByText('Moved back from Published')).toBeTruthy();
    expect(readingText(ended)).toMatch(/^Ended 1 Dec 2026: /);
  });

  it('tells two moved-back trials of one reused version number apart by the text each copied (TRIAL-X11)', async () => {
    const base = { ...LIST.trials[0], version: 3, trial_origin: 'returned' as const, phase: 'ended' as const, end_reason: 'stopped' as const, ended_at: '2026-12-13T06:00:00Z' };
    const first = { ...base, trial_id: 't-a', returned_from_version: 2, started_at: '2026-12-13T05:00:00Z' };
    const second = { ...base, trial_id: 't-b', returned_from_version: 1, started_at: '2026-12-13T05:40:00Z' };
    mocks.getRunbookTrials.mockResolvedValue(list({ running: 0, trials: [second, first] }));
    wrap(<TrialsPanel canCases canPublish username={null} />);
    await waitFor(() => expect(document.querySelector('[data-trials-panel="ready"]')).toBeTruthy());
    const panel = document.querySelector('[data-trials-panel]') as HTMLElement;
    const [, a, b] = within(panel).getAllByRole('row');
    expect(words(a)).toContain("Moved back from Published, v1's text");
    expect(words(b)).toContain("Moved back from Published, v2's text");
    expect(words(a)).not.toBe(words(b));
    // The count is the rows listed; the caption says how many run now.
    expect(panel.querySelector('[data-panel-count]')?.textContent).toBe('2');
    expect(panel.textContent).toContain('0 of at most 5 running now.');
  });

  it('shows the empty panel to a publisher only', async () => {
    mocks.getRunbookTrials.mockResolvedValue(list({ trials: [], running: 0 }));
    const { unmount } = wrap(<TrialsPanel canCases canPublish username={null} />);
    expect(await screen.findByText(/No runbook is in trial\./)).toBeTruthy();
    unmount();
    const { container } = wrap(<TrialsPanel canCases canPublish={false} username={null} />);
    await waitFor(() => expect(mocks.getRunbookTrials).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(container.textContent).toBe(''));
  });

  it('says row-level scope once', async () => {
    mocks.getRunbookTrials.mockRejectedValue(new ApiError(409, 'scope', { detail: { code: 'runbook_scope_unsupported', message: 'Hidden.' } }));
    wrap(<TrialsPanel canCases canPublish username={null} />);
    await waitFor(() => expect(document.querySelector('[data-trials-panel="scope"]')).toBeTruthy());
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('offers Retry after a failed read and leaves the library alone', async () => {
    mocks.getRunbookTrials.mockRejectedValueOnce(new Error('offline'));
    wrap(<TrialsPanel canCases canPublish username={null} />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The library below is not affected.');
    await act(async () => {
      fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    });
    await waitFor(() => expect(document.querySelector('[data-trials-panel="ready"]')).toBeTruthy());
  });

  it('draws a card per trial on a phone', async () => {
    mocks.phone = true;
    wrap(<TrialsPanel canCases canPublish username={null} />);
    await waitFor(() => expect(document.querySelector('[data-trial-card="trial-f9a956432b7d"]')).toBeTruthy());
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('renders a title as text', async () => {
    mocks.getRunbookTrials.mockResolvedValue(list({ trials: [{ ...LIST.trials[0], title: '<img src=x onerror=alert(1)>' }] }));
    wrap(<TrialsPanel canCases canPublish username={null} />);
    await waitFor(() => expect(document.querySelector('[data-trials-panel="ready"]')).toBeTruthy());
    expect(document.querySelector('[data-trials-panel] img')).toBeNull();
    expect(screen.getByRole('link', { name: '<img src=x onerror=alert(1)>' })).toBeTruthy();
  });

  it('has no axe violations', async () => {
    const { container } = wrap(<TrialsPanel canCases canPublish username={null} />);
    await waitFor(() => expect(document.querySelector('[data-trials-panel="ready"]')).toBeTruthy());
    expect(container.textContent).not.toMatch(/[–—]/);
    expect(await axe(container)).toHaveNoViolations();
  });
});

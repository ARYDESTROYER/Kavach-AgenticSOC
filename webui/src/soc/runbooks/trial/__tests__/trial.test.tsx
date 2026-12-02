/**
 * Runbook trials, part T5 (Round 17): the Trial view and its dialogs.
 *
 * Pins: each reading renders its word and sentences; the danger callout appears only with a
 * trial-only missed threat; no rate is rendered without its n (below 30 only the counts);
 * the cost row and column are absent without `cost:view`; an open case's record reads
 * "Hidden until the case is closed" in both arms; Start trial explains a version that
 * cannot start before the click and sends the two start settings; Publish from a trial
 * asks for a reason exactly when the reading is weak or behind; the copy carries no em or
 * en dash and never the retired procedure word; the panel has no axe violations.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

const mocks = vi.hoisted(() => ({
  getRunbookTrialRecords: vi.fn(),
  getRunbookTrialPreview: vi.fn(),
}));

vi.mock('@/lib/api-runbooks', () => ({
  getRunbookTrialRecords: mocks.getRunbookTrialRecords,
  getRunbookTrialPreview: mocks.getRunbookTrialPreview,
}));

import type { RunbookTrialPreview } from '@/lib/types-runbooks';
import { TooltipProvider } from '@/ui/tooltip';

import { PublishFromTrialDialog, StartTrialDialog, previewVolumeText } from '../TrialDialogs';
import { TrialComparison } from '../TrialComparison';
import { TrialPanel } from '../TrialPanel';
import { TrialReading } from '../TrialReading';
import { TrialRecords } from '../TrialRecords';
import { READING_LABEL, publishNeedsReason, reasonSentence, shareText } from '../text';
import { makeView, record, share } from './fixtures';

expect.extend(toHaveNoViolations);

beforeEach(() => {
  mocks.getRunbookTrialRecords.mockReset();
  mocks.getRunbookTrialPreview.mockReset();
  mocks.getRunbookTrialRecords.mockResolvedValue({ records: [record()], total: 1, next_cursor: null });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function preview(over: Partial<RunbookTrialPreview> = {}): RunbookTrialPreview {
  return {
    version: 2,
    considered: 400,
    matched: 120,
    days: 30,
    per_day: 4,
    at_least: false,
    eligibility: { eligible: true, reason: null, message: '' },
    settings: { target_pairs: 100, min_days: 14, max_days: 90, sample_rate: null, max_cases_per_day: 20, lookup_dry_run: true, disagreement_review: true },
    max_shadow_runs_per_day: 100,
    daily_spend_usd: 1,
    budget_headroom: 0.8,
    active_trials: 1,
    max_active_trials: 5,
    trials_enabled: true,
    ...over,
  };
}

describe('the reading', () => {
  it.each(['trial_ahead', 'no_clear_difference', 'trial_behind', 'not_enough_evidence'] as const)(
    '%s renders its word, the evidence and the progress',
    (reading) => {
      const view = makeView(reading);
      render(
        <TooltipProvider>
          <TrialReading view={view} username="asha.iyer" />
        </TooltipProvider>,
      );
      const panel = document.querySelector(`[data-trial-reading="${reading}"]`) as HTMLElement;
      expect(panel).toBeTruthy();
      expect(within(panel).getByText(READING_LABEL[reading])).toBeTruthy();
      expect(panel.textContent).toContain('31 paired cases over 18 days.');
      for (const reason of view.reading!.reasons) expect(panel.textContent).toContain(reasonSentence(reason));
      expect(panel.textContent).toContain('31 of 100 target');
      expect(panel.textContent).toContain('started');
      expect(panel.textContent).toContain('by you');
    },
  );

  it('names a case the trial would have closed that people confirmed as a threat, only then', () => {
    const { rerender } = render(
      <TooltipProvider>
        <TrialReading view={makeView('not_enough_evidence')} username={null} />
      </TooltipProvider>,
    );
    expect(document.querySelector('[data-trial-missed]')).toBeNull();
    rerender(
      <TooltipProvider>
        <TrialReading view={makeView('trial_behind')} username={null} />
      </TooltipProvider>,
    );
    const callout = document.querySelector('[data-trial-missed]') as HTMLElement;
    expect(callout).toBeTruthy();
    expect(callout.getAttribute('data-callout')).toBe('error');
    expect(within(callout).getByRole('link', { name: 'CASE-000009' }).getAttribute('href')).toContain('case-9');
  });
});

describe('the comparison', () => {
  it('shows no rate without its n: below 30 only the counts', () => {
    expect(shareText(share(27, 27))).toBe('27 of 27');
    expect(shareText(share(30, 31, 0.9677))).toBe('30 of 31 · 96.8%');
  });

  it('leaves the cost row out without cost:view', () => {
    const { rerender } = render(
      <TooltipProvider>
        <TrialComparison view={makeView()} version={1} />
      </TooltipProvider>,
    );
    expect(document.querySelector('[data-trial-row="median_cost"]')).toBeTruthy();
    rerender(
      <TooltipProvider>
        <TrialComparison view={makeView('not_enough_evidence', { cost_withheld: true })} version={1} />
      </TooltipProvider>,
    );
    expect(document.querySelector('[data-trial-row="median_cost"]')).toBeNull();
    expect(screen.getByText('With v1 (trial)')).toBeTruthy();
  });
});

describe('the sampled cases', () => {
  it('hides both answers of an open case for every viewer', async () => {
    mocks.getRunbookTrialRecords.mockResolvedValue({
      records: [
        record(),
        record({
          record_id: 'rbt-2', case_id: 'case-2', case_number: 'CASE-000002', people: null,
          normal: { hidden: 'until_closed', verdict: null, action: null, status: null, cost_usd: null },
          with_trial: { hidden: 'until_closed', verdict: null, action: null, status: null, cost_usd: null },
        }),
      ],
      total: 2,
      next_cursor: null,
    });
    render(<TrialRecords runbookId="scanner-triage-tuned" trialId="trial-abc" costWithheld={false} refreshKey={0} />);
    await waitFor(() => expect(screen.getByText('CASE-000002')).toBeTruthy());
    const hidden = document.querySelectorAll('[data-arm-hidden="until_closed"]');
    expect(hidden).toHaveLength(2);
    for (const el of Array.from(hidden)) expect(el.textContent).toBe('Hidden until the case is closed');
    expect(screen.getByRole('columnheader', { name: 'Trial cost' })).toBeTruthy();
  });

  it('has no cost column without cost:view', async () => {
    render(<TrialRecords runbookId="scanner-triage-tuned" trialId="trial-abc" costWithheld refreshKey={0} />);
    await waitFor(() => expect(screen.getByText('CASE-000001')).toBeTruthy());
    expect(screen.queryByRole('columnheader', { name: 'Trial cost' })).toBeNull();
  });
});

describe('Start trial', () => {
  it('says why a version cannot start, before the click, and keeps Start disabled', async () => {
    mocks.getRunbookTrialPreview.mockResolvedValue(
      preview({
        eligibility: {
          eligible: false,
          reason: 'over_guidance_limit',
          message: 'This version is longer than the investigator guidance limit, so it would guide people only.',
        },
      }),
    );
    render(
      <StartTrialDialog open onOpenChange={() => undefined} runbookId="op" version={2} onStart={vi.fn()} busy={false} />,
    );
    await waitFor(() => expect(document.querySelector('[data-trial-ineligible="over_guidance_limit"]')).toBeTruthy());
    expect(screen.getByText(/longer than the investigator guidance limit/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Start trial' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the expected volume and the limits, and sends the target and the minimum days', async () => {
    mocks.getRunbookTrialPreview.mockResolvedValue(preview({ at_least: true }));
    const onStart = vi.fn().mockResolvedValue(true);
    render(<StartTrialDialog open onOpenChange={() => undefined} runbookId="op" version={2} onStart={onStart} busy={false} />);
    await waitFor(() => expect(document.querySelector('[data-trial-preview]')).toBeTruthy());
    expect(document.querySelector('[data-trial-preview]')!.textContent).toBe(previewVolumeText(preview({ at_least: true })));
    expect(document.querySelector('[data-trial-preview]')!.textContent).toMatch(/^At least 120 of the 400 cases/);
    expect(screen.getByText(/At most \$1\.00 a day for all trials/)).toBeTruthy();
    expect(screen.getByText(/reaches 80% of the daily budget/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Start trial' }));
    });
    expect(onStart).toHaveBeenCalledWith({ target_pairs: 100, min_days: 14 });
  });
});

describe('Publish from a trial', () => {
  it.each([
    ['not_enough_evidence', true],
    ['trial_behind', true],
    ['trial_ahead', false],
    ['no_clear_difference', false],
  ] as const)('%s asks for a reason: %s', async (reading, needed) => {
    expect(publishNeedsReason(reading)).toBe(needed);
    const onPublish = vi.fn().mockResolvedValue(true);
    render(
      <PublishFromTrialDialog open onOpenChange={() => undefined} version={1} view={makeView(reading)} onPublish={onPublish} busy={false} />,
    );
    const button = screen.getByRole('button', { name: 'Publish v1' }) as HTMLButtonElement;
    expect(document.querySelector(`[data-publish-reading="${reading}"]`)).toBeTruthy();
    if (needed) {
      expect(button.disabled).toBe(true);
      fireEvent.change(screen.getByLabelText('Why publish now'), { target: { value: 'Urgent fix for a noisy scanner' } });
      expect(button.disabled).toBe(false);
      await act(async () => {
        fireEvent.click(button);
      });
      expect(onPublish).toHaveBeenCalledWith('Urgent fix for a noisy scanner');
    } else {
      expect(screen.queryByLabelText('Why publish now')).toBeNull();
      await act(async () => {
        fireEvent.click(button);
      });
      expect(onPublish).toHaveBeenCalledWith(null);
    }
  });
});

describe('the whole view', () => {
  it('renders every section with no axe violations', async () => {
    const { container } = render(
      <TooltipProvider>
        <TrialPanel
          runbookId="scanner-triage-tuned"
          view={makeView()}
          username="admin"
          titles={new Map([['scanning-reconnaissance', 'Scanning and reconnaissance']])}
          refreshKey={0}
        />
      </TooltipProvider>,
    );
    await waitFor(() => expect(screen.getByText('CASE-000001')).toBeTruthy());
    for (const marker of ['data-trial-reading', 'data-trial-comparison', 'data-trial-disagreements', 'data-trial-people', 'data-trial-incumbents', 'data-trial-rules', 'data-trial-records', 'data-trial-separate']) {
      expect(container.querySelector(`[${marker}]`), marker).toBeTruthy();
    }
    expect(screen.getByText('Scanning and reconnaissance v1')).toBeTruthy();
    expect(container.textContent).toContain('Comparison, not cause');
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('copy', () => {
  it('has no em or en dash and never the retired procedure word or "functioning"', () => {
    const dir = resolve(__dirname, '..');
    const files = readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f));
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      const text = readFileSync(resolve(dir, file), 'utf8');
      expect(text, file).not.toMatch(/[\u2013\u2014]/);
      expect(text.toLowerCase(), file).not.toContain('playbook');
      expect(text.toLowerCase(), file).not.toContain('functioning');
    }
  });
});

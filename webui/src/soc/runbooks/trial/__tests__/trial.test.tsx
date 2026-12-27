/**
 * Runbook trials, part T5 (Round 17): the Trial view and its dialogs.
 *
 * Pins: each reading renders its word and sentences; the danger callout appears only with a
 * trial-only missed threat; no rate is rendered without its n (below 30 only the counts);
 * the cost row and column are absent without `cost:view`; a record a label can still reach
 * reads "Hidden while the case is open or in review" in both arms; Start trial explains a version that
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
  getRunbookTrialTelemetry: vi.fn(),
}));

vi.mock('@/lib/api-runbooks', () => ({
  getRunbookTrialRecords: mocks.getRunbookTrialRecords,
  getRunbookTrialPreview: mocks.getRunbookTrialPreview,
  getRunbookTrialTelemetry: mocks.getRunbookTrialTelemetry,
}));

import type { RunbookTrialPreview } from '@/lib/types-runbooks';
import { TooltipProvider } from '@/ui/tooltip';

import { PublishFromTrialDialog, StartTrialDialog, previewVolumeText, spendText } from '../TrialDialogs';
import { TrialComparison } from '../TrialComparison';
import { TrialDisagreements } from '../TrialDisagreements';
import { TrialPanel } from '../TrialPanel';
import { TrialReading } from '../TrialReading';
import { TrialRecords, mergeFirstPage } from '../TrialRecords';
import { explainReading, explainTrialShare } from '../explain';
import { HIDDEN_UNTIL_CLOSED, READING_LABEL, publishNeedsReason, reasonSentence, shareText, testText } from '../text';
import { makeView, record, share } from './fixtures';

expect.extend(toHaveNoViolations);

beforeEach(() => {
  mocks.getRunbookTrialRecords.mockReset();
  mocks.getRunbookTrialPreview.mockReset();
  mocks.getRunbookTrialRecords.mockResolvedValue({ records: [record()], total: 1, next_cursor: null });
  // Round 19: the telemetry never settles in these Round 17 tests (the Overview reads it lazily).
  mocks.getRunbookTrialTelemetry.mockReset();
  mocks.getRunbookTrialTelemetry.mockReturnValue(new Promise(() => undefined));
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
    headroom_daily: true,
    headroom_monthly: false,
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
    for (const el of Array.from(hidden)) expect(el.textContent).toBe('Hidden while the case is open or in review');
    expect(screen.getByRole('columnheader', { name: 'Trial cost' })).toBeTruthy();
  });

  it('has no cost column without cost:view', async () => {
    render(<TrialRecords runbookId="scanner-triage-tuned" trialId="trial-abc" costWithheld refreshKey={0} />);
    await waitFor(() => expect(screen.getByText('CASE-000001')).toBeTruthy());
    expect(screen.queryByRole('columnheader', { name: 'Trial cost' })).toBeNull();
  });
});

describe('the selection method (Round 21, R21-RBS SPEC 8.8 and 9.7)', () => {
  function readingOf(trial: Partial<NonNullable<ReturnType<typeof makeView>['trial']>>) {
    const view = makeView('not_enough_evidence');
    return { ...view, trial: { ...view.trial!, ...trial } };
  }

  it('says a trial started under another method was matched by it, and says nothing under Rules or unknown', () => {
    const { rerender } = render(
      <TooltipProvider>
        <TrialReading view={readingOf({ selection_method: 'scored' })} username={null} />
      </TooltipProvider>,
    );
    expect(document.querySelector('[data-trial-method="scored"]')!.textContent).toBe(
      'Cases are matched by Weighted score, the selection method when the trial started.',
    );
    for (const method of ['rules', null] as const) {
      rerender(
        <TooltipProvider>
          <TrialReading view={readingOf({ selection_method: method })} username={null} />
        </TooltipProvider>,
      );
      expect(document.querySelector('[data-trial-method]')).toBeNull();
    }
  });

  it('reads a trial a change of method ended as a stopped trial, with its note', () => {
    render(
      <TooltipProvider>
        <TrialReading
          view={readingOf({
            phase: 'ended',
            end_reason: 'stopped',
            ended_at: '2026-12-20T10:00:00Z',
            ended_because: 'selection_changed',
            end_note: 'The runbook selection method changed from Rules to Weighted score.',
          })}
          username={null}
        />
      </TooltipProvider>,
    );
    expect(document.querySelector('[data-trial-end-note]')!.textContent).toContain(
      'The runbook selection method changed from Rules to Weighted score.',
    );
    expect(document.querySelector('[data-trial-phase="ended"]')!.textContent).toMatch(/^Stopped/);
  });

  it('says the Start trial count follows the method in force, only when it is not Rules', async () => {
    mocks.getRunbookTrialPreview.mockResolvedValue(preview({ selection_method: 'scored' }));
    const { unmount } = render(
      <StartTrialDialog open onOpenChange={() => undefined} runbookId="op" version={2} onStart={vi.fn()} busy={false} />,
    );
    await waitFor(() => expect(document.querySelector('[data-trial-preview-method]')).toBeTruthy());
    expect(document.querySelector('[data-trial-preview-method]')!.textContent).toBe(
      'Cases are counted with the selection method in force, Weighted score.',
    );
    unmount();
    mocks.getRunbookTrialPreview.mockResolvedValue(preview({}));
    render(<StartTrialDialog open onOpenChange={() => undefined} runbookId="op" version={2} onStart={vi.fn()} busy={false} />);
    await waitFor(() => expect(document.querySelector('[data-trial-preview]')).toBeTruthy());
    expect(document.querySelector('[data-trial-preview-method]')).toBeNull();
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

  it('says the figures are hidden, not that there is no case, while row-level scope applies', async () => {
    const scoped = preview({ scoped: true, considered: 0, matched: 0, per_day: 0 });
    expect(previewVolumeText(scoped)).toBe('Trial figures are hidden while row-level data scope is on.');
    expect(previewVolumeText(preview({ considered: 0, matched: 0, per_day: 0 }))).toBe(
      'No case in the last 30 days to test against yet.',
    );
    mocks.getRunbookTrialPreview.mockResolvedValue(scoped);
    render(<StartTrialDialog open onOpenChange={() => undefined} runbookId="op" version={2} onStart={vi.fn()} busy={false} />);
    await waitFor(() => expect(document.querySelector('[data-trial-preview]')).toBeTruthy());
    expect(document.querySelector('[data-trial-preview]')!.textContent).toBe(
      'Trial figures are hidden while row-level data scope is on.',
    );
    expect(screen.queryByText(/No case in the last/)).toBeNull();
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
    // Round 19: the sampled cases moved to the Cases sub-view; the Overview links to them.
    await waitFor(() => expect(container.querySelector('[data-trial-reading]')).toBeTruthy());
    expect(container.querySelector('[data-trial-open-cases]')?.textContent).toBe('Open the recorded cases');
    // The sampled line counts sampled cases, as Sample and spend does (TRIAL-X4).
    expect((container.querySelector('[data-trial-sampled-line]')?.textContent ?? '').replace(/, explain/g, '')).toContain(
      '36 sampled cases: 31 paired, 5 not in the comparison.',
    );
    // Money reads one way on every trial surface: "$0", never "$0.0000" (TRIAL-X14).
    expect((container.querySelector('[data-trial-apart="spend"]')?.textContent ?? '').replace(/, explain/g, '')).toMatch(/^\$0 spent/);
    for (const marker of ['data-trial-reading', 'data-trial-comparison', 'data-trial-disagreements', 'data-trial-people', 'data-trial-incumbents', 'data-trial-rules', 'data-trial-separate']) {
      expect(container.querySelector(`[${marker}]`), marker).toBeTruthy();
    }
    // The table (from sm up) and the phone list name it; only one shows at a time.
    expect(screen.getAllByText('Scanning and reconnaissance v1')).toHaveLength(2);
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


describe('review fixes', () => {
  function renderPanel(view = makeView()) {
    return render(
      <TooltipProvider>
        <TrialPanel
          runbookId="scanner-triage-tuned"
          view={view}
          username="admin"
          titles={new Map([['scanning-reconnaissance', 'Scanning and reconnaissance']])}
          refreshKey={0}
        />
      </TooltipProvider>,
    );
  }

  it('makes each breakdown table a named, focusable scroll region, so a keyboard can scroll it on a phone', async () => {
    const { container } = renderPanel();
    await waitFor(() => expect(container.querySelector('[data-trial-reading]')).toBeTruthy());
    for (const marker of ['data-trial-incumbents', 'data-trial-rules']) {
      const table = container.querySelector(`[${marker}] table`) as HTMLElement;
      const region = table.parentElement as HTMLElement;
      expect(region.getAttribute('role'), marker).toBe('region');
      expect(region.getAttribute('tabindex'), marker).toBe('0');
      expect(region.getAttribute('aria-label'), marker).toMatch(/scrolls sideways/);
    }
  });

  it('gives every number on the view an explanation, the breakdowns and the counts set apart included', async () => {
    const view = makeView('not_enough_evidence', {
      people: {
        cases: 3, classified: 2, false_positive: 1, threat: 1, resolved: 2, median_resolve_seconds: 3_600,
        trial_matched: share(2, 2), normal_matched: share(1, 2), note: 'comparison, not cause',
      },
    });
    const { container } = renderPanel(view);
    await waitFor(() => expect(container.querySelector('[data-trial-reading]')).toBeTruthy());
    const cells: Element[] = [];
    for (const marker of ['data-trial-comparison', 'data-trial-incumbents', 'data-trial-rules']) {
      for (const row of Array.from(container.querySelectorAll(`[${marker}] tbody tr`))) {
        cells.push(...Array.from(row.querySelectorAll('td')).slice(1));
      }
    }
    for (const marker of ['data-trial-disagreements', 'data-trial-people']) {
      for (const fact of Array.from(container.querySelectorAll(`[${marker}] dl > div`))) {
        const value = fact.querySelector('dd');
        if (value) cells.push(value);
      }
    }
    cells.push(...Array.from(container.querySelectorAll('[data-trial-separate] li')));
    cells.push(...Array.from(container.querySelectorAll('[data-trial-group-item] dd')));
    const numeric = cells.filter((el) => /\d/.test(el.textContent ?? ''));
    expect(numeric.length).toBeGreaterThan(30);
    for (const el of numeric) expect(el.querySelector('[data-explain-trigger]'), el.textContent ?? '').toBeTruthy();
  });

  it('names the measure, the column and both numbers in a share explanation', () => {
    const e = explainTrialShare(
      share(32, 33, 0.9697),
      { measure: 'Would close automatically', arm: 'normal investigation', counted: 'Would close', of: 'Paired cases' },
      'trial_would_close',
    );
    expect(e.title).toBe('Would close automatically, normal investigation');
    expect(e.summary).toMatch(/^Would close automatically, normal investigation: 32 of 33 paired cases = 97%/);
    expect(e.inputs.map((i) => [i.label, i.value])).toEqual([
      ['Would close', '32'],
      ['Paired cases', '33'],
    ]);
  });

  it('never words the paired test as one of the four readings', async () => {
    for (const t of [
      { p_exact: null, significant: false, interim: true },
      { p_exact: 1, significant: false, interim: true },
      { p_exact: 1, significant: false, interim: false },
      { p_exact: 0.001, significant: true, interim: false },
    ]) {
      expect(Object.values(READING_LABEL)).not.toContain(testText(t));
    }
    render(
      <TooltipProvider>
        <TrialDisagreements view={makeView('not_enough_evidence')} />
      </TooltipProvider>,
    );
    expect(screen.getByText('No significant difference yet')).toBeTruthy();
    expect(screen.queryByText('No clear difference')).toBeNull();
  });

  it('computes the reading explanation from its own numbers, and leaves rules after the deciding one unchecked', () => {
    const behind = makeView('trial_behind').reading!;
    const early = { ...behind, paired: 3, days_running: 2 };
    const steps = explainReading(early, { b: 0, c: 0, waiting: 0, discordant: 1, missed: 1, p: null }).steps;
    expect(steps[0].result).toBe('Trial behind');
    expect(steps[2].result).toMatch(/^not checked/);
    expect(steps[2].result).not.toBe('yes');
    const waiting = makeView('not_enough_evidence').reading!;
    expect(explainReading(waiting, { b: 1, c: 0, waiting: 2, discordant: 3, missed: 0, p: 1 }).steps[2].result).toMatch(/^not yet/);
    const settled = { ...makeView('no_clear_difference').reading!, paired: 120, target_pairs: 100, days_running: 30 };
    const done = explainReading(settled, { b: 6, c: 7, waiting: 0, discordant: 13, missed: 0, p: 1 }).steps;
    expect(done[2].result).toBe('yes');
    expect(done[3].result).toBe('no');
  });

  it('says the headroom stops each separate investigation, and only when the budget has a limit', () => {
    const p = preview();
    expect(spendText(p)).toBe("At most $1.00 a day for all trials, and no separate investigation starts once the day's AI spend reaches 80% of the daily budget.");
    expect(spendText({ ...p, headroom_daily: false, headroom_monthly: true })).toMatch(/month's AI spend reaches 80% of the monthly budget/);
    expect(spendText({ ...p, headroom_daily: false, headroom_monthly: false })).toBe('At most $1.00 a day for all trials.');
    expect(spendText(p)).not.toMatch(/no trial starts/);
  });

  it('asks for a reason when the server asked, even on a reading that did not', () => {
    render(
      <PublishFromTrialDialog
        open
        onOpenChange={() => undefined}
        version={1}
        view={makeView('trial_ahead')}
        reasonRequired
        onPublish={vi.fn()}
        busy={false}
      />,
    );
    expect(screen.getByLabelText('Why publish now')).toBeTruthy();
    expect(document.querySelector('[data-publish-reason-help]')!.textContent).toMatch(/changed since this page read it/);
    expect((screen.getByRole('button', { name: 'Publish v1' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('names the guidance once per row: no runbook, this runbook, or another runbook under its title', async () => {
    const view = makeView('not_enough_evidence', {
      incumbents: [
        { kind: 'none', runbook_id: null, version: null, paired: 10, discordant: 1, trial_right: 0, normal_right: 0, waiting: 1 },
        { kind: 'earlier_version', runbook_id: 'scanner-triage-tuned', version: 1, paired: 8, discordant: 0, trial_right: 0, normal_right: 0, waiting: 0 },
        { kind: 'other_runbook', runbook_id: 'scanning-reconnaissance', version: 1, paired: 13, discordant: 2, trial_right: 0, normal_right: 1, waiting: 1 },
      ],
    });
    const { container } = renderPanel(view);
    await waitFor(() => expect(container.querySelector('[data-trial-reading]')).toBeTruthy());
    const row = (kind: string) => container.querySelector(`[data-trial-incumbent="${kind}"] td`)!.textContent;
    expect(row('none')).toBe('No runbook');
    expect(row('earlier_version')).toBe('This runbook, v1');
    expect(row('other_runbook')).toBe('Scanning and reconnaissance v1Another runbook');
  });

  it('counts the lookup dry run per lookup, not as outcomes of a case', async () => {
    const { container } = renderPanel();
    await waitFor(() => expect(container.querySelector('[data-trial-reading]')).toBeTruthy());
    // The explain trigger adds a hidden ", explain" for screen readers; the words are the rest.
    const line = container.querySelector('[data-trial-apart="lookups"]')!.textContent!.replace(', explain', '');
    expect(line).toBe('1 case had a lookup dry run: of its 2 lookups, 1 returned data, 1 came back empty, 0 partial, 0 failed. Only these counts are kept.');
  });

  it('hides whether a review was asked while the record is blinded', async () => {
    mocks.getRunbookTrialRecords.mockResolvedValue({
      records: [
        record({
          record_id: 'rbt-2', case_id: 'case-2', case_number: 'CASE-000002', people: null, review_requested: null,
          normal: { hidden: 'until_closed', verdict: null, action: null, status: null, cost_usd: null },
          with_trial: { hidden: 'until_closed', verdict: null, action: null, status: null, cost_usd: null },
        }),
      ],
      total: 1,
      next_cursor: null,
    });
    render(<TrialRecords runbookId="scanner-triage-tuned" trialId="trial-abc" costWithheld={false} refreshKey={0} />);
    await waitFor(() => expect(screen.getByText('CASE-000002')).toBeTruthy());
    expect(screen.getAllByText(HIDDEN_UNTIL_CLOSED)).toHaveLength(2);
    // Round 19: the Review column reads Asked, Not asked or Hidden; People reads Hidden too.
    expect(screen.getAllByText('Hidden').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Requested')).toBeNull();
    expect(screen.queryByText('Asked')).toBeNull();
  });

  it('keeps the pages loaded with Show more when the view refreshes', async () => {
    const first = Array.from({ length: 2 }, (_, i) => record({ record_id: `rbt-a${i}`, case_id: `case-a${i}`, case_number: `CASE-A${i}` }));
    const second = [record({ record_id: 'rbt-b0', case_id: 'case-b0', case_number: 'CASE-B0' })];
    mocks.getRunbookTrialRecords
      .mockResolvedValueOnce({ records: first, total: 3, next_cursor: 'next' })
      .mockResolvedValueOnce({ records: second, total: 3, next_cursor: null })
      .mockResolvedValueOnce({ records: [record({ record_id: 'rbt-new', case_id: 'case-new', case_number: 'CASE-NEW' }), ...first], total: 4, next_cursor: 'next' });
    const { rerender } = render(<TrialRecords runbookId="op" trialId="trial-abc" costWithheld refreshKey={0} />);
    await waitFor(() => expect(screen.getByText('CASE-A0')).toBeTruthy());
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    });
    await waitFor(() => expect(screen.getByText('CASE-B0')).toBeTruthy());
    rerender(<TrialRecords runbookId="op" trialId="trial-abc" costWithheld refreshKey={1} />);
    await waitFor(() => expect(screen.getByText('CASE-NEW')).toBeTruthy());
    expect(screen.getByText('CASE-B0')).toBeTruthy();
    expect(screen.getAllByText('CASE-A0')).toHaveLength(1);
    expect(mergeFirstPage([record({ record_id: 'x' })], [record({ record_id: 'x', people: 'true_positive' })])[0].people).toBe('true_positive');
  });
});

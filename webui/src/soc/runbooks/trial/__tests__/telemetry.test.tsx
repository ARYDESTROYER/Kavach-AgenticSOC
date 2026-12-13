/**
 * The Trial view's telemetry sub-views (Round 19 TRIAL, SPEC §5.2), against the seeded Demo's
 * telemetry sample.
 *
 * Pins: loading, an error with Retry (and the last figures kept), and row-level scope are said
 * once; below 30 a share reads as counts with no rate; the hidden counts are named on the
 * matrices, the breakdowns and the verdict table; a matrix cell and a breakdown row open the
 * Cases sub-view with their filter; Show as table is a pressed toggle; `cost_withheld` hides the
 * spend and the cost distribution is never drawn; the funnel and its reasons read as words;
 * Over time lists the days the reading changed; the copy carries no em or en dash and never the
 * retired procedure word; each sub-view has no axe violations.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

import type { RunbookTrialTelemetry, RunbookTrialView } from '@/lib/types-runbooks';
import { TooltipProvider } from '@/ui/tooltip';

import { TrialBreakdownsView, rowLabel } from '../TrialBreakdownsView';
import { TrialOutcomes, binsOf } from '../TrialOutcomes';
import { casesValue } from '../TrialCharts';
import { TrialOverTime, dayLabel, overTimeCaption, readingChanges } from '../TrialOverTime';
import { TrialProgressCard } from '../TrialProgress';
import { LIMIT_LABEL, TrialSample } from '../TrialSample';
import { TrialTelemetryView } from '../TrialTelemetryView';
import { SPEND_HIDDEN_TEXT, TRIAL_SCOPE_TEXT, reasonLabel } from '../text';
import type { TrialTelemetryState } from '../useTrialTelemetry';
import { sample } from './samples';

expect.extend(toHaveNoViolations);

const TELEMETRY = sample<RunbookTrialTelemetry>('trial-telemetry-scanner-triage-tuned.json');
/** The Settings section the Limits card's names come from. */
const SETTINGS_SOURCE = readFileSync(resolve(__dirname, '../../../pages/settings/runbooks.tsx'), 'utf8');
const VIEW = sample<RunbookTrialView>('trial-scanner-triage-tuned.json');

function telemetry(over: Partial<RunbookTrialTelemetry> = {}): RunbookTrialTelemetry {
  return { ...structuredClone(TELEMETRY), ...over };
}

function state(over: Partial<TrialTelemetryState> = {}): TrialTelemetryState {
  return { telemetry: telemetry(), status: 'ready', error: null, reload: vi.fn(), ...over };
}

/** The visible words, without the Explain triggers' screen reader suffix. */
function words(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replace(/, explain/g, '');
}

function wrap(node: ReactNode) {
  return render(<TooltipProvider>{node}</TooltipProvider>);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the telemetry view states', () => {
  it('says row-level scope once, with no figures', () => {
    wrap(<TrialTelemetryView tab="outcomes" state={state({ telemetry: null, status: 'scope' })} view={VIEW} titles={new Map()} onShowCases={vi.fn()} />);
    expect(screen.getByText(TRIAL_SCOPE_TEXT)).toBeTruthy();
    expect(document.querySelector('[data-trial-outcomes]')).toBeNull();
  });

  it('shows a loading state before the first read', () => {
    wrap(<TrialTelemetryView tab="sample" state={state({ telemetry: null, status: 'loading' })} view={VIEW} titles={new Map()} onShowCases={vi.fn()} />);
    expect(screen.getByText('Reading the trial figures')).toBeTruthy();
  });

  it('offers Retry when the first read failed', () => {
    const reload = vi.fn();
    wrap(<TrialTelemetryView tab="sample" state={state({ telemetry: null, status: 'error', error: 'Offline.', reload })} view={VIEW} titles={new Map()} onShowCases={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toContain('Offline.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(reload).toHaveBeenCalled();
  });

  it('keeps the last figures when a later read failed, and says so', () => {
    wrap(<TrialTelemetryView tab="over_time" state={state({ status: 'error', error: 'Offline.' })} view={VIEW} titles={new Map()} onShowCases={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toContain('The figures below are the last ones read.');
    expect(document.querySelector('[data-trial-over-time]')).toBeTruthy();
  });
});

describe('Outcomes', () => {
  it('below 30 classified cases reads a share as counts with no rate', () => {
    wrap(<TrialOutcomes t={telemetry()} onShowCases={vi.fn()} />);
    const accuracy = document.querySelector('[data-trial-accuracy]') as HTMLElement;
    expect(accuracy.textContent).toContain('27 of 27');
    expect(accuracy.textContent).toContain('26 of 27');
    expect(accuracy.textContent).not.toMatch(/\d+(\.\d+)?%/);
    expect(words(document.querySelector('[data-trial-paired-difference]'))).toBe(
      'Of 1 classified disagreement, the trial was right on 0 and the normal investigation on 1.',
    );
  });

  it('names the hidden cases on the matrices and opens the cases of a cell', () => {
    const onShowCases = vi.fn();
    wrap(<TrialOutcomes t={telemetry()} onShowCases={onShowCases} />);
    const matrices = document.querySelector('[data-trial-matrices]') as HTMLElement;
    expect(matrices.textContent).toContain('From 30 paired cases. 1 hidden while open or in review.');
    const cell = matrices.querySelector('[data-matrix-cell="close:close"]') as HTMLButtonElement;
    fireEvent.click(cell);
    expect(onShowCases).toHaveBeenCalledWith({ normal_action: 'close', trial_action: 'close' });
    fireEvent.click(matrices.querySelector('[data-matrix-cell="FALSE_POSITIVE:TRUE_POSITIVE"]') as HTMLButtonElement);
    expect(onShowCases).toHaveBeenLastCalledWith({ verdict_cell: 'FALSE_POSITIVE:TRUE_POSITIVE' });
  });

  it('says no paired case can be shown while every one is hidden', () => {
    wrap(<TrialOutcomes t={telemetry({ matrix_n: 0, matrix_hidden: 4 })} onShowCases={vi.fn()} />);
    expect(document.querySelector('[data-trial-matrices]')?.textContent).toContain('No paired case can be shown yet: 4 cases are still open or in review.');
  });

  it("says why a p50 can differ from the Overview's median: the hidden cases are not in it", () => {
    wrap(<TrialOutcomes t={telemetry()} onShowCases={vi.fn()} />);
    const panel = document.querySelector('[data-trial-chart="seconds"]') as HTMLElement;
    expect(panel.querySelector('[data-trial-distribution-hidden]')?.textContent).toBe(
      "Not counted here: 1 paired case still open or in review. The Overview's medians count every paired case.",
    );
    cleanup();
    wrap(<TrialOutcomes t={telemetry({ matrix_hidden: 0 })} onShowCases={vi.fn()} />);
    expect(document.querySelector('[data-trial-distribution-hidden]')).toBeNull();
  });

  it('reads a distribution as a table on request', () => {
    wrap(<TrialOutcomes t={telemetry()} onShowCases={vi.fn()} />);
    const panel = document.querySelector('[data-trial-chart="seconds"]') as HTMLElement;
    const toggle = within(panel).getByRole('button', { name: 'Show as table' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(within(panel).queryByRole('table')).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(within(panel).getByRole('table')).toBeTruthy();
    expect(panel.querySelector('[data-trial-histogram]')).toBeNull();
  });

  it('never draws the cost distribution when the server leaves it out', () => {
    const t = telemetry({ cost_withheld: true });
    t.distributions = t.distributions.filter((d) => d.metric !== 'cost_usd');
    wrap(<TrialOutcomes t={t} onShowCases={vi.fn()} />);
    expect(document.querySelector('[data-trial-chart="cost_usd"]')).toBeNull();
    expect(screen.queryByText('Cost per case')).toBeNull();
  });

  it('puts the risk score check inside the Risk score panel', () => {
    wrap(<TrialOutcomes t={telemetry()} onShowCases={vi.fn()} />);
    const risk = document.querySelector('[data-trial-chart="risk_score"]') as HTMLElement;
    expect(words(risk.querySelector('[data-trial-risk-differs]'))).toBe('Risk scores differ on 1 case.');
  });

  it('labels the histogram bins as ranges', () => {
    const seconds = TELEMETRY.distributions.find((d) => d.metric === 'seconds')!;
    const bins = binsOf(seconds);
    expect(bins).toHaveLength(seconds.bins.length);
    expect(bins.every((b) => / to |\+$/.test(b.label))).toBe(true);
  });
});

describe('Breakdowns', () => {
  it('words the severity, tier and entity rows, and counts the hidden cases', () => {
    wrap(<TrialBreakdownsView t={telemetry()} onShowCases={vi.fn()} />);
    const severity = document.querySelector('[data-trial-breakdown="severity"]') as HTMLElement;
    expect(within(severity).getByRole('columnheader', { name: 'Hidden' })).toBeTruthy();
    // The Overview's word for the same count (TRIAL-X14).
    expect(within(severity).getByRole('columnheader', { name: 'Differed' })).toBeTruthy();
    expect(within(severity).queryByRole('columnheader', { name: 'Disagreed' })).toBeNull();
    const high = severity.querySelector('[data-breakdown-row="high"]') as HTMLElement;
    expect(high.textContent).toContain('High');
    const cells = within(high).getAllByRole('cell');
    // Paired 6, Hidden 1.
    expect(cells[1].textContent).toBe('6');
    expect(cells[2].textContent).toBe('1');
    expect(severity.textContent).toContain('Answers count only cases that are classified, or closed with no review pending.');
  });

  it('opens the cases of a row with its filter', () => {
    const onShowCases = vi.fn();
    wrap(<TrialBreakdownsView t={telemetry()} onShowCases={onShowCases} />);
    const row = document.querySelector('[data-trial-breakdown="severity"] [data-breakdown-row="high"]') as HTMLElement;
    fireEvent.click(within(row).getByRole('button'));
    expect(onShowCases).toHaveBeenCalledWith({ severity: 'high' });
    const tier = document.querySelector('[data-trial-breakdown="tier"] [data-breakdown-row]') as HTMLElement;
    fireEvent.click(within(tier).getByRole('button'));
    expect(onShowCases).toHaveBeenLastCalledWith({ tier: Number(TELEMETRY.breakdowns.tier[0].key) });
  });

  it('pages a long group 25 rows at a time', () => {
    const t = telemetry();
    t.breakdowns.rule = Array.from({ length: 30 }, (_, i) => ({ ...TELEMETRY.breakdowns.rule[0], key: `rule-${i}`, label: `rule-${i}` }));
    wrap(<TrialBreakdownsView t={t} onShowCases={vi.fn()} />);
    const rules = document.querySelector('[data-trial-breakdown="rule"]') as HTMLElement;
    expect(rules.querySelectorAll('[data-breakdown-row]')).toHaveLength(25);
    expect(rules.textContent).toContain('Showing 25 of 30');
    fireEvent.click(within(rules).getByRole('button', { name: 'Show 25 more' }));
    expect(rules.querySelectorAll('[data-breakdown-row]')).toHaveLength(30);
  });

  it('shows Step use and Lookups by step with the step titles', () => {
    wrap(<TrialBreakdownsView t={telemetry()} onShowCases={vi.fn()} />);
    expect(document.querySelector('[data-trial-step-use]')?.textContent).toContain('How many hosts and ports were touched?');
    expect(document.querySelector('[data-lookup-step="previous-scans"]')?.textContent).toContain('Has this source scanned us before?');
  });

  it('reads a missing value as Not recorded and a tier in words', () => {
    const row = TELEMETRY.breakdowns.severity[0];
    expect(rowLabel('severity', { ...row, key: 'not_recorded' })).toBe('Not recorded');
    expect(rowLabel('tier', { ...row, key: '3' })).toBe('Rule match');
    expect(rowLabel('tier', { ...row, key: '0' })).toBe('Fallback');
    expect(rowLabel('rule', { ...row, key: 'r', label: 'ET SCAN Nmap' })).toBe('ET SCAN Nmap');
  });
});

describe('Over time', () => {
  it('lists the days the reading changed, and the per-day notes', () => {
    wrap(<TrialOverTime t={telemetry()} />);
    const changes = readingChanges(TELEMETRY);
    expect(changes.length).toBeGreaterThan(0);
    const list = document.querySelector('[data-trial-reading-by-day]') as HTMLElement;
    expect(list.querySelectorAll('li')).toHaveLength(changes.length);
    expect(list.textContent).toContain(`${dayLabel(changes[0].day)}: Not enough evidence yet`);
    expect(document.querySelector('[data-trial-over-time]')?.textContent).toContain('Disagreements on open cases are not shown by day.');
  });

  it('says when no day is recorded', () => {
    wrap(<TrialOverTime t={telemetry({ days: [] })} />);
    expect(screen.getByText('No day recorded yet.')).toBeTruthy();
  });

  it('names the zone the days are in, UTC from a server that sends none', () => {
    wrap(<TrialOverTime t={telemetry({ day_zone: 'Europe/London' })} />);
    const caption = 'Days in Europe/London, the day the case caps use; the spend cap counts the UTC day.';
    expect(screen.getByText(caption)).toBeTruthy();
    expect(overTimeCaption(undefined)).toBe('Days in UTC, the day the case caps use; the spend cap counts the UTC day.');
  });

  it('draws whole-day counts as straight lines and the running test as steps', () => {
    wrap(<TrialOverTime t={telemetry()} />);
    expect(document.querySelector('[data-trial-chart="per-day"] [data-trial-day-lines]')?.getAttribute('data-trial-day-lines')).toBe('linear');
    expect(document.querySelector('[data-trial-chart="test-over-time"] [data-trial-day-lines]')?.getAttribute('data-trial-day-lines')).toBe('stepAfter');
    expect(casesValue(3)).toBe('3 cases');
    expect(casesValue(1)).toBe('1 case');
    expect(casesValue(null)).toBe('Not recorded');
  });

  it('writes a day without a weekday or a time, the year only when not this one', () => {
    expect(dayLabel('2026-11-25')).toMatch(/^25 Nov( 2026)?$/);
    expect(dayLabel('2024-01-02')).toBe('2 Jan 2024');
  });
});

describe('the progress card', () => {
  const progress = () => structuredClone(VIEW.progress!);

  it('says a new trial has no paired case yet, and a one-day window "today", never "the last 1 day"', () => {
    wrap(<TrialProgressCard progress={{ ...progress(), projection: 'no_recent_pairs', paired: 0, window_days: 1 }} reading={null} endedAt={null} test={{ b: 0, c: 0 }} />);
    expect(words(document.querySelector('[data-trial-projection]'))).toBe('No paired case yet, so no date can be projected.');
    cleanup();
    wrap(<TrialProgressCard progress={{ ...progress(), projection: 'no_recent_pairs', paired: 5, window_days: 1 }} reading={null} endedAt={null} test={{ b: 0, c: 0 }} />);
    expect(words(document.querySelector('[data-trial-projection]'))).toBe('No paired case today, so no date can be projected.');
    expect(document.body.textContent).not.toContain('last 1 day');
  });

  it("lists the reading's other conditions as sentences, never joined with their capitals", () => {
    const reading = {
      ...VIEW.reading!,
      reasons: [
        { code: 'min_days' as const, have: 0, need: 14 },
        { code: 'min_pairs' as const, have: 0, need: 30 },
      ],
    };
    wrap(<TrialProgressCard progress={progress()} reading={reading} endedAt={null} test={{ b: 0, c: 0 }} />);
    const ahead = document.querySelector('[data-trial-needed-ahead]') as HTMLElement;
    expect(words(ahead.querySelector('p'))).toMatch(/is right on 0\. The reading's other conditions still apply:$/);
    expect([...ahead.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'A reading needs 14 days; the trial has run 0 days.',
      'A reading needs 30 paired cases; there are 0.',
    ]);
  });
});

describe('Sample and spend', () => {
  it('reads the funnel and its reasons as words', () => {
    wrap(<TrialSample t={telemetry()} view={VIEW} />);
    const sampled = document.querySelector('[data-funnel-step="sampled"]') as HTMLElement;
    expect(words(sampled)).toContain('36 of 49');
    expect(words(sampled)).toContain("Not picked at the day's sample rate: 12");
    expect(words(sampled)).not.toMatch(/above_rate|cap_trial/);
    const classified = document.querySelector('[data-funnel-step="classified"]') as HTMLElement;
    expect(words(classified)).not.toMatch(/unlabelled|: waiting/);
    // One word with the Overview and Breakdowns (Round 19 INT, TRIAL 4).
    const differed = document.querySelector('[data-funnel-step="disagreed"]') as HTMLElement;
    expect(words(differed)).toMatch(/^Differed/);
    expect(words(differed)).not.toMatch(/Disagreed/);
  });

  it('hides the spend without permission to view costs', () => {
    wrap(<TrialSample t={telemetry({ cost_withheld: true, spend: { spend_usd: null, per_paired_usd: null, projected_to_target_usd: null, by_model: [], by_role: [] } })} view={VIEW} />);
    expect(document.querySelector('[data-trial-spend-hidden]')?.textContent).toBe(SPEND_HIDDEN_TEXT);
    expect(document.querySelector('[data-trial-spend-card]')?.textContent).not.toMatch(/\$/);
  });

  it('names each limit as Settings does and counts the skipped cases once, in the funnel', () => {
    wrap(<TrialSample t={telemetry()} view={VIEW} />);
    const limits = document.querySelector('[data-trial-limits]') as HTMLElement;
    expect([...limits.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual(Object.values(LIMIT_LABEL));
    for (const label of ['Daily trial spend cap (UTC day)', 'Stop trials at this share of the daily budget', 'Separate investigations per day', 'Cases per trial per day']) {
      expect(SETTINGS_SOURCE).toContain(`label="${label}"`);
    }
    expect(words(limits)).not.toContain(reasonLabel('cap_trial'));
    expect(limits.querySelector('[data-trial-limits-skips]')?.textContent).toBe('1 matched case was not sampled for a limit; the funnel above names each limit.');
  });

  it('shows the blind reviews', () => {
    wrap(<TrialSample t={telemetry()} view={VIEW} />);
    expect(document.querySelector('[data-trial-reviews]')).toBeTruthy();
    expect(document.querySelector('[data-trial-limits]')).toBeTruthy();
  });
});

describe('the words and accessibility', () => {
  it.each(['outcomes', 'breakdowns', 'over_time', 'sample'] as const)('%s carries no em or en dash, never the retired word, and has no axe violations', async (tab) => {
    const { container } = wrap(<TrialTelemetryView tab={tab} state={state()} view={VIEW} titles={new Map()} onShowCases={vi.fn()} />);
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/[–—]/);
    expect(text.toLowerCase()).not.toContain('playbook');
    expect(await axe(container)).toHaveNoViolations();
  });
});

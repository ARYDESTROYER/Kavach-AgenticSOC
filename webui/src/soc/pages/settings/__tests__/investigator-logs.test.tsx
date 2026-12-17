/**
 * Round 20 (LOGS SPEC 6.4, U3): Settings, Advanced, Investigator log access. The switch and
 * the controls it shows, the two log read caps in Per-case caps, a refused save shown at its
 * field, the Console map entry, and the comparison panel in every state (not started,
 * collecting, complete, ended because investigations now read all sources, Demo mode, trials
 * off, already reading all sources, row-level data scope) with its two dialogs (a 422 at its
 * field, a 409 in words, the stop note).
 */
import * as React from 'react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const h = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), get: vi.fn(() => new Promise(() => undefined)), demo: { active: false } }));
vi.mock('@/soc/demo', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/demo')>();
  return { ...actual, useDemo: () => ({ ...actual.useDemo(), active: h.demo.active }) };
});
vi.mock('@/lib/api-investigator-logs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-investigator-logs')>()),
  getInvestigatorLogsComparison: h.get,
  startInvestigatorLogsComparison: h.start,
  stopInvestigatorLogsComparison: h.stop,
}));

import { ApiError } from '@/lib/api';
import type { InvestigatorLogsComparison as ComparisonResponse, Preferences } from '@/lib/types';
import type { RunbookTrialView } from '@/lib/types-runbooks';
import { TooltipProvider } from '@/ui/tooltip';

import { AdvancedSection } from '../advanced';
import { DEMO_MODE_SWITCH_NOTE, INVESTIGATOR_LOGS_CAPTION, InvestigatorLogsGroup, MODE_SWITCH_HELP, tokensHelp } from '../investigator-logs';
import {
  COMPARISON_READING_WORDS,
  DEMO_COMPARISON_TEXT,
  InvestigatorLogsComparison,
  collectingText,
  comparisonState,
  startBoundError,
} from '../investigator-logs-comparison';
import { comparisonText, explainComparisonReading } from '../investigator-logs-explain';
import { SettingsSectionContext } from '../primitives';
import { SETTING_ANCHORS, SETTINGS_SECTIONS_META } from '../settings-sections-meta';

expect.extend(toHaveNoViolations);

afterEach(() => {
  h.start.mockReset();
  h.stop.mockReset();
  h.demo.active = false;
});

/** Text without the Explain triggers' screen-reader suffix. */
function seen(el: HTMLElement): string {
  const copy = el.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('.sr-only').forEach((node) => node.remove());
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function prefs(over: Partial<Preferences> = {}): Preferences {
  return {
    caps: { max_tool_calls: 8, max_tokens: 20000, timeout_seconds: 120, max_log_reads_per_investigation: 12, max_log_reads_per_minute_per_source: 120 },
    investigator_logs: { mode: 'v1', sources: 'all', max_window: '30d', opening_read: true, max_tool_calls: 8, max_tokens: 120000, timeout_seconds: 300, enrich_counterparts: false, mode_version: 0 },
    ...over,
  } as Preferences;
}

function group(p: Preferences, saveError: string | null = null) {
  const update = vi.fn();
  const utils = render(
    <TooltipProvider>
      <SettingsSectionContext.Provider value={{ saveError }}>
        <InvestigatorLogsGroup prefs={p} update={update} comparison={false} />
      </SettingsSectionContext.Provider>
    </TooltipProvider>,
  );
  return { ...utils, update };
}

function trialView(over: Partial<RunbookTrialView> = {}, phase: 'collecting' | 'complete' | 'ended' = 'collecting'): RunbookTrialView {
  const share = (count: number, of: number) => ({ count, of, minimum: 30, rate: of ? count / of : null, interval: null });
  const arm = (arm: 'normal' | 'trial', right: number) => ({
    arm,
    would_close: share(0, 0),
    would_escalate: share(0, 0),
    left_for_person: share(0, 0),
    agreed_with_people: share(right, 40),
    made_no_call: 0,
    missed_threats: arm === 'normal' ? 2 : 0,
    right_calls: share(right, 40),
    median_cost_usd: null,
    median_seconds: null,
  });
  return {
    runbook_id: '@investigator-logs',
    trial: {
      trial_id: 't1',
      version: 2,
      content_hash: '',
      phase,
      started_at: '2026-12-01T00:00:00Z',
      started_by: 'admin',
      ended_at: null,
      ended_by: null,
      end_reason: phase === 'ended' ? 'mode_changed' : null,
      end_note: null,
      settings: { target_pairs: 100, min_days: 14, max_days: 90, sample_rate: null, max_cases_per_day: 20, lookup_dry_run: false, disagreement_review: true },
      subject: 'investigator_mode',
    },
    reading: { reading: phase === 'complete' ? 'trial_ahead' : 'not_enough_evidence', reasons: [], paired: 37, target_pairs: 100, days_running: 9, min_days: 14, alpha: 0.01, interim: true },
    normal: arm('normal', 30),
    with_trial: arm('trial', 35),
    disagreements: {
      paired: 37,
      same_verdict: 30,
      discordant: 7,
      classified: 5,
      trial_right: 4,
      normal_right: 1,
      waiting: 2,
      unlabelled: 0,
      reviews_requested: 0,
      trial_only_missed: [],
      work_off_people: 0,
      work_off_people_false_positive: 0,
      work_off_people_threat: 0,
    },
    test: null,
    people: {
      cases: 40,
      classified: 37,
      false_positive: 30,
      threat: 7,
      resolved: 37,
      median_resolve_seconds: null,
      trial_matched: share(35, 37),
      normal_matched: share(30, 37),
      note: 'comparison, not cause',
    },
    incumbents: [],
    per_rule: [],
    lookups: null,
    separate: null,
    previous: [],
    cost_withheld: true,
    spend_usd: null,
    generated_at: '2026-12-16T00:00:00Z',
    ...over,
  } as unknown as RunbookTrialView;
}

function panel(answer: ComparisonResponse | Error) {
  const load = vi.fn(() => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)));
  const utils = render(
    <TooltipProvider>
      <InvestigatorLogsComparison load={load} />
    </TooltipProvider>,
  );
  return { ...utils, load };
}

describe('Investigator log access group', () => {
  it('shows the switch, off by default, with the caption and help', async () => {
    const { container, update } = group(prefs());
    expect(screen.getByText(INVESTIGATOR_LOGS_CAPTION)).toBeInTheDocument();
    const toggle = screen.getByRole('switch', { name: 'Read all log sources during investigations' });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(MODE_SWITCH_HELP)).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton', { name: 'Tool calls per investigation' })).toBeNull();
    fireEvent.click(toggle);
    expect(update).toHaveBeenCalledWith({ investigator_logs: expect.objectContaining({ mode: 'v2' }) });
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows every v2 control when on, and writes each one', async () => {
    const p = prefs({ investigator_logs: { ...prefs().investigator_logs, mode: 'v2' } });
    const { container, update } = group(p);
    expect(screen.getByRole('switch', { name: 'Read all log sources during investigations' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: "Only the case's own source" }));
    expect(update).toHaveBeenLastCalledWith({ investigator_logs: expect.objectContaining({ sources: 'origin' }) });
    fireEvent.click(screen.getByRole('radio', { name: '7 days' }));
    expect(update).toHaveBeenLastCalledWith({ investigator_logs: expect.objectContaining({ max_window: '7d' }) });
    fireEvent.click(screen.getByRole('switch', { name: 'Opening read' }));
    expect(update).toHaveBeenLastCalledWith({ investigator_logs: expect.objectContaining({ opening_read: false }) });
    fireEvent.click(screen.getByRole('switch', { name: 'Look up addresses found in logs' }));
    expect(update).toHaveBeenLastCalledWith({ investigator_logs: expect.objectContaining({ enrich_counterparts: true }) });
    expect(screen.getByText('The original access uses up to 20,000.')).toBeInTheDocument();
    for (const name of ['Tool calls per investigation', 'Tokens per investigation', 'Time per investigation']) {
      expect(screen.getByRole('spinbutton', { name })).toBeInTheDocument();
    }
    expect(await axe(container)).toHaveNoViolations();
  });

  it('says under the switch, in Demo mode, that investigations read all sources there (SPEC 5.13)', async () => {
    h.demo.active = true;
    const { container } = group(prefs());
    const note = screen.getByTestId('investigator-logs-demo-note');
    expect(note).toHaveTextContent(`Demo mode: ${DEMO_MODE_SWITCH_NOTE}`);
    expect(note).toHaveTextContent('Investigations always read all sources here, so you can see how it works.');
    // The switch still shows the real setting, which the note says Demo never changes.
    expect(screen.getByRole('switch', { name: 'Read all log sources during investigations' })).not.toBeChecked();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('draws no Demo note outside Demo mode', () => {
    group(prefs());
    expect(screen.queryByTestId('investigator-logs-demo-note')).toBeNull();
  });

  it('shows a refused save at the field it names', () => {
    const p = prefs({ investigator_logs: { ...prefs().investigator_logs, mode: 'v2' } });
    group(p, 'Invalid settings: investigator_logs.max_tokens must be at least 1000 (received 10)');
    expect(screen.getByTestId('save-error-investigator_logs.max_tokens')).toHaveTextContent(
      'investigator_logs.max_tokens must be at least 1000 (received 10)',
    );
    expect(screen.queryByTestId('save-error-investigator_logs.max_tool_calls')).toBeNull();
    expect(tokensHelp(undefined)).toBe('The original access uses the per-case token cap.');
  });

  it('adds the two log read caps to Per-case caps, with their maxima, and the Console map entry', async () => {
    const update = vi.fn();
    render(
      <TooltipProvider>
        <SettingsSectionContext.Provider value={{ saveError: 'Invalid settings: caps.max_log_reads_per_investigation must be at most 100 (received 500)' }}>
          <AdvancedSection prefs={prefs()} update={update} />
        </SettingsSectionContext.Provider>
      </TooltipProvider>,
    );
    // The comparison panel is its own lazy chunk: let it land inside act.
    await act(async () => {
      await import('../investigator-logs-comparison');
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(await screen.findByTestId('investigator-logs-comparison')).toBeInTheDocument();
    const reads = screen.getByRole('spinbutton', { name: 'Log reads per investigation' });
    expect(reads).toHaveAttribute('aria-valuemax', '100');
    expect(screen.getByRole('spinbutton', { name: 'Log reads per minute per source' })).toHaveAttribute('aria-valuemax', '6000');
    expect(screen.getByText(/must be at most 100 \(received 500\)/)).toBeInTheDocument();
    const anchor = SETTING_ANCHORS.find((a) => a.anchor === 'advanced-investigator-logs');
    expect(anchor?.section).toBe('advanced');
    expect(anchor?.label).toBe('Investigator log access');
    expect(anchor?.keywords).toEqual(
      expect.arrayContaining(['investigator', 'log access', 'read limit', 'case window', 'opening read', 'read all sources', 'compare']),
    );
    const advanced = SETTINGS_SECTIONS_META.find((s) => s.id === 'advanced');
    expect(advanced?.keywords).toContain('investigator log access');
    expect(advanced?.ownedKeys).toContain('investigator_logs');
  });
});

describe('the comparison panel', () => {
  it('names each state from the route', () => {
    expect(comparisonState({ available: true, reason: null, view: null }).kind).toBe('not_started');
    expect(comparisonState({ available: false, reason: 'demo', view: null })).toEqual({
      kind: 'unavailable',
      text: 'Not available in Demo mode: the comparison runs on your live cases.',
    });
    expect(comparisonState({ available: true, reason: null, view: trialView() }).kind).toBe('collecting');
    expect(comparisonState({ available: true, reason: null, view: trialView({}, 'complete') }).kind).toBe('complete');
    const ended = comparisonState({ available: false, reason: 'mode_is_v2', view: trialView({}, 'ended') });
    expect(ended).toMatchObject({ kind: 'ended', text: 'Ended: investigations now read all sources' });
    expect(collectingText(trialView())).toBe('Collecting: 37 of 100 classified pairs');
    expect(COMPARISON_READING_WORDS.trial_ahead).toBe('Reading all sources ahead');
    // SPEC 5.13's sentence, after the Demo notice's own "Demo mode:".
    expect(DEMO_COMPARISON_TEXT).toBe('Not available here, because the comparison runs on your live cases.');
  });

  it('offers Start when none ran, and starts with the three numbers', async () => {
    h.start.mockResolvedValue({ available: true, reason: null, view: trialView() });
    const { container } = panel({ available: true, reason: null, view: null });
    fireEvent.click(await screen.findByRole('button', { name: 'Start comparison' }));
    const dialog = await screen.findByTestId('comparison-start-dialog');
    expect(within(dialog).getByRole('spinbutton', { name: 'Target pairs' })).toHaveValue('100');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(h.start).toHaveBeenCalledWith({ target_pairs: 100, min_days: 14, max_cases_per_day: 20 }));
    expect(await screen.findByTestId('comparison-collecting')).toHaveTextContent('Collecting: 37 of 100 classified pairs');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows a 422 at its field and a 409 in words', async () => {
    h.start
      .mockRejectedValueOnce(
        new ApiError(422, 'invalid', {
          detail: [{ loc: ['body', 'target_pairs'], msg: 'Input should be greater than or equal to 30', type: 'greater_than_equal' }],
        }),
      )
      .mockRejectedValueOnce(
        new ApiError(409, 'conflict', { detail: { code: 'investigator_logs_trials_off', message: 'Runbook trials are off.' } }),
      );
    panel({ available: true, reason: null, view: null });
    fireEvent.click(await screen.findByRole('button', { name: 'Start comparison' }));
    const dialog = await screen.findByTestId('comparison-start-dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start' }));
    expect(await within(dialog).findByText('Input should be greater than or equal to 30')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Runbook trials are off, so the comparison cannot run.');
  });

  it('collects with a progress bar and stops with an optional note', async () => {
    h.stop.mockResolvedValue({ available: true, reason: null, view: trialView({ trial: { ...trialView().trial!, phase: 'ended', end_reason: 'stopped' } }, 'ended') });
    panel({ available: true, reason: null, view: trialView() });
    expect(await screen.findByRole('progressbar', { name: 'Classified pairs collected' })).toBeInTheDocument();
    expect(screen.getByTestId('comparison-people')).toHaveTextContent('Comparison, not cause');
    fireEvent.click(screen.getByRole('button', { name: 'Stop comparison' }));
    const dialog = await screen.findByTestId('comparison-stop-dialog');
    fireEvent.change(within(dialog).getByLabelText('Note (optional)'), { target: { value: 'Enough for now' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop comparison' }));
    await waitFor(() => expect(h.stop).toHaveBeenCalledWith({ note: 'Enough for now' }));
    expect(await screen.findByTestId('comparison-ended')).toHaveTextContent('Ended: the comparison was stopped');
  });

  it('reads the reading word and the paired counts when complete', async () => {
    panel({ available: true, reason: null, view: trialView({}, 'complete') });
    expect(seen(await screen.findByTestId('comparison-reading'))).toBe('Reading all sources ahead');
    const figures = screen.getByTestId('comparison-figures');
    expect(seen(screen.getByTestId('comparison-paired'))).toBe('37 paired cases; the two disagreed on 7, of which 5 are classified.');
    expect(within(figures).getByRole('row', { name: /Reading all sources/ })).toHaveTextContent('35 of 40');
  });

  it('gives every figure an Explain, in the comparison\'s words', async () => {
    const view = trialView({}, 'complete');
    const { container } = panel({ available: true, reason: null, view });
    await screen.findByTestId('comparison-reading');
    const metrics = Array.from(container.querySelectorAll<HTMLElement>('[data-explain-trigger]')).map(
      (el) => el.dataset.explainMetric,
    );
    expect(metrics).toEqual([
      'trial_reading',
      'investigator_logs_comparison_paired',
      'trial_discordant',
      'investigator_logs_comparison_classified',
      'investigator_logs_comparison_right_calls_v2',
      'investigator_logs_comparison_agreed_v2',
      'trial_missed_threats_trial',
      'investigator_logs_comparison_right_calls_v1',
      'investigator_logs_comparison_agreed_v1',
      'trial_missed_threats_normal',
      'investigator_logs_comparison_people',
    ]);
    const reading = explainComparisonReading(view)!;
    expect(reading.display).toBe('Reading all sources ahead');
    const words = JSON.stringify(reading);
    expect(words).not.toMatch(/Trial (ahead|behind|right)|normal investigation/);
    expect(words).toContain('Original access right more often');
    expect(comparisonText('A confirmed threat the trial would close')).toBe('A confirmed threat reading all sources would close');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('says the comparison ended when investigations read all sources', async () => {
    panel({ available: false, reason: 'mode_is_v2', view: trialView({}, 'ended') });
    expect(await screen.findByTestId('comparison-ended')).toHaveTextContent('Ended: investigations now read all sources');
    expect(screen.queryByRole('button', { name: 'Start comparison' })).toBeNull();
    // The ended line already says why: no second sentence.
    expect(screen.queryByTestId('comparison-ended-why')).toBeNull();
  });

  it('offers no Start after a stopped comparison once investigations read all sources (review LOGS2-R4)', async () => {
    const stopped = trialView({ trial: { ...trialView().trial!, phase: 'ended', end_reason: 'stopped' } }, 'ended');
    panel({ available: false, reason: 'mode_is_v2', view: stopped });
    expect(await screen.findByTestId('comparison-ended')).toHaveTextContent('Ended: the comparison was stopped');
    expect(screen.getByTestId('comparison-ended-why')).toHaveTextContent('Investigations already read all sources, so there is nothing to compare.');
    expect(screen.queryByRole('button', { name: 'Start comparison' })).toBeNull();
  });

  it('returns focus to the opener on Cancel and Escape, and to the new primary button after a start or stop', async () => {
    h.start.mockResolvedValue({ available: true, reason: null, view: trialView() });
    h.stop.mockResolvedValue({ available: true, reason: null, view: trialView({ trial: { ...trialView().trial!, phase: 'ended', end_reason: 'stopped' } }, 'ended') });
    panel({ available: true, reason: null, view: null });
    const opener = await screen.findByRole('button', { name: 'Start comparison' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByTestId('comparison-start-dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByTestId('comparison-start-dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
    fireEvent.click(opener);
    fireEvent.keyDown(await screen.findByTestId('comparison-start-dialog'), { key: 'Escape' });
    await waitFor(() => expect(document.activeElement).toBe(opener));
    fireEvent.click(opener);
    fireEvent.click(within(await screen.findByTestId('comparison-start-dialog')).getByRole('button', { name: 'Start' }));
    const stop = await screen.findByRole('button', { name: 'Stop comparison' });
    await waitFor(() => expect(document.activeElement).toBe(stop));
    fireEvent.click(stop);
    const stopDialog = await screen.findByTestId('comparison-stop-dialog');
    fireEvent.click(within(stopDialog).getByRole('button', { name: 'Stop comparison' }));
    await screen.findByTestId('comparison-ended');
    const again = await screen.findByRole('button', { name: 'Start comparison' });
    await waitFor(() => expect(document.activeElement).toBe(again));
  });

  it('keeps a typed number as typed, says its bound and keeps Start off until it is in range (review LOGS2-X13)', async () => {
    expect(startBoundError('target_pairs', 5)).toBe('At least 30');
    expect(startBoundError('target_pairs', 2001)).toBe('At most 2,000');
    expect(startBoundError('min_days', 14)).toBeNull();
    expect(startBoundError('max_cases_per_day', 2.5)).toBe('A whole number');
    panel({ available: true, reason: null, view: null });
    fireEvent.click(await screen.findByRole('button', { name: 'Start comparison' }));
    const dialog = await screen.findByTestId('comparison-start-dialog');
    expect(within(dialog).getByText('Classified cases both investigations saw, 30 to 2,000.')).toBeInTheDocument();
    const field = within(dialog).getByRole('spinbutton', { name: 'Target pairs' });
    fireEvent.change(field, { target: { value: '5' } });
    fireEvent.blur(field);
    expect(field).toHaveValue('5');
    expect(within(dialog).getByText('At least 30')).toBeInTheDocument();
    const start = within(dialog).getByRole('button', { name: 'Start' });
    expect(start).toBeDisabled();
    fireEvent.click(start);
    expect(h.start).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: '40' } });
    fireEvent.blur(field);
    expect(within(dialog).getByRole('button', { name: 'Start' })).toBeEnabled();
  });

  it.each([
    ['demo', /Demo mode:.*Not available here, because the comparison runs on your live cases/],
    ['trials_off', /Runbook trials are off/],
    ['mode_is_v2', /already read all sources/],
  ] as const)('says why it is unavailable: %s', async (reason, words) => {
    panel({ available: false, reason, view: null });
    expect(await screen.findByTestId('comparison-unavailable')).toHaveTextContent(words);
    expect(screen.queryByRole('button', { name: 'Start comparison' })).toBeNull();
  });

  it('says row-level data scope keeps it unavailable, and offers Retry on another failure', async () => {
    const { unmount } = panel(new ApiError(409, 'scope', { detail: { code: 'investigator_logs_scope_unsupported', message: 'x' } }));
    expect(await screen.findByText('The comparison is not available while row-level data scope is on.')).toBeInTheDocument();
    unmount();
    const { load } = panel(new ApiError(503, 'unavailable', { detail: { code: 'investigator_logs_comparison_unavailable', message: 'x' } }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await act(async () => undefined);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

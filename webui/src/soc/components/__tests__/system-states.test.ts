/**
 * Round 21 (UIG1, SPEC 4.2 and 11.1): one vocabulary for system rows. The worker words and
 * tones are the Health page's, derived by `runtime_health.map_worker`'s rule (its last branch
 * always reads Stopped here, UIG1-D12); a state in progress is neutral, and only an exception
 * takes a colour.
 */
import * as React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { RuntimeHealth, WorkerRow, WorkerState } from '@/lib/types-health';
import { BATCH_STATE_META } from '@/soc/Batch.api';
import { bindTimeFormat } from '@/soc/appearance';
import { WORKER_STATE_WORDS } from '@/soc/health/copy';
import { BackgroundGroup } from '@/soc/health/groups/BackgroundGroup';
import { realSample } from '@/soc/health/__tests__/fixtures';
import {
  batchState,
  jobState,
  proposalState,
  schedulerWorkerKey,
  schedulerWorkerState,
  SYSTEM_WORKER_TONES,
  SYSTEM_WORKER_WORDS,
  tuningRuleState,
  type WorkerStateKey,
} from '../system-states';

const worker = (over: Partial<Parameters<typeof schedulerWorkerKey>[0]> = {}) => ({
  enabled: true,
  gated: false,
  running: true,
  last_error: '',
  last_attempt_at: '2026-12-23T10:00:00Z',
  last_success_at: '2026-12-23T10:00:00Z',
  ...over,
});

describe('scheduler worker states', () => {
  it("follow the backend's order: failing, off, paused, running, stopped", () => {
    const failing = { last_error: 'boom', last_attempt_at: '2026-12-23T11:00:00Z', last_success_at: '2026-12-23T10:00:00Z' };
    // Failing wins over every other state.
    expect(schedulerWorkerKey(worker({ ...failing, enabled: false, gated: true }))).toBe('failing');
    expect(schedulerWorkerKey(worker({ enabled: false, gated: true, running: true }))).toBe('off');
    expect(schedulerWorkerKey(worker({ gated: true, running: true }))).toBe('paused');
    expect(schedulerWorkerKey(worker())).toBe('running');
    expect(schedulerWorkerKey(worker({ running: false }))).toBe('stopped');
  });

  it('a worker that is enabled, not gated and not running is Stopped, never Not started', () => {
    expect(schedulerWorkerState(worker({ running: false }))).toEqual({ words: 'Stopped', tone: 'warning' });
    expect(schedulerWorkerState(worker({ running: false, last_attempt_at: '', last_success_at: '' })).words).toBe('Stopped');
  });

  it('a failing worker needs an attempt newer than its last success', () => {
    expect(schedulerWorkerKey(worker({ last_error: 'boom', last_attempt_at: '2026-12-23T09:00:00Z', last_success_at: '2026-12-23T10:00:00Z' }))).toBe('running');
    expect(schedulerWorkerKey(worker({ last_error: 'boom', last_attempt_at: '2026-12-23T10:00:00Z', last_success_at: '2026-12-23T10:00:00Z' }))).toBe('running');
    expect(schedulerWorkerKey(worker({ last_error: 'boom', last_attempt_at: '2026-12-23T11:00:00Z', last_success_at: '' }))).toBe('failing');
    // An unparsable attempt is not failing (runtime_health._newer).
    expect(schedulerWorkerKey(worker({ last_error: 'boom', last_attempt_at: 'not a time', last_success_at: '' }))).toBe('running');
    // No error: never failing.
    expect(schedulerWorkerKey(worker({ last_error: '', last_attempt_at: '2026-12-23T11:00:00Z', last_success_at: '' }))).toBe('running');
    expect(schedulerWorkerState(worker({ last_error: 'boom', last_success_at: '' }))).toEqual({ words: 'Failing', tone: 'critical' });
  });

  it("the worker words are the Health page's words", () => {
    expect(SYSTEM_WORKER_WORDS).toEqual(WORKER_STATE_WORDS);
  });

  it("the worker tones are the Health page's tones", () => {
    const states: WorkerState[] = ['running', 'paused', 'off', 'failing', 'stopped', 'not_started'];
    const health = realSample() as RuntimeHealth;
    const workers: WorkerRow[] = states.map((state) => ({
      id: `worker_${state}`,
      state,
      cadence: 'continuous',
      scope: 'process',
      error: state === 'failing' ? 'the last pass failed' : null,
    }) as WorkerRow);
    health.background = { ...health.background, workers };
    const { container } = render(
      React.createElement(BackgroundGroup, {
        health,
        t: bindTimeFormat('utc'),
        can: () => true,
        trends: { window: 'hour', history: null, hourHistory: null },
      } as React.ComponentProps<typeof BackgroundGroup>),
    );
    for (const state of states) {
      const row = container.querySelector(`tr[data-worker="worker_${state}"]`);
      expect(row, state).not.toBeNull();
      const dot = row!.querySelector('[data-status-tone]');
      expect(dot, state).not.toBeNull();
      expect(dot!.getAttribute('data-status-tone'), state).toBe(SYSTEM_WORKER_TONES[state as WorkerStateKey]);
      expect(dot!.textContent, state).toBe(SYSTEM_WORKER_WORDS[state as WorkerStateKey]);
    }
  });
});

describe('job, LLM Batch, proposal and tuning rule states', () => {
  it('keep their shipped words', () => {
    expect(['queued', 'running', 'succeeded', 'partial', 'failed', 'cancelled'].map((s) => jobState(s).words)).toEqual([
      'Queued',
      'Running',
      'Succeeded',
      'Partial',
      'Failed',
      'Cancelled',
    ]);
    expect(jobState('waiting_on_lease').words).toBe('Waiting on lease');
    for (const [key, meta] of Object.entries(BATCH_STATE_META)) expect(batchState(key).words).toBe(meta.label);
    expect(batchState('mystery_state').words).toBe('Mystery state');
    expect(proposalState('applying').words).toBe('Applying');
    expect(proposalState('approved').words).toBe('Approved');
    expect(proposalState('approved', { acknowledgement: true }).words).toBe('Acknowledged');
    expect(proposalState('rejected').words).toBe('Rejected');
    expect(proposalState('expired').words).toBe('Expired');
    expect(proposalState('pending').words).toBe('Pending');
    expect(tuningRuleState('attention').words).toBe('Needs attention');
    expect(tuningRuleState('collecting').words).toBe('Collecting');
    expect(tuningRuleState('within').words).toBe('Within target');
  });

  it('only exceptions are coloured; a running job keeps the info tone (SIGNOFF S13)', () => {
    // SIGNOFF S13 amends UIG1-D2: a running job keeps the info tone the Jobs table gave it; a
    // scheduler worker's Running stays neutral, as the Health page draws it.
    expect(jobState('running').tone).toBe('info');
    expect(schedulerWorkerState(worker()).tone).toBe('neutral');
    expect(SYSTEM_WORKER_TONES.running).toBe('neutral');
    for (const s of ['queued', 'succeeded', 'cancelled']) expect(jobState(s).tone, s).toBe('neutral');
    expect(jobState('partial').tone).toBe('warning');
    expect(jobState('failed').tone).toBe('critical');
    for (const s of ['submitted', 'polling', 'retrieving', 'retrieved']) expect(batchState(s).tone, s).toBe('neutral');
    expect(batchState('errored').tone).toBe('critical');
    expect(batchState('expired').tone).toBe('warning');
    for (const s of ['applying', 'approved', 'rejected']) expect(proposalState(s).tone, s).toBe('neutral');
    expect(proposalState('expired').tone).toBe('warning');
    expect(tuningRuleState('attention').tone).toBe('warning');
    expect(tuningRuleState('collecting').tone).toBe('neutral');
    expect(tuningRuleState('within').tone).toBe('neutral');
    // No vocabulary here uses the success tone, and only a running job the info tone: a
    // healthy state is never green.
    const all = [
      ...['queued', 'succeeded', 'partial', 'failed', 'cancelled'].map(jobState),
      ...Object.keys(BATCH_STATE_META).map(batchState),
      ...['applying', 'approved', 'rejected', 'expired'].map((s) => proposalState(s)),
      ...(['attention', 'collecting', 'within'] as const).map(tuningRuleState),
      ...Object.values(SYSTEM_WORKER_TONES).map((tone) => ({ tone, words: '' })),
    ];
    for (const s of all) expect(['success', 'info']).not.toContain(s.tone);
  });
});

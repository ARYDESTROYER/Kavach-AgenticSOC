/**
 * Round 21 (UIG1, SPEC 4.6): system rows state their state as a status dot, neutral when
 * healthy or in progress and coloured only for an exception (a running job keeps the info
 * tone, SIGNOFF S13), and a number as plain text. Each page's part is its own describe block;
 * the mocks below are the union the pages read.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';

import type { BackgroundJob, BackgroundJobsResponse } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  listJobs: vi.fn(),
  genericGet: vi.fn(),
  permissions: new Set<string>(),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      get: mocks.genericGet,
      jobs: { ...actual.api.jobs, list: mocks.listJobs, cancel: vi.fn(), artifact: vi.fn() },
      batch: { getConfig: vi.fn(), putConfig: vi.fn() },
    },
  };
});

vi.mock('@/soc/auth', () => {
  const context = () => ({
    username: 'tester',
    authEnabled: true,
    isAuthenticated: true,
    rbacEnabled: true,
    refresh: vi.fn(),
    hasPermission: (resource: string, action: string) => mocks.permissions.has(`${resource}:${action}`),
  });
  return { useAuth: context, useOptionalAuth: context };
});

vi.mock('@/lib/useEventStream', () => ({ useEventStream: () => ({ live: false }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));

import { TooltipProvider } from '@/ui/tooltip';
import { SYSTEM_WORKER_TONES, SYSTEM_WORKER_WORDS } from '@/soc/components/system-states';
import BatchJobs from '../BatchJobs';

function job(overrides: Partial<BackgroundJob> = {}): BackgroundJob {
  return {
    job_id: 'job-1',
    kind: 'data_export_archive',
    actor: 'tester',
    created_at: '2026-08-13T10:00:00Z',
    started_at: '2026-08-13T10:00:01Z',
    finished_at: null,
    status: 'running',
    progress: { done: 2, total: 6, unit: 'scopes' },
    failures: [],
    failure_count: 0,
    failures_truncated: 0,
    request_fingerprint: 'fp',
    result: null,
    params: { scopes: ['cases'] },
    cancel_requested: false,
    ...overrides,
  };
}

function response(overrides: Partial<BackgroundJobsResponse> = {}): BackgroundJobsResponse {
  return { jobs: [], total: 0, limit: 100, offset: 0, related: null, system_workers: null, ...overrides };
}

/** The dot for a state's words inside a container: its tone and that it is no chip. */
function dot(container: HTMLElement, words: string): HTMLElement {
  const el = within(container).getByText(words).closest('[data-status-tone]') as HTMLElement | null;
  expect(el, `a status dot reading ${words}`).not.toBeNull();
  return el as HTMLElement;
}

/** Six workers, one per worker state the Jobs payload can name. */
const WORKERS = {
  w_running: { enabled: true, gated: false, running: true, cadence: 'daily', last_attempt_at: '2026-08-13T08:00:00Z', last_success_at: '2026-08-13T08:00:00Z', last_error: '', processed: 1 },
  w_paused: { enabled: true, gated: true, running: false, cadence: 'daily', last_attempt_at: null, last_success_at: null, last_error: '', processed: 0 },
  w_off: { enabled: false, gated: false, running: false, cadence: 'daily', last_attempt_at: null, last_success_at: null, last_error: '', processed: 0 },
  w_failing: { enabled: true, gated: false, running: false, cadence: 'daily', last_attempt_at: '2026-08-13T09:00:00Z', last_success_at: '2026-08-13T08:00:00Z', last_error: 'boom', processed: 0 },
  w_stopped: { enabled: true, gated: false, running: false, cadence: 'daily', last_attempt_at: '2026-08-13T08:00:00Z', last_success_at: '2026-08-13T08:00:00Z', last_error: '', processed: 3 },
};
const WORKER_EXPECT: Array<[string, keyof typeof SYSTEM_WORKER_WORDS]> = [
  ['W running', 'running'],
  ['W paused', 'paused'],
  ['W off', 'off'],
  ['W failing', 'failing'],
  ['W stopped', 'stopped'],
];

describe('Jobs (UIG1 4.6.1)', () => {
  beforeEach(() => {
    mocks.permissions = new Set(['models:read', 'automation:read']);
    mocks.genericGet.mockReset();
    mocks.listJobs.mockReset();
  });

  it('Jobs: job status and LLM Batch state are status dots; the discount is text', async () => {
    mocks.listJobs.mockResolvedValue(
      response({
        jobs: [
          job({ job_id: 'job-run', status: 'running' }),
          job({ job_id: 'job-ok', status: 'succeeded', finished_at: '2026-08-13T10:05:00Z' }),
          job({ job_id: 'job-bad', status: 'failed', finished_at: '2026-08-13T10:05:00Z' }),
        ],
        total: 3,
        related: {
          total: 2,
          llm_batches: [
            { id: 'batch-1', provider: 'anthropic', state: 'retrieved', model: 'm', discount: 0.5, requests: 1, retrieved: 1, submitted_at: '2026-08-13T09:00:00Z', polled_at: '2026-08-13T09:30:00Z' },
            { id: 'batch-2', provider: 'openai', state: 'errored', model: 'm', discount: 0.5, requests: 1, retrieved: 0, submitted_at: '2026-08-13T09:00:00Z', polled_at: '2026-08-13T09:30:00Z' },
          ],
        },
      }),
    );
    render(
      <TooltipProvider>
        <BatchJobs />
      </TooltipProvider>,
    );
    const own = await screen.findByRole('region', { name: 'Your jobs' });
    await within(own).findByText('job-run');
    // A running job keeps the info tone (SIGNOFF S13); a finished one is neutral; a failure critical.
    expect(dot(own, 'Running')).toHaveAttribute('data-status-tone', 'info');
    expect(dot(own, 'Succeeded')).toHaveAttribute('data-status-tone', 'neutral');
    expect(dot(own, 'Failed')).toHaveAttribute('data-status-tone', 'critical');
    for (const words of ['Running', 'Succeeded', 'Failed']) expect(dot(own, words)).not.toHaveClass('border');

    const batch = screen.getByTestId('jobs-llm-batch');
    expect(dot(batch, 'Retrieved')).toHaveAttribute('data-status-tone', 'neutral');
    expect(dot(batch, 'Errored')).toHaveAttribute('data-status-tone', 'critical');
    // The discount is a figure in muted text, not a pill.
    const discount = within(batch).getAllByText('50% off')[0];
    expect(discount).toHaveClass('tabular-nums', 'text-muted-foreground');
    expect(discount.closest('[data-status-tone]')).toBeNull();
    expect(discount.querySelector('svg')).toBeNull();
  });

  it('Jobs names a worker\'s state in Health\'s words and tones', async () => {
    mocks.listJobs.mockResolvedValue(response({ system_workers: { scheduler_runtime_running: true, workers: WORKERS } }));
    render(
      <TooltipProvider>
        <BatchJobs />
      </TooltipProvider>,
    );
    const section = await screen.findByRole('region', { name: 'System workers' });
    for (const [title, key] of WORKER_EXPECT) {
      const row = within(section).getByText(title).closest('li') as HTMLElement;
      expect(row, title).not.toBeNull();
      const state = row.querySelector('[data-status-tone]') as HTMLElement;
      expect(state, title).toHaveTextContent(SYSTEM_WORKER_WORDS[key]);
      expect(state, title).toHaveAttribute('data-status-tone', SYSTEM_WORKER_TONES[key]);
    }
    // The old words are gone.
    for (const old of ['Idle', 'Gated', 'Disabled']) expect(section).not.toHaveTextContent(old);
  });
});

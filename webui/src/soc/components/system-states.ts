/**
 * One vocabulary for system rows (Round 21, package UIG1, SPEC section 4.2; ui-standard "Status
 * and actions"): the words and the `StatusDot` tone of a scheduler worker, a background job, an
 * LLM Batch, a proposal and an auto-tuning rule.
 *
 * The healthy default is neutral, and so is a state in progress (queued, polling, retrieving,
 * applying); only an exception takes a colour, and the words always say the state (UIG1-D2). A
 * running background job keeps the info tone the Jobs table always gave it (SIGNOFF S13, which
 * amends UIG1-D2); a scheduler worker's Running stays neutral, as Health draws it. The worker
 * words and tones are the Health page's (`soc/health/copy.ts`
 * `WORKER_STATE_WORDS`, the `WORKER_TONES` of `health/groups/BackgroundGroup.tsx`), pinned against
 * a rendered Health row by a test.
 *
 * Pure: no React. Lazy only (the Jobs, Auto-tuning, Approvals and Inbox chunks import it).
 * Presentation only (#3).
 */
import type { StatusTone } from '@/design-system/status-dot';
import { humanizeToken } from '@/lib/format';
import type { SchedulerWorkerHealth, SystemWorkerHealth } from '@/lib/types';
import { BATCH_STATE_META } from '@/soc/Batch.api';

export interface SystemState {
  words: string;
  tone: StatusTone;
}

/* ------------------------------------------------------------------------------------- */
/* Scheduler workers                                                                       */

export type WorkerStateKey = 'running' | 'paused' | 'off' | 'failing' | 'stopped' | 'not_started';

/** The Health page's worker words (`WORKER_STATE_WORDS`), copied so Jobs never loads Health. */
export const SYSTEM_WORKER_WORDS: Readonly<Record<WorkerStateKey, string>> = {
  running: 'Running',
  paused: 'Paused',
  off: 'Off',
  failing: 'Failing',
  stopped: 'Stopped',
  not_started: 'Not started',
};

/** The Health page's worker tones (`BackgroundGroup`'s `WORKER_TONES`). */
export const SYSTEM_WORKER_TONES: Readonly<Record<WorkerStateKey, StatusTone>> = {
  running: 'neutral',
  paused: 'neutral',
  off: 'neutral',
  failing: 'critical',
  stopped: 'warning',
  not_started: 'neutral',
};

type WorkerFields = Pick<
  SchedulerWorkerHealth | SystemWorkerHealth,
  'enabled' | 'gated' | 'running' | 'last_error' | 'last_attempt_at' | 'last_success_at'
>;

function parsedTime(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/** The last attempt is newer than the last success, or there is none (`runtime_health._newer`). */
function attemptIsNewer(attempt: unknown, success: unknown): boolean {
  const a = parsedTime(attempt);
  if (a === null) return false;
  const b = parsedTime(success);
  return b === null || a > b;
}

/**
 * A worker's state by the rule of `backend/app/engine/runtime_health.py` `map_worker`, in its
 * order: failing (an error, and the last attempt is newer than the last success), off (not
 * enabled), paused (gated), running, else stopped. Health's last branch chooses Stopped or Not
 * started by whether the process started its background work, which the jobs payload does not
 * carry; there the Console always says Stopped, the more cautious word (UIG1-D12).
 */
export function schedulerWorkerKey(worker: WorkerFields): WorkerStateKey {
  if (String(worker.last_error ?? '').trim() && attemptIsNewer(worker.last_attempt_at, worker.last_success_at)) {
    return 'failing';
  }
  if (!worker.enabled) return 'off';
  if (worker.gated) return 'paused';
  if (worker.running) return 'running';
  return 'stopped';
}

export function schedulerWorkerState(worker: WorkerFields): SystemState {
  const key = schedulerWorkerKey(worker);
  return { words: SYSTEM_WORKER_WORDS[key], tone: SYSTEM_WORKER_TONES[key] };
}

/* ------------------------------------------------------------------------------------- */
/* Background jobs, LLM Batches, proposals, tuning rules                                  */

const JOB_STATES: Readonly<Record<string, SystemState>> = {
  queued: { words: 'Queued', tone: 'neutral' },
  // SIGNOFF S13: a running job keeps the info tone of the Jobs table.
  running: { words: 'Running', tone: 'info' },
  succeeded: { words: 'Succeeded', tone: 'neutral' },
  partial: { words: 'Partial', tone: 'warning' },
  failed: { words: 'Failed', tone: 'critical' },
  cancelled: { words: 'Cancelled', tone: 'neutral' },
};

const key = (value: string | null | undefined): string => String(value ?? '').trim().toLowerCase();

/** A background job's status: the shipped words; running in info (S13), partial in warning, failed in critical. */
export function jobState(status: string | null | undefined): SystemState {
  return JOB_STATES[key(status)] ?? { words: humanizeToken(status ?? ''), tone: 'neutral' };
}

const BATCH_TONES: Readonly<Record<string, StatusTone>> = {
  submitted: 'neutral',
  polling: 'neutral',
  retrieving: 'neutral',
  retrieved: 'neutral',
  errored: 'critical',
  expired: 'warning',
};

/** An LLM Batch's state: the words of `BATCH_STATE_META`; errored critical, expired warning. */
export function batchState(state: string | null | undefined): SystemState {
  const k = key(state);
  const meta = (BATCH_STATE_META as Readonly<Record<string, { label: string } | undefined>>)[k];
  return { words: meta?.label ?? humanizeToken(state ?? ''), tone: BATCH_TONES[k] ?? 'neutral' };
}

/** A proposal's decided status (Approvals): expired in warning, every other state neutral. */
export function proposalState(status: string | null | undefined, opts: { acknowledgement?: boolean } = {}): SystemState {
  switch (key(status)) {
    case 'applying':
      return { words: 'Applying', tone: 'neutral' };
    case 'approved':
      return { words: opts.acknowledgement ? 'Acknowledged' : 'Approved', tone: 'neutral' };
    case 'rejected':
      return { words: 'Rejected', tone: 'neutral' };
    case 'expired':
      return { words: 'Expired', tone: 'warning' };
    default:
      return { words: humanizeToken(status ?? ''), tone: 'neutral' };
  }
}

export type TuningRuleState = 'attention' | 'collecting' | 'within';

const TUNING_STATES: Readonly<Record<TuningRuleState, SystemState>> = {
  attention: { words: 'Needs attention', tone: 'warning' },
  collecting: { words: 'Collecting', tone: 'neutral' },
  within: { words: 'Within target', tone: 'neutral' },
};

/** An auto-tuning rule's state: only "Needs attention" takes a colour. */
export function tuningRuleState(state: TuningRuleState): SystemState {
  return TUNING_STATES[state];
}

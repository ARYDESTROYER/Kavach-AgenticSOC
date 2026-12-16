/**
 * Global durable-job observer: SSE nudge + polling fallback + terminal toasts. Its one
 * stream also carries the caller's own chat turns (topic `chat`), which it hands to the
 * chat activity observer (`relayChatFrame`) without reading them.
 */
import * as React from 'react';
import { toast } from 'sonner';

import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errorMessage';
import type { BackgroundJob } from '@/lib/types';
import { useEventStream, type StreamEvent } from '@/lib/useEventStream';
import { relayChatFrame } from '@/soc/chat-activity/store';
import type { Navigate } from '@/soc/router';
import {
  announceJobsChanged,
  downloadJobArtifact,
  isTerminalJobStatus,
  JOB_ACCEPTED_EVENT,
  JOB_TOAST_RELEASED_EVENT,
  jobActionLabel,
  jobDestination,
  jobDestinationFromUrl,
  jobKindLabel,
  jobSummary,
} from './jobs';

const POLL_MS = 10_000;
const POLL_MS_LIVE = 60_000;
const LIST_LIMIT = 100;
const SEEN_LIMIT = 200;
const PENDING_LIMIT = 100;
const STREAM_TOPICS = ['jobs', 'chat'];

function seenStorageKey(actor?: string | null): string {
  return `agentic-soc.jobs.terminal-toasts:${String(actor || 'default')
    .trim()
    .toLowerCase()}`;
}

function pendingStorageKey(actor?: string | null): string {
  return `agentic-soc.jobs.locally-accepted:${String(actor || 'default')
    .trim()
    .toLowerCase()}`;
}

function loadPending(actor?: string | null): Set<string> {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(pendingStorageKey(actor)) || '[]');
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((value): value is string => typeof value === 'string')
        : [],
    );
  } catch {
    return new Set();
  }
}

function persistPending(actor: string | null | undefined, ids: Set<string>): void {
  try {
    window.sessionStorage.setItem(
      pendingStorageKey(actor),
      JSON.stringify(Array.from(ids).slice(-PENDING_LIMIT)),
    );
  } catch {
    /* First-snapshot protection is best-effort when browser storage is unavailable. */
  }
}

function loadSeen(actor?: string | null): Set<string> {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(seenStorageKey(actor)) || '[]');
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((value): value is string => typeof value === 'string')
        : [],
    );
  } catch {
    return new Set();
  }
}

function persistSeen(actor: string | null | undefined, ids: Set<string>): void {
  try {
    const bounded = Array.from(ids).slice(-SEEN_LIMIT);
    window.sessionStorage.setItem(seenStorageKey(actor), JSON.stringify(bounded));
  } catch {
    /* Toast dedupe is best-effort when browser storage is unavailable. */
  }
}

export function terminalJobTitle(job: BackgroundJob): string {
  const label = jobKindLabel(job.kind);
  if (job.status === 'succeeded') return `${label} completed`;
  if (job.status === 'partial') return `${label} completed with failures`;
  if (job.status === 'cancelled') return `${label} cancelled`;
  return `${label} failed`;
}

export function JobMonitor({ actor, onNavigate }: { actor?: string | null; onNavigate: Navigate }) {
  const mountedRef = React.useRef(true);
  const initializedRef = React.useRef(false);
  const requestRef = React.useRef(0);
  const controllerRef = React.useRef<AbortController | null>(null);
  const statusRef = React.useRef(new Map<string, string>());
  const locallyAcceptedRef = React.useRef(loadPending(actor));
  const seenRef = React.useRef(loadSeen(actor));
  // Jobs whose submitting surface reports the outcome itself (announceJobAccepted with
  // `quiet`), and the terminal jobs held for them until that surface releases them. In
  // memory only: after a reload the surface is gone and the durable Inbox has the notice.
  const quietRef = React.useRef(new Set<string>());
  const heldRef = React.useRef(new Map<string, BackgroundJob>());

  React.useEffect(() => {
    seenRef.current = loadSeen(actor);
    initializedRef.current = false;
    statusRef.current = new Map();
    locallyAcceptedRef.current = loadPending(actor);
    quietRef.current = new Set();
    heldRef.current = new Map();
  }, [actor]);

  const showTerminalToast = React.useCallback(
    async (job: BackgroundJob) => {
      if (seenRef.current.has(job.job_id)) return;
      // The daily event review tells its own outcome (its Inbox notice, HUNT SPEC 4.9.2):
      // no second notice as a toast.
      if (job.kind === 'hunt_run') {
        seenRef.current.add(job.job_id);
        persistSeen(actor, seenRef.current);
        return;
      }
      if (quietRef.current.has(job.job_id)) {
        // The surface that waits for it reports the outcome: hold the toast until it
        // either says it did (never shown) or stops waiting first (shown then).
        heldRef.current.set(job.job_id, job);
        return;
      }
      seenRef.current.add(job.job_id);
      persistSeen(actor, seenRef.current);

      // The Inbox notification is the server-owned durable projection and carries
      // the curated destination. Resolve it through a strict same-app allowlist;
      // a missing/older notification falls back to a kind-derived safe surface.
      let destination = jobDestination(job);
      try {
        const response = await api.get<{
          items?: Array<{ job_id?: string | null; url?: string | null }>;
        }>('notifications/inbox', { limit: LIST_LIMIT, offset: 0 });
        const notification = response.items?.find((item) => item.job_id === job.job_id);
        destination = jobDestinationFromUrl(notification?.url) ?? destination;
      } catch {
        // The terminal toast remains useful if the durable Inbox is temporarily
        // unavailable; the Inbox itself will be retried independently.
      }
      if (!mountedRef.current) return;

      const options = {
        description: jobSummary(job),
        duration: 9_000,
        action: {
          label: jobActionLabel(job, destination),
          onClick: () => onNavigate(destination.page, destination.opts),
        },
        ...(job.result?.artifact_id
          ? {
              cancel: {
                label: 'Download',
                onClick: () => {
                  void downloadJobArtifact(job)
                    .then((filename) => toast.success(`Downloaded ${filename}.`))
                    .catch((error) =>
                      toast.error(errorMessage(error, 'Could not download the job artifact.')),
                    );
                },
              },
            }
          : {}),
      };
      const title = terminalJobTitle(job);
      if (job.status === 'succeeded') toast.success(title, options);
      else if (job.status === 'failed') toast.error(title, options);
      else if (job.status === 'cancelled') toast.info(title, options);
      else toast.warning(title, options);
    },
    [actor, onNavigate],
  );

  const refresh = React.useCallback(async () => {
    const requestId = (requestRef.current += 1);
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const response = await api.jobs.list({ limit: LIST_LIMIT, offset: 0 }, controller.signal);
      if (!mountedRef.current || controller.signal.aborted || requestId !== requestRef.current)
        return;
      const jobs = Array.isArray(response.jobs) ? response.jobs : [];
      const previous = statusRef.current;
      const firstSnapshot = !initializedRef.current;

      for (const job of jobs) {
        if (!isTerminalJobStatus(job.status)) continue;
        const locallyAccepted = locallyAcceptedRef.current.has(job.job_id);
        if (firstSnapshot && !locallyAccepted) {
          // Existing terminal history belongs in the durable Inbox; mounting the
          // Console must not replay a wall of stale transient toasts.
          seenRef.current.add(job.job_id);
          continue;
        }
        const prior = previous.get(job.job_id) ?? (locallyAccepted ? 'queued' : undefined);
        if (!isTerminalJobStatus(prior)) void showTerminalToast(job);
        locallyAcceptedRef.current.delete(job.job_id);
        persistPending(actor, locallyAcceptedRef.current);
      }
      if (firstSnapshot) persistSeen(actor, seenRef.current);
      statusRef.current = new Map(jobs.map((job) => [job.job_id, job.status]));
      initializedRef.current = true;
      announceJobsChanged();
    } catch {
      // Quiet by design. The Inbox owns the durable, actionable load error; this
      // shell observer simply keeps polling when SSE or the backend is unavailable.
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, [actor, showTerminalToast]);

  React.useEffect(() => {
    const onAccepted = (event: Event) => {
      const detail = (event as CustomEvent<{ job_id?: unknown; quiet?: unknown }>).detail;
      const jobId = typeof detail?.job_id === 'string' ? detail.job_id.trim() : '';
      if (!jobId) return;
      if (detail?.quiet === true) quietRef.current.add(jobId);
      locallyAcceptedRef.current.add(jobId);
      persistPending(actor, locallyAcceptedRef.current);
      // Always seed queued: even an unusually fast 202 response/list transition to
      // terminal must be observed as a new local operation, never old history.
      statusRef.current.set(jobId, 'queued');
      void refresh();
    };
    const onReleased = (event: Event) => {
      const detail = (event as CustomEvent<{ job_id?: unknown; reported?: unknown }>).detail;
      const jobId = typeof detail?.job_id === 'string' ? detail.job_id.trim() : '';
      if (!jobId || !quietRef.current.delete(jobId)) return;
      const held = heldRef.current.get(jobId);
      heldRef.current.delete(jobId);
      if (detail?.reported === true) {
        // Told already: never toast it, even when this observer sees it end later.
        seenRef.current.add(jobId);
        persistSeen(actor, seenRef.current);
        return;
      }
      if (held) void showTerminalToast(held);
    };
    window.addEventListener(JOB_ACCEPTED_EVENT, onAccepted);
    window.addEventListener(JOB_TOAST_RELEASED_EVENT, onReleased);
    return () => {
      window.removeEventListener(JOB_ACCEPTED_EVENT, onAccepted);
      window.removeEventListener(JOB_TOAST_RELEASED_EVENT, onReleased);
    };
  }, [actor, refresh, showTerminalToast]);

  const onEvent = React.useCallback(
    (event: StreamEvent) => {
      // The chat activity observer takes the `chat.turn` and `chat.read` frames (and an
      // `overflow`); a chat frame is no reason to list jobs again.
      relayChatFrame(event);
      if (event.type.startsWith('chat.') || (typeof document !== 'undefined' && document.hidden)) return;
      void refresh();
    },
    [refresh],
  );
  // This one shell stream also carries the caller's own chat turns (topic `chat`, SPEC
  // D13), so the working indicator hears about a turn started on another device or
  // browser without opening a second connection.
  const { live } = useEventStream(STREAM_TOPICS, { enabled: true, onEvent });

  React.useEffect(() => {
    mountedRef.current = true;
    const tick = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void refresh();
    };
    tick();
    const interval = window.setInterval(tick, live ? POLL_MS_LIVE : POLL_MS);
    const onVisibility = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      mountedRef.current = false;
      requestRef.current += 1;
      controllerRef.current?.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [live, refresh]);

  return null;
}

export default JobMonitor;

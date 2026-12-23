/**
 * Round 19 SRC (sources SPEC 5.3, D10): one test run as check groups, one request per group
 * in order, each rendered as it lands. A group answering `stop: true` ends the run and marks
 * the rest "Not run" with its stop sentence. Stop (or leaving) sends no further group and
 * drops the in-flight answer; the server still finishes that group and audits it.
 *
 * Every check of the run is kept by id, so re-running one check (or a group after an
 * option change) replaces only what it re-ran. All server strings stay plain text (#9).
 */
import * as React from 'react';

import { ApiError } from '@/lib/api';
import { runSourceTestGroup, sourceRefusal } from '@/lib/api-sources';
import type {
  SourceTestCheck,
  SourceTestGroup,
  SourceTestGroupResult,
  SourceTestOptions,
  SourceTestRequest,
  SourceTestSuggestions,
} from '@/lib/types-sources';

export const PULL_GROUPS: SourceTestGroup[] = ['connection', 'identity', 'indices', 'data', 'preview'];
export const PUSH_GROUPS: SourceTestGroup[] = ['receiver'];

export const GROUP_TITLES: Record<SourceTestGroup, string> = {
  connection: 'Connection',
  identity: 'Identity and privileges',
  indices: 'Indices and fields',
  data: 'Data and samples',
  preview: 'Poll preview',
  receiver: 'Receiver',
};

/** The checks each group runs, in order (sources SPEC 4.3, 4.5), for the reserved rows. */
export const GROUP_CHECKS: Record<SourceTestGroup, { id: string; title: string }[]> = {
  connection: [
    { id: 'C1', title: 'URL' },
    { id: 'C2', title: 'Reach and TLS' },
  ],
  identity: [
    { id: 'C3', title: 'Identity' },
    { id: 'C4', title: 'Privileges' },
    { id: 'C5', title: 'Cluster and version' },
  ],
  indices: [
    { id: 'C11', title: 'Field capabilities' },
    { id: 'C7', title: 'Time field' },
    { id: 'C6', title: 'Index resolution' },
    { id: 'C12', title: 'Entity coverage' },
    { id: 'C13', title: 'Mapping coverage' },
  ],
  data: [
    { id: 'C8', title: 'Freshness' },
    // Round 21 (FIX-D19): reserved right after C8, so the group's height holds while it runs.
    { id: 'C24', title: 'Future-dated events' },
    { id: 'C9', title: 'Ingestion lag' },
    { id: 'C10', title: 'Volume' },
    { id: 'C14', title: 'Alerts versus events' },
    { id: 'C15', title: 'Scope filters' },
    { id: 'C18', title: 'Sample events' },
    { id: 'C22', title: 'Reporting hosts' },
    { id: 'C23', title: 'Datasets' },
  ],
  preview: [
    { id: 'C16', title: 'Poll preview' },
    { id: 'C17', title: 'Point in time and window' },
    { id: 'C21', title: 'Latency' },
  ],
  receiver: [
    { id: 'R1', title: 'Endpoint' },
    { id: 'R2', title: 'Authentication' },
    { id: 'R3', title: 'Signed request' },
    { id: 'R4', title: 'Listener' },
    { id: 'R5', title: 'Consumer' },
    { id: 'R6', title: 'Recent deliveries' },
  ],
};

export type GroupPhase = 'waiting' | 'running' | 'done' | 'not_run' | 'failed';

export interface GroupState {
  phase: GroupPhase;
  result: SourceTestGroupResult | null;
  /** The sentence under the group header for a stopped or failed group. */
  note: string | null;
}

export type RunStatus = 'idle' | 'running' | 'done' | 'stopped' | 'error';

/** What a run tests: a saved source as stored, or a draft (never stored). */
export type TestTarget =
  | { kind: 'saved'; sourceId: string; push: boolean }
  | {
      kind: 'draft';
      push: boolean;
      sourceId?: string | null;
      sourceType: string;
      config: Record<string, unknown>;
      secrets: Record<string, string>;
      useDeployment?: boolean;
    };

export interface TestRunState {
  runId: string | null;
  status: RunStatus;
  groups: Partial<Record<SourceTestGroup, GroupState>>;
  /** Every check of the run by id (the latest answer for each). */
  checks: Record<string, SourceTestCheck>;
  suggestions: SourceTestSuggestions | null;
  stopReason: string | null;
  /** A route refusal or failure that ended the run (busy, audit unavailable). */
  error: string | null;
  startedAt: number | null;
  finishedAt: number | null;
  /** The first failed check of this run, scrolled into view once. */
  firstFailId: string | null;
  /** The run's stored report was written (a saved source with no draft change). */
  stored: boolean;
  /** Check ids re-running alone. */
  rerunning: string[];
  /** The last group answer of the run (for its metadata: endpoint, feeds tested). */
  last: SourceTestGroupResult | null;
  /**
   * Bumped when a run in flight was dropped by an unmount that turned out to be a remount
   * (React's StrictMode, a moved subtree): an owner that runs by itself runs again then.
   */
  epoch: number;
}

const EMPTY: TestRunState = {
  runId: null,
  status: 'idle',
  groups: {},
  checks: {},
  suggestions: null,
  stopReason: null,
  error: null,
  startedAt: null,
  finishedAt: null,
  firstFailId: null,
  stored: false,
  rerunning: [],
  last: null,
  epoch: 0,
};

function newRunId(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') crypto.getRandomValues(bytes);
  else for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function bodyFor(
  target: TestTarget,
  runId: string,
  group: SourceTestGroup,
  options: SourceTestOptions,
  check?: string | null,
): SourceTestRequest {
  if (target.kind === 'saved') {
    return { run_id: runId, group, check: check ?? null, source_id: target.sourceId, options };
  }
  return {
    run_id: runId,
    group,
    check: check ?? null,
    source_id: target.sourceId ?? null,
    source_type: target.sourceType,
    config: target.config,
    secrets: target.secrets,
    options: { ...options, use_deployment: Boolean(target.useDeployment) },
  };
}

/** The sentence for a failed group request (a coded refusal's message, else a fixed one). */
export function requestFailure(error: unknown): string {
  const refusal = sourceRefusal(error);
  if (refusal) return refusal.message;
  if (error instanceof ApiError && error.status === 0) return 'The backend could not be reached. Try again.';
  return 'The test request failed. Try again.';
}

export interface UseSourceTestRun {
  state: TestRunState;
  /** Run every group (or the given ones) in order with a new run id. */
  run: (groups?: SourceTestGroup[]) => Promise<void>;
  /** Re-run some groups within the current run (an option change). */
  rerunGroups: (groups: SourceTestGroup[]) => Promise<void>;
  /** Re-run one check alone. */
  rerunCheck: (group: SourceTestGroup, checkId: string, extra?: Partial<SourceTestOptions>) => Promise<SourceTestCheck | null>;
  stop: () => void;
  reset: () => void;
}

/**
 * The run controller. `target` and `options` are read at call time, so a draft edited
 * between runs is tested as it is now.
 */
export function useSourceTestRun(target: TestTarget | null, options: SourceTestOptions): UseSourceTestRun {
  const [state, setState] = React.useState<TestRunState>(EMPTY);
  const targetRef = React.useRef(target);
  targetRef.current = target;
  const optionsRef = React.useRef(options);
  optionsRef.current = options;
  const stateRef = React.useRef(state);
  stateRef.current = state;
  /** The run generation: an answer from an older generation is dropped (Stop, a new run). */
  const generation = React.useRef(0);
  const abort = React.useRef<AbortController | null>(null);
  /** A run is in flight (set when it starts, cleared when it ends or stops). */
  const inFlight = React.useRef(false);
  /** The unmount below dropped a run in flight. */
  const interrupted = React.useRef(false);

  React.useEffect(() => {
    if (interrupted.current) {
      // SRC-X4: an unmount that was a remount (StrictMode) dropped the run in flight.
      // Back to idle with a new epoch, so an owner that runs by itself runs again.
      interrupted.current = false;
      setState((prev) => ({ ...EMPTY, epoch: prev.epoch + 1 }));
    }
    return () => {
      // Leaving the page or closing the flow mid-run stops it silently.
      if (inFlight.current) interrupted.current = true;
      inFlight.current = false;
      generation.current += 1;
      abort.current?.abort();
    };
  }, []);

  const applyResult = React.useCallback((result: SourceTestGroupResult, gen: number) => {
    if (gen !== generation.current) return;
    setState((prev) => {
      const checks = { ...prev.checks };
      let firstFailId = prev.firstFailId;
      for (const c of result.checks) {
        checks[c.id] = c;
        if (!firstFailId && c.status === 'fail') firstFailId = c.id;
      }
      return {
        ...prev,
        checks,
        firstFailId,
        last: result,
        stored: prev.stored || result.stored,
        suggestions: result.suggestions ?? prev.suggestions,
        groups: { ...prev.groups, [result.group]: { phase: 'done', result, note: null } },
      };
    });
  }, []);

  const runGroups = React.useCallback(
    async (groups: SourceTestGroup[], fresh: boolean) => {
      const t = targetRef.current;
      if (!t || !groups.length) return;
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      generation.current += 1;
      const gen = generation.current;
      inFlight.current = true;
      const runId = fresh || !stateRef.current.runId ? newRunId() : (stateRef.current.runId as string);
      const all = t.push ? PUSH_GROUPS : PULL_GROUPS;
      setState((prev) => {
        const base = fresh ? { ...EMPTY, epoch: prev.epoch } : { ...prev };
        const groupStates = { ...(fresh ? {} : prev.groups) };
        for (const g of fresh ? all : groups) {
          groupStates[g] = { phase: groups.includes(g) ? 'waiting' : groupStates[g]?.phase ?? 'not_run', result: groupStates[g]?.result ?? null, note: null };
        }
        return {
          ...base,
          runId,
          status: 'running',
          groups: groupStates,
          error: null,
          stopReason: fresh ? null : prev.stopReason,
          startedAt: Date.now(),
          finishedAt: null,
          firstFailId: fresh ? null : prev.firstFailId,
          stored: fresh ? false : prev.stored,
        };
      });
      for (let i = 0; i < groups.length; i += 1) {
        const group = groups[i];
        if (gen !== generation.current) return;
        setState((prev) => ({
          ...prev,
          groups: { ...prev.groups, [group]: { phase: 'running', result: prev.groups[group]?.result ?? null, note: null } },
        }));
        let result: SourceTestGroupResult;
        try {
          result = await runSourceTestGroup(bodyFor(t, runId, group, optionsRef.current), controller.signal);
        } catch (error) {
          if (gen !== generation.current || controller.signal.aborted) return;
          const sentence = requestFailure(error);
          setState((prev) => {
            const groupStates = { ...prev.groups };
            groupStates[group] = { phase: 'failed', result: null, note: sentence };
            for (const later of groups.slice(i + 1)) groupStates[later] = { phase: 'not_run', result: null, note: null };
            return { ...prev, status: 'error', error: sentence, groups: groupStates, finishedAt: Date.now() };
          });
          inFlight.current = false;
          return;
        }
        if (gen !== generation.current) return;
        applyResult(result, gen);
        if (result.stop) {
          const reason = result.stop_reason ?? 'The test stopped.';
          setState((prev) => {
            const groupStates = { ...prev.groups };
            for (const later of groups.slice(i + 1)) groupStates[later] = { phase: 'not_run', result: null, note: reason };
            return { ...prev, status: 'done', stopReason: reason, groups: groupStates, finishedAt: Date.now() };
          });
          inFlight.current = false;
          return;
        }
      }
      if (gen !== generation.current) return;
      inFlight.current = false;
      setState((prev) => ({ ...prev, status: 'done', finishedAt: Date.now() }));
    },
    [applyResult],
  );

  const run = React.useCallback(
    async (groups?: SourceTestGroup[]) => {
      const t = targetRef.current;
      if (!t) return;
      await runGroups(groups ?? (t.push ? PUSH_GROUPS : PULL_GROUPS), true);
    },
    [runGroups],
  );

  const rerunGroups = React.useCallback((groups: SourceTestGroup[]) => runGroups(groups, false), [runGroups]);

  const rerunCheck = React.useCallback(
    async (group: SourceTestGroup, checkId: string, extra?: Partial<SourceTestOptions>) => {
      const t = targetRef.current;
      if (!t) return null;
      const runId = stateRef.current.runId ?? newRunId();
      setState((prev) => ({ ...prev, runId, rerunning: [...prev.rerunning, checkId] }));
      const gen = generation.current;
      try {
        const result = await runSourceTestGroup(
          bodyFor(t, runId, group, { ...optionsRef.current, ...(extra ?? {}) }, checkId),
        );
        if (gen !== generation.current) return null;
        setState((prev) => {
          const checks = { ...prev.checks };
          for (const c of result.checks) checks[c.id] = c;
          return {
            ...prev,
            checks,
            suggestions: result.suggestions ?? prev.suggestions,
            rerunning: prev.rerunning.filter((id) => id !== checkId),
            // A check re-run from the stored report keeps the panel on that report, with
            // the re-run check laid over it (SRC-X2); a run of this session stays as it is.
            status: prev.status,
          };
        });
        return result.checks.find((c) => c.id === checkId) ?? result.checks[0] ?? null;
      } catch (error) {
        const sentence = requestFailure(error);
        setState((prev) => ({ ...prev, error: sentence, rerunning: prev.rerunning.filter((id) => id !== checkId) }));
        return null;
      }
    },
    [],
  );

  const stop = React.useCallback(() => {
    generation.current += 1;
    inFlight.current = false;
    abort.current?.abort();
    setState((prev) => {
      if (prev.status !== 'running') return prev;
      const groups = { ...prev.groups };
      for (const [g, gs] of Object.entries(groups)) {
        if (gs && (gs.phase === 'waiting' || gs.phase === 'running')) {
          groups[g as SourceTestGroup] = { phase: 'not_run', result: gs.result, note: 'Stopped by you.' };
        }
      }
      return { ...prev, status: 'stopped', groups, stopReason: 'Stopped by you.', finishedAt: Date.now() };
    });
  }, []);

  const reset = React.useCallback(() => {
    generation.current += 1;
    inFlight.current = false;
    abort.current?.abort();
    setState((prev) => ({ ...EMPTY, epoch: prev.epoch }));
  }, []);

  return { state, run, rerunGroups, rerunCheck, stop, reset };
}

/** Counts of a run's checks by status. */
export function runCounts(checks: Record<string, SourceTestCheck>): Record<string, number> {
  const counts: Record<string, number> = { pass: 0, warn: 0, fail: 0, not_permitted: 0, skipped: 0, info: 0 };
  for (const c of Object.values(checks)) counts[c.status] = (counts[c.status] ?? 0) + 1;
  return counts;
}

/** The overall reading of a run, as the stored report computes it. */
export function runOverall(state: TestRunState, push: boolean): 'ready' | 'warnings' | 'problems' | 'incomplete' {
  const checks = Object.values(state.checks);
  if (checks.some((c) => c.status === 'fail')) return 'problems';
  const groups = push ? PUSH_GROUPS : PULL_GROUPS;
  if (groups.some((g) => state.groups[g]?.phase !== 'done')) return 'incomplete';
  if (checks.some((c) => c.status === 'warn')) return 'warnings';
  return 'ready';
}

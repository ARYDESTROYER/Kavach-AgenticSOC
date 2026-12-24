/**
 * The tour runner (Round 21 TOUR SPEC 5.5), a pure reducer over the planned steps.
 *
 * `travel` says how the current step was reached: `forward` (Next, a start), `back`,
 * `resume` (after a modal dialog closed), `quiet` (the person opened a case themselves) or
 * `recover` (a step shown as missing found its anchor after all, as when a slow page drew it
 * late). Only `forward` and `back` move focus to the step's heading (TOUR-D20); the host
 * announces a step reached `quiet` or `resume`, since no focus move does.
 *
 * | State | Event | Next state |
 * |---|---|---|
 * | any | START | preparing at `at`, forward (a running tour is replaced) |
 * | preparing | RESOLVED anchor or fallback | showing; a fallback on an `opensCase` step removes the `needsCase` steps; a fallback removes the later steps whose `needsAnchorOf` names this step |
 * | preparing | RESOLVED none, optional | the step is removed; preparing at the same index (index minus one going back); closed when nothing is left |
 * | preparing | RESOLVED none, required | showing centred with the missing line |
 * | preparing | RESOLVED none, no anchor by design | showing centred, no missing line |
 * | showing | NEXT on the last step | ended done |
 * | showing | NEXT | preparing at index plus one, forward; with no case open after an `opensCase` step, its `needsCase` steps go first |
 * | showing | CASE_OPENED on an `opensCase` step | preparing at index plus one, quiet |
| showing, missing | RECOVERED anchor or fallback | showing, not centred, not missing, recover (the same removals as RESOLVED) |
 * | showing | BACK (index above 0) | preparing at index minus one, back |
 * | preparing, showing, hidden | CLOSE | ended closed |
 * | preparing, showing | DIALOG_OPENED | hidden |
 * | hidden | DIALOG_CLOSED | preparing at the same index, resume |
 * | preparing, showing, hidden | ROUTE_LEFT | paused |
 * | preparing | BLOCKED | ended blocked |
 * | ended, paused | anything but START | unchanged |
 */
import type { PlannedStep } from './plan';

export type Travel = 'forward' | 'back' | 'resume' | 'quiet' | 'recover';
export type Via = 'anchor' | 'fallback' | 'none';
export type TourOutcome = 'done' | 'closed' | 'blocked';

interface Base {
  plan: readonly PlannedStep[];
  index: number;
}

export type RunState =
  | { status: 'idle' }
  | (Base & { status: 'preparing'; travel: Travel })
  | (Base & { status: 'showing'; travel: Travel; via: Via; centred: boolean; missing: boolean })
  | (Base & { status: 'hidden' })
  | (Base & { status: 'paused' })
  | (Base & { status: 'ended'; outcome: TourOutcome });

export type RunEvent =
  | { type: 'START'; plan: readonly PlannedStep[]; at?: number }
  | { type: 'RESOLVED'; via: Via }
  | { type: 'RECOVERED'; via: 'anchor' | 'fallback' }
  | { type: 'NEXT'; caseOpen?: boolean }
  | { type: 'CASE_OPENED' }
  | { type: 'BACK' }
  | { type: 'CLOSE' }
  | { type: 'DIALOG_OPENED' }
  | { type: 'DIALOG_CLOSED' }
  | { type: 'ROUTE_LEFT' }
  | { type: 'BLOCKED' };

export const IDLE: RunState = { status: 'idle' };

const withoutNeedsCase = (plan: readonly PlannedStep[], index: number) => {
  // Keep every step up to the current one, then drop the later steps that need a case.
  const kept = plan.filter((step, i) => i <= index || !step.needsCase);
  return kept;
};

/** The plan once the step at `index` resolved `via` a fallback or its anchor. */
function afterResolution(plan: readonly PlannedStep[], index: number, via: 'anchor' | 'fallback'): readonly PlannedStep[] {
  if (via !== 'fallback') return plan;
  const step = plan[index];
  let kept = step?.opensCase ? withoutNeedsCase(plan, index) : plan;
  if (step) kept = kept.filter((other, i) => i <= index || other.needsAnchorOf !== step.id);
  return kept;
}

function prepare(plan: readonly PlannedStep[], index: number, travel: Travel): RunState {
  if (plan.length === 0) return { status: 'ended', outcome: 'closed', plan, index: 0 };
  if (index >= plan.length) return { status: 'ended', outcome: 'done', plan, index: plan.length - 1 };
  return { status: 'preparing', plan, index: Math.max(0, index), travel };
}

export function tourReducer(state: RunState, event: RunEvent): RunState {
  if (event.type === 'START') {
    const at = Math.min(Math.max(0, event.at ?? 0), Math.max(0, event.plan.length - 1));
    if (event.plan.length === 0) return { status: 'ended', outcome: 'closed', plan: event.plan, index: 0 };
    return { status: 'preparing', plan: event.plan, index: at, travel: 'forward' };
  }
  if (state.status === 'idle' || state.status === 'ended' || state.status === 'paused') return state;

  switch (event.type) {
    case 'RESOLVED': {
      if (state.status !== 'preparing') return state;
      const step = state.plan[state.index];
      if (event.via === 'anchor' || event.via === 'fallback') {
        const plan = afterResolution(state.plan, state.index, event.via);
        return { status: 'showing', plan, index: state.index, travel: state.travel, via: event.via, centred: false, missing: false };
      }
      // A step with no anchor and no fallback is centred by design: it is never missing,
      // never removed as optional, and draws no missing line.
      if (step && step.anchor === null && step.fallbacks.length === 0) {
        return { status: 'showing', plan: state.plan, index: state.index, travel: state.travel, via: 'none', centred: true, missing: false };
      }
      if (step?.optional) {
        const plan = state.plan.filter((_, i) => i !== state.index);
        if (plan.length === 0) return { status: 'ended', outcome: 'closed', plan, index: 0 };
        const index = state.travel === 'back' ? state.index - 1 : state.index;
        return prepare(plan, index, state.travel);
      }
      return { status: 'showing', plan: state.plan, index: state.index, travel: state.travel, via: 'none', centred: true, missing: true };
    }
    case 'RECOVERED': {
      if (state.status !== 'showing' || !state.missing) return state;
      const plan = afterResolution(state.plan, state.index, event.via);
      return { status: 'showing', plan, index: state.index, travel: 'recover', via: event.via, centred: false, missing: false };
    }
    case 'NEXT': {
      if (state.status !== 'showing') return state;
      const step = state.plan[state.index];
      const plan = step?.opensCase && event.caseOpen === false ? withoutNeedsCase(state.plan, state.index) : state.plan;
      if (state.index >= plan.length - 1) return { status: 'ended', outcome: 'done', plan, index: state.index };
      return prepare(plan, state.index + 1, 'forward');
    }
    case 'CASE_OPENED': {
      if (state.status !== 'showing' || !state.plan[state.index]?.opensCase) return state;
      if (state.index >= state.plan.length - 1) return state;
      return prepare(state.plan, state.index + 1, 'quiet');
    }
    case 'BACK': {
      if (state.status !== 'showing' || state.index <= 0) return state;
      return prepare(state.plan, state.index - 1, 'back');
    }
    case 'CLOSE':
      return { status: 'ended', outcome: 'closed', plan: state.plan, index: state.index };
    case 'DIALOG_OPENED':
      if (state.status !== 'preparing' && state.status !== 'showing') return state;
      return { status: 'hidden', plan: state.plan, index: state.index };
    case 'DIALOG_CLOSED':
      if (state.status !== 'hidden') return state;
      return prepare(state.plan, state.index, 'resume');
    case 'ROUTE_LEFT':
      return { status: 'paused', plan: state.plan, index: state.index };
    case 'BLOCKED':
      if (state.status !== 'preparing') return state;
      return { status: 'ended', outcome: 'blocked', plan: state.plan, index: state.index };
    default:
      return state;
  }
}

/** "Step n of total" for the current plan (it changes when a step is removed). */
export function progressOf(state: RunState): { n: number; total: number } | null {
  if (state.status === 'idle') return null;
  return { n: Math.min(state.index + 1, state.plan.length), total: state.plan.length };
}

/**
 * The editor's trial affordance (Round 19 TRIAL, SPEC §5.1): which trial control the header
 * shows for a runbook and a viewer, and the line under the governance strip that says why it
 * cannot be used. A pure function of the facts the editor already holds, so each row of the
 * spec's table is one test.
 *
 * The operator asked "why no button to put to trial?": a publisher now always sees a trial
 * control on an operator runbook, a built-in or a retired one, enabled or with its reason,
 * and in Demo mode the control opens what it would open with the submit held back.
 */
import type { RunbookTrialEligibility } from '@/lib/types-runbooks';

import {
  BUILTIN_TRIAL_TEXT,
  PUBLISHER_TRIAL_TEXT,
  RETIRED_TRIAL_TEXT,
  UNSAVED_TRIAL_TEXT,
} from '../trial/text';

export interface TrialAffordanceInput {
  isNew: boolean;
  demo: boolean;
  canPublish: boolean;
  canManage: boolean;
  builtin: boolean;
  retired: boolean;
  /** A version is live (published and not retired). */
  hasLive: boolean;
  /** A draft or a version in review exists. */
  hasWorking: boolean;
  /** A trial is running (collecting or complete). */
  trialRunning: boolean;
  /** Unsaved edits on top of the version shown. */
  dirty: boolean;
  /** The server's eligibility of the working version (null when it sent none). */
  eligibility: RunbookTrialEligibility | null;
}

/** The line under the governance strip. */
export type TrialReasonLine =
  | { kind: 'reason'; text: string; duplicate?: boolean }
  | { kind: 'muted'; text: string }
  | null;

export type TrialAffordance =
  /** Nothing in the header (a new runbook, a reader, or a published built-in for a manager). */
  | { control: 'none'; reason: TrialReasonLine }
  /**
   * Start trial: `ready` opens the dialog (primary); otherwise it is soft-disabled with the
   * reason line. In Demo mode a ready Start trial opens the dialog with its submit held back.
   */
  | { control: 'start'; ready: boolean; reason: TrialReasonLine }
  /** Trial a change: a published runbook with no working version and no trial (the chooser). */
  | { control: 'change'; reason: TrialReasonLine }
  /** A trial runs: Publish leads (Stop trial is in More), as in Round 17. */
  | { control: 'running'; reason: TrialReasonLine };

/** The trial control and its reason line for the facts of one render. */
export function trialAffordance(input: TrialAffordanceInput): TrialAffordance {
  const { isNew, canPublish, canManage, builtin, retired, hasLive, hasWorking, trialRunning, dirty, eligibility } = input;
  if (isNew) return { control: 'none', reason: null };
  if (!canPublish) {
    // A manager without publish rights writes the version; a publisher trials it.
    if (canManage && hasWorking && !builtin && !retired && !trialRunning) {
      return { control: 'none', reason: { kind: 'muted', text: PUBLISHER_TRIAL_TEXT } };
    }
    return { control: 'none', reason: null };
  }
  if (builtin) return { control: 'start', ready: false, reason: { kind: 'reason', text: BUILTIN_TRIAL_TEXT, duplicate: canManage } };
  if (retired) return { control: 'start', ready: false, reason: { kind: 'reason', text: RETIRED_TRIAL_TEXT } };
  if (trialRunning) return { control: 'running', reason: null };
  if (dirty) return { control: 'start', ready: false, reason: { kind: 'reason', text: UNSAVED_TRIAL_TEXT } };
  if (hasWorking) {
    // An older server that sends no eligibility shows no Start trial (Round 17 behaviour).
    if (!eligibility) return { control: 'none', reason: null };
    if (eligibility.eligible) return { control: 'start', ready: true, reason: null };
    return { control: 'start', ready: false, reason: { kind: 'reason', text: `Start trial is not available: ${eligibility.message}` } };
  }
  if (hasLive) return { control: 'change', reason: null };
  return { control: 'none', reason: null };
}

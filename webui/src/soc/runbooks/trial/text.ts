/**
 * Runbook trials: every fixed string and the pure wording helpers (Round 17).
 *
 * A trial runs a version that is in review in a separate investigation beside the normal
 * one, on the same new cases, and compares what Agentic SOC would do. The words are the
 * operator's: "In trial" for the state, "Start trial", "Publish" and "Stop trial" for the
 * actions. Copy is plain sentence case with no em or en dashes; stored values (a rule
 * name, a person) are rendered as text nodes by the components, never as markup (#9).
 */
import type {
  RunbookTrialAction,
  RunbookTrialEndReason,
  RunbookTrialExclusion,
  RunbookTrialIncumbentKind,
  RunbookTrialMetaView,
  RunbookTrialPhase,
  RunbookTrialReading,
  RunbookTrialReadingReason,
  RunbookTrialReadingView,
  RunbookTrialRecordView,
  RunbookTrialShare,
  RunbookTrialSummary,
} from '@/lib/types-runbooks';
import type { StatusTone } from '@/design-system';
import { percentOf, trimmed } from '@/lib/explain/rounding';

import { formatCalendarDay, formatDay } from '../shared/dates';
import { ENTITY_TYPE_LABEL } from '../shared/labels';

/** What a trial is, word for word on the Trial view and in the Start trial dialog. */
export const TRIAL_STATEMENT =
  "A trial runs this runbook's guidance in a separate investigation beside the normal one, on the same new cases. It never changes a case, a verdict or what Agentic SOC decides. The normal investigation is the AI as it runs today, with whatever runbook guided it (none, an earlier version or another runbook). It measures the AI investigation only; the steps people follow are measured after you publish. Figures describe the trial's sampled cases.";

/** The People column's label, on every view of it. */
export const PEOPLE_NOTE = 'Comparison, not cause';

/** Why the comparison does not include a randomised human arm (a known limitation). */
export const PEOPLE_LIMIT =
  'People are compared on the cases the normal investigation sent to them. A trial does not give this runbook to people on live cases, so how people work with it is measured after you publish.';

/**
 * Both answers of a record read this, for every viewer, while a classification can still
 * arrive and none has: the case is open, or it is closed with a review of it pending.
 */
export const HIDDEN_UNTIL_CLOSED = 'Hidden while the case is open or in review';

/**
 * What the Trial view, Publish and the Start trial dialog say while row-level data scope
 * applies to the viewer: a trial's figures come from every case it sampled, so the server
 * withholds them (`409 runbook_scope_unsupported`, and a preview that counts no case and
 * says `scoped`), as it does the runbook metrics.
 */
export const TRIAL_SCOPE_TEXT = 'Trial figures are hidden while row-level data scope is on.';

/** The records table's rule, in one line. */
export const HIDDEN_RULE = 'Both answers stay hidden until the case is classified, or closed with no review pending';

export const READING_LABEL: Readonly<Record<RunbookTrialReading, string>> = {
  trial_ahead: 'Trial ahead',
  no_clear_difference: 'No clear difference',
  trial_behind: 'Trial behind',
  not_enough_evidence: 'Not enough evidence yet',
};

/** The reading's status tone: evidence of a difference is coloured, no reading is quiet. */
export const READING_TONE: Readonly<Record<RunbookTrialReading, StatusTone>> = {
  trial_ahead: 'success',
  no_clear_difference: 'neutral',
  trial_behind: 'critical',
  not_enough_evidence: 'info',
};

export const PHASE_LABEL: Readonly<Record<RunbookTrialPhase, string>> = {
  collecting: 'Sampling new cases',
  complete: 'Sampling complete, waiting for a decision',
  ended: 'Ended',
};

export const END_REASON_LABEL: Readonly<Record<RunbookTrialEndReason, string>> = {
  published: 'Published',
  stopped: 'Stopped',
  sent_back: 'Sent back to draft',
  retired: 'Runbook retired',
  version_changed: 'The version changed',
  mode_changed: 'Investigations now read all sources',
};

export const ACTION_LABEL: Readonly<Record<RunbookTrialAction, string>> = {
  close: 'Would close',
  escalate: 'Would escalate',
  person: 'Left for a person',
};

export const EXCLUSION_LABEL: Readonly<Record<RunbookTrialExclusion, string>> = {
  policy_drift: 'The close policy changed between the two',
  trial_lost_match: 'Another runbook matched when it ran',
  lost_on_restart: 'Lost when the server restarted',
  failed: 'The separate investigation failed',
  timeout: 'The separate investigation timed out',
  budget: 'Stopped by the AI budget',
  kill_switch: 'The AI kill switch was on',
  spend_cap: 'The trials’ daily spend cap was reached',
  headroom: 'The day’s AI spend was near the budget',
  reset: 'Cleared by a reset',
  trial_ended: 'The trial ended before it ran',
  demo_paused: 'Demo Mode paused real trials while it waited or ran',
  guidance_unavailable: 'The live run’s guidance could not be given to it',
};

/** How the separate investigation of one case ended (its stored status), in words. */
export const SHADOW_STATUS_LABEL: Readonly<Record<string, string>> = {
  pending: 'Still running',
  ok: 'Finished',
  identical: 'The same by construction',
  failed: 'Failed',
  timeout: 'Timed out',
  budget: 'Stopped by the AI budget',
  kill_switch: 'Stopped by the kill switch',
};

export const INCUMBENT_LABEL: Readonly<Record<RunbookTrialIncumbentKind, string>> = {
  none: 'No runbook',
  earlier_version: 'An earlier version of this runbook',
  other_runbook: 'Another runbook',
};

/**
 * The paired test in words. Never one of the reading's four words (it is one input of the
 * reading, not a verdict); the p-value itself stays in the explanation.
 */
export function testText(test: { p_exact: number | null; significant: boolean; interim: boolean }): string {
  if (test.p_exact == null) return 'Nothing to test yet';
  if (test.significant) return 'Significant difference';
  return test.interim ? 'No significant difference yet' : 'No significant difference';
}

/** "1 case", "3 cases". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

/** "27 of 31" for a share; with a rate from its minimum, "27 of 31 · 87.1%". */
export function shareText(share: RunbookTrialShare): string {
  const base = `${share.count.toLocaleString()} of ${share.of.toLocaleString()}`;
  return share.rate == null ? base : `${base} · ${percent(share.rate)}`;
}

/** A 0..1 rate with at most one decimal. */
export function percent(rate: number): string {
  // The Explain kit's one rounding (round half up to one decimal, no trailing zeros).
  return percentOf(rate, 1);
}

/** Seconds as "55s", "1m 5s", "2h 3m"; null is "Not recorded". */
export function secondsText(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return 'Not recorded';
  const total = Math.round(seconds);
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (minutes < 60) return rest ? `${minutes}m ${rest}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  return restMinutes ? `${hours}h ${restMinutes}m` : `${hours}h`;
}


/** One reason behind the reading, as a sentence. */
export function reasonSentence(reason: RunbookTrialReadingReason): string {
  const have = typeof reason.have === 'number' ? reason.have : 0;
  const need = typeof reason.need === 'number' ? reason.need : 0;
  switch (reason.code) {
    case 'trial_only_missed_threat':
      return `With this runbook, Agentic SOC would have closed ${plural(have, 'case')} that people confirmed as a threat.`;
    case 'normal_right_more_often':
      return 'The normal investigation made the right call more often, and the difference is unlikely to be chance.';
    case 'trial_right_more_often':
      return 'The trial made the right call more often, and the difference is unlikely to be chance.';
    case 'min_days':
      return `A reading needs ${plural(need, 'day')}; the trial has run ${plural(have, 'day')}.`;
    case 'min_pairs':
      return `A reading needs ${plural(need, 'paired case')}; there ${have === 1 ? 'is' : 'are'} ${have.toLocaleString()}.`;
    case 'waiting_for_classification':
      return `${plural(have, 'disagreement')} ${have === 1 ? 'is' : 'are'} waiting for people's classification.`;
    case 'classified_disagreements':
      return `A reading needs ${plural(need, 'classified disagreement')} before the target; there ${have === 1 ? 'is' : 'are'} ${have.toLocaleString()}.`;
    case 'changed_few_cases':
      return `The runbook changed what Agentic SOC would do on ${have.toLocaleString()} of ${plural(need, 'case')}, too few to test.`;
    case 'no_significant_difference':
      return 'The two made different calls, but not often enough in one direction to tell them apart.';
    default:
      return '';
  }
}

/** The reading's lead sentence: how much evidence there is. */
export function readingLead(view: RunbookTrialReadingView): string {
  return `${plural(view.paired, 'paired case')} over ${plural(view.days_running, 'day')}.`;
}

/** Every sentence of the reading, the lead first. */
export function readingSentences(view: RunbookTrialReadingView): string[] {
  return [readingLead(view), ...view.reasons.map(reasonSentence).filter(Boolean)];
}

/** "Published · v4 live · v5 in trial", "In trial · v5". */
export function trialChipText(version: number, hasLive: boolean, liveVersion?: number | null): string {
  if (hasLive && liveVersion != null) return `v${liveVersion.toLocaleString()} live · v${version.toLocaleString()} in trial`;
  return `In trial · v${version.toLocaleString()}`;
}

/** Whether publishing from this reading needs a written reason (the server agrees: 422). */
export function publishNeedsReason(reading: RunbookTrialReading | null | undefined): boolean {
  return reading === 'not_enough_evidence' || reading === 'trial_behind';
}

/** The disagreement sentence a publisher reads before deciding. */
export function disagreementSentence(d: {
  paired: number;
  same_verdict: number;
  discordant: number;
  classified: number;
  trial_right: number;
  normal_right: number;
  waiting: number;
  unlabelled: number;
}): string {
  if (d.paired === 0) return 'No paired cases yet.';
  const parts = [`Same verdict on ${d.same_verdict.toLocaleString()} of ${plural(d.paired, 'case')}.`];
  if (d.discordant === 0) {
    parts.push('The two would have done the same thing with every case.');
    return parts.join(' ');
  }
  parts.push(`Would act differently on ${d.discordant.toLocaleString()}.`);
  if (d.classified > 0) {
    parts.push(
      `Of those, people classified ${d.classified.toLocaleString()}: the trial made the right call ${plural(d.trial_right, 'time')}, the normal investigation ${plural(d.normal_right, 'time')}.`,
    );
  }
  if (d.waiting > 0) parts.push(`${d.waiting.toLocaleString()} ${d.waiting === 1 ? 'is' : 'are'} waiting for a classification.`);
  if (d.unlabelled > 0) parts.push(`${plural(d.unlabelled, 'case')} closed without one and can no longer be classified.`);
  return parts.join(' ');
}

/**
 * The trial entries of the History sheet, newest first: "Trial of v5 · 3 Nov to 1 Dec ·
 * 112 paired cases · Published by you". `formatDay` and `who` are the editor's, so the
 * sheet names dates and people the way the rest of it does.
 */
export function trialHistoryLines(
  view: { trial: RunbookTrialMetaView | null; reading: RunbookTrialReadingView | null; previous: RunbookTrialSummary[] } | null,
  formatDay: (iso: string | null | undefined) => string,
  who: (name: string | null | undefined) => string,
): string[] {
  if (!view?.trial) return [];
  const t = view.trial;
  const span = t.ended_at ? `${formatDay(t.started_at)} to ${formatDay(t.ended_at)}` : `since ${formatDay(t.started_at)}`;
  const parts = [`Trial of v${t.version.toLocaleString()}`, span];
  if (view.reading) parts.push(plural(view.reading.paired, 'paired case'), READING_LABEL[view.reading.reading]);
  if (t.phase === 'ended' && t.end_reason) parts.push(`${END_REASON_LABEL[t.end_reason]}${t.ended_by ? ` by ${who(t.ended_by)}` : ''}`);
  else parts.push(PHASE_LABEL[t.phase]);
  const lines = [parts.join(' · ')];
  for (const p of view.previous ?? []) {
    const earlier = [`Trial of v${p.version.toLocaleString()}`];
    if (p.started_at) earlier.push(`started ${formatDay(p.started_at)}`);
    if (p.paired != null) earlier.push(plural(p.paired, 'paired case'));
    earlier.push(p.reading ? READING_LABEL[p.reading] : 'No reading');
    lines.push(earlier.join(' · '));
  }
  return lines;
}

// --------------------------------------------------------------------------- //
// Round 19 (TRIAL SPEC §5): the always-present affordance, Move back to trial, the
// telemetry sub-views and the library's Trials panel. Plain sentence case, British spelling.
// --------------------------------------------------------------------------- //

/** Why a built-in cannot start a trial (the server's `builtin` sentence). */
export const BUILTIN_TRIAL_TEXT = 'Built-in runbooks cannot be trialled directly. Duplicate it to customise, then trial your copy.';
export const RETIRED_TRIAL_TEXT = 'This runbook is retired. Restore it, or restore a version as a draft, to run a trial.';
export const UNSAVED_TRIAL_TEXT = 'Save or discard your changes to start a trial.';
export const PUBLISHER_TRIAL_TEXT = 'A publisher can start a trial of this version.';
/** The Demo line on the library, the editor and every trial dialog. */
export const DEMO_RUNBOOKS_TEXT = 'Runbooks can be read, not changed.';
export const NO_TRIAL_TEXT = 'This runbook has not been in a trial.';
export const TRIAL_WHAT =
  "A trial runs a version's guidance in a separate investigation beside the normal one, on a sample of new cases, and compares what Agentic SOC would do with each. It never changes a case.";
export const NO_CASES_TRIAL_TEXT = "You need permission to read cases to see this trial's figures.";
export const SPEND_HIDDEN_TEXT = 'Spend is hidden: it needs permission to view costs.';
/** Under every breakdown: hidden cases count in Paired and Hidden, never in an answer column. */
export const ANSWERS_RULE_TEXT = 'Answers count only cases that are classified, or closed with no review pending.';
export const DAY_HIDDEN_TEXT = 'Disagreements on open cases are not shown by day.';
export const RATE_FROM_TEXT = 'Rates and their intervals appear from 30 cases.';
export const SAVE_THEN_TRIAL_TEXT = 'Save your change as a draft, then start its trial.';

/** "Trial an edit" in Demo mode, where nothing can be saved (shown in the Demo notice). */
export const DEMO_TRIAL_EDIT_TEXT = 'An edit cannot be saved here, so it cannot start a trial.';
export const RETIRE_NONE_LIVE_TEXT = 'Only a published runbook can be retired.';
export const NO_EARLIER_VERSION_TEXT = 'There is no earlier version.';
export const NEEDS_MANAGE_TEXT = 'Needs permission to manage runbooks.';
export const HIDDEN_RECORD_TEXT = 'Hidden until the case is classified, or closed with no review pending.';

/** The six sub-views of the Trial view (SPEC §5.2), in order. */
export type TrialTab = 'overview' | 'outcomes' | 'breakdowns' | 'over_time' | 'sample' | 'cases';
export const TRIAL_TABS: ReadonlyArray<{ value: TrialTab; label: string }> = [
  { value: 'overview', label: 'Overview' },
  { value: 'outcomes', label: 'Outcomes' },
  { value: 'breakdowns', label: 'Breakdowns' },
  { value: 'over_time', label: 'Over time' },
  { value: 'sample', label: 'Sample and spend' },
  { value: 'cases', label: 'Cases' },
];

/** Why a matched case was not sampled (`counters.skipped`, SPEC §5.6). */
export const SKIP_LABEL: Readonly<Record<string, string>> = {
  trials_off: 'Trials were turned off',
  not_collecting: 'The trial had stopped sampling',
  max_days: 'The trial reached its last day of sampling',
  record_bound: 'The trial holds 2,000 cases, its limit',
  reinvestigation: 'A re-investigation, not a first one',
  ineligible_live: 'The normal investigation did not reach its verdict normally',
  already_recorded: 'Already in this trial',
  another_trial: 'Another trial took the case',
  above_rate: "Not picked at the day's sample rate",
  cap_trial: "This trial's daily limit was reached",
  cap_global: 'The daily limit for all trials was reached',
  spend_cap: "The trials' daily spend cap was reached",
  headroom: 'The AI budget headroom was reached',
  queue_full: 'Too many separate investigations were waiting',
};

/** Why a disagreement is not classified yet (the funnel's last step). */
export const UNCLASSIFIED_LABEL: Readonly<Record<string, string>> = {
  waiting: 'Waiting for a classification',
  unlabelled: 'Closed without one, so it can no longer be classified',
};

/** A skip, exclusion or unclassified reason in words; an unknown one stays as it came (plain text). */
export function reasonLabel(reason: string): string {
  return SKIP_LABEL[reason] ?? EXCLUSION_LABEL[reason as RunbookTrialExclusion] ?? UNCLASSIFIED_LABEL[reason] ?? reason;
}

/** The match tier a record was guided at (`3` rule, `2` technique, `1` other, `0` fallback). */
export const TIER_LABEL: Readonly<Record<string, string>> = {
  '3': 'Rule match',
  '2': 'Technique match',
  '1': 'Other conditions',
  '0': 'Fallback',
  not_recorded: 'Not recorded',
};

/** An ended trial's end in the Trials panel: "Ended 3 Dec 2026: Published". */
export const END_SHORT_LABEL: Readonly<Record<RunbookTrialEndReason, string>> = {
  published: 'Published',
  stopped: 'Stopped',
  sent_back: 'Sent back',
  retired: 'Retired',
  version_changed: 'Version changed',
  mode_changed: 'Log access changed',
};

/** "Version 3 is live meanwhile." or "No version of this runbook is live meanwhile." */
export function meanwhileSentence(restored: number | null | undefined): string {
  return restored != null
    ? `Version ${restored.toLocaleString()} is live meanwhile.`
    : 'No version of this runbook is live meanwhile.';
}

/**
 * The projection under the progress meters (SPEC §5.2), one sentence per projection kind.
 * `day` formats a `YYYY-MM-DD` operator day; `ended` is the trial's end time when ended.
 */
export function projectionSentence(
  p: {
    projection: 'ended' | 'sampling_stopped' | 'reached' | 'no_recent_pairs' | 'after_max_days' | 'on_track';
    sampling_stopped_reason: 'record_bound' | 'max_days' | null;
    paired: number;
    target_pairs: number;
    window_days: number;
    per_day: number | null;
    projected_target_day: string | null;
    sampling_ends_day: string;
    projected_paired_at_end: number | null;
  },
  day: (value: string | null | undefined) => string,
  endedAt?: string | null,
): string {
  const target = p.target_pairs.toLocaleString();
  switch (p.projection) {
    case 'ended':
      return `The trial ended${endedAt ? ` on ${day(endedAt)}` : ''}; nothing more is sampled.`;
    case 'sampling_stopped':
      return `Sampling has stopped (${
        p.sampling_stopped_reason === 'record_bound' ? 'the trial holds 2,000 cases, its limit' : 'it reached its last day of sampling'
      }) with ${p.paired.toLocaleString()} of the target of ${target} paired cases.`;
    case 'reached':
      return `The target of ${target} paired cases is reached.`;
    case 'no_recent_pairs':
      // A trial in its first day has a one-day window: "today", never "the last 1 day".
      if (p.paired === 0) return 'No paired case yet, so no date can be projected.';
      return `No paired case ${recentWindow(p.window_days)}, so no date can be projected.`;
    case 'after_max_days':
      return `At this pace sampling stops on ${day(p.sampling_ends_day)} with about ${(p.projected_paired_at_end ?? p.paired).toLocaleString()} paired cases, before the target.`;
    case 'on_track':
    default: {
      const pace = p.per_day != null ? decimal(p.per_day) : '0';
      const span = p.window_days === 1 ? "day's" : `${p.window_days.toLocaleString()} days'`;
      return `At the last ${span} pace (${pace} paired a day), the target is reached about ${day(p.projected_target_day)}.`;
    }
  }
}

/**
 * A record's operator day as the calendar date it names ("12 Dec 2026", the same in every
 * viewer's zone); a record sampled before Round 19 has no day and shows its sampled instant.
 */
export function recordDayText(record: Pick<RunbookTrialRecordView, 'day' | 'sampled_at'>): string {
  return record.day ? formatCalendarDay(record.day) : formatDay(record.sampled_at);
}

/** The projection's recent window in words: "today" for one day, else "in the last 7 days". */
export function recentWindow(windowDays: number): string {
  return windowDays <= 1 ? 'today' : `in the last ${plural(windowDays, 'day')}`;
}

/** A small decimal: whole numbers as they are, else one decimal ("1.7"). */
export function decimal(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return trimmed(value, 1);
}

/** A cost the shared money way (SPEC §5.2): "$0", "< $0.01", else two decimals. */
export function money(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Not recorded';
  if (value === 0) return '$0';
  if (Math.abs(value) < 0.01) return '< $0.01';
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** A verdict in words; any other value is "No verdict". */
export function verdictWord(verdict: string | null | undefined): string {
  switch ((verdict ?? '').toUpperCase()) {
    case 'FALSE_POSITIVE':
      return 'False positive';
    case 'TRUE_POSITIVE':
      return 'Threat';
    case 'NEEDS_HUMAN':
      return 'Needs a person';
    default:
      return 'No verdict';
  }
}

/** An offline action in the matrix and the filters ("Close", "Escalate", "Person"). */
export const ACTION_SHORT: Readonly<Record<RunbookTrialAction, string>> = {
  close: 'Close',
  escalate: 'Escalate',
  person: 'Leave for a person',
};

/** A record's entity kind in words ("IP address"); an unknown kind stays as it came. */
export function entityWord(kind: string | null | undefined): string {
  if (!kind || kind === 'not_recorded') return 'Not recorded';
  return ENTITY_TYPE_LABEL[kind as keyof typeof ENTITY_TYPE_LABEL] ?? kind;
}

/** A severity in sentence case ("High"); missing reads "Not recorded". */
export function severityWord(severity: string | null | undefined): string {
  if (!severity || severity === 'not_recorded') return 'Not recorded';
  return severity.charAt(0).toUpperCase() + severity.slice(1);
}

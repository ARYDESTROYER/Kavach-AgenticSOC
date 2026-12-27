/**
 * Start runbook's pure picker rules (Round 21, RBT). The dialog reads them; nothing here
 * renders or fetches.
 *
 * * An entry that cannot start (a runbook in trial with no published version, shown to
 *   people who manage or publish runbooks) is never a choice and never pre-selected.
 * * The one pre-selection rule (RBT-D8), stated the same way in the Help Center and the
 *   tests: with any run on the case (active, completed or abandoned), nothing is selected;
 *   otherwise the Best match; otherwise the fallback, only when no AI suggestion is listed;
 *   otherwise nothing.
 * * The trial mark carries the version in trial only (the blinding rule): never whether
 *   this case was sampled.
 */
import type { RunbookCandidate } from '@/lib/types-runbooks';

/** The heading of the runbooks in trial with no published version (not a choice). */
export const IN_TRIAL_GROUP_LABEL = 'In trial (not published yet)';

/** A missing `startable` (an older server) reads as true. */
export function isStartable(c: RunbookCandidate): boolean {
  return c.startable !== false;
}

/** The server's sentence, built here when an entry arrives without it. */
export function inTrialSentence(version: number): string {
  return `Version ${version.toLocaleString()} is in trial. It can be started on a case once it is published.`;
}

/** The version in trial of a published entry, when it is later than the one it starts. */
export function trialVersion(c: RunbookCandidate): number | null {
  const later = c.trial?.version;
  return typeof later === 'number' && later > c.version ? later : null;
}

/** "v3 in trial" for a published entry whose next version is in trial, else null. */
export function trialMark(c: RunbookCandidate): string | null {
  const later = trialVersion(c);
  return later === null ? null : `v${later.toLocaleString()} in trial`;
}

/**
 * RBT-D8, the one pre-selection rule: '' when any runbook is on the case
 * (`attachedIds` non-empty, whatever the run's status); else the startable Best match;
 * else the startable fallback, only when no AI suggestion is listed; else ''.
 * Never an entry that cannot start.
 */
export function initialChoice(list: readonly RunbookCandidate[], attachedIds: readonly string[]): string {
  if (attachedIds.length > 0) return '';
  const startable = list.filter(isStartable);
  const best = startable.find((c) => c.group === 'best');
  if (best) return best.id;
  if (list.some((c) => c.group === 'suggested')) return '';
  return startable.find((c) => c.group === 'fallback')?.id ?? '';
}

/** The footer sentence for the selected entry (SPEC section 8, C6 and C7). */
export function footerSentence(selected: RunbookCandidate | null): string {
  const later = selected ? trialVersion(selected) : null;
  if (selected && later !== null) {
    return (
      `Attaches published version ${selected.version.toLocaleString()} to this case. ` +
      'Its lookups run now and attach their results as evidence. ' +
      `Version ${later.toLocaleString()} is in trial; once it is published, you can switch this run to it. ` +
      'A runbook never closes a case.'
    );
  }
  return (
    'Attaches the published version to this case. Its lookups run now and attach their results as evidence. ' +
    'A runbook never closes a case.'
  );
}

/**
 * Start runbook's pure picker rules (Round 21, RBT): the one pre-selection rule (RBT-D8)
 * with explicit fixtures, the trial mark, the footer sentence and an older server's answer.
 */
import { describe, expect, it } from 'vitest';

import type { RunbookCandidate } from '@/lib/types-runbooks';
import {
  IN_TRIAL_GROUP_LABEL,
  footerSentence,
  inTrialSentence,
  initialChoice,
  isStartable,
  trialMark,
  trialVersion,
} from '../picker';

function entry(partial: Partial<RunbookCandidate> & Pick<RunbookCandidate, 'id' | 'group'>): RunbookCandidate {
  return {
    title: partial.id,
    summary: '',
    version: 1,
    origin: 'builtin',
    phases: ['triage'],
    explanation: null,
    reason: null,
    ...partial,
  };
}

const BEST = entry({ id: 'best', group: 'best' });
const OTHER = entry({ id: 'other', group: 'other' });
const FALLBACK = entry({ id: 'generic', group: 'fallback' });
const ALL = entry({ id: 'phishing', group: 'all' });
const SUGGESTED = entry({ id: 'suggested', group: 'suggested', reason: 'It fits.' });
const IN_TRIAL = entry({
  id: 'night',
  group: 'in_trial',
  origin: 'operator',
  startable: false,
  unavailable_reason: inTrialSentence(1),
  trial: { version: 1 },
});

describe('initialChoice (RBT-D8)', () => {
  it.each([
    ['best listed, a run on the case', [BEST, OTHER, FALLBACK, ALL], ['x'], ''],
    ['best listed, nothing on the case', [BEST, OTHER, FALLBACK, ALL], [], 'best'],
    ['best and a suggestion listed, nothing on the case', [SUGGESTED, BEST, FALLBACK, ALL], [], 'best'],
    ['no best, a suggestion listed, nothing on the case', [SUGGESTED, OTHER, FALLBACK, ALL], [], ''],
    ['no best, no suggestion, nothing on the case', [OTHER, FALLBACK, ALL], [], 'generic'],
    ['no best, no suggestion, an abandoned run on the case', [OTHER, FALLBACK, ALL], ['abandoned-one'], ''],
    ['only an entry that cannot start, nothing on the case', [IN_TRIAL], [], ''],
  ] as const)('%s', (_name, list, attached, expected) => {
    expect(initialChoice(list, attached)).toBe(expected);
  });

  it('never selects an entry that cannot start, even one labelled best', () => {
    const blocked = { ...BEST, startable: false };
    expect(initialChoice([blocked, FALLBACK], [])).toBe('generic');
  });
});

describe('isStartable', () => {
  it('reads a missing field as true (an older server)', () => {
    expect(isStartable(entry({ id: 'old', group: 'all' }))).toBe(true);
    expect(isStartable(entry({ id: 'yes', group: 'all', startable: true }))).toBe(true);
    expect(isStartable(IN_TRIAL)).toBe(false);
  });
});

describe('the trial mark and the footer', () => {
  const marked = entry({ id: 'live', group: 'all', version: 2, trial: { version: 3 } });

  it('marks only a later version in trial', () => {
    expect(trialMark(marked)).toBe('v3 in trial');
    expect(trialVersion(marked)).toBe(3);
    expect(trialMark(ALL)).toBeNull();
    expect(trialMark(entry({ id: 'same', group: 'all', version: 3, trial: { version: 3 } }))).toBeNull();
    // An in-trial entry carries its own version, never a mark.
    expect(trialMark(IN_TRIAL)).toBeNull();
  });

  it('names both versions in the footer when the selected entry has a mark', () => {
    expect(footerSentence(marked)).toBe(
      'Attaches published version 2 to this case. Its lookups run now and attach their results as evidence. ' +
        'Version 3 is in trial; once it is published, you can switch this run to it. A runbook never closes a case.',
    );
  });

  it('keeps the old footer otherwise', () => {
    const plain =
      'Attaches the published version to this case. Its lookups run now and attach their results as evidence. ' +
      'A runbook never closes a case.';
    expect(footerSentence(ALL)).toBe(plain);
    expect(footerSentence(null)).toBe(plain);
  });

  it('words the group and the sentence as the server does, with no dash or retired word', () => {
    expect(IN_TRIAL_GROUP_LABEL).toBe('In trial (not published yet)');
    expect(inTrialSentence(1)).toBe('Version 1 is in trial. It can be started on a case once it is published.');
    const all = [IN_TRIAL_GROUP_LABEL, inTrialSentence(1), footerSentence(marked), trialMark(marked)].join(' ');
    expect(all).not.toMatch(/[\u2013\u2014]|playbook/i);
  });
});

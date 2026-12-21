/**
 * Where the two differ, and people (Round 17).
 *
 * Disagreements: only the cases where the two would act differently can tell them apart,
 * and only once people classified the case; the paired test (exact McNemar) sits behind its
 * explanation, never in the headline. Pairs waiting for a classification, pairs that can no
 * longer be classified and the reviews asked for are counted apart.
 *
 * People: the cases the normal investigation sent to a person, how people classified them,
 * how long they took, and how often each AI path's verdict matched their call. People are
 * the reference both AI paths are scored against, so this is a comparison, not a cause.
 */
import type * as React from 'react';

import { Panel } from '@/design-system';
import type { RunbookTrialView } from '@/lib/types-runbooks';

import { explainTrialDisagreement, explainTrialPeople, explainTrialShare, explainTrialTest } from './explain';
import { TrialFact, TrialFigure } from './parts';
import { PEOPLE_LIMIT, PEOPLE_NOTE, disagreementSentence, plural, secondsText, shareText, testText } from './text';

export function TrialDisagreements({ view, extra = null }: { view: RunbookTrialView; /** Round 19: one more line at the end (the verdict and decision check). */ extra?: React.ReactNode }) {
  const d = view.disagreements;
  const test = view.test;
  if (!d || !test) return null;
  const workLine =
    d.work_off_people > 0
      ? `With this runbook, Agentic SOC would have closed ${plural(d.work_off_people, 'case')} the normal investigation sent to a person` +
        (d.work_off_people_false_positive + d.work_off_people_threat > 0
          ? `: people classified ${d.work_off_people_false_positive.toLocaleString()} as false ${d.work_off_people_false_positive === 1 ? 'positive' : 'positives'} and ${plural(d.work_off_people_threat, 'threat')}.`
          : ', none classified yet.')
      : null;
  return (
    <Panel as="section" title="Where they differ" data-trial-disagreements="">
      <div className="space-y-4">
        <p className="text-sm text-foreground">{disagreementSentence(d)}</p>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          <TrialFact label="Would act differently">
            <TrialFigure explanation={explainTrialDisagreement('discordant', d)}>{d.discordant.toLocaleString()}</TrialFigure>
          </TrialFact>
          <TrialFact label="Trial made the right call">
            <TrialFigure explanation={explainTrialDisagreement('trial_right', d)}>{d.trial_right.toLocaleString()}</TrialFigure>
          </TrialFact>
          <TrialFact label="Normal made the right call">
            <TrialFigure explanation={explainTrialDisagreement('normal_right', d)}>{d.normal_right.toLocaleString()}</TrialFigure>
          </TrialFact>
          <TrialFact label="Waiting for a classification">
            <TrialFigure explanation={explainTrialDisagreement('waiting', d)}>{d.waiting.toLocaleString()}</TrialFigure>
          </TrialFact>
          <TrialFact label="Reviews requested" hint="Blind, in the auto-close review">
            <TrialFigure explanation={explainTrialDisagreement('reviews', d)}>{d.reviews_requested.toLocaleString()}</TrialFigure>
          </TrialFact>
          {/* Never one of the reading's four words: the test is one input of the reading. */}
          <TrialFact label="Paired test" hint={test.interim ? 'Stricter threshold until the target' : 'Threshold from the target on'}>
            <TrialFigure explanation={explainTrialTest(test)}>{testText(test)}</TrialFigure>
          </TrialFact>
        </dl>
        {workLine ? (
          <p className="text-sm text-muted-foreground" data-trial-work="">
            {workLine}
          </p>
        ) : null}
        {extra}
      </div>
    </Panel>
  );
}

export function TrialPeople({ view }: { view: RunbookTrialView }) {
  const people = view.people;
  if (!people) return null;
  const trialArm = `trial (v${(view.trial?.version ?? 0).toLocaleString()})`;
  const subject = (arm: string) => ({
    measure: 'Matched people’s call',
    arm,
    counted: 'Same verdict as people',
    of: 'Classified cases sent to a person',
  });
  return (
    <Panel
      as="section"
      title="People"
      caption={PEOPLE_NOTE}
      data-trial-people=""
    >
      <div className="space-y-4">
        <p className="text-sm text-foreground">
          {people.cases === 0
            ? 'The normal investigation sent none of the paired cases to a person.'
            : `The normal investigation sent ${plural(people.cases, 'paired case')} to a person; people classified ${people.classified.toLocaleString()}.`}
        </p>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          <TrialFact label="False positives">
            <TrialFigure explanation={explainTrialPeople('false_positive', people)}>{people.false_positive.toLocaleString()}</TrialFigure>
          </TrialFact>
          <TrialFact label="Threats">
            <TrialFigure explanation={explainTrialPeople('threat', people)}>{people.threat.toLocaleString()}</TrialFigure>
          </TrialFact>
          <TrialFact
            label="Median time to resolve"
            hint={people.resolved ? `Over ${plural(people.resolved, 'resolved case')}` : 'None resolved yet'}
          >
            {people.median_resolve_seconds == null ? (
              'Not yet'
            ) : (
              <TrialFigure explanation={explainTrialPeople('resolve', people)}>{secondsText(people.median_resolve_seconds)}</TrialFigure>
            )}
          </TrialFact>
          <TrialFact label="Trial matched their call">
            <TrialFigure
              explanation={people.trial_matched.of ? explainTrialShare(people.trial_matched, subject(trialArm), 'trial_people_trial') : null}
            >
              {people.trial_matched.of ? shareText(people.trial_matched) : 'Nothing to compare yet'}
            </TrialFigure>
          </TrialFact>
          <TrialFact label="Normal matched their call">
            <TrialFigure
              explanation={
                people.normal_matched.of ? explainTrialShare(people.normal_matched, subject('normal investigation'), 'trial_people_normal') : null
              }
            >
              {people.normal_matched.of ? shareText(people.normal_matched) : 'Nothing to compare yet'}
            </TrialFigure>
          </TrialFact>
        </dl>
        <p className="text-xs leading-relaxed text-muted-foreground">{PEOPLE_LIMIT}</p>
      </div>
    </Panel>
  );
}

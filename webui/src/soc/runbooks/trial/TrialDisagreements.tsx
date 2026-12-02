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
import { Panel } from '@/design-system';
import type { RunbookTrialView } from '@/lib/types-runbooks';

import { explainTrialShare, explainTrialTest } from './explain';
import { TrialFact, TrialFigure } from './parts';
import { PEOPLE_LIMIT, PEOPLE_NOTE, disagreementSentence, plural, secondsText, shareText } from './text';

export function TrialDisagreements({ view }: { view: RunbookTrialView }) {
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
          <TrialFact label="Would act differently">{d.discordant.toLocaleString()}</TrialFact>
          <TrialFact label="Trial made the right call">{d.trial_right.toLocaleString()}</TrialFact>
          <TrialFact label="Normal made the right call">{d.normal_right.toLocaleString()}</TrialFact>
          <TrialFact label="Waiting for a classification">{d.waiting.toLocaleString()}</TrialFact>
          <TrialFact label="Reviews requested" hint="Blind, in the auto-close review">
            {d.reviews_requested.toLocaleString()}
          </TrialFact>
          <TrialFact label="Paired test" hint={test.interim ? 'Stricter threshold until the target' : 'Threshold from the target on'}>
            <TrialFigure explanation={explainTrialTest(test)}>
              {test.p_exact == null ? 'Nothing to test yet' : test.significant ? 'A difference' : 'No clear difference'}
            </TrialFigure>
          </TrialFact>
        </dl>
        {workLine ? (
          <p className="text-sm text-muted-foreground" data-trial-work="">
            {workLine}
          </p>
        ) : null}
      </div>
    </Panel>
  );
}

export function TrialPeople({ view }: { view: RunbookTrialView }) {
  const people = view.people;
  if (!people) return null;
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
          <TrialFact label="False positives">{people.false_positive.toLocaleString()}</TrialFact>
          <TrialFact label="Threats">{people.threat.toLocaleString()}</TrialFact>
          <TrialFact
            label="Median time to resolve"
            hint={people.resolved ? `Over ${plural(people.resolved, 'resolved case')}` : 'None resolved yet'}
          >
            {people.median_resolve_seconds == null ? 'Not yet' : secondsText(people.median_resolve_seconds)}
          </TrialFact>
          <TrialFact label="Trial matched their call">
            <TrialFigure
              explanation={people.trial_matched.of ? explainTrialShare(people.trial_matched, 'classified cases', 'trial_people_trial') : null}
            >
              {people.trial_matched.of ? shareText(people.trial_matched) : 'Nothing to compare yet'}
            </TrialFigure>
          </TrialFact>
          <TrialFact label="Normal matched their call">
            <TrialFigure
              explanation={people.normal_matched.of ? explainTrialShare(people.normal_matched, 'classified cases', 'trial_people_normal') : null}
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

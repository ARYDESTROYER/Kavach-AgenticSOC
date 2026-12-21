/**
 * The Overview additions of Round 19 (TRIAL SPEC §5.2): the Progress card under the reading
 * (paired cases of the target, days of the minimum, classified disagreements of the ten a
 * reading needs before the target, then the projection and what each reading still needs),
 * and the banner of a trial that started by moving a published version back to trial.
 *
 * Every figure explains itself; the projection is a sentence, never a promise; the needed
 * counts name the reading's other conditions beside them, from the reading's own reasons.
 */
import { Panel } from '@/design-system';
import type { RunbookTrialMetaView, RunbookTrialProgress, RunbookTrialReadingView, RunbookTrialSummary } from '@/lib/types-runbooks';

import { formatCalendarDay, formatDay } from '../shared/dates';
import {
  explainClassifiedMeter,
  explainDaysMeter,
  explainNeededAhead,
  explainNeededBehind,
  explainPairedMeter,
  explainProjection,
} from './explain-telemetry';
import { TrialFigure, TrialMeter } from './parts';
import { READING_LABEL, meanwhileSentence, projectionSentence, reasonSentence } from './text';

/** The reading's unmet conditions other than the paired test, as sentences. */
function otherConditions(reading: RunbookTrialReadingView | null): string[] {
  if (!reading) return [];
  return reading.reasons
    .filter((r) => r.code === 'min_days' || r.code === 'min_pairs' || r.code === 'waiting_for_classification')
    .map(reasonSentence)
    .filter(Boolean);
}

export function TrialProgressCard({
  progress,
  reading,
  endedAt,
  test,
}: {
  progress: RunbookTrialProgress;
  reading: RunbookTrialReadingView | null;
  endedAt: string | null;
  /** The paired test's counts: b (the normal investigation right) and c (the trial right). */
  test: { b: number; c: number };
}) {
  const p = progress;
  // Operator days (the projected day, the last day of sampling) are calendar dates; the end is
  // an instant. Each is printed as what it is, never a calendar date moved into the viewer's zone.
  const day = (value: string | null | undefined) => (value ? formatCalendarDay(value) : 'an unknown day');
  const sentence = projectionSentence(p, day, endedAt);
  const decided = reading ? reading.reading !== 'not_enough_evidence' : false;
  const live = p.projection !== 'ended';
  return (
    <Panel as="section" title="Progress" data-trial-progress-card="">
      <div className="space-y-4">
        <div className="grid gap-4 md:grid-cols-3">
          <TrialMeter
            label="Paired cases"
            value={p.paired}
            max={p.target_pairs}
            tone={p.paired >= p.target_pairs ? 'success' : 'info'}
            text={<TrialFigure explanation={explainPairedMeter(p)}>{`${p.paired.toLocaleString()} of ${p.target_pairs.toLocaleString()}`}</TrialFigure>}
          />
          <TrialMeter
            label="Days running"
            value={p.days_running}
            max={p.min_days}
            tone={p.days_running >= p.min_days ? 'success' : 'info'}
            text={<TrialFigure explanation={explainDaysMeter(p)}>{`${p.days_running.toLocaleString()} of at least ${p.min_days.toLocaleString()}`}</TrialFigure>}
          />
          {p.classified_needed > 0 ? (
            <TrialMeter
              label="Classified disagreements"
              value={p.classified}
              max={p.classified_needed}
              tone={p.classified >= p.classified_needed ? 'success' : 'info'}
              text={
                <TrialFigure explanation={explainClassifiedMeter(p)}>{`${p.classified.toLocaleString()} of ${p.classified_needed.toLocaleString()}`}</TrialFigure>
              }
            />
          ) : null}
        </div>
        <p className="text-sm text-foreground" data-trial-projection={p.projection}>
          <TrialFigure explanation={explainProjection(p, sentence)}>{sentence}</TrialFigure>
        </p>
        {live && !decided ? <NeededLines progress={p} reading={reading} test={test} /> : null}
      </div>
    </Panel>
  );
}

/** What Trial ahead and Trial behind still need, with the reading's other conditions named. */
function NeededLines({
  progress: p,
  reading,
  test,
}: {
  progress: RunbookTrialProgress;
  reading: RunbookTrialReadingView | null;
  test: { b: number; c: number };
}) {
  const others = otherConditions(reading);
  return (
    <div className="space-y-1 text-sm text-muted-foreground" data-trial-needed="">
      {p.needed_c_for_ahead != null ? <NeededAhead p={p} others={others} b={test.b} /> : null}
      {p.needed_b_for_behind != null ? <NeededBehind p={p} c={test.c} /> : null}
    </div>
  );
}

function NeededAhead({ p, others, b }: { p: RunbookTrialProgress; others: string[]; b: number }) {
  const e = explainNeededAhead(p, b);
  // The other conditions are whole sentences, so they are listed, never joined into one.
  return (
    <div data-trial-needed-ahead="">
      <p>
        {'For Trial ahead the trial must be right on at least '}
        <TrialFigure explanation={e}>{(p.needed_c_for_ahead ?? 0).toLocaleString()}</TrialFigure>
        {` classified disagreements while the normal investigation is right on ${b.toLocaleString()}`}
        {others.length ? `. The reading's other conditions still apply:` : '.'}
      </p>
      {others.length ? (
        <ul className="list-disc space-y-0.5 pl-5" data-trial-needed-conditions="">
          {others.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function NeededBehind({ p, c }: { p: RunbookTrialProgress; c: number }) {
  const e = explainNeededBehind(p, c);
  return (
    <p data-trial-needed-behind="">
      {'For Trial behind the normal investigation must be right on at least '}
      <TrialFigure explanation={e}>{(p.needed_b_for_behind ?? 0).toLocaleString()}</TrialFigure>
      {` while the trial is right on ${c.toLocaleString()}; one confirmed threat that only the trial would close reads Trial behind at once.`}
    </p>
  );
}

/**
 * A returned trial's banner: "Moved back to trial from Published on 3 Dec 2026 by asha: v3
 * is v2's text. Version 1 is live meanwhile." with the link to the trial v2 was published
 * from, when there was one.
 */
export function ReturnedBanner({
  trial,
  previous,
  username,
  onOpenEarlier,
}: {
  trial: RunbookTrialMetaView;
  previous: RunbookTrialSummary[];
  username: string | null;
  onOpenEarlier: (trialId: string) => void;
}) {
  if (trial.origin !== 'returned') return null;
  const from = trial.returned_from_version ?? trial.version - 1;
  const by = trial.started_by && username && trial.started_by === username ? 'you' : trial.started_by || 'someone';
  const source = trial.published_from_trial ? previous.find((t) => t.trial_id === trial.published_from_trial) ?? null : null;
  return (
    <div className="rounded-lg border border-info/40 bg-info/5 px-4 py-3 text-sm text-foreground" role="note" data-trial-returned="">
      <p>
        {`Moved back to trial from Published on ${formatDay(trial.started_at)} by ${by}: v${trial.version.toLocaleString()} is v${from.toLocaleString()}'s text. ${meanwhileSentence(trial.restored_version)}`}
      </p>
      {trial.published_from_trial ? (
        <p className="mt-1">
          <button
            type="button"
            className="rounded-sm text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => onOpenEarlier(trial.published_from_trial as string)}
            data-trial-published-from=""
          >
            {source
              ? `v${from.toLocaleString()} was published from the trial of ${source.started_at ? formatDay(source.started_at) : 'an earlier day'}: ${source.reading ? READING_LABEL[source.reading] : 'no reading'}`
              : `v${from.toLocaleString()} was published from an earlier trial`}
          </button>
        </p>
      ) : null}
    </div>
  );
}

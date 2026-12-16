/**
 * Settings, Advanced, Investigator log access: the comparison panel (Round 20 LOGS SPEC 6.4,
 * routes 2 to 4). Its own lazy chunk, the last part of the group.
 *
 * The comparison runs reading all sources (v2) as a separate investigation beside the
 * original access (v1) on a sample of new cases, inside the daily AI budget, and compares
 * both with how your analysts classify the cases. It is a runbook trial with the subject
 * `investigator_mode` (`GET /api/investigator-logs/comparison`), so its view is a trial
 * view; the words here are the comparison's own ("Reading all sources ahead", ...).
 *
 * States: Not started (Start comparison, with the target pairs, minimum days and cases per
 * day), Collecting (n of target classified pairs, a progress bar, Stop comparison with an
 * optional note), Complete (the reading, the paired counts and the People column, which is a
 * comparison, not a cause), Ended (investigations now read all sources, or stopped), and the
 * reasons it is unavailable (Demo Mode, trials off, already reading all sources, row-level
 * data scope). A refusal (409, 422 at its field, 503) is said in words. Nothing here is read
 * by the close or escalate decision (#3).
 */
import * as React from 'react';

import { Callout } from '@/design-system';
import {
  fieldErrors,
  getInvestigatorLogsComparison,
  refusalCode,
  startInvestigatorLogsComparison,
  stopInvestigatorLogsComparison,
} from '@/lib/api-investigator-logs';
import { errorMessage } from '@/lib/errorMessage';
import type { InvestigatorLogsComparison as ComparisonResponse } from '@/lib/types';
import type { RunbookTrialArm, RunbookTrialReading, RunbookTrialShare, RunbookTrialView } from '@/lib/types-runbooks';
import { DelayedLoadingState } from '@/soc/components/DelayedLoadingState';
import { DemoNotice } from '@/soc/components/DemoNotice';
import { NumberField } from '@/soc/components/NumberField';
import { Button } from '@/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/dialog';
import { Label } from '@/ui/label';
import { Progress } from '@/ui/progress';
import { Textarea } from '@/ui/textarea';

export const COMPARISON_TITLE = "Compare with your analysts' classifications";

export const NOT_STARTED_HELP =
  'Runs reading all sources beside the original access on a sample of new cases, inside the daily AI budget, and compares both with how your analysts classify the cases. It needs about 100 classified cases before it reads anything.';

/** The comparison's reading words (the backend's `READING_WORDS`). */
export const COMPARISON_READING_WORDS: Readonly<Record<RunbookTrialReading, string>> = {
  trial_ahead: 'Reading all sources ahead',
  trial_behind: 'Reading all sources behind',
  no_clear_difference: 'No clear difference',
  not_enough_evidence: 'Not enough evidence yet',
};

export const UNAVAILABLE_WORDS: Readonly<Record<string, string>> = {
  demo: 'The comparison does not run in Demo mode.',
  trials_off: 'Runbook trials are off, so the comparison cannot run. Turn them on in Settings, Integrations, Runbooks, Trials.',
  mode_is_v2: 'Investigations already read all sources, so there is nothing to compare.',
  scope: 'The comparison is not available while row-level data scope is on.',
};

/** The words of each refusal code routes 2 to 4 answer. */
export const REFUSAL_WORDS: Readonly<Record<string, string>> = {
  investigator_logs_demo_readonly: UNAVAILABLE_WORDS.demo,
  investigator_logs_scope_unsupported: UNAVAILABLE_WORDS.scope,
  investigator_logs_trials_off: UNAVAILABLE_WORDS.trials_off,
  investigator_logs_mode_is_v2: UNAVAILABLE_WORDS.mode_is_v2,
  investigator_logs_comparison_running: 'A comparison is already running.',
  investigator_logs_comparison_not_running: 'No comparison is running.',
  investigator_logs_comparison_unavailable: 'The comparison could not be read or written. Try again in a moment.',
};

export const PEOPLE_NOTE = 'Comparison, not cause';

/** The start dialog's bounds and defaults (the backend's `InvestigatorLogsComparisonStartBody`). */
export const START_BOUNDS = {
  target_pairs: { min: 30, max: 2000, value: 100 },
  min_days: { min: 1, max: 90, value: 14 },
  max_cases_per_day: { min: 1, max: 1000, value: 20 },
} as const;

/** A refusal in words: a known code's sentence, else the error's own message. */
export function refusalText(error: unknown): string {
  const code = refusalCode(error);
  if (code && REFUSAL_WORDS[code]) return REFUSAL_WORDS[code];
  return errorMessage(error, 'The comparison could not be read or written. Try again in a moment.');
}

export type ComparisonState =
  | { kind: 'unavailable'; text: string }
  | { kind: 'not_started'; previous: RunbookTrialView | null }
  | { kind: 'collecting'; view: RunbookTrialView }
  | { kind: 'complete'; view: RunbookTrialView }
  | { kind: 'ended'; view: RunbookTrialView; text: string };

/** The panel's state from the route's answer. */
export function comparisonState(answer: ComparisonResponse): ComparisonState {
  const view = answer.view;
  const phase = view?.trial?.phase ?? null;
  if (view && phase === 'collecting') return { kind: 'collecting', view };
  if (view && phase === 'complete') return { kind: 'complete', view };
  if (view && phase === 'ended') {
    const reason = view.trial?.end_reason;
    const text = reason === 'mode_changed' ? 'Ended: investigations now read all sources' : 'Ended: the comparison was stopped';
    return { kind: 'ended', view, text };
  }
  if (!answer.available) return { kind: 'unavailable', text: UNAVAILABLE_WORDS[answer.reason ?? ''] ?? UNAVAILABLE_WORDS.trials_off };
  return { kind: 'not_started', previous: null };
}

/** "37 of 100 classified pairs". */
export function collectingText(view: RunbookTrialView): string {
  const paired = view.reading?.paired ?? 0;
  const target = view.reading?.target_pairs ?? view.trial?.settings?.target_pairs ?? 0;
  return `Collecting: ${paired.toLocaleString('en-US')} of ${target.toLocaleString('en-US')} classified pairs`;
}

function shareText(share: RunbookTrialShare | null | undefined): string {
  if (!share) return 'Not recorded';
  return `${share.count.toLocaleString('en-US')} of ${share.of.toLocaleString('en-US')}`;
}

function ArmRow({ label, arm }: { label: string; arm: RunbookTrialArm | null }) {
  return (
    <tr className="border-t border-border/60">
      <th scope="row" className="py-1.5 pr-3 text-left font-medium text-foreground">
        {label}
      </th>
      <td className="py-1.5 pr-3 tabular-nums">{shareText(arm?.right_calls)}</td>
      <td className="py-1.5 pr-3 tabular-nums">{shareText(arm?.agreed_with_people)}</td>
      <td className="py-1.5 tabular-nums">{arm ? arm.missed_threats.toLocaleString('en-US') : 'Not recorded'}</td>
    </tr>
  );
}

/** The reading, the paired counts and the People column. */
function ComparisonFigures({ view }: { view: RunbookTrialView }) {
  const reading = view.reading?.reading ?? 'not_enough_evidence';
  const people = view.people;
  const d = view.disagreements;
  return (
    <div className="space-y-3" data-testid="comparison-figures">
      <p className="text-sm font-semibold text-foreground" data-testid="comparison-reading">
        {COMPARISON_READING_WORDS[reading]}
      </p>
      {d ? (
        <p className="text-xs text-muted-foreground">
          {`${d.paired.toLocaleString('en-US')} paired cases; the two disagreed on ${d.discordant.toLocaleString('en-US')}, of which ${d.classified.toLocaleString('en-US')} are classified.`}
        </p>
      ) : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[28rem] text-xs">
          <caption className="sr-only">Paired cases by how each investigation did</caption>
          <thead>
            <tr className="text-left text-muted-foreground">
              <th scope="col" className="pb-1 pr-3 font-medium">
                Investigation
              </th>
              <th scope="col" className="pb-1 pr-3 font-medium">
                Right calls
              </th>
              <th scope="col" className="pb-1 pr-3 font-medium">
                Agreed with people
              </th>
              <th scope="col" className="pb-1 font-medium">
                Missed threats
              </th>
            </tr>
          </thead>
          <tbody>
            <ArmRow label="Reading all sources" arm={view.with_trial} />
            <ArmRow label="Original access" arm={view.normal} />
          </tbody>
        </table>
      </div>
      {people ? (
        <p className="text-xs text-muted-foreground" data-testid="comparison-people">
          {`People: ${people.classified.toLocaleString('en-US')} of ${people.cases.toLocaleString('en-US')} cases classified by your analysts. ${PEOPLE_NOTE}.`}
        </p>
      ) : null}
    </div>
  );
}

function StartDialog({
  open,
  onOpenChange,
  onStarted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStarted: (answer: ComparisonResponse) => void;
}) {
  const [target, setTarget] = React.useState<number>(START_BOUNDS.target_pairs.value);
  const [minDays, setMinDays] = React.useState<number>(START_BOUNDS.min_days.value);
  const [perDay, setPerDay] = React.useState<number>(START_BOUNDS.max_cases_per_day.value);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fields, setFields] = React.useState<Record<string, string>>({});
  React.useEffect(() => {
    if (open) {
      setError(null);
      setFields({});
    }
  }, [open]);
  const start = async () => {
    setBusy(true);
    setError(null);
    setFields({});
    try {
      const answer = await startInvestigatorLogsComparison({ target_pairs: target, min_days: minDays, max_cases_per_day: perDay });
      onStarted(answer);
      onOpenChange(false);
    } catch (err) {
      const byField = fieldErrors(err);
      if (Object.keys(byField).length) setFields(byField);
      else setError(refusalText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="comparison-start-dialog">
        <DialogHeader>
          <DialogTitle>Start the comparison</DialogTitle>
          <DialogDescription>{NOT_STARTED_HELP}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          {error ? (
            <p role="alert" className="text-critical-text">
              {error}
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-3">
            <NumberField
              label="Target pairs"
              description="Classified cases both investigations saw."
              value={target}
              onChange={setTarget}
              min={START_BOUNDS.target_pairs.min}
              max={START_BOUNDS.target_pairs.max}
              step={10}
              empty="keep"
              error={fields.target_pairs}
            />
            <NumberField
              label="Minimum days"
              description="No reading before this many days."
              value={minDays}
              onChange={setMinDays}
              min={START_BOUNDS.min_days.min}
              max={START_BOUNDS.min_days.max}
              unit="days"
              empty="keep"
              error={fields.min_days}
            />
            <NumberField
              label="Cases per day"
              description="At most this many separate investigations a day."
              value={perDay}
              onChange={setPerDay}
              min={START_BOUNDS.max_cases_per_day.min}
              max={START_BOUNDS.max_cases_per_day.max}
              empty="keep"
              error={fields.max_cases_per_day}
            />
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" onClick={() => void start()} disabled={busy} aria-busy={busy || undefined}>
            Start
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StopDialog({
  open,
  onOpenChange,
  onStopped,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStopped: (answer: ComparisonResponse) => void;
}) {
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const noteId = React.useId();
  React.useEffect(() => {
    if (open) setError(null);
  }, [open]);
  const stop = async () => {
    setBusy(true);
    setError(null);
    try {
      const answer = await stopInvestigatorLogsComparison({ note: note.trim() || null });
      onStopped(answer);
      onOpenChange(false);
    } catch (err) {
      setError(refusalText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="comparison-stop-dialog">
        <DialogHeader>
          <DialogTitle>Stop the comparison</DialogTitle>
          <DialogDescription>Its figures so far are kept. A run under way finishes and is recorded.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 text-sm">
          {error ? (
            <p role="alert" className="text-critical-text">
              {error}
            </p>
          ) : null}
          <Label htmlFor={noteId}>Note (optional)</Label>
          <Textarea id={noteId} value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} rows={3} />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" onClick={() => void stop()} disabled={busy} aria-busy={busy || undefined}>
            Stop comparison
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface InvestigatorLogsComparisonProps {
  /** Injectable for tests: `GET /api/investigator-logs/comparison`. */
  load?: (signal?: AbortSignal) => Promise<ComparisonResponse>;
}

export function InvestigatorLogsComparison({ load = getInvestigatorLogsComparison }: InvestigatorLogsComparisonProps) {
  const [answer, setAnswer] = React.useState<ComparisonResponse | null>(null);
  const [error, setError] = React.useState<unknown>(null);
  const [tick, setTick] = React.useState(0);
  const [startOpen, setStartOpen] = React.useState(false);
  const [stopOpen, setStopOpen] = React.useState(false);
  React.useEffect(() => {
    const controller = new AbortController();
    setError(null);
    let pending: Promise<ComparisonResponse>;
    try {
      pending = load(controller.signal);
    } catch (err) {
      setError(err);
      return () => controller.abort();
    }
    pending
      .then((next) => {
        if (!controller.signal.aborted) setAnswer(next);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err);
      });
    return () => controller.abort();
  }, [load, tick]);

  let body: React.ReactNode;
  if (error && !answer) {
    const code = refusalCode(error);
    body =
      code === 'investigator_logs_scope_unsupported' ? (
        <p className="text-sm text-muted-foreground">{UNAVAILABLE_WORDS.scope}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
          <span className="text-critical-text">The comparison could not be loaded.</span>
          <Button type="button" variant="outline" size="sm" className="h-7" onClick={() => setTick((n) => n + 1)}>
            Retry
          </Button>
        </div>
      );
  } else if (!answer) {
    body = <DelayedLoadingState label="Loading the comparison" layout="inline" className="min-h-16 w-full" />;
  } else {
    const state = comparisonState(answer);
    switch (state.kind) {
      case 'unavailable':
        body =
          answer.reason === 'demo' ? (
            <DemoNotice data-testid="comparison-unavailable">
              The comparison does not run here: it compares live investigations of new cases.
            </DemoNotice>
          ) : (
            <p className="text-sm text-muted-foreground" data-testid="comparison-unavailable">
              {state.text}
            </p>
          );
        break;
      case 'not_started':
        body = (
          <div className="space-y-2" data-testid="comparison-not-started">
            <p className="text-sm text-muted-foreground">{NOT_STARTED_HELP}</p>
            <Button type="button" size="sm" onClick={() => setStartOpen(true)}>
              Start comparison
            </Button>
          </div>
        );
        break;
      case 'collecting': {
        const paired = state.view.reading?.paired ?? 0;
        const target = state.view.reading?.target_pairs ?? 1;
        body = (
          <div className="space-y-2" data-testid="comparison-collecting">
            <p className="text-sm text-foreground">{collectingText(state.view)}</p>
            <Progress value={Math.round((paired / Math.max(target, 1)) * 100)} aria-label="Classified pairs collected" className="h-1.5" />
            <ComparisonFigures view={state.view} />
            <Button type="button" variant="outline" size="sm" onClick={() => setStopOpen(true)}>
              Stop comparison
            </Button>
          </div>
        );
        break;
      }
      case 'complete':
        body = (
          <div className="space-y-2" data-testid="comparison-complete">
            <p className="text-sm text-muted-foreground">Complete.</p>
            <ComparisonFigures view={state.view} />
          </div>
        );
        break;
      case 'ended':
      default: {
        const ended = state as Extract<ComparisonState, { kind: 'ended' }>;
        body = (
          <div className="space-y-2" data-testid="comparison-ended">
            <p className="text-sm text-foreground">{ended.text}</p>
            <ComparisonFigures view={ended.view} />
            {answer.available ? (
              <Button type="button" size="sm" onClick={() => setStartOpen(true)}>
                Start comparison
              </Button>
            ) : null}
          </div>
        );
      }
    }
  }

  return (
    <section aria-labelledby="investigator-logs-comparison-title" className="space-y-3 rounded-md border border-border/70 p-4" data-testid="investigator-logs-comparison">
      <h3 id="investigator-logs-comparison-title" className="text-sm font-semibold text-foreground">
        {COMPARISON_TITLE}
      </h3>
      {body}
      <StartDialog open={startOpen} onOpenChange={setStartOpen} onStarted={setAnswer} />
      <StopDialog open={stopOpen} onOpenChange={setStopOpen} onStopped={setAnswer} />
      {error && answer ? (
        <Callout intent="warning" title="The comparison could not be refreshed">
          {refusalText(error)}
        </Callout>
      ) : null}
    </section>
  );
}

export default InvestigatorLogsComparison;

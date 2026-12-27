/**
 * The trial dialogs of the runbook editor (Round 17): Start trial, Stop trial and Publish
 * from a trial.
 *
 * * **Start trial** reads `GET /api/runbooks/{id}/trial/preview` when it opens: what a
 *   trial measures (the fixed statement), about how many new cases a day the version
 *   would have guided on the facts as they stood before the verdict ("at least" when the
 *   read was capped), the caps and the spend limits it runs under, and the target and the
 *   minimum days (the two settings a publisher chooses at start). A version that cannot
 *   start (the server's reason and sentence) is said before the click, and Start stays
 *   disabled. While row-level data scope applies to the publisher the preview counts no
 *   case, and the volume line says the trial figures are hidden.
 * * **Stop trial** asks for a reason; the version returns to In review.
 * * **Publish** from a trial shows the reading and the disagreement sentence, and requires
 *   a written reason when the reading is "Not enough evidence yet" or "Trial behind" (the
 *   server refuses without one: `422 runbook_trial_reason_required`). While row-level data
 *   scope hides the trial from the publisher, it says so and always asks for the reason.
 *
 * Each dialog returns focus to the control that opened it (`returnFocusRef`).
 */
import * as React from 'react';

import { Callout } from '@/design-system';
import { getRunbookTrialPreview } from '@/lib/api-runbooks';
import { cn } from '@/lib/cn';
import type { RunbookTrialPreview, RunbookTrialView } from '@/lib/types-runbooks';
import { DemoNotice } from '@/soc/components/DemoNotice';
import { NumberField } from '@/soc/components/NumberField';
import { Button } from '@/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/dialog';
import { Label } from '@/ui/label';
import { Textarea } from '@/ui/textarea';

import { RUNBOOK_LIMITS } from '../shared/labels';
import { trialStartMethodLine } from '../selection/method-words';
import { runbookFailure } from '../shared/errors';
import { explainEstimatedCost, explainEstimatedDays } from './explain-telemetry';
import { TrialFigure } from './parts';
import {
  DEMO_RUNBOOKS_TEXT,
  READING_LABEL,
  TRIAL_SCOPE_TEXT,
  TRIAL_STATEMENT,
  decimal,
  disagreementSentence,
  money,
  percent,
  plural,
  publishNeedsReason,
  readingSentences,
} from './text';

/** The inclusive bounds of the two start settings (`RUNBOOK_TRIAL_TARGET_PAIRS_*`, `..._MIN_DAYS_*`). */
export const TRIAL_TARGET_BOUNDS = [30, 2_000] as const;
export const TRIAL_MIN_DAYS_BOUNDS = [1, 90] as const;

function returnTo(ref: React.RefObject<HTMLElement | null> | undefined) {
  return (event: Event) => {
    const target = ref?.current;
    if (!target || !target.isConnected) return;
    event.preventDefault();
    target.focus();
  };
}

/**
 * The preview's expected volume, in words. While row-level data scope applies to the viewer
 * the server counts no case (`scoped`), so the dialog says the figures are hidden rather than
 * that there is no case to test against.
 */
export function previewVolumeText(p: RunbookTrialPreview): string {
  if (p.scoped) return TRIAL_SCOPE_TEXT;
  if (p.considered === 0) return `No case in the last ${plural(p.days, 'day')} to test against yet.`;
  // Round 19: cases there were, but none this version would have guided.
  if (p.matched === 0 && !p.at_least) return `None of the ${p.considered.toLocaleString()} cases of the last ${plural(p.days, 'day')} would have been in this trial.`;
  const perDay = p.per_day < 1 && p.per_day > 0 ? 'less than one' : `about ${Math.round(p.per_day).toLocaleString()}`;
  return `${p.at_least ? 'At least ' : ''}${p.matched.toLocaleString()} of the ${p.considered.toLocaleString()} cases of the last ${plural(p.days, 'day')} would have been in this trial, ${perDay} a day.`;
}

/**
 * The Spend line: the trials' own daily cap, and the headroom rule only when the AI budget
 * has a limit for it to measure against. What the rule stops is each separate
 * investigation; it never refuses Start trial.
 */
export function spendText(p: RunbookTrialPreview): string {
  const cap = p.daily_spend_usd != null ? `At most ${money(p.daily_spend_usd)} a day for all trials` : 'Capped daily for all trials';
  const share = percent(p.budget_headroom);
  if (p.headroom_daily) {
    return `${cap}, and no separate investigation starts once the day's AI spend reaches ${share} of the daily budget.`;
  }
  if (p.headroom_monthly) {
    return `${cap}, and no separate investigation starts once the month's AI spend reaches ${share} of the monthly budget.`;
  }
  return `${cap}.`;
}

/**
 * The days and the cost a trial's target takes at recent volume (Round 19, SPEC §5.1): the
 * server's paired cases a day, recomputed here for the target and the minimum the dialog
 * holds (`days = max(min_days, ceil(target / per_day))`, `cost = target x median`). `null`
 * when no case a day reached the trial.
 */
export function trialEstimates(
  p: RunbookTrialPreview,
  target: number,
  minDays: number,
): { perPaired: number; days: number | null; cost: number | null } {
  const perPaired = p.estimated_paired_per_day ?? Math.min(p.per_day, p.settings.max_cases_per_day);
  const days = perPaired > 0 ? Math.max(minDays, Math.ceil(target / perPaired)) : null;
  const cost = p.median_case_cost_usd != null && days != null ? target * p.median_case_cost_usd : null;
  return { perPaired, days, cost };
}

/** The estimate lines of the Start trial and Move back to trial dialogs, each figure explained. */
export function TrialEstimates({ preview, target, minDays }: { preview: RunbookTrialPreview; target: number | null; minDays: number | null }) {
  if (target == null || minDays == null || preview.scoped) return null;
  const { perPaired, days, cost } = trialEstimates(preview, target, minDays);
  if (days == null) {
    return (
      // The volume line already says there was no case to test against.
      preview.considered === 0 ? null : (
        <p className="text-muted-foreground" data-trial-estimate="none">
          No duration can be estimated until new cases match this version.
        </p>
      )
    );
  }
  const perDay = preview.per_day > 0 && preview.per_day < 1 ? 'less than one' : decimal(preview.per_day);
  return (
    <div className="space-y-1 text-foreground" data-trial-estimate="">
      <p>
        {`At about ${perDay} matched cases a day, and at most ${preview.settings.max_cases_per_day.toLocaleString()} sampled a day, the target of ${target.toLocaleString()} paired cases takes about `}
        <TrialFigure explanation={explainEstimatedDays(target, perPaired, days, minDays)}>{plural(days, 'day')}</TrialFigure>
        {` (at least the minimum of ${minDays.toLocaleString()}).`}
      </p>
      {preview.median_case_cost_usd != null && cost != null ? (
        <p>
          {`A normal investigation of these cases cost a median of ${money(preview.median_case_cost_usd)}; at that rate the target costs about `}
          <TrialFigure explanation={explainEstimatedCost(target, preview.median_case_cost_usd, cost)}>{money(cost)}</TrialFigure>
          .
        </p>
      ) : null}
    </div>
  );
}

/** A submit held back in Demo mode: it keeps focus and points at the Demo line (soft-disabled). */
export function heldBack(on: boolean, describedBy: string): { 'aria-disabled'?: true; 'aria-describedby'?: string; className?: string } {
  return on ? { 'aria-disabled': true, 'aria-describedby': describedBy, className: cn('cursor-not-allowed opacity-50') } : {};
}

// --------------------------------------------------------------------------- //
// Start trial
// --------------------------------------------------------------------------- //
export interface StartTrialDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  runbookId: string;
  version: number;
  /** Starts the trial; resolves when it started (the editor shows the result). */
  onStart: (settings: { target_pairs: number; min_days: number }) => Promise<boolean>;
  busy: boolean;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  /** Round 19: Demo mode opens the dialog with the preview and holds the submit back. */
  demo?: boolean;
}

export function StartTrialDialog({ open, onOpenChange, runbookId, version, onStart, busy, returnFocusRef, demo = false }: StartTrialDialogProps) {
  const [preview, setPreview] = React.useState<RunbookTrialPreview | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [target, setTarget] = React.useState<number | null>(null);
  const [minDays, setMinDays] = React.useState<number | null>(null);

  React.useEffect(() => {
    if (!open) return undefined;
    const ctrl = new AbortController();
    setPreview(null);
    setError(null);
    getRunbookTrialPreview(runbookId, ctrl.signal)
      .then((p) => {
        if (ctrl.signal.aborted) return;
        setPreview(p);
        setTarget(p.settings.target_pairs);
        setMinDays(p.settings.min_days);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setError(runbookFailure(err, 'What this trial would sample could not be read.').message);
      });
    return () => ctrl.abort();
  }, [open, runbookId]);

  const eligible = preview ? preview.eligibility.eligible : false;
  const atLimit = !!preview && preview.active_trials >= preview.max_active_trials;
  const canStart = eligible && !atLimit && target != null && minDays != null && !busy;
  const settings = preview?.settings;
  const demoId = React.useId();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl" onCloseAutoFocus={returnTo(returnFocusRef)} data-start-trial-dialog="">
        <DialogHeader>
          <DialogTitle>Start a trial of v{version.toLocaleString()}</DialogTitle>
          <DialogDescription>{TRIAL_STATEMENT}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          {error ? <p className="text-critical-text">{error}</p> : null}
          {!preview && !error ? <p className="text-muted-foreground">Reading recent cases…</p> : null}
          {preview && !preview.eligibility.eligible ? (
            <Callout intent="warning" role="note" title="This version cannot start a trial" data-trial-ineligible={preview.eligibility.reason ?? ''}>
              {preview.eligibility.message}
            </Callout>
          ) : null}
          {preview && atLimit ? (
            <Callout intent="warning" role="note" title="The trial limit is reached">
              {`${preview.active_trials.toLocaleString()} trials are already running, the most Settings allows. Stop one first.`}
            </Callout>
          ) : null}
          {preview && preview.eligibility.eligible ? (
            <>
              <p className="text-foreground" data-trial-preview="">
                {previewVolumeText(preview)}
              </p>
              {/* Round 21 (R21-RBS 8.8): the count follows the selection method in force. */}
              {preview.selection_method && preview.selection_method !== 'rules' ? (
                <p className="text-muted-foreground" data-trial-preview-method={preview.selection_method}>
                  {trialStartMethodLine(preview.selection_method)}
                </p>
              ) : null}
              <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-muted-foreground">Sample</dt>
                  <dd className="text-foreground">
                    {settings?.sample_rate == null ? 'Automatic, aimed at the daily cap' : `${percent(settings.sample_rate)} of matching cases`}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Cases a day</dt>
                  <dd className="text-foreground">
                    {`At most ${settings?.max_cases_per_day.toLocaleString()} for this trial, ${preview.max_shadow_runs_per_day.toLocaleString()} for all trials`}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Spend</dt>
                  <dd className="text-foreground" data-trial-spend="">
                    {spendText(preview)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Running now</dt>
                  <dd className="text-foreground">
                    {`${preview.active_trials.toLocaleString()} of at most ${preview.max_active_trials.toLocaleString()} trials`}
                  </dd>
                </div>
              </dl>
              <div className="grid gap-4 sm:grid-cols-2">
                <NumberField
                  label="Target paired cases"
                  description="The reading uses a stricter threshold until this many cases are paired."
                  value={target}
                  onChange={setTarget}
                  min={TRIAL_TARGET_BOUNDS[0]}
                  max={TRIAL_TARGET_BOUNDS[1]}
                  step={10}
                  unit="cases"
                  empty="keep"
                />
                <NumberField
                  label="Minimum days"
                  description="No reading other than Trial behind before this many days."
                  value={minDays}
                  onChange={setMinDays}
                  min={TRIAL_MIN_DAYS_BOUNDS[0]}
                  max={TRIAL_MIN_DAYS_BOUNDS[1]}
                  unit="days"
                  empty="keep"
                />
              </div>
              <TrialEstimates preview={preview} target={target} minDays={minDays} />
              <p className="text-xs text-muted-foreground">
                Each separate investigation is one more AI investigation of the case, inside the daily AI budget. While the trial runs this version cannot be edited; stop the trial to edit it.
              </p>
            </>
          ) : null}
          {demo ? (
            <div id={demoId}>
              <DemoNotice>{DEMO_RUNBOOKS_TEXT}</DemoNotice>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!demo && !canStart}
            aria-busy={busy || undefined}
            onClick={async () => {
              if (demo || target == null || minDays == null) return;
              if (await onStart({ target_pairs: target, min_days: minDays })) onOpenChange(false);
            }}
            {...heldBack(demo, demoId)}
            data-start-trial=""
          >
            Start trial
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --------------------------------------------------------------------------- //
// Stop trial
// --------------------------------------------------------------------------- //
export interface StopTrialDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  version: number;
  /** Stop and then edit: the reason box says so. */
  thenEdit?: boolean;
  onStop: (reason: string) => Promise<boolean>;
  busy: boolean;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  /** Round 19: Demo mode opens the dialog and holds the submit back. */
  demo?: boolean;
}

export function StopTrialDialog({ open, onOpenChange, version, thenEdit = false, onStop, busy, returnFocusRef, demo = false }: StopTrialDialogProps) {
  const [reason, setReason] = React.useState('');
  React.useEffect(() => {
    if (open) setReason('');
  }, [open]);
  const id = React.useId();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={returnTo(returnFocusRef)} data-stop-trial-dialog="">
        <DialogHeader>
          <DialogTitle>{thenEdit ? `Stop the trial of v${version.toLocaleString()} and edit it` : `Stop the trial of v${version.toLocaleString()}`}</DialogTitle>
          <DialogDescription>
            {thenEdit
              ? 'The trial ends and its figures are kept. The version returns to In review, so you can edit it; a new trial starts on the new text.'
              : 'The trial ends and its figures are kept. The version returns to In review, ready to publish or send back.'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-reason`}>Reason</Label>
          <Textarea
            id={`${id}-reason`}
            rows={3}
            maxLength={RUNBOOK_LIMITS.reason}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        {demo ? (
          <div id={`${id}-demo`}>
            <DemoNotice>{DEMO_RUNBOOKS_TEXT}</DemoNotice>
          </div>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!demo && (!reason.trim() || busy)}
            aria-busy={busy || undefined}
            onClick={async () => {
              if (demo) return;
              if (await onStop(reason.trim())) onOpenChange(false);
            }}
            {...heldBack(demo, `${id}-demo`)}
            data-stop-trial=""
          >
            {thenEdit ? 'Stop trial and edit' : 'Stop trial'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --------------------------------------------------------------------------- //
// Publish from a trial
// --------------------------------------------------------------------------- //
export interface PublishFromTrialDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  version: number;
  view: RunbookTrialView | null;
  /**
   * Row-level data scope hides the trial from this publisher (the view answered
   * `409 runbook_scope_unsupported`): the dialog says so and always asks for the reason,
   * which the server then requires.
   */
  scoped?: boolean;
  /**
   * The server asked for a reason the view's reading did not: the reading changed since
   * the view was read (it is cached for a minute), so the reason field is shown anyway.
   */
  reasonRequired?: boolean;
  onPublish: (reason: string | null) => Promise<boolean>;
  busy: boolean;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

export function PublishFromTrialDialog({
  open,
  onOpenChange,
  version,
  view,
  scoped = false,
  reasonRequired = false,
  onPublish,
  busy,
  returnFocusRef,
}: PublishFromTrialDialogProps) {
  const [reason, setReason] = React.useState('');
  React.useEffect(() => {
    if (open) setReason('');
  }, [open]);
  const id = React.useId();
  const reading = scoped ? null : (view?.reading ?? null);
  const readingNeedsReason = !scoped && publishNeedsReason(reading?.reading ?? 'not_enough_evidence');
  const needsReason = scoped || readingNeedsReason || reasonRequired;
  const d = view?.disagreements ?? null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl" onCloseAutoFocus={returnTo(returnFocusRef)} data-publish-trial-dialog="">
        <DialogHeader>
          <DialogTitle>Publish v{version.toLocaleString()}</DialogTitle>
          <DialogDescription>
            Publishing ends the trial. New cases get this version, and it guides the investigator and the people working them.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <p className="text-base font-semibold text-foreground" data-publish-reading={scoped ? 'scope' : (reading?.reading ?? 'none')}>
            {scoped ? TRIAL_SCOPE_TEXT : reading ? READING_LABEL[reading.reading] : 'The reading could not be read'}
          </p>
          {reading ? (
            <div className="space-y-1 text-foreground">
              {readingSentences(reading).map((s) => (
                <p key={s}>{s}</p>
              ))}
            </div>
          ) : null}
          {d && !scoped ? <p className="text-muted-foreground">{disagreementSentence(d)}</p> : null}
          {needsReason ? (
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-reason`}>Why publish now</Label>
              <Textarea
                id={`${id}-reason`}
                rows={3}
                maxLength={RUNBOOK_LIMITS.reason}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                aria-describedby={`${id}-reason-help`}
              />
              <p id={`${id}-reason-help`} className="text-xs text-muted-foreground" data-publish-reason-help="">
                {scoped
                  ? "You cannot read the trial's figures, so your reason is recorded in the Audit log with them."
                  : readingNeedsReason
                    ? "The reading does not support publishing yet, so your reason is recorded in the Audit log with the trial's figures."
                    : "The reading changed since this page read it and no longer supports publishing, so your reason is recorded in the Audit log with the trial's figures."}
              </p>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={(needsReason && !reason.trim()) || busy}
            aria-busy={busy || undefined}
            onClick={async () => {
              if (await onPublish(needsReason ? reason.trim() : null)) onOpenChange(false);
            }}
            data-publish-from-trial=""
          >
            Publish v{version.toLocaleString()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

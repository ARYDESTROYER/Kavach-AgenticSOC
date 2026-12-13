/**
 * Move back to trial (Round 19 TRIAL, SPEC §5.4): take a published version out of use and
 * trial its text against what new cases get meanwhile.
 *
 * The live version is never edited in place: its text becomes the next version number, in
 * review and in trial, and the publisher chooses what new cases get meanwhile (the previous
 * published version, made live again, or no version of this runbook). The dialog reads
 * `GET /api/runbooks/{id}/trial/preview?mode=return&meanwhile=<choice>` for the chosen option:
 * the two options with their facts, the open runs that stay on the live version, the expected
 * volume and the estimates. A reason is required. In Demo mode the dialog opens with the
 * preview and the submit is held back behind the Demo line.
 *
 * The answers it reads: success (the detail with the trial set), `runbook_conflict` (someone
 * else changed the runbook: reload), and the post-write failures that carry `reverted` and
 * `trial` (`runbook_trial_not_started`, or the `runbook_trial_limit` and `runbook_trial_state`
 * races): their message says the state, and the editor reloads the runbook. Every stored value
 * (names, titles) renders as text (#9).
 */
import * as React from 'react';

import { Callout } from '@/design-system';
import { getRunbookTrialPreview } from '@/lib/api-runbooks';
import type { RunbookReturnMeanwhile, RunbookReturnMeanwhileOption, RunbookTrialPreview } from '@/lib/types-runbooks';
import { DemoNotice } from '@/soc/components/DemoNotice';
import { NumberField } from '@/soc/components/NumberField';
import { Button } from '@/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/dialog';
import { Label } from '@/ui/label';
import { RadioGroup, RadioGroupItem } from '@/ui/radio-group';
import { Textarea } from '@/ui/textarea';

import { Counter, counterHintId } from '../editor/Counter';
import { formatDay } from '../shared/dates';
import { RUNBOOK_LIMITS } from '../shared/labels';
import { runbookFailure, type RunbookApiFailure } from '../shared/errors';
import { TRIAL_MIN_DAYS_BOUNDS, TRIAL_TARGET_BOUNDS, TrialEstimates, heldBack, previewVolumeText } from './TrialDialogs';
import { DEMO_RUNBOOKS_TEXT, plural } from './text';

/** What a Move back to trial request carries, besides the runbook's revision and the live hash. */
export interface MoveBackRequest {
  meanwhile: RunbookReturnMeanwhile;
  reason: string;
  target_pairs: number;
  min_days: number;
}

export interface MoveBackDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  runbookId: string;
  /** The live version's number (N). */
  liveVersion: number;
  /** Sends the request; resolves with the refusal (shown here) or null on success. */
  onMove: (request: MoveBackRequest) => Promise<RunbookApiFailure | null>;
  busy: boolean;
  demo?: boolean;
  /** The signed-in person, so their own name reads "you". */
  username?: string | null;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  /** Where focus goes after a successful move (the Trial view's heading); else the opener. */
  onFocusAfterSuccess?: () => void;
}

function who(name: string | null | undefined, username: string | null | undefined): string {
  if (!name) return 'someone';
  return username && name === username ? 'you' : name;
}

/** The label of one option ("Version 1, the previous published version", "No version of this runbook"). */
export function optionTitle(option: RunbookReturnMeanwhileOption): string {
  if (option.meanwhile === 'previous') {
    return option.version != null ? `Version ${option.version.toLocaleString()}, the previous published version` : 'The previous published version';
  }
  return 'No version of this runbook';
}

/** The lines under one option, composed from its facts (the server's sentence first). */
export function optionLines(option: RunbookReturnMeanwhileOption, username?: string | null): string[] {
  if (option.meanwhile === 'previous') {
    if (!option.available) return [option.message];
    const published =
      option.published_at || option.published_by
        ? ` Published${option.published_at ? ` ${formatDay(option.published_at)}` : ''}${option.published_by ? ` by ${who(option.published_by, username)}` : ''}.`
        : '';
    // The server's sentence already carries the guidance-limit warning when it applies.
    return [`${option.message}${published}`];
  }
  return [option.message, 'People without permission to manage runbooks do not see this runbook until a version is published again.'];
}

export function MoveBackDialog({
  open,
  onOpenChange,
  runbookId,
  liveVersion,
  onMove,
  busy,
  demo = false,
  username = null,
  returnFocusRef,
  onFocusAfterSuccess,
}: MoveBackDialogProps) {
  const [meanwhile, setMeanwhile] = React.useState<RunbookReturnMeanwhile>('previous');
  const [preview, setPreview] = React.useState<RunbookTrialPreview | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [target, setTarget] = React.useState<number | null>(null);
  const [minDays, setMinDays] = React.useState<number | null>(null);
  const [reason, setReason] = React.useState('');
  const [failure, setFailure] = React.useState<RunbookApiFailure | null>(null);
  const [touched, setTouched] = React.useState(false);
  const id = React.useId();
  const settled = React.useRef(false);
  const succeeded = React.useRef(false);

  // Each open starts again: the default option, no reason, no answer shown.
  React.useEffect(() => {
    if (!open) return;
    setMeanwhile('previous');
    setReason('');
    setFailure(null);
    setTouched(false);
    setPreview(null);
    settled.current = false;
    succeeded.current = false;
  }, [open]);

  React.useEffect(() => {
    if (!open) return undefined;
    const ctrl = new AbortController();
    setLoadError(null);
    getRunbookTrialPreview(runbookId, { mode: 'return', meanwhile }, ctrl.signal)
      .then((p) => {
        if (ctrl.signal.aborted) return;
        setPreview(p);
        if (!settled.current) {
          settled.current = true;
          setTarget(p.settings.target_pairs);
          setMinDays(p.settings.min_days);
          // The previous version is the default only when it can be made live again.
          const previous = p.meanwhile_options?.find((o) => o.meanwhile === 'previous');
          if (meanwhile === 'previous' && previous && !previous.available) setMeanwhile('none');
        }
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setLoadError(runbookFailure(err, 'What this trial would sample could not be read.').message);
      });
    return () => ctrl.abort();
  }, [open, runbookId, meanwhile]);

  const options = preview?.meanwhile_options ?? [];
  const chosen = options.find((o) => o.meanwhile === meanwhile) ?? null;
  const eligible = !!preview?.eligibility.eligible && !!chosen?.available;
  const atLimit = !!preview && preview.active_trials >= preview.max_active_trials;
  const reasonMissing = !reason.trim();
  const canSend = !!preview && eligible && !atLimit && !reasonMissing && target != null && minDays != null && !busy;
  const reasonId = `${id}-reason`;
  const errorId = `${id}-reason-error`;
  const demoId = `${id}-demo`;
  const openRuns = preview?.open_runs_on_live ?? null;
  const next = (preview?.version ?? liveVersion + 1).toLocaleString();

  const submit = async () => {
    setTouched(true);
    if (demo || !canSend || target == null || minDays == null) return;
    setFailure(null);
    const refused = await onMove({ meanwhile, reason: reason.trim(), target_pairs: target, min_days: minDays });
    if (refused) {
      setFailure(refused);
      return;
    }
    succeeded.current = true;
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-xl"
        data-move-back-dialog=""
        onCloseAutoFocus={(event) => {
          if (succeeded.current && onFocusAfterSuccess) {
            event.preventDefault();
            onFocusAfterSuccess();
            return;
          }
          const target = returnFocusRef?.current;
          if (!target || !target.isConnected) return;
          event.preventDefault();
          target.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{`Move v${liveVersion.toLocaleString()} back to trial`}</DialogTitle>
          <DialogDescription>
            {`Version ${liveVersion.toLocaleString()} stops guiding the investigator. Its text becomes version ${next}, in trial, and is compared case by case with what new cases get meanwhile. Existing cases do not change.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          {loadError ? <p className="text-critical-text">{loadError}</p> : null}
          {!preview && !loadError ? <p className="text-muted-foreground">Reading recent cases…</p> : null}
          {failure ? (
            <Callout intent="error" role="alert" title="The version was not moved back to trial" data-move-back-error={failure.code ?? ''}>
              {failure.message}
            </Callout>
          ) : null}
          {preview && !preview.eligibility.eligible ? (
            <Callout intent="warning" role="note" title="This version cannot be moved back to trial" data-trial-ineligible={preview.eligibility.reason ?? ''}>
              {preview.eligibility.message}
            </Callout>
          ) : null}
          {preview && atLimit ? (
            <Callout intent="warning" role="note" title="The trial limit is reached">
              {`${preview.active_trials.toLocaleString()} trials are already running, the most Settings allows. Stop one first.`}
            </Callout>
          ) : null}
          {options.length ? (
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-medium text-foreground">What new cases get meanwhile</legend>
              <RadioGroup
                value={meanwhile}
                onValueChange={(v) => setMeanwhile(v as RunbookReturnMeanwhile)}
                className="grid gap-2"
                aria-label="What new cases get meanwhile"
              >
                {options.map((option) => {
                  const optionId = `${id}-${option.meanwhile}`;
                  const lines = optionLines(option, username);
                  return (
                    <Label
                      key={option.meanwhile}
                      htmlFor={optionId}
                      className={`flex items-start gap-2.5 rounded-md border border-border/70 px-3 py-2 ${option.available ? 'cursor-pointer' : 'cursor-not-allowed'}`}
                      data-meanwhile-option={option.meanwhile}
                    >
                      <RadioGroupItem id={optionId} value={option.meanwhile} disabled={!option.available} className="mt-0.5" aria-describedby={`${optionId}-lines`} />
                      <span className="flex min-w-0 flex-col">
                        <span className="text-sm font-medium text-foreground">{optionTitle(option)}</span>
                        <span id={`${optionId}-lines`} className="space-y-0.5 text-xs font-normal text-muted-foreground [overflow-wrap:anywhere]">
                          {lines.map((line) => (
                            <span key={line} className="block">
                              {line}
                            </span>
                          ))}
                        </span>
                      </span>
                    </Label>
                  );
                })}
              </RadioGroup>
            </fieldset>
          ) : null}
          {openRuns ? (
            <p className="text-foreground" data-open-runs="">{`${plural(openRuns, 'open case')} ${openRuns === 1 ? 'stays' : 'stay'} on v${liveVersion.toLocaleString()}.`}</p>
          ) : null}
          {preview && preview.eligibility.eligible ? (
            <>
              <p className="text-foreground" data-trial-preview="">
                {previewVolumeText(preview)}
              </p>
              <TrialEstimates preview={preview} target={target} minDays={minDays} />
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
            </>
          ) : null}
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <Label htmlFor={reasonId}>Why are you moving this version back to trial?</Label>
              <Counter value={reason} max={RUNBOOK_LIMITS.reason} controlId={reasonId} />
            </div>
            <Textarea
              id={reasonId}
              rows={3}
              required
              aria-required="true"
              maxLength={RUNBOOK_LIMITS.reason}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onBlur={() => setTouched(true)}
              aria-invalid={touched && reasonMissing ? true : undefined}
              aria-describedby={[counterHintId(reasonId), touched && reasonMissing ? errorId : null].filter(Boolean).join(' ')}
              data-move-back-reason=""
            />
            {touched && reasonMissing ? (
              <p id={errorId} className="text-xs text-critical-text">
                Give a reason for moving this version back to trial.
              </p>
            ) : null}
          </div>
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
            disabled={!demo && !!preview && (!eligible || atLimit)}
            aria-busy={busy || undefined}
            onClick={() => void submit()}
            {...heldBack(demo, demoId)}
            data-move-back=""
          >
            {busy ? 'Moving back to trial' : 'Move back to trial'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default MoveBackDialog;

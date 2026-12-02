/**
 * The Summary's "Next step" module (Round 17): the runbook's next required step on an open
 * case, with "Open step", which opens the Response tab on that step. The full card, with
 * the draft, the evidence and the actions, is the Response tab's `NextStepCard`; both read
 * one rule (`nextStep(run)`), so chat, the card and this module agree.
 *
 * The runbook's name, the step's phase, its number and whether it is required sit in one
 * muted line under the step, so the title row is the title and "Open step" alone and stays
 * one line on a phone. The runbook's progress is the Response tab's count beside its label,
 * so it is not repeated here.
 *
 * Runbook text is Published operator text and run data is text (#9). Nothing here changes
 * the case (#3).
 */
import type { RunbookRun } from '@/lib/types-runbooks';
import { Button } from '@/ui/button';

import { nextStep } from '@/soc/runbooks/run/model';
import { PHASE_LABEL } from '@/soc/runbooks/shared/labels';

import { SummaryModule } from './SummaryModule';

/** Whether a run has a next step to show (the module renders only then). */
export function hasNextStep(run: RunbookRun | null | undefined): boolean {
  return Boolean(run && nextStep(run));
}

export interface NextStepModuleProps {
  run: RunbookRun;
  onOpenStep: (stepId: string) => void;
  className?: string;
}

export function NextStepModule({ run, onOpenStep, className }: NextStepModuleProps) {
  const item = nextStep(run);
  if (!item) return null;
  const total = run.snapshot.steps.length;
  const title = (run.title || '').trim();
  return (
    <SummaryModule
      id="next-step"
      title="Next step"
      action={
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-7"
          onClick={() => onOpenStep(item.step.id)}
          aria-keyshortcuts="Alt+4"
        >
          Open step
        </Button>
      }
      className={className}
    >
      {/* UNTRUSTED step title: plain text. */}
      <p
        className="line-clamp-2 text-base font-medium text-foreground"
        title={item.step.title}
        data-summary-value="quoted"
        data-testid="summary-next-step-title"
      >
        {item.step.title}
      </p>
      <p className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-sm text-muted-foreground">
        {title ? (
          <>
            {/* Published runbook text: plain text, cut with the whole name in its title. */}
            <span className="min-w-0 max-w-full truncate" title={title} data-summary-value="quoted" data-testid="summary-next-step-runbook">
              {title}
            </span>
            <span aria-hidden>·</span>
          </>
        ) : null}
        <span className="tabular-nums" data-summary-value="count">
          {PHASE_LABEL[item.step.phase]} · Step {item.number.toLocaleString()} of {total.toLocaleString()} ·{' '}
          {item.step.required ? 'Required' : 'Optional'}
        </span>
      </p>
    </SummaryModule>
  );
}

export default NextStepModule;

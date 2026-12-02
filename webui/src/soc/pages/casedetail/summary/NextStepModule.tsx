/**
 * The Summary's "Next step" module (Round 17): the runbook's next required step on an open
 * case, with "Open step", which opens the Response tab on that step. The full card, with
 * the draft, the evidence and the actions, is the Response tab's `NextStepCard`; both read
 * one rule (`nextStep(run)`), so chat, the card and this module agree.
 *
 * The runbook's name, the step's phase and its number sit in one muted line under the
 * step. "Open step" is the title row's quiet link, the same grammar as every other module's
 * link. Only required steps are ever next (`nextStep`), so the module never says
 * "Required". The runbook's progress is the Response tab's count beside its label, so it is
 * not repeated here.
 *
 * Runbook text is Published operator text and run data is text (#9). Nothing here changes
 * the case (#3).
 */
import type { RunbookRun } from '@/lib/types-runbooks';

import { nextStep } from '@/soc/runbooks/run/model';
import { PHASE_LABEL } from '@/soc/runbooks/shared/labels';

import { SummaryLink, SummaryModule } from './SummaryModule';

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
      link={
        <SummaryLink onClick={() => onOpenStep(item.step.id)} testId="summary-open-step">
          Open step
        </SummaryLink>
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
          {PHASE_LABEL[item.step.phase]} · Step {item.number.toLocaleString()} of {total.toLocaleString()}
        </span>
      </p>
    </SummaryModule>
  );
}

export default NextStepModule;

/**
 * The Decision record (Round 17): the Summary's Decision module's "View record", in a
 * NON-blocking side sheet beside the case (the Brief's "Policy inputs" and "Automation
 * applied (N)" disclosures before it). It holds the `DecisionCard`, which keeps the decision
 * record word for word with the policy inputs it compared, and `AutomationApplied`, what
 * threshold automation did after the decision.
 *
 * The case stays readable beside it; a click on the case does not close it (Close and
 * Escape do). It opens from state, so focus is placed and returned explicitly: on its title
 * when it opens, and back on "View record" when it closes (WCAG 2.4.3; Radix has no trigger
 * to return to). Opening it asks the caller for the trace the policy inputs read.
 *
 * SECURITY (#9): every value renders as text in the composed panels. Read only (#3).
 */
import * as React from 'react';

import type { Case, CaseRationale } from '@/lib/types';
import type { TimelineResponse } from '@/soc/pages/CaseDetail.api';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/ui/sheet';

import { AutomationApplied } from '../AutomationApplied';
import { DecisionCard } from '../DecisionCard';

/** What the sheet holds, in one sentence. */
export const DECISION_RECORD_DESCRIPTION = 'What the code compared, word for word, and what automation did after it.';

export interface DecisionRecordSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caseData: Case | null;
  rationale: CaseRationale | null;
  /** The trace (the policy inputs name the decision's own clause from it). */
  timeline: TimelineResponse | null;
  /** "Open in Approvals" for a viewer who may read the queue (`proposals:read`). */
  onOpenApprovals?: () => void;
  /** Where focus returns when the sheet closes ("View record"). */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

export function DecisionRecordSheet({
  open,
  onOpenChange,
  caseData,
  rationale,
  timeline,
  onOpenApprovals,
  returnFocusRef,
}: DecisionRecordSheetProps) {
  const titleRef = React.useRef<HTMLHeadingElement | null>(null);
  const automation = Array.isArray(caseData?.automation_actions) ? caseData.automation_actions.length : 0;
  return (
    <Sheet open={open && Boolean(caseData)} onOpenChange={onOpenChange} modal={false}>
      <SheetContent
        side="right"
        size="default"
        className="overflow-y-auto p-5 sm:max-w-[34rem]"
        data-testid="summary-decision-record"
        onInteractOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          titleRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          const target = returnFocusRef?.current;
          if (target && target.isConnected) {
            event.preventDefault();
            target.focus();
          }
        }}
      >
        <div className="mb-5 space-y-1 pr-10">
          <SheetTitle ref={titleRef} tabIndex={-1} className="text-base font-semibold leading-8 text-foreground outline-none">
            Decision record
          </SheetTitle>
          <SheetDescription className="text-xs leading-relaxed">{DECISION_RECORD_DESCRIPTION}</SheetDescription>
        </div>
        {caseData ? (
          <div className="space-y-6">
            <section aria-labelledby="decision-record-inputs" className="space-y-3">
              <h3 id="decision-record-inputs" className="text-sm font-semibold text-foreground">
                Policy inputs
              </h3>
              <DecisionCard c={caseData} rationale={rationale} timeline={timeline} />
            </section>
            {automation ? (
              <section aria-labelledby="decision-record-automation" className="space-y-1 border-t border-border/60 pt-5">
                <h3 id="decision-record-automation" className="text-sm font-semibold text-foreground">
                  Automation applied
                </h3>
                <AutomationApplied c={caseData} onOpenApprovals={onOpenApprovals} />
              </section>
            ) : null}
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

export default DecisionRecordSheet;

/**
 * "How this case was built" (Round 17): the six-stage story of the case, every stage, in a
 * NON-blocking side sheet beside the case, opened from the Summary's Timeline (the Brief's
 * folded disclosure before it). The caller loads the stages while it is open.
 *
 * The case stays readable beside it; a click on the case does not close it (Close and
 * Escape do). Focus lands on its title and returns to "How this case was built" when it
 * closes, explicitly, because it opens from state (WCAG 2.4.3). "Open AI investigation" in
 * the story closes the sheet and selects the AI investigation tab.
 *
 * SECURITY (#9): the stage timeline renders its source evidence fenced as untrusted. Read
 * only (#3).
 */
import * as React from 'react';

import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/ui/sheet';

import type { TimelineStagesResponse } from '@/soc/pages/CaseDetail.api';

import { TimelinePanel } from '../TimelinePanel';

export interface BuildStorySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stages: TimelineStagesResponse | null;
  stagesLoading: boolean;
  stagesError: unknown;
  onRetryStages: () => void;
  /** Open the AI investigation tab (the sheet closes first). */
  onOpenInvestigation?: () => void;
  /** Where focus returns when the sheet closes ("How this case was built"). */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

export function BuildStorySheet({
  open,
  onOpenChange,
  stages,
  stagesLoading,
  stagesError,
  onRetryStages,
  onOpenInvestigation,
  returnFocusRef,
}: BuildStorySheetProps) {
  const titleRef = React.useRef<HTMLHeadingElement | null>(null);
  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <SheetContent
        side="right"
        size="default"
        className="overflow-y-auto p-5 sm:max-w-[34rem]"
        data-testid="summary-build-story-sheet"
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
            How this case was built
          </SheetTitle>
          <SheetDescription className="text-xs leading-relaxed">
            Every stage from the alert to the decision, in the order the pipeline ran them.
          </SheetDescription>
        </div>
        <TimelinePanel
          stages={stages}
          stagesLoading={stagesLoading}
          stagesError={stagesError}
          onRetryStages={onRetryStages}
          onOpenInvestigation={
            onOpenInvestigation
              ? () => {
                  onOpenChange(false);
                  onOpenInvestigation();
                }
              : undefined
          }
        />
      </SheetContent>
    </Sheet>
  );
}

export default BuildStorySheet;

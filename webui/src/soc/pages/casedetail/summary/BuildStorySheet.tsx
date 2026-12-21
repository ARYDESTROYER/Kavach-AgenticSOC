/**
 * "How this case was built" (Round 17): the six-stage story of the case, every stage, in a
 * NON-blocking side sheet beside the case, opened from the Summary's Activity (from its
 * Timeline in Round 17, the Brief's folded disclosure before it). The caller loads the
 * stages while it is open.
 *
 * The case stays readable beside it; a click on the case does not close it (Close and
 * Escape do). Focus lands on its title and, when the sheet itself is dismissed, returns to
 * "How this case was built", explicitly, because it opens from state (WCAG 2.4.3). "Open AI
 * investigation" in the story selects the AI investigation tab, which closes the sheet.
 *
 * SECURITY (#9): the stage timeline renders its source evidence fenced as untrusted. Read
 * only (#3).
 */
import * as React from 'react';

import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/ui/sheet';

import type { TimelineStagesResponse } from '@/soc/pages/CaseDetail.api';

import { CASE_SHEET_PROPS } from '../caseSheet';
import { TimelinePanel } from '../TimelinePanel';

export interface BuildStorySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stages: TimelineStagesResponse | null;
  stagesLoading: boolean;
  stagesError: unknown;
  onRetryStages: () => void;
  /** Open the AI investigation tab (the tab change closes the sheet). */
  onOpenInvestigation?: () => void;
  /**
   * Where focus goes when the sheet closes, decided by the case (Round 17 review): back to
   * the opener only when the sheet itself was dismissed, never when another sheet, a tab
   * or a case took its place. Without it, focus returns to {@link returnFocusRef}.
   */
  onCloseFocus?: (event: Event) => void;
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
  onCloseFocus,
}: BuildStorySheetProps) {
  const titleRef = React.useRef<HTMLHeadingElement | null>(null);
  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <SheetContent
        side="right"
        size="default"
        className="overflow-y-auto p-5 sm:max-w-[34rem]"
        data-testid="summary-build-story-sheet"
        {...CASE_SHEET_PROPS}
        onInteractOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          titleRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (onCloseFocus) {
            onCloseFocus(event);
            return;
          }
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
          // Selecting the tab closes the sheet (it belongs to the Summary), and focus goes
          // to the selected tab rather than back to the Summary's link.
          onOpenInvestigation={onOpenInvestigation}
        />
      </SheetContent>
    </Sheet>
  );
}

export default BuildStorySheet;

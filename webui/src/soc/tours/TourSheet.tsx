/**
 * The tour step in the sheet layout (Round 21 TOUR-D19, SPEC 5.6.2): phones and high zoom
 * (`SHEET_QUERY`). The same portalled `div` contract as the desktop card (`role="dialog"`,
 * labelled and described, `data-tour-step`, never `aria-modal` or `data-state`) fixed to the
 * bottom of the viewport, at most 45% of its height and scrolling inside, with 44px buttons
 * and the safe area kept clear. Ring only: the spotlight draws no dim in this layout.
 */
import * as React from 'react';
import { createPortal } from 'react-dom';

import { TOUR_STEP_ATTR } from './attr';
import { StepBody, stepKeyDown, type StepViewProps } from './TourCard';

/** The sheet presentation: phones (the shell's own phone layout) and short or zoomed windows. */
export const SHEET_QUERY = '(max-width: 767.98px), (max-height: 479.98px)';

export interface TourSheetProps extends StepViewProps {
  sheetRef: React.Ref<HTMLDivElement>;
}

export function TourSheet({ sheetRef, ...props }: TourSheetProps): React.ReactPortal | null {
  if (typeof document === 'undefined') return null;
  return createPortal(
    // A dialog handles its own Escape and arrow keys (APG); the step takes no document key.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={sheetRef}
      role="dialog"
      aria-labelledby={`${props.idBase}-title`}
      aria-describedby={`${props.idBase}-progress ${props.idBase}-body`}
      aria-busy={props.opening ? true : undefined}
      {...{ [TOUR_STEP_ATTR]: '' }}
      onKeyDown={stepKeyDown(props)}
      className="fixed inset-x-0 bottom-0 z-[42] max-h-[45dvh] overflow-y-auto rounded-t-xl border-t border-border bg-popover p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-popover-foreground shadow-overlay"
    >
      {/* Full width, but the line length and the buttons stay at card width on a wide,
          short window (high zoom). */}
      <div className="relative mx-auto w-full max-w-xl">
        <StepBody {...props} large />
      </div>
    </div>,
    document.body,
  );
}

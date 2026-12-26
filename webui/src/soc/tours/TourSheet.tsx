/**
 * The tour step in the sheet layout (Round 21 TOUR-D19, SPEC 5.6.2): phones and high zoom
 * (`SHEET_QUERY`). The same portalled `div` contract as the desktop card (`role="dialog"`,
 * labelled and described, `data-tour-step`, never `aria-modal` or `data-state`) fixed to the
 * bottom of the viewport, at most 45% of its height and scrolling inside, with 44px buttons
 * and the safe area kept clear. Ring only: the spotlight draws no dim in this layout.
 *
 * When the step's target sits where the sheet would (a docked composer, a control at the foot
 * of the page that no scroll lifts above the sheet), the host docks the sheet under the top
 * bar instead (`dock="top"`), so the step never covers what it points at.
 */
import * as React from 'react';
import { createPortal } from 'react-dom';

import { cn } from '@/lib/cn';
import { TOUR_STEP_ATTR } from './attr';
import { StepBody, stepKeyDown, type StepViewProps } from './TourCard';

/** The sheet presentation: phones (the shell's own phone layout) and short or zoomed windows. */
export const SHEET_QUERY = '(max-width: 767.98px), (max-height: 479.98px)';

export interface TourSheetProps extends StepViewProps {
  sheetRef: React.Ref<HTMLDivElement>;
  /** At the bottom (the default), or under the top bar when the target is at the bottom. */
  dock?: 'bottom' | 'top';
}

export function TourSheet({ sheetRef, dock = 'bottom', ...props }: TourSheetProps): React.ReactPortal | null {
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
      data-tour-dock={dock}
      className={cn(
        'fixed inset-x-0 z-[42] max-h-[45dvh] overflow-y-auto border-border bg-popover p-4 text-popover-foreground shadow-overlay',
        dock === 'top'
          ? 'top-14 rounded-b-xl border-b'
          : 'bottom-0 rounded-t-xl border-t pb-[max(1rem,env(safe-area-inset-bottom))]',
      )}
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

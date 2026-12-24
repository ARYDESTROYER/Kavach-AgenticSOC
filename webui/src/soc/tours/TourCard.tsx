/**
 * The tour step on desktop (Round 21 TOUR-D2, SPEC 5.6.2): a portalled `div` with
 * `role="dialog"`, labelled by its heading and described by its progress line and body,
 * never `aria-modal` and never `data-state`, so no Radix layer, page shortcut helper or
 * Escape handler of the page treats it as a modal. It carries `data-tour-step` (What's new
 * waits while one shows). Escape ends the tour, the Left and Right arrows (without
 * modifiers) move between steps, on the step only: the tour adds no document listener.
 * Clicks outside do nothing.
 *
 * Placed by the host from the target's rect ({@link placeCard}), measured in a hidden frame
 * first, with a transform (as the ring is), so moving it to a target that appeared late is no
 * layout shift. `z-[42]`: above the spotlight's dim, under dialogs, sheets, menus and popovers.
 * No open animation. Loading follows L1 to L12: no moving mark; while the next step is
 * pending the buttons are `aria-disabled` and, after 200 ms, a static "Opening {page}…" line
 * shows with `aria-busy`.
 */
import * as React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { TOUR_STEP_ATTR } from './attr';
import { nextTourLabel, progressLine, TOUR_COPY } from './copy';
import type { StepCopy } from './types';

export interface StepViewProps {
  /** A unique id prefix for the heading and the description. */
  idBase: string;
  tourTitle: string;
  n: number;
  total: number;
  copy: StepCopy;
  /** The required step's anchor was not found: shown centred with this line. */
  missing: boolean;
  /** "Opening {page}…" while the next step is pending (after 200 ms), else null. */
  opening: string | null;
  /** The next step is pending: the buttons do nothing. */
  busy: boolean;
  /** The title of the next tour to offer on the last step, or null. */
  nextTour: string | null;
  headingRef: React.Ref<HTMLHeadingElement>;
  onNext: () => void;
  onBack: () => void;
  onClose: () => void;
  onNextTour: () => void;
  /** 44px buttons (the phone sheet) instead of 32px. */
  large?: boolean;
}

/** While the next step is pending the buttons look and act inert (the house busy style). */
export const BUSY_INERT = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-50';

/** Escape, Left and Right, handled on the step itself. */
export function stepKeyDown(props: Pick<StepViewProps, 'onNext' | 'onBack' | 'onClose' | 'busy'>) {
  return (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      props.onClose();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      event.stopPropagation();
      if (!props.busy) props.onNext();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      event.stopPropagation();
      if (!props.busy) props.onBack();
    }
  };
}

/** The step's anatomy, shared by the desktop card and the phone sheet. */
export function StepBody(props: StepViewProps): React.ReactElement {
  const { idBase, tourTitle, n, total, copy, missing, opening, busy, nextTour, headingRef, large } = props;
  const isFirst = n <= 1;
  const isLast = n >= total;
  const guard = (action: () => void) => () => {
    if (!busy) action();
  };
  const size = cn(BUSY_INERT, large && 'h-11');
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className={large ? 'absolute right-0 top-0 size-11' : 'absolute right-2 top-2 size-8'}
        aria-label={TOUR_COPY.close}
        onClick={props.onClose}
      >
        <X aria-hidden />
      </Button>
      <p
        id={`${idBase}-progress`}
        className={cn('text-xs text-muted-foreground', large ? 'flex min-h-11 items-center pr-14' : 'pr-10')}
      >
        {progressLine(tourTitle, n, total)}
      </p>
      <h2
        id={`${idBase}-title`}
        ref={headingRef}
        tabIndex={-1}
        className={cn(
          'mt-1 rounded-sm text-sm font-semibold text-popover-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover',
          !large && 'pr-10',
        )}
      >
        {copy.title}
      </h2>
      <p id={`${idBase}-body`} className="mt-2 text-sm text-muted-foreground">
        {copy.body}
      </p>
      {missing ? <p className="mt-2 text-sm text-muted-foreground">{TOUR_COPY.missing}</p> : null}
      {opening ? (
        <p className="mt-2 text-sm text-muted-foreground" data-tour-opening="">
          {opening}
        </p>
      ) : null}
      {/* Decorative: the progress line carries the step. The others stay visible on the dark
          popover, and forced colours keep both (system colours, since backgrounds drop). */}
      <div className="mt-3 flex items-center gap-1" aria-hidden="true" data-tour-dots="">
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={cn(
              'size-1.5 rounded-full',
              i === n - 1 ? 'bg-primary forced-colors:bg-[Highlight]' : 'bg-muted-foreground/40 forced-colors:bg-[GrayText]',
            )}
          />
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        {!isFirst ? (
          <Button variant="ghost" size="sm" className={size} aria-disabled={busy || undefined} onClick={guard(props.onBack)}>
            {TOUR_COPY.back}
          </Button>
        ) : null}
        {isLast && nextTour ? (
          <Button variant="outline" size="sm" className={size} aria-disabled={busy || undefined} onClick={guard(props.onNextTour)}>
            {nextTourLabel(nextTour)}
          </Button>
        ) : null}
        <Button size="sm" className={size} aria-disabled={busy || undefined} onClick={guard(props.onNext)}>
          {isLast ? TOUR_COPY.done : TOUR_COPY.next}
        </Button>
      </div>
    </>
  );
}

export interface TourCardProps extends StepViewProps {
  /** Where the host placed the card; null while it is being measured. */
  position: { top: number; left: number } | null;
  cardRef: React.Ref<HTMLDivElement>;
}

export function TourCard({ position, cardRef, ...props }: TourCardProps): React.ReactPortal | null {
  if (typeof document === 'undefined') return null;
  return createPortal(
    // A dialog handles its own Escape and arrow keys (APG); the step takes no document key.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={cardRef}
      role="dialog"
      aria-labelledby={`${props.idBase}-title`}
      aria-describedby={`${props.idBase}-progress ${props.idBase}-body`}
      aria-busy={props.opening ? true : undefined}
      {...{ [TOUR_STEP_ATTR]: '' }}
      onKeyDown={stepKeyDown(props)}
      className="fixed z-[42] w-[min(22.5rem,calc(100vw-2rem))] rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-overlay"
      style={
        position
          ? { top: 0, left: 0, transform: `translate(${position.left}px, ${position.top}px)` }
          : { top: 0, left: 0, visibility: 'hidden' }
      }
    >
      <StepBody {...props} />
    </div>,
    document.body,
  );
}

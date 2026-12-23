/**
 * The one control that starts a guided tour (Round 21 TOUR SPEC 5.7), for every entry
 * point: a help tip footer, a menu item, a link-style button or a button. It renders
 * nothing when the viewer cannot take the tour, labels itself by the tour's state (Take the
 * tour, or Resume the tour while one is paused in this tab) and passes its own element as
 * the request's invoker, so focus returns to it when the tour ends.
 *
 * In a help tip it is wrapped in `PopoverClose`, so the tip closes before the tour starts.
 */
import { Button } from '@/ui/button';
import { DropdownMenuItem } from '@/ui/dropdown-menu';
import { PopoverClose } from '@/ui/popover';
import { useAuth } from '../auth';
import { tourEntry, type TourId } from './catalog';
import { TOUR_COPY, tourMinutesText } from './copy';
import { startTour, tourAvailable, useTourState } from './entry';

export interface TourStartProps {
  tour: TourId;
  variant: 'help-tip' | 'menu-item' | 'link' | 'button';
  /** The take label (default "Take the tour", or "Take the tour of this page" in a help tip). */
  label?: string;
  ariaLabel?: string;
  /** Called before the tour starts (a dialog that closes first). */
  onBeforeStart?: () => void;
  className?: string;
}

export function TourStart({ tour, variant, label, ariaLabel, onBeforeStart, className }: TourStartProps) {
  const { hasPermission } = useAuth();
  const state = useTourState(tour);
  const entry = tourEntry(tour);
  if (!entry || !tourAvailable(tour, hasPermission)) return null;
  const resume = state === 'in-progress';
  const takeLabel = label ?? (variant === 'help-tip' ? TOUR_COPY.takePage : TOUR_COPY.take);
  const text = resume ? TOUR_COPY.resumeTour : takeLabel;
  const start = (invoker: HTMLElement | null) => {
    onBeforeStart?.();
    void startTour(tour, { invoker, resume });
  };

  if (variant === 'menu-item') {
    return (
      <DropdownMenuItem
        aria-label={ariaLabel}
        className={className}
        data-tour-start={tour}
        onSelect={(event) => start(event.currentTarget instanceof HTMLElement ? event.currentTarget : null)}
      >
        {text}
      </DropdownMenuItem>
    );
  }

  if (variant === 'help-tip') {
    return (
      <div className={className ?? 'flex items-center justify-between gap-3'}>
        <PopoverClose asChild>
          <Button
            variant="link"
            size="sm"
            className="h-auto px-0"
            aria-label={ariaLabel}
            data-tour-start={tour}
            onClick={(event) => start(event.currentTarget)}
          >
            {text}
          </Button>
        </PopoverClose>
        <span className="text-xs text-muted-foreground">{tourMinutesText(entry.minutes)}</span>
      </div>
    );
  }

  return (
    <Button
      variant={variant === 'link' ? 'link' : 'outline'}
      size="sm"
      className={className ?? (variant === 'link' ? 'h-auto px-0' : undefined)}
      aria-label={ariaLabel}
      data-tour-start={tour}
      onClick={(event) => start(event.currentTarget)}
    >
      {text}
    </Button>
  );
}

export default TourStart;

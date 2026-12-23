/**
 * The one-time tour offer (Round 21 TOUR-D3, SPEC 5.8 item 7): a sonner toast, announced
 * politely in the toaster's live region and reachable with Alt+T (sonner's own hotkey); it
 * never takes focus. Shown at most three times to a new account, never in a browser tab
 * where What's new opened and never on Chat (the host decides, `TourHost.tsx`).
 *
 * Its handlers call module functions only, so they still work after the host unmounted:
 * Take the tour clears the stamp and starts the tour; Don't show again clears it and turns
 * the personal switch off; Not now writes nothing more (the showing already counted).
 *
 * The toaster outlives the shell, so the toast also goes by itself when the person moves to
 * Chat (its composer sits where the toast does on a phone) or signs out (the shell's main
 * region is gone); without the shell its buttons only close it.
 */
import * as React from 'react';
import { toast } from 'sonner';

import { overlaySurface } from '@/lib/ui-recipes';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import type { TourId } from './catalog';
import { TOUR_COPY } from './copy';
import { startTour } from './entry';

export const OFFER_TOAST_ID = 'tour-offer';

/** How often the toast checks that the shell is still there (a sign-out has no event). */
const SHELL_CHECK_MS = 1_000;

const inShell = (): boolean => Boolean(document.getElementById('socMain'));
/** The page the location hash names, read as the router reads it. */
const onChat = (): boolean => window.location.hash.replace(/^#\/?/, '').split(/[?&/]/)[0] === 'chat';

type PatchMisc = (patch: Record<string, unknown>) => Promise<boolean>;

export interface OfferToastProps {
  tour: TourId;
  patchMisc: PatchMisc;
  dismiss: () => void;
}

export function OfferToast({ tour, patchMisc, dismiss }: OfferToastProps): React.ReactElement {
  const dismissRef = React.useRef(dismiss);
  dismissRef.current = dismiss;
  React.useEffect(() => {
    const check = () => {
      if (!inShell() || onChat()) dismissRef.current();
    };
    window.addEventListener('hashchange', check);
    const timer = window.setInterval(check, SHELL_CHECK_MS);
    return () => {
      window.removeEventListener('hashchange', check);
      window.clearInterval(timer);
    };
  }, []);
  return (
    <div
      // The house toast: one frame with the 10px toast radius (the surface's `rounded-lg`;
      // the toaster's own box is cleared in showOfferToast); it fills the toast on a phone.
      className={cn(overlaySurface, 'w-full p-4 text-popover-foreground sm:w-[min(22rem,calc(100vw-2rem))]')}
      data-testid="tour-offer"
    >
      <h2 className="text-sm font-semibold">{TOUR_COPY.offerTitle}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{TOUR_COPY.offerBody}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          onClick={() => {
            dismiss();
            if (!inShell()) return;
            void patchMisc({ tours_offer: null });
            void startTour(tour);
          }}
        >
          {TOUR_COPY.offerTake}
        </Button>
        <Button variant="outline" size="sm" onClick={dismiss}>
          {TOUR_COPY.offerLater}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            dismiss();
            if (!inShell()) return;
            void patchMisc({ tours_offer: null, tours_auto: false });
          }}
        >
          {TOUR_COPY.offerNever}
        </Button>
      </div>
    </div>
  );
}

/** Clears the toaster's own frame for the custom offer card. */
export const OFFER_TOAST_FRAME = '!border-0 !bg-transparent !p-0 !shadow-none';

/** Show the offer toast for `tour` (once; the id keeps a second call from stacking). */
export function showOfferToast(tour: TourId, patchMisc: PatchMisc): void {
  toast.custom((id) => <OfferToast tour={tour} patchMisc={patchMisc} dismiss={() => toast.dismiss(id)} />, {
    id: OFFER_TOAST_ID,
    duration: Infinity,
    // The toaster's frame (card, border, shadow) would draw a second, square box around
    // the card; only the card draws.
    className: OFFER_TOAST_FRAME,
  });
}

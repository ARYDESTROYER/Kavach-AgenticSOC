/**
 * The entry-chunk gate for the What's new welcome (Round 16 SPEC D7, §3.1: at most 450 B).
 *
 * Mounted by `App.tsx` beside the re-authentication dialog, so only once the shell shows:
 * never over sign-in, setup, a forced password change or the wizard. It compares the
 * person's marker (`misc.whats_new_seen`) with the newest update id this build ships
 * (`__AGENTIC_SOC_WHATS_NEW_LATEST__`, a few bytes). Only when they differ, the
 * preferences were actually read (`loaded`, not merely settled) and the personal switch
 * is on does it load the lazy host, through the What's new page chunk (one chunk for the
 * page and the welcome; the route thunk is shared with the registry). A failed load
 * renders nothing and the welcome waits for the next page load; it is not retried here,
 * since a retry would cost entry bytes for a dialog nobody has to see. Everything else
 * (the short wait after the shell paints, this browser's fallback copy of the marker, the
 * wait while a record is open or another dialog is up, the notes) lives in the lazy host.
 */
import * as React from 'react';

import { usePrefs } from '../prefs';

/** The newest release-notes update id bundled with this build. */
export const WHATS_NEW_LATEST = __AGENTIC_SOC_WHATS_NEW_LATEST__;

/** The What's new chunk: the Communication page and the welcome host. */
export const loadWhatsNew = () => import('../pages/WhatsNew');

// A failed load resolves to a component that renders nothing, so nothing throws. (Not
// React.Fragment: a lazy component must be a function or a component object, and React
// cannot mount a Symbol it was handed.)
const Host = React.lazy<React.ComponentType>(() =>
  loadWhatsNew().then(
    (module) => ({ default: module.WhatsNewHost }),
    () => ({ default: () => null }),
  ),
);

/*
 * Round 21 (TOUR-D6): the guided tour request store. It lives in this entry module so that
 * part 2's folded gate (`OnboardingGate`) can subscribe to it for a few bytes; until then
 * nothing in the entry graph reads it. A request names a catalogue tour (validated by the
 * lazy host), a sequence number that grows with every request, the control that asked
 * (focus returns there) and whether to resume from the step kept in `sessionStorage`.
 */
export interface TourRequest {
  /** A catalogue id (validated by the host). */
  id: string;
  /** Increases with every request, so the same tour asked again is a new request. */
  seq: number;
  /** The control that asked, for focus return; null when none. */
  invoker: HTMLElement | null;
  /** Start at the step kept in sessionStorage for this tour. */
  resume: boolean;
}

// Written as arrow constants: the gate module is in the entry chunk, so every byte counts
// once part 2 renders it (measured in TOUR/AS-BUILT.md).
let tourRequest: TourRequest | null = null;
const tourListeners = new Set<() => void>();

/** The tour request in force, or `null`. */
export const getTourRequest = (): TourRequest | null => tourRequest;

/** Subscribe to request changes (the gate, the host and `useTourState`); returns the unsubscribe. */
export const subscribeTour = (listener: () => void): (() => void) => (
  tourListeners.add(listener), () => tourListeners.delete(listener)
);

/** Replace the request and notify every subscriber. */
export const setTourRequest = (next: TourRequest | null): void => {
  tourRequest = next;
  tourListeners.forEach((listener) => listener());
};

/** The tour host chunk (the engine and the tours); never the release notes. */
export const loadTourHost = () => import('../tours/TourHost');

export function WhatsNewGate(): React.ReactElement | null {
  const { prefs, loaded } = usePrefs();
  const misc = prefs.misc || {};
  return loaded && misc.whats_new_auto !== false && misc.whats_new_seen !== WHATS_NEW_LATEST ? (
    <React.Suspense fallback={null}>
      <Host />
    </React.Suspense>
  ) : null;
}

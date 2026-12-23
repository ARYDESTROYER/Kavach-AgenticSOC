/**
 * The onboarding hosts (Round 21 TOUR-D6): the small lazy module the entry gate
 * (`OnboardingGate` in `WhatsNewGate.tsx`) loads when What's new is due, a tour offer is
 * stamped or a tour was asked for. It renders the What's new welcome host and the guided tour
 * host, each lazy under its own Suspense boundary, so a host that suspends never hides the
 * other (a tour asked for while the welcome is mounted, or both mounting on one load).
 *
 * It also holds the guided tour request store. A request names a catalogue tour (validated by
 * the tour host), a sequence number that grows with every request, the control that asked
 * (focus returns there) and whether to resume from the step kept in `sessionStorage`. Setting
 * a request wakes the entry gate ({@link wakeTourHost}), so the hosts mount for an account
 * with nothing else pending. The store lives here, not in the entry module, so first paint
 * carries only the gate's flag; the tour host loader comes from `tours/entry.ts`, so this
 * module and the start module build as one chunk (both measured in `TOUR/AS-BUILT.md`).
 *
 * The conditions are the gate's, split per host: the What's new host when the marker differs
 * from the newest update, the preferences were read and the personal switch is on; the tour
 * host while a request is in force or an offer is stamped (the host checks the switch and the
 * rest of the offer rule itself). Nothing here reads a source, calls a model or writes.
 */
import * as React from 'react';

import { usePrefs } from '../prefs';
import { loadTourHost } from '../tours/entry';
import { loadWhatsNew, wakeTourHost, WHATS_NEW_LATEST } from './WhatsNewGate';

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

let tourRequest: TourRequest | null = null;
const tourListeners = new Set<() => void>();

/** The tour request in force, or `null`. */
export const getTourRequest = (): TourRequest | null => tourRequest;

/** Subscribe to request changes (these hosts, the tour host and `useTourState`); returns the unsubscribe. */
export const subscribeTour = (listener: () => void): (() => void) => (
  tourListeners.add(listener), () => tourListeners.delete(listener)
);

/** Replace the request, wake the entry gate for a request, and notify every subscriber. */
export const setTourRequest = (next: TourRequest | null): void => {
  tourRequest = next;
  if (next) wakeTourHost();
  tourListeners.forEach((listener) => listener());
};

// A failed load resolves to a component that renders nothing, so nothing throws.
const WhatsNewHost = React.lazy<React.ComponentType>(() =>
  loadWhatsNew().then(
    (module) => ({ default: module.WhatsNewHost }),
    () => ({ default: () => null }),
  ),
);
const TourHost = React.lazy<React.ComponentType>(() => loadTourHost().catch(() => ({ default: () => null })));

export default function OnboardingHosts(): React.ReactElement {
  const { prefs, loaded } = usePrefs();
  const request = React.useSyncExternalStore(subscribeTour, getTourRequest, getTourRequest);
  const misc = prefs.misc || {};
  return (
    <>
      <React.Suspense fallback={null}>
        {loaded && misc.whats_new_auto !== false && misc.whats_new_seen !== WHATS_NEW_LATEST ? <WhatsNewHost /> : null}
      </React.Suspense>
      <React.Suspense fallback={null}>{request || (loaded && misc.tours_offer) ? <TourHost /> : null}</React.Suspense>
    </>
  );
}

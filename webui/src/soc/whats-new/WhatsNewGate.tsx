/**
 * The entry-chunk gate for the What's new welcome and the guided tours (Round 16 SPEC D7,
 * Round 21 TOUR-D6): `OnboardingGate`.
 *
 * Mounted by `App.tsx` beside the re-authentication dialog, so only once the shell shows:
 * never over sign-in, setup, a forced password change or the wizard. It loads the small lazy
 * onboarding hosts module (`OnboardingHosts.tsx`) when one of three things holds, and
 * nothing otherwise:
 *
 * - What's new is due: the person's marker (`misc.whats_new_seen`) differs from the newest
 *   update id this build ships (`__AGENTIC_SOC_WHATS_NEW_LATEST__`, a few bytes), the
 *   preferences were actually read (`loaded`, not merely settled) and the personal switch is
 *   on;
 * - a one-time tour offer is stamped on the account (`misc.tours_offer`, TOUR-D3);
 * - a guided tour was asked for on this page load: the tour request store (in the hosts
 *   module) calls {@link wakeTourHost}, which sets this gate's flag. The flag stays set for
 *   the rest of the shell's life, so the hosts module stays mounted (it renders nothing while
 *   idle).
 *
 * The hosts module decides each host under its own Suspense boundary, so a host that
 * suspends never hides the other. A failed load renders nothing and waits for the next page
 * load; it is not retried here, since a retry would cost entry bytes for a dialog nobody has
 * to see. Everything else (the short wait after the shell paints, this browser's fallback
 * copy of the marker, the wait while a record is open or another dialog is up, the notes, the
 * tour engine) lives in the lazy chunks.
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
const Hosts = React.lazy<React.ComponentType>(() => import('./OnboardingHosts').catch(() => ({ default: () => null })));

// Set to the mounted gate's flag setter during render; a no-op until the shell shows.
let wake: (on: boolean) => void = () => {};

/** A tour was asked for: mount the onboarding hosts (and so the tour host) from now on. */
export const wakeTourHost = () => wake(true);

export function OnboardingGate(): React.ReactElement | null {
  const { prefs, loaded } = usePrefs();
  const [tour, setTour] = React.useState(false);
  wake = setTour;
  const misc = prefs.misc || {};
  return tour ||
    (loaded && (misc.tours_offer || (misc.whats_new_auto !== false && misc.whats_new_seen !== WHATS_NEW_LATEST))) ? (
    <React.Suspense fallback={null}>
      <Hosts />
    </React.Suspense>
  ) : null;
}

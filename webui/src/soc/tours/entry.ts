/**
 * Starting a tour, and what an entry point shows for it (Round 21 TOUR SPEC 5.7).
 *
 * Lazy: imported by the entry points (the Help Center panel, search, page help, Case
 * Manager, the Chat prompt library, What's new) and by the host, never by the entry chunk.
 * It reads the catalogue, the request store of the onboarding hosts module, the onboarding
 * helpers and the tour's browser storage, and it holds the host loader; never the host or
 * the definitions, so an entry point stays small. The hosts module imports the loader from
 * here, so the two (and what they share) build as one small chunk: an entry point and the
 * entry gate then name one chunk, not two, and first paint carries one name fewer.
 */
import * as React from 'react';
import { toast } from 'sonner';

import { useOptionalPrefs } from '../prefs';
import { getTourRequest, setTourRequest, subscribeTour } from '../whats-new/OnboardingHosts';
import { tourAvailable as catalogAvailable, tourEntry, type TourId } from './catalog';
import { TOUR_COPY } from './copy';
import type { HasPermission } from '../onboarding';
import { asSeenList, readProgress, readSeenMirror } from './storage';

export { tourMinutesText } from './copy';

/** True when this viewer may take tour `id`. */
export function tourAvailable(id: TourId, has: HasPermission): boolean {
  return catalogAvailable(id, has);
}

/** The tour host chunk (the engine and the tours); never the release notes. */
export const loadTourHost = () => import('./TourHost');

let lastSeq = 0;

/** A sequence number above every request made on this page load. */
export function nextTourSeq(): number {
  lastSeq = Math.max(lastSeq, getTourRequest()?.seq ?? 0) + 1;
  return lastSeq;
}

/** Ask for tour `id` (a new request replaces a running tour, TOUR-D9). */
export function requestTour(id: TourId, opts: { invoker?: HTMLElement | null; resume?: boolean } = {}): void {
  setTourRequest({ id, seq: nextTourSeq(), invoker: opts.invoker ?? null, resume: Boolean(opts.resume) });
}

/**
 * Load the host chunk, then ask for the tour. Resolves `false` (after an error toast) when
 * the chunk could not load.
 */
export async function startTour(id: TourId, opts: { invoker?: HTMLElement | null; resume?: boolean } = {}): Promise<boolean> {
  try {
    await loadTourHost();
  } catch {
    toast.error(TOUR_COPY.loadFailed, { description: TOUR_COPY.loadFailedHint });
    return false;
  }
  requestTour(id, opts);
  return true;
}

export type TourState = 'not-taken' | 'taken' | 'updated' | 'in-progress';

/** A tour's state from this tab's progress, then the account's list and this browser's. */
export function tourStateOf(id: TourId, user: string | null | undefined, accountSeen: unknown): TourState {
  const entry = tourEntry(id);
  if (!entry) return 'not-taken';
  const progress = readProgress(user);
  if (progress && progress.id === id && progress.version === entry.version) return 'in-progress';
  const seen = [...asSeenList(accountSeen), ...readSeenMirror(user)];
  if (seen.includes(`${id}.${entry.version}`)) return 'taken';
  if (seen.some((item) => item.slice(0, item.lastIndexOf('.')) === id)) return 'updated';
  return 'not-taken';
}

/**
 * The state of tour `id` for `user` (the signed-in username, from the caller's sign-in
 * context); re-read when a tour starts or ends. It reads the preferences through the optional
 * context, so an entry point rendered outside the shell shows the tour as not taken.
 */
export function useTourState(id: TourId, user: string | null | undefined): TourState {
  const prefs = useOptionalPrefs()?.prefs;
  // The request store changes when a tour starts, pauses or ends: the moments progress
  // and the finished list change.
  React.useSyncExternalStore(subscribeTour, getTourRequest, getTourRequest);
  return tourStateOf(id, user, prefs?.misc?.tours_seen);
}

/** True while tour `id` is paused or running in this browser tab for `user` (Resume). */
export function useTourInProgress(id: TourId, user: string | null | undefined): boolean {
  React.useSyncExternalStore(subscribeTour, getTourRequest, getTourRequest);
  const entry = tourEntry(id);
  const progress = readProgress(user);
  return Boolean(entry && progress && progress.id === id && progress.version === entry.version);
}

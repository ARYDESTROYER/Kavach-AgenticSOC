/**
 * The tour's browser storage (Round 21 TOUR SPEC 5.2). Every access is guarded: storage may
 * be blocked (a private window, a policy), and then the tour simply forgets.
 *
 * - `soc.tour.progress:<user>` (session): `{"id","version","step"}` of the one paused or
 *   running tour, written on every step shown and removed when the tour ends. A tab's
 *   session is the `sessionStorage` lifetime: it survives a reload and ends with the tab.
 * - `soc.tours.seen:<user>` (local): the finished tours this browser could not save to the
 *   account yet (TOUR-D4), merged into the account's list and into the next save.
 *
 * `<user>` is the signed-in username, or `default` with sign-in off.
 */
export interface TourProgress {
  id: string;
  version: number;
  step: string;
}

export const progressKey = (user?: string | null): string => `soc.tour.progress:${user || 'default'}`;
export const seenMirrorKey = (user?: string | null): string => `soc.tours.seen:${user || 'default'}`;

/** The marker grammar the backend keeps (`<tour>.<version>`). */
export const SEEN_ENTRY = /^[a-z][a-z-]{1,23}\.[1-9][0-9]{0,2}$/;

export function readProgress(user?: string | null): TourProgress | null {
  try {
    const raw = window.sessionStorage.getItem(progressKey(user));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<TourProgress> | null;
    if (!value || typeof value.id !== 'string' || typeof value.step !== 'string' || typeof value.version !== 'number') {
      return null;
    }
    return { id: value.id, version: value.version, step: value.step };
  } catch {
    return null;
  }
}

export function writeProgress(user: string | null | undefined, progress: TourProgress): void {
  try {
    window.sessionStorage.setItem(progressKey(user), JSON.stringify(progress));
  } catch {
    /* storage blocked: Resume is not offered */
  }
}

export function clearProgress(user?: string | null): void {
  try {
    window.sessionStorage.removeItem(progressKey(user));
  } catch {
    /* storage blocked */
  }
}

const seenList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && SEEN_ENTRY.test(item)) : [];

export function readSeenMirror(user?: string | null): string[] {
  try {
    const raw = window.localStorage.getItem(seenMirrorKey(user));
    return raw ? seenList(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

export function writeSeenMirror(user: string | null | undefined, list: readonly string[]): void {
  try {
    window.localStorage.setItem(seenMirrorKey(user), JSON.stringify(seenList(list)));
  } catch {
    /* storage blocked: the finished tour may read Not taken in this browser */
  }
}

export function clearSeenMirror(user?: string | null): void {
  try {
    window.localStorage.removeItem(seenMirrorKey(user));
  } catch {
    /* storage blocked */
  }
}

/** A list of finished tours, as the account and this browser hold it. */
export const asSeenList = seenList;

/**
 * PageSkeleton: the route fallback, shown while a lazily loaded page chunk downloads, and
 * the navigation's wait clock (Round 21, UIL L2 to L4, UIL-D2, UIL-D6).
 *
 * The fallback draws today's page outline at once: a title bar, a KPI strip frame on pages
 * with a strip, a section rail on Settings and one panel for the main region, chosen in CSS
 * by the page id (`theme.css`, `.route-frame`). One ring sits in the panel and, like every
 * ring, waits 200ms before it shows, so a quick page never flashes a spinner.
 *
 * The wait is one-shot. App opens it when a navigation reaches the shell
 * (`markRouteStart`); the fallback holds it while mounted; the page's first-load regions
 * join it (`RegionLoadingState`), so the fallback, the page's first ring and any hand-over
 * read as one wait with one hold and one ring phase. It closes one animation frame after
 * its last holder leaves, and a later wait (a filter change, another report) opens its own.
 */
import * as React from 'react';

import { LoadingState } from '@/design-system/loading';

import { routeLoadingLabel, type PageId } from '../nav';

interface RouteWait {
  page: PageId;
  key: unknown;
  start: number;
  holders: number;
  open: boolean;
  frame: number;
}

/** The last wait opened (the Console shows one page, so one wait at a time). */
let wait: RouteWait | undefined;

/** Close `w` one frame from now, unless a holder joins first. */
function closeSoon(w: RouteWait) {
  cancelAnimationFrame(w.frame);
  w.frame = requestAnimationFrame(() => {
    if (!w.holders) w.open = false;
  });
}

/**
 * Open the wait for `page`. Idempotent per key: a call with the same page and key as the
 * last call does nothing, so a re-render or a discarded concurrent render keeps the open
 * wait, and a new navigation (another page, or new route options) opens a new one.
 */
export function markRouteStart(page: PageId, key: unknown): void {
  if (wait && wait.page === page && wait.key === key) return;
  // A wait it replaces may still close in its frame; nothing reads it again.
  wait = { page, key, start: Date.now(), holders: 0, open: true, frame: 0 };
  closeSoon(wait);
}

/** Start (epoch ms) of the open wait when it is for `page`, else undefined. */
export function routeStartedAt(page: PageId): number | undefined {
  return wait && wait.open && wait.page === page ? wait.start : undefined;
}

/** The page of the last wait opened, open or closed: the page on screen. */
export function routePage(): PageId | undefined {
  return wait?.page;
}

/** Hold the open wait while a loader that continues it is mounted; returns the release. */
export function holdRouteWait(): () => void {
  const w = wait;
  if (!w || !w.open) return () => undefined;
  w.holders += 1;
  cancelAnimationFrame(w.frame);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    w.holders -= 1;
    if (!w.holders && w === wait) closeSoon(w);
  };
}

export interface PageSkeletonProps {
  /** The page the fallback stands for: its outline and its name. */
  page: PageId;
  /** The noun after "Loading", when it is not the page's own name ("the dashboard"). */
  noun?: string;
}

export const PageSkeleton: React.FC<PageSkeletonProps> = ({ page, noun }) => {
  React.useLayoutEffect(() => holdRouteWait(), []);
  const label = `Loading ${noun ?? routeLoadingLabel(page)}`;
  return (
    <div data-testid="route-loading-fallback" data-route-fallback={page} aria-busy="true" className="route-frame">
      <span className="route-frame__title" aria-hidden />
      <span className="route-frame__strip surface-panel" aria-hidden />
      <span className="route-frame__rail" aria-hidden />
      <LoadingState
        layout="page"
        label={label}
        startedAt={routeStartedAt(page)}
        className="route-frame__main surface-panel"
      />
    </div>
  );
};

export default PageSkeleton;

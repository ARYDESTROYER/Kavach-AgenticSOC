/**
 * RegionLoadingState and useLoadingTurn: the turns of one page's wait (Round 21, UIL L1,
 * L3, UIL-D6, UIL-D7, UIL-D24). Lazy callers only: this module never reaches the entry.
 *
 * A page that still waits after its chunk arrived draws its header and frames, and its
 * first-load regions take turns with one ring. Each region joins its page's wait: the
 * navigation's wait while it is open (so the route fallback, the page's first ring and any
 * hand-over read as one wait), else a new one it opens. Among the regions still waiting,
 * the first `primary` one in reading order, else the first in reading order, holds the
 * ring; the others are static frames hidden from assistive technology. When the ring's
 * region lands, the next waiting region takes the ring on the same clock, so it draws at
 * once and in phase. The wait closes one frame after its last region lands.
 *
 * A region of a page that is not on screen (a component shown inside another page) never
 * opens or replaces a wait: it waits on its own, with its own ring and its own clock.
 */
import * as React from 'react';

import {
  LoadingState,
  type LoadingPresence,
  type LoadingStateProps,
} from '@/design-system/loading';

import type { PageId } from '../nav';
import { holdRouteWait, openRouteWait, routePage, routeStartedAt } from './PageSkeleton';

export interface LoadingTurn {
  /** 'ring' for the region that holds the ring, else 'frame'. */
  presence: LoadingPresence;
  /** Start of the wait this region shares (epoch ms), for LoadingState `startedAt`. */
  startedAt: number | undefined;
  /** True when the region joined a wait it did not open (it continues an earlier loader). */
  continued: boolean;
  /** Attach to the region's loader root: its place in reading order. */
  ref: React.RefCallback<HTMLElement>;
}

interface Member {
  id: number;
  /** The wait this member shares: `${page}|${start}`, or null for a region waiting on its own. */
  wait: string | null;
  start: number | undefined;
  primary: boolean;
  continued: boolean;
  el: HTMLElement | null;
  seq: number;
}

const members = new Map<number, Member>();
const listeners = new Set<() => void>();
let nextId = 1;
let nextSeq = 1;

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Reading order: primary first, then document position, then registration order. */
function before(a: Member, b: Member): number {
  if (a.primary !== b.primary) return a.primary ? -1 : 1;
  if (a.el && b.el && a.el !== b.el) {
    const position = a.el.compareDocumentPosition(b.el);
    if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
  }
  return a.seq - b.seq;
}

/** The member holding the ring in `wait`, by reading order. */
function ringHolder(wait: string): number | undefined {
  let best: Member | undefined;
  for (const member of members.values()) {
    if (member.wait !== wait) continue;
    if (!best || before(member, best) < 0) best = member;
  }
  return best?.id;
}

/** One primitive per member, so `useSyncExternalStore` compares snapshots by value. */
function snapshotOf(id: number): string {
  const member = members.get(id);
  if (!member) return '';
  const presence = member.wait === null || ringHolder(member.wait) === id ? 'ring' : 'frame';
  return `${presence}|${member.start ?? ''}|${member.continued ? 1 : 0}`;
}

/**
 * A region of `page` waiting for its first load while `waiting` is true. Its first painted
 * frame already has its final presence and start: it joins during render, and the reading
 * order is settled in a layout effect, before the browser paints.
 */
export function useLoadingTurn(page: PageId, waiting: boolean, options?: { primary?: boolean }): LoadingTurn {
  const primary = Boolean(options?.primary);
  const [id] = React.useState(() => nextId++);
  const elRef = React.useRef<HTMLElement | null>(null);

  // During render: the wait this region would join, read without changing anything.
  const joinable = waiting ? routeStartedAt(page) : undefined;

  // Listen in the layout phase, before the registration below: a sibling that registers in
  // the same commit re-renders this region synchronously, before the browser paints. The
  // store subscription alone arrives in a passive effect, a task later, so every region of
  // one commit would paint its first frame as the ring.
  const [, bump] = React.useReducer((n: number) => n + 1, 0);
  React.useLayoutEffect(() => {
    listeners.add(bump);
    return () => {
      listeners.delete(bump);
    };
  }, []);

  React.useLayoutEffect(() => {
    if (!waiting) return undefined;
    let start = routeStartedAt(page);
    let continued = start !== undefined;
    if (start === undefined && page === routePage()) {
      // No wait is open for the page on screen: this region opens one.
      openRouteWait(page);
      start = routeStartedAt(page);
      continued = false;
    }
    const shared = start !== undefined;
    const release = shared ? holdRouteWait() : undefined;
    members.set(id, {
      id,
      wait: shared ? `${page}|${start}` : null,
      start: shared ? start : undefined,
      primary,
      continued,
      el: elRef.current,
      seq: nextSeq++,
    });
    emit();
    return () => {
      members.delete(id);
      release?.();
      emit();
    };
  }, [id, page, waiting, primary]);

  const snapshot = React.useSyncExternalStore(
    subscribe,
    () => snapshotOf(id),
    () => '',
  );

  const ref = React.useCallback<React.RefCallback<HTMLElement>>(
    (el) => {
      elRef.current = el;
      const member = members.get(id);
      if (member && member.el !== el) {
        member.el = el;
        emit();
      }
    },
    [id],
  );

  if (!waiting) return { presence: 'ring', startedAt: undefined, continued: false, ref };
  if (!snapshot) {
    // Not registered yet (the first render): a region that would join an open wait reads
    // its start now; the reading order arrives with the layout effect, before paint.
    return { presence: 'ring', startedAt: joinable, continued: joinable !== undefined, ref };
  }
  const [presence, start, continued] = snapshot.split('|');
  return {
    presence: presence as LoadingPresence,
    startedAt: start ? Number(start) : undefined,
    continued: continued === '1',
    ref,
  };
}

/** A first-load region names its wait and carries no description line (UIL L5, UIL-D8). */
export interface RegionLoadingStateProps extends Omit<LoadingStateProps, 'presence' | 'startedAt' | 'description'> {
  /** The page whose wait the region joins. */
  page: PageId;
  /** The page's primary region (its main table, the conversation, the Logs results). */
  primary?: boolean;
}

function mergeRefs<T>(...refs: Array<React.Ref<T> | undefined>): React.RefCallback<T> {
  return (value) => {
    for (const r of refs) {
      if (typeof r === 'function') r(value);
      else if (r) (r as React.MutableRefObject<T | null>).current = value;
    }
  };
}

/**
 * A LoadingState that joins its page's wait while mounted. Render it only while the region
 * waits: its mount and unmount are the region's start and landing.
 */
export const RegionLoadingState = React.forwardRef<HTMLDivElement, RegionLoadingStateProps>(
  ({ page, primary, ...props }, forwarded) => {
    const turn = useLoadingTurn(page, true, { primary });
    const { ref: turnRef } = turn;
    const ref = React.useMemo(
      () => mergeRefs<HTMLDivElement>(turnRef as React.RefCallback<HTMLDivElement>, forwarded),
      [turnRef, forwarded],
    );
    return <LoadingState {...props} ref={ref} presence={turn.presence} startedAt={turn.startedAt} />;
  },
);
RegionLoadingState.displayName = 'RegionLoadingState';

export default RegionLoadingState;

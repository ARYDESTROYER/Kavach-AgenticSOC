/**
 * The navigation's counts beside a page name (Round 19 UIX SPEC 5.1): Approvals only
 * (Case Manager carries the AI count from `investigations/count.ts`; the Review count
 * lives in the Case Manager's scope control and the Inbox count on the bell). This CORE
 * is on the first-paint graph, so it holds only the numbers and their subscription and
 * imports React only. The poller (`poll.ts`, a lazy chunk) writes them; the hook loads it
 * after first paint for a viewer who may read proposals. A chunk that fails to load costs
 * only the count, never the navigation.
 */
import * as React from 'react';

export type NavCountItem = 'approvals';

let counts: Record<NavCountItem, number | null> = { approvals: null };
const listeners = new Set<() => void>();
let refresher: (() => void) | null = null;

const emit = () => {
  for (const listener of [...listeners]) listener();
};

/** The poller's one write. */
export function setNavCounts(next: Partial<Record<NavCountItem, number | null>>): void {
  const merged = { ...counts, ...next };
  if (merged.approvals === counts.approvals) return;
  counts = merged;
  emit();
}

/** Forget every count (a refused read, or the poller stopping). */
export function clearNavCounts(): void {
  setNavCounts({ approvals: null });
}

/** The poller registers how to read again now; `null` when it stops. */
export function setNavCountsRefresher(next: (() => void) | null): void {
  refresher = next;
}

/** Read the counts again now (after a decision on the Approvals page). */
export function requestNavCountsRefresh(): void {
  refresher?.();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * One count for the navigation: `null` until the first read lands, and always `null`
 * (no poller, no read) unless `enabled`. While enabled it holds the poller.
 */
export function useNavCount(item: NavCountItem, enabled: boolean): number | null {
  React.useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    let release: (() => void) | undefined;
    import('./poll').then(
      (poll) => {
        if (alive) release = poll.holdNavCounts();
      },
      () => undefined,
    );
    return () => {
      alive = false;
      release?.();
    };
  }, [enabled]);
  const n = React.useSyncExternalStore(subscribe, () => counts[item], () => null);
  return enabled ? n : null;
}

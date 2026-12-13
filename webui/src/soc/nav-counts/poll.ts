/**
 * The navigation count poller (Round 19 UIX SPEC 5.1), a lazy chunk `count.ts` loads
 * after first paint while a navigation that shows a count is mounted.
 *
 * `GET /api/nav/counts` now, then every 60 seconds while the page is visible, at once on
 * becoming visible again, and on `requestNavCountsRefresh()`. A network or server failure
 * keeps the last value; a 401 or 403 clears the count and stops reading until the next
 * hold (the next enable).
 */
import { fetchNavCounts } from '@/lib/api-nav';

import { clearNavCounts, setNavCounts, setNavCountsRefresher } from './count';

export const NAV_COUNTS_POLL_MS = 60_000;

let holders = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let refused = false;
let inflight: Promise<void> | null = null;

function visible(): boolean {
  return typeof document === 'undefined' || document.visibilityState === 'visible';
}

async function read(): Promise<void> {
  if (refused || holders === 0) return;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const body = await fetchNavCounts();
      if (!refused && holders > 0) setNavCounts({ approvals: Math.max(0, Number(body.approvals) || 0) });
    } catch (error) {
      // An `ApiError` carries the HTTP status; read it by shape so a failed module load
      // (or a test double of the API) is just another failure that keeps the last value.
      const status = (error as { status?: unknown } | null)?.status;
      if (status === 401 || status === 403) {
        refused = true;
        clearNavCounts();
        stopTimer();
      }
      // Any other failure keeps the last value.
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

const tick = () => {
  if (visible()) void read();
};

const onVisibility = () => {
  if (visible()) void read();
};

function stopTimer(): void {
  if (timer !== null) clearInterval(timer);
  timer = null;
}

function start(): void {
  refused = false;
  setNavCountsRefresher(() => void read());
  // On `window`: the document's `visibilitychange` bubbles there (HTML), and the
  // navigation's own page listeners stay the only ones on `document`.
  if (typeof window !== 'undefined') window.addEventListener('visibilitychange', onVisibility);
  timer = setInterval(tick, NAV_COUNTS_POLL_MS);
  void read();
}

function stop(): void {
  stopTimer();
  setNavCountsRefresher(null);
  if (typeof window !== 'undefined') window.removeEventListener('visibilitychange', onVisibility);
}

/** Hold the poller while a navigation shows a count; the returned function releases it. */
export function holdNavCounts(): () => void {
  holders += 1;
  if (holders === 1) start();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders -= 1;
    if (holders === 0) stop();
  };
}

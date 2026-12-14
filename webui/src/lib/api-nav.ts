/**
 * The navigation's counts (Round 19 UIX SPEC 4.1 and 5.1). The navigation count poller
 * (`soc/nav-counts/poll.ts`, a lazy chunk) reads it after first paint; nothing else does.
 */
import { request } from './api';
import type { NavCounts } from './types';

/**
 * `GET /api/nav/counts` (`proposals:read`): the proposals waiting for a decision
 * (pending or applying). A read: it never writes and is not audited.
 */
export function fetchNavCounts(signal?: AbortSignal): Promise<NavCounts> {
  return request<NavCounts>('GET', 'nav/counts', { signal });
}

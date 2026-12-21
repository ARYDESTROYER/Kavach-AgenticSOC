/**
 * Round 20 (HEALTH SPEC 4.3 and 4.5): the Health page's client. Lazy only: imported by the
 * Health section (`soc/health/**`), never by an entry module.
 *
 * Both routes need `settings:read` and answer `Cache-Control: no-store`. The reading is
 * shared for 5 s per server (a read inside that window gets the same reading) and filtered
 * for the viewer: a figure the viewer's grants do not cover is `null` and named in
 * `restricted`. `503 {"detail": {"code": "health_unavailable"}}` means the reading itself
 * could not be assembled; a failed sub-read is never an error, it is an entry in
 * `summary.unknowns`. Every name, reason, error and zone is untrusted text (#9).
 */
import { request } from './api';
import type { HealthHistoryWindow, HealthSupportSummary, RuntimeHealth } from './types-health';

/** The server's shared reading lifetime; polling faster reads the same reading. */
export const HEALTH_SNAPSHOT_TTL_MS = 5_000;
/** The page's polling interval while visible (HEALTH SPEC 6.3). */
export const HEALTH_POLL_MS = 15_000;
/** The `detail.code` of a `503` from either route. */
export const HEALTH_UNAVAILABLE = 'health_unavailable';

/**
 * `GET /api/health/runtime` (`settings:read`): the reading for this viewer, with the
 * trend window asked for (`hour`, the default: 360 points of 10 s; `day`: 288 points of
 * 5 minutes; `none`: no trends).
 */
export function getRuntimeHealth(
  history: HealthHistoryWindow = 'hour',
  signal?: AbortSignal,
): Promise<RuntimeHealth> {
  return request<RuntimeHealth>('GET', 'health/runtime', { query: { history }, signal });
}

/**
 * `GET /api/health/runtime/support` (`settings:read`): the Copy diagnostics summary for
 * this viewer (ids, enums, counts, durations, versions and timestamps only; withholds
 * what the page withholds). The server records one coalesced `health.support_copied`
 * audit row per viewer every ten minutes before it answers.
 */
export function getHealthSupport(signal?: AbortSignal): Promise<HealthSupportSummary> {
  return request<HealthSupportSummary>('GET', 'health/runtime/support', { signal });
}

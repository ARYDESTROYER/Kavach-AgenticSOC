/**
 * Round 20 (LOGS SPEC 4.7): the investigator log access client. Lazy only: the case
 * detail's AI investigation tab and the Settings Advanced section import it, never an
 * entry module.
 *
 * * `GET /api/cases/{case_id}/investigation-reads?run_id=` (`cases:read`): what one
 *   investigation run read (the newest run by default). Queries, Logs links and event
 *   references are present only for a viewer holding `sources:read`.
 * * `GET /api/investigator-logs/comparison` (`settings:read` and `cases:read`): the
 *   comparison of reading all sources with the original access, as a runbook trial view.
 * * `POST /api/investigator-logs/comparison/start` and `/stop` (`settings:manage`): audited
 *   before the change; refusals answer `{detail: {code, message}}` (409, 503) or a 422 that
 *   names the field.
 *
 * Every value a read carries (an entity value, a query, a model-written widen note) is
 * untrusted text: render it as a text node or inside `InlineCode` only (#9).
 */
import { ApiError, request } from './api';
import type {
  InvestigationReadsView,
  InvestigatorLogsComparison,
  InvestigatorLogsComparisonStartBody,
  InvestigatorLogsComparisonStopBody,
} from './types';

/** `GET /api/cases/{case_id}/investigation-reads`: one run's reads (the newest by default). */
export function getInvestigationReads(
  caseId: string,
  runId?: string | null,
  signal?: AbortSignal,
): Promise<InvestigationReadsView> {
  return request<InvestigationReadsView>('GET', `cases/${encodeURIComponent(caseId)}/investigation-reads`, {
    query: runId ? { run_id: runId } : undefined,
    signal,
  });
}

/** `GET /api/investigator-logs/comparison`. */
export function getInvestigatorLogsComparison(signal?: AbortSignal): Promise<InvestigatorLogsComparison> {
  return request<InvestigatorLogsComparison>('GET', 'investigator-logs/comparison', { signal });
}

/** `POST /api/investigator-logs/comparison/start`. */
export function startInvestigatorLogsComparison(body: InvestigatorLogsComparisonStartBody): Promise<InvestigatorLogsComparison> {
  return request<InvestigatorLogsComparison>('POST', 'investigator-logs/comparison/start', { body });
}

/** `POST /api/investigator-logs/comparison/stop`. */
export function stopInvestigatorLogsComparison(body: InvestigatorLogsComparisonStopBody): Promise<InvestigatorLogsComparison> {
  return request<InvestigatorLogsComparison>('POST', 'investigator-logs/comparison/stop', { body });
}

/** The refusal codes routes 2 to 4 answer (`detail.code`). */
export type InvestigatorLogsRefusal =
  | 'investigator_logs_demo_readonly'
  | 'investigator_logs_scope_unsupported'
  | 'investigator_logs_trials_off'
  | 'investigator_logs_mode_is_v2'
  | 'investigator_logs_comparison_running'
  | 'investigator_logs_comparison_not_running'
  | 'investigator_logs_comparison_unavailable';

/** The `detail.code` of a refusal, or null. */
export function refusalCode(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const body = error.body as { detail?: unknown } | undefined;
  const detail = body?.detail;
  if (detail && typeof detail === 'object' && !Array.isArray(detail) && 'code' in detail) {
    const code = (detail as { code?: unknown }).code;
    return typeof code === 'string' ? code : null;
  }
  return null;
}

/**
 * The fields a 422 names, with their messages (`{"target_pairs": "Input should be greater
 * than or equal to 30"}`), so a dialog shows each at its field. Empty for another error.
 */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || error.status !== 422) return {};
  const detail = (error.body as { detail?: unknown } | undefined)?.detail;
  const out: Record<string, string> = {};
  if (!Array.isArray(detail)) return out;
  for (const item of detail) {
    if (!item || typeof item !== 'object') continue;
    const loc = (item as { loc?: unknown }).loc;
    const msg = (item as { msg?: unknown }).msg;
    if (!Array.isArray(loc) || typeof msg !== 'string') continue;
    const field = loc.filter((part) => typeof part === 'string' && part !== 'body').join('.');
    if (field && !out[field]) out[field] = msg;
  }
  return out;
}

/**
 * Round 20 (HUNT SPEC 4.5): the daily event review's client. Lazy-only: imported by the Hunts
 * page (`soc/hunts/**`), never by an entry module. Every call goes through the shared request
 * helper, which keeps the 401, the step-up prompt (`reauth_required`, Turn on) and the error
 * contract of every other call. Every value a call returns that was read from a log (an
 * entity, a query text, a row) is untrusted data: render it as plain text (#9).
 */
import { request, requestResponse } from './api';
import type {
  HuntActiveRunView,
  HuntGrade,
  HuntInvestigateStarted,
  HuntLeadRow,
  HuntLeadState,
  HuntLeadsPage,
  HuntLibraryEntry,
  HuntMetrics,
  HuntMethodFamily,
  HuntPlanPreview,
  HuntPromoted,
  HuntReport,
  HuntReportRows,
  HuntReportsPage,
  HuntRunStarted,
  HuntScheduleState,
  HuntSuppression,
  HuntSuppressionsPage,
  HuntingConfig,
} from './types-hunts';

/** A partial plan as `PUT /schedule` and `POST /plan/preview` take it (sections merge). */
export type HuntPlanPatch = Partial<Omit<HuntingConfig, 'plan_revision'>>;

/** `GET /api/hunts/schedule`: the schedule, the plan, its expected reads and readiness. */
export function getHuntSchedule(signal?: AbortSignal): Promise<HuntScheduleState> {
  return request<HuntScheduleState>('GET', 'hunts/schedule', { signal });
}

/** `PUT /api/hunts/schedule`: save a partial plan against the revision it was read at. */
export function saveHuntPlan(plan: HuntPlanPatch, expectedPlanRevision: number): Promise<HuntScheduleState> {
  return request<HuntScheduleState>('PUT', 'hunts/schedule', {
    body: { plan, expected_plan_revision: expectedPlanRevision },
  });
}

/** `POST /api/hunts/plan/preview`: the reads a draft plan would make (reads no source). */
export function previewHuntPlan(plan: HuntPlanPatch, signal?: AbortSignal): Promise<HuntPlanPreview> {
  return request<HuntPlanPreview>('POST', 'hunts/plan/preview', { body: { plan }, signal });
}

/** `POST /api/hunts/schedule/enable` (a fresh sign-in; the request helper asks for it). */
export function enableHuntSchedule(expectedStateRevision: number, expectedPlanRevision: number): Promise<HuntScheduleState> {
  return request<HuntScheduleState>('POST', 'hunts/schedule/enable', {
    body: { expected_state_revision: expectedStateRevision, expected_plan_revision: expectedPlanRevision },
    reauthPurpose: 'Turn on the daily event review',
  });
}

/** `POST /api/hunts/schedule/disable`. */
export function disableHuntSchedule(expectedStateRevision: number): Promise<HuntScheduleState> {
  return request<HuntScheduleState>('POST', 'hunts/schedule/disable', {
    body: { expected_state_revision: expectedStateRevision },
  });
}

/** `POST /api/hunts/runs`: a manual run over the last 24 hours (answers at once, 202). */
export function runHuntNow(): Promise<HuntRunStarted> {
  return request<HuntRunStarted>('POST', 'hunts/runs', { body: {} });
}

/** `GET /api/hunts/runs/active`. */
export function getActiveHuntRun(signal?: AbortSignal): Promise<HuntActiveRunView> {
  return request<HuntActiveRunView>('GET', 'hunts/runs/active', { signal });
}

/** `GET /api/hunts/reports`: the index, newest reviewed date first. */
export function listHuntReports(
  opts: { kind?: 'scheduled' | 'manual'; limit?: number; before?: string | null } = {},
  signal?: AbortSignal,
): Promise<HuntReportsPage> {
  const query: Record<string, string | number> = { limit: opts.limit ?? 100 };
  if (opts.kind) query.kind = opts.kind;
  if (opts.before) query.before = opts.before;
  return request<HuntReportsPage>('GET', 'hunts/reports', { query, signal });
}

/** `GET /api/hunts/reports/{run_id}`: one report (writes the viewer's coalesced view row). */
export function getHuntReport(runId: string, signal?: AbortSignal): Promise<HuntReport> {
  return request<HuntReport>('GET', `hunts/reports/${encodeURIComponent(runId)}`, { signal });
}

/**
 * `GET /api/hunts/reports/{run_id}/rows`: a lead's events re-read (`lead` is the lead KEY,
 * 16 hex, never the lead id) or the random review's candidates. Needs `sources:read`.
 */
export function getHuntReportRows(
  runId: string,
  opts: { leadKey?: string; candidates?: boolean; limit?: number; offset?: number },
  signal?: AbortSignal,
): Promise<HuntReportRows> {
  const query: Record<string, string | number> = { limit: opts.limit ?? 20 };
  if (opts.leadKey) query.lead = opts.leadKey;
  if (opts.candidates) query.candidates = 1;
  if (opts.offset) query.offset = opts.offset;
  return request<HuntReportRows>('GET', `hunts/reports/${encodeURIComponent(runId)}/rows`, { query, signal });
}

/** `GET /api/hunts/reports/{run_id}/download`: the report as a file, with its server name. */
export async function downloadHuntReport(runId: string, format: 'csv' | 'ndjson'): Promise<{ blob: Blob; filename: string }> {
  const res = await requestResponse('GET', `hunts/reports/${encodeURIComponent(runId)}/download`, { query: { format } });
  const disposition = res.headers.get('content-disposition') ?? '';
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = match?.[1] && /^[\w.-]{1,160}$/.test(match[1]) ? match[1] : `daily-event-review-${runId}.${format}`;
  return { blob: await res.blob(), filename };
}

/** `GET /api/hunts/leads`: the lead day documents, newest date first, by score within a date. */
export function listHuntLeads(
  opts: { state?: HuntLeadState; from?: string; to?: string; limit?: number; cursor?: string | null } = {},
  signal?: AbortSignal,
): Promise<HuntLeadsPage> {
  const query: Record<string, string | number> = { limit: opts.limit ?? 200 };
  if (opts.state) query.state = opts.state;
  if (opts.from) query.from = opts.from;
  if (opts.to) query.to = opts.to;
  if (opts.cursor) query.cursor = opts.cursor;
  return request<HuntLeadsPage>('GET', 'hunts/leads', { query, signal });
}

/** `POST /api/hunts/leads/{lead_id}/grade`. */
export function gradeHuntLead(leadId: string, grade: HuntGrade): Promise<HuntLeadRow> {
  return request<HuntLeadRow>('POST', `hunts/leads/${encodeURIComponent(leadId)}/grade`, { body: { grade } });
}

/** `POST /api/hunts/leads/{lead_id}/promote`: a case held for a person (yourself by default). */
export function promoteHuntLead(leadId: string, assignee?: string | null): Promise<HuntPromoted> {
  return request<HuntPromoted>('POST', `hunts/leads/${encodeURIComponent(leadId)}/promote`, {
    body: assignee ? { assignee } : {},
  });
}

/** `POST /api/hunts/leads/{lead_id}/investigate`: answers at once (202); follow the AI run on the case. */
export function investigateHuntLead(leadId: string, assignee?: string | null): Promise<HuntInvestigateStarted> {
  return request<HuntInvestigateStarted>('POST', `hunts/leads/${encodeURIComponent(leadId)}/investigate`, {
    body: assignee ? { assignee } : {},
  });
}

/** `GET /api/hunts/suppressions`. */
export function listHuntSuppressions(signal?: AbortSignal): Promise<HuntSuppressionsPage> {
  return request<HuntSuppressionsPage>('GET', 'hunts/suppressions', { signal });
}

/** `POST /api/hunts/suppressions`: Mark benign for one method family of a lead. */
export function addHuntSuppression(body: {
  lead_id: string;
  method: HuntMethodFamily;
  days?: number;
  reason?: string;
}): Promise<HuntSuppression> {
  return request<HuntSuppression>('POST', 'hunts/suppressions', { body });
}

/** `DELETE /api/hunts/suppressions/{id}`. */
export function removeHuntSuppression(id: string): Promise<{ removed: boolean }> {
  return request<{ removed: boolean }>('DELETE', `hunts/suppressions/${encodeURIComponent(id)}`);
}

/** `GET /api/hunts/metrics`: 90 days. */
export function getHuntMetrics(signal?: AbortSignal): Promise<HuntMetrics> {
  return request<HuntMetrics>('GET', 'hunts/metrics', { signal });
}

/** `GET /api/hunts/library`: the six hunts (readiness and ES|QL only with `sources:read`). */
export function getHuntLibrary(signal?: AbortSignal): Promise<{ items: HuntLibraryEntry[] }> {
  return request<{ items: HuntLibraryEntry[] }>('GET', 'hunts/library', { signal });
}

/** The `{detail: {code}}` of a refused or failed call, when it has one. */
export function huntErrorCode(error: unknown): string | null {
  const body = (error as { body?: unknown } | null)?.body as { detail?: unknown } | undefined;
  const detail = body?.detail as { code?: unknown } | undefined;
  return typeof detail?.code === 'string' ? detail.code : null;
}

/** The server's plain message of a refused or failed call, when it has one. */
export function huntErrorMessage(error: unknown): string | null {
  const body = (error as { body?: unknown } | null)?.body as { detail?: unknown } | undefined;
  const detail = body?.detail as { message?: unknown } | string | undefined;
  if (typeof detail === 'string') return detail;
  return typeof detail?.message === 'string' ? detail.message : null;
}

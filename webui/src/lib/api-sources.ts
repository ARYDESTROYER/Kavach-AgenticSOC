/**
 * Round 19 SRC (sources SPEC 4.7, 5): the calls of the source page, the Test panel and
 * the Add flow. A lazy data layer, like `api-logs.ts`: the eager `api` object gains no
 * methods, so nothing here reaches the entry chunk. Every string the server returns is
 * plain text (#9); a refusal's `detail` is read only for its code, message, findings and
 * remediation, which are fixed server sentences.
 */
import { ApiError, request } from './api';
import type { SourceInstance, SourceUpsert } from './types';
import type {
  ReceiverParseRequest,
  ReceiverParseResult,
  SourceInsights,
  SourceKeyCheck,
  SourceTestGroupResult,
  SourceTestReport,
  SourceTestRequest,
} from './types-sources';

const seg = (id: string) => encodeURIComponent(id);

/** One check group of a test run (D10: one request per group, in order). */
export function runSourceTestGroup(body: SourceTestRequest, signal?: AbortSignal): Promise<SourceTestGroupResult> {
  return request<SourceTestGroupResult>('POST', 'sources/test', { body, signal });
}

/** The last stored test of a saved source, or `null` when it has not been tested (404). */
export async function getSourceTestReport(sourceId: string, signal?: AbortSignal): Promise<SourceTestReport | null> {
  try {
    return await request<SourceTestReport>('GET', `sources/${seg(sourceId)}/test`, { signal });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** The source page's insights: volume, polls, cases, feeds, the last test. */
export function getSourceInsights(sourceId: string, signal?: AbortSignal): Promise<SourceInsights> {
  return request<SourceInsights>('GET', `sources/${seg(sourceId)}/insights`, { signal });
}

/** Parse a pasted payload the way a push receiver would; nothing is ingested or stored. */
export function parsePreview(body: ReceiverParseRequest, signal?: AbortSignal): Promise<ReceiverParseResult> {
  return request<ReceiverParseResult>('POST', 'sources/parse-preview', { body, signal });
}

/** The atomic save (sources SPEC 4.6): the source and its secrets in one audited write. */
export interface SourceSaveRequest extends SourceUpsert {
  /** Write-only secret values (`null` clears one); never echoed back. */
  secrets?: Record<string, string | null>;
  /** The `updated_at` the editor opened; a newer stored source answers 409 `source_changed`. */
  expected_updated_at?: string | null;
}

export interface SourceSaveResponse {
  ok: boolean;
  sources: SourceInstance[];
  /** The key check this save ran, or `null` when the connection did not change. */
  key_check?: SourceKeyCheck | null;
}

export function saveSourceAtomic(body: SourceSaveRequest): Promise<SourceSaveResponse> {
  return request<SourceSaveResponse>('POST', 'sources', { body });
}

/** The fields of a coded refusal (`detail: {code, message, ...}`), when there is one. */
export interface SourceRefusal {
  status: number;
  code: string;
  message: string;
  findings: string[];
  remediation: string | null;
  updatedAt: string | null;
}

/** Read a coded source refusal from a thrown error; `null` for anything else. */
export function sourceRefusal(error: unknown): SourceRefusal | null {
  if (!(error instanceof ApiError)) return null;
  const body = error.body as { detail?: unknown } | undefined;
  const detail = body && typeof body === 'object' ? (body as { detail?: unknown }).detail : undefined;
  if (!detail || typeof detail !== 'object') return null;
  const d = detail as Record<string, unknown>;
  if (typeof d.code !== 'string') return null;
  return {
    status: error.status,
    code: d.code,
    message: typeof d.message === 'string' ? d.message : error.message,
    findings: Array.isArray(d.findings) ? d.findings.filter((f): f is string => typeof f === 'string') : [],
    remediation: typeof d.remediation === 'string' ? d.remediation : null,
    updatedAt: typeof d.updated_at === 'string' ? d.updated_at : null,
  };
}

/** `GET /api/events-routing` (EVR): the routing mode and the sources whose feeds declare no role. */
export interface EventsRoutingInfo {
  mode: 'signal' | 'volume' | string;
  undeclared: { source_id: string; name?: string | null; implicit?: boolean }[];
}

/**
 * The events routing reading, or `null` when the route is not there (before EVR merges),
 * the viewer may not read it, or it fails: the badge and the mode-aware help are extras.
 */
export async function getEventsRouting(signal?: AbortSignal): Promise<EventsRoutingInfo | null> {
  try {
    const body = await request<Partial<EventsRoutingInfo>>('GET', 'events-routing', { signal });
    if (!body || typeof body !== 'object') return null;
    return {
      mode: typeof body.mode === 'string' ? body.mode : 'signal',
      undeclared: Array.isArray(body.undeclared) ? body.undeclared.filter((u) => u && typeof u.source_id === 'string') : [],
    };
  } catch {
    return null;
  }
}

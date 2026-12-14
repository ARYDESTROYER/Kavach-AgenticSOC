/**
 * Round 19 (EVT SPEC 4.5): the Logs explorer client. Lazy only: imported by the explorer,
 * the event sheet, a source's Events tab and case Evidence, never by an entry module.
 *
 * Seven routes under `/api/logs/explore` (`sources:read`): parse, search, histogram,
 * fields, catalog, values and context. Every read carries a `lane` and an `AbortSignal`:
 * the explorer aborts every lane of an older run when a refinement starts, and the server
 * cancels a call when the same viewer sends a newer one on the same route and lane
 * (`409 logs_superseded`). Each lane ends with this page's own id (`rows-k3j9x2`), so a
 * second tab, or a second person while sign-in is off, never replaces this page's read.
 * A 409 this page's own signal caused is dropped silently by the callers through
 * {@link isDroppedLogsError}; a 409 that arrives while the signal is still live (an aborted
 * call that reached the server after its replacement) is retried, twice at most, then shown,
 * so a lane is never left loading with nothing in flight. Past the in-flight bound the
 * server answers `429 logs_busy` with `Retry-After: 2`; each call retries once after that
 * wait, then shows the server's sentence. Every row, value and sentence is untrusted (#9):
 * text nodes only.
 */
import { ApiError, request } from './api';
import type {
  LogContextQuery,
  LogContextResult,
  LogExploreRequest,
  LogExploreResult,
  LogFieldCatalog,
  LogFieldsRequest,
  LogFieldsResult,
  LogHistogramRequest,
  LogHistogramResult,
  LogQueryParse,
  LogValuesRequest,
  LogValuesResult,
} from './types-logs';

/** The server's fixed `Retry-After` for `429 logs_busy` (`log_explore.RETRY_AFTER_S`). */
export const LOGS_RETRY_AFTER_MS = 2_000;
/** Rows per page (`EXPLORE_PAGE_MAX`) and the most a search pages to (`EXPLORE_ROWS_MAX`). */
export const LOGS_PAGE_SIZE = 200;
export const LOGS_ROWS_MAX = 2_000;
/** The longest window one read takes (`EXPLORE_WINDOW_MAX_DAYS`). */
export const LOGS_WINDOW_MAX_DAYS = 90;

const BASE = 'logs/explore';

/** The coded detail of an explorer error (`{code, message, ...}`), or null. */
export function logsErrorDetail(error: unknown): { code: string; message: string; [key: string]: unknown } | null {
  if (!(error instanceof ApiError)) return null;
  const body = error.body as { detail?: unknown } | undefined;
  const detail = body && typeof body === 'object' ? body.detail : undefined;
  if (!detail || typeof detail !== 'object') return null;
  const d = detail as Record<string, unknown>;
  if (typeof d.code !== 'string') return null;
  return { ...d, code: d.code, message: typeof d.message === 'string' ? d.message : error.message };
}

/** The error code of an explorer error (`logs_busy`, `logs_cursor_invalid`), or null. */
export function logsErrorCode(error: unknown): string | null {
  return logsErrorDetail(error)?.code ?? null;
}

/** A `409 logs_superseded`: a newer call on the same lane replaced this one. */
export function isSupersededLogsError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && logsErrorCode(error) === 'logs_superseded';
}

/**
 * An aborted call, or a call this page replaced itself: the caller drops it without a word.
 * With a `signal`, a 409 is dropped only when that signal aborted (the page moved on); a 409
 * that reached a live signal survived its retries and is shown, never swallowed.
 */
export function isDroppedLogsError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  if (error instanceof Error && error.name === 'AbortError') return true;
  return !signal && isSupersededLogsError(error);
}

/** How many times a live call that answered 409 is sent again. */
export const LOGS_SUPERSEDED_RETRIES = 2;

/** This page's own id: a fresh random six characters for each load of the Console. */
function makePageId(): string {
  let n = 0;
  try {
    const word = new Uint32Array(1);
    globalThis.crypto.getRandomValues(word);
    n = word[0];
  } catch {
    n = Math.floor(Math.random() * 0xffffffff);
  }
  return n.toString(36).padStart(6, '0').slice(-6);
}
const PAGE_ID = makePageId();

/**
 * The lane as sent: the caller's lane (`rows`) and this page's id (`rows-k3j9x2`), within the
 * server's `^[a-z][a-z0-9-]{0,23}$`.
 */
export function pageLane(lane: string): string {
  return `${lane.slice(0, 17)}-${PAGE_ID}`;
}

/** Wait `ms`, or reject at once when the signal aborts. */
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** One call with a single retry after `Retry-After` on `429 logs_busy`. */
async function withBusyRetry<T>(call: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 429 || signal?.aborted) throw error;
    await wait(LOGS_RETRY_AFTER_MS, signal);
    return call();
  }
}

/** One call with the busy retry, sent again when a newer call replaced it while it was live. */
async function withRetries<T>(call: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await withBusyRetry(call, signal);
    } catch (error) {
      if (!isSupersededLogsError(error) || signal?.aborted || attempt >= LOGS_SUPERSEDED_RETRIES) throw error;
    }
  }
}

function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  return withRetries(() => request<T>('POST', `${BASE}/${path}`, { body, signal }), signal);
}

/** A data read: its lane (default the route) ends with this page's id. */
function postRead<T>(path: string, body: { lane?: string | null }, signal?: AbortSignal): Promise<T> {
  return post<T>(path, { ...body, lane: pageLane(body.lane || path) }, signal);
}

/** `POST /parse`: the query's tokens, issues and conjuncts (no event data, not audited). */
export function parseLogQuery(q: string, signal?: AbortSignal): Promise<LogQueryParse> {
  return post<LogQueryParse>('parse', { q }, signal);
}

/** `POST /search`: one page of merged rows, or with `since` the live rows. */
export function searchLogs(body: LogExploreRequest, signal?: AbortSignal): Promise<LogExploreResult> {
  return postRead<LogExploreResult>('search', body, signal);
}

/** `POST /histogram`: zero-filled buckets split by level, role, source or matched-as. */
export function logsHistogram(body: LogHistogramRequest, signal?: AbortSignal): Promise<LogHistogramResult> {
  return postRead<LogHistogramResult>('histogram', body, signal);
}

/** `POST /fields`: presence for `paths`, top values and distinct for `top`. */
export function logsFields(body: LogFieldsRequest, signal?: AbortSignal): Promise<LogFieldsResult> {
  return postRead<LogFieldsResult>('fields', body, signal);
}

/** `POST /values`: up to ten values of a field (autocomplete). */
export function logsValues(body: LogValuesRequest, signal?: AbortSignal): Promise<LogValuesResult> {
  return postRead<LogValuesResult>('values', body, signal);
}

/** `GET /catalog`: every field name and type of every source (not audited). */
export function logsCatalog(signal?: AbortSignal): Promise<LogFieldCatalog> {
  return withRetries(
    () => request<LogFieldCatalog>('GET', `${BASE}/catalog`, { query: { lane: pageLane('catalog') }, signal }),
    signal,
  );
}

/** `GET /context`: the events around one event (writes `logs.event_viewed`). */
export function logsContext(query: LogContextQuery, signal?: AbortSignal): Promise<LogContextResult> {
  const params: Record<string, unknown> = {
    source_id: query.source_id,
    id: query.id,
    lane: pageLane(query.lane ?? 'context'),
  };
  if (query.index) params.index = query.index;
  if (query.before !== undefined) params.before = query.before;
  if (query.after !== undefined) params.after = query.after;
  if (query.same) params.same = query.same;
  return withRetries(() => request<LogContextResult>('GET', `${BASE}/context`, { query: params, signal }), signal);
}

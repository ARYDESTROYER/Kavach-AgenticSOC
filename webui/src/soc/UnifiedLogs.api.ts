/**
 * Co-located data layer for the UNIFIED multi-telemetry logs view (Round 4 Wave 5,
 * request #3).
 *
 * Calls the NEW server-side scatter-gather endpoint `GET /api/logs`, which fans out
 * the SAME per-source read that `GET /api/sources/{id}/logs` does across EVERY
 * enabled, browse-capable source at once and merges the rows newest-first. Each row
 * carries a MANDATORY `source_id` + `source_name` provenance column, and the response
 * also returns a per-source status list so the UI can surface partial failure (one
 * slow/failing source degrades to a per-source error entry, never blocks the rest).
 *
 * We use the low-level `api.get` helper exported from `@/lib/api` rather than adding
 * methods to the shared client, so this builder stays parallel-safe (co-located
 * `*.api.ts` pattern, matching Metrics.posture.api / Models.api).
 *
 * SECURITY (#9): every field on every row is source-controlled and therefore
 * UNTRUSTED — the consuming component renders them as PLAIN text and `_raw` only in a
 * fenced code block, never as markup. The types below describe the SHAPE only; they
 * grant no trust. Secrets are never returned by the endpoint.
 */
import { api } from '@/lib/api';
import type { LogEntityKind, LogEntityRole } from '@/soc/chat/blocks/schema';

/**
 * One merged log row from `GET /api/logs`.
 *
 * Superset of the single-source `SourceLogRow` shape (`_log_row` in the backend) plus
 * the MANDATORY provenance columns `source_id` + `source_name`. Every field is
 * source-controlled and UNTRUSTED.
 */
export interface UnifiedLogRow {
  id: string;
  ts: string;
  /** MANDATORY provenance — which source this row came from (id + human name). */
  source_id: string;
  source_name: string;
  source_ip: string | null;
  user: string | null;
  host: string | null;
  rule: string | null;
  severity: number;
  message: string;
  /** Round 18: the index a pull source's event came from (absent for a push source). */
  index?: string;
  /** Round 19: the role of the feed the event came from (absent on an older backend). */
  role?: 'events' | 'alerts';
  /** Round 19: the id of that feed (`''` for a source without feeds). */
  feed_id?: string;
  _raw: Record<string, unknown>;
}

/**
 * Per-source outcome for the scatter-gather. `ok:false` carries an honest `error`
 * string (e.g. "timeout") so the UI can render a per-source degraded note. The
 * `source_name` is operator-set text → render as plain text.
 */
export interface UnifiedLogSourceStatus {
  source_id: string;
  source_name: string;
  ok: boolean;
  count: number;
  error?: string;
  /**
   * How this source was read. `"search"` = a real backing query, so the time range and
   * search box applied to it. `"buffer"` = a push source's PROCESS-LOCAL, VOLATILE
   * in-memory live-tail ring: the server IGNORES from/to/query for it and nothing
   * survives a backend restart. Optional only so an older backend degrades to
   * "unknown" rather than mislabelling a ring read as a search.
   */
  mode?: 'buffer' | 'search' | string;
  /**
   * Round 14 (SPEC §4.6.1): `false` when this source could apply the rule or severity
   * filter only after a bounded read (its count is then "at least"). Absent from an
   * older backend and when no such filter was asked for.
   */
  exact?: boolean;
  /**
   * Round 14: how many events in this source matched the filter (`null`: not known), and
   * whether that is exact (`eq`) or a floor (`gte`). Only with a rule or severity filter.
   */
  total?: number | null;
  total_relation?: 'eq' | 'gte';
}

/**
 * Round 14 (SPEC §4.6.1): how many events matched a rule or severity filter across the
 * sources read: exact (`eq`) or a floor (`gte`, "at least"). The rows are capped at
 * `limit`, so a page states this figure, never a sum of `sources[].count`.
 */
export interface UnifiedLogsMatched {
  count: number;
  relation: 'eq' | 'gte';
}

/** A named severity level (the one ladder, after each source's own scale). */
export type LogSeverityLevel = 'info' | 'low' | 'medium' | 'high' | 'critical';

/** Round 14 (SPEC §4.6.1): the exact filters the server applied, echoed back. */
export interface UnifiedLogsFilters {
  rule: string | null;
  severity: LogSeverityLevel | null;
  severity_gte: LogSeverityLevel | null;
  /** Round 18: present only when an entity filter was applied. */
  entity?: string;
  entity_kind?: LogEntityKind;
  entity_role?: LogEntityRole;
}

/**
 * The `GET /api/logs` envelope: merged rows + per-source status + partial flag.
 *
 * BOUNDED, NOT COMPLETE: the server clamps `limit` to 1..200, applies it per source AND
 * on the merge, and offers NO pagination/cursor. `logs` is always "the most recent
 * `count` rows" — say that in the UI. `truncated` is true when the merge was cut; false
 * does NOT prove completeness, because each source was itself read with the same cap.
 */
export interface UnifiedLogsResponse {
  logs: UnifiedLogRow[];
  count: number;
  sources: UnifiedLogSourceStatus[];
  /** True when at least one source failed/timed out (partial result served). */
  partial: boolean;
  /** Effective server-side row cap for this response (clamped to 1..200). */
  limit?: number;
  /** True when the merged set was larger than the cap. */
  truncated?: boolean;
  /** Round 14: the rule and severity filters the server applied (absent on an older backend). */
  filters?: UnifiedLogsFilters;
  /** Round 14: the events the filter matched (only with a rule or severity filter). */
  matched?: UnifiedLogsMatched;
}

/** Query params for `GET /api/logs` (all optional; the backend hard-caps limit). */
export interface UnifiedLogsQuery {
  limit?: number;
  query?: string;
  from?: string;
  to?: string;
  /**
   * OPTIONAL single-source scope. Omitted = every enabled, browse-capable source
   * (the default fan-out). An id the server cannot browse is rejected the same way
   * `GET /api/sources/{id}/logs` rejects it: 404 unknown, 501 not browsable.
   */
  source_id?: string;
  per_source_timeout?: number;
  /**
   * Round 14 (SPEC §4.6.1, §4.6.6): an exact match on the row's rule value (1 to 256
   * characters, one line), bound as a structured filter, never as query text.
   */
  rule?: string;
  /** Round 14: exactly this named level, projected through each source's own scale. */
  severity?: LogSeverityLevel;
  /** Round 14: this named level or above. */
  severity_gte?: LogSeverityLevel;
  /**
   * Round 18 (LOGQ SPEC §2.2): one entity (an IP or network, a user, a host, a domain, a
   * hash, a URL) on every role field of its kind: the population a chat entity answer
   * counted. `entity_kind` is inferred for an IP, CIDR, hash or URL; `entity_role`
   * keeps one direction. The server echoes them in `filters` when applied.
   */
  entity?: string;
  entity_kind?: LogEntityKind;
  entity_role?: LogEntityRole;
}

/**
 * GET /api/logs — browse recent logs merged across ALL enabled, browse-capable
 * sources at once. `buildQuery` (inside `api.get`) drops undefined/null/empty params,
 * so a blank search/time-range is simply omitted.
 */
export function fetchUnifiedLogs(params?: UnifiedLogsQuery): Promise<UnifiedLogsResponse> {
  // Defer through Promise.resolve so a synchronous failure (e.g. a stubbed client)
  // surfaces as a rejection the caller can catch.
  return Promise.resolve().then(() =>
    api.get<UnifiedLogsResponse>('logs', params as Record<string, unknown> | undefined),
  );
}

/**
 * Round 19 (EVT SPEC 4.8): the Logs explorer contracts. Type-only: zero runtime bytes.
 *
 * Mirrors the explorer block of `backend/app/models.py` (directly after `LogEventView`):
 * the parse answer, the search, histogram, fields, values, catalog and context results and
 * their request bodies. `types-logs.pins.ts` pins every mirror to the generated OpenAPI
 * contract, so `tsc --noEmit` fails the moment a backend model changes without its mirror.
 *
 * Every value a row or a statistic carries is untrusted source data (#9): field names,
 * index names, values and server sentences render as text nodes, never markup.
 */

import type { RecordKind } from './types';

/** Whether a count is exact (`eq`) or a floor (`gte`). */
export type LogTotalRelation = 'eq' | 'gte';

/** The named severity levels on a source's own scale. */
export type LogLevel = 'info' | 'low' | 'medium' | 'high' | 'critical';

/** Which kind of record an index holds, from its feed (a source without feeds reads events). */
export type LogRole = 'events' | 'alerts';

/** One problem or note of a query (positions are UTF-16 code units, `end` exclusive). */
export interface LogQueryIssue {
  code: string;
  /** The server's sentence, shown as it is (the Console mirrors no copy). */
  message: string;
  start?: number;
  end?: number;
  severity?: 'error' | 'warning';
  source_ids?: string[];
  suggestions?: string[];
}

export type LogQueryTokenKind = 'field' | 'keyword' | 'operator' | 'value' | 'text' | 'paren' | 'comparator';

export interface LogQueryToken {
  start: number;
  end: number;
  kind: LogQueryTokenKind;
}

/** One top-level AND term, for composing a clicked filter into the query (5.2a). */
export interface LogQueryConjunct {
  start: number;
  end: number;
  negated?: boolean;
  /** Set only for a single `field:value` condition. */
  field?: string | null;
  /** The value as read (unescaped). */
  value?: string | null;
}

/** The one entity term at the top AND level. */
export interface LogQueryEntity {
  kind: string;
  value: string;
  role: string;
  start: number;
  end: number;
}

/** `POST /api/logs/explore/parse`, and `query` on a search answer. */
export interface LogQueryParse {
  q: string;
  ok: boolean;
  normalised?: string;
  issues?: LogQueryIssue[];
  tokens?: LogQueryToken[];
  entity?: LogQueryEntity | Record<string, unknown> | null;
  fields?: string[];
  top_or?: boolean;
  conjuncts?: LogQueryConjunct[];
}

export interface LogTotal {
  count?: number;
  relation?: LogTotalRelation;
}

export interface LogWindow {
  from_ms: number;
  to_ms: number;
  from_iso: string;
  to_iso: string;
  now_ms: number;
}

export type LogSourceError = 'timeout' | 'error' | 'unavailable' | 'refused';

/** What one source did for a read. */
export interface LogExploreSourceStatus {
  source_id: string;
  source_name?: string;
  ok?: boolean;
  error?: LogSourceError | null;
  mode?: 'native' | 'ring';
  has_feeds?: boolean;
  skipped?: boolean;
  /** A fixed sentence from the server. */
  skipped_reason?: string | null;
  /** The source failed after the first page: its rows stop after this row number. */
  left_out_after?: number | null;
  returned?: number;
  total?: LogTotal | null;
  scale_max?: number;
  took_ms?: number;
  warnings?: LogQueryIssue[];
  kql?: string | null;
  dsl?: Record<string, unknown> | null;
}

/**
 * One compact explorer row (EVT SPEC 4.3). Absent values are left out, never null. Never
 * carries `_raw`; the event sheet reads the record again.
 */
export interface LogExploreRow {
  id: string;
  /** Native sources only. */
  index?: string;
  ts: string;
  ts_ms: number;
  source_id: string;
  source_name?: string;
  role?: LogRole;
  /** Round 20 (LOGS): the record's kind from its feed's declared role. */
  record_kind?: RecordKind;
  feed_id?: string;
  feed_label?: string;
  level?: LogLevel;
  severity?: number | string;
  /** The source's severity ceiling, when the read named it (case events, the event read). */
  scale_max?: number;
  rule?: string;
  /**
   * Where `rule` came from: the event's own rule name, the source's rule field, or the
   * default rule field `event.module` (`module`: it names the module that logged the event,
   * so an events row draws no rule).
   */
  rule_kind?: 'name' | 'field' | 'module';
  /**
   * The rule identity cases and the rule sheet count by, when `rule` shows the event's own
   * rule name and the identity differs (review DEMO-8): the row shows the name and its rule
   * link opens the identity.
   */
  rule_id?: string;
  source_ip?: string;
  dest_ip?: string;
  dest_port?: number | string;
  user?: string;
  host?: string;
  action?: string;
  outcome?: string;
  message?: string;
  /** Words ("Source", "Related only"), only with one entity term at the top AND level. */
  matched_as?: string[];
  /** Requested field columns as text. */
  fields?: Record<string, string>;
}

/** The common body of every explorer read. */
export interface LogExploreBase {
  q?: string;
  from?: string;
  to?: string;
  now_ms?: number | null;
  timeout_s?: number | null;
  lane?: string | null;
}

export interface LogParseRequest {
  q?: string;
}

export interface LogExploreRequest extends LogExploreBase {
  sort?: 'desc' | 'asc';
  size?: number;
  columns?: string[];
  cursor?: string | null;
  since?: string | null;
}

export type LogHistogramSplit = 'level' | 'role' | 'source' | 'matched_as';

export interface LogHistogramRequest extends LogExploreBase {
  split?: LogHistogramSplit;
  zone?: string;
}

export interface LogFieldsRequest extends LogExploreBase {
  paths?: string[];
  top?: string[];
}

export interface LogValuesRequest extends LogExploreBase {
  field: string;
  prefix?: string;
}

/** `POST /api/logs/explore/search`. */
export interface LogExploreResult {
  rows?: LogExploreRow[];
  sources?: LogExploreSourceStatus[];
  total?: LogTotal;
  /** 1-based (0 with no rows). */
  first?: number;
  last?: number;
  more?: boolean;
  cursor?: string | null;
  position_approximate?: boolean;
  /** Live reads only: the matches at or after `since`. */
  newer?: LogTotal | null;
  window: LogWindow;
  query: LogQueryParse;
  partial?: boolean;
}

export interface LogHistogramBucket {
  start_ms: number;
  counts?: Record<string, number>;
}

export interface LogHistogramSeries {
  key: string;
  label: string;
}

/** `POST /api/logs/explore/histogram`. */
export interface LogHistogramResult {
  interval: string;
  interval_ms: number;
  calendar?: boolean;
  series?: Array<LogHistogramSeries | Record<string, string>>;
  buckets?: LogHistogramBucket[];
  total?: LogTotal;
  first_ms?: number | null;
  last_ms?: number | null;
  sources?: LogExploreSourceStatus[];
  window: LogWindow;
  partial?: boolean;
}

export type LogFieldBasis = 'exact' | 'sample' | 'partial' | 'ring';

export interface LogFieldValueCount {
  value: string;
  count: number;
}

export interface LogFieldStat {
  path: string;
  family?: string;
  present?: number;
  present_relation?: LogTotalRelation;
  top?: Array<LogFieldValueCount | Record<string, unknown>>;
  other_count?: number | null;
  distinct?: number | null;
  basis?: LogFieldBasis;
  sample_size?: number | null;
  sources?: string[];
}

/** `POST /api/logs/explore/fields`. */
export interface LogFieldsResult {
  total?: LogTotal;
  fields?: LogFieldStat[];
  sources?: LogExploreSourceStatus[];
  window: LogWindow;
}

/** `POST /api/logs/explore/values`. */
export interface LogValuesResult {
  values?: Array<LogFieldValueCount | Record<string, unknown>>;
  basis?: 'exact' | 'partial' | 'ring' | 'fixed';
}

export interface LogCatalogField {
  path: string;
  family: string;
  searchable?: boolean;
  aggregatable?: boolean;
  conflict?: boolean;
  sources?: string[];
}

export interface LogCatalogVirtual {
  name: string;
  hint: string;
}

/** `GET /api/logs/explore/catalog`. */
export interface LogFieldCatalog {
  fields?: Array<LogCatalogField | Record<string, unknown>>;
  virtual?: Array<LogCatalogVirtual | Record<string, string>>;
  truncated?: boolean;
  common?: string[];
}

export type LogContextSame = 'source' | 'host' | 'user';

/** `GET /api/logs/explore/context`. */
export interface LogContextResult {
  source_id: string;
  source_name?: string;
  available?: boolean;
  reason?: 'not_found' | 'aged_out' | 'source_unavailable' | null;
  anchor?: LogExploreRow | Record<string, unknown> | null;
  /** Newest first. */
  before?: Array<LogExploreRow | Record<string, unknown>>;
  /** Oldest first. */
  after?: Array<LogExploreRow | Record<string, unknown>>;
  before_more?: boolean;
  after_more?: boolean;
  same?: LogContextSame;
  same_value?: string | null;
  same_unavailable?: boolean;
}

/** The `GET /context` query. */
export interface LogContextQuery {
  source_id: string;
  id: string;
  index?: string | null;
  before?: number;
  after?: number;
  same?: LogContextSame;
  lane?: string | null;
}

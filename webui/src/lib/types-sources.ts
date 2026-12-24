/**
 * Round 19 SRC (sources SPEC 4.8): the wire types of the source test, the stored
 * report, the key check, the parse preview and the source page's insights. They mirror
 * `backend/app/models_sources.py`. Every string a check carries is server-authored or a
 * value quoted into a fixed sentence: render as plain text only, never as markup (#9).
 * Types only: nothing here reaches the entry chunk.
 */

import type { LogLevel } from './types-logs';

export type SourceTestStatus = 'pass' | 'warn' | 'fail' | 'not_permitted' | 'skipped' | 'info';
export type SourceTestGroup = 'connection' | 'identity' | 'indices' | 'data' | 'preview' | 'receiver';
export type SourceTestOverall = 'ready' | 'warnings' | 'problems' | 'incomplete';

export interface SourceTestOptions {
  window?: '15m' | '1h' | '24h' | '7d';
  sample_size?: 5 | 20 | 50;
  sample_view?: 'read' | 'excluded';
  scope_filters?: boolean;
  /** `""` is an un-fed source's feed ("All data"). */
  feed_id?: string | null;
  /** A draft with a blank URL uses "This deployment's Elasticsearch connection". */
  use_deployment?: boolean;
  /** The Add flow's "Check pattern" (a C6 check alone). */
  patterns?: string[] | null;
}

export interface SourceTestRequest {
  run_id?: string | null;
  group: SourceTestGroup;
  check?: string | null;
  source_id?: string | null;
  source_type?: string | null;
  config?: Record<string, unknown>;
  secrets?: Record<string, string | null>;
  options?: SourceTestOptions;
}

export interface SourceTestCall {
  method: string;
  path: string;
  body: unknown;
  duration_ms: number;
  status: number | null;
  timed_out: boolean;
}

export interface SourceTestFix {
  kind: 'set_time_field' | 'set_feed_role' | 'set_mapping' | 'set_severity_scale' | 'set_pattern';
  feed_id: string | null;
  /** The mapping key for `set_mapping` (`user_field`, ...). */
  field: string | null;
  value: string | number;
  label: string;
}

export interface SourceTestCheck {
  id: string;
  group: SourceTestGroup;
  title: string;
  status: SourceTestStatus;
  summary: string;
  remediation: string | null;
  evidence: Record<string, unknown>;
  calls: SourceTestCall[];
  fixes: SourceTestFix[];
  duration_ms: number;
}

export interface SourceTestSuggestions {
  time_field: string | null;
  roles: Record<string, 'alerts' | 'events'>;
  mappings: Record<string, string>;
  severity_scale_max: number | null;
  patterns: string[];
}

export interface SourceTestGroupResult {
  run_id: string;
  group: SourceTestGroup;
  source_id: string | null;
  source_name: string;
  source_type: string;
  endpoint: string | null;
  draft: boolean;
  demo: boolean;
  started_at: string;
  finished_at: string;
  duration_ms: number;
  checks: SourceTestCheck[];
  feeds_tested: string[];
  /** More feeds than were tested ("Only the first 5 feeds were tested."). */
  feeds_more: number;
  stop: boolean;
  stop_reason: string | null;
  stored: boolean;
  suggestions: SourceTestSuggestions | null;
}

export interface SourceTestCheckStored {
  id: string;
  group: SourceTestGroup;
  title: string;
  status: SourceTestStatus;
  summary: string;
  remediation: string | null;
  duration_ms: number;
  metrics: Record<string, number | boolean | null>;
}

export interface SourceTestReport {
  schema_version: number;
  source_id: string;
  run_id: string;
  actor: string;
  started_at: string;
  finished_at: string;
  source_type: string;
  endpoint: string | null;
  config_hash: string;
  complete: boolean;
  overall: SourceTestOverall;
  counts: Partial<Record<SourceTestStatus, number>>;
  checks: SourceTestCheckStored[];
  last_rerun: { check: string; at: string; actor: string } | null;
}

export interface SourceKeyPosture {
  status: 'ok' | 'too_powerful' | 'unknown';
  reasons: string[];
  sentence: string;
  checked_at: string | null;
  via: 'test' | 'check' | 'save';
}

/** `key_check` on the answer of `POST /api/sources` and `/sources/{id}/secrets`. */
export interface SourceKeyCheck {
  status: 'ok' | 'unknown';
  sentence: string;
}

export interface ReceiverStatus {
  state: 'not_started' | 'running' | 'listening' | 'retrying' | 'stopped' | 'route';
  since: string | null;
  error: string | null;
  restarts: number;
  bound: string | null;
  auth_failures: number;
}

export interface ReceiverParseRequest {
  source_id?: string | null;
  source_type?: string | null;
  config?: Record<string, unknown>;
  payload: string;
  content_type?: string | null;
  /** Round 21 (SRC-D21): the draft's severity ladder maximum; send only to a server whose manifests carry `presets`. */
  severity_scale_max?: number | null;
}

/** Round 21 (SRC SPEC 4.2): where a parsed event's time came from. */
export type ParseTimeSource = 'record' | 'message' | 'transport' | 'received';

export interface ReceiverParsedEvent {
  ocsf: {
    class_name: string | null;
    severity_id: number;
    time: number;
    message: string;
    src_ip: string | null;
    user: string | null;
    host: string | null;
    rule: string | null;
  };
  filled: string[];
  unmapped_keys: string[];
  /** Round 21: absent on an older server. */
  time_source?: ParseTimeSource;
  /** Integration ruling I1: the band Logs and Case Manager show, from the stored score; absent on an older server. */
  level?: LogLevel;
}

export interface ReceiverParseResult {
  format: string;
  records: number;
  events: ReceiverParsedEvent[];
  suggestions: Record<string, string>;
  truncated: boolean;
  error: string | null;
}

export interface SourceVolumeBucket {
  start: string;
  count: number;
  usual_low: number | null;
  usual_mid: number | null;
  usual_high: number | null;
  alerts: number | null;
  events: number | null;
}

export interface SourceInsights {
  source_id: string;
  generated_at: string;
  demo: boolean;
  volume: {
    available: boolean;
    reason: string | null;
    unit?: 'ingested' | 'held';
    buckets?: SourceVolumeBucket[];
    total_24h?: number;
    total_7d?: number;
    history_days?: number;
    role_split?: { available: boolean; complete: boolean };
  };
  polls: {
    available: boolean;
    reason: string | null;
    ticks?: number;
    success?: number;
    partial?: number;
    failure?: number;
    at_least?: boolean;
    last_failure_at?: string | null;
    last_failure?: string | null;
    hourly?: { success: number; partial: number; failure: number }[];
  };
  cases: {
    available: boolean;
    reason: string | null;
    zone?: string;
    opened_7d?: number;
    open_now?: number;
    event_activity_open?: number | null;
    auto_closed_7d?: number;
    by_verdict?: Record<string, number>;
    per_day?: { day: string; count: number; auto_closed: number; open_now: number }[];
    by_origin?: Record<string, number> | null;
    exact?: boolean;
  };
  feeds: {
    feed_id: string;
    pattern: string;
    label: string;
    role: string;
    enabled: boolean;
    auto_investigate: boolean;
    interval_s: number | null;
    cursor_key: string | null;
    cursor_millis: number | null;
    lag_seconds: number | null;
    /** Round 21 (FIX-D6): the feed's last held-back count in this process (events dated more
     * than a minute after a poll's bound); `null` when not counted since the backend started,
     * for an IGNORE row and on Demo rows. Absent from an older server. */
    held_back?: { count: number; at_least: boolean; latest_at: string | null; checked_at: string } | null;
    /** Round 21 (FIX-D5): how far the stored read position is ahead of now, in seconds, when
     * more than a minute; else `null`. Absent from an older server. */
    cursor_ahead_seconds?: number | null;
  }[];
  last_test: {
    finished_at: string;
    overall: SourceTestOverall;
    counts: Partial<Record<SourceTestStatus, number>>;
    config_hash: string;
    stale: boolean;
    hosts_24h: number | null;
    hosts_quiet: number | null;
  } | null;
  key_posture: SourceKeyPosture | null;
  receiver: ReceiverStatus | null;
}

/**
 * The part 1 samples against the Console's Health mirrors (HEALTH SPEC 4.2.1): every block of
 * `runtime-health.real.json`, `runtime-health.demo.json` and `support.json` has exactly the
 * keys its mirror in `types-health.ts` names. The key lists below are checked against the
 * mirrors at compile time (`satisfies Record<keyof T, 1>`: a missing or an extra key does not
 * compile), and against the samples here, so a field the server adds or drops fails one side.
 * Source and worker rows are sparse (an optional `null` is left out): their keys are a
 * subset of the mirror's and hold every required one.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type {
  AiBlock,
  ApiReading,
  ApplicationBlock,
  AuditBlock,
  BackgroundBlock,
  BudgetReading,
  CacheReading,
  CachesBlock,
  CallStats,
  ChatReading,
  CollectionReading,
  EventLoopReading,
  HealthCheck,
  HealthHistory,
  HealthSummary,
  HealthSupportSummary,
  HealthUnknown,
  InvestigationsReading,
  JobsReading,
  NotificationsReading,
  ProcessCpu,
  ProcessMemory,
  RealtimeBlock,
  RuntimeHealth,
  SourceRow,
  SourcesBlock,
  SpendFigures,
  StoreBlock,
  WorkerRow,
} from '../types-health';

const SAMPLES = path.resolve(__dirname, '../../../../docs/research/2026-12-round20/health/samples');
const read = <T,>(name: string): T => JSON.parse(readFileSync(path.join(SAMPLES, name), 'utf8')) as T;

type Keys<T> = Record<keyof T, 1>;
const keys = (o: object) => Object.keys(o).sort();
const names = (k: object) => Object.keys(k).sort();

const RUNTIME = { schema_version: 1, summary: 1, demo_active: 1, application: 1, store: 1, sources: 1, ai: 1, background: 1, realtime: 1, caches: 1, audit: 1, history: 1, restricted: 1 } satisfies Keys<RuntimeHealth>;
const SUMMARY = { verdict: 1, sentence: 1, sections: 1, checks: 1, unknowns: 1, instance: 1, started_at: 1, generated_at: 1 } satisfies Keys<HealthSummary>;
const CHECK = { id: 1, key: 1, severity: 1, section: 1, args: 1, withheld: 1, title: 1, detail: 1, since: 1, since_basis: 1, link: 1 } satisfies Keys<HealthCheck>;
const UNKNOWN = { id: 1, section: 1, reason: 1, blocks_checks: 1 } satisfies Keys<HealthUnknown>;
const APPLICATION = { scope: 1, version: 1, release_channel: 1, commit_sha: 1, build_time: 1, provenance_complete: 1, started_at: 1, uptime_seconds: 1, background_started: 1, python_version: 1, python_implementation: 1, platform: 1, libraries: 1, memory: 1, cpu: 1, event_loop: 1, api: 1, threads: 1, asyncio_tasks: 1, open_files: 1, open_files_limit: 1, data_volume: 1 } satisfies Keys<ApplicationBlock>;
const MEMORY = { rss_bytes: 1, peak_rss_bytes: 1, limit_bytes: 1, limit_source: 1, used_fraction: 1, cgroup_usage_bytes: 1 } satisfies Keys<ProcessMemory>;
const CPU = { percent_1m: 1, cores: 1, capacity_fraction: 1 } satisfies Keys<ProcessCpu>;
const LOOP = { available: 1, p99_ms: 1, worst_ms: 1, samples: 1, window_seconds: 1, reason: 1 } satisfies Keys<EventLoopReading>;
const API = { window_minutes: 1, requests: 1, server_errors: 1, client_errors: 1, per_minute: 1, server_error_fraction: 1, latency_p50_ms: 1, latency_p95_ms: 1 } satisfies Keys<ApiReading>;
const STORE = { scope: 1, backend: 1, store_type: 1, persistent: 1, top_bar: 1, reachable: 1, latency_ms: 1, latency_p95_ms_5m: 1, slow_probes: 1, probes: 1, last_probe_at: 1, last_ok_at: 1, schema_migration: 1, sizes: 1 } satisfies Keys<StoreBlock>;
const SOURCES = { scope: 1, total: 1, enabled: 1, failing: 1, silent: 1, retrying: 1, reads_refused_sources_1h: 1, events_per_min: 1, events_24h: 1, worst_last_event_seconds: 1, collection: 1, rows: 1, rows_total: 1 } satisfies Keys<SourcesBlock>;
const COLLECTION = { running: 1, paused_reason: 1, pull_sources: 1, interval_seconds: 1, last_pass_at: 1 } satisfies Keys<CollectionReading>;
const SOURCE_ROW = { source_id: 1, name: 1, source_type: 1, kind: 1, enabled: 1, state: 1, reason: 1, poll_error_kind: 1, last_poll_at: 1, last_event_at: 1, lag_seconds: 1, events_per_min: 1, receiver_restarts: 1, reads_granted_1h: 1, reads_waited_1h: 1, reads_refused_1h: 1, reads_by_class: 1 } satisfies Keys<SourceRow>;
const SOURCE_ROW_REQUIRED = ['source_id', 'name', 'source_type', 'kind', 'enabled', 'state', 'events_per_min'];
const AI = { runtime_ready: 1, runtime_provider: 1, providers: 1, breaker_enforcing: 1, breaker_open_keys: 1, calls: 1, budget: 1 } satisfies Keys<AiBlock>;
const CALLS = { scope: 1, window_minutes: 1, calls: 1, errors: 1, capped: 1, error_rate: 1, latency_p50_ms: 1, latency_p95_ms: 1, by_role: 1 } satisfies Keys<CallStats>;
const BUDGET = { scope: 1, budget_enabled: 1, on_exceed: 1, daily_cap_usd: 1, monthly_cap_usd: 1, events_share: 1, events_share_reached: 1, events_share_reached_at: 1, spend: 1 } satisfies Keys<BudgetReading>;
const SPEND = { today_usd: 1, daily_fraction: 1, daily_band: 1, month_usd: 1, chat_today_usd: 1 } satisfies Keys<SpendFigures>;
const BACKGROUND = { workers: 1, jobs: 1, investigations: 1, chat: 1, notifications: 1 } satisfies Keys<BackgroundBlock>;
const WORKER = { id: 1, state: 1, paused_reason: 1, cadence: 1, local_time: 1, zone: 1, last_attempt_at: 1, last_success_at: 1, next_run_at: 1, processed: 1, error: 1, scope: 1 } satisfies Keys<WorkerRow>;
const WORKER_REQUIRED = ['id', 'state', 'cadence', 'scope'];
const JOBS = { scope: 1, readable: 1, queued: 1, running: 1, succeeded_24h: 1, partial_24h: 1, failed_24h: 1, cancelled_24h: 1, oldest_queued_seconds: 1, by_kind: 1 } satisfies Keys<JobsReading>;
const INVESTIGATIONS = { scope: 1, queued: 1, running: 1, finished_recently: 1, slots_in_use: 1, slots_cap: 1, oldest_queued_seconds: 1 } satisfies Keys<InvestigationsReading>;
const CHAT = { scope: 1, turns_running: 1, people: 1, per_user_limit: 1, global_limit: 1, refused_global_15m: 1, refused_person_15m: 1 } satisfies Keys<ChatReading>;
const NOTIFICATIONS = { scope: 1, channels_enabled: 1, window_minutes: 1, sent: 1, failed: 1, by_type: 1 } satisfies Keys<NotificationsReading>;
const REALTIME = { scope: 1, enabled: 1, subscribers: 1, max_subscribers: 1, published_15m: 1, dropped_15m: 1, evicted_15m: 1, history_topics: 1, heartbeat_seconds: 1 } satisfies Keys<RealtimeBlock>;
const CACHES = { cache: 1, enrichment: 1 } satisfies Keys<CachesBlock>;
const CACHE = { scope: 1, backend: 1, configured: 1, connected: 1, reachable: 1, ping_ms: 1, reads_15m: 1, hits_15m: 1, errors_15m: 1, hit_rate: 1, memory_entries: 1, memory_cap: 1, families: 1 } satisfies Keys<CacheReading>;
const AUDIT = { scope: 1, writes_15m: 1, failed_15m: 1, writes_1h: 1, failed_1h: 1, last_write_at: 1, last_failure_at: 1, failing_since: 1, failed_since_start: 1, view_rows_dropped: 1 } satisfies Keys<AuditBlock>;
const HISTORY = { window: 1, step_seconds: 1, started_at: 1, end_at: 1, series: 1 } satisfies Keys<HealthHistory>;
const SUPPORT = { schema: 1, generated_at: 1, instance: 1, demo_active: 1, product: 1, runtime: 1, verdict: 1, process: 1, api: 1, store: 1, sources: 1, ai: 1, background: 1, realtime: 1, caches: 1, audit: 1, redactions: 1 } satisfies Keys<HealthSupportSummary>;

function checkRuntime(h: RuntimeHealth) {
  expect(keys(h)).toEqual(names(RUNTIME));
  expect(keys(h.summary)).toEqual(names(SUMMARY));
  for (const c of h.summary.checks) expect(keys(c)).toEqual(names(CHECK));
  for (const u of h.summary.unknowns) expect(keys(u)).toEqual(names(UNKNOWN));
  expect(h.summary.sections.map((s) => s.id)).toEqual(['application', 'store', 'sources', 'ai', 'background', 'realtime', 'caches', 'audit']);
  expect(keys(h.application)).toEqual(names(APPLICATION));
  expect(keys(h.application.memory)).toEqual(names(MEMORY));
  expect(keys(h.application.cpu)).toEqual(names(CPU));
  expect(keys(h.application.event_loop)).toEqual(names(LOOP));
  expect(keys(h.application.api)).toEqual(names(API));
  expect(keys(h.store)).toEqual(names(STORE));
  expect(keys(h.sources)).toEqual(names(SOURCES));
  expect(keys(h.sources.collection)).toEqual(names(COLLECTION));
  for (const row of h.sources.rows ?? []) {
    expect(names(SOURCE_ROW)).toEqual(expect.arrayContaining(keys(row)));
    expect(keys(row)).toEqual(expect.arrayContaining(SOURCE_ROW_REQUIRED));
  }
  expect(keys(h.ai)).toEqual(names(AI));
  expect(keys(h.ai.calls)).toEqual(names(CALLS));
  if (h.ai.budget) {
    expect(keys(h.ai.budget)).toEqual(names(BUDGET));
    if (h.ai.budget.spend) expect(keys(h.ai.budget.spend)).toEqual(names(SPEND));
  }
  expect(keys(h.background)).toEqual(names(BACKGROUND));
  for (const w of h.background.workers ?? []) {
    expect(names(WORKER)).toEqual(expect.arrayContaining(keys(w)));
    expect(keys(w)).toEqual(expect.arrayContaining(WORKER_REQUIRED));
  }
  expect(keys(h.background.jobs)).toEqual(names(JOBS));
  if (h.background.investigations) expect(keys(h.background.investigations)).toEqual(names(INVESTIGATIONS));
  expect(keys(h.background.chat)).toEqual(names(CHAT));
  expect(keys(h.background.notifications)).toEqual(names(NOTIFICATIONS));
  expect(keys(h.realtime)).toEqual(names(REALTIME));
  expect(keys(h.caches)).toEqual(names(CACHES));
  expect(keys(h.caches.cache)).toEqual(names(CACHE));
  if (h.audit) expect(keys(h.audit)).toEqual(names(AUDIT));
  if (h.history) {
    expect(keys(h.history)).toEqual(names(HISTORY));
    const lengths = new Set(Object.values(h.history.series).map((s) => s.length));
    expect(lengths.size).toBe(1);
  }
}

describe('the part 1 samples match the Console mirrors', () => {
  it('runtime-health.real.json', () => checkRuntime(read<RuntimeHealth>('runtime-health.real.json')));
  it('runtime-health.demo.json', () => checkRuntime(read<RuntimeHealth>('runtime-health.demo.json')));
  it('support.json', () => {
    const s = read<HealthSupportSummary>('support.json');
    expect(keys(s)).toEqual(names(SUPPORT));
    expect(s.schema).toBe(1);
    expect(s.instance).toMatch(/^[0-9a-f]{12}$/);
  });
});

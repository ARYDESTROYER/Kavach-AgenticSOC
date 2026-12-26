/**
 * Round 20 (HEALTH SPEC 4.2): the mirrors of `backend/app/models_health.py`, the bodies of
 * `GET /api/health/runtime` (`RuntimeHealth`) and `GET /api/health/runtime/support`
 * (`HealthSupportSummary`, the Copy diagnostics summary). Lazy only: imported by
 * `lib/api-health.ts` and the Health section, never by an entry module.
 *
 * Pinned to the generated contract by `types-health.pins.ts`. Field order follows the
 * models. Two lists are sparse: a `SourceRow` or a `WorkerRow` leaves out each optional
 * field whose value is `null` (the 200-source payload stays inside its budget), so read
 * those fields with `?? null`. Every other optional field is sent, as `null` when it has
 * no value. Every name, reason, error and zone is untrusted text (#9): text nodes only.
 */

/** The page's verdict (HEALTH SPEC 4.8.3). */
export type HealthVerdict = 'healthy' | 'degraded' | 'unhealthy';

/** A check's severity; a note never changes the verdict. */
export type HealthSeverity = 'unhealthy' | 'degraded' | 'note';

/** The eight sections, in page order. */
export type HealthSectionId =
  | 'application'
  | 'store'
  | 'sources'
  | 'ai'
  | 'background'
  | 'realtime'
  | 'caches'
  | 'audit';

/** A section's state word; `hidden` when the viewer lacks the section's grant. */
export type HealthSectionStateWord = 'ok' | 'attention' | 'failed' | 'not_measured' | 'hidden';

/** Whether a figure is this process's own or read from the shared store. */
export type HealthScope = 'process' | 'shared';

/** A check's `since`: from the data's own time, or when this process first saw it. */
export type HealthSinceBasis = 'data' | 'observed';

/** What the viewer's grants withheld, in this order (HEALTH SPEC 4.4). */
export type HealthRestriction =
  | 'source_rows'
  | 'providers'
  | 'budget'
  | 'spend'
  | 'investigations'
  | 'workers'
  | 'audit'
  | 'runtime_versions';

/** The 46 checks of HEALTH SPEC 4.8.2 (Round 21 FIX-D13 appends `steps_skipped`), in catalogue order. */
export type HealthCheckId =
  | 'store_unreachable'
  | 'schema_migration_failed'
  | 'audit_failing'
  | 'collection_stopped'
  | 'memory_critical'
  | 'disk_critical'
  | 'loop_stalled'
  | 'store_in_memory'
  | 'store_slow'
  | 'ai_not_ready'
  | 'provider_unauthenticated'
  | 'provider_quota'
  | 'provider_unavailable'
  | 'model_errors_high'
  | 'knowledge_empty'
  | 'knowledge_refused'
  | 'sources_failing'
  | 'sources_silent'
  | 'receivers_retrying'
  | 'worker_failing'
  | 'budget_reached'
  | 'cache_unreachable'
  | 'memory_high'
  | 'disk_low'
  | 'loop_lagging'
  | 'files_high'
  | 'jobs_unreadable'
  | 'live_updates_full'
  | 'api_errors_high'
  | 'notifications_failing'
  | 'demo_on'
  | 'kill_switch_on'
  | 'polling_off'
  | 'setup_incomplete'
  | 'background_off'
  | 'cache_memory_only'
  | 'budget_warning'
  | 'events_share_reached'
  | 'chat_busy'
  | 'live_updates_dropped'
  | 'investigations_waiting'
  | 'jobs_failed'
  | 'build_unstamped'
  | 'breaker_open'
  | 'source_reads_refused'
  | 'steps_skipped';

/** A check's link: a Health anchor or a page the viewer can open (HEALTH SPEC 4.8.1). */
export type HealthLink =
  | '#/settings?s=health&a=health-application'
  | '#/settings?s=health&a=health-store'
  | '#/settings?s=health&a=health-sources'
  | '#/settings?s=health&a=health-ai'
  | '#/settings?s=health&a=health-background'
  | '#/settings?s=health&a=health-realtime'
  | '#/settings?s=health&a=health-caches'
  | '#/settings?s=health&a=health-audit'
  | '#/sources'
  | '#/batchjobs'
  | '#/audit'
  | '#/effectiveness'
  | '#/case_manager'
  | '#/tuning'
  | '#/baseline'
  | '#/campaigns'
  | '#/hunts'
  | '#/models'
  | '#/cost'
  | '#/settings?s=keys'
  | '#/settings?s=advanced'
  | '#/settings?s=general'
  | '#/settings?s=storage'
  | '#/settings?s=notifications';

/** A figure that could not be read, with its code-built reason. */
export type HealthUnknownId =
  | 'process.memory'
  | 'process.memory_limit'
  | 'process.cpu'
  | 'process.open_files'
  | 'process.data_volume'
  | 'event_loop'
  | 'api.requests'
  | 'store.probe'
  | 'store.sizes'
  | 'sources.read'
  | 'sources.rows'
  | 'sources.read_limiter'
  | 'ai.readiness'
  | 'ai.providers'
  | 'ai.budget'
  | 'background.workers'
  | 'background.jobs'
  | 'background.notifications'
  | 'caches.ping'
  | 'history';

/** A source row's state (HEALTH SPEC 6.5.3). */
export type SourceRowState =
  | 'collecting'
  | 'waiting'
  | 'failing'
  | 'silent'
  | 'off'
  | 'paused'
  | 'receiving'
  | 'not_started'
  | 'retrying'
  | 'stopped';

/** A worker row's state (HEALTH SPEC 6.5.5). */
export type WorkerState = 'running' | 'paused' | 'off' | 'failing' | 'stopped' | 'not_started';

/** A worker's cadence; a shape the page does not know reads `other` (Custom schedule). */
export type WorkerCadence =
  | 'nightly'
  | 'daily'
  | 'weekly'
  | 'hourly'
  | 'on_ingest'
  | 'continuous'
  | 'manual'
  | 'other';

/** Why a worker is paused (HEALTH-D25; `owner_lost` is the daily event review's). */
export type WorkerPausedReason = 'demo' | 'setup' | 'kill_switch' | 'owner_lost' | 'manual';

/** A notification channel type, `other` for any type the page does not know. */
export type NotificationType =
  | 'email'
  | 'resend'
  | 'webhook'
  | 'slack'
  | 'teams'
  | 'pagerduty'
  | 'telegram'
  | 'other';

/** The top bar's word for the store. */
export type StoreTopBar = 'healthy' | 'degraded' | 'in_memory' | 'unreachable';

/** The closed cache key families (HEALTH-D30). */
export type CacheFamilyName = 'enrichment' | 'notifications' | 'other';

/** A check's argument value: a count, a figure, a token, a time or a flag. */
export type HealthArg = number | string | boolean | null;

/** `history` query values; `none` leaves `RuntimeHealth.history` null. */
export type HealthHistoryWindow = 'none' | 'hour' | 'day';

/**
 * One check that holds. `title` and `detail` are server sentences (times as "09:31 UTC") for
 * API clients and the Help Center tests; the Console builds its own from `id` and `args` in
 * the viewer's zone (HEALTH-D26).
 */
export interface HealthCheck {
  id: HealthCheckId;
  key: string;
  severity: HealthSeverity;
  section: HealthSectionId;
  args: Record<string, HealthArg>;
  withheld: boolean;
  title: string;
  detail: string;
  since: string | null;
  since_basis: HealthSinceBasis | null;
  link: HealthLink | null;
}

export interface HealthUnknown {
  id: HealthUnknownId;
  section: HealthSectionId;
  reason: string;
  blocks_checks: boolean;
}

export interface HealthSectionState {
  id: HealthSectionId;
  state: HealthSectionStateWord;
}

export interface HealthSummary {
  verdict: HealthVerdict;
  sentence: string;
  sections: HealthSectionState[];
  checks: HealthCheck[];
  unknowns: HealthUnknown[];
  instance: string;
  started_at: string;
  generated_at: string;
}

export interface ProcessMemory {
  rss_bytes: number | null;
  peak_rss_bytes: number | null;
  limit_bytes: number | null;
  limit_source: 'cgroup_v2' | 'cgroup_v1' | 'none';
  used_fraction: number | null;
  cgroup_usage_bytes: number | null;
}

export interface ProcessCpu {
  percent_1m: number | null;
  cores: number | null;
  capacity_fraction: number | null;
}

export interface EventLoopReading {
  available: boolean;
  p99_ms: number | null;
  worst_ms: number | null;
  samples: number;
  window_seconds: number;
  reason: string;
}

export interface DiskReading {
  total_bytes: number;
  free_bytes: number;
  free_fraction: number;
}

export interface ApiReading {
  window_minutes: number;
  requests: number;
  server_errors: number;
  client_errors: number;
  per_minute: number;
  server_error_fraction: number | null;
  latency_p50_ms: number | null;
  latency_p95_ms: number | null;
}

export interface ApplicationBlock {
  scope: HealthScope;
  version: string;
  release_channel: 'stable' | 'testing';
  commit_sha: string;
  build_time: string;
  provenance_complete: boolean;
  started_at: string;
  uptime_seconds: number;
  background_started: boolean;
  python_version: string | null;
  python_implementation: string | null;
  platform: string;
  libraries: Record<string, string>;
  memory: ProcessMemory;
  cpu: ProcessCpu;
  event_loop: EventLoopReading;
  api: ApiReading;
  threads: number;
  asyncio_tasks: number;
  open_files: number | null;
  open_files_limit: number | null;
  data_volume: DiskReading | null;
}

export interface SchemaMigrationReading {
  state: 'ok' | 'failed' | 'not_applicable';
  failed: boolean;
  remediation: string;
}

export interface StoreSizes {
  cases: number | null;
  audit_rows: number | null;
  usage_rows: number | null;
  kv_documents: number | null;
  knowledge_chunks: number | null;
  approximate: boolean;
  database_bytes: number | null;
  read_at: string;
}

export interface StoreBlock {
  scope: HealthScope;
  backend: 'postgres' | 'sqlite' | 'elasticsearch';
  store_type: string;
  persistent: boolean;
  top_bar: StoreTopBar;
  reachable: boolean | null;
  latency_ms: number | null;
  latency_p95_ms_5m: number | null;
  slow_probes: number;
  probes: number;
  last_probe_at: string | null;
  last_ok_at: string | null;
  schema_migration: SchemaMigrationReading;
  sizes: StoreSizes | null;
}

export interface ReadClassCounts {
  granted: number;
  waited: number;
  refused: number;
}

export interface SourceRow {
  source_id: string;
  name: string;
  source_type: string;
  kind: 'pull' | 'push' | 'unknown';
  enabled: boolean;
  state: SourceRowState;
  reason?: string | null;
  poll_error_kind?: string | null;
  last_poll_at?: string | null;
  last_event_at?: string | null;
  lag_seconds?: number | null;
  events_per_min: number;
  receiver_restarts?: number | null;
  reads_granted_1h?: number | null;
  reads_waited_1h?: number | null;
  reads_refused_1h?: number | null;
  reads_by_class?: Record<string, ReadClassCounts> | null;
}

export interface CollectionReading {
  running: boolean;
  paused_reason:
    | 'kill_switch'
    | 'setup_incomplete'
    | 'demo'
    | 'polling_off'
    | 'background_off'
    | null;
  pull_sources: number;
  interval_seconds: number;
  last_pass_at: string | null;
}

export interface SourcesBlock {
  scope: HealthScope;
  total: number;
  enabled: number;
  failing: number;
  silent: number;
  retrying: number;
  reads_refused_sources_1h: number | null;
  events_per_min: number;
  events_24h: number;
  worst_last_event_seconds: number | null;
  collection: CollectionReading;
  rows: SourceRow[] | null;
  rows_total: number;
}

export interface ProviderRow {
  provider: string;
  channel: string;
  state: string;
  consecutive_failures: number;
  last_failure_class: string;
  last_success_at: string | null;
  last_failure_at: string | null;
}

export interface RoleCalls {
  role: string;
  calls: number;
  errors: number;
}

export interface CallStats {
  scope: HealthScope;
  window_minutes: number;
  calls: number;
  errors: number;
  capped: number;
  error_rate: number | null;
  latency_p50_ms: number | null;
  latency_p95_ms: number | null;
  by_role: RoleCalls[];
}

/**
 * Needs `models:read` and `cost:view`.
 */
export interface SpendFigures {
  today_usd: number | null;
  daily_fraction: number | null;
  daily_band: 'ok' | 'warn' | 'over' | null;
  month_usd: number | null;
  chat_today_usd: number | null;
}

/**
 * Needs `models:read`.
 */
export interface BudgetReading {
  scope: HealthScope;
  budget_enabled: boolean;
  on_exceed: string;
  daily_cap_usd: number | null;
  monthly_cap_usd: number | null;
  events_share: number | null;
  events_share_reached: boolean;
  events_share_reached_at: string | null;
  spend: SpendFigures | null;
}

export interface AiBlock {
  runtime_ready: boolean;
  runtime_provider: string | null;
  providers: ProviderRow[] | null;
  breaker_enforcing: boolean;
  breaker_open_keys: number;
  calls: CallStats;
  budget: BudgetReading | null;
}

export interface WorkerRow {
  id: string;
  state: WorkerState;
  paused_reason?: WorkerPausedReason | null;
  cadence: WorkerCadence;
  local_time?: string | null;
  zone?: string | null;
  last_attempt_at?: string | null;
  last_success_at?: string | null;
  next_run_at?: string | null;
  processed?: number | null;
  error?: string | null;
  scope: HealthScope;
}

export interface JobKindCount {
  kind: string;
  active: number;
  failed_24h: number;
}

export interface JobsReading {
  scope: HealthScope;
  readable: boolean;
  queued: number;
  running: number;
  succeeded_24h: number;
  partial_24h: number;
  failed_24h: number;
  cancelled_24h: number;
  oldest_queued_seconds: number | null;
  by_kind: JobKindCount[];
}

export interface InvestigationsReading {
  scope: HealthScope;
  queued: number;
  running: number;
  finished_recently: number;
  slots_in_use: number;
  slots_cap: number;
  oldest_queued_seconds: number | null;
}

export interface ChatReading {
  scope: HealthScope;
  turns_running: number;
  people: number;
  per_user_limit: number;
  global_limit: number;
  refused_global_15m: number;
  refused_person_15m: number;
}

export interface NotificationTypeCounts {
  type: NotificationType;
  sent: number;
  failed: number;
}

export interface NotificationsReading {
  scope: HealthScope;
  channels_enabled: number;
  window_minutes: number;
  sent: number;
  failed: number;
  by_type: NotificationTypeCounts[];
}

export interface BackgroundBlock {
  workers: WorkerRow[] | null;
  jobs: JobsReading;
  investigations: InvestigationsReading | null;
  chat: ChatReading;
  notifications: NotificationsReading;
}

export interface RealtimeBlock {
  scope: HealthScope;
  enabled: boolean;
  subscribers: number;
  max_subscribers: number;
  published_15m: number;
  dropped_15m: number;
  evicted_15m: number;
  history_topics: number;
  heartbeat_seconds: number;
}

export interface CacheFamily {
  family: CacheFamilyName;
  reads: number;
  hits: number;
}

export interface CacheReading {
  scope: HealthScope;
  backend: 'redis' | 'memory';
  configured: boolean;
  connected: boolean;
  reachable: boolean | null;
  ping_ms: number | null;
  reads_15m: number;
  hits_15m: number;
  errors_15m: number;
  hit_rate: number | null;
  memory_entries: number;
  memory_cap: number;
  families: CacheFamily[];
}

export interface EnrichmentReading {
  enabled: boolean;
  providers_on: number;
  providers_need_key: number;
  keyless_on: number;
}

export interface CachesBlock {
  cache: CacheReading;
  enrichment: EnrichmentReading;
}

/**
 * Needs `audit:view`; counts the real writer only (HEALTH-D12).
 */
export interface AuditBlock {
  scope: HealthScope;
  writes_15m: number;
  failed_15m: number;
  writes_1h: number;
  failed_1h: number;
  last_write_at: string | null;
  last_failure_at: string | null;
  failing_since: string | null;
  failed_since_start: number;
  view_rows_dropped: number;
}

export interface HealthHistory {
  window: 'hour' | 'day';
  step_seconds: number;
  started_at: string;
  end_at: string;
  series: Record<string, (number | null)[]>;
}

/**
 * `GET /api/health/runtime` (`settings:read`).
 */
export interface RuntimeHealth {
  schema_version: 1;
  summary: HealthSummary;
  demo_active: boolean;
  application: ApplicationBlock;
  store: StoreBlock;
  sources: SourcesBlock;
  ai: AiBlock;
  background: BackgroundBlock;
  realtime: RealtimeBlock;
  caches: CachesBlock;
  audit: AuditBlock | null;
  history: HealthHistory | null;
  restricted: HealthRestriction[];
}

export interface SupportProduct {
  version: string;
  release_channel: string;
  commit_sha: string;
  build_time: string | null;
  provenance_complete: boolean;
}

export interface SupportRuntime {
  python_version: string | null;
  python_implementation: string | null;
  libraries: Record<string, string>;
  platform: string;
  uptime_seconds: number;
  background_started: boolean;
  threads: number;
  asyncio_tasks: number;
  open_files: number | null;
  open_files_limit: number | null;
}

export interface SupportSection {
  id: string;
  state: string;
}

export interface SupportCheck {
  id: string;
  severity: string;
  since: string | null;
  since_basis: string | null;
}

export interface SupportUnknown {
  id: string;
}

export interface SupportVerdict {
  verdict: string;
  sections: SupportSection[];
  checks: SupportCheck[];
  unknowns: SupportUnknown[];
}

export interface SupportProcess {
  rss_bytes: number | null;
  peak_rss_bytes: number | null;
  limit_bytes: number | null;
  limit_source: string;
  cgroup_usage_bytes: number | null;
  cpu_percent_1m: number | null;
  cores: number | null;
  event_loop_p99_ms: number | null;
  event_loop_worst_ms: number | null;
  event_loop_samples: number;
  data_volume_free_fraction: number | null;
}

export interface SupportApi {
  window_minutes: number;
  requests: number;
  server_errors: number;
  client_errors: number;
  per_minute: number;
  server_error_fraction: number | null;
  latency_p50_ms: number | null;
  latency_p95_ms: number | null;
}

export interface SupportStoreSizes {
  cases: number | null;
  audit_rows: number | null;
  usage_rows: number | null;
  kv_documents: number | null;
  knowledge_chunks: number | null;
  approximate: boolean;
}

export interface SupportStore {
  backend: string;
  store_type: string;
  persistent: boolean;
  top_bar: string;
  reachable: boolean | null;
  latency_ms: number | null;
  latency_p95_ms_5m: number | null;
  slow_probes: number;
  probes: number;
  schema_migration: string;
  sizes: SupportStoreSizes | null;
}

export interface SupportSourceRow {
  n: number;
  source_type: string;
  kind: string;
  enabled: boolean;
  state: string;
  poll_error_kind: string | null;
  lag_seconds: number | null;
  events_per_min: number;
  reads_granted_1h: number | null;
  reads_waited_1h: number | null;
  reads_refused_1h: number | null;
}

export interface SupportSources {
  total: number;
  enabled: number;
  failing: number;
  silent: number;
  retrying: number;
  reads_refused_sources_1h: number | null;
  events_per_min: number;
  events_24h: number;
  worst_last_event_seconds: number | null;
  collection_running: boolean;
  collection_paused_reason: string | null;
  interval_seconds: number;
  rows: SupportSourceRow[] | null;
}

export interface SupportProvider {
  provider: string;
  channel: string;
  state: string;
  consecutive_failures: number;
  last_failure_class: string | null;
}

export interface SupportRoleCalls {
  role: string;
  calls: number;
  errors: number;
}

export interface SupportCalls {
  window_minutes: number;
  calls: number;
  errors: number;
  capped: number;
  error_rate: number | null;
  latency_p50_ms: number | null;
  latency_p95_ms: number | null;
  by_role: SupportRoleCalls[];
}

export interface SupportBudget {
  budget_enabled: boolean;
  on_exceed: string;
  events_share_reached: boolean;
}

export interface SupportSpend {
  daily_band: string | null;
  daily_fraction: number | null;
}

export interface SupportAi {
  runtime_ready: boolean;
  providers: SupportProvider[] | null;
  breaker_enforcing: boolean;
  breaker_open_keys: number;
  calls: SupportCalls;
  budget: SupportBudget | null;
  spend: SupportSpend | null;
}

export interface SupportWorker {
  id: string;
  state: string;
  paused_reason: string | null;
  cadence: string;
  failing: boolean;
}

export interface SupportJobs {
  readable: boolean;
  queued: number;
  running: number;
  succeeded_24h: number;
  partial_24h: number;
  failed_24h: number;
  cancelled_24h: number;
  oldest_queued_seconds: number | null;
}

export interface SupportInvestigations {
  queued: number;
  running: number;
  finished_recently: number;
  slots_in_use: number;
  slots_cap: number;
  oldest_queued_seconds: number | null;
}

export interface SupportChat {
  turns_running: number;
  people: number;
  per_user_limit: number;
  global_limit: number;
  refused_global_15m: number;
  refused_person_15m: number;
}

export interface SupportNotificationType {
  type: string;
  sent: number;
  failed: number;
}

export interface SupportNotifications {
  channels_enabled: number;
  window_minutes: number;
  sent: number;
  failed: number;
  by_type: SupportNotificationType[];
}

export interface SupportBackground {
  workers: SupportWorker[] | null;
  jobs: SupportJobs;
  investigations: SupportInvestigations | null;
  chat: SupportChat;
  notifications: SupportNotifications;
}

export interface SupportRealtime {
  enabled: boolean;
  subscribers: number;
  max_subscribers: number;
  published_15m: number;
  dropped_15m: number;
  evicted_15m: number;
  history_topics: number;
  heartbeat_seconds: number;
}

export interface SupportCacheFamily {
  family: string;
  reads: number;
  hits: number;
}

export interface SupportEnrichment {
  enabled: boolean;
  providers_on: number;
  providers_need_key: number;
  keyless_on: number;
}

export interface SupportCaches {
  backend: string;
  configured: boolean;
  connected: boolean;
  reachable: boolean | null;
  hit_rate: number | null;
  families: SupportCacheFamily[];
  enrichment: SupportEnrichment;
}

export interface SupportAudit {
  writes_15m: number;
  failed_15m: number;
  writes_1h: number;
  failed_1h: number;
  failed_since_start: number;
  view_rows_dropped: number;
}

/**
 * `GET /api/health/runtime/support` (Copy diagnostics, health SPEC 5.7).
 */
export interface HealthSupportSummary {
  schema: 1;
  generated_at: string;
  instance: string;
  demo_active: boolean;
  product: SupportProduct;
  runtime: SupportRuntime;
  verdict: SupportVerdict;
  process: SupportProcess;
  api: SupportApi;
  store: SupportStore;
  sources: SupportSources;
  ai: SupportAi;
  background: SupportBackground;
  realtime: SupportRealtime;
  caches: SupportCaches;
  audit: SupportAudit | null;
  redactions: number;
}

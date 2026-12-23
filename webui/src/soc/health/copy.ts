/**
 * Health (Round 20, HEALTH SPEC 6 and HEALTH-D26): every word the Health page shows, and the
 * builders of each check's title and detail from its `id` and typed `args`.
 *
 * The server also sends `title` and `detail` sentences with times in UTC; they serve API
 * clients and the Help Center, and the Console never shows them. Here every time is formatted
 * by the viewer's own time formatters (`useTimeFormat`, the viewer's zone, the zone printed),
 * every byte count, duration and fraction by `format.ts`, and the words follow the server's
 * catalogue (health SPEC 4.8.2) so the two never disagree in meaning.
 *
 * Every argument is a number, a closed token or an ISO time, except `sources_failing.reason`,
 * a code-built sentence from the source checks; it is shown as text only (#9).
 */
import type { BoundTimeFormat } from '@/soc/appearance';
import type {
  CacheFamilyName,
  HealthArg,
  HealthCheck,
  HealthCheckId,
  HealthRestriction,
  HealthSectionId,
  HealthSectionStateWord,
  HealthSeverity,
  HealthUnknownId,
  HealthVerdict,
  NotificationType,
  SourceRowState,
  StoreTopBar,
  WorkerCadence,
  WorkerPausedReason,
  WorkerState,
} from '@/lib/types-health';

import { providerLabel } from '@/lib/provider-labels';

import { formatBytes, formatDuration, formatMs, formatPercent } from './format';

/* ------------------------------------------------------------------ the page -- */

export const HEALTH_COPY = {
  checking: 'Checking health',
  checkingDescription: "Reading this server's figures.",
  readFailedTitle: 'Could not read health',
  readFailedNetwork:
    "The backend did not answer. If this lasts, check the top bar's status and the backend's logs.",
  readFailedUnavailable: 'Health could not be assembled. The backend recorded the error.',
  tryAgain: 'Try again',
  refreshFailed: 'Refresh failed · figures from',
  plannedUpdate: 'Reconnecting after a planned update. Figures will return when the backend is back.',
  checked: 'Checked',
  trendWindow: 'Trend window',
  hour: 'Hour',
  day: 'Day',
  copyDiagnostics: 'Copy diagnostics',
  copied: 'Copied',
  copiedStatus: 'Diagnostics copied.',
  copyFailed: 'Could not build the diagnostics. Try again.',
  copyDialogHelp:
    'Select the text and copy it with your keyboard. It holds no keys, addresses, names or case data.',
  close: 'Close',
  statusHeading: 'Status',
  notes: 'Notes',
  notMeasured: 'Not measured',
  // Review DEMO-4: the budget gate reads the real ledger, never the Demo's, so the AI budget
  // and spend rows are the real server's; the Demo's simulated spend is on the Cost page.
  demoNotice:
    "Sources, model calls and investigations are the Demo's; its simulated spend is on the Cost page. The AI budget and spend, the server, store, API, cache, notifications and audit figures are real.",
  restart: (time: string) => `This server restarted at ${time}; figures marked This process start again.`,
  secondProcessTitle: 'More than one backend process is answering',
  secondProcessDetail:
    'Figures marked This process differ between them, and refreshes alternate between them. The supported runtime is one backend process.',
  verdictChanged: (verdict: string) => `Health changed to ${verdict}.`,
  hiddenForRole: 'Hidden for your role',
  stripLabel: 'Health by subsystem',
  noSourcesTitle: 'No sources yet',
  noSourcesBody: 'Add a source to start collecting.',
  addSource: 'Add a source',
  sourcesNeedAccess: 'The source list needs access to Sources.',
  workersNeedAccess: 'The worker list needs access to Automation.',
  noWorkers: 'No background workers in this process.',
  groupsFailedTitle: 'Could not show the figures',
  groupsFailedBody: 'This part of the Console did not load. Reload the page to try again.',
  noProviderCalls: 'No calls to a real provider yet',
  noProviderCallsDemo: "No calls to a real provider (the Demo's calls are simulated)",
  neverPolled: 'Never polled',
  noEventYet: 'No event yet',
} as const;

/* -------------------------------------------------------------- vocabularies -- */

export const VERDICT_WORDS: Record<HealthVerdict, string> = {
  healthy: 'Healthy',
  degraded: 'Degraded',
  unhealthy: 'Unhealthy',
};

export const SEVERITY_WORDS: Record<HealthSeverity, string> = {
  unhealthy: 'Failed',
  degraded: 'Needs attention',
  note: 'Note',
};

export const STATE_WORDS: Record<HealthSectionStateWord, string> = {
  ok: 'OK',
  attention: 'Needs attention',
  failed: 'Failed',
  not_measured: 'Not measured',
  hidden: 'Hidden',
};

/** The group titles (`h3`), in page order. */
export const SECTION_TITLES: Record<HealthSectionId, string> = {
  application: 'Application',
  store: 'State store',
  sources: 'Log sources and collection',
  ai: 'AI and models',
  background: 'Background work',
  realtime: 'Live updates',
  caches: 'Caches and enrichment',
  audit: 'Audit trail',
};

/** The subsystem strip's short tile labels. */
export const SECTION_SHORT: Record<HealthSectionId, string> = {
  application: 'Application',
  store: 'State store',
  sources: 'Sources',
  ai: 'AI and models',
  background: 'Background work',
  realtime: 'Live updates',
  caches: 'Caches',
  audit: 'Audit trail',
};

/** Each group's caption: where its figures come from (HEALTH-D13). */
export const SECTION_CAPTIONS: Record<HealthSectionId, string> = {
  application: 'This process',
  store: 'Shared by every process',
  sources: 'Configuration shared; collection by this process',
  ai: 'Calls by this process, last hour; budget from the shared ledger',
  background: 'Jobs shared; workers, investigations, chat and notifications by this process',
  realtime: 'This process',
  caches: 'This process',
  audit: 'Writes by this process',
};

/** Labels of the figures that could not be measured. */
export const UNKNOWN_LABELS: Record<HealthUnknownId, string> = {
  'process.memory': 'Memory',
  'process.memory_limit': 'Memory limit',
  'process.cpu': 'Processor',
  'process.open_files': 'Open files',
  'process.data_volume': 'Data volume',
  event_loop: 'Event loop delay',
  'api.requests': 'API requests',
  'store.probe': 'Store status',
  'store.sizes': 'Store sizes',
  'sources.read': 'Source figures',
  'sources.rows': 'Source list',
  'sources.read_limiter': 'Source reads',
  'ai.readiness': 'Investigation runtime',
  'ai.providers': 'Model providers',
  'ai.budget': 'AI budget',
  'background.workers': 'Background workers',
  'background.jobs': 'Jobs',
  'background.notifications': 'Notifications',
  'caches.ping': 'Cache server',
  history: 'Trends',
};

/** The words of "Hidden for your role: …" (HEALTH SPEC 6.5.9). */
export const RESTRICTION_WORDS: Record<HealthRestriction, string> = {
  source_rows: 'Source list',
  providers: 'Model providers',
  budget: 'AI budget',
  spend: 'AI spend',
  investigations: 'Investigations',
  workers: 'Background workers',
  audit: 'Audit trail',
  runtime_versions: 'Interpreter and library versions',
};

/** Worker labels (HEALTH SPEC 6.5.5); an unknown id is humanised. */
export const WORKER_LABELS: Record<string, string> = {
  poller: 'Log collection',
  job_runner: 'Background jobs runner',
  update_audit_reconciler: 'Update audit replay',
  loop_lag_monitor: 'Event loop monitor',
  health_sampler: 'Health sampler',
  threshold_tuner: 'Threshold tuning',
  campaign_correlation: 'Campaign correlation',
  baseline_producer: 'Baselines',
  batch_jobs: 'Batch model jobs',
  daily_event_review: 'Daily event review',
};

/** A worker's label: its known name, else its id humanised ("hunt_digest" reads "Hunt digest"). */
export function workerLabel(id: string | null | undefined): string {
  const key = String(id ?? '');
  const known = WORKER_LABELS[key];
  if (known) return known;
  const text = key.replace(/_/g, ' ').trim() || 'worker';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const WORKER_STATE_WORDS: Record<WorkerState, string> = {
  running: 'Running',
  paused: 'Paused',
  off: 'Off',
  failing: 'Failing',
  stopped: 'Stopped',
  not_started: 'Not started',
};

export const PAUSED_REASON_WORDS: Record<WorkerPausedReason, string> = {
  demo: 'Demo mode',
  setup: 'Setup is not finished',
  kill_switch: 'The kill switch is on',
  owner_lost: 'Its owner can no longer run it',
  manual: 'Manual schedule',
};

export const CADENCE_WORDS: Record<WorkerCadence, string> = {
  nightly: 'Nightly',
  daily: 'Daily',
  weekly: 'Weekly',
  hourly: 'Hourly',
  on_ingest: 'With each collection pass',
  continuous: 'Continuous',
  manual: 'Manual',
  other: 'Custom schedule',
};

export const SOURCE_STATE_WORDS: Record<SourceRowState, string> = {
  collecting: 'Collecting',
  waiting: 'Waiting for first poll',
  failing: 'Failing',
  silent: 'Quiet',
  off: 'Off',
  paused: 'Paused',
  receiving: 'Receiving',
  not_started: 'Not started',
  retrying: 'Restarting',
  stopped: 'Stopped',
};

export const NOTIFICATION_TYPE_WORDS: Record<NotificationType, string> = {
  email: 'Email',
  resend: 'Resend',
  webhook: 'Webhook',
  slack: 'Slack',
  teams: 'Teams',
  pagerduty: 'PagerDuty',
  telegram: 'Telegram',
  other: 'Other',
};

export const CACHE_FAMILY_WORDS: Record<CacheFamilyName, string> = {
  enrichment: 'enrichment',
  notifications: 'notifications',
  other: 'other',
};

/** The top bar pill's own words (HEALTH-D33). */
export const TOP_BAR_WORDS: Record<StoreTopBar, string> = {
  healthy: 'Healthy',
  degraded: 'Degraded',
  in_memory: 'In-memory store',
  unreachable: 'State store unreachable',
};

export const BACKEND_WORDS: Record<'postgres' | 'sqlite' | 'elasticsearch', string> = {
  postgres: 'PostgreSQL',
  sqlite: 'SQLite',
  elasticsearch: 'Elasticsearch',
};

/** A provider channel as the page writes it: "completions", "embeddings". */
export function channelWord(channel: string): string {
  if (channel === 'completion') return 'completions';
  if (channel === 'embedding') return 'embeddings';
  return channel;
}

/** A provider state in words, with its run of failures. */
export function providerStateWord(state: string, failures: number): string {
  switch (state) {
    case 'ok':
      return 'OK';
    case 'unauthenticated':
      return `Rejecting its key (${failures} in a row)`;
    case 'quota_exhausted':
      return `Quota used up (${failures} in a row)`;
    case 'unavailable':
      return `Not answering (${failures} in a row)`;
    case 'unsupported':
      return `Not supported (${failures} in a row)`;
    default:
      return 'Unknown';
  }
}

/* ------------------------------------------------------------ check sentences -- */

/** What a sentence builder may read besides the check: the viewer's time formatters. */
export interface CheckCopyContext {
  t: BoundTimeFormat;
  /** Now, in epoch milliseconds (injectable for tests). */
  now?: number;
}

/** Neutral titles of the problems whose whole check a grant withholds (HEALTH-D9). */
export const NEUTRAL_TITLES: Partial<Record<HealthCheckId, string>> = {
  audit_failing: 'Audit writes need attention',
  worker_failing: 'A background worker needs attention',
  budget_reached: 'The AI budget needs attention',
};

type Args = Record<string, HealthArg>;

const int = (a: Args, key: string): number => {
  const v = a[key];
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0;
};
const num = (a: Args, key: string): number | null => {
  const v = a[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};
const str = (a: Args, key: string): string | null => {
  const v = a[key];
  return typeof v === 'string' && v ? v : null;
};
const grouped = (n: number) => n.toLocaleString('en-GB');
const count = (n: number, one: string, many: string) => (n === 1 ? one : many.replace('{n}', grouped(n)));

/**
 * Round 21 (FIX-D13): the background steps allowed to fail, in the server's catalogue order
 * (`engine/fail_open.py` `LABELS`; the contract test pins the two). Adding a step means adding
 * it there, to `CHECK_ARGS["steps_skipped"]` and here, in one change.
 */
export const STEP_LABELS: Readonly<Record<string, string>> = {
  event_drain_read: 'Reading event cases that wait for budget room',
  future_count_read: 'Counting events dated in the future',
  rule_scope_read: "Listing a source's indices for a rule filter",
};

/** "OpenAI completions" (the provider's display name, review CX-10), or "A provider" when the
 * viewer may not read the provider. */
const providerName = (a: Args) => {
  const provider = str(a, 'provider');
  const channel = str(a, 'channel');
  return provider ? `${providerLabel(provider)}${channel ? ` ${channelWord(channel)}` : ''}` : 'A provider';
};
/** The provider's display name ("OpenAI"), else `fallback`. */
const providerOr = (a: Args, fallback: string) => {
  const provider = str(a, 'provider');
  return provider ? providerLabel(provider) : fallback;
};
const usd = (n: number) => `$${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The next 00:00 UTC after `now`, when the daily AI budget resets. */
export function nextUtcMidnight(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

type Builder = (a: Args, ctx: CheckCopyContext) => string;

const TITLES: Record<HealthCheckId, Builder> = {
  store_unreachable: () => 'The state store is not answering',
  schema_migration_failed: () => 'The database upgrade did not finish',
  audit_failing: () => 'Audit rows are not being saved',
  collection_stopped: () => 'Log collection has stopped',
  memory_critical: () => 'Memory is nearly used up',
  disk_critical: () => 'The data volume is nearly full',
  loop_stalled: () => 'The server is stalling',
  store_in_memory: () => 'State is kept in memory',
  store_slow: () => 'The state store is slow',
  ai_not_ready: () => 'Investigations cannot call a model',
  provider_unauthenticated: () => 'A model provider is rejecting its key',
  provider_quota: () => "A model provider's quota is used up",
  provider_unavailable: () => 'A model provider is not answering',
  model_errors_high: () => 'Most model calls are failing',
  knowledge_empty: () => 'The knowledge corpus is empty',
  knowledge_refused: () => 'A knowledge rebuild was refused',
  sources_failing: (a) =>
    count(int(a, 'count'), '1 source is failing to collect', '{n} sources are failing to collect'),
  sources_silent: (a) => count(int(a, 'count'), '1 source has gone quiet', '{n} sources have gone quiet'),
  receivers_retrying: (a) =>
    count(int(a, 'count'), '1 receiver is restarting', '{n} receivers are restarting'),
  worker_failing: (a) => `${workerLabel(str(a, 'worker'))} is failing`,
  budget_reached: () => "Today's AI budget is spent",
  cache_unreachable: () => 'The cache server is not answering',
  memory_high: () => 'Memory is running high',
  disk_low: () => 'The data volume is running low',
  loop_lagging: () => 'The server is slow to respond',
  files_high: () => 'Open files are near the limit',
  jobs_unreadable: () => 'Background jobs cannot be read',
  live_updates_full: () => 'Live updates are at capacity',
  api_errors_high: () => 'The API is returning server errors',
  notifications_failing: () => 'Notifications are failing',
  demo_on: () => 'Demo mode is on',
  kill_switch_on: () => 'The kill switch is on',
  polling_off: () => 'Polling is off',
  setup_incomplete: () => 'Setup is not finished',
  background_off: () => 'Background work is off in this process',
  cache_memory_only: () => 'No cache server is configured',
  budget_warning: (a) => `AI spend has passed ${formatPercent(num(a, 'fraction'))} of today's budget`,
  events_share_reached: () => 'Event investigations reached their share of the budget',
  chat_busy: (a) =>
    int(a, 'refused') > 0
      ? count(int(a, 'refused'), '1 chat question was turned away', '{n} chat questions were turned away')
      : 'Chat is at capacity',
  live_updates_dropped: () => 'Some live updates were dropped',
  investigations_waiting: () => 'Investigations are waiting for a slot',
  jobs_failed: (a) =>
    count(
      int(a, 'count'),
      '1 background job failed in the last 24 hours',
      '{n} background jobs failed in the last 24 hours',
    ),
  build_unstamped: () => 'This build is not fully stamped',
  breaker_open: (a) =>
    count(int(a, 'count'), 'The circuit breaker is open for 1 model key', 'The circuit breaker is open for {n} model keys'),
  source_reads_refused: (a) =>
    count(
      int(a, 'count'),
      'Reads from 1 source were turned away in the last hour',
      'Reads from {n} sources were turned away in the last hour',
    ),
  steps_skipped: (a) =>
    count(
      int(a, 'count'),
      '1 background step failed and was skipped in the last hour',
      '{n} background steps failed and were skipped in the last hour',
    ),
};

const DETAILS: Record<HealthCheckId, Builder> = {
  store_unreachable: (a, { t }) => {
    const head = 'Cases, audit rows and settings cannot be saved until it answers.';
    const last = str(a, 'last_ok_at');
    return last
      ? `${head} It last answered at ${t.dayTime(last)}.`
      : `${head} It has not answered since this server started.`;
  },
  schema_migration_failed: () =>
    'Approvals and supervised updates cannot record their audit rows. Run the statements shown under State store, then restart the backend.',
  audit_failing: (a, { t }) => {
    const last = str(a, 'last_write_at');
    return `${count(int(a, 'failed'), '1 audit write failed', '{n} audit writes failed')} in the last 15 minutes and none has been saved since ${
      last ? t.dayTime(last) : 'this server started'
    }. Check the state store.`;
  },
  collection_stopped: () => 'Polling is on, but the collection loop is not running. Restart the backend.',
  memory_critical: (a) =>
    `This server uses ${formatBytes(num(a, 'rss_bytes'))} of its ${formatBytes(num(a, 'limit_bytes'))} limit. Restart the backend or raise its memory limit.`,
  disk_critical: (a) =>
    `${formatBytes(num(a, 'free_bytes'))} free of ${formatBytes(num(a, 'total_bytes'))}. Exports stop, and a SQLite store stops saving, when it is full. Free space on the data volume or move job artifacts.`,
  loop_stalled: (a) =>
    `The event loop ran up to ${formatMs(num(a, 'p99_ms'))} late, in two separate minutes. Chat answers, live updates and receivers stall with it. Restart the backend if it lasts.`,
  store_in_memory: () =>
    'Cases, audit rows and settings are lost when the backend restarts. Set the state backend to PostgreSQL or Elasticsearch.',
  store_slow: (a) =>
    `${int(a, 'slow')} of its last ${int(a, 'probes')} answers took over 1 s; the slowest took ${formatMs(num(a, 'slowest_ms'))}.`,
  ai_not_ready: (a) =>
    `There is no usable key for ${providerOr(a, 'the investigation model')}. Cases go to a person until one is added.`,
  provider_unauthenticated: (a) =>
    `${providerName(a)} refused the last ${int(a, 'failures')} calls as unauthenticated. No case closes on a failed call.`,
  provider_quota: (a) => `${providerName(a)} refused the last ${int(a, 'failures')} calls for quota or rate limits.`,
  provider_unavailable: (a) => `${providerName(a)} failed the last ${int(a, 'failures')} calls.`,
  model_errors_high: (a) =>
    `${grouped(int(a, 'errors'))} of ${grouped(int(a, 'calls'))} model calls failed in the last 15 minutes.`,
  knowledge_empty: () =>
    'Investigations run without runbook, ATT&CK or precedent context, and automatic closes cannot happen.',
  knowledge_refused: () => 'The last rebuild would have emptied the corpus, so the existing corpus was kept.',
  sources_failing: (a) => {
    const reason = str(a, 'reason');
    return reason ? `The first reason: ${reason}` : 'Open Sources for the reasons.';
  },
  sources_silent: () => 'No events have arrived for longer than usual.',
  receivers_retrying: () => 'It stopped with an error and is trying again.',
  worker_failing: (a, { t }) => {
    const attempt = str(a, 'last_attempt_at');
    const success = str(a, 'last_success_at');
    const head = `Its last pass failed at ${attempt ? t.dayTime(attempt) : 'an unknown time'}.`;
    return success
      ? `${head} Its last success was ${t.dayTime(success)}.`
      : `${head} It has not succeeded since this server started.`;
  },
  budget_reached: (a, { t, now }) => {
    const reset = nextUtcMidnight(now ?? Date.now());
    const cap = num(a, 'cap_usd');
    return `${cap !== null ? `The daily budget is ${usd(cap)}. ` : ''}New investigations go to a person until it resets at ${t.clock(reset, { seconds: false })} ${t.label(reset)}. Chat is outside the budget.`;
  },
  cache_unreachable: (a) =>
    str(a, 'form') === 'never_connected'
      ? "Enrichment results and notification de-duplication use this server's memory until the backend restarts with the cache server reachable."
      : `${count(int(a, 'errors'), '1 cache read failed', '{n} cache reads failed')} in the last 15 minutes; each fell back to this server's memory.`,
  memory_high: (a) =>
    `This server uses ${formatBytes(num(a, 'rss_bytes'))} of its ${formatBytes(num(a, 'limit_bytes'))} limit.`,
  disk_low: (a) => `${formatBytes(num(a, 'free_bytes'))} free of ${formatBytes(num(a, 'total_bytes'))}.`,
  loop_lagging: (a) => `The event loop ran up to ${formatMs(num(a, 'p99_ms'))} late, in two separate minutes.`,
  files_high: (a) => `${grouped(int(a, 'open'))} of ${grouped(int(a, 'limit'))} file handles are open.`,
  jobs_unreadable: () => 'The jobs registry did not answer, so queued jobs may not start.',
  live_updates_full: (a) =>
    `${count(int(a, 'evicted'), '1 browser was', '{n} browsers were')} disconnected in the last 15 minutes because ${grouped(int(a, 'max'))} were already connected.`,
  api_errors_high: (a) =>
    `${grouped(int(a, 'server_errors'))} of ${grouped(int(a, 'requests'))} requests failed with a server error in the last 15 minutes.`,
  notifications_failing: (a) =>
    `${grouped(int(a, 'failed'))} of ${grouped(int(a, 'sent'))} notifications failed in the last hour. Check the channels in Alerting and notifications.`,
  demo_on: () => "Sources, model calls and investigations shown here are the Demo's.",
  kill_switch_on: () => 'Automated investigation is stopped. Manual investigation still works.',
  polling_off: () => 'Pull sources are not collected. Push receivers still receive.',
  setup_incomplete: () => 'Collection and scheduled work start once setup is finished.',
  background_off: () => 'Collection, receivers, scheduled work and trends do not run in this process.',
  cache_memory_only: () => 'This server keeps its cache in memory, and a restart empties it.',
  budget_warning: () => 'Investigations continue until the budget is spent.',
  events_share_reached: () => 'Event clusters wait in Active until tomorrow; alerts are still investigated.',
  chat_busy: (a) =>
    int(a, 'refused') > 0
      ? `The limit of ${grouped(int(a, 'limit'))} answers at once was reached in the last 15 minutes.`
      : 'New questions wait until an answer finishes.',
  live_updates_dropped: (a) =>
    `${count(int(a, 'dropped'), '1 update was', '{n} updates were')} dropped for slow browsers in the last 15 minutes; those browsers reloaded their data.`,
  investigations_waiting: (a) =>
    `The oldest has waited ${formatDuration(num(a, 'wait_seconds'))}. ${int(a, 'in_use')} of ${int(a, 'cap')} slots are in use.`,
  jobs_failed: () => 'Open Jobs for the reasons.',
  build_unstamped: () => 'Its commit or build time is unknown, so supervised updates refuse it.',
  breaker_open: () => 'It is advisory unless enforcement is on; enforced, calls on those keys go to a person.',
  source_reads_refused: () =>
    'The source was busy with other reads; chat, investigations and the daily review each keep a share.',
  steps_skipped: (a) =>
    [
      'Work carried on without them.',
      ...Object.entries(STEP_LABELS)
        .filter(([name]) => int(a, name) > 0)
        .map(([name, label]) => `${label}: ${grouped(int(a, name))}.`),
      'The backend log has each error.',
    ].join(' '),
};

/** Whether the page has a sentence builder for `id` (a contract test reads every id). */
export function hasCheckCopy(id: string): id is HealthCheckId {
  return id in TITLES && id in DETAILS;
}

/** A check's title in the viewer's words; a withheld problem keeps its section's neutral title. */
export function checkTitle(check: Pick<HealthCheck, 'id' | 'args' | 'withheld'>, ctx: CheckCopyContext): string {
  if (!hasCheckCopy(check.id)) return 'A check needs attention';
  if (check.withheld && NEUTRAL_TITLES[check.id]) return NEUTRAL_TITLES[check.id] as string;
  return TITLES[check.id](check.args ?? {}, ctx);
}

/**
 * A check's detail in the viewer's words. A withheld check's detail is "Open {page} for the
 * detail." when the viewer may open the page (`openPage`), else nothing: its arguments were
 * withheld, so the sentence that would carry them is not built.
 */
export function checkDetail(
  check: Pick<HealthCheck, 'id' | 'args' | 'withheld'>,
  ctx: CheckCopyContext,
  openPage?: string | null,
): string {
  if (!hasCheckCopy(check.id)) return '';
  if (check.withheld) return openPage ? `Open ${openPage} for the detail.` : '';
  return DETAILS[check.id](check.args ?? {}, ctx);
}

/** "Since {time}" for a data onset, "Noticed {time}" for an observed one. */
export function sinceLine(
  check: Pick<HealthCheck, 'since' | 'since_basis'>,
  t: BoundTimeFormat,
): string | null {
  if (!check.since) return null;
  return `${check.since_basis === 'observed' ? 'Noticed' : 'Since'} ${t.dayTime(check.since)}`;
}

/** An unknown's reason as a clause: "did not answer within 3 seconds". */
export function reasonClause(reason: string): string {
  const text = reason.trim().replace(/\.$/, '');
  if (!text) return 'not available';
  // Keep a leading acronym or name as written ("ATT&CK", "UTC"); lower the first word only.
  return /^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

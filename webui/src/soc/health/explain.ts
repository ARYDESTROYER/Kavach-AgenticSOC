/**
 * Health (Round 20): the explanations behind the page's figures, for the Explain kit
 * (`@/design-system/explain`): the verdict, each section's state word, and the computed row
 * figures (event loop delay, the API, the store's response time, the cache hit rate, memory
 * and the data volume). Each says its window, the threshold that would turn it into Needs
 * attention or Failed, and how it was rounded.
 *
 * The thresholds mirror the server's documented constants in `engine/health_assess.py`
 * (health SPEC 4.8.1); `__tests__/explain.contract.test.ts` reads them from there, so a
 * change on either side fails a test. Plain text over numbers only (#9). Lazy only.
 */
import type { Explanation, ExplanationInput, ExplanationStep } from '@/lib/explain/types';
import type {
  ApiReading,
  CacheReading,
  CallStats,
  DiskReading,
  EventLoopReading,
  HealthSectionId,
  HealthSectionStateWord,
  ProcessMemory,
  RuntimeHealth,
  StoreBlock,
} from '@/lib/types-health';

import { SECTION_TITLES, STATE_WORDS, VERDICT_WORDS } from './copy';
import { formatBytes, formatCount, formatMs, formatPercent, formatRate, formatShare } from './format';

/** The server's thresholds (health SPEC 4.8.1), pinned to `health_assess.py` by a test. */
export const HEALTH_THRESHOLDS = {
  LOOP_DEGRADED_MS: 250,
  LOOP_UNHEALTHY_MS: 2000,
  MEMORY_DEGRADED_FRACTION: 0.8,
  MEMORY_UNHEALTHY_FRACTION: 0.9,
  MEMORY_CLEAR_MARGIN: 0.02,
  DISK_DEGRADED_FRACTION: 0.1,
  DISK_DEGRADED_BYTES: 5 * 1024 ** 3,
  DISK_UNHEALTHY_FRACTION: 0.02,
  DISK_UNHEALTHY_BYTES: 512 * 1024 ** 2,
  DISK_UNHEALTHY_SMALL_FRACTION: 0.2,
  FILES_DEGRADED_FRACTION: 0.8,
  STORE_SLOW_MS: 1000,
  STORE_SLOW_MIN: 3,
  STORE_SLOW_WINDOW: 10,
  STORE_SLOW_MIN_PROBES: 5,
  MODEL_ERRORS_MIN_CALLS: 5,
  MODEL_ERRORS_RATE: 0.5,
  API_ERRORS_MIN_REQUESTS: 20,
  API_ERRORS_RATE: 0.05,
  NOTIFY_FAILING_MIN_SENDS: 2,
  NOTIFY_FAILING_RATE: 0.5,
  AUDIT_FAILING_MIN: 3,
  CACHE_ERRORS_MIN: 3,
  RECEIVER_RETRY_SECONDS: 60,
} as const;

const T = HEALTH_THRESHOLDS;
const pct = (f: number) => `${Math.round(f * 100)}%`;
const SOURCE = 'this reading';
const ROUNDING_MS = 'Milliseconds to the whole number; one decimal of a second from 1 s.';

function input(key: string, label: string, value: string, source = SOURCE): ExplanationInput {
  return { key, label, value, source };
}

function step(label: string, expression: string, result: string): ExplanationStep {
  return { label, expression, result };
}

function base(
  metric: string,
  title: string,
  value: number | string | null,
  display: string,
  summary: string,
  formula: string,
  inputs: ExplanationInput[],
  extra: Partial<Explanation> = {},
): Explanation {
  return {
    metric,
    title,
    value,
    display,
    summary,
    formula,
    inputs,
    steps: [],
    provenance: 'server_computed',
    provenanceNote: 'Computed by this server for this reading, refreshed every 15 seconds.',
    caveats: [],
    ...extra,
  };
}

/* ------------------------------------------------------------------ verdict -- */

/** The verdict: the worst severity among the checks that hold. */
export function explainVerdict(health: RuntimeHealth): Explanation {
  const checks = health.summary.checks;
  const unhealthy = checks.filter((c) => c.severity === 'unhealthy').length;
  const degraded = checks.filter((c) => c.severity === 'degraded').length;
  const notes = checks.length - unhealthy - degraded;
  const word = VERDICT_WORDS[health.summary.verdict];
  return base(
    'health_verdict',
    'Verdict',
    health.summary.verdict,
    word,
    `Unhealthy when a check that stops a part holds, Degraded when one that slows or limits a part holds, else Healthy. Now ${formatCount(unhealthy)} unhealthy, ${formatCount(degraded)} degraded; notes never change it.`,
    'worst severity among the problems that hold (notes excluded)',
    [
      input('unhealthy', 'Problems that stop a part', formatCount(unhealthy)),
      input('degraded', 'Problems that slow or limit a part', formatCount(degraded)),
      input('notes', 'Notes', formatCount(notes)),
      input('unknowns', 'Not measured', formatCount(health.summary.unknowns.length)),
    ],
    {
      steps: [step('Worst severity', `${unhealthy} unhealthy, ${degraded} degraded`, word)],
      caveats: [
        'Most checks hold only after two readings agree (10 s to 60 s apart), so one spike does not change the verdict.',
        'A part that could not be measured is listed under Not measured; it does not change the verdict.',
        'Problems whose detail your role cannot read still count, with their figures withheld.',
      ],
    },
  );
}

/* ----------------------------------------------------------------- sections -- */

/** What turns each section to Needs attention or Failed (health SPEC 4.8.2). */
export const SECTION_RULES: Record<HealthSectionId, { failed: string[]; attention: string[] }> = {
  application: {
    failed: [
      `memory at or over ${pct(T.MEMORY_UNHEALTHY_FRACTION)} of its limit`,
      `the data volume under ${pct(T.DISK_UNHEALTHY_FRACTION)} free, or under ${formatBytes(T.DISK_UNHEALTHY_BYTES)} and ${pct(T.DISK_UNHEALTHY_SMALL_FRACTION)}`,
      `the event loop p99 at or over ${formatMs(T.LOOP_UNHEALTHY_MS)} in two separate minutes`,
    ],
    attention: [
      `memory at or over ${pct(T.MEMORY_DEGRADED_FRACTION)} of its limit`,
      `the data volume under ${pct(T.DISK_DEGRADED_FRACTION)} and under ${formatBytes(T.DISK_DEGRADED_BYTES)} free`,
      `the event loop p99 at or over ${formatMs(T.LOOP_DEGRADED_MS)} in two separate minutes`,
      `open files at or over ${pct(T.FILES_DEGRADED_FRACTION)} of the limit`,
      `${pct(T.API_ERRORS_RATE)} or more server errors over at least ${T.API_ERRORS_MIN_REQUESTS} requests in 15 minutes`,
    ],
  },
  store: {
    failed: ['the last two read probes failed', 'the database upgrade did not finish'],
    attention: [
      'state kept in memory',
      `${T.STORE_SLOW_MIN} of the last ${T.STORE_SLOW_WINDOW} probes took ${formatMs(T.STORE_SLOW_MS)} or more (at least ${T.STORE_SLOW_MIN_PROBES} recorded)`,
    ],
  },
  sources: {
    failed: ['polling is on but the collection loop is not running'],
    attention: [
      "a source's last two polls failed",
      'a source has been quiet past its own threshold',
      `a receiver has been restarting for ${T.RECEIVER_RETRY_SECONDS} s or more`,
    ],
  },
  ai: {
    failed: [],
    attention: [
      'investigations cannot call a model',
      'a provider rejects its key, its quota is used up or it does not answer',
      `at least ${pct(T.MODEL_ERRORS_RATE)} of ${T.MODEL_ERRORS_MIN_CALLS} or more model calls failed in 15 minutes`,
      'the knowledge corpus is empty or a rebuild was refused',
      "today's AI budget is spent",
    ],
  },
  background: {
    failed: [],
    attention: [
      "a scheduled worker's last pass failed",
      'the jobs registry could not be read twice in a row',
      `at least ${pct(T.NOTIFY_FAILING_RATE)} of ${T.NOTIFY_FAILING_MIN_SENDS} or more notifications failed in the last hour`,
    ],
  },
  realtime: {
    failed: [],
    attention: ['browsers were disconnected at capacity in the last 15 minutes'],
  },
  caches: {
    failed: [],
    attention: [
      'a cache server is set but never connected',
      `${T.CACHE_ERRORS_MIN} cache errors in 15 minutes after a failed ping`,
    ],
  },
  audit: {
    failed: [`${T.AUDIT_FAILING_MIN} audit writes failed in 15 minutes and the newest failed`],
    attention: [],
  },
};

/** A section's state word: what it reads now and what would change it. */
export function explainSection(health: RuntimeHealth, section: HealthSectionId, state: HealthSectionStateWord): Explanation {
  const rules = SECTION_RULES[section];
  const mine = health.summary.checks.filter((c) => c.section === section);
  const problems = mine.filter((c) => c.severity !== 'note').length;
  const notes = mine.length - problems;
  const parts = [
    rules.failed.length ? `Failed when ${rules.failed.join('; or ')}.` : '',
    rules.attention.length ? `Needs attention when ${rules.attention.join('; or ')}.` : '',
  ].filter(Boolean);
  const word = STATE_WORDS[state];
  return base(
    `health_section_${section}`,
    SECTION_TITLES[section],
    state,
    word,
    `${word}: ${formatCount(problems)} ${problems === 1 ? 'problem holds' : 'problems hold'} here. ${parts.join(' ')}`,
    'Failed if a check that stops this part holds, Needs attention if one that slows it holds, Not measured if a reading it needs failed, else OK',
    [input('problems', 'Problems in this part', formatCount(problems)), input('notes', 'Notes in this part', formatCount(notes))],
    { caveats: ['Notes never change the state word.'] },
  );
}

/* ------------------------------------------------------------------ figures -- */

export function explainLoop(loop: EventLoopReading, display: string): Explanation {
  return base(
    'health_loop_p99',
    'Event loop delay',
    loop.p99_ms,
    display,
    `How late a 100 ms timer ran: the 99th percentile over the last ${Math.round(loop.window_seconds)} s (${formatCount(loop.samples)} samples) and the latest worst. Needs attention at ${formatMs(T.LOOP_DEGRADED_MS)} in two separate minutes; ${formatMs(T.LOOP_UNHEALTHY_MS)} fails it.`,
    'p99 of (timer fired - timer due) over the window',
    [
      input('p99', 'p99', formatMs(loop.p99_ms)),
      input('worst', 'Worst', formatMs(loop.worst_ms)),
      input('samples', 'Samples', formatCount(loop.samples)),
      input('window', 'Window', `${Math.round(loop.window_seconds)} s`),
    ],
    { rounding: ROUNDING_MS },
  );
}

export function explainApi(api: ApiReading, display: string): Explanation {
  const share = api.server_error_fraction;
  return base(
    'health_api',
    'API',
    api.per_minute,
    display,
    `${formatCount(api.requests)} requests in the last ${api.window_minutes} min, ${formatCount(api.server_errors)} with a server error. Needs attention at ${pct(T.API_ERRORS_RATE)} server errors once there are ${T.API_ERRORS_MIN_REQUESTS} requests.`,
    'requests / minutes; server errors / requests; p95 = upper bound of the latency bin holding the 95th percentile',
    [
      input('requests', 'Requests', formatCount(api.requests)),
      input('server_errors', 'Server errors (5xx)', formatCount(api.server_errors)),
      input('window', 'Window', `${api.window_minutes} min`),
      input('p95', 'p95', formatMs(api.latency_p95_ms)),
    ],
    {
      steps: [
        step('A minute', `${formatCount(api.requests)} / ${api.window_minutes}`, formatRate(api.per_minute)),
        step('Server errors', `${formatCount(api.server_errors)} / ${formatCount(api.requests)}`, formatShare(share)),
      ],
      rounding: 'Rates under 10 to one decimal, else whole; latencies are the upper bound of their bin, so they read "about".',
      caveats: ['Live updates and Health reads are not counted.', 'The window is shorter while the server is younger than 15 minutes.'],
    },
  );
}

export function explainModelCalls(calls: CallStats, display: string): Explanation {
  return base(
    'health_model_calls',
    'Model calls',
    calls.calls,
    display,
    `Model calls this process made in the last ${calls.window_minutes} min, through the one gateway. Needs attention when at least ${pct(T.MODEL_ERRORS_RATE)} of ${T.MODEL_ERRORS_MIN_CALLS} or more calls in 15 minutes failed.`,
    'count(calls); count(failed); p95 = upper bound of the latency bin holding the 95th percentile',
    [
      input('calls', 'Calls', formatCount(calls.calls)),
      input('errors', 'Failed', formatCount(calls.errors)),
      input('window', 'Window', `${calls.window_minutes} min`),
      input('p95', 'p95', formatMs(calls.latency_p95_ms)),
    ],
    {
      steps: [step('Failed share', `${formatCount(calls.errors)} / ${formatCount(calls.calls)}`, formatShare(calls.error_rate))],
      rounding: 'Latencies are the upper bound of their bin, so they read "about".',
      caveats: ["While Demo mode is on, these are the Demo's simulated calls."],
    },
  );
}

export function explainStoreLatency(store: StoreBlock, display: string): Explanation {
  return base(
    'health_store_latency',
    'Store response time',
    store.latency_p95_ms_5m,
    display,
    `The slowest 5% of read probes in the last 5 minutes, and how many of the last ${formatCount(store.probes)} took ${formatMs(T.STORE_SLOW_MS)} or more. Needs attention at ${T.STORE_SLOW_MIN} slow of the last ${T.STORE_SLOW_WINDOW} (at least ${T.STORE_SLOW_MIN_PROBES} recorded).`,
    'p95 of probe times over 5 minutes; count(probes >= 1 s) among the last 10',
    [
      input('p95', 'p95', formatMs(store.latency_p95_ms_5m)),
      input('slow', 'Slow probes', formatCount(store.slow_probes)),
      input('probes', 'Probes counted', formatCount(store.probes)),
    ],
    { rounding: ROUNDING_MS, caveats: ['One read probe every 30 seconds; a probe never writes.'] },
  );
}

export function explainCacheHits(cache: CacheReading, display: string): Explanation {
  return base(
    'health_cache_hits',
    'Cache hit rate',
    cache.hit_rate,
    display,
    `Reads served from the cache over the last 15 minutes. Needs attention when ${T.CACHE_ERRORS_MIN} cache errors follow a failed ping; a low hit rate alone never does.`,
    'hits / reads',
    [
      input('hits', 'Hits', formatCount(cache.hits_15m)),
      input('reads', 'Reads', formatCount(cache.reads_15m)),
      input('errors', 'Errors', formatCount(cache.errors_15m)),
    ],
    {
      steps: [step('Hit rate', `${formatCount(cache.hits_15m)} / ${formatCount(cache.reads_15m)}`, formatPercent(cache.hit_rate))],
      rounding: 'Whole per cent; under 1% but above 0 reads "<1%".',
    },
  );
}

export function explainMemory(memory: ProcessMemory, display: string): Explanation {
  const limited = memory.limit_bytes !== null;
  return base(
    'health_memory',
    'Memory',
    memory.used_fraction,
    display,
    limited
      ? `Resident memory against the container's limit. Needs attention at ${pct(T.MEMORY_DEGRADED_FRACTION)}, fails at ${pct(T.MEMORY_UNHEALTHY_FRACTION)}; each clears ${pct(T.MEMORY_CLEAR_MARGIN)} below.`
      : 'Resident memory of this process. No limit is set, so no share is checked.',
    'resident memory / limit',
    [
      input('rss', 'Resident memory', formatBytes(memory.rss_bytes)),
      input('limit', 'Limit', limited ? formatBytes(memory.limit_bytes) : 'none'),
      input('peak', 'Peak', formatBytes(memory.peak_rss_bytes)),
    ],
    {
      steps: limited
        ? [step('Share', `${formatBytes(memory.rss_bytes)} / ${formatBytes(memory.limit_bytes)}`, formatPercent(memory.used_fraction))]
        : [],
      rounding: 'Bytes in binary units (1 GB = 1,024 MB); whole per cent.',
    },
  );
}

export function explainDisk(disk: DiskReading, display: string): Explanation {
  return base(
    'health_disk',
    'Data volume',
    disk.free_fraction,
    display,
    `Free space where exports are written. Needs attention under ${pct(T.DISK_DEGRADED_FRACTION)} and under ${formatBytes(T.DISK_DEGRADED_BYTES)} free; fails under ${pct(T.DISK_UNHEALTHY_FRACTION)}, or under ${formatBytes(T.DISK_UNHEALTHY_BYTES)} and ${pct(T.DISK_UNHEALTHY_SMALL_FRACTION)}.`,
    'free / total',
    [input('free', 'Free', formatBytes(disk.free_bytes)), input('total', 'Total', formatBytes(disk.total_bytes))],
    {
      steps: [step('Free share', `${formatBytes(disk.free_bytes)} / ${formatBytes(disk.total_bytes)}`, formatPercent(disk.free_fraction))],
      rounding: 'Bytes in binary units; whole per cent.',
    },
  );
}

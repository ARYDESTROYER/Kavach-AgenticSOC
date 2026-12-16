# HEALTH part 1 to part 2 hand-off

Part 1 (backend and contracts, health SPEC section 8) is complete on branch `r20/health`. This
file is what part 2 (the Console and docs) builds on: what exists, the exact wire shapes with
samples, the error codes and their sentences, where part 1 differs from the SPEC and why, the
measured figures, and the list of what part 2 must do. The SPEC (with its section 12) and the
round's DECISIONS still bind; this file records only what the build settled.

## 1. What exists

Backend:

| File | What it holds |
|---|---|
| `backend/app/models_health.py` | Every wire model of SPEC 4.2: `RuntimeHealth` and its blocks, `HealthHistory`, the closed vocabularies (`HealthCheckId` with the 45 ids in catalogue order, `HealthUnknownId`, `HealthLink`, `HealthRestriction`, `WorkerCadence`, `WorkerPausedReason`, `NotificationType`), and the support summary (`HealthSupportSummary`, its `Support*` blocks and the per-field `SupportPattern` declarations of HEALTH-D11). |
| `backend/app/engine/runtime_health.py` | Standard library only at module level. Minute counters (`MinuteCounters`, the model call, request, notification, audit and cache counters), process probes (cgroup v1 and v2, `/proc`, `resource`), the hour and day rings, the store probe and sizes, the read limiter adapter (`read_limiter_counts`), `collect()` (one snapshot, every sub-read bounded and fail-open), the sampler (`HealthSampler`, `start_sampler`, `stop_sampler`) and `fail_open`. |
| `backend/app/engine/health_assess.py` | The 45-check catalogue with grants, arguments and links, the thresholds, the dwell rules, precedence, `assess()`, the section states, the verdict and sentence, the viewer filter (`filter_for_viewer`, `restrictions`), the server sentences (`check_title`, `check_detail`), the unknown reasons table, and the support summary (`support_payload`, `walk_support`, `support_summary`, `unpatterned_support_fields`). |
| `backend/app/api/routes_health.py` | `GET /api/health/runtime` and `GET /api/health/runtime/support`, both `settings:read`; the 5 s single-flight shared reading keyed by `demo_run_id or "real"`; the viewer filter; the coalesced `health.support_copied` recorder. |
| Instrumentation | `llm/gateway.py` (after the one ledger write), `realtime.py` (published, dropped, evicted), `cache.py` (reads, hits, errors per family; `status()`, `ping()`), `audit/audit_log.py` and `stores/sql/repositories.py` (the real writer only, `health_counter`), `stores/jobs.py` (`status_counts`), `api/routes_chat.py` (refusals by reason, `people`), `state.py` (start time, sampler start and stop, the real writer's counter), `middleware/request_id.py` (requests by status class and latency), `notifications/dispatch.py` (each attempted channel send), `audit/views.py` (the recorder registry and `dropped_total()`). |
| Audit catalogues | `health.support_copied`, category `access`, label "Health diagnostics copied", in `backend/app/audit/event_categories.json` and `webui/src/soc/components/audit/events.ts` (next to `logs.event_viewed`). |

Console contract (no UI yet):

| File | What it holds |
|---|---|
| `webui/src/lib/types-health.ts` | The 70 mirrors in model field order plus named vocabularies (`HealthVerdict`, `HealthSeverity`, `HealthSectionId`, `HealthSectionStateWord`, `HealthScope`, `HealthSinceBasis`, `HealthRestriction`, `HealthCheckId`, `HealthLink`, `HealthUnknownId`, `SourceRowState`, `WorkerState`, `WorkerCadence`, `WorkerPausedReason`, `NotificationType`, `StoreTopBar`, `CacheFamilyName`, `HealthArg`, `HealthHistoryWindow`). |
| `webui/src/lib/api-health.ts` | `getRuntimeHealth(history = 'hour', signal?)`, `getHealthSupport(signal?)`, `HEALTH_SNAPSHOT_TTL_MS` (5,000), `HEALTH_POLL_MS` (15,000), `HEALTH_UNAVAILABLE` (`'health_unavailable'`). Lazy only. |
| `webui/src/lib/types-health.pins.ts` | Compile-time pins: every model's fields, 28 vocabularies, the `history` query and both response bodies against `api-types.gen.ts`. |
| `webui/openapi.json`, `webui/src/lib/api-types.gen.ts` | Regenerated with the two routes. |

Samples (`docs/research/2026-12-round20/health/samples/`), each checked against its model by
`backend/tests/test_health_samples.py`:

| File | How it was made |
|---|---|
| `runtime-health.real.json` | A test helper (`real_sample()`, rewritten with `HEALTH_WRITE_SAMPLES=1`): in-memory store, Demo off, a running sampler at the production cadence ticked by hand, a failing source through the poller and `sources_health_rows`, a failing tuner through `_scheduler_failure`, an unauthenticated provider through `ProviderHealth.record_failure`, LOGS' `read_limiter` field and HUNT's `daily_event_review` row in their agreed shapes. Verdict Degraded with eight checks. |
| `runtime-health.demo.json` | Read from a running seeded Demo after about 80 seconds (17 trend points). Verdict Degraded: `cache_unreachable` (the demo script sets a Redis URL and no Redis runs here, which is true), with the notes `store_in_memory` and `demo_on`. |
| `support.json` | The support summary from the same seeded Demo, signed in as the super administrator. |

Backend tests (all offline): `test_runtime_health.py`, `test_health_assess.py`,
`test_health_dwell.py`, `test_routes_health.py`, `test_health_instrumentation.py`,
`test_health_producers.py`, `test_health_support_summary.py`, `test_health_samples.py`, and the
import-guarded `test_health_producer_contracts.py` (section 7).

## 2. Wire shapes

### 2.1 `GET /api/health/runtime?history=hour|day|none`

`settings:read`; `Cache-Control: no-store`; `history` defaults to `hour`; any other value is
`422`. Top-level keys, in order: `schema_version` (1), `summary`, `demo_active`, `application`,
`store`, `sources`, `ai`, `background`, `realtime`, `caches`, `audit` (null without
`audit:view`), `history` (null for `none`), `restricted`.

The summary (from `runtime-health.real.json`):

```json
{
  "verdict": "degraded",
  "sentence": "4 checks need attention. 1 could not be measured.",
  "instance": "0a12feb9bcaa",
  "started_at": "2026-12-16T10:23:02+00:00",
  "generated_at": "2026-12-16T10:23:05+00:00"
}
```

`summary.sections` is always the eight sections in page order, each with one of `ok`,
`attention`, `failed`, `not_measured`, `hidden`:

```json
[{"id": "application", "state": "not_measured"}, {"id": "store", "state": "attention"},
 {"id": "sources", "state": "attention"}, {"id": "ai", "state": "attention"},
 {"id": "background", "state": "attention"}, {"id": "realtime", "state": "ok"},
 {"id": "caches", "state": "ok"}, {"id": "audit", "state": "ok"}]
```

A check (`summary.checks`, sorted unhealthy, degraded, note, then catalogue order). `title`
and `detail` are server sentences with times in UTC; the Console builds its own from `id` and
`args` in the viewer's zone (HEALTH-D26). `key` is unique per held instance (one per worker for
`worker_failing`). `args` values are numbers, strings, booleans or null, typed per check by
`CHECK_ARGS` in `health_assess.py` (`int`, `float`, `bytes`, `seconds`, `fraction`, `time`,
`token`, `text`). `withheld` is true when the viewer lacks the check's grant and its arguments
were removed (the check stays, so the verdict is the same for everyone).

```json
{
  "id": "worker_failing",
  "key": "worker_failing:threshold_tuner",
  "severity": "degraded",
  "section": "background",
  "args": {"worker": "threshold_tuner", "last_attempt_at": "2026-12-16T10:23:04+00:00", "last_success_at": null},
  "withheld": false,
  "title": "Threshold tuning is failing",
  "detail": "Its last pass failed at 10:23 UTC. It has not succeeded since this server started.",
  "since": "2026-12-16T10:23:04+00:00",
  "since_basis": "data",
  "link": "#/tuning"
}
```

An unknown (`summary.unknowns`): `id`, `section`, `reason` (a sentence from the closed table,
never exception text) and `blocks_checks` (true when a check of the section could not be
evaluated; the section reads `not_measured` only then).

```json
{"id": "event_loop", "section": "application",
 "reason": "The event loop monitor is not running in this process.", "blocks_checks": true}
```

The unknown reasons (`UNKNOWN_REASONS`):

| Key | Sentence |
|---|---|
| `platform` | Not available on this platform. |
| `timeout_2` | Did not answer within 2 seconds. |
| `timeout_3` | Did not answer within 3 seconds. |
| `failed` | Could not be read. |
| `no_answer` | No answer yet. |
| `loop_off` | The event loop monitor is not running in this process. |
| `loop_warming` | No samples yet; the monitor has just started. |
| `history_off` | Trends start when background work runs. |
| `history_not_running` | Trends are not collected in this process. |
| `history_stopped` | Trends stopped at {time}. (the time as "09:31 UTC") |
| `limiter_missing` | The source health rows carry no read limiter figures. |

A source row (`sources.rows`, at most 50, failing first, then retrying, then silent, then the
rest; `rows_total` counts all). **Sparse**: each optional field whose value is null is left
out, so read them with `?? null`:

```json
{
  "source_id": "edr", "name": "Endpoint logs", "source_type": "elasticsearch", "kind": "pull",
  "enabled": true, "state": "failing", "reason": "The key was rejected (HTTP 401).",
  "poll_error_kind": "unauthorized", "last_poll_at": "2026-12-16T10:23:04+00:00",
  "events_per_min": 0.0, "reads_granted_1h": 33, "reads_waited_1h": 1, "reads_refused_1h": 2,
  "reads_by_class": {"chat": {"granted": 9, "waited": 1, "refused": 0},
                     "investigation": {"granted": 21, "waited": 0, "refused": 0},
                     "review": {"granted": 3, "waited": 0, "refused": 2}}
}
```

`reads_*_1h` are null (absent) when the source is not metered ("Not metered");
`reads_by_class` is sent only when a read waited or was refused (the cell's tooltip).

A worker row (`background.workers`, the built-in loops first: `poller`, `job_runner`,
`update_audit_reconciler`, `loop_lag_monitor`, `health_sampler`, then the schedulers by id).
**Sparse** like the source rows:

```json
[
  {"id": "poller", "state": "stopped", "cadence": "continuous", "scope": "process"},
  {"id": "daily_event_review", "state": "running", "cadence": "daily", "local_time": "06:00",
   "zone": "Europe/London", "last_attempt_at": "2026-12-16T06:00:00+00:00",
   "last_success_at": "2026-12-16T06:00:00+00:00", "next_run_at": "2026-12-17T06:00:00+00:00",
   "processed": 412, "scope": "process"},
  {"id": "threshold_tuner", "state": "failing", "cadence": "nightly",
   "last_attempt_at": "2026-12-16T10:23:04+00:00", "processed": 0,
   "error": "tuning ledger write failed", "scope": "process"}
]
```

`cadence` is `other` for any shape the page does not know (HUNT's first shape
`"daily 06:00 Europe/London"` reads `other`, "Custom schedule", and its raw string never
appears). `error` is redacted and at most 200 characters; `zone` and `local_time` are
validated (an IANA-like name, `HH:MM`) or left out.

History (`history`): `window`, `step_seconds` (10 for `hour`, 300 for `day`), `started_at`,
`end_at`, and `series` with 12 named arrays of 360 (hour) or 288 (day) points, oldest first,
`null` for a gap; a whole value is an integer, any other value has one decimal. The series
names: `rss_bytes`, `cpu_percent`, `loop_p99_ms`, `store_ms`, `api_requests`,
`api_server_errors`, `llm_calls`, `llm_errors`, `llm_p95_ms`, `sse_subscribers`,
`investigations_running`, `chat_turns`. The model call series are the Demo's while Demo mode is
on.

`restricted` lists what the viewer's grants withheld, in this order: `source_rows`,
`providers`, `budget`, `spend`, `investigations`, `workers`, `audit`, `runtime_versions`. The
built-in roles read: super administrator and SOC manager `[]`; analyst tier 1 and 2 and
responder `["audit", "runtime_versions"]`; auditor `["runtime_versions"]`.

### 2.2 `GET /api/health/runtime/support`

`settings:read`; `Cache-Control: no-store`. Ids, enums, counts, durations, versions and
timestamps only. It withholds what the page withholds for the same viewer and never carries a
dollar figure. Sources are numbered (`n`), never named; workers carry `id`, `state`,
`paused_reason`, `cadence` and `failing` only; any value that does not match its declared
pattern is replaced (`"redacted"`, or `"other"` for a closed set with a fallback) and any
dictionary entry with a bad key is dropped, each counted in `redactions`. Excerpt from
`support.json`:

```json
{"schema": 1, "redactions": 0,
 "background": {"workers": [
   {"id": "poller", "state": "paused", "paused_reason": "demo", "cadence": "continuous", "failing": false},
   {"id": "job_runner", "state": "running", "paused_reason": null, "cadence": "continuous", "failing": false}]},
 "sources": {"rows": [{"n": 1, "source_type": "elasticsearch", "kind": "pull", "enabled": true,
   "state": "paused", "poll_error_kind": null, "lag_seconds": 164, "events_per_min": 0.0,
   "reads_granted_1h": null, "reads_waited_1h": null, "reads_refused_1h": null}]}}
```

The server writes one coalesced audit row per viewer every ten minutes (action
`health.support_copied`, summary "Copied the Health diagnostics summary.") before it answers; a
failed write is counted in `audit.view_rows_dropped` and the read still answers.

## 3. Error codes

| Status | Body | When | The Console's sentence (SPEC 6.8) |
|---|---|---|---|
| `401` | the existing sign-in body | signed out with sign-in on | the app's sign-in flow |
| `403` | `{"detail": "permission denied: settings:read"}` | no `settings:read` | the Settings section is not offered without the grant |
| `422` | FastAPI validation body | `history` other than `none`, `hour`, `day` | not reachable from the Console |
| `503` | `{"detail": {"code": "health_unavailable"}}` | the assembler itself raised (a defect; logged by class only, never its text) | title "Could not read health", description "Health could not be assembled. The backend recorded the error.", action "Try again" |

A failing or slow sub-read is never an error: it is an unknown with its reason and the rest of
the reading answers `200` (A20, A23b).

## 4. Where part 1 differs from the SPEC, and why

1. **The route's own store probe is cached 10 s, not 30 s** (SPEC 4.11, the "Sampler not running"
   row). With 30 s, A7 ("with no sampler, two route reads 10 s apart are needed") could not
   hold. With a sampler running the sampler's 30 s probe is used, as specified.
2. **The Demo's AI readiness is read as ready with provider `mock`** inside the health reading.
   On this base `ai_runtime_status_for(state)` reads the real settings even in Demo mode, which
   would show "Investigations cannot call a model" for a Demo that runs on the mock runtime
   (SPEC 4.9 assumed it reads Demo as ready).
3. **Sparse source and worker rows.** `sources.rows[]` and `background.workers[]` leave out
   each optional field whose value is null (an absent key and `null` mean the same: the schema
   marks them optional). With every key sent, 200 sources came to about 45 KiB for `hour`
   against the 40 KiB budget; sparse, it is 33.6 KiB.
4. **Times to the second, trend points to one decimal.** Every ISO time on the wire is written
   to the second (`+00:00`), a check's data time included (a poll time carried microseconds);
   trend points are an integer when whole and one decimal otherwise. Both for the payload
   budget; nothing the page shows is finer.
5. **`reads_by_class` only when a read waited or was refused.** The sums carry the zeros; the
   split is the cell's tooltip.
6. **The read limiter adapter lives in `runtime_health.read_limiter_counts`**, not in
   `routes_health.py` (SPEC R9). It is still the one adapter for both of LOGS' shapes (the
   health row field and a `SourceReadLimiter.snapshot()` entry); the route never reads the
   field itself.
7. **The Demo's simulated receivers read `paused`** (seeded) or `receiving` (live), not
   `not_started`: the overlay carries no receiver state, and the Demo's collection is paused.
8. **One failing probe no longer drops its block.** Each process probe, the library and platform
   reads, the cache status and `views.dropped_total()` go through `fail_open`: an exception is
   the probe's default plus an unknown that reads "failed" ("Could not be read."). The SPEC
   asked for fail-open sub-reads; this makes it hold per probe rather than per block.
9. **A data time that cannot be parsed is treated as observed** (the check's `since` is when
   this process first saw it, `since_basis: "observed"`), never passed through as text.
10. **Store sizes are read by the route only** (prefetched in the background, cached 300 s,
    never awaited past 3 s); the sampler never reads them. **`sources.events_24h` comes from the
    route's last rows read**; the sampler builds no rows. Both as SPEC 5.1 and 5.5 describe; noted
    because a reading straight after start shows 0 until the first route read.
11. **The hour trend's `step_seconds` is never below 1.** The sampler interval is injectable
    for tests; a sub-second interval reported 0.
12. **The `503` body is `{"detail": {"code": "health_unavailable"}}`** (FastAPI's
    `HTTPException` shape, as SPEC 5.5 writes it), not a bare `{"code": ...}`.

## 5. Measured figures

Offline (in-process, this sandbox, 4 shared CPUs) and on a running seeded Demo:

| Measure | Figure | Budget |
|---|---|---|
| Route server time, cold (first read after start, store sizes cold), seeded Demo | 336 ms | under 400 ms |
| Route time, a cached reading (50 reads 0.1 s apart), seeded Demo | p50 5.5 ms, p95 7.3 ms | under 50 ms |
| Route time, a rebuilt reading (10 reads 5.2 s apart), seeded Demo | p50 10.8 ms, p95 34.1 ms | under 50 ms |
| Payload with 200 sources, every key a super administrator sees | `hour` 34,371 B, `day` 29,185 B, `none` 18,570 B, support 15,894 B | 40 KiB / 64 KiB |
| Payload, seeded Demo (6 sources) | `hour` 8,868 B, `day` 8,091 B, support 5,876 B | as above |
| Sampler tick, 360 ticks, in-memory store | wall p50 1.56 ms, p95 2.27 ms; CPU p50 1.56 ms, p95 2.04 ms (the first tick's lazy imports: 782 ms once) | p95 under 5 ms |
| Request middleware overhead (the path test, two clock reads and the note) | 1.59 microseconds per request | under 20 microseconds |
| Jobs registry fold at 100 jobs (1.16 MB document, 200 case ids and a 2 KB note each) | p50 4.8 ms, p95 5.7 ms | inline |
| Jobs registry fold at `MAX_JOBS` (1,000 jobs, 11.6 MB) | p50 57.5 ms, p95 171 ms | off the event loop above `STATUS_FOLD_THREAD_ABOVE` (100) |
| Support summary walk memory and rings (`tracemalloc`, A17) | under 256 KiB for both rings full | as tested |

## 6. What part 2 must do

Follow SPEC section 8 part 2 (P0, P1, P2) and section 6. Points the build settled:

1. **Read sparse rows with `?? null`.** `SourceRow` and `WorkerRow` optional fields are typed
   `?: T | null` in `types-health.ts` for this reason.
2. **Build titles and details in the Console** from `id` and `args` in the viewer's zone
   (HEALTH-D26). `title` and `detail` are for API clients; times in them are UTC.
3. **Never print raw untrusted text as markup**: source names, reasons, worker errors and zones
   are text nodes only (#9).
4. **Unknown cadence** (`other`) reads "Custom schedule"; never print a raw cadence.
5. **`HEALTH_LINKS` and the Hunts page.** A failing `daily_event_review` links to the
   Background anchor (`#/settings?s=health&a=health-background`) until HUNT's route id is final;
   integration adds it to `HealthLink` (backend `models_health.py`, `WORKER_LINKS` in
   `health_assess.py`) and to the pins.
6. **Settings anchors** are `#/settings?s=health&a=health-<section>` (`anchor()` in
   `health_assess.py`); part 2's Settings registration must route them.
7. **Polling** every `HEALTH_POLL_MS` while visible; the server's 5 s shared reading means a
   faster poll reads the same reading.
8. **The Vitest sample test** (`webui/src/lib/__tests__/types-health.samples.test.ts`, SPEC
   9.3) reads the three samples above; `test_health_samples.py` keeps them valid on the
   backend side. Re-run `HEALTH_WRITE_SAMPLES=1` for `runtime-health.real.json` after a model
   change; re-read the Demo pair from a seeded Demo.
9. **The top bar sentence and the entry budget** (HEALTH-D17, at most 600 B) are part 2's;
   nothing in part 1 touches the entry chunk (`api-health.ts` and `types-health.ts` are lazy
   only).
10. **Docs** (SPEC section 10), the console map and the knowledge corpus are part 2's.

## 7. Producer contracts (integration)

`backend/tests/test_health_producer_contracts.py` runs the Health page's reads against the real
producers once they merge, and skips with the reason "producer merges at integration" until
then (5 tests, all skipped on this branch):

- LOGS (`app.engine.source_read_limiter`): the `read_limiter` field of `sources_health_rows`
  has the agreed shape; a real `acquire` reaches the row; a refused read raises
  `source_reads_refused`.
- HUNT (`app.engine.hunt_schedule`): `scheduler_health()["workers"]["daily_event_review"]` has
  `cadence: "daily"`, `local_time`, `zone`, `next_run_at`, the closed `paused_reason` and the
  existing fields; the page reads it as "daily" at "06:00" and the support summary carries no
  zone.

On the merged tree these must pass, not skip. `test_health_producers.py` holds the same
assertions over fixtures in the exact agreed shapes (LOGS SPEC 4.4, health SPEC 7.5 and
DECISIONS), including HUNT's first shape (`cadence "daily HH:MM {zone}"`), so a drift breaks a
test on whichever side merges second.

## 8. Records for REL

Lines REL needs (records belong to REL and the orchestrator):

- CHANGELOG: two read routes `GET /api/health/runtime` and `GET /api/health/runtime/support`
  under `settings:read`; one audit action `health.support_copied` ("Health diagnostics copied",
  category access); no new store, index, table, namespace or dependency; `decide()`,
  `engine/risk.py`, `engine/signatures.py` and `engine/case_manager.py` byte-identical.
- AGENTS.md section 4: `models_health.py`, `engine/runtime_health.py`,
  `engine/health_assess.py`, `api/routes_health.py` (a new feature router), the instrumentation
  list above, and `lib/types-health.ts`, `lib/api-health.ts`, `lib/types-health.pins.ts`.
- Known limitations: the figures are this process's (one backend process is the supported
  runtime); trends restart empty with the process; the Demo shows `cache_unreachable` when the
  demo script's Redis URL has no server.

# HEALTH: a Health page in Settings (Round 20)

Package **HEALTH** of Round 20, folding into the untagged **0.2.1** Testing candidate that is
released to `main` after this round merges into `Testing`. Everything here must be
release-ready.

- **Operator's words:** "maybe a health page in the setting which shows all stats and health
  metrics of the application running."
- **Binding orchestrator decisions:** R20-D1 (everything folds into 0.2.1, KV-only storage plus
  additive mappings, no new runtime dependency without an explicit, justified decision) and
  R20-D5 (the 12 non-negotiables hold: `decide()`, `engine/risk.py` and `engine/signatures.py`
  byte-identical, every model call through the gateway, the read-only client, audit before
  visible, untrusted data fenced). The Console entry chunk budget (318,986 B) must hold; new
  work is lazy; axe reads 0 in both themes; British spelling with the copy guard; the console
  grammar guards.
- **Other Round 20 packages:** LOGS (investigator log access v2, alerts and event logs told
  apart), HUNT (hunting foundations and the daily event review at 06:00), CHATUI (the Workspace
  chat page rebuilt), REL (release readiness for 0.2.1 on `main`).
- **Before screenshots** of Settings were taken from the seeded Demo in light and dark at
  1440 px and on a 390 px phone (the `organization` group on Updates and releases, Advanced and
  Data scope). They show the starting point: Settings has no health view; the only health
  signals in the Console are the top bar's platform pill and the Agent health module on Agent
  effectiveness.

---

## 1. Scope and non-goals

### 1.1 What the operator asked for, mapped to scope

| Operator's words | What this package ships |
|---|---|
| "a health page in the setting" | A new Settings section, **Health** (`#/settings?s=health`), the first section of the `organization` group, readable by every built-in role (`settings:read`). |
| "shows all stats" | One server-assembled reading of every runtime signal the backend already keeps, grouped as Application, State store, Log sources and collection, AI and models, Background work, Live updates, Caches and enrichment, and Audit trail, plus short trends. |
| "health metrics" | A summary verdict (**Healthy**, **Degraded** or **Unhealthy**) with the reasons that produced it, each reason linking to the figures behind it, and the signals that could not be measured listed apart. |
| "of the application running" | Process figures read from the running server with the standard library: version, build, channel, uptime, memory, processor, event loop delay, Python, threads, tasks, open files and the data volume. |

Also in scope:

- `GET /api/health/runtime` (the page's one read) and `GET /api/health/runtime/support` (the
  secret-free JSON for **Copy diagnostics**).
- An in-process sampler that keeps one hour of 10 second readings and 24 hours of 5 minute
  readings in memory, so the page shows short trends. A restart starts it empty.
- Small, additive, fail-open counters in the gateway's one ledger write, the event bus, the
  cache, the two audit writers, the jobs store and the chat turn registry.
- An "Open Health" link in the top bar's platform health popover (inside the entry allowance,
  HEALTH-D17).
- Health renders even when Settings could not load the preferences (HEALTH-D16).
- Help Center text for the page and its API, and the lines REL needs for the release records.

### 1.2 Non-goals

- **No alerting.** A verdict change sends no notification, Inbox row, webhook or email. The
  notification channels exist; wiring a "health changed" trigger is a follow-up (section 11).
- **No metrics exporter.** No Prometheus or OpenTelemetry endpoint. That is ROADMAP Epoch E.
- **No durable history.** Trends are process memory only; nothing is written to a store.
- **No multi-replica aggregation.** The supported runtime is one backend process. Figures say
  which process they come from; the page warns when it sees more than one (HEALTH-D13).
- **No agent quality diagnostics.** Precedent corpus composition, embedding space and
  auto-close health stay on Agent effectiveness (`HealthDiagnostics`). Health shows only the
  public degradation codes and links there.
- **No change** to the public `GET /api/health`, `/live`, `/ready` or `/build-info` contracts,
  to `GET /api/diagnostics/health`, or to the readiness probe.
- **No new configuration.** Thresholds are documented constants (HEALTH-D4).
- **No chat tool.** Chat does not answer from this page in Round 20 (LOGS and CHATUI own the
  chat tools and page). A follow-up is noted in section 11.
- **No action buttons** that change state (no "restart", "clear cache", "run now"). The page
  reads; it links to the pages that act.

---

## 2. Decisions

**HEALTH-D1. Health is a Settings section, `health`, first in the `organization` group, full
width, gated on `settings:read`, with the `Activity` icon.** The operator asked for it "in the
setting". `organization` already holds the deployment-level sections (Updates and releases,
Storage and retention, Data export, Danger zone). First in the group, because it is the
section an administrator opens first when something is wrong. `settings:read` is held by all
six built-in roles (`backend/app/rbac/policy.py:439-528`), the same grant as
`GET /api/diagnostics/health`. `Activity` is already imported by the entry chunk
(`webui/src/soc/registry.tsx:64`), so the section's icon costs no entry bytes. The id `health`
is stable for deep links (`#/settings?s=health`, anchors `&a=health-<group>`).

**HEALTH-D2. One server-assembled read, `GET /api/health/runtime`, instead of the Console
calling eight existing endpoints.** The existing reads have side effects a polled page must not
cause: `GET /api/sources/health` schedules the source key check refresher
(`backend/app/api/routes.py:1927`), `GET /api/system-updates/status` calls the update
supervisor (`backend/app/api/routes_updates.py:284-297`) and `GET /api/releases/upstream` may
call GitHub when its cache expires (`backend/app/api/routes_releases.py:22-28`). They also have
different grants and shapes. One read gives one cache, one grant model, one verdict and offline
tests. The existing endpoints stay unchanged.

**HEALTH-D3. The verdict is computed on the server by a pure `assess()` over a closed check
catalogue.** Three verdicts: **Unhealthy** if any check of severity `unhealthy` holds, else
**Degraded** if any `degraded` check holds, else **Healthy**. Checks of severity `note` never
change the verdict. Signals that could not be read are listed separately as `unknowns`, and the
summary sentence says so, following the honesty contract of `GET /api/diagnostics/health`
(`backend/app/api/routes_diagnostics.py:2134-2138`: an empty list of problems is never presented
as a clean bill of health when something was not measured). The Copy diagnostics summary and any
later alerting use the same function.

**HEALTH-D4. Thresholds are module constants, not Preferences.** Health reads; it does not set
policy. A threshold operators must tune is a support burden, and `backend/app/config.py` is
edited by HUNT this round. The constants are in one table in `engine/health_assess.py` and in
the Help Center. Revisit only if operators ask.

**HEALTH-D5. Process figures come from the standard library and Linux files; no `psutil`.**
`psutil` is not a dependency (`backend/requirements.txt`). Resident memory is read from
`/proc/self/statm`, peak memory and processor time from `resource.getrusage`, the container
limits from cgroup v2 (`/sys/fs/cgroup/memory.max`, `cpu.max`) or v1
(`/sys/fs/cgroup/memory/memory.limit_in_bytes`, `cpu/cpu.cfs_quota_us`), open files from
`/proc/self/fd` and `resource.getrlimit(RLIMIT_NOFILE)`, the data volume from
`shutil.disk_usage`. A file that does not exist (macOS development, an unusual container) gives
`null` and an unknown with its reason; nothing raises.

**HEALTH-D6. A 10 second in-memory sampler keeps the trends, bounded and empty after a
restart.** One hour at 10 seconds (360 points) and 24 hours at 5 minutes (288 points), a fixed
set of series. Bounded memory (under 256 KiB with every series full). It starts with the event
loop lag monitor, under the same `start_poller` guard (`backend/app/state.py:3812-3817`), and
stops with it (`:4858-4863`). The page labels every trend "Since {time}" until it holds a full
window.

**HEALTH-D7. Model call counts and latency are observed at the gateway's one ledger write.**
`LLMGateway._record` (`backend/app/llm/gateway.py:1378-1485`) writes the one `UsageDoc` per
call; after that write it notes the call to the health counters (role, outcome, latency, Demo
flag), fail-open. No row is added or changed (#6), no model call is made, and an observer
failure can never reach the call. The ledger stays the authority for spend; the counters are
for the last hour's rate, errors and latency only.

**HEALTH-D8. Refresh by polling every 15 seconds while the page is visible; no SSE topic.**
Health changes are slow, not events. A topic would add frames to every open Console. Polling
stops when the tab is hidden and resumes with an immediate read when it is shown. The server
caches the assembled snapshot for 5 seconds.

**HEALTH-D9. The page needs `settings:read`; each detail follows the grant of the page that
already shows it.** Source names and rows need `sources:read`; spend needs `cost:view` (the rule
of `GET /api/budget/status`, `backend/app/api/routes_models.py:1032-1067`); provider rows need
`models:read`; investigation counts need `cases:read` (`GET /api/investigations/active`); worker
rows and their errors need `automation:read` (`GET /api/schedulers/health`,
`backend/app/api/routes_schedulers.py:15-27`); the audit trail block needs `audit:view`. A
withheld block is `null` and named in `restricted`. The verdict and its check titles are
visible to every reader, because a reader who can open Health must learn that the deployment is
unhealthy even when the detail belongs to another page.

**HEALTH-D10. Reading Health and copying diagnostics write no audit row.** The figures are
operational, not tenant records, and every one of them is already readable by the same roles on
other pages that are not audited either (`GET /api/diagnostics/health`,
`GET /api/schedulers/health`, `GET /api/sources/health`). Auditing a 15 second poll would flood
the trail and count itself in the page's own audit figures. If an operator later wants a trail
of copies, a `ViewRecorder` (`backend/app/audit/views.py:238-337`) gives a coalesced row in a
few lines (section 11, Q3).

**HEALTH-D11. Copy diagnostics is built by the server from an allow-list, and checked by a
final scan.** The support summary carries ids, enums, counts, durations, versions and
timestamps only: no source names or ids (sources are numbered), no user names, no case ids, no
host names (`platform.node()` is never read), no URLs, no IP addresses, no free error text and
no environment values. A final walk replaces any string that is not in a closed alphabet, or
that contains `://`, `@` or `/`, with `"redacted"`, and counts it. Tests feed hostile values
through every input.

**HEALTH-D12. Demo mode shows the real server and the Demo's activity, and says so.** While
Demo mode is on, sources, model calls and investigations come from the Demo stack (as on the
Sources page and `GET /api/investigations/active`), spend is what the Budget card shows, and the
process, state store, cache, live updates and audit figures are the real server's. A
`DemoNotice` names the split. The check `store_in_memory` becomes a note while Demo mode is on,
the rule the top bar already applies (`webui/src/soc/AppShell.tsx:1215-1233`). Nothing is
fabricated: a seeded Demo with no model calls reads "No model calls in the last hour".

**HEALTH-D13. Process-local figures say so, and the page notices a second process.** Every
block carries `scope` (`process` or `shared`) and the Console prints it in the group caption.
Each process draws a random 12 hex `instance` id at start. The Console remembers the ids it saw
in the last 5 minutes; with two or more it shows a callout that figures marked "This process"
differ between processes.

**HEALTH-D14. Reading Health never writes or starts work.** No store write (the readiness
sentinel of `backend/app/api/routes.py:248-284` is not used; the latency probe is a read), no
GitHub check, no supervisor call, no source key check, no knowledge seeding, no model call, no
Redis write. Tests assert each.

**HEALTH-D15. Agent quality stays on Agent effectiveness.** Health includes only the public
degradation codes of `_degraded_reasons` (`backend/app/api/routes.py:316-355`) as checks and
links "Open Agent effectiveness" for the corpus and auto-close detail. One home per figure.

**HEALTH-D16. The Settings shell renders Health even when the preferences failed to load.**
Today a preferences failure replaces every section with "Could not load settings"
(`webui/src/soc/pages/Settings.tsx:641-653`). Health needs no preferences, and it is the page
that explains such a failure. When `s=health` is requested and the preferences failed, the
shell shows the load error as a callout above the Health section instead of replacing it.

**HEALTH-D17. The top bar's platform health popover links to Health, within an entry
allowance.** HEALTH may add at most 600 B to the entry chunk in total: the section's metadata
entry (in `settings-sections-meta.ts`, which the command palette brings into the entry) and the
popover link. The link shows only to a viewer with `settings:read`. If the measured addition is
over 600 B, the link is dropped first and the metadata keywords trimmed second. The measured
figure is recorded in the hand-off.

**HEALTH-D18. HEALTH writes its own Help Center pages; REL owns the release records.** The
Help Center text, the console map and the knowledge corpus must match the shipped section, so
HEALTH part 2 writes them. REL owns `CHANGELOG.md`, the release notes JSON, What's new,
`docs/releases/known-limitations.md`, `docs/releases/0.2.1.md`, README, HANDOFF, AGENTS and the
release screenshots; HEALTH hands REL the exact lines (section 10).

**HEALTH-D19. The store latency probe is a read, every 30 seconds, with a 2 second limit.** SQL:
`SELECT 1` on a pooled connection. Elasticsearch: `ping_state()` on the management client. The
in-memory client answers at once. Two consecutive failures make `store_unreachable`; one is not
enough, so a single slow answer cannot flip the verdict.

**HEALTH-D20. Store sizes are read at most every 5 minutes, with honest precision.**
Elasticsearch: exact `count` per read pattern on the management client. SQLite: `count(*)` per
table. PostgreSQL: the planner's estimate `reltuples` (labelled "about"), because `count(*)` on a
large table is a sequential scan. Database bytes: `pg_database_size` and SQLite
`page_count * page_size`; Elasticsearch bytes are not measured (the base client has no stats
call) and say so.

**HEALTH-D21. No dependency, namespace, index, table or mapping.** Python standard library and
existing code only; webui uses existing primitives and a hand-drawn SVG trend line (no chart
library on this page). All new state is process memory.

**HEALTH-D22. A verdict change is announced politely, once.** A polite live region speaks
"Health changed to Degraded" when the verdict changes between two reads, never on the first
read and never on a refresh that keeps it.

**HEALTH-D23. "Since" times are first-seen times in this process.** A check carries the time
this process first saw it hold in an unbroken run of assessments, so "since 10:31" survives
page reloads but not a restart.

**HEALTH-D24. Worker errors are shown redacted, to the roles that see them today.** A
scheduler's `last_error` is free exception text (`backend/app/state.py:3073-3074`). Health shows
it through `audit.changes.redact_text`, cut to 200 characters, only to `automation:read`, the
audience of `GET /api/schedulers/health`. The support summary never carries it.

**HEALTH-D25. The daily event review is read through the scheduler health contract, not a HUNT
import.** HUNT registers its worker in `AppState._scheduler_health` and `scheduler_health()`.
Health lists every worker `scheduler_health()` returns, labels known ids and humanises unknown
ones, and shows `next_run_at` when a worker provides it. Health compiles and passes whether or
not HUNT has merged.

---

## 3. Verified current state

Every place this package reads or changes, as it stands on `claude/round20` (from `92ace0fe`).

### 3.1 Backend signals that exist today

| Signal | Where | Notes for Health |
|---|---|---|
| Public health: state store readiness plus opaque degradation codes | `backend/app/api/routes.py:358-380`, codes `:309-313`, `_degraded_reasons` `:316-355` | Anonymous, polled every 15 s by the shell; codes only. Health reuses `_degraded_reasons`. |
| Liveness, readiness, build identity | `backend/app/api/routes.py:383-391`, `:393-410`, `:413-438` | Readiness writes a sentinel (`:248-284`); Health never calls it (HEALTH-D14). Build identity fields are reused. |
| Public paths list | `backend/app/api/deps.py:26-31`, `:70`, `:138-146` | Exact-match; `/api/health/runtime` is therefore authenticated. |
| Operator diagnostics roll-up | `backend/app/api/routes_diagnostics.py:2114-2207` (`settings:read`) | Corpus, migration, provider, auto-close, loop lag. Health reuses its blocks, not the route. |
| Event loop lag monitor | `backend/app/api/routes_diagnostics.py:156-243`, start and stop `:246-261`, block `:264-277`; started at `backend/app/state.py:3812-3817`, stopped at `:4858-4863` | 100 ms ticker, worst and p99 over 60 s. "A measurement, never an alert" for that endpoint; Health adds its own thresholds (HEALTH-D4). |
| SQL schema migration state | `backend/app/stores/sql/engine.py:56`, block `backend/app/api/routes_diagnostics.py:1531-1572` | Reused. |
| Provider health tracker | `backend/app/llm/provider_health.py:217`, `STALE_AFTER_SECONDS` `:55`, threshold `:61`, `snapshot()` `:333-363`; owned by `backend/app/state.py:198` | Per provider and channel: state, consecutive failures, failure class, times; breaker snapshot. |
| AI runtime readiness | `backend/app/llm/readiness.py:127-148`, `:165-173` | `{ready, provider}`; reads the custom models KV (fail-soft). |
| Gateway ledger write | `backend/app/llm/gateway.py:1378-1485`, the store write `:1480-1483`; Demo flag `self._demo` | The one place every call is recorded. |
| Usage ledger summary | `backend/app/stores/usage.py:239-301` | Exact aggregation; used through the budget gate only. |
| Budget status and spend withholding | `backend/app/engine/budget.py:158-183`; route `backend/app/api/routes_models.py:1028-1067`; gate helper `:1125-1135` | Reused with the same `cost:view` rule. |
| Scheduler health | rows `backend/app/state.py:158-171`, gate `:3029-3042`, attempt/success/failure `:3064-3074`, `scheduler_health()` `:3092-3142`; route `backend/app/api/routes_schedulers.py:15-27` (`automation:read`) | Four workers today; HUNT adds one (HEALTH-D25). `last_error` is free text. |
| Poller manager | per-source last tick `backend/app/engine/poller_manager.py:360-373`; loop and start `:669-688` | In-memory; `_task` alive tells whether collection runs. |
| Source health rows and coverage | `backend/app/engine/source_health.py:78-178`, rollup `:180`; `_sources_health_rows` `backend/app/api/routes.py:1885-1896`; route `:1899-1928`; coverage `:1931-2000`; classified errors `backend/app/engine/source_insights.py:629-638`; Demo overlay `backend/app/state.py:4731` | Health reuses the row builder and the enrichment of rows, never the route (it schedules the key check). |
| Push receiver state | `backend/app/engine/receiver_status.py:20`, `:50-104` | Process-local states `running`, `listening`, `retrying`, `stopped`; `bound` holds an address and is never shown by Health. |
| Investigation registry and gate | `backend/app/engine/investigation_registry.py:53-58` (bounds), `:288-299`, `:328-336`; gate `backend/app/engine/investigation_gate.py:21-29`; slots `backend/app/api/routes_investigations.py:51-74`; wiring `backend/app/state.py:210-221` | Process-local; `state.investigations` switches to the Demo registry. |
| Chat turn registry | `backend/app/api/routes_chat.py:657-700`, `acquire` `:679-686`; property `backend/app/state.py:1466-1475`; limits `backend/app/config.py:2263-2268` (12 per person and 48 at once by default) | `active` count; busy refusals are not counted today. |
| Event bus | constants `backend/app/realtime.py:65-78`; `_Subscriber` `:236-275`; `EventBus` `:282-326`; fan-out `:376-411` (offer at `:409-410`); register and evict `:505-517`; singleton `:706` | `subscriber_count` only; dropped frames are counted per subscriber and reset when sent; no cumulative counters. |
| Cache | `backend/app/cache.py:25-117` | Redis or a 10,000 entry in-memory fallback; no hit or error counters. |
| Enrichment providers | `backend/app/api/routes_enrichment.py:115-180`; registry `backend/app/state.py:2400` | `enabled_by_config`, `keyless`, `key_present` per provider class. |
| Audit writers | Elasticsearch `backend/app/audit/audit_log.py:72-101`; SQL `backend/app/stores/sql/repositories.py:1488-1500`; base `backend/app/stores/base.py:891-908` | `write()` swallows and logs; every path ends in `write_strict()`. No counters. View row drops: `backend/app/audit/views.py:336-347`. |
| Jobs | registry store `backend/app/stores/jobs.py:40` (`MAX_JOBS` 1000), `:411`, `_load_strict` `:486-489`; runner `backend/app/engine/jobs.py:351-440`; statuses `backend/app/constants.py:875-883`; `Job` `backend/app/models.py:1512-1549` | One KV document; no aggregate read. |
| Release discovery | `backend/app/engine/release_discovery.py:202-265` | Network on cache expiry; Health does not call it (HEALTH-D14). |
| Data volume path | `backend/app/config.py:217` (`jobs_artifact_dir`, default `./data/job-artifacts`) | Health measures its volume. |
| State tables and indices | `backend/app/stores/sql/models.py:30,45,73,93,107`; `backend/app/constants.py:18-35` | For store sizes. |
| Role matrix | `backend/app/rbac/policy.py:439-528` | All six roles: `settings:read`, `sources:read`, `cost:view`, `cases:read`, settings-like `models:read` and `automation:read`. `audit:view`: super admin, SOC manager, auditor. |
| Grant helper | `backend/app/api/deps.py:542` (`resolve_access`), `:1056` (`has_permission`) | Per-block checks. |
| Lifespan | `backend/app/main.py:72-106` | The sampler starts inside `state.startup()`. |
| Route auth coverage test | `backend/tests/test_route_auth_coverage.py:1-60` | A GET with `require_permission` passes unchanged. |

### 3.2 Console today

| Place | Where | Notes |
|---|---|---|
| Settings groups and the meta table | `webui/src/soc/pages/settings/settings-sections-meta.ts:84-99` (groups), `:147` (table), `:498-598` (`organization`) | In the entry chunk through the command palette (`:1-21`). |
| Renderer registry | `webui/src/soc/pages/settings/settings-sections.ts:181-265`, pairing `:273-281` | Every meta id needs a renderer. |
| Settings shell | rail filter `webui/src/soc/pages/Settings.tsx:563-581`; preferences failure `:641-653`; permission guard `:700-725` | HEALTH-D16 changes the failure branch for `s=health`. |
| Settings primitives | `SettingsSection` `webui/src/soc/pages/settings/primitives.tsx:193-231`; `SettingsGroup` `:324-345`; status row `:453-457`; `SettingRow` `:589` | The grammar Health uses. |
| Status words | `webui/src/design-system/status-dot.tsx` | Neutral by default; tone only for exceptions. |
| KPI strip | `webui/src/soc/components/KpiStrip.tsx:34-52` | At most one per page. |
| Small trend | `webui/src/soc/sources/Sparkline.tsx:1-40` | A bar sparkline; Health draws a line (section 6.6). |
| Demo notice | `webui/src/soc/components/DemoNotice.tsx:29` | One quiet line. |
| Clipboard | `webui/src/lib/clipboard.ts:98` (`copyText`) | Returns a boolean. |
| Lazy API module pattern | `webui/src/lib/api-team.ts:1-20` | `request` from `./api`, never imported by the entry. |
| Existing health calls | `webui/src/lib/api.ts:1056-1060` | `health`, `buildInfo` (entry). Not changed. |
| Top bar health pill and popover | `healthView` `webui/src/soc/AppShell.tsx:420-516`; Demo muting `:1202-1240`; popover `:1708-1747` | HEALTH-D17 adds one link. |
| Agent health diagnostics | `webui/src/soc/components/HealthDiagnostics.tsx:1-35`; used by `webui/src/soc/pages/AgentEffectiveness.tsx:57` | Unchanged; Health links to it. |
| Route ids | `webui/src/soc/registry.tsx:290` (`case_manager`), `:404` (`effectiveness`), `:409` (`cost`), `:418` (`batchjobs`, labelled Jobs), `:446` (`sources`), `:448` (`audit`), `:455` (`tuning`) | For check links. |
| Entry budget | `webui/src/soc/__tests__/bundle-first-paint.test.ts:220-221`, `:360-370` | Baseline 317,962 B plus 1,024 B. |

---

## 4. Contracts

### 4.1 Configuration

None. No `Preferences` key, no environment variable, no `Secrets` field (HEALTH-D4). The
constants in section 4.8 live in `backend/app/engine/health_assess.py` and the sampler cadences
in `backend/app/engine/runtime_health.py`.

### 4.2 Models

New file `backend/app/models_health.py` (kept apart from `models.py`, as
`models_sources.py` is). Pydantic v2, `from __future__ import annotations`, every model
`extra="forbid"` on input (there is none) and plain on output. Times are ISO 8601 UTC strings.
Byte counts are integers. `None` always means "not measured" and pairs with an entry in
`summary.unknowns`, never with a zero.

```python
HealthVerdict = Literal["healthy", "degraded", "unhealthy"]
HealthSeverity = Literal["unhealthy", "degraded", "note"]
HealthSectionId = Literal[
    "application", "store", "sources", "ai", "background", "realtime", "caches", "audit",
]
HealthScope = Literal["process", "shared"]
HealthRestriction = Literal[
    "source_rows", "providers", "spend", "investigations", "workers", "audit",
]

class HealthCheck(BaseModel):
    id: str                      # one of HEALTH_CHECK_IDS (section 4.8)
    severity: HealthSeverity
    section: HealthSectionId
    title: str                   # code-built sentence, plain text
    detail: str                  # code-built sentence, plain text, may hold numbers
    since: str | None            # first seen in this process (HEALTH-D23)
    link: str | None             # one of HEALTH_LINKS (section 4.8), or None

class HealthUnknown(BaseModel):
    id: str                      # the signal, e.g. "store.sizes", "process.memory"
    section: HealthSectionId
    reason: str                  # code-built sentence

class HealthSummary(BaseModel):
    verdict: HealthVerdict
    sentence: str                # section 6.3
    checks: list[HealthCheck]    # unhealthy, then degraded, then note; catalogue order within
    unknowns: list[HealthUnknown]
    instance: str                # 12 lowercase hex, drawn once per process
    generated_at: str

class ProcessMemory(BaseModel):
    rss_bytes: int | None
    peak_rss_bytes: int | None
    limit_bytes: int | None
    limit_source: Literal["cgroup_v2", "cgroup_v1", "none"]
    used_fraction: float | None  # rss / limit, 0 to 1

class ProcessCpu(BaseModel):
    percent_1m: float | None     # process CPU over the last minute, percent of one core
    cores: float | None          # cgroup quota / period, else len(os.sched_getaffinity(0))
    load_1m: float | None        # os.getloadavg()[0]

class EventLoopReading(BaseModel):
    available: bool
    p99_ms: float | None
    worst_ms: float | None
    samples: int
    window_seconds: float
    reason: str

class DiskReading(BaseModel):
    total_bytes: int
    free_bytes: int
    free_fraction: float

class ApplicationBlock(BaseModel):
    scope: HealthScope = "process"
    version: str
    release_channel: Literal["stable", "testing"]
    commit_sha: str              # as /api/health/build-info ("unknown" when unstamped)
    build_time: str
    provenance_complete: bool
    started_at: str
    uptime_seconds: int
    python_version: str          # platform.python_version()
    python_implementation: str   # platform.python_implementation()
    platform: str                # f"{platform.system()} {platform.machine()}"; never node()
    libraries: dict[str, str]    # installed versions of fastapi, pydantic, uvicorn,
                                 # sqlalchemy, elasticsearch, redis, langgraph (absent skipped)
    memory: ProcessMemory
    cpu: ProcessCpu
    event_loop: EventLoopReading
    threads: int                 # threading.active_count()
    asyncio_tasks: int           # len(asyncio.all_tasks())
    open_files: int | None
    open_files_limit: int | None
    data_volume: DiskReading | None

class SchemaMigrationReading(BaseModel):
    state: str                   # ok | failed | not_applicable | pending
    failed: bool
    remediation: str             # SQL statements, as GET /api/diagnostics/health gives them

class StoreSizes(BaseModel):
    cases: int | None
    audit_rows: int | None
    usage_rows: int | None
    kv_documents: int | None
    knowledge_chunks: int | None # SQL rag_chunks; None on Elasticsearch
    approximate: bool            # True on PostgreSQL (planner estimates)
    database_bytes: int | None
    read_at: str

class StoreBlock(BaseModel):
    scope: HealthScope = "shared"
    backend: Literal["postgres", "sqlite", "elasticsearch"]
    store_type: str              # the class name the public /api/health already shows
    persistent: bool             # False for the in-memory client
    reachable: bool | None
    latency_ms: float | None     # the last probe
    latency_p95_ms_5m: float | None
    last_probe_at: str | None
    last_ok_at: str | None
    schema_migration: SchemaMigrationReading
    sizes: StoreSizes | None

class SourceRow(BaseModel):
    source_id: str
    name: str
    source_type: str
    kind: Literal["pull", "push", "unknown"]
    enabled: bool
    state: Literal[
        "collecting", "waiting", "failing", "silent", "off", "paused",
        "receiving", "retrying", "stopped",
    ]
    reason: str | None           # status_reason (a code-built sentence), else None
    poll_error_kind: str | None  # closed vocabulary of source_insights
    last_poll_at: str | None
    last_event_at: str | None
    lag_seconds: int | None      # now minus the newest event seen
    events_per_min: float
    receiver_restarts: int | None

class CollectionReading(BaseModel):
    running: bool
    paused_reason: Literal["kill_switch", "setup_incomplete", "demo", "polling_off"] | None
    interval_seconds: int
    last_pass_at: str | None     # newest last tick across pull pollers

class SourcesBlock(BaseModel):
    scope: HealthScope = "shared"
    total: int
    enabled: int
    failing: int
    silent: int
    retrying: int
    events_per_min: float
    events_24h: int
    worst_last_event_seconds: int | None
    collection: CollectionReading
    rows: list[SourceRow] | None # None without sources:read
    rows_total: int

class ProviderRow(BaseModel):
    provider: str
    channel: str                 # completion | embedding
    state: str                   # ok | unauthenticated | quota_exhausted | unavailable | unsupported
    consecutive_failures: int
    last_failure_class: str
    last_success_at: str | None
    last_failure_at: str | None

class RoleCalls(BaseModel):
    role: str
    calls: int
    errors: int

class CallStats(BaseModel):
    scope: HealthScope = "process"
    window_minutes: int          # 60, or fewer when the process is younger
    calls: int
    errors: int                  # outcome "error"
    capped: int                  # outcome "capped"
    error_rate: float | None     # errors / calls; None with no calls
    latency_p50_ms: int | None   # upper bound of the histogram bin (approximate)
    latency_p95_ms: int | None
    by_role: list[RoleCalls]     # at most 12, by calls descending

class SpendReading(BaseModel):
    scope: HealthScope = "shared"
    budget_enabled: bool
    on_exceed: str
    today_usd: float | None
    daily_cap_usd: float | None
    daily_fraction: float | None
    daily_band: Literal["ok", "warn", "over"]
    month_usd: float | None
    monthly_cap_usd: float | None
    chat_today_usd: float | None # excluded_today
    events_share: float | None
    events_share_reached: bool
    events_share_reached_at: str | None

class AiBlock(BaseModel):
    runtime_ready: bool
    runtime_provider: str | None # None without models:read
    providers: list[ProviderRow] | None
    breaker_enforcing: bool
    breaker_open_keys: int
    calls: CallStats
    spend: SpendReading | None   # None without cost:view

class WorkerRow(BaseModel):
    id: str                      # scheduler id, or one of the built-in loop ids (6.5.5)
    state: Literal["running", "waiting", "paused", "off", "failing", "stopped"]
    cadence: str                 # the scheduler's cadence token, or "continuous"
    last_attempt_at: str | None
    last_success_at: str | None
    next_run_at: str | None
    processed: int | None
    error: str | None            # redacted, 200 characters (HEALTH-D24)
    scope: HealthScope

class JobKindCount(BaseModel):
    kind: str
    active: int
    failed_24h: int

class JobsReading(BaseModel):
    scope: HealthScope = "shared"
    readable: bool
    queued: int
    running: int
    succeeded_24h: int
    partial_24h: int
    failed_24h: int
    cancelled_24h: int
    oldest_queued_seconds: int | None
    by_kind: list[JobKindCount]  # at most 8, active first

class InvestigationsReading(BaseModel):
    scope: HealthScope = "process"
    queued: int
    running: int
    finished_recently: int       # the registry's recent window (120 s)
    slots_in_use: int
    slots_cap: int
    oldest_queued_seconds: int | None

class ChatReading(BaseModel):
    scope: HealthScope = "process"
    turns_running: int
    people: int
    per_user_limit: int
    global_limit: int
    refused_15m: int

class BackgroundBlock(BaseModel):
    workers: list[WorkerRow] | None   # None without automation:read
    jobs: JobsReading
    investigations: InvestigationsReading | None  # None without cases:read
    chat: ChatReading

class RealtimeBlock(BaseModel):
    scope: HealthScope = "process"
    enabled: bool
    subscribers: int
    max_subscribers: int
    published_15m: int
    dropped_15m: int
    evicted_15m: int
    history_topics: int
    heartbeat_seconds: int

class CacheFamily(BaseModel):
    family: str                  # first segment of the cache key: "enrich", "notify", ...
    reads: int
    hits: int

class CacheReading(BaseModel):
    scope: HealthScope = "process"
    backend: Literal["redis", "memory"]
    configured: bool             # a Redis URL is set
    reachable: bool | None
    ping_ms: float | None
    reads_15m: int
    hits_15m: int
    errors_15m: int
    hit_rate: float | None
    memory_entries: int
    memory_cap: int
    families: list[CacheFamily]  # at most 8

class EnrichmentReading(BaseModel):
    enabled: bool
    providers_on: int
    providers_need_key: int      # on, keyed, key not present
    keyless_on: int

class CachesBlock(BaseModel):
    cache: CacheReading
    enrichment: EnrichmentReading

class AuditBlock(BaseModel):
    scope: HealthScope = "process"
    writes_15m: int
    failed_15m: int
    writes_1h: int
    failed_1h: int
    last_write_at: str | None
    last_failure_at: str | None
    failed_since_start: int
    view_rows_dropped: int

class HealthHistory(BaseModel):
    window: Literal["hour", "day"]
    step_seconds: int            # 10 or 300
    started_at: str              # the first point's time
    end_at: str                  # the last point's time
    series: dict[str, list[float | None]]   # ids in section 5.1, equal lengths

class RuntimeHealth(BaseModel):
    schema_version: Literal[1] = 1
    summary: HealthSummary
    demo_active: bool
    application: ApplicationBlock
    store: StoreBlock
    sources: SourcesBlock
    ai: AiBlock
    background: BackgroundBlock
    realtime: RealtimeBlock
    caches: CachesBlock
    audit: AuditBlock | None     # None without audit:view
    history: HealthHistory | None
    restricted: list[HealthRestriction]
```

The support summary, `HealthSupportSummary`, is a separate model (section 5.7) with only ids,
enums, numbers, versions and timestamps.

**Console types.** New `webui/src/lib/types-health.ts` mirrors every model above field for field
(TypeScript unions for the literals, `number | null` for optional numbers). It is imported only
by the lazy Health chunk. `webui/src/lib/types.ts` is not edited. A type-only pin file,
`webui/src/lib/types-health.pins.ts`, pins every mirror to the generated OpenAPI contract
(`api-types.gen.ts`) in the pattern of `webui/src/lib/types-logs.pins.ts:1-30`, so `tsc
--noEmit` fails when a backend model changes without its mirror; the Vitest
`webui/src/lib/__tests__/types-health.samples.test.ts` parses the part 1 sample JSON (section 8)
through the view model and fails on a missing or extra key.

### 4.3 Routes

New router `backend/app/api/routes_health.py` (`router = APIRouter(prefix="/api",
tags=["health"])`), discovered by `main.py::discover_feature_routers()`.

**`GET /api/health/runtime`**

- Permission: `require_permission("settings", "read")`. Authenticated (not in
  `PUBLIC_API_PATHS`). The forced password change rule applies as for every route.
- Query: `history`: `none` | `hour` | `day`, default `hour`. Any other value: `422` (FastAPI
  validation of a `Literal`).
- Response `200`: `RuntimeHealth`, `response_model=RuntimeHealth`. Header
  `Cache-Control: no-store`.
- Per-viewer filtering after the shared snapshot (section 5.5): blocks withheld per HEALTH-D9
  and named in `restricted`. Check titles are never filtered (they carry counts and closed
  words only). Check details are filtered in exactly two cases: a provider token is replaced
  for a viewer without `models:read`, and a source's reason sentence is replaced for a viewer
  without `sources:read` (section 4.8 gives the replacement words).
- Errors: `401` (not signed in), `403` (no `settings:read`; the standard
  `require_permission` body), `403 password_change_required`, `422` (bad `history`),
  `503 {"detail": {"code": "health_unavailable"}}` only if the assembler itself raises (a
  defect; logged with the exception class). A dependency that fails is never an error: it is an
  unknown.

**`GET /api/health/runtime/support`**

- Permission: `settings:read`. Same filtering rules: a block the viewer cannot read is absent
  from the summary too.
- Response `200`: `HealthSupportSummary` (section 5.7). Header `Cache-Control: no-store`.
- Errors: as above, without `422`.

Both routes are `async`, never await a network call outside the 2 to 3 second bounded reads of
section 5.5, and are not rate limited beyond the existing middleware (the page polls once per
15 s).

### 4.4 Permissions

| Block or field | Grant beyond `settings:read` | Built-in roles that see it |
|---|---|---|
| The page, `summary`, `application`, `store`, `sources` counts and collection, `ai` readiness and calls, `background.jobs`, `background.chat`, `realtime`, `caches` | none | all six |
| `sources.rows` | `sources:read` | all six |
| `ai.runtime_provider`, `ai.providers` | `models:read` | all six (settings-like read) |
| `ai.spend` | `cost:view` | all six |
| `background.investigations` | `cases:read` | all six |
| `background.workers` (with redacted errors) | `automation:read` | all six (settings-like read) |
| `audit` | `audit:view` | super admin, SOC manager, auditor |

A custom role sees exactly what its grants allow. With authentication off, or with
role-based access off, every caller holds every grant (`backend/app/rbac/policy.py:13-15`). Never shown to anyone: host names, URLs, IP
addresses, bound receiver addresses, environment values, secret values or names, user names,
case ids, raw provider responses, raw log values.

### 4.5 Audit

No new audit action and no audit row (HEALTH-D10). `backend/app/audit/event_categories.json`
is not edited. The audit writers gain counters only (section 4.10).

### 4.6 Storage

None. No KV namespace, index, table, mapping or file. Everything new is process memory: the
sampler rings, the counters, the "since" map and the response cache. A tiered reset does not
need to clear anything; the factory reset leaves the process counters as they are (they hold no
tenant data), and the in-memory rings restart with the process.

### 4.7 SSE topics

None (HEALTH-D8). `_REALTIME_TOPICS` (`backend/app/api/routes.py:451-453`) is not edited.

### 4.8 The check catalogue

`backend/app/engine/health_assess.py` holds `HEALTH_CHECK_IDS` (the ordered tuple below),
the thresholds and `HEALTH_LINKS` (the closed set of link targets). Titles and details are built
in code from numbers and closed vocabularies; a provider token is the configured provider
(`openai`, `anthropic`, a custom model's provider token), which `models:read` readers already
see, and the title names it only as "A model provider" so every reader may see it; the detail
names it only when the viewer has `models:read` (otherwise "Open Models for the provider.").

Thresholds:

| Constant | Value |
|---|---|
| `LOOP_DEGRADED_MS` | 250 (p99, two consecutive sampler readings) |
| `LOOP_UNHEALTHY_MS` | 2,000 (p99, two consecutive sampler readings) |
| `MEMORY_DEGRADED_FRACTION` / `MEMORY_UNHEALTHY_FRACTION` | 0.80 / 0.90 of a known limit |
| `DISK_DEGRADED` | free under 10% **and** under 5 GiB |
| `DISK_UNHEALTHY` | free under 2% **or** under 512 MiB |
| `FILES_DEGRADED_FRACTION` | 0.80 of the soft limit |
| `STORE_SLOW_P95_MS` | 1,000 over 5 minutes, at least 5 probes |
| `MODEL_ERRORS_MIN_CALLS` / `MODEL_ERRORS_RATE` | 5 calls / 0.5, over 15 minutes |
| `AUDIT_FAILING_MIN` | 3 failed writes in 15 minutes and the newest write failed |
| `QUEUE_WAIT_NOTE_SECONDS` | 600 |

Links (`HEALTH_LINKS`): `#/settings?s=health&a=health-<section>` for each section,
`#/sources`, `#/batchjobs`, `#/audit`, `#/effectiveness`, `#/case_manager`, `#/tuning`,
`#/models`, `#/settings?s=keys`, `#/settings?s=advanced`, `#/settings?s=storage`. The Console
renders a link only when the viewer may open its target (the rail's permission check), else the
anchor of the Health group.

| # | id | Severity | Section | Holds when | Title | Detail | Link |
|---|---|---|---|---|---|---|---|
| 1 | `store_unreachable` | unhealthy | store | the last two read-only probes failed or timed out (with no sampler running: the route's own probe failed) | The state store is not answering | Cases, audit rows and settings cannot be saved until it answers. It last answered at {time}. (or: It has not answered since this server started.) | store anchor |
| 2 | `schema_migration_failed` | unhealthy | store | migration `state == "failed"` | The database upgrade did not finish | Approvals and supervised updates cannot record their audit rows. Run the statements shown under State store. | store anchor |
| 3 | `audit_failing` | unhealthy | audit | at least 3 failed writes in 15 minutes and the newest write failed | Audit rows are not being saved | {n} audit writes failed in the last 15 minutes and none has been saved since {time}. | audit anchor |
| 4 | `collection_stopped` | unhealthy | sources | real stack, setup complete, polling on, kill switch off, Demo off, at least one enabled pull source, and the poller manager's loop task is not running | Log collection has stopped | Polling is on, but the collection loop is not running. Restart the backend. | `#/sources` |
| 5 | `memory_critical` | unhealthy | application | `used_fraction >= 0.90` | Memory is nearly used up | This server uses {rss} of its {limit} limit. | application anchor |
| 6 | `disk_critical` | unhealthy | application | data volume under 2% or 512 MiB free | The data volume is nearly full | {free} free of {total}. Exports stop, and a SQLite store stops saving, when it is full. | application anchor |
| 7 | `loop_stalled` | unhealthy | application | p99 at or over 2,000 ms in two consecutive readings | The server is stalling | The event loop ran up to {p99} late in the last minute. Chat answers, live updates and receivers stall with it. | application anchor |
| 8 | `store_in_memory` | degraded (note while Demo mode is on) | store | `persistent == False` | State is kept in memory | Cases, audit rows and settings are lost when the backend restarts. Set the state backend to PostgreSQL or Elasticsearch. | store anchor |
| 9 | `store_slow` | degraded | store | 5 minute probe p95 at or over 1,000 ms with at least 5 probes | The state store is slow | Its answers took up to {p95} in the last 5 minutes. | store anchor |
| 10 | `ai_not_ready` | degraded | ai | setup complete, Demo off, `ai_runtime_status` not ready | Investigations cannot call a model | There is no usable key for {provider}. Cases go to a person until one is added. | `#/settings?s=keys` |
| 11 | `provider_unauthenticated` | degraded | ai | a provider row in state `unauthenticated` | A model provider is rejecting its key | {provider} refused the last {n} calls as unauthenticated. No case closes on a failed call. | `#/models` |
| 12 | `provider_quota` | degraded | ai | state `quota_exhausted` | A model provider's quota is used up | {provider} refused the last {n} calls for quota or rate limits. | `#/models` |
| 13 | `provider_unavailable` | degraded | ai | state `unavailable` or `unsupported` | A model provider is not answering | {provider} failed the last {n} calls. | `#/models` |
| 14 | `model_errors_high` | degraded | ai | 15 minute calls at least 5 and error share at least 0.5 | Most model calls are failing | {errors} of {calls} model calls failed in the last 15 minutes. | ai anchor |
| 15 | `knowledge_empty` | degraded | ai | `rag_corpus_empty` in `_degraded_reasons` | The knowledge corpus is empty | Investigations run without runbook, ATT&CK or precedent context, and automatic closes cannot happen. | `#/effectiveness` |
| 16 | `knowledge_refused` | degraded | ai | `rag_projection_refused` | A knowledge rebuild was refused | The last rebuild would have emptied the corpus, so the existing corpus was kept. | `#/effectiveness` |
| 17 | `sources_failing` | degraded | sources | one or more enabled pull sources whose last poll failed | 1 source is failing to collect / {n} sources are failing to collect | The first reason: {status_reason}. (without `sources:read`: Open Sources for the reasons.) | `#/sources` |
| 18 | `sources_silent` | degraded | sources | one or more enabled sources marked silent | 1 source has gone quiet / {n} sources have gone quiet | No events have arrived for longer than usual. | `#/sources` |
| 19 | `receivers_retrying` | degraded | sources | one or more enabled push receivers in `retrying` | 1 receiver is restarting / {n} receivers are restarting | It stopped with an error and is trying again. | `#/sources` |
| 20 | `worker_failing` | degraded | background | a worker whose last attempt is newer than its last success and has an error (one check per worker, id `worker_failing:<worker id>`) | {Worker label} is failing | Its last pass failed at {time}. Its last success was {time} (or: It has not succeeded since this server started.) | `#/tuning` for tuner and baseline, background anchor otherwise |
| 21 | `budget_reached` | degraded | ai | budget enabled, `on_exceed == "block"`, daily band `over` | Today's AI budget is spent | New investigations go to a person until the budget resets at 00:00 UTC. Chat is outside the budget. | `#/cost` |
| 22 | `cache_unreachable` | degraded | caches | a Redis URL is set and the cache is not connected, or the last ping failed | The cache server is not answering | Enrichment results and notification de-duplication use this server's memory until it answers. | caches anchor |
| 23 | `memory_high` | degraded | application | `used_fraction >= 0.80` (and not critical) | Memory is running high | This server uses {rss} of its {limit} limit. | application anchor |
| 24 | `disk_low` | degraded | application | data volume under 10% and under 5 GiB free (and not critical) | The data volume is running low | {free} free of {total}. | application anchor |
| 25 | `loop_lagging` | degraded | application | p99 at or over 250 ms in two consecutive readings (and not stalled) | The server is slow to respond | The event loop ran up to {p99} late in the last minute. | application anchor |
| 26 | `files_high` | degraded | application | open files at or over 80% of the soft limit | Open files are near the limit | {open} of {limit} file handles are open. | application anchor |
| 27 | `jobs_unreadable` | degraded | background | the jobs registry read failed or timed out | Background jobs cannot be read | The jobs registry did not answer, so queued jobs may not start. | `#/batchjobs` |
| 28 | `live_updates_full` | degraded | realtime | subscribers evicted at the cap in the last 15 minutes | Live updates are at capacity | {n} browsers were disconnected in the last 15 minutes because {max} were already connected. | realtime anchor |
| 29 | `demo_on` | note | application | Demo mode is on | Demo mode is on | Sources, model calls and investigations shown here are the Demo's. | none |
| 30 | `kill_switch_on` | note | ai | `caps.kill_switch` | The kill switch is on | Automated investigation is stopped. Manual investigation still works. | `#/settings?s=advanced` |
| 31 | `polling_off` | note | sources | `polling_enabled` false | Polling is off | Pull sources are not collected. Push receivers still receive. | `#/settings?s=general` |
| 32 | `setup_incomplete` | note | application | `setup_complete` false | Setup is not finished | Collection and scheduled work start once setup is finished. | none |
| 33 | `cache_memory_only` | note | caches | no Redis URL | No cache server is configured | This server keeps its cache in memory, and a restart empties it. | caches anchor |
| 34 | `budget_warning` | note | ai | daily band `warn` | AI spend has passed {pct} of today's budget | Investigations continue until the budget is spent. | `#/cost` |
| 35 | `events_share_reached` | note | ai | events share reached today | Event investigations reached their share of the budget | Event clusters wait in Active until tomorrow; alerts are still investigated. | `#/cost` |
| 36 | `chat_busy` | note | background | turns running equal the global limit now, or refusals in the last 15 minutes | Chat is at capacity / {n} chat questions were turned away | New questions wait until an answer finishes. / The chat limit of {limit} answers at once was reached in the last 15 minutes. | background anchor |
| 37 | `live_updates_dropped` | note | realtime | frames dropped for slow browsers in the last 15 minutes | Some live updates were dropped | {n} updates were dropped for slow browsers in the last 15 minutes; those browsers reloaded their data. | realtime anchor |
| 38 | `investigations_waiting` | note | background | the oldest queued run has waited 10 minutes or more | Investigations are waiting for a slot | The oldest has waited {duration}. {in_use} of {cap} slots are in use. | `#/case_manager` |
| 39 | `jobs_failed` | note | background | failed jobs finished in the last 24 hours | 1 background job failed in the last 24 hours / {n} background jobs failed in the last 24 hours | Open Jobs for the reasons. | `#/batchjobs` |
| 40 | `build_unstamped` | note | application | `provenance_complete` false | This build is not fully stamped | Its commit or build time is unknown, so supervised updates refuse it. | none |
| 41 | `breaker_open` | note | ai | one or more breaker keys open | The circuit breaker is open for {n} model keys | It is advisory unless enforcement is on; enforced, calls on those keys go to a person. | `#/models` |

Precedence inside a family: `memory_critical` replaces `memory_high`; `disk_critical` replaces
`disk_low`; `loop_stalled` replaces `loop_lagging`. Pluralised titles use the singular for 1.
Durations use the Console's duration words in the detail ("3 min", "2 h 10 min"), times are
UTC `HH:MM` in the server text and the Console reformats `since` in the viewer's zone. Every
string is plain text, never markup.

### 4.9 Demo behaviour

While Demo mode is on (`state.demo_active`):

| Block | Source in Demo mode |
|---|---|
| `application`, `store`, `realtime`, `caches`, `audit` | The real server (these are the process the viewer is talking to). |
| `sources` | `state.demo_source_health_overlay()` enriched with `source_insights.enrich_demo_health_rows`, exactly what the Sources page reads. `collection.paused_reason = "demo"`; `collection_stopped` never holds. |
| `ai.calls` | Gateway counters tagged Demo only. |
| `ai.spend` | `_budget_gate(state).status()`, what the Budget card shows. |
| `ai.runtime_ready` | `ai_runtime_status_for(state)`, which reads Demo as ready (the mock runtime). |
| `background.investigations` | `state.investigations` (the Demo registry); slots as `routes_investigations.py:63-67` count them in Demo. |
| `background.jobs`, `background.workers`, `background.chat` | The real registry, schedulers (gated "paused" by Demo) and chat registry. |
| `summary` | The same `assess()`; adds `demo_on`; `store_in_memory` is a note. |

The response cache keys on `state.demo_run_id or "real"`, so a Demo snapshot is never served
after Demo mode ends. The Console shows one `DemoNotice` (section 6.8).

### 4.10 Instrumentation added to existing modules

Each hook is additive, synchronous, constant time, wrapped so an exception is swallowed and
logged at debug, and holds no lock across an await. `engine/runtime_health.py` imports only the
standard library at module level (anything from `app` is imported inside the functions that
need it), so `realtime.py`, `cache.py`, `llm/gateway.py`, the audit writers and
`api/routes_chat.py` can import it without an import cycle; a test imports each of them in a
fresh interpreter to prove it.

1. **Gateway** `backend/app/llm/gateway.py`, inside `_record` immediately after the store write
   (`:1480-1483`, after `receipt.recorded = True`):
   `runtime_health.note_llm_call(role=role, outcome=outcome.value, latency_ms=latency_ms,
   demo=self._demo)` in `try`/`except Exception`. A failed store write raises before the note,
   so the counters only count recorded calls, as the ledger does. One import at module top:
   `from ..engine import runtime_health`. No other line changes.
2. **Event bus** `backend/app/realtime.py`: `EventBus.__init__` adds `self._counts =
   runtime_health.MinuteCounters(("published", "dropped", "evicted"))` (60 one-minute buckets);
   `_publish` notes `published` once per event and, before each `sub.offer(event)` at `:409-410`,
   notes `dropped` when `len(sub._queue) == sub._maxlen and sub._maxlen > 0`; `_register` notes
   `evicted` for each subscriber it evicts at the cap (`:505-511`). New method `stats() ->
   dict` returning `{subscribers, max_subscribers, history_topics, heartbeat_seconds,
   published_15m, dropped_15m, evicted_15m}`. `clear()` resets the counters.
3. **Cache** `backend/app/cache.py`: counters for reads, hits and errors in 60 one-minute
   buckets, per key family (the first `:` segment of the unqualified key; the first 8 families
   seen are kept, later ones counted as `other`), noted in `get()` (a hit is a non-`None` value,
   an error is the Redis exception path) and `set()` (errors only). New `status() -> dict`:
   `{backend: "redis" if self._redis else "memory", configured: bool(self._url),
   memory_entries: len(self._mem), memory_cap: _MEM_MAX_ENTRIES}` plus the 15 minute counts.
   New `async ping(timeout: float = 1.0) -> float | None` (milliseconds, `None` on failure or no
   Redis), used only by the sampler.
4. **Audit writers** `backend/app/audit/audit_log.py:79` and
   `backend/app/stores/sql/repositories.py:1495`: `write_strict` notes
   `runtime_health.note_audit_write(ok=True)` after a successful append and
   `note_audit_write(ok=False)` in an `except` that re-raises. Every path (`write`, `record`,
   `record_strict`) ends there, so each row is counted once.
5. **Jobs store** `backend/app/stores/jobs.py`: new `async def status_counts(self, *, now_millis:
   int) -> dict` reading the registry once through `_load_strict` (`:486-489`) and folding status
   counts, the 24 hour terminal counts (by `finished_at`), the oldest queued age and per-kind
   counts. No write, no actor, no job id in the result.
6. **Chat turn registry** `backend/app/api/routes_chat.py:664-686`: `__init__` adds
   `self.refusals = runtime_health.MinuteCounters(("refused",))`; `acquire` notes `refused`
   immediately before each `raise ChatTurnBusy(...)`. New read-only properties `people` (the
   number of owners with a running turn). No behaviour change.
7. **AppState** `backend/app/state.py`: next to the lag monitor start (`:3812-3817`), inside the
   same `try`, `runtime_health.start_sampler(self)`; next to the stop (`:4858-4863`),
   `await runtime_health.stop_sampler(self)`. `runtime_health.mark_started()` runs once at the
   top of `startup()` (so uptime is right even when the sampler is not started, as in tests).

### 4.11 When a dependency is unavailable

| Dependency | What Health shows | Verdict effect |
|---|---|---|
| State store does not answer the probe | `store.reachable = false`, last answered time | `store_unreachable` after two failures |
| Store sizes time out (3 s) or fail | `store.sizes = null`, unknown `store.sizes` "did not answer within 3 seconds" | none |
| Jobs registry read fails | `jobs.readable = false`, zero counts | `jobs_unreadable` |
| Source rows fail to build | `sources` counts from what was read, unknown `sources.rows` | none |
| Budget status fails | `spend = null` for every viewer, unknown `ai.spend` | none |
| AI readiness fails (custom models read) | `runtime_ready` from the fail-soft path (`{}` models) | as computed |
| Provider tracker missing | `providers = []`, unknown `ai.providers` | none |
| Redis configured, not connected | `cache.reachable = false` | `cache_unreachable` |
| `/proc` or cgroup files missing | the field `null`, unknown `process.<field>` with "not available on this platform" | none |
| Loop lag monitor not running | `event_loop.available = false` with its reason | none |
| Sampler not running (tests, `start_poller` off) | history `null` with unknown `history` "trends start when the sampler runs"; the route probes the store itself (cached 30 s) | as computed |
| The whole assembler raises | `503 health_unavailable` | n/a |

---

## 5. Behaviour in detail

### 5.1 The sampler

`backend/app/engine/runtime_health.py` owns one `HealthSampler` per process (a module
singleton, as `receiver_status` keeps module state, with `reset()` for tests).

- **Cadence:** a tick every 10 s (`SAMPLE_SECONDS`). Every third tick (30 s) it probes the store;
  every sixth tick (60 s) it pings Redis when a URL is set. The loop sleeps on
  `asyncio.sleep`, measures its own tick duration and never runs two ticks at once.
- **One tick reads, in order, each in its own `try`:** process memory and processor time;
  the loop lag snapshot; open files; the bus `stats()`; the investigation registry's active
  counts; the chat registry's active count; the gateway minute counters; then it runs `assess()`
  over the cached process-local parts to keep the "since" map current (HEALTH-D23) and records
  consecutive-reading flags for the loop thresholds.
- **Hour ring:** `deque(maxlen=360)` of fixed tuples, one per tick:
  `(at, rss_bytes, cpu_percent, loop_p99_ms, store_ms, llm_calls, llm_errors, llm_p95_ms,
  sse_subscribers, investigations_running, chat_turns)`. `store_ms` is the latest probe
  latency (repeated between probes, `None` before the first). `llm_*` are the calls finished
  in that 10 s interval and their p95.
- **Day ring:** every 30th tick folds the last 30 points into one 5 minute point in
  `deque(maxlen=288)`: `(at, rss_max, cpu_mean, loop_p99_max, store_ms_max, llm_calls_sum,
  llm_errors_sum)`.
- **Series ids in the response:** hour: `rss_bytes`, `cpu_percent`, `loop_p99_ms`, `store_ms`,
  `llm_calls`, `llm_errors`, `llm_p95_ms`, `sse_subscribers`, `investigations_running`,
  `chat_turns`; day: `rss_bytes`, `cpu_percent`, `loop_p99_ms`, `store_ms`, `llm_calls`,
  `llm_errors`. A point not measured is `null`.
- **Processor percent:** `(delta(ru_utime + ru_stime) / delta(monotonic)) * 100` between ticks;
  `percent_1m` is the mean of the last 6 values. Percent of one core; `cores` gives the scale.
- **Bounds:** with both rings full and every counter set the sampler holds under 256 KiB (a test
  measures it with `sys.getsizeof` over the structures).
- **Never writes, never raises, never awaits anything unbounded.** The store probe and the
  Redis ping each sit in `asyncio.wait_for` (2 s and 1 s).

### 5.2 Model call counters

`MinuteCounters` is a ring of 60 one-minute buckets keyed by the minute number from
`time.monotonic()`; reading sums the buckets newer than the window. The gateway counter keeps,
per bucket and per Demo flag: calls, errors, capped, per-role calls and errors (at most 12 roles,
then `other`), and a 20-bin latency histogram with upper bounds (ms) 50, 100, 200, 300, 500, 750,
1,000, 1,500, 2,000, 3,000, 5,000, 7,500, 10,000, 15,000, 20,000, 30,000, 45,000, 60,000, 90,000,
infinity. A percentile is the upper bound of the bin that holds its rank (the last finite bound
for the infinity bin), so latency is approximate and the Console says "about". Memory is fixed
whatever the call volume. `window_minutes` is 60, or the minutes since the process started when
fewer.

### 5.3 Process probes

`runtime_health.read_process()` returns the `ApplicationBlock` fields that are not build
identity:

- **Resident memory:** `/proc/self/statm` field 2 times `os.sysconf("SC_PAGE_SIZE")`.
  **Peak:** `resource.getrusage(RUSAGE_SELF).ru_maxrss` (kibibytes on Linux, bytes on
  macOS; the code checks `sys.platform`).
- **Limit:** cgroup v2 `/sys/fs/cgroup/memory.max` (the text `max` means none); else v1
  `/sys/fs/cgroup/memory/memory.limit_in_bytes` (a value at or over 2^60 means none). Read
  once a minute (cached).
- **Cores:** cgroup v2 `/sys/fs/cgroup/cpu.max` (`quota period`, or `max`); v1 `cpu.cfs_quota_us`
  over `cpu.cfs_period_us`; else `len(os.sched_getaffinity(0))`, else `os.cpu_count()`.
- **Open files:** `len(os.listdir("/proc/self/fd"))`; limit `resource.getrlimit(
  resource.RLIMIT_NOFILE)[0]`.
- **Data volume:** `shutil.disk_usage` of `Secrets.jobs_artifact_dir` resolved (or its nearest
  existing parent); for SQLite, the database file's directory when it is on another volume, the
  smaller free figure wins. The path itself is never returned.
- **Libraries:** `importlib.metadata.version` of the fixed list, read once at start.
- **Uptime:** from `mark_started()`; `started_at` is the wall clock at that moment.

### 5.4 State store probe and sizes

- **Probe (sampler, HEALTH-D19):** SQL: `async with engine.connect() as c: await
  c.exec_driver_sql("SELECT 1")`; Elasticsearch: `await state.es.ping_state()`. Latency is the
  monotonic time around it. The last 30 probes (15 minutes) are kept for the 5 minute p95 and the
  consecutive-failure rule. With no sampler, the route probes once, cached 30 s.
- **Sizes (HEALTH-D20), cached 300 s, single flight, 3 s per read:**
  - Elasticsearch: `es.count(pattern, {"query": {"match_all": {}}})` on
    `CASES_READ_PATTERN`, `AUDIT_READ_PATTERN`, `USAGE_READ_PATTERN` and `CONFIG_INDEX` (KV
    documents); `knowledge_chunks` and `database_bytes` `None` with the reason "Elasticsearch
    sizes in bytes are not measured".
  - SQLite: `SELECT count(*) FROM cases` (and `audit`, `usage`, `kv`, `rag_chunks`);
    `PRAGMA page_count` and `PRAGMA page_size` for bytes.
  - PostgreSQL: `SELECT reltuples::bigint FROM pg_class WHERE oid = to_regclass(:name)` for
    each table (a negative or missing value is `None`), `approximate = true`;
    `SELECT pg_database_size(current_database())`.
  - The in-memory client is counted as Elasticsearch (its `count` works).
  - In Demo mode sizes are the real store's (the Demo store is separate and in memory).

### 5.5 Assembling the response

`routes_health.runtime_health(request, history, state)`:

1. Key `(state.demo_run_id or "real", history)`. If a snapshot for the key is younger than
   5 s, use it; if one is being built, await the same future (single flight).
2. Otherwise build, with `asyncio.gather` over bounded reads, each wrapped in
   `asyncio.wait_for` (2 s unless stated) and turned into an unknown on timeout or error:
   - build identity (no I/O: `build_stamp`, `_release_channel` and
     `build_identity_advisories`, as `backend/app/api/routes.py:413-438` computes them) and
     `read_process()` (no I/O beyond local files);
   - the store block (probe results from the sampler; sizes from the 300 s cache, refreshed in
     the background when stale, never awaited past 3 s);
   - source rows: `sources_health_rows(...)` and `source_insights.enrich_health_rows(...)`
     (Demo: the overlay and `enrich_demo_health_rows`), cached 15 s; never
     `source_posture.schedule`;
   - `ai_runtime_status_for(state)` (cached 30 s), the provider snapshot, the breaker snapshot,
     the gateway counters, the budget gate status (cached 60 s, through `_budget_gate`,
     `backend/app/api/routes_models.py:1125`) and `_events_share_reached_at`
     (`routes_models.py:1074`, already cached 60 s; imported, not copied);
   - `state.scheduler_health()` plus the built-in loop states (section 6.5.5);
   - `state.jobs_store.status_counts(...)` (cached 15 s; the attribute is the existing
     `_jobs`, exposed through a read-only property `jobs_store` added beside it);
   - investigation registry counts, chat registry counts, `get_event_bus().stats()`,
     `state.cache.status()` and the latest ping, enrichment provider counts, audit counters and
     `views.RECORDER.dropped + views.TEAM_RECORDER.dropped`;
   - `_degraded_reasons(state)` and `_schema_migration_block(state)`.
3. Run `assess(snapshot, demo_active=...)` and attach "since" times.
4. Store the full snapshot (every block, unfiltered) under the key.
5. Filter for the viewer: one `resolve_access(request)` and its `allows(resource, action)` per
   grant in 4.4; withheld blocks become `None`, `restricted` lists them; check details are
   replaced in the two cases of 4.3 (a provider token without `models:read`, a source reason
   without `sources:read`).
6. Attach `history` per the query (`None` for `none`), and return.

**Budgets:** warm `GET /api/health/runtime` at p95 under 50 ms of server time on the Demo;
worst case (a dependency timing out) under 3.5 s. Response under 40 KiB with `history=hour`,
under 64 KiB with `history=day`.

### 5.6 Assessment

`health_assess.assess(snapshot: HealthSnapshot, *, demo_active: bool, previous_since:
Mapping[str, str], now: datetime) -> tuple[HealthSummary, dict[str, str]]` is pure: it reads
only its arguments, returns the summary and the new "since" map, and is table-driven over
section 4.8. `HealthSnapshot` is an internal dataclass holding the unfiltered blocks plus the
flags the rules need (`loop_p99_consecutive_over`, store probe failures, the degraded codes).
Order: unhealthy, degraded, note; within a severity, catalogue order.

**"Since" bookkeeping.** An assessment evaluates only the sections its snapshot holds (a block
that timed out is `None` and is not evaluated). For each evaluated section, a check that holds
keeps its previous time or gets `now`, and a check that does not hold is dropped from the map;
checks of sections not evaluated keep their entries untouched. The sampler runs the same
function every 10 s over the process-local sections it reads (application, realtime, caches,
audit and the AI call counters), and the route over everything, so the two never erase each
other's times.

The sentence:

| Verdict | Unknowns | Sentence |
|---|---|---|
| healthy | 0 | Every check passed. |
| healthy | n | Every check that could be measured passed. {n} could not be measured. |
| degraded | any | {n} checks need attention. / 1 check needs attention. |
| unhealthy | any | {n} checks failed. {m} more need attention. (the second sentence only when m > 0; singular forms for 1) |

### 5.7 The support summary

`health_assess.support_summary(snapshot, viewer_allows) -> HealthSupportSummary` builds:

```text
schema: 1
generated_at, instance, demo_active
product:   version, release_channel, commit_sha (first 12), build_time, provenance_complete
runtime:   python_version, python_implementation, platform, libraries, uptime_seconds,
           threads, asyncio_tasks, open_files, open_files_limit
verdict:   verdict, checks [{id, severity, since, count?}], unknowns [{id}]
process:   rss_bytes, peak_rss_bytes, limit_bytes, limit_source, cpu percent_1m, cores,
           load_1m, event_loop p99_ms worst_ms samples, data_volume free_fraction
store:     backend, store_type, persistent, reachable, latency_ms, latency_p95_ms_5m,
           schema_migration state, sizes (counts and approximate only)
sources:   counts, collection running and paused_reason, interval_seconds,
           rows [{n, source_type, kind, enabled, state, poll_error_kind, lag_seconds,
           events_per_min}]            (rows only with sources:read; n is 1-based)
ai:        runtime_ready, providers [{provider, channel, state, consecutive_failures,
           last_failure_class}] (models:read), breaker_enforcing, breaker_open_keys,
           calls (all CallStats fields), spend {budget_enabled, on_exceed, daily_band,
           daily_fraction, events_share_reached} (cost:view; never dollar figures)
background: workers [{id, state, cadence, failing}] (automation:read), jobs counts,
           investigations counts (cases:read), chat counts
realtime:  every RealtimeBlock number
caches:    backend, configured, reachable, hit_rate, families [{family, reads, hits}],
           enrichment counts
audit:     every AuditBlock number (audit:view)
redactions: the number of strings the final scan replaced
```

The final scan walks every string value: one that does not match
`^[A-Za-z0-9 _.:+,()-]{0,96}$`, or that contains `://`, `@` or `/`, or that matches an IPv4 or
IPv6 address, becomes `"redacted"` and increments `redactions`. Ids and enums are already in the
alphabet; ISO times, versions and `Linux x86_64` pass.

### 5.8 Restart, replicas and reset

- After a restart: rings, counters, "since" times and the instance id start fresh; the trends
  read "Collecting since {time}" until a full window exists; durable figures (jobs, spend, source
  cursors, store sizes) are right at once.
- Several processes: each answers with its own instance id; the Console's callout (6.8) appears
  after it sees two ids within 5 minutes and clears 5 minutes after the last different id.
- Tiered and factory reset: nothing of Health's is stored; the bus `clear()` resets its
  counters as it already clears subscribers.

### 5.9 Failure modes

| Failure | Behaviour |
|---|---|
| A sub-read raises or times out | Its block or field is `None`, an unknown names it, the rest renders. |
| The sampler task dies | The next `start_sampler` (none until restart) is not attempted; the route reports the history unknown "trends stopped at {time}" and the worker row `health_sampler` reads `stopped`. |
| The gateway observer raises | Swallowed at debug level; the model call is unaffected; counts may be low and the Console's model call figures are labelled "this process". |
| Clock jumps | Minute buckets key on `monotonic`, so wall clock changes do not corrupt windows. |
| A huge burst of calls | Fixed-size buckets and histogram; only counts grow. |
| Many viewers polling | One snapshot per 5 s per stack; each viewer pays only the filter. |

---

## 6. Console design

### 6.1 Placement and registration

- `webui/src/soc/pages/settings/settings-sections-meta.ts`: a new first entry in the
  `organization` block (before `appearance` at `:500`):
  `{ id: 'health', group: 'organization', title: 'Health', blurb: 'Whether this deployment is
  healthy and the figures behind it.', help: 'A live reading of this deployment: a verdict with
  its reasons, and the server, store, sources, AI, background work, live updates, caches and
  audit trail behind it. Figures marked This process start again after a restart.', icon:
  Activity, perm: SETTINGS_READ, width: 'full', keywords: ['health', 'status', 'uptime',
  'memory', 'cpu', 'diagnostics', 'metrics', 'performance', 'event loop'] }` with
  `const SETTINGS_READ = Object.freeze({ resource: 'settings', action: 'read' })` beside the two
  existing frozen grants. `Activity` is added to the existing `lucide-react` import (already in
  the entry through the registry). No `SETTING_ANCHORS` entries (entry bytes); in-section
  anchors still work as DOM ids.
- `webui/src/soc/pages/settings/settings-sections.ts`: `health: () => h(HealthSettingsSection)`
  in `SECTION_COMPONENTS`, importing from `./health`.
- `webui/src/soc/pages/settings/health.tsx`: `HealthSettingsSection`, a
  `React.lazy(() => import('@/soc/health/HealthSection'))` inside `React.Suspense` with the
  loading state of 6.8, so the Settings chunk carries only the wrapper.

### 6.2 Layout

Full-width section (`width: 'full'`). Below the title row, one column of modules spaced by the
section's own rhythm (`space-y-10`, from `SettingsSection`), with the groups in a two-column grid
from a 60rem section width (a container query on the section body; one column below).

```text
Health (h2) (?)                         Ask about this  [Hour|Day]  [Copy diagnostics] [Refresh]
Demo mode: ... (DemoNotice, only in Demo)
+------------------------------------------------------------------------------------------+
| (icon) Degraded                                             Checked 10:42:05            |
|        2 checks need attention. Running 3 d 4 h on this server.                         |
|  * The state store is slow            Its answers took up to 1.4 s in the last ... View |
|  * 1 source is failing to collect     The first reason: the key was refused ...    View |
|  Notes  * No cache server is configured  ...                                            |
|  Not measured: Store sizes (did not answer within 3 seconds)                            |
+------------------------------------------------------------------------------------------+
+--------------------------------------- KPI strip ----------------------------------------+
| Uptime | Memory | Processor | Event loop delay | Model calls | AI spend today            |
+------------------------------------------------------------------------------------------+
Application (h3)            This process        State store (h3)          Shared
[ rows ... ]                                    [ rows ... ]
Log sources and collection                      AI and models
[ summary rows + table ]                        [ rows ]
Background work                                 Live updates
[ worker table + rows ]                         [ rows ]
Caches and enrichment                           Audit trail
[ rows ]                                        [ rows ]
Hidden for your role: Audit trail.   (only when something is withheld)
```

### 6.3 The status panel

A `Panel` (`as="section"`, no `title` prop) named by a visually hidden `h3` "Status" through
`aria-labelledby`, because the verdict word is the visual heading:

- **Verdict line:** a 20px icon (`CheckCircle2`, `AlertTriangle`, `XCircle` from
  `lucide-react`, lazy chunk) in `text-success-text`, `text-warning-text` or
  `text-critical-text`, then the verdict word in `text-xl font-semibold text-foreground`
  ("Healthy", "Degraded", "Unhealthy"). The colour is never the only carrier: the word is.
- **Sentence line (14px, muted):** `summary.sentence`, then "Running {uptime} on this server."
  On the right of the verdict line: "Checked {HH:MM:SS}" (`TimeText` with seconds, tabular,
  muted 13px), refreshed each read.
- **Problems:** one row per unhealthy or degraded check, in order: a `StatusDot`
  (`critical` for unhealthy, `warning` for degraded, its text the severity word "Failed" or
  "Needs attention", sr-visible), the title (14px medium), the detail (13px muted, up to two
  lines, wraps), "Since {time}" (12px muted, viewer's zone) and, on the row end, a `PanelLink`
  "View" (anchor) or the page name ("Open Sources"). Rows are divided by hairlines.
- **Notes:** after a 16px gap, the word "Notes" (13px semibold) and up to 4 note rows (neutral
  dot, title, detail); more than 4 show "Show {n} more notes" (a button that expands in place).
- **Not measured:** one 13px muted line: "Not measured: {label} ({reason}); {label} ({reason})."
  Labels map unknown ids to words in `copy.ts` (fallback: the id humanised).
- **Second process callout:** a `Callout intent="warning"` (`webui/src/design-system/callout.tsx:31`) at the top of the panel when HEALTH-D13
  triggers: "More than one backend process is answering. Figures marked This process differ
  between them; refreshes may alternate."

### 6.4 The KPI strip

One `KpiStrip` (`label="Health figures"`, `density="compact"`), six tiles; the spend tile is
left out when `ai.spend` is `null`, giving five. Numerals roll on the first load only
(`roll={false}` on refresh, ui-standard "Operational metric and tuning surfaces").

| Label | Numeral | Context line |
|---|---|---|
| Uptime | `3 d 4 h` | since 14 Dec, 09:12 |
| Memory | `412 MB` | of 2.0 GB limit / peak 498 MB (no limit) |
| Processor | `12%` | of 2 cores, last minute |
| Event loop delay | `5 ms` | p99, last minute |
| Model calls | `128` | last hour, 2 failed / last 14 min, 0 failed (young process) |
| AI spend today | `$3.12` | of $10.00 daily budget / no daily budget |

A numeral that is not measured reads "Not measured" in muted ink with its reason as the context
line. Memory and processor never colour; only the verdict panel and status words carry tone.

### 6.5 Groups and rows

Each group is a `SettingsGroup` with `id="health-<section>"` (the anchor), its title (h3), a
caption naming the scope, and `SettingRow`s of `variant="status"` unless stated. A row's status
is the value in `tabular-nums` and, where listed, a trend (6.6) after it. Values that are not
measured read "Not measured" with a `HelpTip` holding the reason.

#### 6.5.1 Application (caption: "This process")

| Label | Help line | Value |
|---|---|---|
| Version | The release this server runs. | `v0.2.1 · Testing` with a `PanelLink` "Updates & releases" to `#/settings?s=release_updates` (only with `settings:manage`) |
| Build | The commit and build time stamped into the image. | `abc123def456 · built 12 Dec 2026, 18:04` / `Not stamped` (warning dot) |
| Started | When this server process started. | `14 Dec 2026, 09:12 · 3 d 4 h ago` |
| Memory | Resident memory of this process. | `412 MB of 2.0 GB (21%)` + trend `rss_bytes` |
| Processor | Processor time used by this process, as a share of one core. | `12% · 2 cores` + trend `cpu_percent` |
| Event loop delay | How late the server ran a 100 ms timer; chat, live updates and receivers wait on it. | `p99 5 ms · worst 265 ms` + trend `loop_p99_ms` |
| Threads and tasks | Threads and asynchronous tasks in this process. | `14 threads · 212 tasks` |
| Open files | File handles open, of the process limit. | `118 of 1,048,576` |
| Data volume | Free space where exports are written. | `41 GB free of 98 GB` |
| Python | The interpreter and key libraries. | `CPython 3.11.9 · Linux x86_64`, then on a second line `FastAPI 0.110.1 · Pydantic 2.6.4 · Uvicorn 0.29.0` |

#### 6.5.2 State store (caption: "Shared by every process")

| Label | Help line | Value |
|---|---|---|
| Backend | Where Agentic SOC keeps its own state. | `PostgreSQL` / `SQLite` / `Elasticsearch` / `In memory (not kept across restarts)` (warning dot unless Demo) |
| Status | A read every 30 seconds. | `Answering · 3 ms` (neutral) / `Not answering since 10:31` (critical dot) |
| Response time | The slowest 5% of answers in the last 5 minutes. | `p95 4 ms` + trend `store_ms` |
| Database upgrade | The schema upgrade this release applies. | `Up to date` / `Not needed` / `Failed` (critical) with a `block` row under it holding the statements in a 12px mono `pre`, copyable (`Copy statements`) |
| Size | Rows and documents held. | `about 12,400 cases · 1.2 M audit rows · 210 K usage rows · 3,100 key-value documents` ("about" only when approximate) |
| Database size | Space used by the database. | `1.3 GB` / Not measured (Elasticsearch) |

#### 6.5.3 Log sources and collection (caption: "Configuration shared; collection by this process")

Rows: **Collection** (`Running · every 30 s · last pass 12 s ago` / `Paused: the kill switch is
on` / `Paused: Demo mode` / `Paused: setup is not finished` / `Paused: polling is off` /
`Stopped` critical), **Sources** (`6 enabled of 6 · 1 failing · 0 quiet`), **Events**
(`616 in the last 24 hours · 0.4 per minute`). Then, with `sources:read`, a `block` row that
bleeds to the panel edge holding a table (caption `sr-only` "Sources"):

| Column | Content |
|---|---|
| Source | the name (plain text, truncates with a title and a focusable full-value tooltip) and the type in 12px muted under it |
| State | `StatusDot`: Collecting (neutral), Waiting for first poll (neutral), Failing (critical), Quiet (warning), Off (neutral), Paused (neutral), Receiving (neutral), Restarting (warning), Stopped (warning) |
| Last poll | relative time (`TimeText`), or "Never"; push: "Last event {time}" |
| Behind by | `lag_seconds` as a duration, or a dash |
| Events per minute | tabular, one decimal |

A failing row shows its `reason` as a second muted line under the name. At most 12 rows, failing,
quiet and restarting first; more show "{n} more on Sources" (`PanelLink` to `#/sources`). With
no sources: an `EmptyState state="first-use"` inside the group: "No sources yet" / "Add a source
to start collecting." with "Add a source" linking to `#/sources` when the viewer has
`sources:manage`.

#### 6.5.4 AI and models (caption: "Calls by this process, last hour; spend from the shared ledger")

| Label | Help line | Value |
|---|---|---|
| Investigation runtime | Whether the router and investigator models can be called. | `Ready · openai` / `No usable key for anthropic` (warning) / `Ready (Demo)` |
| Providers | Consecutive failures per provider; three in a row is reported. | one line per row: `openai completions · OK · last answer 2 min ago` / `openai embeddings · Rejecting its key (5 in a row)` (warning) (only with `models:read`) |
| Model calls | Calls recorded in the last hour, and how long they took. | `128 calls · 2 failed · about 3.4 s p95` + trend `llm_calls` (bars of calls, failures in critical as a second bar colour inside the same SVG with a legend line "Failed" in text) |
| By role | Which agent roles made the calls. | `investigator 84 · router 40 · chat 4` |
| Circuit breaker | Whether failing model keys are refused. | `Watching, not refusing` / `Refusing calls on 1 key` |
| AI spend today | Spend counted against the daily budget (UTC day). | `$3.12 of $10.00 (31%)` with a `PanelLink` "Cost" (only with `cost:view`) |
| This month | The last 30 days against the monthly budget. | `$41.20 · no monthly budget` |
| Chat today | Chat is outside the budget. | `$0.40` |
| Events share | The share of the budget event investigations may use. | `60% · not reached` / `Reached at 14:02` |

#### 6.5.5 Background work (caption: "Jobs shared; workers, investigations and chat by this process")

With `automation:read`, a table (caption `sr-only` "Background workers"): Worker, State,
Schedule, Last success, Last attempt. Rows come from `scheduler_health()` plus these built-in
loops, which the route adds with `scope: "process"`:

| id | Label | State rule |
|---|---|---|
| `poller` | Log collection | running when the manager's task is alive; paused with the collection reason; stopped otherwise |
| `job_runner` | Background jobs runner | running when its task is alive, else stopped |
| `update_audit_reconciler` | Update audit replay | running when its task is alive (`_update_audit_running`), else off |
| `loop_lag_monitor` | Event loop monitor | from `LoopLagMonitor.running` |
| `health_sampler` | Health sampler | from the sampler task |
| `threshold_tuner` | Threshold tuning | from `scheduler_health()` |
| `campaign_correlation` | Campaign correlation | from `scheduler_health()` |
| `baseline_producer` | Baselines | from `scheduler_health()` |
| `batch_jobs` | Batch model jobs | from `scheduler_health()` |
| `daily_event_review` (HUNT) | Daily event review | from `scheduler_health()` (HEALTH-D25) |
| any other id | the id humanised | from `scheduler_health()` |

State words: Running (neutral), Waiting (neutral, enabled and between passes), Paused (neutral,
gated, with the reason in the row's help: "Demo mode", "Setup is not finished", "The kill switch
is on", "Manual schedule"), Off (neutral), Failing (critical), Stopped (warning). Schedule words
for cadence tokens: `nightly` Nightly, `daily` Daily, `weekly` Weekly, `hourly` Hourly,
`on_ingest` With each collection pass, `continuous` Continuous, `manual` Manual; a worker giving
`next_run_at` adds "next {time}" in the viewer's zone. A failing worker shows its redacted error
as a second muted line (HEALTH-D24).

Then rows: **Jobs** (`2 running · 1 queued · 3 failed in the last 24 hours`, `PanelLink`
"Jobs" to `#/batchjobs`; unreadable: "Could not be read" critical), **Investigations** (with
`cases:read`: `1 running · 0 queued · 1 of 3 slots`, the oldest wait when any, `PanelLink`
"Case Manager"), **Chat** (`2 answers being written · limit 48 at once, 12 per person`, and
"3 questions turned away in the last 15 minutes" when any).

#### 6.5.6 Live updates (caption: "This process")

| Label | Help line | Value |
|---|---|---|
| Live updates | Pages update without reloading while this is on. | `On · heartbeat every 15 s` / `Off (pages refresh on a timer)` |
| Connected browsers | Open Console tabs subscribed now. | `7 of 1,024` + trend `sse_subscribers` |
| Updates sent | Last 15 minutes. | `1,204` |
| Dropped for slow browsers | Last 15 minutes; those browsers reload their data. | `0` |
| Disconnected at capacity | Last 15 minutes. | `0` |

#### 6.5.7 Caches and enrichment (caption: "This process")

| Label | Help line | Value |
|---|---|---|
| Cache | Where enrichment results and notification checks are cached. | `Cache server · answering · 1 ms` / `Cache server · not answering` (warning) / `This server's memory (no cache server configured)` |
| Hit rate | Reads served from the cache, last 15 minutes. | `82% of 1,204 reads` / `No reads yet` |
| By use | The largest uses of the cache. | `enrichment 91% of 840 · notifications 40% of 120` (family words from `copy.ts`: `enrich` enrichment, `notify` notifications, others humanised) |
| Memory cache | Entries kept in this server's memory. | `312 of 10,000` |
| Enrichment providers | Providers that look up indicators. | `12 on · 3 need a key · 7 work without a key`, `PanelLink` "Enrichment" to `#/settings?s=enrichment` |

#### 6.5.8 Audit trail (caption: "Writes by this process"; only with `audit:view`)

| Label | Help line | Value |
|---|---|---|
| Rows saved | Last 15 minutes and last hour. | `340 · 2,110 in the last hour` |
| Failed writes | Last 15 minutes and since this server started. | `0 · 0 since start` (critical dot when the 15 minute figure is above 0) |
| Last saved | The newest row this server saved. | `10:42:01` |
| View rows dropped | Rows recording who read the audit log or Team activity that could not be saved. | `0` |

`PanelLink` "Audit log" to `#/audit`.

#### 6.5.9 Withheld groups

When `restricted` is not empty, one 13px muted line after the last group: "Hidden for your
role: {list}." with words: `source_rows` Source list, `providers` Model providers, `spend` AI
spend, `investigations` Investigations, `workers` Background workers, `audit` Audit trail.

### 6.6 Trends

`webui/src/soc/health/HealthTrend.tsx`: an inline SVG, 96 by 24 px (72 by 20 below 640px),
`role="img"`, one polyline in `hsl(var(--chart-1))` 1.5px, a 2px dot on the last point, no axes,
no fill, gaps where a point is `null` (the line breaks), `vector-effect: non-scaling-stroke`;
the bar variant (model calls) draws bars in `--chart-1` and failures stacked in
`--critical`. Its accessible name: "{Label}, {window}: from {first} to {last}, highest
{max}." ("Memory, last hour: from 398 MB to 412 MB, highest 430 MB."). With fewer than 3
points: no SVG, the text "Collecting since {time}" (12px muted). Forced colours: stroke and
fill `CanvasText`. The window follows the section's Hour or Day control; the day series exist
for six ids only, and a row whose series has no day form keeps the hour trend and says "last
hour" in its name.

### 6.7 Actions

- **Hour or Day** (`SegmentedControl`, `aria-label="Trend window"`, `options` "Hour" and "Day"):
  changes `history` on the next read (immediate read on change). Kept in `localStorage`
  (`soc.health.trend-window`, try/catch, falls back to Hour).
- **Copy diagnostics** (`Button variant="outline" size="sm"`, `Copy` icon, text "Copy
  diagnostics"): reads `GET /api/health/runtime/support`, then `copyText(JSON.stringify(summary,
  null, 2))`. Success: the label reads "Copied" for 1.5 s and a polite status says
  "Diagnostics copied." Clipboard refused: a `Dialog` titled "Copy diagnostics" with a read-only
  12px mono `textarea` (16 rows, all selected on open), the line "Select the text and copy it
  with your keyboard. It holds no keys, addresses, names or case data.", and "Close". The read
  fails: an inline 13px critical-text line beside the button, "Could not build the diagnostics.
  Try again.", cleared on the next attempt.
- **Refresh** (`RefreshButton`): an immediate read; its spinner shows while the read is in
  flight. The 15 s timer restarts after it.

### 6.8 States and their copy

| State | What shows |
|---|---|
| First load (no data) | The title row and actions (Copy diagnostics disabled), then `DelayedLoadingState` (200 ms delay) with `label="Checking health"`, `description="Reading this server's figures."`, `shape="panel"`, in a box of `min-h-[36rem]` so the groups replace it without a jump. |
| Loaded | As 6.2 to 6.7. |
| Refreshing | Nothing moves; the Refresh spinner and "Checked {time}" update. |
| Read failed, no data | `EmptyState state="error"` in the same box: title "Could not read health", description "The backend did not answer. If this lasts, check the top bar's status and the backend's logs.", action "Try again". |
| Read failed, with data | A `Callout intent="warning"` above the status panel: "The last refresh failed at {time}. Showing figures from {time}." with "Try again". The figures stay. |
| `403` | The Settings shell's own restricted state ("You do not have access to Health."); the section body never mounts. |
| Preferences failed (HEALTH-D16) | The Settings shell shows its load error as a `Callout intent="error"` "Could not load settings: {reason}" with "Try again", and Health renders below it. |
| Demo mode | `DemoNotice`: "Sources, model calls, spend and investigations are the Demo's. The server, store, cache and audit figures are real." |
| A value not measured | "Not measured" (muted) with a help tip holding the reason. |
| A second process | The callout of 6.3. |
| Hidden tab | Polling pauses; on return, one immediate read. |

The verdict live region (HEALTH-D22) is a visually hidden `role="status"` element in the section;
it speaks "Health changed to {verdict}." on a change.

### 6.9 Keyboard and focus

Tab order: title help tip, Ask about this, Hour or Day, Copy diagnostics, Refresh, each problem
row's link, Show more notes, then each group's links and tables in reading order. A "View" link
scrolls to the group (`scrollIntoView({block: 'start'})`, instant under reduced motion), and moves
focus to the group's `h3` (`tabIndex={-1}`), whose focus ring shows. A deep link
`#/settings?s=health&a=health-store` does the same on load. The Dialog traps focus, Escape
closes it, and focus returns to Copy diagnostics. Polling never moves focus or the scroll
position. Tables use real `th` with `scope="col"`; no row is focusable unless it holds a link.

### 6.10 Phone (under 640px)

The rail is the Settings section chooser already. Title row wraps: actions go under the title
(Hour or Day full width, then Copy diagnostics and Refresh). The status panel stacks the "View"
links under each detail. The KPI strip is two columns. Groups are one column. Tables become
`ListRows`: the source name and its state word on the first line, last poll and events per minute
on the second. Trends shrink to 72 by 20 px and sit under the value. No horizontal scroll at
360px; every target is at least 24 by 24 px.

### 6.11 Themes and colour

Tokens only: `foreground`, `muted-foreground`, `--panel` surfaces from `Panel` and
`SettingsGroup`, `StatusDot` tones, the `*-text` tokens for the verdict icon, `--chart-1` and
`--critical` for trends. No hex. Measured against the panel in both themes by the existing
contrast gate pairs (no new token, so no new pair). Forced colours: the verdict word carries the
state, dots fall back to `CanvasText`, trends to `CanvasText`.

### 6.12 Motion

KPI numerals roll once on the first load (inside the existing lazy `motion` path, never on a
refresh). Nothing else animates: no row entrance, no trend animation, no pulsing status. Under
`prefers-reduced-motion` the roll is off and "View" scrolls instantly.

### 6.13 Accessibility

axe reads 0 in both themes on the loaded, error and Demo states. One `h2` (the section), one
`h3` per group and the hidden "Status" `h3`. Every status is words, never colour alone. Trend
images are named. Truncated names have a focusable full-value path. The live region speaks only
on a verdict change. Copy feedback is a polite status.

### 6.14 The top bar link (HEALTH-D17)

In the platform health popover (`webui/src/soc/AppShell.tsx:1733-1747`), after the detail line,
a 13px primary link "Open Health" (`href="#/settings?s=health"`, the `PANEL_LINK_CLASS` look
without importing `panel-link` into the entry: a plain `<a>` with the existing link classes),
rendered only when `hasPermission('settings', 'read')`. In the phone Console controls sheet
(`:1903-1915`) the same link after the detail. Nothing else in the shell changes.

---

## 7. File ownership

### 7.1 Files HEALTH creates

Backend:

- `backend/app/engine/runtime_health.py`: `mark_started`, `MinuteCounters`, the gateway, audit
  and process counters, `read_process`, cgroup and `/proc` readers, `HealthSampler`,
  `start_sampler`, `stop_sampler`, the store probe, `store_sizes`, the instance id, `reset()`.
- `backend/app/engine/health_assess.py`: thresholds, `HEALTH_CHECK_IDS`, `HEALTH_LINKS`,
  `HealthSnapshot`, `assess`, `support_summary`, the final scan.
- `backend/app/models_health.py`: section 4.2 and `HealthSupportSummary`.
- `backend/app/api/routes_health.py`: the two routes, the 5 s single-flight cache, viewer
  filtering.
- Tests: `backend/tests/test_runtime_health.py`, `backend/tests/test_health_assess.py`,
  `backend/tests/test_routes_health.py`, `backend/tests/test_health_instrumentation.py`,
  `backend/tests/test_health_support_summary.py`.

Console:

- `webui/src/lib/types-health.ts`, `webui/src/lib/api-health.ts` (`getRuntimeHealth(history,
  signal)`, `getHealthSupport(signal)`).
- `webui/src/soc/pages/settings/health.tsx` (the lazy wrapper).
- `webui/src/soc/health/HealthSection.tsx`, `StatusPanel.tsx`, `HealthKpis.tsx`,
  `HealthTrend.tsx`, `CopyDiagnostics.tsx`, `useRuntimeHealth.ts` (polling, visibility,
  instance tracking, verdict change), `health-view.ts` (pure view model: words, captions,
  values), `copy.ts` (every string), `format.ts` (bytes, durations, percentages),
  `groups/ApplicationGroup.tsx`, `groups/StoreGroup.tsx`, `groups/SourcesGroup.tsx`,
  `groups/AiGroup.tsx`, `groups/BackgroundGroup.tsx`, `groups/RealtimeGroup.tsx`,
  `groups/CachesGroup.tsx`, `groups/AuditGroup.tsx`.
- `webui/src/lib/types-health.pins.ts` (type-only, imported by nothing).
- Tests under `webui/src/soc/health/__tests__/` and
  `webui/src/lib/__tests__/types-health.samples.test.ts`.

Research and measurement: `docs/research/2026-12-round20/health/` (this SPEC, the part 1
samples `samples/runtime-health.real.json`, `samples/runtime-health.demo.json`,
`samples/support.json`, `HANDOFF-part2.md`, `measure-health.mjs`, `MEASURE.md`, `AS-BUILT.md`).

### 7.2 Existing files HEALTH edits, and how much

| File | Edit | Size |
|---|---|---|
| `backend/app/llm/gateway.py` | one import, one guarded call in `_record` (4.10 item 1) | about 6 lines |
| `backend/app/realtime.py` | counters, `stats()`, reset in `clear()` (item 2) | about 35 lines |
| `backend/app/cache.py` | counters, `status()`, `ping()` (item 3) | about 50 lines |
| `backend/app/audit/audit_log.py`, `backend/app/stores/sql/repositories.py` | counters in `write_strict` (item 4) | about 8 lines each |
| `backend/app/stores/jobs.py` | `status_counts()` (item 5) | about 45 lines |
| `backend/app/api/routes_chat.py` | refusal counter and `people` in `ChatTurnRegistry` (item 6) | about 10 lines |
| `backend/app/state.py` | `mark_started`, sampler start and stop, `jobs_store` property (item 7) | about 20 lines |
| `webui/src/soc/pages/settings/settings-sections-meta.ts` | the `health` entry, `SETTINGS_READ`, the `Activity` import | about 15 lines |
| `webui/src/soc/pages/settings/settings-sections.ts` | one renderer and its import | 2 lines |
| `webui/src/soc/pages/Settings.tsx` | the preferences-failure branch for `s=health` (HEALTH-D16) | about 25 lines |
| `webui/src/soc/AppShell.tsx` | the popover and controls sheet link (HEALTH-D17) | about 12 lines |
| Generated: `webui/openapi.json`, `webui/src/lib/api-types.gen.ts` | `npm run gen:types` | generated |
| Generated: `backend/app/knowledge/*.json`, the console map | `npm run gen:console-map`, `scripts/build_app_knowledge.py` (part 2) | generated |
| Existing tests that count Settings sections or the `organization` group | add `health` | small |

### 7.3 Files HEALTH must not touch

- `webui/src/soc/chat/**`, the chat page shell, `webui/src/soc/chat-activity/**` (CHATUI).
- The AI investigation tab's read list, `backend/app/agents/chat_tools/**`, the investigator log
  tools and `backend/app/tools/es_query.py` (LOGS).
- The Hunts page, hunt promptbooks, the daily review engine and its scheduler loop (HUNT). Health
  only reads `scheduler_health()`.
- `CHANGELOG.md`, `docs/releases/**` (notes JSON, What's new, known limitations, `0.2.1.md`),
  README, `docs/HANDOFF.md`, `AGENTS.md`, `ROADMAP.md`, `Journal.md`, release screenshots
  (REL; HEALTH hands REL its lines).
- `backend/app/config.py`, `backend/app/models.py`, `webui/src/lib/types.ts`,
  `backend/app/audit/event_categories.json`, `backend/app/api/routes.py`,
  `backend/app/api/routes_diagnostics.py`, `engine/case_manager.py`, `engine/risk.py`,
  `engine/signatures.py`.

### 7.4 Shared files and merge order

| File | HEALTH's part | Others | Order |
|---|---|---|---|
| `backend/app/state.py` | the sampler lines beside the lag monitor and the `jobs_store` property | HUNT: the daily review loop in `_run_schedulers`, `_scheduler_health` and `scheduler_health()` | HUNT first, then HEALTH (HEALTH's lines sit in other functions; a rebase is a no-op) |
| `webui/src/soc/pages/settings/settings-sections-meta.ts` and `settings-sections.ts` | the `health` entry (first in `organization`) | HUNT may add a Settings section for the daily review | either order; both insert separate entries; re-run the section count tests |
| `webui/src/soc/AppShell.tsx` | the popover link | CHATUI may touch the chat glyph and nav; HUNT the nav count | HEALTH last; resolve by keeping each block |
| `backend/app/realtime.py` | counters and `stats()` | HUNT may add a topic constant and a grant | HUNT first |
| `backend/app/api/routes_chat.py` | the registry counter | CHATUI or LOGS may add fields to chat routes | HEALTH last |
| `webui/openapi.json`, `webui/src/lib/api-types.gen.ts` | regenerated | every package with routes | regenerate once on the merged tree, at integration |
| Knowledge corpus and console map | regenerated | every package | regenerate once on the merged tree, at integration |
| The entry chunk budget | at most 600 B (HEALTH-D17) | HUNT's nav item, CHATUI | measured on the merged tree; HEALTH drops its popover link first if the total is over |

---

## 8. Build split

### Part 1: backend and contracts (about 1,500 lines of code, 1,100 of tests)

1. `engine/runtime_health.py`: `MinuteCounters`, the gateway and audit counters, process probes
   with injectable file readers and clock, the sampler with injectable intervals, the store probe
   and sizes, the instance id.
2. Instrumentation edits (4.10 items 1 to 7).
3. `engine/health_assess.py`: the catalogue, thresholds, `assess`, the support summary and the
   final scan.
4. `models_health.py` and `api/routes_health.py` with the cache and the viewer filter.
5. Backend tests (section 9.2), offline, green with the full suite.
6. `webui/src/lib/types-health.ts`, `webui/src/lib/api-health.ts`, `npm run gen:types`, then
   `webui/src/lib/types-health.pins.ts` against the regenerated contract.
7. Samples: `samples/runtime-health.real.json` (in-memory store, Demo off, one failing source
   built by a test fixture), `samples/runtime-health.demo.json` (seeded Demo) and
   `samples/support.json`, written by a test helper that the pin test reads.
8. `HANDOFF-part2.md`: what shipped, the sample paths, the measured route time and payload sizes,
   anything that differs from this SPEC.

Committable alone: the routes work and are tested; nothing in the Console changes.

### Part 2: Console and docs (about 1,700 lines of code, 900 of tests)

1. Settings registration (6.1), the lazy wrapper, the Settings shell change (HEALTH-D16).
2. `soc/health/**`: the view model, the section, the status panel, the strip, the eight groups,
   trends, actions, states, polling.
3. The top bar link (6.14), measured against the entry allowance.
4. Console tests (section 9.3), axe in both themes.
5. Help Center pages (section 10), console map and knowledge regeneration.
6. `measure-health.mjs` run on the seeded and live Demo; `MEASURE.md`; screenshots for REL;
   `AS-BUILT.md`; the lines for REL.

Committable alone after part 1.

---

## 9. Tests

### 9.1 Acceptance (each testable offline)

| # | Acceptance |
|---|---|
| A1 | `GET /api/health/runtime` without `settings:read` answers `403`; signed out `401`; with it `200` and a body valid against `RuntimeHealth`. |
| A2 | For each of the six built-in roles, the blocks present and `restricted` match section 4.4 exactly (auditor and SOC manager see `audit`; analysts and responder do not). |
| A3 | A custom role with `settings:read` only gets `rows`, `providers`, `spend`, `investigations`, `workers` and `audit` as `null`, all six in `restricted`, and check details that name no provider. |
| A4 | Each check of section 4.8 holds under its condition and not otherwise (table-driven, 41 cases plus the three precedence pairs). |
| A5 | Verdict precedence: one unhealthy and two degraded give Unhealthy with "1 check failed. 2 more need attention."; notes alone give Healthy; unknowns change the sentence and never the verdict. |
| A6 | `store_in_memory` is degraded with Demo off and a note with Demo on; `collection_stopped` never holds in Demo. |
| A7 | Two consecutive failed store probes are needed for `store_unreachable`; one failure is not enough; with no sampler, one failed route probe is enough. |
| A8 | The loop thresholds need two consecutive readings; `loop_stalled` replaces `loop_lagging`. |
| A9 | A "since" time is kept across assessments while a check holds and dropped when it stops holding. |
| A10 | Reading Health writes nothing: no KV put, no store write, no audit row, no usage row; `source_posture.schedule`, `ReleaseDiscoveryService.discover`, the update supervisor and the RAG seeding are never called (spies). |
| A11 | Every gateway call path records exactly one call in the counters and the `UsageDoc` count is unchanged; an observer that raises leaves the call's result and its ledger row unchanged (#6). |
| A12 | The bus counts published, dropped and evicted frames; `clear()` resets them. |
| A13 | The cache counts hits, misses and errors per family; families are bounded to 8 plus `other`. |
| A14 | Both audit writers count successes and failures once per row; a failing `write()` still never raises to its caller. |
| A15 | `JobStore.status_counts` folds statuses, 24 hour terminal counts, the oldest queued age and per-kind counts, and performs no write. |
| A16 | `ChatTurnRegistry.acquire` counts each `ChatTurnBusy` refusal and nothing else; admission behaviour is unchanged. |
| A17 | The sampler's rings never exceed 360 and 288 points; the whole sampler stays under 256 KiB with full rings; a tick whose every collaborator raises completes without raising. |
| A18 | Missing `/proc` and cgroup files give `null` fields and unknowns with "not available on this platform"; cgroup v1 and v2 fixtures parse, including `max` and the unlimited v1 value. |
| A19 | Store sizes use exact counts on Elasticsearch and SQLite and `approximate: true` estimates on PostgreSQL (the PostgreSQL lane); a size read over 3 s becomes the unknown `store.sizes` and the response still returns. |
| A20 | A dependency that hangs makes the route answer within 3.5 s with that block unknown. |
| A21 | Two requests within 5 s build one snapshot (single flight); a Demo snapshot is never served after Demo mode ends. |
| A22 | In Demo mode, sources come from the overlay, model calls only from Demo-tagged counters, investigations from the Demo registry, and the summary holds `demo_on`. |
| A23 | The support summary contains none of: a source name or id, a user name, a case id, a host name, a URL, an IP address, a scheduler error, a provider error text, an environment value; hostile values injected into each of those inputs never appear; `redactions` counts the replaced strings. |
| A24 | The support summary withholds the same blocks as the page for the same viewer and never carries a dollar figure. |
| A25 | `history=none` returns `history: null`; `hour` gives at most 360 points per series with equal lengths; `day` at most 288; an unknown value answers `422`. |
| A26 | The response with `history=hour` is under 40 KiB and with `day` under 64 KiB on the seeded Demo fixture. |
| A27 | `decide()`, `engine/risk.py` and `engine/signatures.py` are byte-identical to the base (the existing guard tests pass unchanged). |
| A28 | Console: Health appears first in the `organization` group for every built-in role and not for a role without `settings:read`; a deep link without the grant shows the restricted state and sends no health request. |
| A29 | Console: the status panel renders each verdict with its word, icon, sentence, problems, notes and the not-measured line from fixtures. |
| A30 | Console: each group renders its rows from the samples; withheld groups do not render and the "Hidden for your role" line lists them. |
| A31 | Console: first load shows the delayed loading state in a box that the loaded content replaces with a layout shift under 0.05; a failed first read shows the error state with Try again; a failed refresh keeps the figures and shows the warning callout. |
| A32 | Console: polling reads every 15 s while visible, stops while hidden, reads once on return, and the trend window change reads at once. |
| A33 | Console: a verdict change between two reads speaks "Health changed to Degraded." once; the first read and unchanged refreshes speak nothing. |
| A34 | Console: two different instance ids within 5 minutes show the second process callout. |
| A35 | Console: Copy diagnostics copies the summary; a refused clipboard opens the dialog with the JSON selected; a failed read shows "Could not build the diagnostics. Try again."; focus returns to the button. |
| A36 | Console: Demo mode shows the `DemoNotice` sentence of 6.8. |
| A37 | Console: when preferences fail to load, `#/settings?s=health` renders Health under the load error callout; any other section keeps today's behaviour. |
| A38 | Console: the top bar popover shows "Open Health" only with `settings:read`. |
| A39 | Console: axe reads 0 on the loaded, error and Demo states in light and dark; the console grammar guard, the copy spelling guard and the relative-time guard pass with no new allow entries. |
| A40 | Console: `soc/health/**` and `lib/api-health.ts` are not in the entry chunk; the entry grows by at most 600 B and stays inside 318,986 B. |
| A41 | Console: at 360px there is no horizontal scroll and every target is at least 24 by 24 px. |

### 9.2 Backend test files

- `backend/tests/test_runtime_health.py`: A12, A13, A17, A18, A19 (SQLite and the fake
  Elasticsearch), `MinuteCounters` windows with an injected clock, the histogram percentile.
- `backend/tests/test_health_assess.py`: A4 to A9 table-driven over `HealthSnapshot` builders.
- `backend/tests/test_routes_health.py`: A1 to A3, A10, A20 to A22, A25, A26.
- `backend/tests/test_health_instrumentation.py`: A11, A14 to A16 (including the gateway's
  streamed and embedding paths through the existing mock provider).
- `backend/tests/test_health_support_summary.py`: A23, A24, with a hostile fixture (a source
  named `es-prod-01.corp.example`, a URL in a scheduler error, an IP in a receiver error, a user
  name in a turn owner, a case id).
- PostgreSQL lane: the estimate query in A19 runs in the existing PostgreSQL acceptance job.

### 9.3 Console test files

- `webui/src/soc/health/__tests__/health-view.test.ts`: every word table, caption, unit format,
  the plurals, "Not measured", the restricted list.
- `webui/src/soc/health/__tests__/HealthSection.test.tsx`: A29 to A34, A36 with fake timers and
  `visibilitychange`.
- `webui/src/soc/health/__tests__/CopyDiagnostics.test.tsx`: A35.
- `webui/src/soc/health/__tests__/HealthTrend.test.tsx`: gaps, names, fewer than three points.
- `webui/src/soc/health/__tests__/health.a11y.test.tsx`: A39 with `jest-axe` (the harness of
  `webui/src/ui/__tests__/select.test.tsx:8`), rendered with the `dark` class and without it.
- `webui/src/soc/pages/__tests__/Settings.health.test.tsx`: A28, A37.
- `webui/src/soc/__tests__/appshell.chrome.test.tsx` (extend): A38.
- `webui/src/soc/__tests__/bundle-first-paint.test.ts` (extend, in the pattern of the Explain
  kit assertion at `:288-300`): the markers "Copy diagnostics" and "Reading this server's
  figures." are absent from the entry, present in an emitted lazy chunk, and that chunk is
  neither a static import of the entry nor preloaded: A40.
- `webui/src/lib/types-health.pins.ts` (compile time) and
  `webui/src/lib/__tests__/types-health.samples.test.ts`: the part 1 samples against the types.

### 9.4 Measurement script and budgets

`docs/research/2026-12-round20/health/measure-health.mjs` (Playwright, the pattern of
`docs/research/2026-12-round19/ui/measure-smoothness.mjs`), run on the seeded and the live Demo,
light and dark, 1440 px and 390 px, five runs each, median and worst recorded in `MEASURE.md`:

| Measure | Budget |
|---|---|
| Server time of `GET /api/health/runtime`, warm, p95 of 50 reads | under 50 ms |
| Server time with the store sizes cache cold | under 400 ms |
| Payload, `history=hour` / `day` | under 40 KiB / 64 KiB |
| Navigation to `#/settings?s=health` until the verdict word is visible | under 1,000 ms |
| Layout shift from navigation to 3 refreshes | under 0.05 |
| Long tasks over 50 ms during 3 refreshes | 0 |
| axe violations, loaded, both themes | 0 |
| Horizontal overflow at 360 px | 0 px |
| Health lazy chunk (minified, uncompressed) | under 60 KB |
| Entry chunk growth | at most 600 B |
| Sampler tick CPU, p95 over 360 ticks (backend timing in the script's log) | under 5 ms |

---

## 10. Docs

HEALTH part 2 writes (HEALTH-D18):

- `docs/operations/health-backup.md`: a new section **The Health page** after "Health
  endpoints": what it shows, the verdict rule, the check catalogue table (ids, severity, what
  holds, what to do), the thresholds, process-local versus shared figures, what restarts empty,
  Demo mode, Copy diagnostics and what it never contains; the endpoints table gains
  `/api/health/runtime` and `/api/health/runtime/support` marked "authenticated,
  `settings:read`".
- `docs/administration/settings.md`: Health first under the `organization` group, with who sees
  which group.
- `docs/reference/api.md`: the two routes, the `history` parameter, `503 health_unavailable`,
  the per-grant withholding.
- `docs/reference/permissions.md`: Health needs `settings:read`, and the extra grants per group.
- `docs/operations/troubleshooting.md`: "Start with Settings, Health" at the top, and
  "Attach Copy diagnostics to a support request".
- The console map and knowledge corpus regenerated so chat's product help finds "Health".

HEALTH hands REL (REL writes them into its files):

- **CHANGELOG** (`[Unreleased]`, Added): "A Health page in Settings, first in Organization:
  a Healthy, Degraded or Unhealthy verdict with its reasons, and the server, state store, log
  sources, AI and models, background work, live updates, caches and audit trail behind it, with
  one hour and 24 hour trends. `GET /api/health/runtime` and `GET /api/health/runtime/support`
  (`settings:read`); Copy diagnostics gives a secret-free JSON summary for support."
- **CHANGELOG** (Changed): "The top bar's platform health popover links to the Health page."
- **Known limitations (Version 0.2.1):** "Health's trends, model call counts, live update counts,
  cache counts and audit write counts belong to the backend process that answers and start empty
  after a restart; with more than one backend process the page says so but does not combine
  them." "PostgreSQL store sizes are the planner's estimates; Elasticsearch store sizes in bytes
  are not measured." "Memory limits and processor quotas are read from Linux cgroups; elsewhere
  they read Not measured." "Model call latency is approximate (the upper bound of a histogram
  bin)." "Health thresholds are fixed in this release."
- **What's new highlight:** title "A Health page in Settings"; body "Open Settings, Health to
  see whether this deployment is healthy and why: a verdict with its reasons, then the server,
  store, sources, AI, background work, live updates, caches and audit trail, with short trends.
  Copy diagnostics gives support a summary with no keys, addresses or names."; figure: the
  loaded page in dark.
- **Screenshots to take** (seeded Demo for layout, live Demo for model calls; and Demo off on
  the in-memory store for a Degraded example): `health-light.png`, `health-dark.png`
  (1440 px, loaded), `health-degraded-dark.png` (Demo off, `store_in_memory`),
  `health-phone-light.png` (390 px), `health-copy-dialog-light.png`, each with alt text
  describing the verdict and the visible groups.

---

## 11. Risks and open questions

| # | Risk or question | Recommended answer |
|---|---|---|
| R1 | The verdict cries wolf (a busy minute trips `loop_lagging`, a slow store trips `store_slow`) and operators learn to ignore it. | The two-reading rule, the 5 minute p95 with a minimum probe count, and notes that never change the verdict. Thresholds documented; revisit with real deployments' readings before 0.3. |
| R2 | The gateway hook sits on the hottest path in the product. | Constant time, after the ledger write, wrapped; A11 proves the call and the ledger are unchanged; the measurement records gateway overhead (expected under 10 microseconds per call). |
| R3 | Entry budget pressure from three packages at once. | 600 B cap for HEALTH, the popover link dropped first (HEALTH-D17); measured on the merged tree. |
| R4 | `settings:read` is held by every built-in role, so analysts see process figures and store sizes. | Accepted: `/api/diagnostics/health` already gives them the backend, loop lag and corpus counts; nothing secret is shown; spend, providers, workers, investigations, sources and audit keep their own grants. If an operator wants it narrower, a custom role without `settings:read` removes it. |
| R5 | HUNT names its worker differently or gives no `next_run_at`. | Health is generic over `scheduler_health()` (HEALTH-D25); a different id shows humanised. HUNT is asked to use `daily_event_review` and to add `next_run_at` (Q1). |
| R6 | The `/proc` readers are Linux-only. | The shipped images are Linux; elsewhere fields read Not measured with a reason (A18). |
| R7 | The support summary leaks something new a later change adds. | The final scan replaces any string outside the alphabet and counts it; A23 runs hostile values through every input; a new field must pass the scan to be useful. |
| Q1 | HUNT: worker id and next run time. | `daily_event_review`; `next_run_at` (ISO UTC) in its `scheduler_health()` row. HUNT's spec should say so; Health does not depend on it. |
| Q2 | Should Unhealthy notify someone? | Not in 0.2.1 (non-goal). A follow-up: a `health_unhealthy` notification trigger, off by default, through the existing dispatcher, using `assess()` in the sampler. |
| Q3 | Should copying diagnostics be audited? | No (HEALTH-D10). If asked, add a `ViewRecorder` with action `health.support_copied` (Access and identity), coalesced per viewer per 10 minutes. |
| Q4 | Should chat answer "is the app healthy?" from this data? | A follow-up for the chat tools' owner: an `app_health` read over `assess()` with the same grant filter; not in Round 20. |
| Q5 | A sixth Settings group ("System") for Health, Updates and releases, Storage and retention? | No: Round 5 fixed five groups and deep links rely on section ids, not groups. Health goes first in `organization`. |
| Q6 | Should the Agent health module move from Agent effectiveness into Health? | No: one home per figure (HEALTH-D15); Health links to it. |

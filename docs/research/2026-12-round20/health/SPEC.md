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
- **Revision:** this is the second version, revised against the independent critique
  (`CRITIQUE.md`, 0 blockers, 14 majors, 27 minors). Every point is listed with its resolution in
  section 12. The main changes: "since" times say whether they come from the record or from
  when this process noticed (HEALTH-D23); check sentences are built by the Console from typed
  arguments so every time is in the viewer's zone (HEALTH-D26); every check has a stated dwell
  time (HEALTH-D27); the KPI strip became a subsystem strip (HEALTH-D28); API requests and
  notification delivery are measured (HEALTH-D29); grants now govern check titles too
  (HEALTH-D9); the audit and model call counters count only the real stack (HEALTH-D12); and the
  page has a mockup.
- **Before screenshots** of Settings were taken from the seeded Demo in light and dark at
  1440 px and on a 390 px phone (the `organization` group on Updates and releases, Advanced and
  Data scope). They show the starting point: Settings has no health view; the only health
  signals in the Console are the top bar's platform pill and the Agent health module on Agent
  effectiveness.
- **Mockup:** `mockup/health-mockup.html` (standalone, real tokens, no request) and its
  screenshots `mockup/01` to `mockup/08` (section 6.15). Where the mockup and this text
  differ, the text wins.

---

## 1. Scope and non-goals

### 1.1 What the operator asked for, mapped to scope

| Operator's words | What this package ships |
|---|---|
| "a health page in the setting" | A new Settings section, **Health** (`#/settings?s=health`), the first section of the `organization` group, readable by every built-in role (`settings:read`). |
| "shows all stats" | One server-assembled reading of every runtime signal the backend keeps, grouped as Application (with the API it serves), State store, Log sources and collection, AI and models, Background work (with notification delivery), Live updates, Caches and enrichment, and Audit trail, plus short trends. |
| "health metrics" | A summary verdict (**Healthy**, **Degraded** or **Unhealthy**) with the reasons that produced it, a strip with one state word per subsystem, each reason linking to the figures behind it, and the signals that could not be measured listed apart. |
| "of the application running" | Process figures read from the running server with the standard library: version, build, channel, uptime, memory, processor, event loop delay, requests served, threads, tasks, open files and the data volume. |

Also in scope:

- `GET /api/health/runtime` (the page's one read) and `GET /api/health/runtime/support` (the
  secret-free JSON for **Copy diagnostics**, which writes one coalesced audit row,
  HEALTH-D10).
- An in-process sampler that evaluates every check every 10 to 60 seconds and keeps one hour of
  10 second readings and 24 hours of 5 minute readings in memory, so the page shows short trends
  and true "since" times. A restart starts it empty.
- Small, additive, fail-open counters in the gateway's one ledger write, the event bus, the
  cache, the real audit writer, the jobs store, the chat turn registry, the request id
  middleware, the notification dispatcher and the view recorders.
- One scope sentence and an "Open Health for every check" link in the top bar's platform
  health popover and the phone Console controls sheet (inside the entry allowance,
  HEALTH-D17, HEALTH-D33).
- Health renders even when Settings could not load the preferences (HEALTH-D16).
- Help Center text for the page and its API, and the lines REL needs for the release records.

### 1.2 Non-goals

- **No alerting.** A verdict change sends no notification, Inbox row, webhook or email. The
  notification channels exist; wiring a "health changed" trigger is a follow-up (section 11).
- **No metrics exporter.** No Prometheus or OpenTelemetry endpoint. That is ROADMAP Epoch E.
- **No durable history.** Trends and "since" times are process memory only; nothing is
  written to a store.
- **No multi-replica aggregation.** The supported runtime is one backend process. Figures say
  which process they come from; the page warns when answers alternate between processes
  (HEALTH-D13).
- **No agent quality diagnostics.** Precedent corpus composition, embedding space and
  auto-close health stay on Agent effectiveness (`HealthDiagnostics`). Health shows only the
  public degradation codes and links there.
- **No change** to the public `GET /api/health`, `/live`, `/ready` or `/build-info` contracts,
  to `GET /api/diagnostics/health`, or to the readiness probe.
- **No new configuration.** Thresholds are documented constants (HEALTH-D4).
- **No chat tool.** Chat does not read the live figures in Round 20 (LOGS and CHATUI own the
  chat tools and page). "Ask about this" on the section asks the Help Center what the page
  shows and what each check means (HEALTH-D34). A follow-up is noted in section 11.
- **No action buttons** that change state (no "restart", "clear cache", "run now"). The page
  reads; it links to the pages that act.

---

## 2. Decisions

**HEALTH-D1. Health is a Settings section, `health`, first in the `organization` group, full
width, gated on `settings:read`, with the `Activity` icon.** The operator asked for it "in the
setting". The `organization` group holds the deployment-level sections: Branding, Updates and
releases, Advanced, All settings, Experimental and Demo, Storage and retention, Data export and
Danger zone (`webui/src/soc/pages/settings/settings-sections-meta.ts:499-603`). Every one of
them is gated on `settings:manage` or narrower (`demo:manage`, `data_export:export`,
`users:manage`), so a viewer who holds only `settings:read` (the tier 1 and tier 2 analysts, the
responder, the auditor) sees an Organization group that holds Health alone. That reads
correctly: the rail shows the group heading and one entry, as other single-entry groups do. First
in the
group, because it is the section an administrator opens first when something is wrong.
`settings:read` is held by all six built-in roles (`backend/app/rbac/policy.py:439-528`), the
same grant as `GET /api/diagnostics/health`. `Activity` is already imported by the entry chunk
(`webui/src/soc/registry.tsx:64`); the Settings metadata itself is lazy, so the section's entry
costs no entry bytes (HEALTH-D17). The id `health` is stable for deep links
(`#/settings?s=health`, anchors `&a=health-<section>`).

**HEALTH-D2. One server-assembled read, `GET /api/health/runtime`, instead of the Console
calling eight existing endpoints.** The existing reads have side effects a polled page must not
cause: `GET /api/sources/health` schedules the source key check refresher
(`backend/app/api/routes.py:1927`), `GET /api/system-updates/status` calls the update
supervisor (`backend/app/api/routes_updates.py:284-297`), `GET /api/releases/upstream` may
call GitHub when its cache expires (`backend/app/api/routes_releases.py:22-28`) and the public
`GET /api/health` writes a readiness sentinel through `_state_store_probe`
(`backend/app/api/routes.py:248-284`). They also have different grants and shapes. One read
gives one cache, one grant model, one verdict and offline tests. The existing endpoints stay
unchanged.

**HEALTH-D3. The verdict is computed on the server by a pure `assess()` over a closed check
catalogue, and a three-word verdict is acceptable here.** Three verdicts: **Unhealthy** if any
check of severity `unhealthy` holds, else **Degraded** if any `degraded` check holds, else
**Healthy**. Checks of severity `note` never change the verdict. Signals that could not be read
are listed separately as `unknowns`, and the summary sentence says so, following the honesty
contract of `GET /api/diagnostics/health` (`backend/app/api/routes_diagnostics.py:2134-2138`:
an empty list of problems is never presented as a clean bill of health when something was not
measured). That endpoint also says it has no composite score
(`backend/app/api/routes_diagnostics.py:2125-2127`), and it is right for its subject: agent
quality has no threshold an operator can act on. Deployment health does, and a verdict is
acceptable here for four reasons: it has three words and no number, so it cannot be averaged or
trended as a score; every word is backed by the listed checks that produced it, each with its
threshold in the Help Center; notes and unknowns never move it; and the subsystem strip
(HEALTH-D28) shows where it comes from at a glance. The Agent effectiveness diagnostics stay
free of the verdict: `HealthDiagnostics` and `GET /api/diagnostics/health` are not edited. The
summary also carries one state per section (`summary.sections`, section 4.2) computed by the
same function. The Copy diagnostics summary and any later alerting use the same function.

**HEALTH-D4. Thresholds are module constants, not Preferences.** Health reads; it does not set
policy. A threshold operators must tune is a support burden, and `backend/app/config.py` is
edited by HUNT this round. The constants are in one table in `engine/health_assess.py` and in
the Help Center. Revisit only if operators ask.

**HEALTH-D5. Process figures come from the standard library and Linux files; no `psutil`.**
`psutil` is not a dependency (`backend/requirements.txt`). Resident memory is read from
`/proc/self/statm`, peak memory and processor time from `resource.getrusage`, the container
limits from the process's own cgroup, found through `/proc/self/cgroup` (cgroup v2: the
`0::<path>` line; v1: the `memory` and `cpu` controller lines) and read under `/sys/fs/cgroup`
at that path, falling back to the root of `/sys/fs/cgroup` (the private namespace case). From
the cgroup: the limit (`memory.max`, v1 `memory.limit_in_bytes`), the cgroup's own usage
(`memory.current`, v1 `memory.usage_in_bytes`) and the processor quota (`cpu.max`, v1
`cpu.cfs_quota_us` over `cpu.cfs_period_us`). Open files from `/proc/self/fd` and
`resource.getrlimit(RLIMIT_NOFILE)`, the data volume from `shutil.disk_usage`. The host's load
average is not shown: it describes the host, not the container. A file that does not exist
(macOS development, an unusual container) gives `null` and an unknown with its reason; nothing
raises.

**HEALTH-D6. A sampler evaluates every check and keeps the trends, bounded and empty after a
restart.** One tick every 10 seconds. Each tick reads every in-memory input and runs `assess()`
over every section; the inputs that need I/O are refreshed on their own cadence (30 to 60
seconds) through the same caches the route uses, so the sampler never reads more often than the
route would (section 5.1). One hour at 10 seconds (360 points) and 24 hours at 5 minutes (288
points) of a fixed set of series, the model call series kept apart for the real and the Demo
stack. Bounded memory (under 256 KiB with every series full, measured with `tracemalloc`). It
starts with the event loop lag monitor, under the same `start_poller` guard
(`backend/app/state.py:3792-3817`), and stops with it (`:4858-4863`). The page labels every
trend "Collecting since {time}" until it holds three points.

**HEALTH-D7. Model call counts and latency are observed at the gateway's one ledger write.**
`LLMGateway._record` (`backend/app/llm/gateway.py:1378-1485`) writes the one `UsageDoc` per
call; after that write it notes the call to the health counters (role, outcome, latency, Demo
flag), fail-open. No row is added or changed (#6), no model call is made, and an observer
failure can never reach the call. On the strict path (`require_persistence`,
`write_strict`) a failed ledger write raises before the note, so the call is not counted; on
the ordinary path `UsageStore.write()` swallows a failed write and logs it
(`backend/app/stores/usage.py:49-53`), so the call is still counted. The counters therefore
count calls the gateway made, and the ledger counts the rows it kept; the ledger stays the
authority for spend, the counters are for the last hour's rate, errors and latency only.

**HEALTH-D8. Refresh by polling every 15 seconds while the page is visible; no SSE topic.**
Health changes are slow, not events. A topic would add frames to every open Console. Polling
stops when the tab is hidden and resumes with an immediate read when it is shown. The server
caches the assembled snapshot for 5 seconds.

**HEALTH-D9. The page needs `settings:read`; every block, every check and every check argument
follows the grant of the page that already shows it.** Source names and rows need
`sources:read`; the budget caps need `models:read` and the spend needs `models:read` and
`cost:view` (the rule of `GET /api/budget/status`, `backend/app/api/routes_models.py:1032-1067`,
which withholds `spent`, `fraction` and `band` without `cost:view`); provider rows need
`models:read`; investigation counts need `cases:read` (`GET /api/investigations/active`);
worker rows and their errors need `automation:read` (`GET /api/schedulers/health`,
`backend/app/api/routes_schedulers.py:15-27`); the audit trail block needs `audit:view`;
interpreter and library versions need `settings:manage` (the public build identity carries only
the product version, `backend/app/api/routes.py:413-438`). A withheld block is `null` and named
in `restricted`. Every check declares its grant (section 4.8). The verdict, the section states
and the severity of every problem stay visible to every reader, because a reader who can open
Health must learn that the deployment is unhealthy and where, even when the detail belongs to
another page. For a problem whose grant the viewer lacks, the title becomes the section's
neutral title ("Audit writes need attention", "The AI budget needs attention", "A background
worker needs attention"), its arguments are withheld, and its detail is "Open {page} for the
detail." when the viewer may open that page, else nothing. A note whose grant the viewer lacks
is left out of their list, since it never moves the verdict. No percentage, dollar figure,
audit count, slot count, provider token, worker error or source reason reaches a viewer without
its grant, in the page or in the support summary (A3).

**HEALTH-D10. Reading Health writes no audit row; copying diagnostics writes one coalesced
row.** The figures are operational, not tenant records, and every one of them is already
readable by the same roles on other pages that are not audited either
(`GET /api/diagnostics/health`, `GET /api/schedulers/health`, `GET /api/sources/health`).
Auditing a 15 second poll would flood the trail and count itself in the page's own audit
figures. Copy diagnostics is different: it is an export, and the product audits its other
exports (the data export and the audit export). `GET /api/health/runtime/support` therefore
records one `health.support_copied` row (category Access and identity, label "Health
diagnostics copied") through a `ViewRecorder` (`backend/app/audit/views.py:238-337`),
coalesced per viewer for 10 minutes and written to `state.control_audit` before the summary is
returned. Like every view row, a failed write is counted as a dropped view row and never fails
the read.

**HEALTH-D11. Copy diagnostics is built by the server from an allow-list, and every string is
checked against its own field's pattern.** The support summary carries ids, enums, counts,
durations, versions and timestamps only: no source names or ids (sources are numbered), no user
names, no case ids, no host names (`platform.node()` is never read), no URLs, no IP addresses,
no free error text, no time zone names and no environment values. Every string field and every
dictionary key of `HealthSupportSummary` declares a pattern or a closed set (section 5.7); a
unit test fails at import time for any string field without one. A final walk checks every key
and value against its declared pattern and replaces a mismatch with `"redacted"` (a dictionary
entry with a bad key is dropped), counting each. Tests inject hostile values (a dotted host
name, a URL, an address) into fields that are not dropped by construction (a worker id, a
cadence, a library name).

**HEALTH-D12. Demo mode shows the real server and the Demo's activity, says so, and keeps the
two apart.** While Demo mode is on, sources, model calls and investigations come from the Demo
stack (as on the Sources page and `GET /api/investigations/active`), spend is what the Budget
card shows, and the process, state store, cache, live updates, API, notifications and audit
figures are the real server's. A `DemoNotice` names the split. Counters count on instances, not
modules: the audit counter is attached to the real audit writer only (`state._real_audit`,
built at `backend/app/state.py:2225` and `:2238`), so the Demo's writer
(`backend/app/engine/demo_runtime.py:233`), the runbook trial's isolated writer
(`backend/app/engine/runbook_trial_shadow.py:388-541`, whose durable step rows go through the
real writer and are counted there once) and the replay stack's writer
(`backend/app/engine/replay/stack.py:527`) never reach the audit block or `audit_failing`.
Model call counters and their hour and day series are kept per Demo flag. The check
`store_in_memory` becomes a note while Demo mode is on, the rule the top bar already applies
(`webui/src/soc/AppShell.tsx:1215-1233`). Nothing is fabricated: a seeded Demo with no model
calls reads "No model calls in the last hour".

**HEALTH-D13. Process-local figures say so; the page tells a restart from a second process.**
Every block carries `scope` (`process` or `shared`) and the Console prints it in the group
caption. Each process draws a random 12 hex `instance` id at start and reports its
`started_at`. The Console keeps the sequence of instance ids it saw in this page session. One id
that replaces another and stays is a restart: the status panel's sentence adds, once, "This
server restarted at {time}; figures marked This process start again." until the page is
reloaded or the uptime passes 15 minutes. Ids that alternate (an id seen again after a
different one, within 5 minutes) are a second process: the panel shows the warning row of
section 6.3. A supervised update or an ordinary restart therefore never raises the warning.

**HEALTH-D14. Reading Health never writes or starts work.** No store write (the readiness
sentinel of `backend/app/api/routes.py:248-284` is not used; the latency probe is a read), no
GitHub check, no supervisor call, no source key check, no knowledge seeding, no model call, no
Redis write. The one write is the coalesced audit row of Copy diagnostics (HEALTH-D10), which
happens only on the explicit support read. Tests assert each.

**HEALTH-D15. Agent quality stays on Agent effectiveness.** Health includes only the public
degradation codes of `_degraded_reasons` (`backend/app/api/routes.py:316-355`, in-memory reads
only) as checks and links "Open Agent effectiveness" for the corpus and auto-close detail. One
home per figure.

**HEALTH-D16. The Settings shell renders Health without the rail when the preferences failed to
load.** Today a preferences failure replaces every section with "Could not load settings"
(`webui/src/soc/pages/Settings.tsx:641-653`). Health needs no preferences, and it is the page
that can explain such a failure: when the state store refuses reads, `GET /api/settings` fails
while `GET /api/health/runtime` still answers and reports `store_unreachable`. The change is
confined to the `!prefs` early return, which runs after every hook of the component
(`webui/src/soc/pages/Settings.tsx:563-571` warns that hooks must stay above the returns), so
the hook order does not change: when the active section is `health` and the viewer holds
`settings:read`, that branch renders the page header, the existing `LoadError` and then
`HealthSettingsSection`, without the rail. For every other section the branch is unchanged
except one line under `LoadError`: "Health may show why." with a link "Open Health"
(`#/settings?s=health`), shown only with `settings:read`. A test fails the preferences read
with a working health route and asserts both the error and the Health status panel render
(A37).

**HEALTH-D17. The entry chunk pays only for the top bar's scope sentence and link, at most
600 B.** The Settings section metadata is not in the entry: the palette is lazy
(`webui/src/soc/AppShell.tsx:102-104`) and a test keeps the metadata off first paint
(`webui/src/soc/__tests__/bundle-first-paint.test.ts:372-393`). So the `health` metadata entry
costs nothing at first paint and no keyword trimming is needed. The 600 B allowance covers the
popover's scope sentence and the "Open Health for every check" link in the popover and the
phone Console controls sheet (HEALTH-D33), shown only to a viewer with `settings:read`. If the
measured addition on the merged tree is over 600 B, the scope sentence is shortened first and
the link kept. The measured figure is recorded in the hand-off.

**HEALTH-D18. HEALTH writes its own Help Center pages; REL owns the release records.** The
Help Center text, the console map and the knowledge corpus must match the shipped section, so
HEALTH writes them. REL owns `CHANGELOG.md`, the release notes JSON, What's new,
`docs/releases/known-limitations.md`, `docs/releases/0.2.1.md`, README, HANDOFF, AGENTS,
`docs/TROUBLESHOOTING.md` and the release screenshots; HEALTH hands REL the exact lines
(section 10).

**HEALTH-D19. The store latency probe is a read, every 30 seconds, with a 2 second limit.** SQL:
`SELECT 1` on a pooled connection. Elasticsearch: `ping_state()` on the management client. The
in-memory client answers at once. Two consecutive failed probes make `store_unreachable`, so a
single slow or lost answer cannot flip the verdict. `store_slow` needs at least 3 of the last
10 probes at or over 1,000 ms (with at least 5 probes recorded), so one slow answer cannot
either (HEALTH-D27).

**HEALTH-D20. Store sizes are read at most every 5 minutes, with honest precision.**
Elasticsearch: exact `count` per read pattern on the management client. SQLite: `count(*)` per
table. PostgreSQL: the planner's estimate `reltuples` (labelled "about"), because `count(*)` on a
large table is a sequential scan. Database bytes: `pg_database_size` and SQLite
`page_count * page_size`; Elasticsearch bytes are not measured (the base client has no stats
call) and say so.

**HEALTH-D21. No dependency, namespace, index, table or mapping.** Python standard library and
existing code only; webui uses existing primitives and a hand-drawn SVG trend line (no chart
library on this page). All new state is process memory. The one new persistent record is the
audit row of HEALTH-D10, an append to the existing audit trail.

**HEALTH-D22. A verdict change is announced politely, once.** A polite live region speaks
"Health changed to Degraded" when the verdict changes between two reads, never on the first
read and never on a refresh that keeps it.

**HEALTH-D23. Every "since" time says where it comes from.** A check carries `since` and
`since_basis`. `data`: the onset comes from a record: the first failed store probe after the
last good one, the first failed write after the last saved audit row, a source's first failed
poll in an unbroken run of failed polls, a silent source's last event plus its silence
threshold, a receiver's state change time, a worker's first failed attempt after its last
success, the events share's reached time, or the process start for a condition that holds from
start (an in-memory store, a failed schema upgrade, an unstamped build, no cache server,
background work off). `observed`: the time the sampler first saw the check hold in an unbroken
run of assessments (at most one sampler interval late while it runs; the time of the first
route read when it does not). The Console prints "Since {time}" for `data` and "Noticed
{time}" for `observed`. Because the sampler evaluates every section on its own cadence
(HEALTH-D6), a source that starts failing at 02:00 reads "Since 02:00" at 09:00 whether or not
anyone opened the page in between (A9b). Times survive page reloads but not a restart: after a
restart an `observed` time is the first tick of the new process, and the Console says the
server restarted (HEALTH-D13).

**HEALTH-D24. Worker errors are shown redacted, to the roles that see them today.** A
scheduler's `last_error` is free exception text (`backend/app/state.py:3073-3074`). Health shows
it through `audit.changes.redact_text`, cut to 200 characters, only to `automation:read`, the
audience of `GET /api/schedulers/health`. The support summary never carries it. No other
exception text reaches the page: every unknown reason and every sub-read failure is a sentence
built in code (A23b).

**HEALTH-D25. The daily event review is read through one agreed scheduler row shape, not a
HUNT import.** HUNT registers its worker in `AppState._scheduler_health` and
`scheduler_health()`. Health lists every worker `scheduler_health()` returns, labels known ids
and humanises unknown ones. The row shape HEALTH reads, and asks HUNT to adopt for
`daily_event_review` (section 7.5): `cadence` from the closed set of section 4.2 (`"daily"`
for the review), `local_time` (`"06:00"`), `zone` (an IANA zone name), `next_run_at` (ISO UTC)
and `paused_reason` from the closed set `demo`, `setup`, `kill_switch`, `owner_lost`, `manual`.
Health shows "Daily at 06:00 {zone}, next {time in the viewer's zone}" and "Paused: its owner
can no longer run it". A row that still carries HUNT's first shape (`cadence`
`"daily HH:MM {zone}"`) reads "Custom schedule" and never prints the raw string. The support
summary carries `cadence` and `paused_reason` only. Health compiles and passes whether or not
HUNT has merged.

**HEALTH-D26. Check sentences are built by the Console from typed arguments.** A check carries
`args`: counts, durations in seconds (`*_seconds`), byte counts (`*_bytes`), fractions 0 to 1
(`*_fraction`), ISO UTC times (`*_at`) and closed tokens (a provider token, a worker id). The
Console's `copy.ts` builds every title and detail from `id` and `args`, formatting times with
`@/lib/time` in the viewer's zone and naming it, so a viewer in Asia/Kolkata reads one zone in
the problem row and in its detail. The server also builds `title` and `detail` sentences, with
times written as "09:31 UTC", for API clients and the Help Center catalogue tests; the Console
never shows them. A contract test checks that `copy.ts` has a builder for every check id and
reads every argument the server sends for it.

**HEALTH-D27. Every check has a stated dwell time.** A check that reads a bursty signal holds
only when the signal stays over its threshold across separate readings, so the verdict does not
cry wolf; a check that reads a lasting condition (a full disk, a failed upgrade) holds on one
reading. The table in section 4.8.3 gives, per check, the input and its cadence, the rule, the
shortest time from onset to the check holding, and when it clears. Each rule is tested with an
injected clock (A8).

**HEALTH-D28. A subsystem strip replaces the KPI strip.** The first version repeated every KPI
tile in a group row; ui-standard says a fact has one home
(`docs/development/ui-standard.md:874`). The strip is now one `KpiStrip` of eight tiles, one per
section (Application, State store, Sources, AI and models, Background work, Live updates,
Caches, Audit trail), each with the section's state word (OK, Needs attention, Failed, Not
measured, Hidden for your role) and one context line with the section's most telling figure. A
tile is a button that scrolls to its group and moves focus there. Each group repeats its state
word in its title row's action slot, so scrolling down the page reads as a checklist. Every
figure has one home: uptime lives in the Application group only.

**HEALTH-D29. API requests and notification delivery are measured.** "All stats of the
application running" must include whether the application is serving requests and whether its
notifications reach people. Every request passes `RequestIdMiddleware`
(`backend/app/middleware/request_id.py:76-110`, registered outermost at
`backend/app/main.py:147`), and every channel send in `NotificationService.dispatch` ends in a
record with `ok` (`backend/app/notifications/dispatch.py:600-618`). Health counts requests by
status class with a latency histogram (excluding the live updates stream, the chat answer
stream and the health routes), and channel sends and failures by channel type. Two degraded
checks follow: `api_errors_high` and `notifications_failing`. Paths, users and channel ids are
never recorded.

**HEALTH-D30. Cache families come from a closed map, never from a key.** The first version took
the first `:` segment of a key, which would have printed the compatibility prefix of the
notification keys (`tlsoc:notif:`, `backend/app/notifications/dispatch.py:222`, `:260`) as a
family and could print an indicator for a key without a colon. A closed map of known prefixes
gives the family: `enrich:` is `enrichment`, `tlsoc:notif:dedup:` and `tlsoc:notif:rate:` are
`notifications`, everything else is `other`. No raw segment is stored or returned.

**HEALTH-D31. A process started without background work says so.** The poller, receivers,
schedulers and sampler start only under `start_poller` and not during factory recovery
(`backend/app/state.py:3792-3817`). Such a process (the offline tests, a factory recovery) reports
the note `background_off` ("Background work is off in this process"), never
`collection_stopped`, and its workers read "Not started" rather than "Stopped".

**HEALTH-D32. Source read limiter counters come from LOGS' source health rows.** LOGS adds
`read_limiter` to each row of `sources_health_rows` (granted, waited and refused per read class
over 60 minutes, process-local, `logs/SPEC.md` section 4.4). Health reads that field when it is
present and shows reads granted, waited and refused per source, and a note
`source_reads_refused`. When the field is absent (LOGS not merged, or a source with no metered
read), the row reads "Not metered" and no check is evaluated. The field is read, never
recomputed.

**HEALTH-D33. The top bar pill and the page say what each covers.** The top bar pill reads
"Healthy" when the state store answers its write probe and `/api/health` names no degradation
code; those codes are only the knowledge corpus and provider states
(`webui/src/soc/AppShell.tsx:420-516`, `backend/app/api/routes.py:309-355`). The Health page
judges much more, so an administrator could open the page from a green pill and read
"Degraded". The pill keeps its anonymous contract and its states, and its popover gains one
scope sentence, "This covers the state store and the knowledge corpus. Health in Settings checks
everything else.", and the link "Open Health for every check" (HEALTH-D17). On the page, the
first row of the State store group, **Top bar status**, shows what the pill reads, computed by
the server from the same rules over this page's read probe, with the help line "The top bar also
checks that the store accepts writes; if it says the store is unreachable while this row says
it answers, the store accepts reads but refuses writes." While Demo mode mutes the pill, the
link is reachable from the phone controls sheet, the Settings rail and the command palette; the
desktop Demo chip is not changed. The Help Center records the difference.

**HEALTH-D34. "Ask about this" on Health asks what the page means.** Every Settings section's
title row carries "Ask about this" with the topic `settings:<id>`
(`webui/src/soc/pages/Settings.tsx:743`). Chat has no health tool this round, so the console
map entry for `settings:health` gets its own question, "What does Settings › Organization ›
Health show, and what does each check mean?", through a one-entry override in the console map
generator (`webui/src/soc/__tests__/console-map.contract.test.ts:287-297`); the Help Center page
answers it from the check catalogue and says that chat does not read the live figures in this
release.

---

## 3. Verified current state

Every place this package reads or changes, as it stands on `claude/round20` (from `92ace0fe`).

### 3.1 Backend signals that exist today

| Signal | Where | Notes for Health |
|---|---|---|
| Public health: state store readiness plus opaque degradation codes | `backend/app/api/routes.py:358-380`, codes `:309-313`, `_degraded_reasons` `:316-355`, store probe `:248-284` | Anonymous, polled every 15 s by the shell; the probe writes a sentinel. Health reuses `_degraded_reasons` (in-memory only) and never calls the probe. |
| Liveness, readiness, build identity | `backend/app/api/routes.py:383-391`, `:393-410`, `:413-438` | Health never calls readiness (HEALTH-D14). Build identity fields are reused. |
| Public paths list | `backend/app/api/deps.py:26-31`, `:70`, `:138-146` | Exact-match; `/api/health/runtime` is therefore authenticated. |
| Operator diagnostics roll-up | `backend/app/api/routes_diagnostics.py:2114-2207` (`settings:read`) | Corpus, migration, provider, auto-close, loop lag. Health reuses its blocks, not the route. |
| Event loop lag monitor | `backend/app/api/routes_diagnostics.py:150-153` (interval 0.1 s, window 60 s), `:156-243`, start and stop `:246-261`, block `:264-277`; started at `backend/app/state.py:3812-3817`, stopped at `:4858-4863` | Worst and p99 over a sliding 60 s window, so two readings 10 s apart share 50 s of samples (HEALTH-D27). |
| SQL schema migration state | `backend/app/stores/sql/engine.py:52-59` (`not_applicable`, `ok`, `failed`), block `backend/app/api/routes_diagnostics.py:1531-1572` | Reused. There is no `pending` state. |
| Provider health tracker | `backend/app/llm/provider_health.py:217`, `STALE_AFTER_SECONDS` `:55`, threshold `:61`, `record_success` and `record_failure` `:253-294`, `snapshot()` `:333-363`; owned by `backend/app/state.py:198` | Per provider and channel: state, consecutive failures, failure class, `last_success_at`, `last_failure_at`; no start of the current failure run. |
| AI runtime readiness | `backend/app/llm/readiness.py:127-148`, `ai_runtime_status_for` `:165-173` | `{ready, provider}`; reads the custom models KV (fail-soft). |
| Gateway ledger write | `backend/app/llm/gateway.py:1378-1485`, the store write `:1480-1483`; Demo flag `self._demo` (`:538`) | The one place every call is recorded. |
| Usage store writes | `backend/app/stores/usage.py:49-53` (`write` swallows and logs), `:55` (`write_strict`) | HEALTH-D7. |
| Budget status and spend withholding | `backend/app/engine/budget.py:158-183`; route `backend/app/api/routes_models.py:1028-1067` (`models:read`; `cost:view` for `spent`, `fraction`, `band`, `excluded_today`); events share time `:1074-1118`; gate helper `:1125-1135` | Reused with the same grants. |
| Scheduler health | rows `backend/app/state.py:158-171`, gate `:3029-3042`, attempt, success and failure `:3064-3074` (a failure records only `last_error`, no time), `scheduler_health()` `:3092-3142` | Four workers today, each `enabled`, `gated`, `running`, `cadence` and times; HUNT adds one (HEALTH-D25). `last_error` is free text. |
| Poller manager | per-source last tick `backend/app/engine/poller_manager.py:360-373` (`{ts, ok, error, stats, events_per_min}`, the latest tick only); loop and start `:669-688` | In-memory; `_task` alive tells whether collection runs. |
| Source health rows and coverage | `backend/app/engine/source_health.py:78-178`, rollup `:180`; `_sources_health_rows` `backend/app/api/routes.py:1885-1896`; route `:1899-1928`; classified errors `backend/app/engine/source_insights.py:629-638`; Demo overlay `backend/app/state.py:4731` | Health reuses the row builder and the enrichment of rows, never the route (it schedules the key check). LOGS adds `read_limiter` (HEALTH-D32). |
| Silent sources | `backend/app/state.py:2855-2893`, clock `_source_last_event` `:185` | In-memory; the silence threshold per source. |
| Push receiver state | `backend/app/engine/receiver_status.py:47-53` (`not_started` default), marks `:56-80` with `since` | Process-local states `not_started`, `running`, `listening`, `retrying`, `stopped`; `bound` holds an address and is never shown by Health. |
| Investigation registry and gate | `backend/app/engine/investigation_registry.py:53-58` (bounds), `:288-299`, `:328-336`; gate `backend/app/engine/investigation_gate.py:21-29`; slots `backend/app/api/routes_investigations.py:51-74`; wiring `backend/app/state.py:210-221` | Process-local; `state.investigations` switches to the Demo registry. |
| Chat turn registry | `backend/app/api/routes_chat.py:657-700`, `acquire` `:679-686` raises `ChatTurnBusy("global")` or `ChatTurnBusy("user")`; property `backend/app/state.py:1466-1475`; limits `backend/app/config.py:2263-2268` (12 per person and 48 at once by default) | `active` count; refusals are not counted today. |
| Event bus | constants `backend/app/realtime.py:65-78`; `_Subscriber.offer` counts drops per subscriber `:252-259`; `EventBus` `:282-326`; fan-out `:376-411`; register and evict `:505-517`; singleton `:706` | `subscriber_count` only; no cumulative counters. |
| Cache | `backend/app/cache.py:25-117`; `connect()` runs once and leaves `_redis` `None` on failure `:48-60`; `get` and `set` fall back per call on a Redis error `:62-90` | Redis or a 10,000 entry in-memory fallback; nothing reconnects a cache that never connected; no counters. |
| Cache keys | `enrich:` (`backend/app/enrichment/dispatch.py:47`, `backend/app/tools/enrich.py:73`, `:133`); `tlsoc:notif:dedup:` and `tlsoc:notif:rate:` (`backend/app/notifications/dispatch.py:222`, `:260`); all qualified by `agentic-soc:tenant:{epoch}:` (`backend/app/cache.py:45-46`) | For the closed family map (HEALTH-D30). |
| Enrichment providers | `backend/app/api/routes_enrichment.py:115-180`; registry `backend/app/state.py:2400` | `enabled_by_config`, `keyless`, `key_present` per provider class. |
| Audit writers | Elasticsearch `backend/app/audit/audit_log.py:72-101`; SQL `backend/app/stores/sql/repositories.py:1480-1500`; base `backend/app/stores/base.py:891-908`; the real writer built at `backend/app/state.py:2225`, `:2238`; `audit` (Demo-swapped) `:1303-1305`, `control_audit` `:1313-1315`; other writers `backend/app/engine/demo_runtime.py:233`, `backend/app/engine/runbook_trial_shadow.py:388-541`, `backend/app/engine/replay/stack.py:527` | `write()` swallows and logs; every path ends in `write_strict()`. No counters. |
| View recorders | `backend/app/audit/views.py:238-337` (`ViewRecorder`, `dropped`), `RECORDER` and `TEAM_RECORDER` `:336-343`; subclasses `backend/app/api/routes_log_event.py:64`, `:111`, `backend/app/api/routes_case_events.py:94`, `:146`, `backend/app/api/routes_logs_explore.py:91`, `:144` | Five recorders, each with its own `dropped`. |
| Audit categories | `backend/app/audit/event_categories.json` (`actions`, view rows in `access`), mirrored by `webui/src/soc/components/audit/events.ts:277-278` | HEALTH adds `health.support_copied`. |
| Jobs | registry store `backend/app/stores/jobs.py:40-42` (`MAX_JOBS` 1000, `MAX_REGISTRY_PARAM_BYTES` 8 MiB), `_load_strict` `:486-489`; exposed as `state.jobs` (`backend/app/state.py:645-647`); runner `backend/app/engine/jobs.py:351-440`; statuses `backend/app/constants.py:875-883`; `Job` `backend/app/models.py:1512-1549` | One KV document; no aggregate read. |
| Request id middleware | `backend/app/middleware/request_id.py:76-110`; registered outermost `backend/app/main.py:147`; unhandled 500 `backend/app/middleware/request_id.py:112-125` | Sees every HTTP request and its status. |
| Notification delivery | `NotificationService` `backend/app/notifications/dispatch.py:142`, one instance `backend/app/state.py:1920`; dispatch loop `:600-618` (rate-limited sends `continue` before sending); `_send_one` `:300-310`; test send `:716-719` | Each attempted send ends in a record with `ok` and `type`. |
| Release discovery | `backend/app/engine/release_discovery.py:202-265` | Network on cache expiry; Health does not call it (HEALTH-D14). |
| Data volume path | `backend/app/config.py:217` (`jobs_artifact_dir`, default `./data/job-artifacts`) | Health measures its volume. |
| State tables and indices | `backend/app/stores/sql/models.py:30,45,73,93,107`; `backend/app/constants.py:18-35` | For store sizes. |
| Role matrix | `backend/app/rbac/policy.py:439-528` | All six roles: `settings:read`, `sources:read`, `cost:view`, `cases:read`, settings-like `models:read` and `automation:read`. `audit:view`: super admin, SOC manager, auditor. `settings:manage`: super admin and SOC manager. |
| Grant helper | `backend/app/api/deps.py:542` (`resolve_access`), `:1056` (`has_permission`) | Per-block checks. |
| Background start guard | `backend/app/state.py:3792-3817` (`start_poller and not factory_recovery`) | HEALTH-D31. |
| Lifespan | `backend/app/main.py:72-106` | The sampler starts inside `state.startup()`. |
| Route auth coverage test | `backend/tests/test_route_auth_coverage.py:1-60` | A GET with `require_permission` passes unchanged. |

### 3.2 Console today

| Place | Where | Notes |
|---|---|---|
| Settings groups and the meta table | `webui/src/soc/pages/settings/settings-sections-meta.ts:84-99` (groups), `:147` (table), `:499-603` (`organization`) | Lazy: the palette that imports it is lazy and a test keeps it off first paint (`webui/src/soc/__tests__/bundle-first-paint.test.ts:372-393`). |
| Renderer registry | `webui/src/soc/pages/settings/settings-sections.ts:181-265`, pairing `:273-281` | Every meta id needs a renderer. |
| Settings shell | rail filter `webui/src/soc/pages/Settings.tsx:563-581` (hooks above the returns); preferences failure `:641-653`; permission guard `:700-725`; ask topic `:743` | HEALTH-D16 changes the failure branch only. |
| Settings primitives | `SettingsSection` `webui/src/soc/pages/settings/primitives.tsx:193-231`; title row with "Ask about this" `:170-185`; `SettingsGroup` `:324-345` (spreads extra props onto its labelled `role="group"` container, has an `action` slot); status row `:453-457`; `SettingRow` `:589` | The grammar Health uses; focus goes to the group container (no primitives edit). |
| Load error | `webui/src/soc/components/LoadError.tsx:28-35` | No action slot; the Health link sits under it. |
| Status words | `webui/src/design-system/status-dot.tsx:25-44` | Neutral by default; tone only for exceptions. |
| KPI strip | `webui/src/soc/components/KpiStrip.tsx:34-82`; tiles take a string `value`, `context`, `onClick`, `roll` (`webui/src/soc/components/KpiTile.tsx:274-410`); columns by count `:1618-1646` (eight tiles: two columns, four from 40rem, eight from 64rem) | At most one per page. |
| Small trend | `webui/src/soc/sources/Sparkline.tsx:1-40` | A bar sparkline; Health draws a line (section 6.6). |
| Demo notice | `webui/src/soc/components/DemoNotice.tsx:29` | One quiet line. |
| Times | `webui/src/soc/components/TimeText.tsx:1-80` (`event`, `dayTime`, `day`, `clock`, `relative`; `clock` only under a header that names the zone) | Health uses `event` and `dayTime`. |
| Clipboard | `webui/src/lib/clipboard.ts:98` (`copyText`) | Returns a boolean. |
| Lazy API module pattern | `webui/src/lib/api-team.ts:1-20` | `request` from `./api`, never imported by the entry. |
| Existing health calls | `webui/src/lib/api.ts:1056-1060` | `health`, `buildInfo` (entry). Not changed. |
| Top bar health pill and popover | `healthView` `webui/src/soc/AppShell.tsx:420-516`; `useHealth` `:525-540`; planned reconnect and Demo muting `:1202-1240`; popover `:1704-1747`; phone controls sheet `:1895-1915` | HEALTH-D33 adds one sentence and one link. |
| Agent health diagnostics | `webui/src/soc/components/HealthDiagnostics.tsx:1-35`; used by `webui/src/soc/pages/AgentEffectiveness.tsx:57` | Unchanged; Health links to it. |
| Route ids | `webui/src/soc/registry.tsx:290` (`case_manager`), `:297` (`campaigns`), `:404` (`effectiveness`), `:409` (`cost`), `:412` (`baseline`), `:418` (`batchjobs`, labelled Jobs), `:446` (`sources`), `:448` (`audit`), `:455` (`tuning`) | For check links. |
| Ask topics and the console map generator | `webui/src/soc/components/ask-topics.ts:1-45`; `webui/src/soc/__tests__/ask-topics.contract.test.ts`; generator `webui/src/soc/__tests__/console-map.contract.test.ts:287-297` | `settings:health` must exist in `backend/app/knowledge/console_map.json` (HEALTH-D34). |
| Entry budget | `webui/src/soc/__tests__/bundle-first-paint.test.ts:220-221`, `:360-370` | Baseline 317,962 B plus 1,024 B. |

---

## 4. Contracts

### 4.1 Configuration

None. No `Preferences` key, no environment variable, no `Secrets` field (HEALTH-D4). The
constants in section 4.8 live in `backend/app/engine/health_assess.py` and the sampler cadences
in `backend/app/engine/runtime_health.py`.

### 4.2 Models

New file `backend/app/models_health.py` (kept apart from `models.py`, as
`models_sources.py` is). Pydantic v2, `from __future__ import annotations`, plain output
models (there is no request body). Times are ISO 8601 UTC strings. Byte counts are integers.
`None` always means "not measured" or "withheld" and pairs with an entry in `summary.unknowns`
or `restricted`, never with a zero. Every closed vocabulary is a `Literal`, so it reaches the
OpenAPI contract and the Console pins (section 4.2.1).

```python
HealthVerdict = Literal["healthy", "degraded", "unhealthy"]
HealthSeverity = Literal["unhealthy", "degraded", "note"]
HealthSectionId = Literal[
    "application", "store", "sources", "ai", "background", "realtime", "caches", "audit",
]
HealthSectionStateWord = Literal["ok", "attention", "failed", "not_measured", "hidden"]
HealthScope = Literal["process", "shared"]
HealthSinceBasis = Literal["data", "observed"]
HealthRestriction = Literal[
    "source_rows", "providers", "budget", "spend", "investigations", "workers", "audit",
    "runtime_versions",
]
HealthCheckId = Literal[...]     # the 45 ids of section 4.8.2, in catalogue order
HealthLink = Literal[...]        # the closed HEALTH_LINKS of section 4.8.1
HealthUnknownId = Literal[
    "process.memory", "process.memory_limit", "process.cpu", "process.open_files",
    "process.data_volume", "event_loop", "api.requests", "store.probe", "store.sizes",
    "sources.read", "sources.rows", "sources.read_limiter", "ai.readiness", "ai.providers",
    "ai.budget", "background.workers", "background.jobs", "background.notifications",
    "caches.ping", "history",
]
HealthArg = int | float | str | bool | None

class HealthCheck(BaseModel):
    id: HealthCheckId
    key: str                     # id, or "worker_failing:<worker id>" (one check per worker)
    severity: HealthSeverity
    section: HealthSectionId
    args: dict[str, HealthArg]   # typed per id (section 4.8.2); {} when withheld
    withheld: bool               # the viewer lacks the check's grant (HEALTH-D9)
    title: str                   # server sentence, times as "09:31 UTC"; neutral when withheld
    detail: str                  # server sentence; "" or "Open {page} for the detail." when withheld
    since: str | None            # HEALTH-D23
    since_basis: HealthSinceBasis | None
    link: HealthLink | None

class HealthUnknown(BaseModel):
    id: HealthUnknownId
    section: HealthSectionId
    reason: str                  # code-built sentence, never exception text
    blocks_checks: bool          # at least one check of the section could not be evaluated

class HealthSectionState(BaseModel):
    id: HealthSectionId
    state: HealthSectionStateWord   # failed > attention > not_measured > ok; hidden when withheld

class HealthSummary(BaseModel):
    verdict: HealthVerdict
    sentence: str                # section 5.6
    sections: list[HealthSectionState]   # always eight, in HealthSectionId order
    checks: list[HealthCheck]    # unhealthy, then degraded, then note; catalogue order within
    unknowns: list[HealthUnknown]
    instance: str                # 12 lowercase hex, drawn once per process
    started_at: str              # this process's start (HEALTH-D13)
    generated_at: str

class ProcessMemory(BaseModel):
    rss_bytes: int | None
    peak_rss_bytes: int | None
    limit_bytes: int | None
    limit_source: Literal["cgroup_v2", "cgroup_v1", "none"]
    used_fraction: float | None  # rss / limit, 0 to 1
    cgroup_usage_bytes: int | None  # memory.current (v1 memory.usage_in_bytes); includes file cache

class ProcessCpu(BaseModel):
    percent_1m: float | None     # process CPU over the last minute, percent of ONE core
    cores: float | None          # cgroup quota / period, else len(os.sched_getaffinity(0))
    capacity_fraction: float | None  # percent_1m / 100 / cores: the share of what it may use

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

class ApiReading(BaseModel):
    window_minutes: int          # 15, or fewer when the process is younger
    requests: int                # HTTP requests answered (exclusions in 4.10 item 8)
    server_errors: int           # status 500 to 599, unhandled errors included
    client_errors: int           # status 400 to 499
    per_minute: float
    server_error_fraction: float | None   # None with no requests
    latency_p50_ms: int | None   # upper bound of the histogram bin ("about")
    latency_p95_ms: int | None

class ApplicationBlock(BaseModel):
    scope: HealthScope = "process"
    version: str
    release_channel: Literal["stable", "testing"]
    commit_sha: str              # as /api/health/build-info ("unknown" when unstamped)
    build_time: str
    provenance_complete: bool
    started_at: str
    uptime_seconds: int
    background_started: bool     # HEALTH-D31
    python_version: str | None   # platform.python_version(); None without settings:manage
    python_implementation: str | None   # None without settings:manage
    platform: str                # f"{platform.system()} {platform.machine()}"; never node()
    libraries: dict[str, str]    # installed versions of fastapi, pydantic, uvicorn,
                                 # sqlalchemy, elasticsearch, redis, langgraph (absent
                                 # skipped); {} without settings:manage
    memory: ProcessMemory
    cpu: ProcessCpu
    event_loop: EventLoopReading
    api: ApiReading
    threads: int                 # threading.active_count()
    asyncio_tasks: int           # len(asyncio.all_tasks())
    open_files: int | None
    open_files_limit: int | None
    data_volume: DiskReading | None

class SchemaMigrationReading(BaseModel):
    state: Literal["ok", "failed", "not_applicable"]   # backend/app/stores/sql/engine.py:52-59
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
    top_bar: Literal["healthy", "degraded", "in_memory", "unreachable"]   # HEALTH-D33
    reachable: bool | None
    latency_ms: float | None     # the last probe
    latency_p95_ms_5m: float | None
    slow_probes: int             # probes at or over 1,000 ms among the last 10
    probes: int                  # probes recorded among the last 10
    last_probe_at: str | None
    last_ok_at: str | None
    schema_migration: SchemaMigrationReading
    sizes: StoreSizes | None

class ReadClassCounts(BaseModel):
    granted: int
    waited: int
    refused: int

class SourceRow(BaseModel):
    source_id: str
    name: str
    source_type: str
    kind: Literal["pull", "push", "unknown"]
    enabled: bool
    state: Literal[
        "collecting", "waiting", "failing", "silent", "off", "paused",
        "receiving", "not_started", "retrying", "stopped",
    ]
    reason: str | None           # status_reason (a code-built sentence), else None
    poll_error_kind: str | None  # closed vocabulary of source_insights
    last_poll_at: str | None
    last_event_at: str | None
    lag_seconds: int | None      # now minus the newest event seen
    events_per_min: float
    receiver_restarts: int | None
    reads_granted_1h: int | None # from LOGS' read_limiter (HEALTH-D32); None when not metered
    reads_waited_1h: int | None
    reads_refused_1h: int | None
    reads_by_class: dict[str, ReadClassCounts] | None   # keys: chat, investigation, review

class CollectionReading(BaseModel):
    running: bool
    paused_reason: Literal[
        "kill_switch", "setup_incomplete", "demo", "polling_off", "background_off",
    ] | None
    pull_sources: int            # enabled pull sources
    interval_seconds: int
    last_pass_at: str | None     # newest last tick across pull pollers

class SourcesBlock(BaseModel):
    scope: HealthScope = "shared"
    total: int
    enabled: int
    failing: int
    silent: int
    retrying: int
    reads_refused_sources_1h: int | None   # sources with a refused read; None when not metered
    events_per_min: float
    events_24h: int
    worst_last_event_seconds: int | None
    collection: CollectionReading
    rows: list[SourceRow] | None # None without sources:read; at most 50, failing first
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

class SpendFigures(BaseModel):   # needs models:read and cost:view
    today_usd: float | None
    daily_fraction: float | None
    daily_band: Literal["ok", "warn", "over"] | None
    month_usd: float | None
    chat_today_usd: float | None # excluded_today

class BudgetReading(BaseModel):  # needs models:read
    scope: HealthScope = "shared"
    budget_enabled: bool
    on_exceed: str
    daily_cap_usd: float | None
    monthly_cap_usd: float | None
    events_share: float | None
    events_share_reached: bool
    events_share_reached_at: str | None
    spend: SpendFigures | None   # None without cost:view

class AiBlock(BaseModel):
    runtime_ready: bool
    runtime_provider: str | None # None without models:read
    providers: list[ProviderRow] | None
    breaker_enforcing: bool
    breaker_open_keys: int
    calls: CallStats
    budget: BudgetReading | None # None without models:read

WorkerCadence = Literal[
    "nightly", "daily", "weekly", "hourly", "on_ingest", "continuous", "manual", "other",
]
WorkerPausedReason = Literal["demo", "setup", "kill_switch", "owner_lost", "manual"]

class WorkerRow(BaseModel):
    id: str                      # scheduler id, or one of the built-in loop ids (6.5.5)
    state: Literal["running", "paused", "off", "failing", "stopped", "not_started"]
    paused_reason: WorkerPausedReason | None
    cadence: WorkerCadence
    local_time: str | None       # "06:00" when the worker gives one (HEALTH-D25)
    zone: str | None             # an IANA zone name when the worker gives one; page only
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
    by_kind: list[JobKindCount]  # at most 8, active first; counts only, no actor or job id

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
    refused_global_15m: int      # ChatTurnBusy("global")
    refused_person_15m: int      # ChatTurnBusy("user")

NotificationType = Literal[
    "email", "resend", "webhook", "slack", "teams", "pagerduty", "telegram", "other",
]

class NotificationTypeCounts(BaseModel):
    type: NotificationType
    sent: int
    failed: int

class NotificationsReading(BaseModel):
    scope: HealthScope = "process"
    channels_enabled: int        # enabled channels in Preferences (in-app excluded)
    window_minutes: int          # 60, or fewer when the process is younger
    sent: int                    # attempted channel sends (rate-limited skips and tests excluded)
    failed: int
    by_type: list[NotificationTypeCounts]

class BackgroundBlock(BaseModel):
    workers: list[WorkerRow] | None   # None without automation:read
    jobs: JobsReading
    investigations: InvestigationsReading | None  # None without cases:read
    chat: ChatReading
    notifications: NotificationsReading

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
    family: Literal["enrichment", "notifications", "other"]   # HEALTH-D30
    reads: int
    hits: int

class CacheReading(BaseModel):
    scope: HealthScope = "process"
    backend: Literal["redis", "memory"]
    configured: bool             # a Redis URL is set
    connected: bool              # connected at start (Cache._redis is not None)
    reachable: bool | None       # the last ping; None when not configured or never connected
    ping_ms: float | None
    reads_15m: int
    hits_15m: int
    errors_15m: int
    hit_rate: float | None
    memory_entries: int
    memory_cap: int
    families: list[CacheFamily]  # at most 3

class EnrichmentReading(BaseModel):
    enabled: bool
    providers_on: int
    providers_need_key: int      # on, keyed, key not present
    keyless_on: int

class CachesBlock(BaseModel):
    cache: CacheReading
    enrichment: EnrichmentReading

class AuditBlock(BaseModel):     # needs audit:view; counts the real writer only (HEALTH-D12)
    scope: HealthScope = "process"
    writes_15m: int
    failed_15m: int
    writes_1h: int
    failed_1h: int
    last_write_at: str | None
    last_failure_at: str | None
    failing_since: str | None    # the first failure after the last saved row
    failed_since_start: int
    view_rows_dropped: int       # every ViewRecorder's dropped count (4.10 item 10)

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
enums, numbers, versions and timestamps, each string field with a declared pattern.

#### 4.2.1 Console types

New `webui/src/lib/types-health.ts` mirrors every model above field for field (TypeScript
unions for the literals, `number | null` for optional numbers). It is imported only by the lazy
Health chunk. `webui/src/lib/types.ts` is not edited. A type-only pin file,
`webui/src/lib/types-health.pins.ts`, pins every mirror, the `HealthCheckId` union included, to
the generated OpenAPI contract (`api-types.gen.ts`) in the pattern of
`webui/src/lib/types-logs.pins.ts:1-30`, so `tsc --noEmit` fails when a backend model changes
without its mirror; the Vitest `webui/src/lib/__tests__/types-health.samples.test.ts` parses
the part 1 sample JSON (section 8) through the view model and fails on a missing or extra key.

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
- Per-viewer filtering after the shared snapshot (section 5.5): blocks and fields withheld per
  section 4.4 and named in `restricted`; checks withheld per section 4.8.2 (HEALTH-D9).
- Errors: `401` (not signed in), `403` (no `settings:read`; the standard
  `require_permission` body), `403 password_change_required`, `422` (bad `history`),
  `503 {"detail": {"code": "health_unavailable"}}` only if the assembler itself raises (a
  defect; logged with the exception class, never its text). A dependency that fails is never
  an error: it is an unknown.

**`GET /api/health/runtime/support`**

- Permission: `settings:read`. Same filtering rules: a block, check or field the viewer cannot
  read is absent from the summary too.
- Side effect: one `health.support_copied` audit row per viewer per 10 minutes, recorded before
  the answer, best effort (HEALTH-D10, section 4.5).
- Response `200`: `HealthSupportSummary` (section 5.7). Header `Cache-Control: no-store`.
- Errors: as above, without `422`.

Both routes are `async`, never await a network call outside the 2 to 3 second bounded reads of
section 5.5, and are not rate limited beyond the existing middleware (the page polls once per
15 s).

### 4.4 Permissions

| Block or field | Grant beyond `settings:read` | Built-in roles that see it |
|---|---|---|
| The page, `summary` (verdict, section states, check severities and their visible titles), `application` (without versions), `store`, `sources` counts and collection, `ai` readiness, breaker and calls, `background.jobs`, `background.chat`, `background.notifications`, `realtime`, `caches` | none | all six |
| `application.python_version`, `python_implementation`, `libraries` | `settings:manage` | super admin, SOC manager |
| `sources.rows` (names, reasons, read limiter counts) | `sources:read` | all six |
| `ai.runtime_provider`, `ai.providers` | `models:read` | all six (settings-like read) |
| `ai.budget` (caps, events share) | `models:read` | all six |
| `ai.budget.spend` (dollars, fractions, band) | `models:read` and `cost:view` | all six |
| `background.investigations` | `cases:read` | all six |
| `background.workers` (with redacted errors) | `automation:read` | all six (settings-like read) |
| `audit` | `audit:view` | super admin, SOC manager, auditor |

A custom role sees exactly what its grants allow. With authentication off, or with
role-based access off, every caller holds every grant (`backend/app/rbac/policy.py:13-15`).
Never shown to anyone: host names, URLs, IP addresses, bound receiver addresses, environment
values, secret values or names, user names, case ids, raw provider responses, raw log values,
exception text other than a worker's redacted error.

### 4.5 Audit

One new action, `health.support_copied`: category `access`, label "Health diagnostics copied",
actor the viewer (`actor_type` `human`), surface `health`, `action_type` `AUDIT_VIEW` (the view
rows' type), `tool_input` `{"view": "health_support"}`, summary "Copied the Health
diagnostics summary." It is added to the `actions` list of
`backend/app/audit/event_categories.json` and its mirror
`webui/src/soc/components/audit/events.ts` (after `logs.event_viewed`, append only beside LOGS'
and HUNT's own actions). It is written by a `ViewRecorder` instance in `routes_health.py`
(`window=600`), to `state.control_audit`. Reading `GET /api/health/runtime` writes nothing. The
real audit writer gains counters only (section 4.10 item 4).

### 4.6 Storage

None. No KV namespace, index, table, mapping or file. Everything new is process memory: the
sampler rings, the counters, the "since" map and the response cache. A tiered reset does not
need to clear anything; the factory reset leaves the process counters as they are (they hold no
tenant data), and the in-memory rings restart with the process. The one persistent effect is
the audit row of section 4.5.

### 4.7 SSE topics

None (HEALTH-D8). `_REALTIME_TOPICS` (`backend/app/api/routes.py:451-453`) is not edited.

### 4.8 The check catalogue

`backend/app/engine/health_assess.py` holds `HEALTH_CHECK_IDS` (the ordered tuple of 4.8.2),
`CHECK_ARGS` (the argument names and types per id), `CHECK_GRANTS`, the thresholds of 4.8.1, the
dwell rules of 4.8.3, the precedence of 4.8.4 and `HEALTH_LINKS`. Server titles and details are
built in code from numbers and closed vocabularies; the Console builds its own from `args`
(HEALTH-D26).

#### 4.8.1 Thresholds and links

| Constant | Value |
|---|---|
| `LOOP_DEGRADED_MS` / `LOOP_UNHEALTHY_MS` | 250 / 2,000 (the 60 s p99, rule in 4.8.3) |
| `MEMORY_DEGRADED_FRACTION` / `MEMORY_UNHEALTHY_FRACTION` | 0.80 / 0.90 of a known limit; each clears 0.02 below |
| `DISK_DEGRADED` | free under 10% **and** under 5 GiB |
| `DISK_UNHEALTHY` | free under 2%, **or** free under 512 MiB **and** under 20% |
| `FILES_DEGRADED_FRACTION` | 0.80 of the soft limit; clears at 0.78 |
| `STORE_SLOW_MS` / `STORE_SLOW_MIN` | 1,000 / 3 slow probes among the last 10, with at least 5 recorded |
| `MODEL_ERRORS_MIN_CALLS` / `MODEL_ERRORS_RATE` | 5 calls / 0.5, over 15 minutes |
| `API_ERRORS_MIN_REQUESTS` / `API_ERRORS_RATE` | 20 requests / 0.05 server errors, over 15 minutes |
| `NOTIFY_FAILING_MIN_SENDS` / `NOTIFY_FAILING_RATE` | 2 sends / 0.5 failed, over 60 minutes |
| `AUDIT_FAILING_MIN` | 3 failed writes in 15 minutes and the newest write failed |
| `CACHE_ERRORS_MIN` | 3 cache errors in 15 minutes and the last ping failed |
| `RECEIVER_RETRY_SECONDS` | 60 (in `retrying` at least this long) |
| `QUEUE_WAIT_NOTE_SECONDS` | 600 |

Links (`HEALTH_LINKS`): `#/settings?s=health&a=health-<section>` for each of the eight
sections, `#/sources`, `#/batchjobs`, `#/audit`, `#/effectiveness`, `#/case_manager`,
`#/tuning`, `#/baseline`, `#/campaigns`, `#/models`, `#/cost`, `#/settings?s=keys`,
`#/settings?s=advanced`, `#/settings?s=general`, `#/settings?s=storage`,
`#/settings?s=notifications`. The Console renders a link only when the viewer may open its
target (the rail's and the registry's permission checks), else the anchor of the Health group.

#### 4.8.2 The checks

Columns: **Grant** is the grant beyond `settings:read` (none: every reader; "(args)": the title
and the count stay, the named arguments are withheld); **Since** is the `since_basis` and where
the time comes from (HEALTH-D23); **Args** are the arguments the Console words the sentence
from. The title and detail given here are the server's sentences (times written "{time} UTC");
the Console's are the same words with times in the viewer's zone. Pluralised titles use the
singular for 1.

| # | id | Severity | Section | Holds when (dwell in 4.8.3) | Grant | Since | Args | Title | Detail | Link |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `store_unreachable` | unhealthy | store | the last two read probes failed or timed out (no sampler: the route's own probe failed) | none | data: the first failed probe after `last_ok_at`; observed when it has not answered since start | `last_ok_at` | The state store is not answering | Cases, audit rows and settings cannot be saved until it answers. It last answered at {time}. (or: It has not answered since this server started.) | store anchor |
| 2 | `schema_migration_failed` | unhealthy | store | migration `state == "failed"` | none | data: process start (the upgrade runs at start) | none | The database upgrade did not finish | Approvals and supervised updates cannot record their audit rows. Run the statements shown under State store, then restart the backend. | store anchor |
| 3 | `audit_failing` | unhealthy | audit | at least 3 failed writes in 15 minutes and the newest write failed (the real writer only) | `audit:view` | data: `failing_since` | `failed`, `last_write_at` | Audit rows are not being saved | {failed} audit writes failed in the last 15 minutes and none has been saved since {time}. Check the state store. | audit anchor |
| 4 | `collection_stopped` | unhealthy | sources | background started, real stack, setup complete, polling on, kill switch off, Demo off, at least one enabled pull source, and the poller manager's loop task not running in two readings 10 s apart | none | observed | none | Log collection has stopped | Polling is on, but the collection loop is not running. Restart the backend. | `#/sources` |
| 5 | `memory_critical` | unhealthy | application | `used_fraction >= 0.90` | none | observed | `rss_bytes`, `limit_bytes` | Memory is nearly used up | This server uses {rss} of its {limit} limit. Restart the backend or raise its memory limit. | application anchor |
| 6 | `disk_critical` | unhealthy | application | free under 2%, or under 512 MiB and under 20% | none | observed | `free_bytes`, `total_bytes` | The data volume is nearly full | {free} free of {total}. Exports stop, and a SQLite store stops saving, when it is full. Free space on the data volume or move job artifacts. | application anchor |
| 7 | `loop_stalled` | unhealthy | application | the 60 s p99 at or over 2,000 ms now and 60 s ago | none | observed | `p99_ms` | The server is stalling | The event loop ran up to {p99} late, in two separate minutes. Chat answers, live updates and receivers stall with it. Restart the backend if it lasts. | application anchor |
| 8 | `store_in_memory` | degraded (note while Demo mode is on) | store | `persistent == False` | none | data: process start | none | State is kept in memory | Cases, audit rows and settings are lost when the backend restarts. Set the state backend to PostgreSQL or Elasticsearch. | store anchor |
| 9 | `store_slow` | degraded | store | at least 3 of the last 10 probes at or over 1,000 ms, with at least 5 recorded | none | observed | `slow`, `probes`, `slowest_ms` | The state store is slow | {slow} of its last {probes} answers took over 1 s; the slowest took {slowest}. | store anchor |
| 10 | `ai_not_ready` | degraded | ai | setup complete, Demo off, `ai_runtime_status` not ready | `models:read` (args) | observed | `provider` | Investigations cannot call a model | There is no usable key for {provider}. Cases go to a person until one is added. | `#/settings?s=keys` |
| 11 | `provider_unauthenticated` | degraded | ai | a provider row in state `unauthenticated` | `models:read` (args) | observed | `provider`, `channel`, `failures` | A model provider is rejecting its key | {provider} refused the last {failures} calls as unauthenticated. No case closes on a failed call. | `#/models` |
| 12 | `provider_quota` | degraded | ai | state `quota_exhausted` | `models:read` (args) | observed | `provider`, `channel`, `failures` | A model provider's quota is used up | {provider} refused the last {failures} calls for quota or rate limits. | `#/models` |
| 13 | `provider_unavailable` | degraded | ai | state `unavailable` or `unsupported` | `models:read` (args) | observed | `provider`, `channel`, `failures` | A model provider is not answering | {provider} failed the last {failures} calls. | `#/models` |
| 14 | `model_errors_high` | degraded | ai | 15 minute calls at least 5 and error share at least 0.5 | none | observed | `errors`, `calls` | Most model calls are failing | {errors} of {calls} model calls failed in the last 15 minutes. | ai anchor |
| 15 | `knowledge_empty` | degraded | ai | `rag_corpus_empty` in `_degraded_reasons` | none | observed | none | The knowledge corpus is empty | Investigations run without runbook, ATT&CK or precedent context, and automatic closes cannot happen. | `#/effectiveness` |
| 16 | `knowledge_refused` | degraded | ai | `rag_projection_refused` | none | observed | none | A knowledge rebuild was refused | The last rebuild would have emptied the corpus, so the existing corpus was kept. | `#/effectiveness` |
| 17 | `sources_failing` | degraded | sources | one or more enabled pull sources whose last two polls failed | `sources:read` (args: `reason`) | data: the earliest first failed poll of the current runs | `count`, `reason` | 1 source is failing to collect / {count} sources are failing to collect | The first reason: {reason}. | `#/sources` |
| 18 | `sources_silent` | degraded | sources | one or more enabled sources marked silent | none | data: the earliest last event plus its silence threshold | `count` | 1 source has gone quiet / {count} sources have gone quiet | No events have arrived for longer than usual. | `#/sources` |
| 19 | `receivers_retrying` | degraded | sources | one or more enabled push receivers in `retrying` for at least 60 s | none | data: the earliest receiver `since` | `count` | 1 receiver is restarting / {count} receivers are restarting | It stopped with an error and is trying again. | `#/sources` |
| 20 | `worker_failing` | degraded | background | a worker whose last attempt is newer than its last success and has an error (one check per worker, key `worker_failing:<worker id>`) | `automation:read` | data: the first failed attempt after the last success | `worker`, `last_attempt_at`, `last_success_at` | {Worker label} is failing | Its last pass failed at {time}. Its last success was {time}. (or: It has not succeeded since this server started.) | `#/tuning` (tuner), `#/baseline` (baselines), `#/campaigns` (campaigns), `#/batchjobs` (batch jobs), background anchor otherwise |
| 21 | `budget_reached` | degraded | ai | budget enabled, `on_exceed == "block"`, daily band `over` | `models:read` and `cost:view` | observed | `cap_usd` | Today's AI budget is spent | New investigations go to a person until the budget resets at 00:00 UTC. Chat is outside the budget. | `#/cost` |
| 22 | `cache_unreachable` | degraded | caches | a Redis URL is set and either the cache never connected since start, or 3 errors in 15 minutes and the last ping failed | none | data: process start (never connected); observed (errors) | `form` (`never_connected` or `errors`), `errors` | The cache server is not answering | never connected: Enrichment results and notification de-duplication use this server's memory until the backend restarts with the cache server reachable. errors: {errors} cache reads failed in the last 15 minutes; each fell back to this server's memory. | caches anchor |
| 23 | `memory_high` | degraded | application | `used_fraction >= 0.80` (and not critical) | none | observed | `rss_bytes`, `limit_bytes` | Memory is running high | This server uses {rss} of its {limit} limit. | application anchor |
| 24 | `disk_low` | degraded | application | free under 10% and under 5 GiB (and not critical) | none | observed | `free_bytes`, `total_bytes` | The data volume is running low | {free} free of {total}. | application anchor |
| 25 | `loop_lagging` | degraded | application | the 60 s p99 at or over 250 ms now and 60 s ago (and not stalled) | none | observed | `p99_ms` | The server is slow to respond | The event loop ran up to {p99} late, in two separate minutes. | application anchor |
| 26 | `files_high` | degraded | application | open files at or over 80% of the soft limit | none | observed | `open`, `limit` | Open files are near the limit | {open} of {limit} file handles are open. | application anchor |
| 27 | `jobs_unreadable` | degraded | background | the jobs registry read failed or timed out twice in a row | none | observed | none | Background jobs cannot be read | The jobs registry did not answer, so queued jobs may not start. | `#/batchjobs` |
| 28 | `live_updates_full` | degraded | realtime | subscribers evicted at the cap in the last 15 minutes | none | observed | `evicted`, `max` | Live updates are at capacity | {evicted} browsers were disconnected in the last 15 minutes because {max} were already connected. | realtime anchor |
| 29 | `api_errors_high` | degraded | application | at least 20 requests and 5% or more server errors over 15 minutes | none | observed | `server_errors`, `requests` | The API is returning server errors | {server_errors} of {requests} requests failed with a server error in the last 15 minutes. | application anchor |
| 30 | `notifications_failing` | degraded | background | at least 2 channel sends and half or more failed in the last hour | none | observed | `failed`, `sent` | Notifications are failing | {failed} of {sent} notifications failed in the last hour. Check the channels in Alerting and notifications. | `#/settings?s=notifications` |
| 31 | `demo_on` | note | application | Demo mode is on | none | observed | none | Demo mode is on | Sources, model calls and investigations shown here are the Demo's. | none |
| 32 | `kill_switch_on` | note | ai | `caps.kill_switch` | none | observed | none | The kill switch is on | Automated investigation is stopped. Manual investigation still works. | `#/settings?s=advanced` |
| 33 | `polling_off` | note | sources | `polling_enabled` false | none | observed | none | Polling is off | Pull sources are not collected. Push receivers still receive. | `#/settings?s=general` |
| 34 | `setup_incomplete` | note | application | `setup_complete` false | none | observed | none | Setup is not finished | Collection and scheduled work start once setup is finished. | none |
| 35 | `background_off` | note | application | the process started without background work (HEALTH-D31) | none | data: process start | none | Background work is off in this process | Collection, receivers, scheduled work and trends do not run in this process. | none |
| 36 | `cache_memory_only` | note | caches | no Redis URL | none | data: process start | none | No cache server is configured | This server keeps its cache in memory, and a restart empties it. | caches anchor |
| 37 | `budget_warning` | note | ai | daily band `warn` | `models:read` and `cost:view` | observed | `fraction` | AI spend has passed {fraction} of today's budget | Investigations continue until the budget is spent. | `#/cost` |
| 38 | `events_share_reached` | note | ai | events share reached today | `models:read` | data: `events_share_reached_at` | none | Event investigations reached their share of the budget | Event clusters wait in Active until tomorrow; alerts are still investigated. | `#/cost` |
| 39 | `chat_busy` | note | background | turns running equal the global limit now, or global refusals in the last 15 minutes | none | observed | `refused`, `limit` | Chat is at capacity / {refused} chat questions were turned away | New questions wait until an answer finishes. / The limit of {limit} answers at once was reached in the last 15 minutes. | background anchor |
| 40 | `live_updates_dropped` | note | realtime | frames dropped for slow browsers in the last 15 minutes | none | observed | `dropped` | Some live updates were dropped | {dropped} updates were dropped for slow browsers in the last 15 minutes; those browsers reloaded their data. | realtime anchor |
| 41 | `investigations_waiting` | note | background | the oldest queued run has waited 10 minutes or more | `cases:read` | observed | `wait_seconds`, `in_use`, `cap` | Investigations are waiting for a slot | The oldest has waited {duration}. {in_use} of {cap} slots are in use. | `#/case_manager` |
| 42 | `jobs_failed` | note | background | failed jobs finished in the last 24 hours | none | observed | `count` | 1 background job failed in the last 24 hours / {count} background jobs failed in the last 24 hours | Open Jobs for the reasons. | `#/batchjobs` |
| 43 | `build_unstamped` | note | application | `provenance_complete` false | none | data: process start | none | This build is not fully stamped | Its commit or build time is unknown, so supervised updates refuse it. | none |
| 44 | `breaker_open` | note | ai | one or more breaker keys open | none | observed | `count` | The circuit breaker is open for {count} model keys | It is advisory unless enforcement is on; enforced, calls on those keys go to a person. | `#/models` |
| 45 | `source_reads_refused` | note | sources | one or more sources refused a read in the last hour (LOGS' `read_limiter`, HEALTH-D32) | none | observed | `count` | Reads from 1 source were turned away in the last hour / Reads from {count} sources were turned away in the last hour | The source was busy with other reads; chat, investigations and the daily review each keep a share. | `#/sources` |

Neutral titles for a problem whose grant the viewer lacks (HEALTH-D9): `audit_failing` "Audit
writes need attention"; `worker_failing` "A background worker needs attention";
`budget_reached` "The AI budget needs attention". Checks with "(args)" keep their title (it
holds a count or no name) and lose the named arguments; their detail becomes "Open {page} for
the detail." when the viewer may open the link target, else nothing. Notes whose grant the
viewer lacks (`budget_warning`, `events_share_reached`, `investigations_waiting`) are left out
of that viewer's list.

#### 4.8.3 Dwell

The input cadence is the sampler's (section 5.1); with no sampler, the route evaluates once per
read and a check that needs two readings holds only once two route reads 10 s or more apart
agree.

| Checks | Input, cadence | Holds when | Shortest onset to hold | Clears |
|---|---|---|---|---|
| `store_unreachable` | read probe, 30 s | two consecutive probes failed | 30 s (worst 60 s) | at the first good probe |
| `store_slow` | read probe, 30 s | 3 of the last 10 probes at or over 1,000 ms, at least 5 recorded | 60 s (three slow probes) | when fewer than 3 of the last 10 are slow (up to 5 min) |
| `loop_lagging`, `loop_stalled` | lag monitor 60 s p99, read every 10 s | the reading now and the reading 60 s earlier (two disjoint windows) both at or over the threshold | 60 s | at the first reading under the threshold |
| `memory_high`, `memory_critical`, `files_high` | process files, 10 s | one reading at or over (a full memory is not a burst) | 10 s | at the first reading 0.02 under the threshold |
| `disk_low`, `disk_critical` | disk usage, 60 s | one reading | 60 s | at the first reading with free space back over the threshold |
| `audit_failing` | real writer counter, every write | 3 failures in 15 min and the newest write failed | the third failure | at the first saved row |
| `collection_stopped` | poller task, 10 s | two readings 10 s apart | 10 s | at the first reading with the task alive |
| `sources_failing` | poller last tick, 10 s | the source's last two distinct polls failed | one poll interval (30 s by default) | at the source's first good poll |
| `sources_silent` | silence clock, 10 s | the source's own silence threshold passed | that threshold | at the next event |
| `receivers_retrying` | receiver status, 10 s | in `retrying` at least 60 s | 60 s | when the receiver leaves `retrying` |
| `provider_*` | provider tracker, 10 s | the tracker's own rule: 3 consecutive failures, stale after 1 h | the third failure | at the first success, or 1 h after the last failure |
| `model_errors_high` | gateway counters, 10 s | 15 min window: at least 5 calls, at least half failed | the fifth call | when the window falls under |
| `api_errors_high` | request counters, 10 s | 15 min window: at least 20 requests, at least 5% server errors | the twentieth request | when the window falls under |
| `notifications_failing` | send counters, 10 s | 60 min window: at least 2 sends, at least half failed | the second failed send | when the window falls under |
| `cache_unreachable` | cache status 10 s, ping 60 s | never connected; or 3 errors in 15 min and the last ping failed | at start; or the third error after a failed ping | errors form: at the first good ping |
| `worker_failing` | scheduler rows, 60 s | the last attempt failed | one failed pass (passes are hours apart) | at the next success |
| `jobs_unreadable` | jobs registry read, 60 s | two consecutive reads failed | 60 s | at the first good read |
| `budget_reached`, `budget_warning` | budget status, 60 s | the band | 60 s | at the band change |
| `live_updates_full`, `live_updates_dropped`, `chat_busy` | counters, 10 s | any in the 15 min window | 10 s | 15 min after the last one |
| `knowledge_*`, notes from settings | in-memory flags, 10 s | the flag | 10 s | at the flag change |

Tests run each rule with an injected clock (A8): one slow store probe never holds `store_slow`;
one stall that lifts the 60 s p99 for six readings never holds `loop_lagging`.

#### 4.8.4 Precedence inside a family

- `memory_critical` replaces `memory_high`; `disk_critical` replaces `disk_low`;
  `loop_stalled` replaces `loop_lagging`.
- Any `provider_*` check suppresses `model_errors_high` (the failures are the provider's).
- `ai_not_ready` suppresses `provider_unauthenticated` for the same provider.
- `store_unreachable` suppresses `store_slow` and `api_errors_high` (the server errors are the
  store's).
- `background_off` suppresses `collection_stopped`, and its workers read "Not started".
- `budget_reached` and `budget_warning` are exclusive by band.

A suppressed check is not listed and keeps no "since" time.

#### 4.8.5 Section states

`summary.sections` holds one state per section: `failed` when an unhealthy check of the section
holds; else `attention` when a degraded one holds; else `not_measured` when an unknown of the
section has `blocks_checks` true (a check of the section could not be evaluated: the store
probe has not answered, the source read failed); else `ok`. Notes never change it. `hidden`
when the viewer may not read the section's block (today only `audit` without `audit:view`); a
hidden section's problems still count in the verdict and still show, with their neutral titles.

### 4.9 Demo behaviour

While Demo mode is on (`state.demo_active`):

| Block | Source in Demo mode |
|---|---|
| `application` (API included), `store`, `realtime`, `caches`, `audit`, `background.notifications` | The real server (these are the process the viewer is talking to). The audit block counts the real writer only, never the Demo's (HEALTH-D12). |
| `sources` | `state.demo_source_health_overlay()` enriched with `source_insights.enrich_demo_health_rows`, exactly what the Sources page reads. `collection.paused_reason = "demo"`; `collection_stopped` never holds. |
| `ai.calls` | Gateway counters tagged Demo only; the hour and day series are the Demo's. |
| `ai.budget` | `_budget_gate(state).status()`, what the Budget card shows. |
| `ai.runtime_ready` | `ai_runtime_status_for(state)`, which reads Demo as ready (the mock runtime). |
| `background.investigations` | `state.investigations` (the Demo registry); slots as `routes_investigations.py:63-67` count them in Demo. |
| `background.jobs`, `background.workers`, `background.chat` | The real registry, schedulers (paused, reason `demo`) and chat registry. |
| `summary` | The same `assess()`; adds `demo_on`; `store_in_memory` is a note. |

The response cache keys on `state.demo_run_id or "real"`, so a Demo snapshot is never served
after Demo mode ends. The Console shows one `DemoNotice` (section 6.8).

### 4.10 Instrumentation added to existing modules

Each hook is additive, synchronous, constant time, wrapped so an exception is swallowed and
logged at debug, and holds no lock across an await. `engine/runtime_health.py` imports only the
standard library at module level (anything from `app` is imported inside the functions that
need it), so every module below can import it without an import cycle; a test imports each of
them in a fresh interpreter to prove it.

1. **Gateway** `backend/app/llm/gateway.py`, inside `_record` immediately after the store write
   (`:1480-1483`, after `receipt.recorded = True`):
   `runtime_health.note_llm_call(role=role, outcome=outcome.value, latency_ms=latency_ms,
   demo=self._demo)` in `try`/`except Exception`. On the strict path a failed store write raises
   before the note; on the ordinary path `write()` swallows it and the call is still counted
   (HEALTH-D7). One import at module top: `from ..engine import runtime_health`. No other line
   changes.
2. **Event bus** `backend/app/realtime.py`: `EventBus.__init__` adds `self._counts =
   runtime_health.MinuteCounters(("published", "dropped", "evicted"))` (60 one-minute buckets);
   `_Subscriber.offer` (`:252-259`) returns `True` when it dropped the oldest frame (where it
   already bumps `_dropped`) and `False` otherwise; `publish` notes `published` once per event
   and `dropped` for each `True` from `offer` at `:409-410`; `_register` notes `evicted` for
   each subscriber it evicts at the cap (`:505-511`). New method `stats() -> dict` returning
   `{subscribers, max_subscribers, history_topics, heartbeat_seconds, published_15m,
   dropped_15m, evicted_15m}`. `clear()` resets the counters.
3. **Cache** `backend/app/cache.py`: counters for reads, hits and errors in 60 one-minute
   buckets per family, the family from `runtime_health.cache_family(key)` on the unqualified
   key, a closed map (`enrich:` to `enrichment`; `tlsoc:notif:dedup:` and `tlsoc:notif:rate:`
   to `notifications`; anything else `other`, HEALTH-D30), noted in `get()` (a hit is a
   non-`None` value, an error is the Redis exception path) and `set()` (errors only). New
   `status() -> dict`: `{backend: "redis" if self._redis else "memory", configured:
   bool(self._url), connected: self._redis is not None, memory_entries: len(self._mem),
   memory_cap: _MEM_MAX_ENTRIES}` plus the 15 minute counts. New `async ping(timeout: float =
   1.0) -> float | None` (milliseconds, `None` on failure or no Redis), used only by the
   sampler.
4. **The real audit writer**: `AuditLogger` (`backend/app/audit/audit_log.py:68-101`) and
   `SqlAuditRepository` (`backend/app/stores/sql/repositories.py:1480-1500`) gain a class
   attribute `health_counter = None`; `write_strict` calls `self.health_counter.note(ok=True)`
   after a successful append and `note(ok=False)` in an `except` that re-raises, only when the
   attribute is set. `AppState` sets it on the real writer where it is built
   (`backend/app/state.py:2225`, `:2238`): `self._real_audit.health_counter =
   runtime_health.AUDIT_COUNTER`. The Demo's, the trial shadow's and the replay's writers keep
   `None` and are never counted (HEALTH-D12). Every path (`write`, `record`, `record_strict`)
   ends in `write_strict`, so each row is counted once.
5. **Jobs store** `backend/app/stores/jobs.py`: new `async def status_counts(self, *, now_millis:
   int) -> dict` reading the registry once through `_load_strict` (`:486-489`) and folding status
   counts, the 24 hour terminal counts (by `finished_at`), the oldest queued age and per-kind
   counts. No write, no actor, no job id in the result. Part 1 times the decode on a registry at
   `MAX_JOBS` with large parameters; if its p95 exceeds 5 ms on the event loop, the fold runs in
   `asyncio.to_thread`. It is read through the existing `state.jobs`
   (`backend/app/state.py:645-647`); no new property.
6. **Chat turn registry** `backend/app/api/routes_chat.py:657-686`: `__init__` adds
   `self.refusals = runtime_health.MinuteCounters(("global", "user"))`; `acquire` notes the
   reason immediately before each `raise ChatTurnBusy(...)` (`:681`, `:683`). New read-only
   property `people` (the number of owners with a running turn). No behaviour change.
7. **AppState** `backend/app/state.py`: `runtime_health.mark_started()` once at the top of
   `startup()` (so uptime is right even when the sampler is not started); inside the
   `start_poller and not factory_recovery` branch, next to the lag monitor start
   (`:3812-3817`), `runtime_health.start_sampler(self)` (which records
   `background_started = True`); next to the stop (`:4858-4863`),
   `await runtime_health.stop_sampler(self)`; the audit counter of item 4 at `:2225` and `:2238`.
8. **Request id middleware** `backend/app/middleware/request_id.py:76-110`: `send_with_id`
   records the status of `http.response.start`; after `await self.app(...)` (in the existing
   `finally`) the middleware calls `runtime_health.note_request(status=..., seconds=...)` with
   the monotonic duration, and with `status=500` when the app raised before a response started.
   Excluded entirely: `/api/events` (the live updates stream) and every path under
   `/api/health`. Counted, but kept out of the latency histogram: `/api/chat/stream` and any
   response whose content type is `text/event-stream` or `application/x-ndjson`. Only the status
   class and the duration are kept: no path, method, user or id.
9. **Notification delivery** `backend/app/notifications/dispatch.py:600-618`: after the
   per-channel `try`/`except` in `dispatch()` has its final record, `runtime_health.
   note_notification(type=ch.type, ok=bool(rec.get("ok")))`. Rate-limited skips (the
   `continue` at `:603-606`) are not sends; the test send (`:716-719`) and the in-app fan-in are
   not counted. Types outside the closed set of 4.2 count as `other`. There is one dispatcher
   (`backend/app/state.py:1920`).
10. **View recorders** `backend/app/audit/views.py`: `ViewRecorder.__init__` adds the instance
    to a module-level `weakref.WeakSet`, and new `dropped_total() -> int` sums `dropped` over
    every live recorder. All five existing recorders (`views.RECORDER`, `views.TEAM_RECORDER`,
    `routes_log_event.RECORDER`, `routes_case_events.RECORDER`, `routes_logs_explore.RECORDER`)
    and HEALTH's own are subclasses or instances, so they are counted, and so is any recorder
    LOGS or HUNT adds.

### 4.11 When a dependency is unavailable

| Dependency | What Health shows | Verdict effect |
|---|---|---|
| State store does not answer the probe | `store.reachable = false`, last answered time | `store_unreachable` after two failures |
| Store sizes time out (3 s) or fail | `store.sizes = null`, unknown `store.sizes` "Did not answer within 3 seconds." | none |
| Jobs registry read fails | `jobs.readable = false`, zero counts | `jobs_unreadable` after two failures |
| Source rows fail to build | `sources` counts from the in-memory reads, unknown `sources.rows` | none |
| The in-memory source reads raise | counts zero, unknown `sources.read` (`blocks_checks`) | section reads Not measured |
| LOGS' `read_limiter` absent | the read columns read "Not metered", unknown `sources.read_limiter` only when LOGS is merged and the field is missing | none |
| Budget status fails | `budget = null` for every viewer, unknown `ai.budget` | none |
| AI readiness fails (custom models read) | `runtime_ready` from the fail-soft path (`{}` models) | as computed |
| Provider tracker missing | `providers = []`, unknown `ai.providers` | none |
| Redis configured, never connected | `cache.connected = false`, `reachable = null` | `cache_unreachable` (never connected) |
| `/proc` or cgroup files missing | the field `null`, unknown `process.<field>` with "Not available on this platform." | none |
| Loop lag monitor not running | `event_loop.available = false` with its reason | none |
| Process started without background work | `background_started = false`, history `null`, unknown `history` "Trends start when background work runs." | `background_off` note; no `collection_stopped` |
| Sampler not running for another reason | history `null` with unknown `history`; the route probes the store itself (cached 30 s) | as computed |
| The whole assembler raises | `503 health_unavailable` | n/a |

Every unknown reason is a sentence from a closed table in `health_assess.py`; no exception
text, DSN, URL or host name reaches a reason, a detail or an error body (A23b).

---

## 5. Behaviour in detail

### 5.1 The sampler

`backend/app/engine/runtime_health.py` owns one `HealthSampler` per process (a module
singleton, as `receiver_status` keeps module state, with `reset()` for tests).

- **Cadence:** a tick every 10 s (`SAMPLE_SECONDS`). Every third tick (30 s) it probes the store;
  every sixth tick (60 s) it pings Redis when a URL is set, reads the disk usage and the cgroup
  limits, reads `state.scheduler_health()`, and refreshes the jobs counts, the budget status and
  the AI readiness through the route's own caches (15 s, 60 s and 30 s), so it never reads more
  often than the page would. The loop sleeps on `asyncio.sleep`, measures its own tick duration
  and never runs two ticks at once.
- **Every tick reads, each in its own `try`, from memory only:** process memory and processor
  time; the loop lag snapshot; open files; the bus `stats()`; the investigation registry's
  active counts; the chat registry's counts; the gateway, request, notification, audit and cache
  counters; the provider snapshot and breaker; the poller's `last_tick_by_source()`
  (`backend/app/engine/poller_manager.py:360-373`), `state.silent_sources()`
  (`backend/app/state.py:2855-2893`) and the receiver states; whether the poller task is alive;
  `_degraded_reasons(state)`; the setup, polling, kill switch and Demo flags. It never calls
  `sources_health_rows` (which reads cursors), never schedules a key check, never writes.
- **Then it runs `assess()` over every section** with the newest value of every input (the
  60 s inputs from their last read), keeps the "since" map (section 5.6) and the dwell state
  of section 4.8.3: the last 7 loop p99 readings, the last 10 store probes, each source's
  failed-poll run (the `ts` of its first failed poll and the count of distinct failed polls
  since its last good one), each worker's first failed attempt after its last success, and two
  readings of the poller task and the jobs read.
- **Hour ring:** `deque(maxlen=360)` of fixed tuples, one per tick:
  `(at, rss_bytes, cpu_percent, loop_p99_ms, store_ms, api_requests, api_server_errors,
  llm_calls_real, llm_errors_real, llm_p95_ms_real, llm_calls_demo, llm_errors_demo,
  llm_p95_ms_demo, sse_subscribers, investigations_running, chat_turns)`. `store_ms` is the
  latest probe latency (repeated between probes, `None` before the first). The `api_*` and
  `llm_*` values are the counts finished in that 10 s interval and their p95.
- **Day ring:** every 30th tick folds the last 30 points into one 5 minute point in
  `deque(maxlen=288)`: `(at, rss_max, cpu_mean, loop_p99_max, store_ms_max, api_requests_sum,
  api_server_errors_sum, llm_calls_real_sum, llm_errors_real_sum, llm_calls_demo_sum,
  llm_errors_demo_sum)`.
- **Series ids in the response:** hour: `rss_bytes`, `cpu_percent`, `loop_p99_ms`, `store_ms`,
  `api_requests`, `api_server_errors`, `llm_calls`, `llm_errors`, `llm_p95_ms`,
  `sse_subscribers`, `investigations_running`, `chat_turns`; day: `rss_bytes`, `cpu_percent`,
  `loop_p99_ms`, `store_ms`, `api_requests`, `api_server_errors`, `llm_calls`, `llm_errors`.
  The `llm_*` series are the Demo's while Demo mode is on and the real stack's otherwise, never
  a mix (HEALTH-D12). A point not measured is `null`.
- **Processor percent:** `(delta(ru_utime + ru_stime) / delta(monotonic)) * 100` between ticks;
  `percent_1m` is the mean of the last 6 values, a percentage of one core;
  `capacity_fraction = percent_1m / 100 / cores` is the share of what the process may use.
- **Bounds:** with both rings full and every counter set the sampler holds under 256 KiB,
  measured with `tracemalloc` (the allocations of a fresh sampler filled to capacity), not
  `sys.getsizeof` (A17).
- **Never writes, never raises, never awaits anything unbounded.** The store probe and the
  Redis ping each sit in `asyncio.wait_for` (2 s and 1 s); the 60 s reads sit in the same
  bounds as the route's (section 5.5).

### 5.2 Counters

`MinuteCounters` is a ring of 60 one-minute buckets keyed by the minute number from
`time.monotonic()`; reading sums the buckets newer than the window. Memory is fixed whatever the
volume. A window is 15 or 60 minutes, or the minutes since the process started when fewer
(`window_minutes`).

- **Model calls**, per bucket and per Demo flag: calls, errors, capped, per-role calls and
  errors (at most 12 roles, then `other`), and a 20-bin latency histogram with upper bounds
  (ms) 50, 100, 200, 300, 500, 750, 1,000, 1,500, 2,000, 3,000, 5,000, 7,500, 10,000, 15,000,
  20,000, 30,000, 45,000, 60,000, 90,000, infinity.
- **Requests**, per bucket: requests, client errors, server errors, and a 14-bin latency
  histogram with upper bounds (ms) 10, 25, 50, 100, 200, 300, 500, 750, 1,000, 2,000, 3,000,
  5,000, 10,000, infinity.
- **Notifications**, per bucket and per channel type: sends and failures.
- **Audit** (the real writer): writes and failures per bucket, `last_write_at`,
  `last_failure_at`, `failing_since` (set at the first failure after a saved row, cleared by
  the next saved row) and `failed_since_start`.
- **Cache**, per bucket and family: reads, hits, errors.
- **Bus**: published, dropped, evicted. **Chat**: refusals by reason.

A percentile is the upper bound of the histogram bin that holds its rank (the last finite bound
for the infinity bin), so latencies are approximate and the Console says "about".

### 5.3 Process probes

`runtime_health.read_process()` returns the `ApplicationBlock` fields that are not build
identity, with injectable file readers for tests:

- **Resident memory:** `/proc/self/statm` field 2 times `os.sysconf("SC_PAGE_SIZE")`.
  **Peak:** `resource.getrusage(RUSAGE_SELF).ru_maxrss` (kibibytes on Linux, bytes on
  macOS; the code checks `sys.platform`).
- **The cgroup path:** parse `/proc/self/cgroup` once at start. cgroup v2: the line
  `0::<path>`; v1: the lines whose controller list holds `memory` and `cpu`. Each file below is
  read first under `/sys/fs/cgroup<path>` (v1: `/sys/fs/cgroup/<controller><path>`), then at
  the root of `/sys/fs/cgroup` (v1: `/sys/fs/cgroup/<controller>`), which is where a container
  with a private cgroup namespace sees its own.
- **Limit and usage:** v2 `memory.max` (the text `max` means none) and `memory.current`; v1
  `memory.limit_in_bytes` (a value at or over 2^60 means none) and `memory.usage_in_bytes`.
  Read once a minute (cached). `used_fraction` is resident memory over the limit; the cgroup's
  usage, which includes the file cache the kernel may reclaim, is shown as a second line.
- **Cores:** v2 `cpu.max` (`quota period`, or `max`); v1 `cpu.cfs_quota_us` over
  `cpu.cfs_period_us`; else `len(os.sched_getaffinity(0))`, else `os.cpu_count()`.
- **Open files:** `len(os.listdir("/proc/self/fd"))`; limit `resource.getrlimit(
  resource.RLIMIT_NOFILE)[0]`.
- **Data volume:** `shutil.disk_usage` of `Secrets.jobs_artifact_dir` resolved (or its nearest
  existing parent); for SQLite, the database file's directory when it is on another volume, the
  smaller free figure wins. The path itself is never returned.
- **Libraries:** `importlib.metadata.version` of the fixed list, read once at start.
- **Uptime:** from `mark_started()`; `started_at` is the wall clock at that moment.
- The host's load average is not read (HEALTH-D5).

### 5.4 State store probe and sizes

- **Probe (sampler, HEALTH-D19):** SQL: `async with engine.connect() as c: await
  c.exec_driver_sql("SELECT 1")`; Elasticsearch: `await state.es.ping_state()`. Latency is the
  monotonic time around it. The last 30 probes (15 minutes) are kept for the 5 minute p95, the
  slow-probe count over the last 10 and the consecutive-failure rule. With no sampler, the route
  probes once, cached 30 s.
- **Top bar status (HEALTH-D33):** `in_memory` when the store is the in-memory client;
  `unreachable` when the last probe failed; `degraded` when `_degraded_reasons(state)` is not
  empty; else `healthy`. The same order `healthView` applies to `/api/health`
  (`webui/src/soc/AppShell.tsx:440-505`), over this page's read probe.
- **Sizes (HEALTH-D20), cached 300 s, single flight, 3 s per read:**
  - Elasticsearch: `es.count(pattern, {"query": {"match_all": {}}})` on
    `CASES_READ_PATTERN`, `AUDIT_READ_PATTERN`, `USAGE_READ_PATTERN` and `CONFIG_INDEX` (KV
    documents); `knowledge_chunks` and `database_bytes` `None` with the reason "Elasticsearch
    sizes in bytes are not measured."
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
   `asyncio.wait_for` (2 s unless stated) and turned into an unknown on timeout or error, its
   reason from the closed table (never the exception text):
   - build identity (no I/O: `build_stamp`, `_release_channel` and
     `build_identity_advisories`, as `backend/app/api/routes.py:413-438` computes them) and
     `read_process()` (no I/O beyond local files);
   - the request counters, the notification counters and the channel count from Preferences;
   - the store block (probe results from the sampler; sizes from the 300 s cache, refreshed in
     the background when stale, never awaited past 3 s);
   - source rows: `sources_health_rows(...)` and `source_insights.enrich_health_rows(...)`
     (Demo: the overlay and `enrich_demo_health_rows`), cached 15 s, including LOGS'
     `read_limiter` when present; never `source_posture.schedule`; rows sorted failing, then
     retrying, then quiet, then the rest, and cut to 50 with `rows_total`;
   - `ai_runtime_status_for(state)` (cached 30 s), the provider snapshot, the breaker snapshot,
     the gateway counters, the budget gate status (cached 60 s, through `_budget_gate`,
     `backend/app/api/routes_models.py:1125`) and `_events_share_reached_at`
     (`routes_models.py:1074`, already cached 60 s; imported, not copied);
   - `state.scheduler_health()` mapped to `WorkerRow`s (section 6.5.5) plus the built-in loop
     states;
   - `state.jobs.status_counts(...)` (cached 15 s);
   - investigation registry counts, chat registry counts, `get_event_bus().stats()`,
     `state.cache.status()` and the latest ping, enrichment provider counts, the audit counters
     and `views.dropped_total()`;
   - `_degraded_reasons(state)` and `_schema_migration_block(state)`.
3. Run `assess(snapshot, demo_active=..., previous=sampler_state, now=...)`: the dwell state
   comes from the sampler (section 5.1) and the "since" map is the sampler's, so a route read
   never erases or resets a time the sampler holds.
4. Store the full snapshot (every block and every check with all its arguments, unfiltered)
   under the key.
5. Filter for the viewer: one `resolve_access(request)` and its `allows(resource, action)` per
   grant in 4.4 and 4.8.2; withheld blocks and fields become `None` (or `{}` for `libraries`),
   `restricted` lists them; withheld checks get their neutral title and no arguments; notes the
   viewer may not read are removed; `summary.sections` marks `audit` `hidden` without
   `audit:view`.
6. Attach `history` per the query (`None` for `none`), and return.

**Budgets:** warm `GET /api/health/runtime` at p95 under 50 ms of server time on the Demo;
worst case (a dependency timing out) under 3.5 s. Response under 40 KiB with `history=hour`,
under 64 KiB with `history=day`, also with 200 sources (50 rows returned) and the twelve
largest role combinations (A26).

### 5.6 Assessment

`health_assess.assess(snapshot: HealthSnapshot, *, demo_active: bool, previous:
AssessState, now: datetime) -> tuple[list[HealthCheck], list[HealthSectionState],
AssessState]` is pure: it reads only its arguments, returns the unfiltered checks, the section
states and the new state (the "since" map and the dwell state), and is table-driven over
section 4.8. `HealthSnapshot` is an internal dataclass holding the unfiltered blocks plus the
inputs the dwell rules need. Order: unhealthy, degraded, note; within a severity, catalogue
order; suppressed checks (4.8.4) removed.

**"Since" bookkeeping.** For a check with a `data` basis, `since` is computed from its record
every time (section 4.8.2) and is the same whichever process part evaluates it. For an
`observed` check, the map keeps the time it was first seen to hold in an unbroken run: a check
that holds keeps its previous time or gets `now`, and a check that does not hold is dropped.
An assessment evaluates only the sections whose inputs it holds (a block that timed out is
`None`); the entries of sections not evaluated are kept untouched. The sampler evaluates every
section on every tick, so with the sampler running, an `observed` time is at most 10 s late
(60 s for the checks read on the 60 s cadence) and never waits for a viewer. Without the
sampler, the route's reads keep the map.

The sentence:

| Verdict | Unknowns | Sentence |
|---|---|---|
| healthy | none | Every check passed. |
| healthy | k, none blocking a check | Every check passed. {k} could not be measured. |
| healthy | k, at least one blocking a check | Every check that could be run passed. {k} could not be measured. |
| degraded | k | {n} checks need attention. / 1 check needs attention. Then "{k} could not be measured." when k > 0. |
| unhealthy | k | {n} checks failed. {m} more need attention. (the second sentence only when m > 0; singular forms for 1). Then "{k} could not be measured." when k > 0. |

`k` counts every unknown, the same list the not-measured line names; "1 could not be measured"
for one.

Uptime is not in the sentence (it lives in the Application group, HEALTH-D28). The Console adds
the restart sentence of HEALTH-D13 after it when it applies.

### 5.7 The support summary

`health_assess.support_summary(snapshot, checks, viewer_allows) -> HealthSupportSummary`
builds:

```text
schema: 1
generated_at, instance, demo_active
product:   version, release_channel, commit_sha (first 12), build_time, provenance_complete
runtime:   python_version, python_implementation, libraries (settings:manage), platform,
           uptime_seconds, background_started, threads, asyncio_tasks, open_files,
           open_files_limit
verdict:   verdict, sections [{id, state}], checks [{id, severity, since, since_basis}],
           unknowns [{id}]
process:   rss_bytes, peak_rss_bytes, limit_bytes, limit_source, cgroup_usage_bytes,
           cpu percent_1m, cores, event_loop p99_ms worst_ms samples,
           data_volume free_fraction
api:       every ApiReading number
store:     backend, store_type, persistent, top_bar, reachable, latency_ms, latency_p95_ms_5m,
           slow_probes, probes, schema_migration state, sizes (counts and approximate only)
sources:   counts, collection running and paused_reason, interval_seconds,
           rows [{n, source_type, kind, enabled, state, poll_error_kind, lag_seconds,
           events_per_min, reads_granted_1h, reads_waited_1h, reads_refused_1h}]
           (rows only with sources:read; n is 1-based)
ai:        runtime_ready, providers [{provider, channel, state, consecutive_failures,
           last_failure_class}] (models:read), breaker_enforcing, breaker_open_keys,
           calls (all CallStats fields), budget {budget_enabled, on_exceed,
           events_share_reached} (models:read), spend {daily_band, daily_fraction}
           (models:read and cost:view; never dollar figures)
background: workers [{id, state, paused_reason, cadence, failing}] (automation:read), jobs
           counts, investigations counts (cases:read), chat counts, notifications counts by
           type
realtime:  every RealtimeBlock number
caches:    backend, configured, connected, reachable, hit_rate, families [{family, reads,
           hits}], enrichment counts
audit:     every AuditBlock number (audit:view)
redactions: the number of strings and keys the final walk replaced or dropped
```

**Patterns.** Every string field and dictionary key of `HealthSupportSummary` is declared as
`Annotated[str, SupportPattern(...)]` or a `Literal`. A unit test walks the model's fields
recursively at import and fails for any string field or `dict[str, ...]` key without one. The
patterns:

| Field | Pattern or set |
|---|---|
| ids and enums (`verdict`, section states, check ids, unknown ids, severities, `since_basis`, `limit_source`, `backend`, `top_bar`, source `kind` and `state`, `paused_reason`, provider `state`, `daily_band`, notification types, cache families, worker `state` and `cadence`) | their `Literal` sets |
| worker `id` | `^[a-z][a-z0-9_]{0,47}$` |
| `version`, library versions, `python_version` | `^\d+(\.\d+){0,3}([a-z0-9.+-]{0,16})?$` |
| `commit_sha` | `^([0-9a-f]{7,40}|unknown)$` |
| times (`generated_at`, `build_time`, `since`) | `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|\+00:00)$` |
| `instance` | `^[0-9a-f]{12}$` |
| `platform` | the closed set `Linux x86_64`, `Linux aarch64`, `Darwin arm64`, `Darwin x86_64`, `Windows AMD64`, else `other` |
| `python_implementation` | `CPython`, `PyPy`, else `other` |
| library names (dictionary keys) | the fixed list of 5.3 |
| `store_type` | `^[A-Za-z]{1,48}$` |
| `source_type` | the `SourceType` enum values |
| `poll_error_kind`, `last_failure_class` | the closed vocabularies of `source_insights` and the gateway |
| provider `provider` and `channel` | `^[a-z][a-z0-9_-]{0,31}$` and `completion`, `embedding` |
| job `kind` | the `JobKind` values |
| role names in `by_role` | `^[a-z][a-z0-9_]{0,31}$` |

The final walk checks every key and value against its declared pattern; a mismatched value
becomes `"redacted"`, an entry with a mismatched key is dropped, and each counts in
`redactions`. There is no global alphabet: a dotted host name fails every pattern above.

### 5.8 Restart, replicas and reset

- After a restart: rings, counters, "since" times and the instance id start fresh; the trends
  read "Collecting since {time}" until three points exist; durable figures (jobs, spend, source
  cursors, store sizes, worker success anchors) are right at once. The Console shows the
  restart sentence once (HEALTH-D13).
- Several processes: each answers with its own instance id; the Console shows the second
  process warning when ids alternate within 5 minutes and drops it 5 minutes after the last
  alternation.
- Tiered and factory reset: nothing of Health's is stored; the bus `clear()` resets its
  counters as it already clears subscribers.

### 5.9 Failure modes

| Failure | Behaviour |
|---|---|
| A sub-read raises or times out | Its block or field is `None`, an unknown names it with a code-built reason, the rest renders. |
| The sampler task dies | It is not restarted (no restart until the process restarts); the route reports the unknown `history` "Trends stopped at {time}." and the worker row `health_sampler` reads Stopped; checks fall back to the route's reads. |
| The gateway observer raises | Swallowed at debug level; the model call is unaffected; counts may be low and the Console's model call figures are labelled "This process". |
| The request or notification observer raises | Swallowed; the request or the send is unaffected. |
| Clock jumps | Minute buckets key on `monotonic`, so wall clock changes do not corrupt windows. |
| A huge burst of calls or requests | Fixed-size buckets and histograms; only counts grow. |
| Many viewers polling | One snapshot per 5 s per stack; each viewer pays only the filter. |

---

## 6. Console design

### 6.1 Placement and registration

- `webui/src/soc/pages/settings/settings-sections-meta.ts`: a new first entry in the
  `organization` block (before `appearance`, Branding, at `:500`):
  `{ id: 'health', group: 'organization', title: 'Health', blurb: 'Whether this deployment is
  healthy and the figures behind it.', help: 'A live reading of this deployment: a verdict with
  its reasons, a state for each part, and the server, store, sources, AI, background work, live
  updates, caches and audit trail behind it. Figures marked This process start again after a
  restart.', icon: Activity, perm: SETTINGS_READ, width: 'full', keywords: ['health',
  'status', 'uptime', 'memory', 'cpu', 'processor', 'diagnostics', 'metrics', 'performance',
  'event loop', 'requests', 'errors'] }` with `const SETTINGS_READ = Object.freeze({ resource:
  'settings', action: 'read' })` beside the existing frozen grants. `Activity` is added to the
  existing `lucide-react` import. No `SETTING_ANCHORS` entries; in-section anchors still work
  as DOM ids. The metadata module is lazy, so none of this reaches the entry (HEALTH-D17).
- `webui/src/soc/pages/settings/settings-sections.ts`: `health: () => h(HealthSettingsSection)`
  in `SECTION_COMPONENTS`, importing from `./health`.
- `webui/src/soc/pages/settings/health.tsx`: `HealthSettingsSection`, a
  `React.lazy(() => import('@/soc/health/HealthSection'))` inside `React.Suspense` with the
  loading state of 6.8, so the Settings chunk carries only the wrapper.
- `webui/src/soc/__tests__/console-map.contract.test.ts:287-297`: a one-entry map of question
  overrides, `{ health: 'What does Settings › Organization › Health show, and what does each
  check mean?' }`, used by `settingsTopics()` before its template (HEALTH-D34).

### 6.2 Layout

Full-width section (`width: 'full'`). The title row is the shell's own: the title, its help tip
and "Ask about this"; Health passes no `actions`. The section body starts with a toolbar row:
the Checked line on its start, and Hour or Day, Copy diagnostics and Refresh on its end, 12 px
above the status panel, with which it forms the first module. Then one column of modules spaced
by the section's own rhythm (`space-y-10`, from `SettingsSection`): the status panel, the
subsystem strip, then the eight groups. In the degraded mockup the page is about 5,500 px tall
at 1440 px; the strip and the "View" links are the way through it, and every group states its
own condition in its title row. The groups stay in one column below 75rem of section width (a
container query on the section body), which covers a 1440 px window, where the full-width
section is about 54.5rem; from 75rem they pair in two columns (Application with State store,
Sources with AI and models, Background work with Live updates, Caches with Audit trail). Long
groups are kept short: tables come first in their group, and the static facts of Application
(interpreter, libraries, threads) sit in a closed Details disclosure at its end. The mockup
(`mockup/01` to `mockup/04`) is the visual reference.

```text
Health (h2) (?)                                                             Ask about this
Checked 2026-12-16 10:42:05 UTC                  [Hour|Day]  [Copy diagnostics]  [Refresh]
Demo mode: ... (DemoNotice, only in Demo)
+-- Status (hidden h3) ----------------------------------------------------------------------+
| (!) Degraded                                                                              |
|     2 checks need attention. 1 could not be measured.                                     |
|  Needs attention  The state store is slow     3 of its last 10 answers took over ...      |
|                   Noticed 16 Dec 2026, 10:31 UTC                     View State store    |
|  Needs attention  1 source is failing to collect  The first reason: the key was ...       |
|                   Since 16 Dec 2026, 02:04 UTC                           Open Sources    |
|  Notes (2)   No cache server is configured ...    Demo mode is on ...                     |
|  Not measured: Store sizes (did not answer within 3 seconds).                             |
+------------------------------------------------------------------------------------------+
+-- Health by subsystem (KpiStrip, 8 tiles: 4 + 4 at 54rem, one row from 64rem) ------------+
| Application     | State store      | Sources          | AI and models                     |
| OK              | Needs attention  | Needs attention  | OK                                |
| Up 3 d 4 h      | p95 1.4 s        | 1 of 6 failing   | 128 calls, 2 failed               |
|-----------------+------------------+------------------+-----------------------------------|
| Background work | Live updates     | Caches           | Audit trail                       |
| OK              | OK               | OK               | OK                                |
| 4 workers running | 7 browsers     | Hit rate 82%     | 340 rows in 15 min                |
+------------------------------------------------------------------------------------------+
Application (h3) · This process                                                       OK
[ rows: Version, Uptime, Memory, Processor, Event loop delay, API, Open files, Data volume,
  Details (closed) ]
State store (h3) · Shared by every process                               Needs attention
[ rows: Top bar status, Backend, Status, Response time, Database upgrade, Size, Database size ]
Log sources and collection · Configuration shared; collection by this process   Needs attention
[ rows: Collection, Sources, Events, Reads; then the sources table ]
AI and models · Calls by this process, last hour; budget from the shared ledger         OK
Background work · Jobs shared; workers, investigations, chat and notifications by this process
Live updates · This process                                                             OK
Caches and enrichment · This process                                                    OK
Audit trail · Writes by this process                                                    OK
Hidden for your role: ...   (only when something is withheld)
```

### 6.3 The status panel

A `Panel` (`as="section"`, no `title` prop) named by a visually hidden `h3` "Status" through
`aria-labelledby`, because the verdict word is the visual heading:

- **Verdict line:** a 20px icon (`CheckCircle2`, `AlertTriangle`, `XCircle` from
  `lucide-react`, lazy chunk) in `text-success-text`, `text-warning-text` or
  `text-critical-text`, then the verdict word in `text-xl font-semibold text-foreground`
  ("Healthy", "Degraded", "Unhealthy"). The colour is never the only carrier: the word is.
- **Checked line** (in the toolbar row above the panel, its place fixed at every width):
  "Checked {time}" with `TimeText kind="event"` ("Checked 2026-12-16 10:42:05 UTC" in the
  viewer's zone, muted 13px, tabular). After a failed refresh with figures on screen it reads
  "Refresh failed · figures from {time}" with a warning `StatusDot` and a "Try again" text
  button (HEALTH-D8, section 6.8); during a planned update it reads "Reconnecting after a
  planned update". It replaces the text in place and never inserts a callout, so a refresh
  never moves the page.
- **Sentence line (14px, muted):** `summary.sentence`, then, when HEALTH-D13 applies, "This
  server restarted at {time}; figures marked This process start again."
- **Problems:** one row per unhealthy or degraded check, in order: a `StatusDot`
  (`critical` for unhealthy, `warning` for degraded, its text the severity word "Failed" or
  "Needs attention"), the title (14px medium), the detail (13px muted, up to two lines, wraps),
  the since line (12px muted: "Since {time}" for `data`, "Noticed {time}" for `observed`, with
  `TimeText kind="dayTime"`, viewer's zone) and, on the row end, a `PanelLink`: "View" with the
  visually hidden suffix of the group's title ("View State store") for an anchor, or the page
  name ("Open Sources") for a page. Titles and details are built by `copy.ts` from `id` and
  `args` (HEALTH-D26); a withheld check shows its neutral title. Rows are divided by hairlines.
- **Second process:** when HEALTH-D13 sees alternating ids, a first problem row with a
  `warning` dot: "More than one backend process is answering" / "Figures marked This process
  differ between them, and refreshes alternate between them. The supported runtime is one
  backend process." It does not change the verdict.
- **Notes:** after a 16px gap, the word "Notes" (13px semibold) with their count, and up to 4
  note rows (neutral dot, title, detail). More than 4: a button "Show {n} more notes" with
  `aria-expanded` and `aria-controls` naming the list it expands in place ("Show fewer notes"
  when open).
- **Not measured:** one 13px muted line: "Not measured: {label} ({reason}); {label} ({reason})."
  Labels map unknown ids to words in `copy.ts`; every id of `HealthUnknownId` has a label.

### 6.4 The subsystem strip

One `KpiStrip` (`label="Health by subsystem"`, `density="compact"`), always eight tiles in
section order, so its cell count never changes (ui-standard, "Operational metric and tuning
surfaces", `docs/development/ui-standard.md:2066-2075`): two columns below 768 px, four from
40rem, eight in one row from 64rem (`webui/src/soc/components/KpiTile.tsx:1643-1646`). Each tile
is a `KpiTile` with `label` the section's short name, `value` its state word, `context` one
line, `roll={false}` (words do not count up) and, unless hidden, `onClick` that scrolls to the
group and moves focus there (section 6.9). Only a Failed tile carries tone (`accent="critical"`,
the word in red); every other tile is ink. Tiles are never removed: a section that cannot be
read says "Not measured".

| Tile | State words | Context line, by state |
|---|---|---|
| Application | from `summary.sections` | ok: "Up 3 d 4 h"; a problem: its short figure ("Memory 91% of its limit", "Loop delay 2.4 s", "7% server errors", "Disk 1.2% free") |
| State store | as above | ok: "PostgreSQL, p95 4 ms"; problems: "Not answering since {time}", "3 of 10 answers slow", "Kept in memory"; not measured: "No answer yet" |
| Sources | as above | ok: "6 of 6 collecting" / "No sources yet" / "Demo, 4 sources"; problems: "1 of 6 failing", "2 quiet", "1 receiver restarting" |
| AI and models | as above | ok: "128 calls, 2 failed" / "No model calls this hour"; problems: "A key is rejected", "Most calls failing", "Budget spent" (the last only with the budget grants, else "Needs attention") |
| Background work | as above | ok: "4 workers running" / "Background work off"; problems: "{Worker} failing" (with `automation:read`; else "A worker needs attention"), "Notifications failing", "Jobs unreadable" |
| Live updates | as above | ok: "7 browsers connected" / "Off"; problem: "At capacity" |
| Caches | as above | ok: "Hit rate 82%" / "Memory only" / "No reads yet"; problem: "Not answering" |
| Audit trail | as above, or Hidden | ok: "340 rows in 15 min"; problem: "Writes failing"; hidden: "Not shown to your role" |

State words: `ok` OK, `attention` Needs attention, `failed` Failed, `not_measured` Not
measured, `hidden` Hidden (its context line says for whom). With several problems in a section
the context line names the first in catalogue order. A hidden tile is not a button.

### 6.5 Groups and rows

Each group is a `SettingsGroup` with `id="health-<section>"` (the anchor), its title (h3), a
caption naming the scope, the section's state word in the `action` slot (a `StatusDot`: OK
neutral, Needs attention warning, Failed critical, Not measured neutral), and `SettingRow`s of
`variant="status"` unless stated. A row's status is the value in `tabular-nums` and, where
listed, a trend (6.6) after it. Values that are not measured read "Not measured" with a
`HelpTip` holding the reason. Every time is a `TimeText` in the viewer's zone.

#### 6.5.1 Application (caption: "This process")

| Label | Help line | Value |
|---|---|---|
| Version | The release this server runs and the commit it was built from. | `v0.2.1 · Testing · abc123def456`, second line `Built 12 Dec 2026, 18:04 UTC` / `Not stamped` (warning dot); a `PanelLink` "Updates & releases" to `#/settings?s=release_updates` (only with `settings:manage`) |
| Uptime | How long this server process has run. | `3 d 4 h · since 14 Dec 2026, 09:12 UTC` |
| Memory | Resident memory of this process, against its container's limit. | `412 MB of 2.0 GB (21%)` + trend `rss_bytes`; second line `Container 520 MB, including the file cache` when readable; no limit: `412 MB · no limit set · peak 498 MB` |
| Processor | Processor time used by this process, as a share of the cores it may use. | `6% of 2 cores` + trend `cpu_percent` (drawn as a share of the cores) |
| Event loop delay | How late the server ran a 100 ms timer; chat, live updates and receivers wait on it. | `p99 5 ms · worst 265 ms` + trend `loop_p99_ms` |
| API | Requests this process answered in the last 15 minutes, without live updates and health reads. | `312 a minute · 0.4% server errors · about 120 ms p95` + trend `api_requests` (bars, server errors stacked in critical, with the word "Server errors" in its legend line) / `No requests yet` |
| Open files | File handles open, of the process limit. | `118 of 1,048,576` |
| Data volume | Free space where exports are written. | `41 GB free of 98 GB (42%)` |
| Details | A `block` row: a closed disclosure (`ui/collapsible`, its button with `aria-expanded`) holding three plain rows: **Threads and tasks** `14 threads · 212 tasks`; **Peak memory** `498 MB`; **Python** `CPython 3.11.9 · Linux x86_64`, second line `FastAPI 0.110.1 · Pydantic 2.6.4 · Uvicorn 0.29.0` (with `settings:manage`; otherwise `Linux x86_64` only) | |

#### 6.5.2 State store (caption: "Shared by every process")

| Label | Help line | Value |
|---|---|---|
| Top bar status | What the top bar's status pill shows; it covers the state store and the knowledge corpus only. The top bar also checks that the store accepts writes; if it says the store is unreachable while this group says it answers, the store accepts reads but refuses writes. | `Healthy` / `Degraded` / `In-memory store` / `State store unreachable` (the pill's own words) |
| Backend | Where Agentic SOC keeps its own state. | `PostgreSQL` / `SQLite` / `Elasticsearch` / `In memory (not kept across restarts)` (warning dot unless Demo) |
| Status | A read every 30 seconds. | `Answering · 3 ms` (neutral) / `Not answering since {time}` (critical dot) / `No answer yet` |
| Response time | The slowest 5% of answers in the last 5 minutes, and how many of the last 10 took over 1 second. | `p95 4 ms · 0 of 10 slow` + trend `store_ms` |
| Database upgrade | The schema upgrade this release applies. | `Up to date` / `Not needed` / `Failed` (critical) with a `block` row under it holding the statements in a 12px mono `pre`, copyable (`Copy statements`) |
| Size | Rows and documents held. | `about 12,400 cases · 1.2 M audit rows · 210 K usage rows · 3,100 key-value documents` ("about" only when approximate) |
| Database size | Space used by the database. | `1.3 GB` / Not measured (Elasticsearch) |

#### 6.5.3 Log sources and collection (caption: "Configuration shared; collection by this process")

Rows: **Collection** (`Running · every 30 s · last pass {relative}` / `No pull sources · receivers
collect on their own` / `Paused: the kill switch is on` / `Paused: Demo mode` / `Paused: setup is
not finished` / `Paused: polling is off` / `Not started in this process` / `Stopped` critical),
**Sources** (`6 enabled of 6 · 1 failing · 0 quiet`), **Events** (`616 in the last 24 hours ·
0.4 a minute`), **Reads** (`Reads from 1 source were turned away in the last hour` / `No reads
turned away in the last hour` / `Not metered`; help: "Reads by chat, investigations and the
daily review share each source; a busy source turns some away."). Then, with `sources:read`, a
`block` row that bleeds to the panel edge holding a table (caption `sr-only` "Sources"):

| Column | Content |
|---|---|
| Source | the name (plain text, truncates with a focusable full-value tooltip) and the type in 12px muted under it |
| State | `StatusDot`: Collecting (neutral), Waiting for first poll (neutral), Failing (critical), Quiet (warning), Off (neutral), Paused (neutral), Receiving (neutral), Not started (neutral), Restarting (warning), Stopped (warning) |
| Last poll | relative time (`TimeText kind="relative"`), or "Never"; push: "Last event {relative}" |
| Behind by | `lag_seconds` as a duration, or a dash |
| Events a minute | tabular, one decimal |
| Reads, last hour | `120 · 3 turned away` / `120` / `Not metered`; its help names the split by class (chat, investigation, review) in the cell's tooltip |

A failing row shows its `reason` as a second muted line under the name. The table shows the
rows the server sent (at most 50, failing, restarting and quiet first); with `rows_total` above
them, "{n} more on Sources" (`PanelLink` to `#/sources`). With no sources: an `EmptyState
state="first-use"` inside the group: "No sources yet" / "Add a source to start collecting." with
"Add a source" linking to `#/sources` when the viewer has `sources:manage`. Without
`sources:read`: the rows above stay and the table's place reads "The source list needs access to
Sources."

#### 6.5.4 AI and models (caption: "Calls by this process, last hour; budget from the shared ledger")

| Label | Help line | Value |
|---|---|---|
| Investigation runtime | Whether the router and investigator models can be called. | `Ready · openai` / `No usable key for anthropic` (warning) / `Ready (Demo)`; without `models:read`: `Ready` / `No usable key` (the provider is named only with `models:read`) |
| Providers | Consecutive failures per provider; three in a row is reported. | one line per row: `openai completions · OK · last answer 2 min ago` / `openai embeddings · Rejecting its key (5 in a row)` (warning) (only with `models:read`) |
| Model calls | Calls recorded in the last hour, and how long they took. | `128 calls · 2 failed · about 3.4 s p95` + trend `llm_calls` (bars of calls, failures stacked in critical, legend line "Failed") / `No model calls in the last hour` |
| By role | Which agent roles made the calls. | `investigator 84 · router 40 · chat 4` |
| Circuit breaker | Whether failing model keys are refused. | `Watching, not refusing` / `Refusing calls on 1 key` |
| AI budget | The daily and monthly caps and what happens when one is reached. (with `models:read`) | `$10.00 a day · $200.00 a month · blocks when spent` / `No daily budget` |
| AI spend today | Spend counted against the daily budget (UTC day). (with `models:read` and `cost:view`) | `$3.12 of $10.00 (31%)` with a `PanelLink` "Cost" |
| This month | The last 30 days against the monthly budget. (same grants) | `$41.20 · no monthly budget` |
| Chat today | Chat is outside the budget. (same grants) | `$0.40` |
| Events share | The share of the budget event investigations may use. (with `models:read`) | `60% · not reached` / `Reached at {time}` |

#### 6.5.5 Background work (caption: "Jobs shared; workers, investigations, chat and notifications by this process")

With `automation:read`, a table (caption `sr-only` "Background workers"): Worker, State,
Schedule, Last success, Last attempt. Rows come from `scheduler_health()` plus these built-in
loops, which the route adds with `scope: "process"`:

| id | Label | State rule |
|---|---|---|
| `poller` | Log collection | running when the manager's task is alive; paused with the collection reason; stopped otherwise; not started when background work is off |
| `job_runner` | Background jobs runner | running when its task is alive, else stopped (not started when background work is off) |
| `update_audit_reconciler` | Update audit replay | running when its task is alive (`_update_audit_running`), else off |
| `loop_lag_monitor` | Event loop monitor | from `LoopLagMonitor.running` |
| `health_sampler` | Health sampler | from the sampler task |
| `threshold_tuner` | Threshold tuning | from `scheduler_health()` |
| `campaign_correlation` | Campaign correlation | from `scheduler_health()` |
| `baseline_producer` | Baselines | from `scheduler_health()` |
| `batch_jobs` | Batch model jobs | from `scheduler_health()` |
| `daily_event_review` (HUNT) | Daily event review | from `scheduler_health()`, the row shape of HEALTH-D25 |
| any other id | the id humanised | from `scheduler_health()` |

**Mapping a `scheduler_health()` row** (`backend/app/state.py:3092-3142`): `failing` when its
last attempt is newer than its last success and it has an error; else `off` when not enabled;
else `paused` when gated (reason: the row's `paused_reason` when it gives one, else from the
same flags `_schedulers_gated_off` reads: `demo`, `setup`, `kill_switch`, or `manual` for a
manual cadence); else `running` when its `running` is true; else `stopped`, or `not_started`
when background work is off. There is no separate "Waiting": an enabled, ungated, live loop
between passes is Running.

State words: Running (neutral), Paused (neutral, reason as a second muted line: "Demo mode",
"Setup is not finished", "The kill switch is on", "Its owner can no longer run it", "Manual
schedule"), Off (neutral), Failing (critical), Stopped (warning), Not started (neutral).
Schedule words: `nightly` Nightly, `daily` Daily (with `local_time` and `zone`: "Daily at 06:00
Europe/London"), `weekly` Weekly, `hourly` Hourly, `on_ingest` With each collection pass,
`continuous` Continuous, `manual` Manual, `other` Custom schedule; a worker giving
`next_run_at` adds "next {time}" in the viewer's zone. A failing worker shows its redacted error
as a second muted line (HEALTH-D24). With no rows: "No background workers in this process."
Without `automation:read`, the table's place reads "The worker list needs access to
Automation."

Then rows: **Jobs** (`2 running · 1 queued · 3 failed in the last 24 hours` / `No jobs in the
last 24 hours`, `PanelLink` "Jobs" to `#/batchjobs`; unreadable: "Could not be read" critical),
**Investigations** (with `cases:read`: `1 running · 0 queued · 1 of 3 slots`, the oldest wait
when any, `PanelLink` "Case Manager"), **Chat** (`2 answers being written · limit 48 at once, 12
per person`, then when any: "{n} questions turned away at the limit of {limit} at once; {m}
because the same person already had {per} running, in the last 15 minutes"), **Notifications**
(`12 sent · 1 failed in the last hour · Email 8, Slack 4` / `No notifications sent in the last
hour` / `No channels set up`, `PanelLink` "Alerting & notifications" to
`#/settings?s=notifications` when the viewer may open it).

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
| Cache | Where enrichment results and notification checks are cached. | `Cache server · answering · 1 ms` / `Cache server · not connected since this server started` (warning) / `Cache server · {n} errors in 15 minutes, using memory for those` (warning) / `This server's memory (no cache server configured)` |
| Hit rate | Reads served from the cache, last 15 minutes. | `82% of 1,204 reads` / `No reads yet` |
| By use | The uses of the cache. | `enrichment 91% of 840 · notifications 40% of 120 · other 12` (words from `copy.ts` for the closed families) |
| Memory cache | Entries kept in this server's memory. | `312 of 10,000` |
| Enrichment providers | Providers that look up indicators. | `12 on · 3 need a key · 7 work without a key`, `PanelLink` "Enrichment" to `#/settings?s=enrichment` |

#### 6.5.8 Audit trail (caption: "Writes by this process"; only with `audit:view`)

| Label | Help line | Value |
|---|---|---|
| Rows saved | Last 15 minutes and last hour, by this server's own audit writer. | `340 · 2,110 in the last hour` |
| Failed writes | Last 15 minutes and since this server started. | `0 · 0 since start` (critical dot when the 15 minute figure is above 0); when failing: second line `Failing since {time}` |
| Last saved | The newest row this server saved. | `TimeText kind="event"` |
| View rows dropped | Rows recording who viewed audit, logs, case events or Team activity, or copied these diagnostics, that could not be saved. | `0` |

`PanelLink` "Audit log" to `#/audit`.

#### 6.5.9 Withheld groups and fields

When `restricted` is not empty, one 13px muted line after the last group: "Hidden for your
role: {list}." with words: `source_rows` Source list, `providers` Model providers, `budget` AI
budget, `spend` AI spend, `investigations` Investigations, `workers` Background workers, `audit`
Audit trail, `runtime_versions` Interpreter and library versions. A withheld group (Audit trail)
is not drawn; its strip tile reads Hidden.

### 6.6 Trends

`webui/src/soc/health/HealthTrend.tsx`: an inline SVG, 96 by 24 px (72 by 20 below 640 px),
`role="img"`, one polyline in `hsl(var(--chart-1))` 1.5px, a 2px dot on the last point, no axes,
no fill, gaps where a point is `null` (the line breaks), `vector-effect: non-scaling-stroke`;
the bar variant (model calls, API requests) draws bars in `--chart-1` and failures stacked in
`--critical`. After the SVG, a 12px muted label with the window's highest value, "max 430 MB",
so the shape has a scale. Its accessible name: "{Label}, {window}: from {first} to {last},
highest {max}." ("Memory, last hour: from 398 MB to 412 MB, highest 430 MB."). With fewer than
3 points: no SVG, the text "Collecting since {time}" (12px muted). Forced colours: stroke and
fill `CanvasText`. The window follows the section's Hour or Day control; the day series exist
for eight ids only, and a row whose series has no day form keeps the hour trend and says "last
hour" in its name.

### 6.7 Actions

- **Hour or Day** (`SegmentedControl`, `aria-label="Trend window"`, `options` "Hour" and "Day"):
  changes `history` on the next read (immediate read on change). Kept in `localStorage`
  (`soc.health.trend-window`, try/catch, falls back to Hour).
- **Copy diagnostics** (`Button variant="outline" size="sm"`, `Copy` icon, text "Copy
  diagnostics"): reads `GET /api/health/runtime/support` (which records the coalesced audit row,
  HEALTH-D10), then `copyText(JSON.stringify(summary, null, 2))`. Success: the label reads
  "Copied" for 1.5 s and a polite status says "Diagnostics copied." Clipboard refused: a
  `Dialog` titled "Copy diagnostics" with a read-only 12px mono `textarea` (16 rows, all
  selected on open), the line "Select the text and copy it with your keyboard. It holds no keys,
  addresses, names or case data.", and "Close". The read fails: an inline 13px critical-text line
  beside the button, "Could not build the diagnostics. Try again.", cleared on the next attempt.
- **Refresh** (`RefreshButton`): an immediate read; its spinner shows while the read is in
  flight. The 15 s timer restarts after it.

### 6.8 States and their copy

| State | What shows |
|---|---|
| First load (no data) | The title row and actions (Copy diagnostics disabled), then `DelayedLoadingState` (200 ms delay) with `label="Checking health"`, `description="Reading this server's figures."`, `shape="panel"`, in a box of `min-h-[36rem]` so the content replaces it without a jump. |
| Loaded | As 6.2 to 6.7. |
| Refreshing | Nothing moves; the Refresh spinner and the Checked line update. |
| Read failed, no data, network | `EmptyState state="error"` in the same box: title "Could not read health", description "The backend did not answer. If this lasts, check the top bar's status and the backend's logs.", action "Try again". |
| Read failed, no data, `503 health_unavailable` | The same box: title "Could not read health", description "Health could not be assembled. The backend recorded the error.", action "Try again". |
| Read failed, with data | The Checked line reads "Refresh failed · figures from {time}" with "Try again"; the figures stay; nothing is inserted. |
| Planned update in progress (`deploymentUpgrade.connection === 'reconnecting'`, `webui/src/soc/AppShell.tsx:1202`) | The Checked line reads "Reconnecting after a planned update. Figures will return when the backend is back." instead of the refresh failure; polling continues. |
| `403` | The Settings shell's own restricted state ("You do not have access to Health."); the section body never mounts. |
| Preferences failed (HEALTH-D16) | The page header, the existing "Could not load settings" `LoadError` with "Try again", and Health under it, without the rail. |
| Demo mode | `DemoNotice`: "Sources, model calls, spend and investigations are the Demo's. The server, store, API, cache, notifications and audit figures are real." |
| A value not measured | "Not measured" (muted) with a help tip holding the reason. |
| No pull sources (push only) | Collection row: "No pull sources · receivers collect on their own". |
| Without `sources:read` / `models:read` / `automation:read` | "The source list needs access to Sources." / "Ready" or "No usable key" (no provider named) / "The worker list needs access to Automation." |
| No workers / no jobs | "No background workers in this process." / "No jobs in the last 24 hours" |
| A restart seen | The status sentence's restart line (HEALTH-D13). |
| A second process | The warning row of 6.3. |
| Hidden tab | Polling pauses; on return, one immediate read. |

The verdict live region (HEALTH-D22) is a visually hidden `role="status"` element in the section;
it speaks "Health changed to {verdict}." on a change.

### 6.9 Keyboard and focus

Tab order: title help tip, Ask about this, the Checked line's Try again when shown, Hour or
Day, Copy diagnostics, Refresh, each problem row's link, Show more notes, the eight strip tiles,
then each group's links, disclosure and tables in reading order. A "View" link or a strip tile
scrolls to the group (`scrollIntoView({block: 'start'})`, instant under reduced motion) and
moves focus to the group's container: `SettingsGroup` spreads extra props onto its labelled
`role="group"` element (`webui/src/soc/pages/settings/primitives.tsx:324-345`), so Health passes
`tabIndex={-1}` and a focus ring class (`focus-visible:ring-2 focus-visible:ring-ring
rounded-lg`) without editing the primitive; a screen reader announces the group's name. A deep
link `#/settings?s=health&a=health-store` does the same on load. The Dialog traps focus, Escape
closes it, and focus returns to Copy diagnostics. Polling never moves focus or the scroll
position. Tables use real `th` with `scope="col"`; no row is focusable unless it holds a link.

### 6.10 Phone (under 640 px)

The rail is the Settings section chooser already. The title row keeps the title, its help tip
and "Ask about this" on one line. The toolbar row stacks: the Checked line, then Hour or Day at
full width, then Copy diagnostics and Refresh. The status panel stacks each problem's link under
its detail. The strip is two columns of four rows. Groups are one
column. The sources table and the workers table become `ListRows`: sources show the name and its
state word on the first line, last poll and events a minute on the second; workers show the
worker and its state word on the first line, schedule and last success on the second. Trends sit
under the value at 72 by 20 px with their max label beside them. No horizontal scroll at 360 px;
every target is at least 24 by 24 px. The mockup shows the status panel with three problems and
the Background group at 390 px (`mockup/05` to `mockup/08`).

### 6.11 Themes and colour

Tokens only: `foreground`, `muted-foreground`, `--panel` surfaces from `Panel` and
`SettingsGroup`, `StatusDot` tones, the `*-text` tokens for the verdict icon and a Failed tile,
`--chart-1` and `--critical` for trends. No hex. Measured against the panel in both themes by the
existing contrast gate pairs (no new token, so no new pair). Forced colours: the verdict word
carries the state, dots fall back to `CanvasText`, trends to `CanvasText`.

### 6.12 Motion

Nothing animates: the strip holds words, so `roll={false}` everywhere; no row entrance, no
trend animation, no pulsing status. Under `prefers-reduced-motion` "View" and the tiles scroll
instantly. The lazy `motion` package is not imported by the Health chunk.

### 6.13 Accessibility

axe reads 0 in both themes on the loaded, error, Demo and preferences-failed states. One `h2`
(the section), one `h3` per group and the hidden "Status" `h3`. Every status is words, never
colour alone. Trend images are named and carry a visible max label. Truncated names have a
focusable full-value path. Each "View" link names its group to a screen reader. The live region
speaks only on a verdict change. Copy feedback is a polite status.

### 6.14 The top bar (HEALTH-D17, HEALTH-D33)

In the platform health popover (`webui/src/soc/AppShell.tsx:1736-1746`), after the help
paragraph and before the detail line, for every tone except "Backend unreachable" and
"Updating…": one 12px muted sentence, "This covers the state store and the knowledge corpus.
Health in Settings checks everything else.", and, when `hasPermission('settings', 'read')`, a
13px primary link "Open Health for every check" (`href="#/settings?s=health"`, the
`PANEL_LINK_CLASS` look without importing `panel-link` into the entry: a plain `<a>` with the
existing link classes). The phone Console controls sheet (`:1895-1915`) gets the same sentence
and link after its detail. Nothing else in the shell changes; the pill's states, words and
anonymous contract stay. The bytes are measured against the 600 B allowance.

### 6.15 The mockup

`mockup/health-mockup.html` is standalone (fonts and icons embedded, no request); it draws an
approximation of the Console shell and the Settings rail for context and the Health section in
the design above, with the real tokens of `webui/src/styles/theme.css` in light and dark. Views:
`?view=degraded|healthy&theme=light|dark&device=desktop|phone&at=top|status|background`, and
`&full=1` for a full-page capture. Its degraded view also shows the top bar pill reading
Healthy beside a Degraded page, the case HEALTH-D33 explains.
`mockup/render-mockup.mjs <out>` renders every combination with Playwright. The screenshots in
`mockup/` (WebP, quality 82):

| File | What it shows |
|---|---|
| `01-degraded-desktop-light.webp` | 1440 px, Degraded with three problems, two notes and one unknown, the top of the strip |
| `02-degraded-desktop-dark.webp` | the same in dark |
| `03-degraded-desktop-full-light.webp` | the whole page at 1440 px: the strip, then every group in one column with its state word |
| `04-healthy-desktop-dark.webp` | 1440 px, Healthy with one note, the whole strip, dark |
| `05-degraded-phone-light.webp` | 390 px, the toolbar and the status panel with three problems (`at=status`) |
| `06-degraded-phone-dark.webp` | the same in dark |
| `07-background-phone-light.webp` | 390 px, the Background group with the workers as list rows, the failing tuner with its redacted error and the daily review's schedule |
| `08-background-phone-dark.webp` | the same in dark |

The mockup is the bar part 2 is reviewed against; where it and this text differ, the text
wins.

---

## 7. File ownership

### 7.1 Files HEALTH creates

Backend:

- `backend/app/engine/runtime_health.py`: `mark_started`, `MinuteCounters`, the gateway,
  request, notification, audit and cache counters, `cache_family`, `read_process`, the cgroup
  and `/proc` readers, `HealthSampler` (with the dwell state and the "since" map),
  `start_sampler`, `stop_sampler`, the store probe, `store_sizes`, the instance id, `reset()`.
- `backend/app/engine/health_assess.py`: thresholds, `HEALTH_CHECK_IDS`, `CHECK_ARGS`,
  `CHECK_GRANTS`, the dwell rules, the precedence, `HEALTH_LINKS`, the unknown reason table,
  `HealthSnapshot`, `AssessState`, `assess`, `section_states`, `filter_for_viewer`,
  `support_summary` and the pattern walk.
- `backend/app/models_health.py`: section 4.2 and `HealthSupportSummary` with its
  `SupportPattern` annotations.
- `backend/app/api/routes_health.py`: the two routes, the 5 s single-flight cache, the viewer
  filter, the `health.support_copied` recorder.
- Tests: `backend/tests/test_runtime_health.py`, `backend/tests/test_health_assess.py`,
  `backend/tests/test_health_dwell.py`, `backend/tests/test_routes_health.py`,
  `backend/tests/test_health_instrumentation.py`, `backend/tests/test_health_producers.py`,
  `backend/tests/test_health_support_summary.py`.

Console:

- `webui/src/lib/types-health.ts`, `webui/src/lib/api-health.ts` (`getRuntimeHealth(history,
  signal)`, `getHealthSupport(signal)`).
- `webui/src/soc/pages/settings/health.tsx` (the lazy wrapper).
- `webui/src/soc/health/HealthSection.tsx`, `HealthToolbar.tsx`, `StatusPanel.tsx`,
  `SubsystemStrip.tsx`, `HealthTrend.tsx`, `CopyDiagnostics.tsx`, `useRuntimeHealth.ts`
  (polling, visibility, instance tracking, restart and second-process logic, verdict change),
  `health-view.ts` (pure view model: words, captions, values, tile context lines), `copy.ts`
  (every string, the check and unknown sentence builders), `format.ts` (bytes, durations,
  percentages), `groups/ApplicationGroup.tsx`, `groups/StoreGroup.tsx`,
  `groups/SourcesGroup.tsx`, `groups/AiGroup.tsx`, `groups/BackgroundGroup.tsx`,
  `groups/RealtimeGroup.tsx`, `groups/CachesGroup.tsx`, `groups/AuditGroup.tsx`.
- `webui/src/lib/types-health.pins.ts` (type-only, imported by nothing).
- Tests under `webui/src/soc/health/__tests__/` and
  `webui/src/lib/__tests__/types-health.samples.test.ts`.

Research and measurement: `docs/research/2026-12-round20/health/` (this SPEC, `CRITIQUE.md`,
`mockup/`, the part 1 samples `samples/runtime-health.real.json`,
`samples/runtime-health.demo.json`, `samples/support.json`, `HANDOFF-part2.md`,
`measure-health.mjs`, `MEASURE.md`, `AS-BUILT.md`).

### 7.2 Existing files HEALTH edits, and how much

| File | Edit | Size |
|---|---|---|
| `backend/app/llm/gateway.py` | one import, one guarded call in `_record` (4.10 item 1) | about 6 lines |
| `backend/app/realtime.py` | counters, `offer()` returns whether it dropped, `stats()`, reset in `clear()` (item 2) | about 35 lines |
| `backend/app/cache.py` | counters by closed family, `status()`, `ping()` (item 3) | about 55 lines |
| `backend/app/audit/audit_log.py`, `backend/app/stores/sql/repositories.py` | the `health_counter` attribute and its two calls in `write_strict` (item 4) | about 8 lines each |
| `backend/app/stores/jobs.py` | `status_counts()` (item 5) | about 45 lines |
| `backend/app/api/routes_chat.py` | refusal counters by reason and `people` in `ChatTurnRegistry` (item 6) | about 12 lines |
| `backend/app/state.py` | `mark_started`, sampler start and stop, the audit counter on the real writer at its two construction sites (item 7) | about 15 lines |
| `backend/app/middleware/request_id.py` | status and duration noted in `send_with_id` and the existing `finally` (item 8) | about 25 lines |
| `backend/app/notifications/dispatch.py` | one guarded call after each attempted channel send (item 9) | about 6 lines |
| `backend/app/audit/views.py` | the recorder registry and `dropped_total()` (item 10) | about 12 lines |
| `backend/app/audit/event_categories.json`, `webui/src/soc/components/audit/events.ts` | the `health.support_copied` entry (section 4.5), appended | 1 line each |
| `webui/src/soc/pages/settings/settings-sections-meta.ts` | the `health` entry, `SETTINGS_READ`, the `Activity` import | about 15 lines |
| `webui/src/soc/pages/settings/settings-sections.ts` | one renderer and its import | 2 lines |
| `webui/src/soc/pages/Settings.tsx` | the `!prefs` branch for `s=health` and the "Open Health" line (HEALTH-D16) | about 25 lines |
| `webui/src/soc/AppShell.tsx` | the scope sentence and link in the popover and the controls sheet (HEALTH-D33) | about 15 lines |
| `webui/src/soc/__tests__/console-map.contract.test.ts` | the question override (HEALTH-D34) | about 6 lines |
| Generated: `webui/openapi.json`, `webui/src/lib/api-types.gen.ts` | `npm run gen:types` (part 1, and again at integration) | generated |
| Generated: `backend/app/knowledge/*.json` | `npm run gen:console-map` and `scripts/build_app_knowledge.py` (part 2, and again at integration) | generated |
| Existing tests that count Settings sections, the `organization` group, audit actions or feature routers | add `health`, `health.support_copied`, `routes_health` | small |

### 7.3 Files HEALTH must not touch

- `webui/src/soc/chat/**`, the chat page shell, `webui/src/soc/chat-activity/**` (CHATUI).
- The AI investigation tab's read list, `backend/app/agents/chat_tools/**`, the investigator log
  tools, `backend/app/tools/es_query.py`, `backend/app/engine/source_read_limiter.py` and the
  `read_limiter` field it writes (LOGS). Health only reads the field.
- The Hunts page, hunt promptbooks, the daily review engine and its scheduler loop (HUNT). Health
  only reads `scheduler_health()`.
- `CHANGELOG.md`, `docs/releases/**` (notes JSON, What's new, known limitations, `0.2.1.md`),
  README, `docs/HANDOFF.md`, `docs/TROUBLESHOOTING.md`, `AGENTS.md`, `ROADMAP.md`, `Journal.md`,
  release screenshots (REL; HEALTH hands REL its lines).
- `backend/app/config.py`, `backend/app/models.py`, `webui/src/lib/types.ts`,
  `backend/app/api/routes.py`, `backend/app/api/routes_diagnostics.py`,
  `backend/app/engine/source_health.py`, `webui/src/soc/pages/settings/primitives.tsx`,
  `webui/src/soc/components/HealthDiagnostics.tsx`, `engine/case_manager.py`, `engine/risk.py`,
  `engine/signatures.py`.

### 7.4 Shared files and merge order

The round's order for the shared files, the same as LOGS' and CHATUI's: **LOGS part 1, then
HUNT, then HEALTH, then CHATUI and REL**.

| File | HEALTH's part | Others | Order |
|---|---|---|---|
| `backend/app/state.py` | the sampler lines beside the lag monitor in `startup()` and `shutdown()`, `mark_started`, and the audit counter at the two `_real_audit` construction sites | LOGS: the limiter configuration, `build_pipeline_tool_context`; HUNT: the daily review loop in `_run_schedulers`, `_scheduler_health` and `scheduler_health()` | LOGS, HUNT, then HEALTH (HEALTH's lines sit in other functions). LOGS' merge table says HEALTH only reads `state.py`; it edits these lines, flagged for the LOGS reviser (section 7.5). |
| `backend/app/engine/source_health.py` | none (reads `read_limiter`) | LOGS adds the field | LOGS first |
| `backend/app/audit/event_categories.json`, `webui/src/soc/components/audit/events.ts` | one action, appended | LOGS: four actions; HUNT: its actions | append in merge order; re-run the catalogue contract test |
| `backend/app/notifications/dispatch.py` | one counting line in `dispatch()` | HUNT: the daily review trigger and its dedup key | HUNT first |
| `backend/app/realtime.py` | counters, `offer()` return, `stats()` | HUNT may add a topic constant and a grant | HUNT first |
| `backend/app/audit/views.py` | the recorder registry | LOGS or HUNT may add a recorder subclass (counted automatically) | either order |
| `webui/src/soc/pages/settings/settings-sections-meta.ts` and `settings-sections.ts` | the `health` entry (first in `organization`) | LOGS: the `advanced` entry and its anchors; HUNT: the `automation-daily-event-review` anchor | separate entries; re-run the section count tests |
| `webui/src/soc/AppShell.tsx` | the popover and controls sheet lines | HUNT: the nav count; CHATUI: the chat glyph and nav | HUNT, HEALTH, then CHATUI; resolve by keeping each block |
| `backend/app/api/routes_chat.py` | the registry counters | LOGS: the read class scope; CHATUI: fields on chat routes | LOGS, HEALTH, then CHATUI |
| `webui/openapi.json`, `webui/src/lib/api-types.gen.ts` | regenerated in part 1 | every package with routes | each part regenerates; integration regenerates once more on the merged tree |
| Knowledge corpus and console map | regenerated in part 2 | every package | each part regenerates; integration regenerates once more |
| `docs/reference/api.md`, `docs/reference/permissions.md`, `docs/operations/troubleshooting.md`, `docs/administration/settings.md`, `docs/administration/audit-log.md` | a separate Health section or line in each | LOGS and HUNT edit some of the same pages | append separate sections in merge order |
| The entry chunk budget | at most 600 B (HEALTH-D17) | HUNT's nav item, CHATUI | measured on the merged tree; HEALTH shortens its scope sentence first if the total is over |

### 7.5 Contracts with LOGS and HUNT

| Contract | What HEALTH needs | Where it is defined | When absent |
|---|---|---|---|
| LOGS: `read_limiter` on each `sources_health_rows` row | `{"granted": {class: n}, "waited": {...}, "refused": {...}, "window_minutes": 60, "process_local": true}`, classes `chat`, `investigation`, `review` | `logs/SPEC.md` section 4.4 (its "Health rows" paragraph) | the Reads column reads "Not metered"; `source_reads_refused` is not evaluated |
| LOGS: the merge table | LOGS' 7.3 table lists HEALTH as "reads only" for `state.py`; HEALTH edits it (7.4 above) | `logs/SPEC.md` shared files table | a note for the LOGS reviser; no code effect |
| HUNT: the `daily_event_review` worker row | `cadence: "daily"`, `local_time: "06:00"`, `zone`, `next_run_at` (ISO UTC, from HUNT's `next_fire.at`), `paused_reason` in `demo`, `setup`, `kill_switch`, `owner_lost`, `manual`; plus the existing `enabled`, `gated`, `running`, `last_attempt_at`, `last_success_at`, `last_error`, `processed` | asked of HUNT here (HUNT's critique point 57 already asks for `next_run_at`); HUNT's 4.9.3 gives `cadence` as `"daily HH:MM {zone}"` today | HEALTH reads "Custom schedule", shows no next run, and derives a paused reason from the shared gate only |
| HUNT: the Hunts page route id | a link target for a failing `daily_event_review` | HUNT's registry entry | the link goes to the Background anchor; integration adds the route to `HEALTH_LINKS` once its id is final |

Part 1 ships fixtures built from both contracts' exact shapes (A30), so a drift breaks a test on
whichever side merges second.

---

## 8. Build split

### Part 1: backend and contracts (about 1,800 lines of code, 1,400 of tests)

1. `engine/runtime_health.py`: `MinuteCounters`, the gateway, request, notification, audit and
   cache counters, process probes with injectable file readers and clock, the sampler with
   injectable intervals, the dwell state and the "since" map, the store probe and sizes, the
   instance id.
2. Instrumentation edits (4.10 items 1 to 10).
3. `engine/health_assess.py`: the catalogue, arguments, grants, thresholds, dwell rules,
   precedence, `assess`, section states, the viewer filter, the support summary and the pattern
   walk.
4. `models_health.py` and `api/routes_health.py` with the cache, the viewer filter and the
   support recorder.
5. Backend tests (section 9.2), offline, green with the full suite.
6. `webui/src/lib/types-health.ts`, `webui/src/lib/api-health.ts`, `npm run gen:types`, then
   `webui/src/lib/types-health.pins.ts` against the regenerated contract; `check:types` green.
7. Samples, written by a test helper that the pin test reads: `samples/runtime-health.real.json`
   (in-memory store, Demo off, a running sampler with background work started, one failing
   source built through `sources_health_rows`, one failing tuner through `_scheduler_failure`,
   one unauthenticated provider through `ProviderHealth.record_failure`, LOGS' and HUNT's exact
   rows), `samples/runtime-health.demo.json` (seeded Demo) and `samples/support.json`.
8. Measure and record: the jobs decode time at `MAX_JOBS` (4.10 item 5), the route's warm and
   cold time, the payload with 200 sources, the sampler tick time and the request middleware
   overhead.
9. `HANDOFF-part2.md`: what shipped, the sample paths, the measured figures, anything that
   differs from this SPEC.

Committable alone: the routes work and are tested; nothing in the Console changes.

### Part 2: Console and docs (about 1,600 lines of code, 1,000 of tests)

Ordered so it can stop cleanly at the end of each tier:

- **P0** (a complete page): the Settings registration (6.1), the lazy wrapper, the Settings
  shell change (HEALTH-D16), the toolbar row without the trend control, the status panel, the
  subsystem strip, the eight groups with their state words and rows (values without trends),
  every state of 6.8, polling, the verdict announcement, the top bar sentence and link (6.14,
  measured against the allowance), the P0 tests, axe in both themes, `npm run gen:console-map`
  and `scripts/build_app_knowledge.py`, the Help Center pages.
- **P1**: the trends (6.6) and the Hour or Day control, with their tests.
- **P2**: Copy diagnostics with its dialog, the restart and second-process logic, then
  `measure-health.mjs` on the seeded and live Demo, `MEASURE.md`, the screenshots for REL,
  `AS-BUILT.md` and the lines for REL.

If the round runs short, P2's Copy diagnostics and the second-process row are the cut line; the
restart sentence moves into P0 if P2 is cut, because a supervised update must not read as a
problem. Committable alone after part 1.

---

## 9. Tests

### 9.1 Acceptance (each testable offline)

| # | Acceptance |
|---|---|
| A1 | `GET /api/health/runtime` without `settings:read` answers `403`; signed out `401`; with it `200` and a body valid against `RuntimeHealth`. |
| A2 | For each of the six built-in roles, the blocks and fields present and `restricted` match section 4.4 exactly (auditor and SOC manager see `audit`; analysts and responder do not; only super admin and SOC manager see `libraries` and `python_version`). |
| A3 | A custom role with `settings:read` only gets `rows`, `providers`, `budget`, `investigations`, `workers`, `audit`, `libraries` and `python_version` withheld and all eight restrictions named; its withheld problems carry the neutral titles of 4.8.2 and no arguments; `budget_warning`, `events_share_reached` and `investigations_waiting` are absent; a scan of the whole body (and of the support summary) finds no percentage of the budget, no dollar figure, no audit count, no slot count, no provider token, no worker error and no source reason. A second custom role with `models:read` but not `cost:view` gets `budget` with `spend: null`. |
| A4 | Each check of section 4.8.2 holds under its condition and not otherwise (table-driven, 45 cases), and each suppression of 4.8.4 holds. |
| A5 | Verdict precedence: one unhealthy and two degraded give Unhealthy with "1 check failed. 2 more need attention."; notes alone give Healthy; unknowns change the sentence and never the verdict; section states follow 4.8.5. |
| A6 | `store_in_memory` is degraded with Demo off and a note with Demo on; `collection_stopped` never holds in Demo; a process started without background work reports `background_off`, never `collection_stopped`, and its workers read Not started. |
| A7 | Two consecutive failed store probes are needed for `store_unreachable`; one failure is not enough; with no sampler, two route reads 10 s apart are needed. |
| A8 | Every dwell rule of 4.8.3 with an injected clock: one slow probe never holds `store_slow` and three of ten do; one stall that lifts the 60 s p99 for six readings never holds `loop_lagging`, and two disjoint windows over the threshold do; `loop_stalled` replaces `loop_lagging`; a source needs two failed polls; a receiver needs 60 s in `retrying`; memory clears 0.02 under. |
| A9 | An `observed` time is kept across assessments while a check holds and dropped when it stops; a `data` time is read from its record (each of the sources in HEALTH-D23). |
| A9b | No viewer for an hour: with an injected clock, a source starts failing at T and memory crosses 0.80 at T; the sampler ticks; a route read at T plus 1 h reports `sources_failing` since T with basis `data` and `memory_high` noticed within 10 s of T with basis `observed`. |
| A10 | Reading `GET /api/health/runtime` writes nothing: no KV put, no store write, no audit row, no usage row; `source_posture.schedule`, `ReleaseDiscoveryService.discover`, the update supervisor, the readiness sentinel and the RAG seeding are never called (spies). |
| A11 | Every gateway call path records exactly one call in the counters and the `UsageDoc` count is unchanged; on the strict path a failed ledger write is not counted, on the ordinary path it is; an observer that raises leaves the call's result and its ledger row unchanged (#6). |
| A12 | The bus counts published, dropped (through `offer()`'s return) and evicted frames; `clear()` resets them; subscribers still receive the same frames. |
| A13 | The cache counts reads, hits and errors per closed family: an `enrich:` key is enrichment, a `tlsoc:notif:rate:` key is notifications, a colon-free key holding a domain is `other`; no family other than the three ever appears; "never connected" and "errors" are told apart. |
| A14 | Only the real audit writer counts: writes through the Demo's, the runbook trial shadow's and the replay stack's writers leave the audit block and `audit_failing` unchanged, and a shadow durable step row is counted once; a failing `write()` still never raises to its caller. |
| A15 | `JobStore.status_counts` folds statuses, 24 hour terminal counts, the oldest queued age and per-kind counts, and performs no write. |
| A16 | `ChatTurnRegistry.acquire` counts each refusal by reason and nothing else; only `global` refusals feed `chat_busy`; admission behaviour is unchanged. |
| A17 | The sampler's rings never exceed 360 and 288 points; the whole sampler stays under 256 KiB with full rings, measured with `tracemalloc`; a tick whose every collaborator raises completes without raising. |
| A18 | Missing `/proc` and cgroup files give `null` fields and unknowns with "Not available on this platform."; cgroup v1 and v2 fixtures parse, including a nested path from `/proc/self/cgroup`, the root fallback, `max`, the unlimited v1 value and `memory.current`; no load average is read. |
| A19 | Store sizes use exact counts on Elasticsearch and SQLite and `approximate: true` estimates on PostgreSQL (the PostgreSQL lane); a size read over 3 s becomes the unknown `store.sizes` and the response still returns. |
| A20 | A dependency that hangs makes the route answer within 3.5 s with that block unknown. |
| A21 | Two requests within 5 s build one snapshot (single flight); a Demo snapshot is never served after Demo mode ends. |
| A22 | In Demo mode, sources come from the overlay, model calls and their series only from Demo-tagged counters, investigations from the Demo registry, and the summary holds `demo_on`; the API, notifications and audit figures are the real server's. |
| A23 | The support summary contains none of: a source name or id, a user name, a case id, a host name, a URL, an IP address, a time zone name, a scheduler error, a provider error text, an environment value; hostile values (a dotted host name, a URL, an address) injected into a worker id, a cadence, a library name (a dictionary key), a source name, a scheduler error, a receiver error, a turn owner and a case id never appear; `redactions` counts the replaced values and dropped keys; a test fails at import for any string field or key of `HealthSupportSummary` without a pattern. |
| A23b | Every sub-read raises an exception whose text holds a PostgreSQL DSN with a password, a Redis URL and a host name: for every built-in role, neither the `RuntimeHealth` body, nor the support summary, nor a `503` body contains any of them. |
| A24 | The support summary withholds the same blocks, fields and checks as the page for the same viewer and never carries a dollar figure. |
| A25 | `history=none` returns `history: null`; `hour` gives at most 360 points per series with equal lengths; `day` at most 288; an unknown value answers `422`. |
| A26 | The response with `history=hour` is under 40 KiB and with `day` under 64 KiB on the seeded Demo fixture and on a fixture with 200 sources for each built-in role; `rows` holds at most 50, failing first, with `rows_total` 200. |
| A27 | `decide()`, `engine/risk.py` and `engine/signatures.py` are byte-identical to the base (the existing guard tests pass unchanged). |
| A28 | The request counters count status classes; `/api/events` and every `/api/health` path are not counted; an unhandled error counts as a server error; `/api/chat/stream` and NDJSON or event-stream responses are kept out of the latency histogram; no path, method or user is stored; `api_errors_high` follows its threshold. |
| A29 | The notification counters count each attempted channel send by type; rate-limited skips, test sends and the in-app fan-in are not counted; `notifications_failing` follows its threshold. |
| A30 | Producer contracts: blocks built from the real producers: a failing source through `sources_health_rows` and `enrich_health_rows`, a failing tuner through `_scheduler_failure`, providers through `ProviderHealth.record_success` and `record_failure`, LOGS' exact `read_limiter` field, and HUNT's `daily_event_review` row in the agreed shape and in its first shape (which reads Custom schedule with no raw string). |
| A31 | `views.dropped_total()` sums every recorder, the five existing ones and HEALTH's; `GET /api/health/runtime/support` writes one `health.support_copied` row per viewer per 10 minutes, before the answer; a failed write is counted as a dropped view row and the read still answers `200`. |
| A32 | Console: Health appears first in the `organization` group for every built-in role and not for a role without `settings:read`; for a viewer with only `settings:read` the group holds Health alone; a deep link without the grant shows the restricted state and sends no health request. |
| A33 | Console: the status panel renders each verdict with its word, icon, sentence, problems (sentences from `copy.ts` and `args`), since and noticed lines, notes with `aria-expanded`, and the not-measured line from fixtures. |
| A34 | Console: with the viewer's zone set to Asia/Kolkata, a problem's since line and its detail print the same zone, and no UTC time appears in a sentence. |
| A35 | Console: `copy.ts` has a sentence builder for every `HealthCheckId` and reads every argument `CHECK_ARGS` names for it, and a label for every `HealthUnknownId` (from the sample JSON and the pinned unions); a withheld check shows its neutral title. |
| A36 | Console: the strip always has eight tiles in section order, with states from `summary.sections`; only a Failed tile carries tone; a Hidden tile is not a button; a tile click and a "View" link move focus to the group container and its name is announced. |
| A37 | Console: when preferences fail to load and the health route works, `#/settings?s=health` renders the load error and the Health status panel, without the rail and without a React hook error; any other section keeps today's error with the "Open Health" line for `settings:read`. |
| A38 | Console: each group renders its rows from the samples, with its state word in the title row; withheld groups do not render and the "Hidden for your role" line lists them; the copies of 6.8 for missing grants, no pull sources, no workers and no jobs render. |
| A39 | Console: first load shows the delayed loading state in a box that the loaded content replaces with a layout shift under 0.05; a failed first read shows the network or the `503` error copy with Try again; a failed refresh changes only the Checked line and inserts no element; a planned update shows its copy. |
| A40 | Console: polling reads every 15 s while visible, stops while hidden, reads once on return, and the trend window change reads at once. |
| A41 | Console: a verdict change between two reads speaks "Health changed to Degraded." once; the first read and unchanged refreshes speak nothing. |
| A42 | Console: an instance id replaced by another that stays shows the restart sentence and no warning; ids alternating within 5 minutes show the second-process row, which goes 5 minutes after the last alternation. |
| A43 | Console: Copy diagnostics copies the summary; a refused clipboard opens the dialog with the JSON selected; a failed read shows "Could not build the diagnostics. Try again."; focus returns to the button. |
| A44 | Console: Demo mode shows the `DemoNotice` sentence of 6.8. |
| A45 | Console: the top bar popover and the phone controls sheet show the scope sentence for the store and degraded states, and "Open Health for every check" only with `settings:read`; neither appears for Backend unreachable or Updating. |
| A46 | Console: axe reads 0 on the loaded, error, Demo and preferences-failed states in light and dark; the console grammar guard, the copy spelling guard and the relative-time guard pass with no new allow entries. |
| A47 | Console: `soc/health/**` and `lib/api-health.ts` are not in the entry chunk; the Settings metadata marker stays out of the entry as today; the entry grows by at most 600 B and stays inside 318,986 B. |
| A48 | Console: at 360 px there is no horizontal scroll, every target is at least 24 by 24 px, and the sources and workers tables render as list rows. |
| A49 | Console: the daily event review row renders "Daily at 06:00 Europe/London, next {time}" in the viewer's zone and "Paused: its owner can no longer run it". |

### 9.2 Backend test files

- `backend/tests/test_runtime_health.py`: A12, A13, A17, A18, A19 (SQLite and the fake
  Elasticsearch), `MinuteCounters` windows with an injected clock, the histogram percentiles.
- `backend/tests/test_health_assess.py`: A4 to A7, A9 table-driven over `HealthSnapshot`
  builders.
- `backend/tests/test_health_dwell.py`: A8, A9b with an injected clock over the sampler.
- `backend/tests/test_routes_health.py`: A1 to A3, A10, A20 to A22, A25, A26, A31.
- `backend/tests/test_health_instrumentation.py`: A11, A14 to A16, A28, A29 (including the
  gateway's streamed and embedding paths through the existing mock provider), and the
  fresh-interpreter import of every instrumented module.
- `backend/tests/test_health_producers.py`: A30.
- `backend/tests/test_health_support_summary.py`: A23, A23b, A24 with a hostile fixture.
- PostgreSQL lane: the estimate query in A19 runs in the existing PostgreSQL acceptance job.

### 9.3 Console test files

- `webui/src/soc/health/__tests__/health-view.test.ts`: every word table, caption, unit format,
  tile context line, the plurals, "Not measured", the restricted list.
- `webui/src/soc/health/__tests__/copy.contract.test.ts`: A34, A35.
- `webui/src/soc/health/__tests__/HealthSection.test.tsx`: A33, A36, A38 to A42, A44, A49 with
  fake timers and `visibilitychange`.
- `webui/src/soc/health/__tests__/CopyDiagnostics.test.tsx`: A43.
- `webui/src/soc/health/__tests__/HealthTrend.test.tsx`: gaps, names, the max label, fewer than
  three points.
- `webui/src/soc/health/__tests__/health.a11y.test.tsx`: A46 with `jest-axe` (the harness of
  `webui/src/ui/__tests__/select.test.tsx:8`), rendered with the `dark` class and without it.
- `webui/src/soc/pages/__tests__/Settings.health.test.tsx`: A32, A37.
- `webui/src/soc/__tests__/appshell.chrome.test.tsx` (extend): A45.
- `webui/src/soc/__tests__/bundle-first-paint.test.ts` (extend, in the pattern of the Explain
  kit assertion at `:288-300`): the markers "Copy diagnostics" and "Reading this server's
  figures." are absent from the entry, present in an emitted lazy chunk, and that chunk is
  neither a static import of the entry nor preloaded; the Settings metadata assertion at
  `:372-393` passes unchanged: A47.
- `webui/src/lib/types-health.pins.ts` (compile time) and
  `webui/src/lib/__tests__/types-health.samples.test.ts`: the part 1 samples against the types.
- A48 runs in the measurement script and in a Vitest layout smoke at 360 px.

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
| Layout shift of a refresh that fails (the route answers 503 once) | under 0.01 |
| Layout shift of a refresh that turns the budget `null` (the budget read fails once) | under 0.01 |
| Long tasks over 50 ms during 3 refreshes | 0 |
| axe violations, loaded, both themes | 0 |
| Horizontal overflow at 360 px | 0 px |
| Health lazy chunk (minified, uncompressed) | under 60 KB |
| Entry chunk growth | at most 600 B |
| Sampler tick CPU, p95 over 360 ticks (backend timing in the script's log) | under 5 ms |
| Request middleware overhead per request (backend micro-benchmark) | under 20 microseconds |

The restart and second-process rows each add one line once in an unusual event; they are
outside the refresh budgets and their single shift is recorded, not budgeted.

---

## 10. Docs

HEALTH writes (HEALTH-D18):

- `docs/operations/health-backup.md`: a new section **The Health page** after "Health
  endpoints": what it shows, the verdict rule and why it is not a score, the section states,
  the check catalogue table (ids, severity, what holds, the dwell, what to do), the thresholds,
  "Since" versus "Noticed", process-local versus shared figures, what restarts empty, the
  restart and second-process lines, Demo mode, Copy diagnostics, what it never contains and
  that it is recorded as "Health diagnostics copied"; how the top bar pill differs (the pill
  covers the state store and the knowledge corpus and checks writes; the page checks everything
  and reads); that "Ask about this" explains the page but chat does not read the live figures in
  this release; the endpoints table gains `/api/health/runtime` and
  `/api/health/runtime/support` marked "authenticated, `settings:read`".
- `docs/administration/settings.md`: Health first under the `organization` group, with who sees
  which group and that an analyst's Organization group holds Health alone.
- `docs/administration/audit-log.md`: "Health diagnostics copied" beside the other view rows,
  coalesced per person for 10 minutes.
- `docs/reference/api.md`: the two routes, the `history` parameter, `503 health_unavailable`,
  the per-grant withholding, the check arguments and the audit row of the support route.
- `docs/reference/permissions.md`: Health needs `settings:read`, and the extra grants per group,
  field and check.
- `docs/operations/troubleshooting.md`: "Start with Settings, Health" at the top, and
  "Attach Copy diagnostics to a support request".
- The console map and knowledge corpus regenerated so chat's product help finds "Health" and
  answers the "Ask about this" question.

HEALTH hands REL (REL writes them into its files):

- **CHANGELOG** (`[Unreleased]`, Added): "A Health page in Settings, first in Organization:
  a Healthy, Degraded or Unhealthy verdict with its reasons and since when, a state for each
  part, and the server (with the API it serves), state store, log sources, AI and models,
  background work (with notification delivery), live updates, caches and audit trail behind it,
  with one hour and 24 hour trends. `GET /api/health/runtime` and `GET
  /api/health/runtime/support` (`settings:read`); Copy diagnostics gives a secret-free JSON
  summary for support and is recorded in the audit log as Health diagnostics copied."
- **CHANGELOG** (Changed): "The top bar's platform health popover says what it covers and links
  to the Health page."
- **AGENTS.md section 4:** one new feature router, `api/routes_health.py` (the count rises by
  one from 53, before LOGS' and HUNT's own); new modules `engine/runtime_health.py`,
  `engine/health_assess.py` and `models_health.py`; `audit/views.py` gains the recorder
  registry; the Console's `soc/health/**`, `lib/types-health.ts` and `lib/api-health.ts`.
- **`docs/TROUBLESHOOTING.md`:** one line at the top: "Open Settings, Health first: it names the
  failing part and since when, and Copy diagnostics gives support a summary without keys,
  addresses or names."
- **Known limitations (Version 0.2.1):** "Health's trends, model call, request, notification,
  live update, cache and audit write counts belong to the backend process that answers and
  start empty after a restart; with more than one backend process the page says so but does not
  combine them." "A Noticed time is when this process first saw a condition; after a restart it
  is the restart." "PostgreSQL store sizes are the planner's estimates; Elasticsearch store
  sizes in bytes are not measured." "Memory limits and processor quotas are read from Linux
  cgroups; elsewhere they read Not measured." "Model call and request latencies are approximate
  (the upper bound of a histogram bin)." "Health thresholds are fixed in this release." "Chat
  does not read the Health figures yet." "The top bar's status pill covers the state store and
  the knowledge corpus only; Settings, Health checks everything."
- **What's new highlight:** title "A Health page in Settings"; body "Open Settings, Health to
  see whether this deployment is healthy and why: a verdict with its reasons and since when, a
  state for each part, then the server, store, sources, AI, background work, live updates,
  caches and audit trail, with short trends. Copy diagnostics gives support a summary with no
  keys, addresses or names."; figure: the loaded page in dark.
- **Screenshots to take** (seeded Demo for layout, live Demo for model calls; and Demo off on
  the in-memory store for a Degraded example): `health-light.png`, `health-dark.png`
  (1440 px, loaded), `health-degraded-dark.png` (Demo off, `store_in_memory`),
  `health-phone-light.png` (390 px), `health-copy-dialog-light.png`, each with alt text
  describing the verdict, the strip and the visible groups.

---

## 11. Risks and open questions

| # | Risk or question | Recommended answer |
|---|---|---|
| R1 | The verdict cries wolf and operators learn to ignore it. | The dwell rules of 4.8.3 (two disjoint minutes for the loop, three of ten store probes, two failed polls, 60 s for receivers), notes that never change the verdict, and the precedence that reports one cause once. Thresholds documented; revisit with real deployments' readings before 0.3. |
| R2 | The gateway and request hooks sit on the hottest paths in the product. | Constant time, wrapped, after the work; A11 and A28 prove the call, the request and the ledger are unchanged; the measurement records the overhead (expected under 10 microseconds per model call and 20 per request). |
| R3 | Entry budget pressure from three packages at once. | 600 B cap for HEALTH, the scope sentence shortened first (HEALTH-D17); measured on the merged tree. |
| R4 | `settings:read` is held by every built-in role, so analysts see process figures and store sizes. | Accepted: `/api/diagnostics/health` already gives them the backend, loop lag and corpus counts; versions need `settings:manage`; spend, providers, workers, investigations, sources and audit keep their own grants, in titles too. A custom role without `settings:read` removes the page. |
| R5 | HUNT keeps its first row shape. | Health reads "Custom schedule" and never the raw string (HEALTH-D25); A30 fails on whichever side merges second if the agreed shape drifts. The orchestrator reconciles HUNT's 4.9.3 with section 7.5. |
| R6 | The `/proc` readers are Linux-only. | The shipped images are Linux; elsewhere fields read Not measured with a reason (A18). |
| R7 | The support summary leaks something a later change adds. | Every string field and key needs a declared pattern or the import-time test fails; the walk replaces anything that does not match; A23 injects hostile values into fields that are not dropped by construction. |
| R8 | The sampler now reads more inputs every tick. | All per-tick reads are in memory; the I/O reads run every 60 s through the route's caches; tick CPU budget under 5 ms p95 (9.4). |
| R9 | LOGS changes the limiter's field shape after its critique. | HEALTH reads the field only through one adapter in `routes_health.py` and a fixture from LOGS' exact field (A30); a change breaks that test, not the page. |
| Q1 | HUNT: the row shape and the next run time. | As section 7.5. HUNT's critique point 57 already asks for `next_run_at`. Health does not depend on it. |
| Q2 | Should Unhealthy notify someone? | Not in 0.2.1 (non-goal). A follow-up: a `health_unhealthy` notification trigger, off by default, through the existing dispatcher, using `assess()` in the sampler, with the dwell rules already in place. |
| Q3 | Should copying diagnostics be audited? | Closed: yes, one coalesced `health.support_copied` row per viewer per 10 minutes (HEALTH-D10). Reading the page stays unaudited. |
| Q4 | Should chat answer "is the app healthy?" from this data? | A follow-up for the chat tools' owner: an `app_health` read over `assess()` with the same grant filter; not in Round 20. "Ask about this" explains the page meanwhile (HEALTH-D34). |
| Q5 | A sixth Settings group ("System") for Health, Updates and releases, Storage and retention? | No: Round 5 fixed five groups and deep links rely on section ids, not groups. Health goes first in `organization`. |
| Q6 | Should the Agent health module move from Agent effectiveness into Health? | No: one home per figure (HEALTH-D15); Health links to it. |

---

## 12. Critique resolution

Every point of `CRITIQUE.md` was checked against the code on `92ace0fe` before acting. All 41
are resolved: the 14 majors in full, the 27 minors in the spec. Three resolutions adjust the
critique's wording for a stated reason (points 24, 25 and 29) and two hand a step to another
package's reviser because this package may not edit their files (points 21 and 22); none is
declined.

| # | Severity | Point | Verified | Resolution | Where |
|---|---|---|---|---|---|
| 1 | Major | "Since" was the time someone first looked | Yes: the first version's sampler assessed only process-local sections (old SPEC 5.6) | Resolved. Every check has `since_basis` (`data` from its record, `observed` from the sampler); the sampler now evaluates every section on every tick from in-memory inputs and refreshes the I/O inputs every 60 s through the route's caches; the Console prints "Since" or "Noticed"; test A9b with no viewer for an hour. | HEALTH-D6, HEALTH-D23, 4.8.2 (Since column), 5.1, 5.6, A9, A9b |
| 2 | Major | Server sentences carried UTC times | Yes (old SPEC 4.8 closing paragraph) | Resolved. Checks carry typed `args` (ISO times, seconds, bytes, fractions, closed tokens); the Console's `copy.ts` builds every title and detail in the viewer's zone; server sentences name "UTC" and serve API clients and the Help Center tests only; Vitest in Asia/Kolkata. | HEALTH-D26, 4.2 `HealthCheck`, 4.8.2 (Args column), A34, A35 |
| 3 | Major | Debouncing did not work as described | Yes, with a nuance: the lag p99 is over a sliding 60 s window (`backend/app/api/routes_diagnostics.py:150-153`, `:214-228`), so readings 10 s apart share 50 s; one stall alone does not lift the p99 of about 600 samples (it is the sixth largest), but a burst does and stays for six readings. The p95 of 10 store probes is the slowest probe. | Resolved. Loop checks need the reading now and the reading 60 s earlier (disjoint windows); `store_slow` needs 3 of the last 10 probes at or over 1,000 ms; a dwell table states input, cadence, rule, shortest onset to hold and clearing for every check; each rule tested with an injected clock. | HEALTH-D19, HEALTH-D27, 4.8.1, 4.8.3, A8 |
| 4 | Major | The second-process callout fired on every restart | Yes (old HEALTH-D13) | Resolved. A replaced id that stays is a restart: one sentence in the status panel ("This server restarted at {time}; ..."); only alternating ids within 5 minutes raise the second-process row; A42 covers both. | HEALTH-D13, 5.8, 6.3, A42 |
| 5 | Major | Audit and model call counters would mix the Demo's, the trial shadow's and the replay's writers | Yes: `state.audit` is the Demo's in Demo (`backend/app/state.py:1303-1305`); other writers at `demo_runtime.py:233`, `runbook_trial_shadow.py:388-541`, `replay/stack.py:527` | Resolved. The counter is an attribute set only on the real writer at its two construction sites (`backend/app/state.py:2225`, `:2238`); model call counters and their hour and day series are kept per Demo flag; A14 and A22. | HEALTH-D12, 4.10 items 1 and 4, 5.1, A14, A22 |
| 6 | Minor | The cache check promised a recovery that never happens | Yes: `connect()` runs once (`backend/app/cache.py:48-60`) | Resolved. Two forms, "never connected since start" (`connected` false) with the critique's detail sentence, and "errors in 15 minutes" (each call falls back for itself). | 4.2 `CacheReading`, 4.8.2 check 22, 6.5.7 |
| 7 | Minor | A process without background tasks would read Unhealthy | Yes (`backend/app/state.py:3792-3817`) | Resolved. `background_started` and the note `background_off`; `collection_stopped` suppressed and workers read Not started; the real sample is built with a running sampler. | HEALTH-D31, 4.8.2 check 35, 4.8.4, 8 Part 1 step 7, A6 |
| 8 | Minor | One fault raised two or three AI checks | Yes | Resolved. A provider check suppresses `model_errors_high`; `ai_not_ready` suppresses `provider_unauthenticated` for the same provider (also `store_unreachable` suppresses `store_slow` and `api_errors_high`). | 4.8.4, A4 |
| 9 | Minor | Disk thresholds made a small volume permanently Unhealthy | Yes | Resolved: "under 2%, or under 512 MiB and under 20%". | 4.8.1, check 6 |
| 10 | Minor | `chat_busy` reported a per-person refusal as the global limit | Yes (`backend/app/api/routes_chat.py:681`, `:683`) | Resolved. Refusals counted by reason; only `global` feeds `chat_busy`; per-person refusals are a figure on the Chat row. | 4.2 `ChatReading`, 4.10 item 6, check 39, 6.5.5, A16 |
| 11 | Minor | Underivable and missing states | Yes: `scheduler_health()` gives only `enabled`, `gated`, `running` (`backend/app/state.py:3092-3142`); receivers have `not_started`; migration has no `pending` | Resolved. One word, Running, for an enabled, ungated, live loop (no Waiting); `not_started` maps to Not started; `pending` dropped; a stated mapping from a scheduler row. | 4.2 `WorkerRow`, `SourceRow`, `SchemaMigrationReading`, 6.5.5 |
| 12 | Minor | Memory and processor readings | Yes | Resolved. The cgroup path comes from `/proc/self/cgroup` with a root fallback; the host load average is dropped; `memory.current` (v1 `memory.usage_in_bytes`) shown as a second line. | HEALTH-D5, 4.2 `ProcessMemory`, `ProcessCpu`, 5.3, A18 |
| 13 | Major | Check titles and details leaked figures another grant withholds | Yes: `GET /api/budget/status` withholds `spent`, `fraction` and `band` without `cost:view` (`backend/app/api/routes_models.py:1029`, `:1053-1059`) | Resolved. Every check declares its grant (the Grant column); a withheld problem gets its section's neutral title, no arguments and "Open {page} for the detail." only where the viewer may open it; withheld notes are removed; A3 scans the body for every withheld kind of figure. | HEALTH-D9, 4.2, 4.8.2, 5.5 step 5, A3 |
| 14 | Major | Cache families from raw key segments | Yes: notification keys start `tlsoc:notif:` (`backend/app/notifications/dispatch.py:222`, `:260`) | Resolved. A closed map (`enrich:` enrichment; `tlsoc:notif:dedup:` and `tlsoc:notif:rate:` notifications; else other); no raw segment stored or returned; A13 tests a colon-free key holding a domain. | HEALTH-D30, 4.2 `CacheFamily`, 4.10 item 3, A13 |
| 15 | Major | The support summary's final scan did not stop host names | Yes: the old alphabet admits dotted names | Resolved. Per-field patterns or closed sets on every string field and dictionary key, an import-time test for any field without one, keys checked as well as values, hostile values injected into fields not dropped by construction. | HEALTH-D11, 5.7, A23 |
| 16 | Minor | Exception text must never reach the page body | Yes (no test existed) | Resolved. Unknown reasons from a closed table; A23b makes every sub-read raise with a DSN, a URL and a host name and checks every role's body, the support summary and a `503` body. | HEALTH-D24, 4.11, 5.5, A23b |
| 17 | Minor | Library and interpreter versions went to every reader | Yes | Resolved. `libraries`, `python_version` and `python_implementation` need `settings:manage`; the support summary follows; restriction `runtime_versions`. | HEALTH-D9, 4.2, 4.4, 5.7, A2 |
| 18 | Minor | `ai.spend` should need what the Budget card needs | Yes (`backend/app/api/routes_models.py:1032-1036`, `:1053`) | Resolved. `ai.budget` (caps) needs `models:read`; `ai.budget.spend` needs `models:read` and `cost:view`; restrictions `budget` and `spend`. | 4.2 `BudgetReading`, `SpendFigures`, 4.4, 6.5.4, A3 |
| 19 | Minor | Decide Copy diagnostics' trail now | Yes | Resolved by auditing: one coalesced `health.support_copied` row per viewer per 10 minutes through a `ViewRecorder`, added to `event_categories.json` and its Console mirror; Q3 closed. | HEALTH-D10, HEALTH-D14, 4.3, 4.5, A31, 11 Q3 |
| 20 | Major | LOGS' read limiter counters were not shown | Yes (`logs/SPEC.md` 4.4, "HEALTH shows it") | Resolved. `SourceRow` gains reads granted, waited and refused (sum and per class), the table a Reads column, the group a Reads row, the note `source_reads_refused`; a fixture from LOGS' exact field (A30); merge order LOGS part 1 first. | HEALTH-D32, 4.2, 4.8.2 check 45, 6.5.3, 7.4, 7.5, A30 |
| 21 | Major | HUNT's daily review row did not fit the worker model | Yes (`hunt/SPEC.md` 4.9.3: `cadence` `"daily HH:MM {zone}"`, no `next_run_at`) | Resolved on HEALTH's side, with the request to HUNT recorded: the agreed shape (`cadence` `daily`, `local_time`, `zone`, `next_run_at`, `paused_reason` closed) is HEALTH's model; the first shape reads "Custom schedule" and never prints the raw string; the support summary carries `cadence` and `paused_reason` only; A30 and A49 render HUNT's exact rows. HUNT's spec is outside this package's folder, so the orchestrator reconciles HUNT's 4.9.3 with section 7.5 (HUNT's own critique point 57 already asks for `next_run_at`). | HEALTH-D25, 4.2 `WorkerRow`, 6.5.5, 7.5, A30, A49 |
| 22 | Minor | The merge order disagreed with the sibling specs | Yes | Resolved. HEALTH adopts LOGS part 1, then HUNT, then HEALTH, then CHATUI and REL. The `state.py` line in LOGS' table (which says HEALTH only reads it) is flagged in 7.5 for the LOGS reviser, since `logs/SPEC.md` is outside this package's folder. | 7.4, 7.5 |
| 23 | Minor | Generated files must be regenerated in each part | Yes (`webui/src/soc/components/ask-topics.ts:1-9`) | Resolved. Part 1 runs `npm run gen:types`; part 2 runs `npm run gen:console-map` and `scripts/build_app_knowledge.py`; integration regenerates once more. | 7.2, 7.4, 8 |
| 24 | Major | The page repeated itself and did not scan | Yes: the old strip repeated group rows; the section is about 54.5rem at 1440 px | Resolved. An eight-tile subsystem strip of state words and one context line each, tiles that move focus to their group, the state word in each group's title row, uptime only in Application, one column below 75rem, the static rows in a closed Details disclosure, tables first, and a mockup at 1440 and 390 px in both themes. One adjustment: the withheld tile reads "Hidden" with the context line "Not shown to your role", because the strip uses one numeral size for every tile and a four-word value would shrink all eight. | HEALTH-D28, 6.2, 6.4, 6.5, 6.15, `mockup/` |
| 25 | Major | Top bar "Healthy" and page "Degraded" meant different things | Yes (`webui/src/soc/AppShell.tsx:420-516`, `:1239`) | Resolved, with two adjustments. The popover keeps its title (the pill's state, which its accessible name already carries) and gains the scope sentence "This covers the state store and the knowledge corpus. Health in Settings checks everything else." plus "Open Health for every check"; a count ("{n} more") is not used, since a constant in the entry would drift as checks change. The page shows the pill's reading as the first State store row, Top bar status, with a help line that turns a disagreement into a diagnosis (reads work, writes refused). In Demo the desktop chip is not changed; the link is reachable from the phone sheet, the rail and the palette. The Help Center records the difference. | HEALTH-D33, 5.4, 6.5.2, 6.14, 10, A45 |
| 26 | Minor | Trends had no value; processor was easy to misread | Yes | Resolved. A "max {value}" label after each trend; processor reads "6% of 2 cores" from `capacity_fraction`. | 4.2 `ProcessCpu`, 6.5.1, 6.6 |
| 27 | Minor | "Ask about this" opened a chat that cannot read health | Yes (`webui/src/soc/pages/Settings.tsx:743`) | Resolved with the second option: the console map's `settings:health` question becomes "What does Settings › Organization › Health show, and what does each check mean?" through a one-entry override in the generator; the Help Center says chat does not read the live figures yet. | HEALTH-D34, 6.1, 10 |
| 28 | Minor | The verdict is a composite where diagnostics says it has none | Yes (`backend/app/api/routes_diagnostics.py:2125-2127`) | Resolved. HEALTH-D3 states why a three-word verdict is acceptable here and keeps Agent effectiveness free of it. | HEALTH-D3 |
| 29 | Minor | Several states had no copy | Yes | Resolved: copy for the Sources group without `sources:read`, the runtime without `models:read`, push only, `503 health_unavailable`, a planned update, no workers and no jobs. One adjustment: without `models:read` the runtime reads "No usable key" without "(open Models for the provider)", because such a viewer cannot open Models (the rule of HEALTH-D9). | 6.5.3, 6.5.4, 6.5.5, 6.8, A38, A39 |
| 30 | Minor | "Checked 10:42:05" had no zone | Yes (`webui/src/soc/components/TimeText.tsx:5-12`) | Resolved: `TimeText kind="event"` in the toolbar's Checked line. | 6.3 |
| 31 | Minor | Keyboard and screen reader gaps | Yes (`webui/src/soc/pages/settings/primitives.tsx:324-345`) | Resolved. "View" links carry the group's name as a hidden suffix; "Show {n} more notes" has `aria-expanded` and `aria-controls`; focus moves to the group container, which `SettingsGroup` already lets Health give `tabIndex={-1}` through its spread props, so the primitive is not edited. | 6.3, 6.9 |
| 32 | Minor | The phone layout covered only the sources table | Yes | Resolved. Workers become list rows; "Ask about this" stays on the title line and the controls sit in the toolbar row; trends at 72 by 20 under the value; mockup screenshots of the status panel with three problems and the Background group at 390 px. | 6.2, 6.10, 6.15 |
| 33 | Minor | Refreshes could shift the page | Yes | Resolved. Tiles are never removed ("Not measured" instead); a failed refresh changes the toolbar's Checked line instead of inserting a callout; the measurement adds a failing refresh and a refresh that turns the budget `null`, budget 0.01 each. The restart line and the second-process row may add one line once in an unusual event; that single shift is recorded, not budgeted. | 6.3, 6.4, 6.8, 9.4, A39 |
| 34 | Minor | The Settings metadata is not in the entry | Yes (`webui/src/soc/__tests__/bundle-first-paint.test.ts:372-393`) | Resolved. The 600 B covers the top bar sentence and link only; no keyword trimming; A47 keeps the metadata assertion. | HEALTH-D1, HEALTH-D17, A47 |
| 35 | Minor | Smaller facts | Yes, each | Resolved: `state.jobs` used, no new property; `offer()` returns whether it dropped and `publish` counts that; dropped view rows summed over every recorder through a registry (five today, HEALTH's sixth, any new one); `#/settings?s=general` (and `notifications`, `baseline`, `campaigns`) added to the links; HEALTH-D1 lists every `organization` section and says an analyst sees Health alone; tuner, baseline and campaign failures link to their pages; the jobs decode is timed and moved off the loop over 5 ms; the gateway note's strict and ordinary paths are stated. | HEALTH-D1, HEALTH-D7, 4.8.1, 4.8.2 check 20, 4.10 items 2, 5 and 10, A15, A31 |
| 36 | Major | Tests would not catch drift in the producers | Yes | Resolved. Producer contract tests through the real producers and LOGS' and HUNT's exact rows (A30); the restart (A42), Demo audit (A14), no viewer (A9b), viewer zone (A34) and grant (A3) cases; `tracemalloc` (A17); `rows` bounded to 50, failing first, with `rows_total`; the payload tested with 200 sources for every role (A26). | 4.2 `SourcesBlock`, 5.5, 9.1, 9.2 |
| 37 | Major | The API itself and notification delivery were missing | Yes (`backend/app/middleware/request_id.py:76-110`, `backend/app/notifications/dispatch.py:600-618`) | Resolved in scope. Request counters by status class with a latency histogram (live updates, chat stream and health routes excluded from what they must be), an API row with a trend, `api_errors_high`; notification sends and failures by channel type, a Notifications row, `notifications_failing`. | HEALTH-D29, 4.2 `ApiReading`, `NotificationsReading`, 4.8.2 checks 29 and 30, 4.10 items 8 and 9, A28, A29 |
| 38 | Minor | Name the cut line | Yes | Resolved: part 2 is P0 (a complete page), P1 (trends), P2 (Copy diagnostics, second-process logic, measurement), with the cut line stated. | 8 |
| 39 | Minor | The lines handed to REL were incomplete | Yes | Resolved: the router count (one more than 53, before LOGS' and HUNT's own, so REL computes the final figure), the new modules for AGENTS.md section 4, a `docs/TROUBLESHOOTING.md` line, and the known limitation for the pill and the page. | 10 |
| 40 | Minor | Unhealthy memory and disk needed an action | Yes | Resolved: "Restart the backend or raise its memory limit."; "Free space on the data volume or move job artifacts." | 4.8.2 checks 5 and 6 |
| 41 | Minor | HEALTH-D16 was fragile | Yes (`webui/src/soc/pages/Settings.tsx:563-571`, `:641-653`) | Resolved by keeping it in the safe form the critique allows: inside the `!prefs` early return, which runs after every hook, Health renders under the error without the rail; other sections get an "Open Health" line; A37 fails the preferences read with a working health route and asserts both render. Kept because a store that refuses reads is exactly when Health still answers and says why. | HEALTH-D16, 6.8, A37 |

The critique's "Points the build should keep" (one server-assembled read with a 5 s
single-flight cache and no side effects, the spies in A10, the gateway hook after the one ledger
write, unknowns listed apart, no new configuration, storage, topic or dependency) are kept.

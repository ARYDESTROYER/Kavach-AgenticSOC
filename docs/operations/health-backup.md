---
title: Health, backup, and restore
description: Monitor Agentic SOC health, capture release identity, and protect application state and secrets.
---

# Health, backup, and restore

Health checks answer different questions. Use the narrow endpoint that matches the
orchestrator decision you are making.

## Health endpoints

| Endpoint | Meaning | Expected use |
|---|---|---|
| `/api/health/live` | The process can serve requests | Restart/liveness probe |
| `/api/health/ready` | Agentic SOC can use the selected state store, including a bounded write-path probe | Traffic/readiness gate; returns 503 when unavailable |
| `/api/health` | Backward-compatible aggregate status used by the web UI | Human/UI summary |
| `/api/health/build-info` | Version, release channel, commit/build metadata, state backend, and OCSF version | Support and deployment inventory |
| `/api/health/runtime` | Authenticated, `settings:read`: the Health page's reading (verdict, checks, figures, trends) | The Health page; support |
| `/api/health/runtime/support` | Authenticated, `settings:read`: the secret-free Copy diagnostics summary | Support requests |

Readiness does not prove that every connector, model provider, enrichment service, or
notification channel is healthy. Use [the Health page](#the-health-page), source
health/coverage, provider tests, and notification tests for those dependencies.

### Subsystem degradation on `/api/health`

`status` reports state-store readiness only, and keeps that meaning for compatibility.
A subsystem that is impaired while the state store is fine is reported separately:

| Field | Meaning |
|---|---|
| `degraded` | At least one depended-on subsystem is impaired |
| `degraded_reasons` | Opaque codes naming each active degradation |

Current codes are `rag_corpus_empty`, `rag_projection_refused`,
`llm_provider_unauthenticated`, `llm_provider_quota_exhausted`, and
`llm_provider_unavailable`. `degraded` is a genuine product-level alarm: an empty
knowledge corpus means every investigation runs with no retrieved runbook passages, ATT&CK
or precedent context (the matched runbook's guidance still reaches the investigator from
the runbook library), and auto-close cannot fire. Alert on it.

This endpoint is **unauthenticated**, so it deliberately publishes codes only, never
corpus counts, source names, provider names, or detection posture. The
`settings:read`-gated `/api/diagnostics/health` carries that detail, including the
corpus-versus-source-history reconciliation and the last projection outcome. Both are
read-only and never trigger a projection or an embedding spend.

`/api/diagnostics/health` also carries two measurement blocks:

- `case_population` says when the case figures in the response were read: `read_at`,
  `age_seconds`, and `stale`, true while the last reading is shown and a new one is
  read. The all-time case figures are read at most once a minute.
- `event_loop` measures how late the backend's event loop runs a 100 ms timer:
  `worst_ms` and `p99_ms` over the last `window_seconds` (60), the `samples` measured,
  whether the timer is `running`, and a `reason` when there is no value yet. It is a
  measurement, never an alert. Sustained values of hundreds of milliseconds mean
  CPU-bound work is delaying chat streams, live updates and receivers.

It also reports the SQL schema migration (`state` of `ok`, `failed` or `not_applicable`,
with the statements to run when it failed); see
[Upgrades](upgrades.md#the-audit-id-column).

On PostgreSQL and SQLite, knowledge search ranks chunks from an in-memory copy of their
embeddings, rebuilt when the corpus changes and at least once a minute. The results are
the same as a full exact search, near ties included. With the pgvector extension
installed, a corpus too large for memory (more than 25 million stored numbers) is ranked
in the database. Without pgvector, search still works the same way.

A degradation raised by a genuinely empty corpus resolves automatically once the
underlying cause clears; see [background jobs](background-jobs.md) for the explicit
rebuild and [troubleshooting](troubleshooting.md) for the diagnosis order.

## The Health page

**Settings → Organization → Health** (`#/settings?s=health`) is a live reading of the
deployment you are signed in to: a verdict with its reasons and since when, a state for
each part, and the figures behind them. This section says what the page shows and, under
[What each check means](#what-each-check-means), what each check means and what to do about it. It needs `settings:read`, which every built-in role
holds, so an analyst's Organization group holds Health alone. The page reads; it never
restarts, clears or runs anything, and reading it writes nothing.

The page refreshes every 15 seconds while its tab is visible and stops while the tab is
hidden. **Hour** or **Day** picks the trend window (the last hour in 10 second points, or
the last 24 hours in 5 minute points); your choice is kept in this browser.

### The verdict

- **Unhealthy** when any check of severity Unhealthy holds;
- **Degraded** when any Degraded check holds and none is Unhealthy;
- **Healthy** otherwise.

<figure markdown="span">
[![The Health page of a fresh install in Settings, Organization: Degraded, 2 checks need attention. State is kept in memory, since the process started, with View, and Investigations cannot call a model, because there is no usable key for OpenAI, with Open Secret keys; one note says no cache server is configured. The strip below reads State store and AI and models Needs attention and the other six OK.](../assets/screenshots/health-degraded.webp) ](../assets/screenshots/health-degraded.webp)
<figcaption>Health on a fresh install with the state in memory and no model key.</figcaption>
</figure>

Notes never change the verdict. A figure that could not be read is listed apart, under
**Not measured**, and the sentence under the verdict says how many: "Every check that could
be run passed. 1 could not be measured." is not a clean bill of health. The verdict is three
words and no number, so it cannot be averaged or trended as a score; every word is backed
by the checks that produced it. Agent quality (the knowledge corpus composition, precedent
and auto-close health) stays on **Agent effectiveness**, which has no verdict.

Each problem shows its title, what it means, and when it started:

- **Since {time}**: the onset comes from a record (the first failed poll of a failing source,
  the first failed store probe, the process start for a condition that holds from start).
- **Noticed {time}**: when this backend process first saw the condition. After a restart
  it is the restart.

Every time is in your own zone, named after it, as everywhere in the Console.

### The subsystem strip and the groups

Under the status panel, one tile per part reads **OK**, **Needs attention**, **Failed**,
**Not measured** or **Hidden** (your role does not see that part), with its most telling
figure. Select a tile to jump to its group. Each group repeats its state in its title row
and says where its figures come from:

| Group | Scope | What it shows |
|---|---|---|
| Application | This process | Version and build, uptime, memory against the container limit, processor share of the cores it may use, event loop delay, the API this process serves (requests a minute, server errors, latency), open files, free space on the data volume, and (in Details) threads, tasks, peak memory, the Python runtime and libraries |
| State store | Shared by every process | What the top bar's pill reads, the backend, a read probe every 30 seconds, the response time, the database upgrade and the store size |
| Log sources and collection | Configuration shared; collection by this process | Whether collection runs, the source counts, events in 24 hours, reads turned away, and the sources table |
| AI and models | Calls by this process; budget from the shared ledger | Whether the investigation models can be called, provider failures, model calls and their latency by role, the circuit breaker, the AI budget and today's spend |
| Background work | Jobs shared; the rest by this process | The background workers (including the daily event review), jobs, running investigations, chat answers being written and notification delivery |
| Live updates | This process | Connected browsers, updates sent, dropped and disconnected in 15 minutes |
| Caches and enrichment | This process | The cache server, its hit rate by use, the memory cache and the enrichment providers |
| Audit trail | Writes by this process | Rows saved and failed writes by this server's own audit writer, and view rows that could not be saved |

Figures marked **This process** belong to the backend process that answered and start
again when it restarts; the trends start empty after a restart and read "Collecting since
{time}" until three points exist. After a restart the status sentence says so once.
When answers alternate between two backend processes, a warning row says so: the supported
runtime is one backend process.

Model call and request latencies are the upper bound of a histogram bin, so the page says
"about". PostgreSQL store sizes are the planner's estimates ("about"); Elasticsearch sizes
in bytes are not measured. Memory limits and processor quotas are read from the process's
Linux cgroup; elsewhere they read Not measured.

### Who sees what

The verdict, the part states and every problem's severity are visible to every reader of
the page, so nobody misses that the deployment is unhealthy. The detail follows the grant
of the page that already shows it: see [Permissions](../reference/permissions.md#health).
A problem whose detail your role does not see keeps a neutral title ("A background worker
needs attention") and points at the page that holds the detail when you may open it.
**Hidden for your role** at the end of the page lists what was withheld.

### In Demo mode

Sources, model calls and investigations are the Demo's; the AI budget and spend, the server,
store, API, cache, notifications and audit figures are the real server's, and the page says so.
The budget and spend rows read the real ledger because the daily budget never counts the Demo's
simulated calls; the Demo's simulated spend is on the Cost page. "State is kept in memory"
becomes a note, because the Demo always runs in memory.

### The top bar pill and the Health page

The top bar's status pill covers the state store and the knowledge corpus only, and also
checks that the store accepts writes. The Health page checks everything and reads. Its
**Top bar status** row under State store shows what the pill reads, computed from this page's
read probe: when the pill says the store is unreachable while this row says it answers, the
store accepts reads but refuses writes. The pill's popover says what it covers and links
**Open Health for every check** for a reader of Settings.

### Copy diagnostics

**Copy diagnostics** copies a JSON summary for a support request: ids, states, counts,
durations, versions and times only. It never holds a key, an address, a host name, a URL, a
source or user name, a case id, a time zone name or an error text; sources are numbered.
Every string in it is checked against the shape its field allows, and anything else is
replaced with `redacted` (the summary counts them). It withholds what the page withholds for
you and never carries a dollar figure. Copying is recorded in the audit log as **Health
diagnostics copied**, at most once per person every ten minutes. When the browser refuses
the clipboard, a dialog shows the text selected, to copy with the keyboard.

### Ask about this

"Ask about this" on Health asks the Help Center what the page shows and what each check
means. Chat does not read the live Health figures in this release.

### What each check means

Each check below is one line of the Health page's **Problems** or **Notes**: what it means,
when it holds and what to do about it. An **Unhealthy** check makes the verdict Unhealthy
and its part Failed; a **Degraded** check makes the verdict Degraded and its part Needs
attention; a **Note** never changes either. Thresholds are fixed in this release. A check
that reads a bursty signal holds only when the signal stays over its threshold across
separate readings, so one slow answer never changes the verdict. Hover or select the verdict,
a part's state word or a figure on the page for the same rule with that reading's numbers.

| Check | Severity | Holds when | What to do |
|---|---|---|---|
| The state store is not answering | Unhealthy | Two read probes in a row failed (30 seconds apart) | Check the store and its credentials; cases, audit rows and settings cannot be saved until it answers |
| The database upgrade did not finish | Unhealthy | The schema upgrade failed at start | Run the statements shown under State store, then restart the backend |
| Audit rows are not being saved | Unhealthy | 3 audit writes failed in 15 minutes and the newest failed | Check the state store |
| Log collection has stopped | Unhealthy | Polling is on, a pull source is enabled, and the collection loop is not running in two readings | Restart the backend |
| Memory is nearly used up | Unhealthy | Resident memory at 90% of the container limit | Restart the backend or raise its memory limit |
| The data volume is nearly full | Unhealthy | Under 2% free, or under 512 MiB and under 20% free | Free space on the data volume or move job artifacts |
| The server is stalling | Unhealthy | The event loop p99 at 2 s or more in two separate minutes | Restart the backend if it lasts |
| State is kept in memory | Degraded (a note in Demo mode) | The store is the in-memory client | Set the state backend to PostgreSQL or Elasticsearch |
| The state store is slow | Degraded | 3 of the last 10 probes took 1 s or more | Check the store's load and network |
| Investigations cannot call a model | Degraded | No usable key for the investigation models | Add a key in Secret keys |
| A model provider is rejecting its key | Degraded | Three calls in a row refused as unauthenticated | Check the key on Models |
| A model provider's quota is used up | Degraded | Three calls in a row refused for quota or rate limits | Check the provider plan |
| A model provider is not answering | Degraded | Three calls in a row failed | Check the provider's status and egress |
| Most model calls are failing | Degraded | At least 5 calls and half failed in 15 minutes | See the provider rows |
| The knowledge corpus is empty | Degraded | The knowledge corpus holds nothing | See Agent effectiveness |
| A knowledge rebuild was refused | Degraded | A rebuild would have emptied the corpus | See Agent effectiveness |
| Sources are failing to collect | Degraded | A pull source's last two polls failed | Open Sources for the reason |
| Sources have gone quiet | Degraded | No events for longer than the source's silence threshold | Open Sources |
| Receivers are restarting | Degraded | A push receiver retrying for 60 s | Open Sources |
| A background worker is failing | Degraded | Its last pass failed | Open its page (Auto-tuning, Baseline, Campaigns, Hunts, Jobs) |
| Today's AI budget is spent | Degraded | The daily budget blocks and is spent | Open Cost; it resets at 00:00 UTC |
| The cache server is not answering | Degraded | A cache server is set and never connected, or 3 errors in 15 minutes after a failed ping | Check the cache server; the backend uses its own memory meanwhile |
| Memory is running high | Degraded | Resident memory at 80% of the container limit | Watch it; raise the limit if it keeps climbing |
| The data volume is running low | Degraded | Under 10% and under 5 GiB free | Free space on the data volume |
| The server is slow to respond | Degraded | The event loop p99 at 250 ms or more in two separate minutes | Look for CPU-bound work |
| Open files are near the limit | Degraded | Open files at 80% of the soft limit | Raise the limit |
| Background jobs cannot be read | Degraded | Two reads of the jobs registry failed | Check the state store |
| Live updates are at capacity | Degraded | Browsers disconnected at the subscriber cap in 15 minutes | Close idle Console tabs |
| The API is returning server errors | Degraded | At least 20 requests and 5% server errors in 15 minutes | Read the backend's logs |
| Notifications are failing | Degraded | At least 2 sends and half failed in the last hour | Check the channels in Alerting & notifications |
| Demo mode is on | Note | Demo mode is on | |
| The kill switch is on | Note | Automated investigation is stopped | Advanced settings |
| Polling is off | Note | Pull sources are not collected | Data scope settings |
| Setup is not finished | Note | Collection and scheduled work wait for setup | |
| Background work is off in this process | Note | The process started without collection, receivers or schedulers | |
| No cache server is configured | Note | The cache lives in this server's memory | |
| AI spend has passed its warning share | Note | Today's spend is in the warning band | Open Cost |
| Event investigations reached their share | Note | Event clusters wait until tomorrow | Open Cost |
| Chat is at capacity | Note | The global chat limit was reached in 15 minutes | |
| Some live updates were dropped | Note | Slow browsers missed updates in 15 minutes | |
| Investigations are waiting for a slot | Note | The oldest queued run waited 10 minutes | Open Case Manager |
| Background jobs failed | Note | A job failed in the last 24 hours | Open Jobs |
| This build is not fully stamped | Note | Its commit or build time is unknown | Supervised updates refuse it |
| The circuit breaker is open | Note | A model key's breaker is open | Open Models |
| Reads from sources were turned away | Note | A source refused a read in the last hour | Open Sources |
| Background steps failed and were skipped | Note | A step allowed to fail failed in the last hour: reading event cases that wait for budget room, counting events dated in the future, or listing a source's indices for a rule filter. Work carried on and the step runs again on its next pass | Read the backend log |

This note never changes the verdict. A count that keeps growing while the backend runs means the
step fails each time it tries; read the backend log for its error.

## What to back up

- The selected `StateStore`: cases, audit, usage, configuration, cursors, users,
  sessions, knowledge, and feature KV documents.
- PostgreSQL roles/extensions and schema when using the standalone stack.
- The SQLite database file only after quiescing writes or using a consistent database
  backup mechanism.
- Agentic SOC-owned Elasticsearch indices and their templates when using ES state.
- Deployment configuration, CA material, JWT/MFA keys, and all external secrets in a
  separate protected secret backup.
- The exact application version, commit SHA, image digests, and Compose configuration.
- The application-job artifact directory/volume when retained ZIP exports are part of
  the recovery objective. Job metadata alone cannot recreate a pruned or missing ZIP.

Redis is an optimization/cache and is not the authoritative application backup.
Upstream logs remain in their source systems and require their own retention/backup.

### Case screenshots in the backup

Screenshots added to cases are stored in the `StateStore` with the rest of the
application state (the `case_files` key-value documents), so the database dump or
Elasticsearch snapshot above already contains them, and a restore brings them back with
their cases. Plan for the space they take: each image is at most 2 MiB after its
metadata is removed, plus a thumbnail of at most 48 KiB and 640 pixels a side; a case
holds at most 20 images and 20 MiB; the organisation holds at most 2 GiB in all (Demo
Mode and the in-memory store at most 5 images a case and 64 MiB). Backup time, backup
size and, on PostgreSQL, the updater's pre-update dump grow with them.

On Elasticsearch the image content field (`case_file_data`) is mapped `binary` in the
config index, so it is stored but not indexed. A new install creates the index with that
mapping; an upgraded install adds it when the backend starts. If the field was already
mapped as text (an image written before that start), or the mapping could not be added
(the backend logs a warning), uploads still work, but each image's base64 is also indexed
as text, which costs index space and indexing time until the config index is recreated
from a snapshot restore into a fresh index.

The server checks each image's structure and removes its metadata but never decodes its
pixels: PNG, JPEG and WebP only, by their magic bytes, at most 8,192 pixels a side and
40 megapixels. Every part it keeps besides the compressed image data and a colour
profile must have exactly the shape its format defines, so no other bytes ride along. A
crafted image aimed at a browser's image decoder is not detected; the type allowlist,
the structure check, the size limits, sign-in, the audit row and strict response headers
are the mitigations.

**Settings → Organization → Data export** submits a background job that can package all
records in its selected supported safe scopes into one verified server-assembled ZIP,
using either the archive or internal segmented walk,
but it is a support/analysis artifact, not a whole-application
backup. Its Knowledge scope preserves sanitized operator runbooks (and, for one release,
the stored documents of the two retired procedure lists, as they were stored) plus safe
bundled runbook metadata, but it omits credentials,
users/sessions, chat history, chat reports, collaboration state, raw upstream logs, and raw knowledge chunks,
and has no matching import/restore endpoint. Its Cases scope lists each case's
screenshots (id, type, size, dimensions, SHA-256, caption, filename, who added it and
when, and deletion) but never their image bytes, and its manifest says so. The ZIP manifest proves that the server
emitted each scope's starting count and verified the prepared artifact, not that the
client received it or that it is recoverable. Only exact Elasticsearch scopes are fixed
snapshots; PostgreSQL honestly reports a non-exact `bounded_at_start` view.
Segment cursors are signed and bound to the requesting operator, scope, and snapshot;
the server follows them and packages the envelopes into the one retained artifact.
Use the selected state backend's
consistent dump or snapshot mechanism for recovery.

The Jobs registry retains operational summaries, not a full copy of imported text or
selected case IDs. Artifacts are count-pruned after the newest 50 attachments and each
download re-verifies size/SHA-256. Download and independently retain an export needed
for recovery or evidence; an Inbox entry is not a backup.

The desired Storage & retention archive stage is also not a backup mechanism in
0.2.0. Glacier requires an independent immutable export, manifest, checksums, and a
tested restore path. Never transition an Elasticsearch snapshot-repository prefix to
Glacier; every repository object must remain directly readable by Elasticsearch.

## Backup procedure

1. Record build information and state-backend type.
2. Stop or quiesce ingestion for a consistency-sensitive backup.
3. Use the database/vendor-supported snapshot or dump mechanism.
4. Back up deployment secrets separately.
5. Encrypt, checksum, and retain the artifacts under access control.
6. Resume ingestion and confirm cursor/source coverage.

## Restore test

Restore into an isolated environment with the same application version. Supply secrets,
start the state dependency, then the backend, and verify readiness before the web UI.
Check users/login, settings, cases, audit, usage, knowledge, source cursors, and a
synthetic connector. Confirm that notification and model tests cannot reach production
destinations from the restore environment.

## Limitations

Agentic SOC 0.2 has no built-in backup scheduler or complete versioned database migration
framework. A successful dump is not sufficient evidence; test a full restore and retain
upstream data long enough to replay after failure.

See [Background jobs](background-jobs.md), [Upgrades](upgrades.md),
[Reset and recovery](../administration/reset.md), and [Troubleshooting](troubleshooting.md).

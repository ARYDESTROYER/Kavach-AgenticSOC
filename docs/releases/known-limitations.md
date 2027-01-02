---
title: Known limitations
description: Release gates and explicit operating constraints for Agentic SOC 0.2.1, and for the 0.2.2 candidate in Testing.
---

# Known limitations

This list is part of the product contract for Agentic SOC `0.2.1` and, if the exact
verified commit is published, its Stable artifacts, and for the `0.2.2` candidate in Testing,
whose entries are under [Version 0.2.2](#version-022). It distinguishes
release gates from documented beta constraints so a green unit-test suite is never
mistaken for release or production evidence.

## Release gates

### Repository protections require administrator verification

The canonical `Testing` and `main` branches exist, but the default branch, branch
protection, required checks, Pages source, and environment rules are GitHub repository
settings; the application source cannot enforce or attest to them. On 2026-11-27 the
default branch was still `Testing`; on 2026-12-02 it was `main` (maintainer action M1),
so a plain clone lands on Stable source.

**Required control:** require the fail-closed `CI passed` aggregate and reviewed
promotion into `main`, set Pages source to **GitHub Actions**, and protect the
`github-pages` environment as appropriate. Verify those settings before treating a
new commit or documentation deployment as accepted merely because its workflow ran.

### Project license (resolved in 0.2.0)

The maintainer chose the Apache License, Version 2.0. The verbatim text is `LICENSE` at
the repository root, with byte-identical copies in `backend/` and `updater/` for their
image build contexts. Each shipping image carries it at
`/usr/share/doc/agentic-soc/LICENSE` with the label
`org.opencontainers.image.licenses="Apache-2.0"`, and the backend package declares
`License-Expression: Apache-2.0`. Bundled fonts, Unicode data and the MITRE ATT&CK subset
keep their own terms; the README lists them under "Third-party notices".

### The repository was renamed, so the update trust root changed

The repository is now `ARYDESTROYER/Kavach-AgenticSOC`. From 0.2.0 on, that name is the
signing identity of every release plan, the GHCR namespace and the OCI source label. The
frozen Compose base (`deploy/docker-compose.agnostic.yml`) cannot change under updater
protocol 1, so it still defaults `AGENTIC_SOC_UPDATE_REPOSITORY` to the former name.

**Required control:** set
`AGENTIC_SOC_UPDATE_REPOSITORY=ARYDESTROYER/Kavach-AgenticSOC` in `.env` before running
`scripts/bootstrap-updater.sh`. The bootstrap refuses a missing line, the former name in
any letter case, and the new name in the wrong letter case, because the signing identity
is case-sensitive; it never edits `.env`. Artifacts of v0.1.12 and earlier stay valid
under the former identity and are not re-signed. GitHub does not redirect project Pages
after a rename, so old `arydestroyer.github.io/Agentic-Kibana/` links answer 404; the
public Help Center is `https://arydestroyer.github.io/Kavach-AgenticSOC/`. A saved
**Updates & releases** preference that names the former repository reads as the new one;
a fork is kept.

### Signed update acceptance is external to local unit tests

The updater protocol, release plan, signature verification, rollback state machine,
and reference Compose contracts have offline coverage. That does not prove the exact
published `v0.2.1` images and signed assets work through a real PostgreSQL Compose
upgrade, interruption, cancellation, automatic rollback, and post-success rollback, nor that
a supervisor installed by 0.2.0 replaces itself correctly on the Console update to 0.2.1.

**Required control:** after the exact accepted `main` commit passes remote CI, publish
the immutable tag artifacts, then run the documented isolated signed-update acceptance
matrix against those public digests before enabling the Console update action for a
supported deployment. Keep the action fail-closed until that evidence exists.

## Priority beta limitations

The following constraints limit reproducibility, durability, topology, or stronger
production claims. They remain explicit engineering priorities, but they are not all
automatic blockers to publishing a clearly labelled beta release within its stated
support boundary.

### Published release inputs are not fully reproducible

The immutable Stable-tag workflow now requires the annotated `vX.Y.Z` tag to resolve
to the exact accepted `main` commit and pass the fail-closed CI aggregate. It builds
multi-architecture backend, Web, and updater images once, publishes exact GHCR
digests, emits SBOM/provenance attestations, signs every image and the declarative
upgrade plan with the tag-bound GitHub Actions identity, and attaches the plan and
Sigstore bundle to the GitHub Release.

Transitive Python resolution and container base images are not yet locked by reviewed
hash/digest constraints. An attempt that fails before an exact draft contains its
canonical plan can therefore resolve different upstream inputs when rerun. The draft
is not public: the workflow stages both assets, downloads and byte-compares them, and
verifies the signature before publishing it in one transition. A rerun may clean an
interrupted `starter` upload or resume an exact tag/SHA draft, but never changes a
published release. A complete plan pins the resulting application images exactly; a
partial published asset set fails closed and requires a new patch release, and the plan
does not prove its transitive inputs reproducible.

**Required change:** generate reviewed hash-locked Python constraints, pin every base
image and tool action by immutable digest or commit with an update policy, record and
compare a complete materials manifest, then prove reproducible rebuilds before making
that stronger claim.

### Push receipt is not durable

Receivers currently normalise and process a batch in the backend process. Processing
errors propagate so retry-capable transports can avoid acknowledging failed work,
but there is no transactional receipt/inbox committed before correlation.

Consequences:

- a process or host loss inside the receipt/processing window can lose an HTTP or
  lossy-syslog event;
- there is no durable poison-event ledger or replay control;
- queue acknowledgement behaviour must be certified per adapter;
- receipt lag and oldest-unprocessed age cannot be measured centrally.

**Required change:** durable receipt + idempotency key + outbox, acknowledge only
after receipt commit, retry workers, and a bounded dead-letter/replay workflow.

### Receiver checkpoints are not uniformly durable

Durable brokers retain acknowledged offsets, and the ES-compatible pull path now has
a persisted cursor. Kinesis sequences and S3/GCS/Azure object markers now persist
through the configured StateStore after successful processing. Local-file byte
offsets and the default Event Hubs checkpoint path remain process-local. Restart can
therefore replay or miss file data depending on start settings, while Event Hubs
durability depends on wiring a supported checkpoint store.

**Required change:** persist per-source/partition/object/file checkpoints only after
durable receipt, or require a native durable consumer/checkpoint store. Test crash and
restart at every boundary, object overwrite/late arrival, file rotation, broker
rebalance/reshard, and checkpoint corruption. Publish the actual guarantee per
connector rather than one umbrella “durable” claim.

### Dynamic secrets do not survive restart

Per-source, notification, SSO, and locally registered model secrets entered through
the UI/API live in process memory. Their configured field names may persist, but the
values disappear when the backend restarts.

**Required change:** integrate a supported secret manager or encrypted secret store
with rotation, versioning, audit, and explicit backup/restore semantics. Environment
variables are a temporary boot-time path, not a complete multi-source lifecycle.

### No versioned database migrations

SQL state uses idempotent `create_all` and shared KV documents. There is no Alembic
or equivalent ordered schema/data migration ledger, compatibility gate, or downgrade
plan.

**Required change:** version every persisted schema and data transform; test clean
install, forward upgrade, backup/restore, interrupted migration, and supported
rollback for PostgreSQL. SQLite may remain a single-node evaluation profile.

### Open-case identity is too entity-centric

Configured sources now scope the active signature by source, so the same entity from
source A and source B creates distinct cases that the related-case/campaign layer can
link. Within one source, however, identity is still essentially
`(source_id, entity_type, entity_value)`. While a case remains open, a later and
potentially unrelated rule family or distant episode on the same user, host, or
address can attach to it. The legacy unconfigured path remains entity-only. This can
over-merge distinct stories and distort evidence, risk, ownership, and timing.

**Required change:** version the case-signature policy and add a bounded incident
episode or strong native lineage within each source. Keep deterministic
event/detection idempotency separate from the decision to attach, relate, or open a
new case. Add tests for retries of one incident, distinct rules on the same entity,
NAT/shared IPs, distant/reopened activity, legacy migration, and cross-source
related-but-not-merged cases.

## Version 0.2.2

These entries describe what the 0.2.2 Testing candidate changes, listed in the `[Unreleased]`
section of the changelog until the release is cut. The 0.2.1 entries below still hold unless an
entry here says otherwise.

### Similar description cannot be chosen, and a misleading pick Rules makes remains

Rules stays the default, and Weighted score and AI picks from a shortlist can be chosen. Similar
description is built and shown in Settings and in Compare methods but cannot be chosen in this
release. On a second set of 103 test cases, written by an agent that saw only the test brief and
none of the code, it chose better than Rules but not by the margin set before testing: on the
cases that rename a vendor's rule or that a built-in runbook fits, its first choice was
acceptable on 93.3 percent, against Rules' 56.7 percent and a bar of Rules plus 40 points. A
stored choice of it reads Rules, a settings change that names it is refused, and Compare methods
still shows what it would choose, at no cost.

On one of those cases, a Suricata alert for a command and control callback, every method guides
the investigator with a runbook that would mislead it: the built-in Scanning and reconnaissance
runbook names the rule `suricata`, so Rules attaches it to that alert as an exact match, and
every other method guides with an exact match where one exists. The quality bar allows no
guided pick of a misleading runbook, but it leaves out one that Rules makes too on the same
case, and that is what lets Weighted score and AI picks be chosen. That rule was set after the
second set of test cases was read, against the rule that thresholds are fixed before results are
seen. A live comparison of the methods on your own cases, run beside the normal investigation as
a runbook trial is, is not built.

**Required change:** none for operators. Dropping `suricata` from the built-in runbook changes
what Rules picks, so it is on the roadmap, with a further independent set of test cases.

### Compare methods reads older cases as not recorded

The selection facts a method compares (the rule names, techniques and description the selection
read) are recorded for each case investigated from 0.2.2 on. A case created before the upgrade
has none, so Compare methods counts it as not recorded and **Why this runbook** says how its
runbook was chosen without them. A full save of a case by 0.2.0, after a rollback, drops them
too. In Demo Mode, Compare methods compares on the built-in runbooks as they ship and says so.

**Required change:** none; the facts fill in as new cases are investigated.

### Runbook selection timings

Every design target of the runbook selection is met on an idle machine: a case's selection by
every method's code path reads about 2 ms at the median and about 3 ms at the 95th percentile
(its target is 4 ms), Rules alone under 1 ms, Settings Compare over 500 cases about 1.5 s
against its 3 s target and the match preview over 500 cases about 1.2 s against 2.5 s. Two
readings remain.

- **Under definition churn**, when every runbook is new for each case (as when runbooks are
  edited between cases), every method's code path reads about the same as before the selection
  caches at the median and from about the same to about 13 percent higher at the 95th
  percentile, and Rules alone about 11 to 16 percent higher at the 95th percentile, with a few
  more full garbage collections in the calls. The range covers two idle hours whose readings
  overlap, so neither settles it alone. Warm and decoded again selection and every design target
  are unaffected, and no selection output changes.
- **During a 500 case preview** the measuring process's event loop pauses for about 100 to 194
  ms. The pause is one full pass of the garbage collector over the process heap, not the
  selection's own work; the code before this release's selection caches read about the same in
  one idle hour (109 to 177 ms) and lower in another (106 to 121 ms, where this release read
  above it in six of nine rounds).

A person meets these readings in Settings Compare, in a match preview under another method, and
in a case's selection under Weighted score or AI picks from a shortlist; AI picks' model call on
a close call is not in them.

**Required change:** none; freezing the objects made at start-up, so that the collector skips
them, is on the roadmap.

### Pushed events and mapped severity values never read Informational

A pushed event is stored at the score of its OCSF level, so the lowest it reads is Low, and a
severity value mapped below Low reads Low too. On a severity ladder of 10, CEF 0 and 1 read Low,
2 and 3 Medium, 4 to 6 High and 7 to 10 Critical: CEF 7 and 8, High on the CEF scale, read
Critical, and CEF 4 to 6 fire the default routing severity signal; on that ladder raw 0, 2, 4
and 7 read one band higher than a pull source's same raw value. The Check Point preset reads its
numbers by the CEF scale's names, so 9 and 10, Very-High on that scale, read Critical. A push
source's ladder maximum is applied once, when the record is read, so a raw value above it is
clamped there, with no "out of range" reading on the case and no log line (pull sources keep
both). See [Severity is read once](../sources/presets.md#severity-is-read-once).

**Required change:** none; storing a pushed event's projected value, so that a mapped value can
read Informational, is on the roadmap.

### A source that holds both severity values and a ladder maximum

This release refuses a source that would hold both (`422 source_severity_map_invalid`). A source
an earlier version saved with both, such as one given a ladder maximum while rolled back to
0.2.0, is left as it is and reads by its severity values: while it holds them its ladder maximum
is ignored wherever a level is read, and the Severity section says so and offers **Clear**. The
events it stored before this build keep the level they were stored at (every event Critical on a
small ladder), and nothing rewrites the stored pair or repairs it on load. There is no editor
for severity values in the Console: a preset sets them, and **Remove** clears them.

**Required change:** clear the held ladder maximum, or remove the severity values, from the
source page.

### Polling trusts this server's clock

Each poll of an Elasticsearch source reads up to this server's present time, so a server clock
that runs behind delays every event by as much. A read position an earlier version moved into
the future is not rewound: that feed resumes when the time passes it, and **Poll preview** warns
meanwhile. The counts of events polling holds back are process memory, empty after a restart
until the next count. The source page's held-back row is drawn only when a poll counted more
than none, so when a count overflowed before it found one there is nothing on the page while
**Future-dated events** (C24) says some may be held. A carve-out pattern an index wildcard
cannot express is dropped after the read, so counts may include it, and a feed rule scope whose
pattern an index wildcard cannot express names its indices in the audited query text, which can
then be cut at 4,000 characters. Rows and rule breakdowns keep the rule the source's mapping
gives, though a rule filter also matches a feed's own rule field.

**Required change:** keep time synchronisation on for this server.

### A background step that keeps failing is a Health note

A background step that fails on every attempt and is skipped reads as the Health note
`steps_skipped`, the 46th check, which never changes the verdict: while the note is held the
verdict can still read "Every check passed" and the Background work tile OK.

**Required change:** read the Health notes as well as the verdict.

### Presets that are held, and what the presets map

Ten presets are held, each with its reason in the catalogue: Palo Alto Networks CEF (the vendor
publishes CEF formats only up to PAN-OS 10.0), the CrowdStrike Falcon SIEM Connector, GitHub
audit log streaming, stock HTTP Event Collector senders, the OpenTelemetry Collector, AWS VPC
Flow Logs, PAN-OS default CSV, CrowdStrike Falcon Data Replicator, Okta event hooks and Cisco
ASA with fields. The HTTP Event Collector connector has no `/services/collector` address, so
Splunk forwarders and the Fluent Bit `splunk` output cannot send to it. Of the sixteen presets:
S3 list mode can miss files a service names out of order; a CloudTrail `eventID` is not the
event's identity; a GuardDuty update adds nothing to its case; the Entra ID, Defender XDR and
GuardDuty mappings cover common records only; Cisco ASA over UDP can lose messages while the
backend restarts and is message only; the Windows preset's evidence list is a copy of the global
list when the source is created. Suricata rates priority 1 as the most severe, so a Suricata
source reads its priority as the band of its name only with the preset's severity values. A
syslog preset needs its port published in a Compose override, applied again after each
supervised update. The Add flow with a preset cannot be tried in Demo Mode, where Browse
connectors shows the catalogue and each preset's preview. A connector manifest without
`read_support` reads as readable.

**Required change:** none; see [Vendor presets](../sources/presets.md). The held presets and
their follow ups are on the roadmap.

### A pushed record without a readable time is dated by its arrival

A pushed record whose own time cannot be read takes the time in the message, the queue's time or
the time it arrived, in that order, so a late delivery can be dated late. When a rule-only
record (no address, user or host) is delivered again after the correlation look-back window or a
restart, the retry can fall into another five minute rule bucket and open a second case holding
the same event id (webhook, HTTP Event Collector, SQS raw, RabbitMQ, NATS, MQTT, Redis Streams,
file and syslog; queues that carry a transport time are not affected). Rule clusters of such
records that shared one bucket at epoch 0 before the upgrade start new cases after it.

**Required change:** none; an event id lookup before a case opens is on the roadmap.

### Key guides are drawings, checked by date

The key guides draw where things are on the vendor's screen, never vendor screenshots, and each
says when it was checked; vendor screens change. No vendor logo ships either: the catalogue
shows category marks drawn for this product. The OpenSearch and Wazuh guides wait for a read
path (see [OpenSearch and the Wazuh indexer cannot be read
yet](#opensearch-and-the-wazuh-indexer-cannot-be-read-yet)), and the single sign-on guides wait
for a later round. A guide's pictures show beside its steps from a 38rem panel and behind **See
the picture** below it (phones, narrow windows), and they come from the Help Center bundle, so a
deployment without the bundle shows the steps and a line for the missing picture. The guides,
like the tours, were not checked with a screen reader in the sandbox.

**Required change:** none.

### abuse.ch, Teams and other key limits

An abuse.ch lookup that gets no answer (a wrong or revoked key, an outage) is a neutral result
marked `no_answer` and is cached like any result, so a corrected key shows on new lookups first.
The frozen updater base's Compose file still calls the three abuse.ch lookups keyless in a
comment. Teams renders a Markdown subset in both message formats, so a log-derived value can
show as a link, as before this release, and the older Teams message card stays selectable until
a tenant check. A key saved in the Console lasts until the backend restarts, and while one
differs from `.env` the Console installs no update. The queue consumer defaults keep their
compatibility names.

**Required change:** none; save the abuse.ch key in `.env` (`TLSOC_ABUSECH_AUTH_KEY`) to keep it
across restarts.

### The frozen Compose file still names OpenSearch and Wazuh as pull sources

A comment near the top of `deploy/docker-compose.agnostic.yml` still says "Pull sources today:
Elasticsearch / OpenSearch / Wazuh", while this backend reads Elasticsearch only (see [OpenSearch
and the Wazuh indexer cannot be read yet](#opensearch-and-the-wazuh-indexer-cannot-be-read-yet)).
Updater protocol 1 freezes that file's bytes (`deploy/update-base-v1.sha256`), so the comment
stays until the next updater base protocol, as does the file's comment on the abuse.ch lookups.

**Required change:** none; the connector catalogue, the connection form and `GET /api/connectors`
say which connectors this backend reads.

### Starting a runbook in trial

Start runbook starts a runbook's published version and says which version is in trial; the trial
version itself cannot be started by hand. A person without `runbooks:manage` or
`runbooks:publish` does not see a runbook in trial that was never published. The seeded Demo has
no published runbook with a later version in trial, so the line naming the version in trial does
not show there. A publisher's Start runbook list reads the stored document of each runbook in
trial with no published version once per call (about 20 ms for an 11.7 MB document); an
analyst's reads none.

**Required change:** none; starting a trial version by hand is on the roadmap.

### Guided tours have bounds

A tour cannot be opened from a link. On a phone a step whose target lives in the navigation menu
points at the menu button instead, or is left out. The triage tour opens the first case in the
queue when none is open. Accounts that existed before 0.2.2 are not offered a tour (every tour
stays in the Help Center, search and page help); the offer shows at most three times, once per
browser tab, and after the setup wizard it waits for the next page load. Two tabs finishing
tours at the same instant can still race. The tours were not checked with a screen reader in the
sandbox. The lazy chunk that holds the tour engine and the seven tours is 40,801 B on the
integrated build (40,626 B when the sign-off accepted it) against its 34,000 B design target; it
loads only when a tour starts.

**Required change:** none; tour links, a checklist for administrators and tours for Settings and
Analytics are on the roadmap.

### Loading has a few bounds

Where a page's first waiting region starts below the fold (the Runbooks list on a phone), no
ring is on screen until it is scrolled to. The Cyber Defence Center counts as ready only when
its posture figures land; in one paired run it read ready later than before (209 against 148
ms), while the medians of three runs overlap (168 against 180 ms). The route outline has four shapes, so a page whose top band differs (Audit log's
filters, Metrics' tabs) draws its first frame a few pixels from where the page lands, and it
shows a figures strip on the strip pages even for a viewer whose grants leave the strip out,
until the page replaces it with its notice.

**Required change:** none.

### Case facts, states and pages

In the seeded Demo no open case has a human response, so every open Critical and High row in the
Case Manager queue shows the edge bar until someone acknowledges it. Chat answer tables still
show a case's verdict as a chip. A process started without background work shows Not started on
Health and Stopped on Jobs and Auto-tuning for the same worker, and a worker error recorded
outside a pass reads Running there, with the error text beside it. Below a 44rem case pane the
header's risk shows its figure without the band word. The chat catch-up label and the starter
cards stay in the operator's zone, named, not the viewer's. A source name longer than the room
left still truncates in the Logs table, where its whole name is in the strip and the cell's
title. Settings form sections keep the 44rem measure, so at 1920 px **Ask about this** and the
save bar end about 650 px past the form groups. On a 390 px phone the version badge takes about
a quarter of the top bar.

**Required change:** none.

### The Help Center findings of 0.2.1 are still open

The two Help Center accessibility findings under Version 0.2.1 below (figure links without a
name on the What's new page, and light grey text below 4.5:1) still hold in this candidate. Their
fix, with axe added to the release walk's Help Center checks, is planned for 0.2.2 and is not
built yet.

**Required change:** none yet.

### Rolling back after 0.2.2

Every field 0.2.2 stores is additive. The rollback lane boots the pinned 0.2.0 on data this
build wrote: 0.2.0's full save of a case drops its selection facts, which then read not
recorded; it keeps the `runbooks.selection` block, compares a `pattern:` rule as a literal (so a
runbook named by patterns does not match there) and keeps a Teams channel's `payload_format`.
From 0.2.1's code, a rollback to 0.2.1 sends the older message card to every Teams channel, runs
the abuse.ch lookups keyless again, stops applying a push source's records list, severity values
and the time chain (so a push source with a ladder maximum reads its events as Critical again)
and no longer bounds a poll at its start. See [Rolling back from
0.2.2](../operations/upgrades.md#rolling-back-from-022).

**Required change:** none; 0.2.0 and 0.2.1 cannot be changed.

## Version 0.2.1

These entries describe what 0.2.1 changes, listed in the `[0.2.1]` section of the
changelog.

### Rolling back to 0.2.0 after the runbook limits grew

Runbook fields and the investigator guidance limit grew in this release, and every change
is additive: 0.2.0 reads every runbook and every run on a case that this release writes.
After an image-only rollback to 0.2.0:

- **Published runbooks over 3,000 characters of investigator guidance stop guiding the
  AI.** 0.2.0's limit is fixed at 3,000 characters. It keeps the
  `runbooks.investigator_guidance_max_chars` setting in the stored preferences (it keeps
  preference keys it does not know) but does not read it, so the investigator is not
  given such a version. People still see and run it.
- **Large writes are refused.** 0.2.0 refuses a library write once a runbook's stored
  history is over 2 MiB, and a step change once a case's runbook runs are over 1 MiB
  (this release allows 20 MiB and 10 MiB).
- **Long text cannot be edited.** A step note over 4,000 characters or a reason over 500
  stays readable but cannot be saved again on 0.2.0. A draft with more than 40 steps or
  Markdown over 64 KiB cannot be saved there, and a version with a field over 0.2.0's
  field limits, or over 3,000 characters of investigator guidance, cannot be submitted or
  published there.
- **Progress chips can lag after the return.** This release keeps a small progress
  summary beside each case's runs, which the case queue reads. 0.2.0 does not write it,
  so back on this release a case whose run changed on 0.2.0 shows its earlier progress
  chip until its runbook changes again. The run itself is always read from the case's
  runs.
- **Trials stop.** 0.2.0 has no trials: it neither reads nor writes the `runbook_trials`
  namespace, so nothing is sampled or spent while it runs, and a version in trial reads
  In review there.
- **The review reason is lost.** 0.2.0 drops the reason each auto-close review entry was
  picked for when it saves the review ledger, so back on this release a review a trial
  asked for counts as a random one.

**Required change:** none; 0.2.0 cannot be changed. Shorten long text before a planned
rollback, or edit it after the return.

### Rolling back to 0.2.0 after Round 19

Round 19's storage is additive too, but 0.2.0 does not know its routing, its key binding or
its new case fields. After an image-only rollback to 0.2.0:

- **Every feed routes on the routing score again.** 0.2.0 keeps the `events_routing` block
  and `budget.events_share` in the stored preferences but does not read them, so feeds
  declared as Events go back to the Round 10 gate and the events share no longer holds event
  investigations.
- **Open Event activity rejoins Active.** 0.2.0 does not know `origin_role`, so open Event
  activity candidates appear in Active, on the SLA figures and in the attention queue. A
  case it saves again loses `origin_role`, `member_count`, `member_event_millis`,
  `member_floor_millis` and `routing`; back on this release such a case reads like one from
  before the upgrade until its next event-born attach.
- **Keys are no longer bound to their address.** A source with its own URL and no key of its
  own falls back to the deployment's read key again, a source whose settings cannot be used
  reads the deployment's cluster again, and the too-powerful key refusal and the key checks
  stop while 0.2.0 runs.
- **Test reports and Appearance choices are ignored.** 0.2.0 neither reads nor writes the
  `source_tests` namespace. It keeps the Appearance keys `table_density` and `time_zone` (it
  keeps personal preference entries it does not know) but does not read them, and the Audit
  log's times return to its own UTC default.

**Required change:** none; 0.2.0 cannot be changed. Run **Test now** on each source after
the return.

### Rolling back to 0.2.0

The N to N-1 rollback lane (`scripts/rollback_lane.py`) boots 0.2.0, the release pinned in
`scripts/rollback_previous_release.json` with its forward contract, on PostgreSQL data this
release wrote, then this release again. On the integrated 0.2.1 tree, on 2026-12-17, both of
its scenarios passed on a PostgreSQL 16 server. What it proves after an image-only rollback to
0.2.0 and the return:

- **0.2.0 boots healthy on this release's data** and serves the knowledge corpus; it keeps
  data it does not know (a job of an unknown kind, unknown preference keys, a newer corpus).
- **Kept through 0.2.0's own saves:** the auto-close review grade's marker, recorded risk
  inputs, ledger rates, the second-factor lockout counter, the What's new marker, the raised
  investigator guidance limit (so a long Published runbook still guides the investigator),
  the `events_routing` choices, a stored Test connection report, a daily event review report
  with its `hunt_run` job row, and the review's plan (`hunting`), because 0.2.0 keeps
  preference keys it does not model.
- **Dropped by 0.2.0's full save of a case:** the Event activity fields (`member_count` reads
  the retained list, 5 rather than 1,250 in the lane; the origin and the routing record read
  "not recorded").

Two more follow from 0.2.0's code and are not planted by the lane: the `investigator_logs`
block survives by the same preference rule, and a case 0.2.0 saves loses its findings'
`event_refs`, `read_refs` and `queries`, because 0.2.0's evidence model does not define them.
While 0.2.0 runs, no daily event review runs, the Hunts and Health pages are absent,
investigations read with 0.2.0's own access, without the audit row written before each read
or the shared read limit, and the `hunts`, `source_tests` and `runbook_trials` namespaces are left as they are.
The rollbacks after the runbook limits grew and after Round 19 are described above.

**Required change:** none; 0.2.0 cannot be changed. Turn the daily event review off before a
planned rollback so no run starts during it, and run **Test now** on each source after the
return. The image-level rollback rehearsal on a Docker host stays a maintainer action (M5).

### Runbook trials measure the AI investigation, not people

A [runbook trial](../intelligence/runbooks.md#trials) compares two AI investigations of the
same case: the normal one and one with the version in trial. It has no randomised human arm.
The **People** column shows how people classified the cases the normal investigation sent
to them and how often each AI path matched their call, but people saw those cases after the
normal investigation, so it is labelled "Comparison, not cause". Whether people work a case
faster or better with the runbook's steps is measured only after the version is published.

A trial's separate investigations run in the backend process: a restart leaves a case that
was being investigated out of the comparison ("Lost when the server restarted"), and Demo Mode pauses
real trials while it is on.

**Required change:** none.

### A long investigation can reach the token cap at the guidance limit

Every 1,000 characters of investigator guidance adds about 250 tokens to each model step of
an investigation, and the per-case cap `caps.max_tokens` is 20,000 by default. A five-step
investigation that retrieves many knowledge passages can reach that cap even with guidance
at or under the limit, and the investigator then stops and sends the case to a person.

**Required change:** raise `caps.max_tokens` with a higher guidance limit (see
[Runbooks](../intelligence/runbooks.md#limits)). A later release may scale the cap with
the limit.

### A trial's separate investigation reads the guidance, not the version's own passages

The separate investigation of a trial searches the knowledge corpus without the trialled
runbook's Published passages, and does not add the passages of the version in trial,
because that would need embedding spend. It reads the version's guidance text only, so a
trial measures the guidance, not how the version would be retrieved once published.

**Required change:** none.

### The Demo trial's costs are simulated

In Demo Mode the Trial view shows simulated spend. The seeded records of the Demo's trial
cost nothing on the trial side, and the normal investigation keeps each seeded case's
simulated cost. Most of the cases the Demo trial pairs carry no recorded cost, so both
median costs read $0.0000. A separate investigation the Demo runs on a new Demo case calls the Demo's
mock model, which is never billed, and is priced at the Demo's fixed simulated rate. The
cost rows and the spend so far on the Demo's Trial view say nothing about what a real
trial spends.

**Required change:** none.

### Some figures in a trial's sampled cases have no explanation

Every figure in a trial's reading and its tables explains itself on hover or click, but the
sampled cases table lists each case's number, dates, rule and recorded cost as they are,
with no explanation.

**Required change:** none.

### The Audit log shows a trial's reading under row-level scope

The Audit log has no row-level data scope. The `runbook.trial_stopped` row of a trial, and
the `runbook.published` row of a version published from one, carry the trial's evidence:
its reading, the paired count, the disagreement counts, the cases waiting and the
trial-only missed threats. A person under row-level data scope who holds `audit:view` (the
SOC manager role does) can read there a reading the Trial view hides from them, as they can
already read each case's decision rows.

**Required change:** none; grant `audit:view` only to people who may see every case.

### A sampled case that is gone counts as waiting

A trial reads each sampled case when it builds its reading. A case the store no longer
holds (removed outside Agentic SOC) counts as waiting for a classification, and both of
its answers stay hidden. When the two investigations disagreed on it, it counts toward the
waiting share that keeps the reading at **Not enough evidence yet**.

**Required change:** none.

### A custom-role outage can drop a trial notice

The trial's Inbox notices follow what the person who started the trial could open, read
from their effective permissions. When the custom roles or the person's stored account
cannot be read at that moment, the permission read falls back to the base role, as every
request does. A starter whose `runbooks:manage` or `runbooks:publish` comes only from a
custom role then reads as unable to open the trial of a runbook never published: the
missed-threat notice is not sent and is not retried, and the complete notice names no
figure. Every built-in role holds `runbooks:read` and `cases:read`, so this needs a custom
role, a runbook never published and a store failure at once.

**Required change:** none.

### Very long runbook runs reach the case's bound

A case keeps up to 10 MiB of runbook records. A run of a 400-step runbook with a full note
and reason on every step does not fit: a step change is refused with `409` after about 228
such steps.

**Required change:** none; keep notes on very long runs short.

### A case link keeps the tab it was opened on

In Case Manager, changing a case tab (a click or Alt+1 to Alt+6) does not rewrite `tab=` in
the address. A copied address, a reload or Back opens the tab the case was opened on.

**Required change:** none.

### The build story says "Escalated by policy"

When the case policy sends a case to a person, the Summary's decision row says "Sent to an
analyst by the case policy." while the decision stage of **How this case was built** reads
"Escalated by policy". Both describe the same decision.

**Required change:** none.

### Large runbook documents are indexed as text on Elasticsearch

With the Elasticsearch state backend, the runbook library and the runs on cases live in
the shared config index, in fields that are mapped dynamically as text. This release
changes no mapping, so a runbook history of up to 20 MiB or a case's runs of up to
10 MiB is analysed as text when it is written: the largest writes take longer and use
more index space than before. PostgreSQL and SQLite store the same documents as JSON
text.

**Required change:** a later release can map these fields as stored and never indexed,
as the screenshot content field already is.

### Entity searches are not tested against a real Elasticsearch cluster

Chat's entity questions (`investigate_entity`, and `search_logs` and `log_stats` with an
entity) type each clause by the field's mapping, read from `_field_caps`: a `term` on `ip`
and `keyword` fields, the `.keyword` twin of a `text` field, a network (CIDR) only on `ip`
fields, and never a non-IP value on an `ip` field. CI has no Elasticsearch service and the
in-memory test client treats every `.ip` field as an IP field, so these rules are proven by
golden query bodies and that client, not by a real cluster. A mapping the tests do not
cover (a field mapped differently across indices, a custom analyser) can match fewer
events than expected.

**Required change:** none. Before relying on entity questions, run the read-only probe
against your data view (`ES_URL=... ES_API_KEY=<read-only key> python3
scripts/probe_entity_fields.py --index 'all-logs-*'`, see DEPLOY.md): it prints, per kind,
which fields exist, their type and the clause chat sends. A later release adds a real
Elasticsearch lane to CI.

### An entity answer lists the newest events, while its counts cover them all

The **Matching events** table of an entity answer lists the newest matching events, at
most 200, and the answer says so. The counts, **Matched as**, the top values and first and
last seen cover every matching event in the window on an Elasticsearch source. **Open in Logs**
opens the same population on the Logs page, which pages through it.

**Required change:** none.

### Sources other than Elasticsearch match an entity in their newest events

Push receivers, the Demo's simulated sources and other connectors have no native entity
query: chat reads their newest events and keeps the ones that hold the value, so their
counts read "at least", they give no first seen, and they have no Query block. A network
(CIDR) on a source that maps its address fields as `keyword` or `text` is "not searched"
with the reason, never an exact zero. OpenSearch and Wazuh indexer sources are not read at all
yet (see [OpenSearch and the Wazuh indexer cannot be read
yet](#opensearch-and-the-wazuh-indexer-cannot-be-read-yet)).

**Required change:** none.

### Field capabilities are cached in each backend process for ten minutes

Entity searches read each source's field capabilities once and keep them for ten minutes,
per source and data view, in the backend process. A mapping change (a new field, a field
retyped as `ip`) is used within ten minutes, and each backend process keeps its own copy.
A failed read is not cached: the search falls back to the exact form that is safe on every
field type.

**Required change:** none.

### A chat question stops reading logs at its read limit

A question makes at most `chat_agent.max_log_reads_per_turn` log source reads (40 by
default, 1 to 400); one lookup reading one source for one window counts once, and a widened
entity question counts each window. A lookup past the limit is not run, and the answer says
"Not read: this question reached its limit of N log source reads". A question over many
sources and windows can reach it.

**Required change:** none; raise it in **Settings → General → Chat assistant → Log reads**.

### The Demo Elasticsearch source does not change

The Demo's **Elasticsearch (ECS logs)** source is seeded once when Demo Mode starts, with
about 5,000 synthetic events over 14 days dated relative to that start (since Round 19; it
held about 200 before). It is never polled and does not tick with live Demo Mode, so its
**Last event** ages until Demo Mode restarts. The Demo's seeded cases are not built from it,
except the three **Event activity** cases, which are built from its declared event records
when Demo Mode starts.

**Required change:** none.

### The Demo Elasticsearch source's test ends with warnings

On the Demo's **Elasticsearch (ECS logs)** source, **Test now** ends with warnings that come
from its seeded data, not from a fault:

- **C6** says "Feeds 'Detections' and 'ECS event logs' both match
  'logs-demo-ecs-alerts-<date>'. The more specific feed reads it." The ECS event logs
  pattern `logs-demo-ecs-*` always covers the alerts indices, which the Detections feed
  reads.
- **C8** says the newest event in `logs-demo-ecs-alerts-*` is about 20 hours old.
- **C10**, when it fires, says "The 'Detections' feed's last 24 hours hold N% of its usual
  24 hours (M)."
- **C13** says "'user.name' is set on N% of events in 'ECS event logs'.", about two thirds
  (63 to 66%, depending on the hour).
- **C18**, when it fires, says "N of M samples have no user. They correlate by host."
- **C22**, when it fires, says "N hosts that reported in the last 7 days have sent nothing
  for 24 hours: ...".

C18 and C22 depend on when Demo mode started. The source's last day is also quieter than
the days before it, so its **Overview** volume chart reads below the usual band for the
last 24 hours.

**Required change:** none; these are the seeded Demo's expected results.

### The Demo trial's records sit on the days their cases were created

The Demo's runbook trial never samples a case before it was created, and a case created
when Demo mode started is sampled at its creation. Most records therefore fall on the
Demo's last day, when most of its cases were created, and the trial's **Over time** view
shows few earlier days with records. Its skips and the one day its cap was reached are
illustrative and fall only on days with records; the Demo trial's cases a day is that day's
number of separate investigations. The daily snapshots use today's seeded labels, not the
labels known on each day. The Demo's display-only runbook copies keep the built-ins' rule
ids, which no seeded case carries, so their Start trial and Move back previews say that none
of the recent cases would have been in the trial.

**Required change:** none.

### The Summary reads the first 50 events of a case

The case Summary's **Activity** and **Scope** read the case's events once
(`GET /api/cases/{case_id}/events?limit=50`), so a case with more events draws the detection
window and the who-to-what flow from the first 50 the source returns, and says "first 50
shown". The window runs to the later of the last event read and the last event at scoring.
A viewer without `sources:read`, an event that aged out of the source, or a push source
shows the primary entity and the rule's values with the reason, not the events. The
Summary keeps no digest of the events on the case.

**Required change:** none; the case's own events are on its **Evidence** tab.

### Related case lists are not limited by row-level data scope

The case triage read's `related` list (the Summary's **Related cases** and the related cases
on Evidence) and the related cases of a chat entity answer list other cases' numbers,
titles, verdicts and statuses by the same rule as `GET /api/cases`: a reader with
`cases:read` sees them. With row-level data scope on (`can_object()`, shipped off), these
lists are not narrowed to the viewer's scope, as the case list and a case's related case
ids are not.

**Required change:** none while row-level data scope is off; a later release scopes every
case list together.

### Demo cases investigated live cite events (resolved in 0.2.1)

Every finding of a seeded Demo case cites its first three member events. Since Round 20 Demo
Mode investigates with access to all log sources (`investigator_logs.mode` `v2` in its
sandbox), and its mock model cites the case's first member event and, where its read found
them, the read and an event on a host the case's own events do not name. A case Demo Mode
investigates live, a Reinvestigate included, records findings with event ids, so the
Summary's **Key findings** show their event chips.

### The command palette can open a previous search's case

The command palette searches cases about 180 milliseconds after typing stops. Until the new
results arrive, the previous query's case results stay on screen, and Enter in that moment
opens one of them. A case opened from the palette is also remembered as a **Recent** row
that opens the Cases list, not that case.

**Required change:** none; wait for the results, or use the arrow keys.

### Under forced colours every menu row draws an outline

With a forced-colours mode (Windows High Contrast), every row of a menu, select and the
command palette shows an outline, because the rows' hidden focus outline is painted in that
mode; the highlighted row's rule shows on top of it.

**Required change:** none.

### Undetermined and Needs human look alike in the dark theme

In the dark theme the disposition donut's Undetermined slice (sand) and the Verdict mix
donut's Needs human slice (amber) beside it are both warm yellows. They are different
labels in different charts, each named in its legend.

**Required change:** none.

### Event activity never expires on its own

A cluster from a feed declared as Events that no signal sent stays an open candidate in
**Event activity** until a person picks it up, a later event sends it, or it is closed. It
is not expired, folded into a digest or closed by any timer, and suppress and allowlist act
on one case at a time, with no bulk form. Per-feed routing overrides are not offered: the
mode and the signals apply to every feed declared as Events.

**Required change:** none; ROADMAP section L plans measuring event activity on a pilot and,
if it passes, an activity digest instead of candidate cases.

### Event routing signals start empty and learn

The reputation signal reads only addresses already in the enrichment cache (at most 20
public counterparts a cluster and 2,000 reads a tick), so it starts empty on a new
deployment. The anomaly signal needs about four weeks of observations for each hour of
the week before it fires, and the baseline producer still writes one key-value document per
signature per tick. The asset cooldown and the events share's once-a-day audit row are kept
per backend process.

**Required change:** none.

### The events share can be overshot by the runs in progress

Investigations of event clusters stop when the day's (or the 30-day) spend reaches the events
share of the budget; the check adds no estimate, so runs already in progress can take the spend past
it. The Batch detection funnel's own model calls are outside the share. After a restart,
the Budget card's "Event investigations stopped at" names the day's first stop, from its
once-a-day audit row, not the newest. In Demo Mode, Settings and the Sources page list no
source as undeclared, because the Demo sources are fixed simulators.

**Required change:** none.

### An Event activity case keeps its newest 1,000 event references

A case keeps the references of its newest 1,000 member events and counts every event it
attached once (`member_count`). An event older than the newest one it dropped is not
counted when it arrives late. An event whose time is unknown cannot be dated against that
floor and may be counted again when a poll reads it again. A crash, or a failed save while
the attach buffer is over its bound or while the server stops, loses references still
waiting in the buffer (a crash all of them, a failed save that case's), so the count misses
them. A push source's Event
activity cannot show events older than its 500-event ring, and **Suppress similar** on
such a case reads only the events still in that ring; when none are left it says the
events cannot be read back.

**Required change:** none.

### A rebuild whose second read fails saves the copy its run began with

An investigation, a candidate's rebuild, a close by a rule declared benign and the failure
path read the case again just before they save it. When that read fails, they save the copy
read when the run began, which erases what was saved to the case since: a person's work, as
in 0.2.0, and event references that an attach or a timed save of waiting Event activity
stored meanwhile, so `member_count` misses them until a later poll or pushed batch reads
those events again with a new event of the same cluster. That happens only while they are
inside the correlation look-back (the widest correlation window plus two poll intervals);
references already outside it are not recovered. An attach is different: when its read
under the case lock fails, it saves nothing, and the poll tick fails before its cursor moves
and comes again (a pushed batch is retried, or lost by a transport that cannot retry, as
under **Push receipt is not durable**), just as when the case lookup itself fails; see **A
retried tick can open a second case**. When the attach's read finds no case, the attach
still saves the copy it was given. A save that adds only a count, because every waiting
reference it carries is stored already, is recognised by the count it wrote; when it was
made from an older copy whose count the stored case had already passed, a failure of that
save is taken as stored, and `member_count` can miss that count.

**Required change:** a rebuild whose second read fails should go back to its retry boundary
instead of saving the older copy.

### A retried tick can open a second case

When a poll tick or a pushed batch stops part way (a case lookup that fails, an Event
activity attach whose read under the case lock fails, a save that fails), its cursor does
not move and its clusters are handled again on the retry, so no event is skipped. A cluster
for which the failed tick opened a case that its investigation then closed is not found
open on the retry, so it gets a second case, and a second paid investigation when it is
forwarded again.

**Required change:** a retried tick should recognise the events of a case that the failed
tick opened and closed.

### Why is this waiting? cannot walk a push source's events

For a case from a push source, **Why is this waiting?** shows the decision and the signal
states as recorded, but cannot read the events again to walk today's settings.

**Required change:** none; forward event logs to Elasticsearch and add it as a pull source.

### Event activity filters are pushed down on the bundled stores

The Event activity scope, `activity=only|exclude` and the `member_count` sort are pushed down
to the bundled Elasticsearch and SQL stores; a third-party case store falls back to a
bounded queue scan. The posture figures still read the newest 5,000 cases, so Event activity
no longer crowds them out but the bound remains.

**Required change:** none.

### Candidates from before the upgrade stay in Active

An open candidate created before the upgrade has no origin, and gains one only on its next
event-born attach; until then it stays in Active and on the SLA clock.

**Required change:** none; close or reinvestigate such candidates by hand if they crowd
Active.

### The Event activity scope is held in memory

Case Manager's **Event activity** scope is not kept in the address, so a reload opens the
default scope. The segment shows its count at every queue width and its words from a 640px
(40rem) queue; narrower queues show a dashed circle and the count, with the full name in its
tooltip and accessible name. Beside it, the Live word and the sort name show from a 36rem
queue.

**Required change:** none.

### Some open case lists and figures still count open Event activity

Every open-case count that stands for open work leaves open Event activity out, as the Case
Manager's **Active** scope does, and a case list with the open filter never lists or counts
it. A few lists and figures still count it:

- A chat breakdown by open and closed cases counts open Event activity in the open row, and
  a chat case search without the open filter counts it in its **Still open** figure (every
  match with an open status). Chat's case counts and case search with the open filter (the
  list's rows and every figure), its **Open now** and its posture answer leave it out, so
  one answer's open count and its open list agree; a case search with a status filter lists
  open Event activity with the other cases of that status.
- Asked for the open Event activity count itself, chat's case counts with the open filter
  count every open case, open Event activity included, and chat is told that this count
  minus the open Event activity is the Active scope.
- The open-case column of `GET /api/metrics/breakdown` (`open_now`) counts open Event
  activity unless the request sends `activity=exclude`. The Console sends it for a
  dashboard chart over the open cases, but not for the **Top detection rules** table, whose
  **Open now** column counts it. The rule sheet's **Still open** (`GET /api/rules/summary`)
  counts it too.

**Required change:** none; the Case Manager's **Event activity** scope shows the open Event
activity count.

### The rule sheet says records when it cannot tell alerts from events

The rule sheet words a rule's count as records when its records' kind is not declared or
not known: a source without feeds (one data view, such as an attached `all-logs-*` index),
a feed or push source without a declared role, or a source whose feeds include both alerts
and events when the sheet did not read every match (it reads at most 200 per source). A
rule with more than 200 matches on a source that has both an Alerts and an Events feed
therefore reads records even when every match is an event.

**Required change:** none. Declaring a role (Alerts or Events) names the records: on each
feed of a pull source (a source without feeds needs a feed added first) and on a push
source. A source with both alert and event feeds and more than 200 matches still reads
records.

### A module is decided for the whole source

A case's rule value reads as a module (the triage read's `rule_kind: module`, the label
**Module**, and `409 rule_is_module` on the Event activity allowlist) when its source's rule
field, from the source's field mapping or the global one, is the default `event.module`. A
feed's own field mapping that sets another rule field is not seen, so that feed's values are
judged by the source's rule field. **Suppress similar** stays available for a module value:
it drafts one field and value for Approvals, and its confirm and rationale name the module.
Case titles that quote a module value are not reworded.

**Required change:** none; a module can still be added to the allowlist in Settings.

### The noise counters keep a larger routing block

Each hour of the noise counters keeps one routing block of up to 247 bytes, beside its band
maps and up to 31 bytes a source, so the counters of 2,160 hours and five sources take about
1.31 MB at worst (typically under
0.70 MB). Hours counted before the upgrade carry no alert and event split.

**Required change:** none.

### Test connection does not run every planned check

Test connection runs 21 checks; C19 (a correlation and routing preview over the samples)
and C20 (an estimate of investigations and their cost) are not built. Queue, broker and
object-store sources are tested up to the client library, the receiver's state and its
recent deliveries; no message is sent through the broker. Certificate details are not
read when verification is off. A draft is tested but its report is never stored, and one
`source.tested` audit row is written per request, not per run. A test stopped with
**Stop** is left unstored only when the server sees the request dropped; a proxy that
keeps the request open after the browser leaves lets it be stored.

**Required change:** none; ROADMAP section L lists C19, C20 and broker tests.

### OpenSearch and the Wazuh indexer cannot be read yet

OpenSearch and Wazuh indexer sources can be saved, but the bundled driver reads
Elasticsearch only: the source reads **Error** ("this backend reads Elasticsearch only"),
and Test connection says the same at the identity check and runs no further checks. Since
0.2.2 the connector catalogue and the connection form say so before you add one,
`GET /api/connectors` marks both with `read_support` `not_yet`, and their key guides wait for a
read path.

**Required change:** none; a read path for OpenSearch and the Wazuh indexer is on the
roadmap.

### Test connection is not proven against a real cluster

CI has no Elasticsearch service. The identity and privilege checks (`_has_privileges` for
API keys, the privilege names, hidden-index matching) are proven against the in-memory
client and the recorded fixtures, not a real 8.19 or OpenSearch cluster.

**Required change:** a maintainer runs `scripts/probe_source_test.py` once against a real
8.19 cluster and once against OpenSearch; it saves and audits nothing.

### Per-source keys are still lost at a restart

Per-source secrets stay in the in-memory secret tier. A key lost at a restart now shows as
lost on the source, and the source cannot be read until the key is entered again; it is
never replaced by the deployment's key.

**Required change:** enter the key again after a restart, or supply it through the
environment.

### Only link-local addresses are refused

A source address in the link-local range (the one cloud metadata services use) is never
contacted, however it is written: as IPv4-mapped IPv6 or as an IPv4 address in another
numeric form. A host name is resolved only by Test connection's address check (C1), which
refuses one that resolves into that range; a source that polls does not resolve the name
first. Other internal addresses stay reachable; each test request is audited with its
endpoint.

**Required change:** none.

### Per-source keys from the environment are bound to a source id

A per-source key supplied through the environment (`CONNECTOR_SECRETS`, which the bundled
Compose file does not forward; see the [configuration reference](../reference/configuration.md))
is bound to a source id, not to an address.
Whatever source is created under that id uses it: at once when no saved source holds the id
(after a sources reset, for example), and after a Delete from the next restart. Every other
key goes only to the address it was saved for.

**Required change:** none; give such a source a new id when its address changes. ROADMAP
section K item 4 forwards these keys and binds them to an address.

### Other connector secrets sent in a config stay in the stored document

A connector secret field other than the source key (a RabbitMQ URL with its password, a
webhook token) that an API client sends in a source's config is kept in the stored
document: no answer shows it, but it is not in the in-memory secret tier. A source key
(`es_api_key`) stored in a pull source's config before this release keeps working, unseen,
until it is replaced or cleared. A stored secret field is cleared only with `secrets:
{"<field>": null}` on `POST /api/sources`; a settings write cannot clear it.

**Required change:** enter connector secrets on the source's page, which keeps them in the
secret tier.

### Source addresses in their usual written form

A source URL with a non-ASCII (internationalised) host name or a percent-encoded host is
refused; enter the punycode (`xn--`) or the plain form. An IPv4 address is written as four
decimal numbers (`10.0.0.5`); one number, hex, octal, a short form or a trailing dot is
refused.

**Required change:** none; write the address in its usual form.

### The source page shows what this visit's checks saw

Field, host and dataset names on the **Fields** tab and in the field mapping pickers come
from the checks run during the current page visit; nothing of them is stored. Reporting
hosts read "at least" beyond 500 a feed, an excluded sample's filter can read "unknown",
and field families are not known for fields outside the data group's field read. The Cases
panel's day labels are calendar words ("13 Dec 2026"), not ISO dates, and it cannot open
Case Manager filtered by source. The page shows no AI spend per source.

**Required change:** none.

### The Sources page keeps no state between visits

The Sources list is not cached, so a warm visit waits about 20 to 50 ms for its reads.
Browser Back inside a source page (from Configuration to the list through history) is not
guarded against unsaved changes; **All sources** and leaving the page are. In Add a source,
Escape after choosing a connector with nothing typed closes without the discard prompt. In
the connector picker the cards are one tab stop and **Close** stays the sheet's last stop.
A source with its own address logs the existing management-key warning once each time its
client is built.

**Required change:** none.

### Logs pages are a moving view

The explorer pages without a point in time, so an event indexed late inside a range already
shown appears on the next search. The status total is the first page's total, and a source
that stops answering after the first page is left out of the later pages of that search.
Logs reads at most 90 days and 2,000 rows a query. Live shows the newest 200 events of each
refresh and marks the gap. Distinct counts across several sources are summed, so they are
an upper estimate, and field statistics are sampled only on Elasticsearch 8.2 or later over
1,000,000 events.

**Required change:** none; narrow the time range or the query.

### Push sources are searched over the events they hold in memory

A push source is searched over its newest 500 events, held in memory, and its values and
the Demo simulators' compare exactly (no analysed text); keyword fields compare letter case
exactly everywhere. In Demo Mode a query with a condition notes which of the five Demo
simulators it searches, matched in Python. The Demo events are static and dated from the Demo start,
so Logs opens on the last 24 hours in Demo Mode and Live adds no rows there.

**Required change:** none; the supported path for event logs that arrive by push is to
forward them to Elasticsearch and add that as a pull source (OpenSearch cannot be read yet).

### A row's role comes from its feed's index pattern

`@role`, `@feed` and a row's role come from the feed patterns matched against the concrete
index name, read within the last 60 seconds. Since Round 20, the read paths (Logs,
chat, investigations, the event reads and the record kind) also match a data stream's backing
index (`.ds-<stream>-...`) by its stream's name, so a feed pattern written for the stream
gives its records the feed's role; the poll path, and so ingestion and event routing, still
match the concrete index name. Aliased alert indices do not match a pattern written for the
alias, and a feed's own query is not applied to the role, so those records read by the pattern
they match.

On a data stream the poll path therefore reads an ignored feed's carve-out too, because the
backing index's own name does not match a pattern written for the stream, and since 0.2.2 Test
connection's **Future-dated events** check (C24) counts those events as polling would.

**Required change:** write feed patterns that match the concrete index names or the stream.

### Some event rows still show a module as their rule

A case event read from the log store (case Evidence, `GET /api/logs/event`) carries no
`rule_kind`, so it shows its rule field even where that is the default `event.module`;
Logs and the source's rows mark the module. Since Round 20 these rows and `/api/logs` rows
carry an additive `rule_name`, and chat names the detection rule rather than the module, but
the rows' `rule` is unchanged. An unfiltered rule breakdown in chat (for example **Top
detection rules** over records, with no kind filter) on a source whose rule field is the
default `event.module` still groups by the module; the rule name is used only when the question
filters to alerts. A row's rule link scopes the rule sheet to that row's source. A severity
link from an earlier version is rewritten as a quoted level (`@level:"high"`).

**Required change:** none; ask for alerts by name to group by rule name.

### Logs on a keyboard and a phone

The event table is one tab stop, but the field sidebar and the source chips hold many tab
stops before it; **Skip to the results** and the `g` key go straight to the rows. On a
phone the list is not windowed, so 2,000 rows draw every item. A first visit in a browser
can move the results once, when the source strip arrives (a layout shift of about 0.03 in
the Demo); a returning viewer's strip height is remembered. Related cases for an entity are
in chat's entity answer, not in Logs.

**Required change:** none.

### Chat and the investigator use the query language only in part

The Logs query language (`connectors/filter_grammar.py`) serves Logs, and since Round 20 the
model may write conditions in it, restricted to a fixed field list (`FieldPolicy.MODEL`):
`hunt_analyze` applies them across sources, and `search_logs` and `log_stats` take a `where`
condition for one Elasticsearch source. Otherwise chat's log lookups and the investigator keep
their own fixed filters.

**Required change:** none.

### Trials stop measuring at publish

Publishing a version from a trial ends the comparison; there is no holdback that keeps
measuring the published version on a share of cases. Moving a published version back to
trial copies its text to a new version number, since published versions never change.

**Required change:** none; a holdback is on the roadmap.

### Trial telemetry has no per-arm reasoning and a coarse step reading

No reasoning summary of either investigation is stored; the case inspector shows each
arm's figures and the reasoning is read through the live case. Step adherence counts the
tool kind a Lookup step names, not the step itself. The live investigation's calls and
tokens are joined from the ledger by case, surface, role and the run's time window and
reconciled with the run's cost, since the ledger has no run id; one that does not reconcile
reads "not recorded". Records sampled before this release have no live calls, tokens,
tools, severity, source or entity kind.

**Required change:** none; a run id on the ledger and the reasoning summary are on the
roadmap.

### Trial answers stay hidden while cases are open

Every breakdown, day count, matrix and distribution leaves out the answers of cases still
open or in review, and trial spend is not shown by day for the same reason. Whole-trial
totals can be compared with the visible records to learn the summed cost or count of the
hidden cases, never a single hidden case's answer while more than one is hidden. A
filtered Cases list pages by a fixed order, so a case whose classification arrives between
two pages can be skipped on that pass (no case repeats). The reading over time shows only
days on which a result or a view computed it, and days older than the 120-day ring lose
their counts.

**Required change:** none.

### Moving a version back to trial can leave no version live

With **No version meanwhile**, the runbook (its Trial and Performance views included) is
hidden from people without `runbooks:manage` or `runbooks:publish` until a version is
published again. A failed trial start after the library write is reverted in the same
request; if the revert also fails, the live version stays withdrawn and the copy waits in
review, and the answer says so. When the trial store cannot be read the answer says it
cannot tell whether the trial started, and a trial that could not be indexed is ended as
Stopped. The outer `runbook.return_to_trial_failed` audit row carries no `tool_input`; the
`runbook.return_to_trial_reverted` row and the answer name whether the trial ended.

**Required change:** none.

### At most 25 ended trials are listed

The Trials panel lists running trials and at most 25 ended in the last 90 days. Trials that
ended before this release appear once backfilled from their runbooks' trial history; a
trial already trimmed from that history (more than 20 ended, or over 64 KiB) is not listed.
At most 5 ended trials are kept on a runbook when every skip and exclusion reason was
counted and the end notes are long.

**Required change:** none.

### Runbook Performance is a first reading

Performance does not show why a run was abandoned, the auto-close review grades per
runbook, or how often a matched runbook was not given. Its window is one of 7, 30 or 90
days, This month or Last month, and p90 needs 10 completed runs.

**Required change:** none.

### Runbook views open on their default in a new tab

A link typed or opened in a new tab opens the runbook on its default view, not on a named
view or section. A runbook remembers the editor view each viewer last chose, so after
**Trial an edit** (which opens Edit) the next visit to a runbook opens on Edit.

**Required change:** none; typed deep links for runbook views are on the roadmap.

### Calendar ranges only where the endpoint takes them

Calendar and custom ranges are offered on Logs, the Audit log, Team activity (whole days)
and the rule sheet. Overview, Metrics, Cost, Agent effectiveness, Standup and dashboards read
a rolling window ending now (`window_hours`), so "last week" or "this month" there needs the
window grammar on those endpoints first. `@/lib/time` knows the viewer's two zones (local
and UTC) only; chat chart re-binning and the Team person sheet's event times keep their own
zone formatting so they agree with the zone the server counted in.

**Required change:** none.

### Some Console budgets read over on an idle machine

The Round 19 smoothness budgets were measured again on the Round 20 release tree on an idle
four-CPU machine on 2026-12-17, over all 34 pages (the Hunts page included). Every page and
overlay passes axe and the reduced-motion check in both themes, and the Chat page, rebuilt in
Round 20, passes all of its own budgets and no longer moves on a first load (a layout shift of
0, from 0.102); its route header and longest task pass on a five-run repeat, after the first run
read the light route header at 110.9 ms against 100. On 2026-12-14 opening Sources from What's
new read 84 to 90 ms against 200, and scrolling 2,000 Logs rows held a frame p95 of 16.8 ms (one
60 Hz frame; the budget allows 0.5 ms of timer jitter over 16.7 ms). These still read over or at
their budgets:

- The Cases page: its cold load reads 374 to 403 ms against 400 and its interaction delay 120
  to 128 ms against 120. With 2,000 cases (the scale measurement) the cold loads of Overview,
  Standup, Cases, Investigate and Audit read 452 to 655 ms against 400 (500 for Overview), and
  the Cases and Audit interaction delays 120 to 128 ms against 120. Part of it is the
  measurement's own request interception; the rest is the size of the case list's first page
  (200 full cases, about 840 KB). These readings depend on the machine: the Round 19 build,
  measured on the same machine in the same hour, reads them about the same or slower (at 2,000
  cases its cold loads read 523 to 809 ms; only its Cases cold load reads faster, by about 20 ms
  on average), where on 2026-12-14 it read 280 to 498 ms.
- Case Manager with 2,000 cases: its cold load reads 587 to 683 ms against the 600 ms budget for
  every page. The Round 19 build reads 609 to 649 ms on the same machine in the same hour, where
  on 2026-12-14 it read 403 ms.
- The Cases route with 2,000 cases is ready in 150 to 226 ms against 200, and in five same-hour
  comparisons with the Round 19 build about 24 ms later on average (196 to 226 ms against 158 to
  202 ms), a Round 20 change. The Cases page's own code is unchanged in Round 20.
- The Runbooks library moves on a first load: a layout shift of 0.095 to 0.106 against the 0.1
  budget for every page.
- The Knowledge and Chat route headers sit at their 100 ms budget: Knowledge medians of 96 to
  118 ms (the Round 19 build reads 120 ms on the same machine), and the Chat route header 110.9
  ms (light) in the first chat measurement and 89 to 91.8 ms in its five-run repeat.

**Required change:** none for this release; a compact case list read and a steady first load
for Runbooks are on the roadmap.

### Small interface limits from the sweep

The Overview phone strip hides its fifth and sixth figures below 640px and does not remember
**Show all figures**. Knowledge labels cover the 200 most recently updated closed cases;
older or reopened ones read "Resolved case". Of Review, Inbox and Approvals, only Approvals
has a navigation rail count; Review and Inbox keep theirs in Case Manager and on the bell.
In the first frames of a 500-row Audit page, a keyboard move to a row not drawn yet (End)
moves the tab stop without moving focus, and a **Load more** page appears all at once.
Compact table density changes the row padding only. The Baseline, Campaigns and Auto-tuning
policy forms keep their own layout. A first visit in a new browser with Demo Mode on can
shift the header once.

**Required change:** none.

### Reading all log sources is opt-in, and its time default is an estimate

Investigations keep the original access (`investigator_logs.mode` `v1`) unless an admin turns
on **Read all log sources during investigations**. The time default of reading all sources (300
seconds) is an estimate, because model latency cannot be measured offline; the token default
(120,000) is measured on a worst-case offline planner (about 88,000 tokens). The
offline evaluation uses scripted planners: the injection rows it plants never reach a planner,
because the rows the investigator is shown carry no message text, so the lane's forced pass
covers that category instead. Replay runs stay on the original access.

**Required change:** none; compare with your analysts' classifications before switching.

### The investigator log access comparison has bounds

The comparison does not run in Demo Mode or under row-level data scope, its reading is recorded
and never acts on its own, and the default stays the original access whatever it reads. Its
Inbox notices do not open Settings: the Inbox follows case and job links only.

**Required change:** none.

### The per-source read limit is counted in each backend process

`caps.max_log_reads_per_minute_per_source` is counted in each backend process, so two replicas
each allow the full rate (one daily event review runs at a time everywhere). People's own reads
(the Logs page, View event) are not metered by it and keep their coalesced audit rows.

**Required change:** none; 0.2 supports one backend replica.

### What the AI investigation tab reads is bounded

- A later investigation of the same case can see events indexed late inside the same window.
- A run recorded before 0.2.1 lists its event lookups with the count it recorded, as a lower
  bound ("at least 7 records"), because the old audit row did not say whether the count was
  exact; its window is the original access's "last 24 hours", not two instants.
- A search's kind counts are counted in the events it returned, not over its whole total; when
  the two differ the row says "returned" ("5 events returned").
- The investigator's fail-safe acts only on citations it cannot verify: a verdict that cites
  nothing is not sent to a person by it.
- A read filtered to event logs or to undeclared records offers no **Open in Logs** (on the AI
  investigation tab or in a chat answer), because `@role:events` in the Logs query language also
  matches undeclared records; **Copy query** gives the read instead. A read filtered to alerts
  opens with the alerts role, except one that read a push source's in-memory events (Logs reads
  those records' role from the source's role as it is set now) and, on the AI investigation tab,
  one recorded without a stored query: those keep **Copy query** or **Query** too.

**Required change:** none.

### Chat and the Logs page name records differently in places

Records from a feed that declares no role are never called alerts or events, but the words
differ in a few places:

- In the Logs query language `@role:events` matches undeclared records as events; the **Kind**
  column and the chart's **Kind** split tell them apart. Under the **Level** and **Source**
  splits the Logs page calls every matching record an event (the status count, the
  explanations, the field sidebar and the entity band), where chat says records.
- Only `search_logs`, `investigate_entity` and a `log_stats` count filtered or grouped by kind
  learn the kinds they counted. An unfiltered, ungrouped `log_stats` count (log volume, top
  hosts, severity) and any comparison of periods without a kind filter always say "records",
  even on a source whose feeds hold one kind; asking for alerts or event logs by name, or for a
  count by kind, names them.
- An entity profile's **Records by kind** can count fewer records than its **Records** figure (a
  source that counted none by kind); its caption then says so ("Counted in 16 of the 36
  records").
- Chat's compatibility mode (the single-query path kept byte-identical) does not count by kind,
  and its matching table is titled "Matching events" whatever the kinds.
- The Kind column shows only in tables the log lookups build; answers saved before 0.2.1 show
  none. **Rows shown** counts the rows a table holds (its newest records), not every record the
  search found; the caption and Records by kind give the totals.

**Required change:** none.

### In the Demo, "Show alerts from" a named source lists cases

The Demo's chat planner cannot map a source's name to a source filter, so "Show alerts from
Splunk" answers with the newest cases, as before, not with that source's alerts. A real
deployment's assistant chooses its own lookups.

**Required change:** none.

### In the Demo, a hunt promptbook's later steps run the hunt again

The Demo's chat planner reads earlier answers only through the conversation's digest, so a
hunt promptbook's follow-up step (a question about what the hunt found) and its report step
run the earlier hunt again over that hunt's window before following its top candidate in the
logs or writing the report; the run log shows a second hunt lookup. A real deployment's
assistant chooses its own lookups.

**Required change:** none.

### The daily event review samples, and reads only declared event logs

The review samples and counts; it does not see every event, and "no leads" is never "no
threat". Lead precision is measured from graded leads, never assumed. It reads only records
whose feed declares the **Events** role, on Elasticsearch sources and push sources: a source
whose feeds declare no role is not reviewed until an Events feed is declared (chat hunts read
such records and label them undeclared), and OpenSearch and Wazuh sources are not read in this
version. A push source keeps only its newest 500 events, so it cannot be reviewed after that.

**Required change:** forward event logs to Elasticsearch and add it as a pull source (see
[Send event logs to a searchable store](../sources/event-logs-by-push.md)).

### The review's window and its first day

Data indexed after the fire time for the reviewed day is not reviewed: the window ends at local
midnight, and the default fire time leaves six hours of slack. Turning the review on never
reviews earlier days: the first scheduled review is the next fire time, and **Run once now**
covers the last 24 hours. A history read that times out or loses a shard makes its candidates
"not seen in the part of the history read", never leads, so a slow cluster can hide a
first-seen or rare finding for that day (the report says which reads were cut).
`hunt-auth-spray` needs at least 3 accounts and 10 failures from one source in the window, so a
slower spray is missed by that hunt. Before the first run the expected reads assume every
indicator group (addresses; users and hosts; domains, hashes and URLs); a run reads only the
groups it has values for. A case's indicators are its entity only, and the library rotation
counts the top technique of last week's cases.

**Required change:** none.

### The review's sampling is proven on the in-memory client

`top_hits` under `composite` with a random score is verified on the in-memory test client and
by the read-only operator probe `scripts/probe_hunt_sampling.py`, not in CI against a real
cluster; the random score can repeat across shards at equal `_seq_no`, a mild correlation the
report states. A sequence's ES|QL counts first and then events per key; Agentic SOC checks the
order and the time bound in code, and the ES|QL says so in a comment. Only 9 of the 18 hunt use
cases are in the evaluation gate (Tested); the other 9 are drafts. The investigator scenarios'
rule-grouped clusters carry a host as their entity, an evaluation detail.

**Required change:** run the probe against your own cluster once.

### Lead triage is narrow

Lead triage by the investigator is off by default. It re-reads a lead's events on one source,
the one holding most of them (the investigator's own reads can reach the others), tells the
investigator about the whole re-read (up to 50 events) and shows it the earliest five as sample
rows, as every case cluster is sampled. It writes notes and finds no leads, so it adds no
per-method precision row. The Demo shows no AI note: its seven reports run the code methods
only, at no cost.

**Required change:** none.

### Working with leads and the schedule

- A lead's events are read when you ask (**Show the event**), not when the card opens, because
  each read is an audited read of your SIEM.
- **Mark benign** stores one suppression per method family, so hiding a lead found by two
  families makes two suppressions (the dialog does it in one step).
- The schedule's time is a 24-hour text field (`HH:MM`), not a time picker, and **Run now**
  checks no source test: the source's own read decides.
- Deleting reports is an API call (`DELETE /api/hunts/reports`, a fresh sign-in and the phrase
  `DELETE HUNT REPORTS`); the Hunts page has no button for it. A cases or sources reset also
  deletes them. Documents of reports that leave the 90-day list are removed by later runs, at
  most 40 runs' documents a run, the rest waiting in a list of at most 200.
- `where` on `search_logs` and `log_stats` reads one Elasticsearch source; across several
  sources or on a push source it is refused with a sentence (`hunt_analyze` applies conditions
  across sources).
- Promote and Investigate of one lead run one at a time through a lock held in the backend
  process, like the case locks. When Promote keeps the owner of an open case, the toast names the
  owner by user name, and the audit row alone does not say the owner was kept (the case's history
  and the response do).
- A review job that stops while finishing its report (a restart, for example) and is resumed
  keeps the report it saved and applies its lead rows, lead counts and metrics once. Three cases
  remain: a stop between sending the run's notice and recording it sends the notice once more;
  **Jobs** lists the interrupted step as failed while the job ends as the report reads; and if
  the schedule cannot be read when the resumed job finishes, that run's lead rows, lead counts and
  metrics are not written, though its report keeps its leads.

**Required change:** none.

### The zone change warning reads the audit log

On the Schedule tab, after a change of time zone while the review is on (on the Hunts page, or
of the SLA policy's zone in Settings when the review has no zone of its own, which writes the
same `hunt.schedule_changed` row), the warning about the unreviewed hours comes from the
change's audit record. A viewer without `audit:view` sees no warning, and each read is recorded
as a view of the audit log, at most once per plan change or zone in a browser session.

**Required change:** none; a server-side field would remove both.

### The plan preview in Demo Mode previews the deployment's plan

`POST /api/hunts/plan/preview` while Demo Mode is on checks the plan against the deployment's
own sources, so a Demo source id is refused with `422 hunt_schedule_invalid`, and it shows the
deployment's sources' stored test readiness (their names need `sources:read`). It reads no
source and changes nothing, and the Console never calls it in Demo Mode; only a direct API call
reaches it.

**Required change:** none.

### The Demo's daily event review is a fixed week

The Demo's seven reports review the seven days before the Demo started (in UTC), and the
Metrics month is seeded: 30 graded sample leads, 9 of them counted before the seven reports so
precision shows. Grades and promotions are refused in Demo Mode, and the Hunts page shows one
Demo notice (the Metrics tab says "Demo figures"). A Demo started before 06:00 UTC shows its
newest report as run just before it started, that morning as already succeeded, and the next
run as tomorrow at 06:00. Turning Demo Mode on computes the reports in the background for about
8 to 13 seconds, during which the Console can pause for up to about a second.

**Required change:** none.

### The chat page has a few bounds

- Offline detection follows the browser's own signal, which can be wrong both ways (a local Demo
  with the network off still answers; a captive network reads as online).
- A stored **Comfortable** conversation width now caps charts and tables at 48rem (it was
  64rem); text never followed the width.
- The assistant mark is a generic sparkle; an organisation's logo is not used in answers.
- The step inspector sits beside the conversation only when 640 px of conversation stay
  uncovered (with the history rail docked, from a window of about 1,530 px with the navigation
  collapsed or 1,710 px with it open); otherwise it is modal.
- A hunt outcome has no block of its own: it shows as a callout at the top of the answer, with
  the findings and a note naming the data gaps.
- An event table with many columns is wider than the 48rem column: its last text column wraps
  first, then the table scrolls inside its panel.
- An answer's first paragraph is set larger as its lead while it stays within 280 characters, so
  one that grows past that while it is written switches once to the body size.
- On a phone, a case list's loading placeholder can be shorter than the list it becomes, so the
  answer below moves down once when the list arrives.
- After an Ask AI question fails, the docked start that appears has no "Answers can be wrong"
  line, so the message box does not move; a new chat brings the line back.
- The chat's accessibility check does not cover the brief frame drawn before the conversation
  list loads.

**Required change:** none.

### Health figures belong to one backend process

Health's trends and its model call, request, notification, live update, cache and audit write
counts belong to the backend process that answers and start empty after a restart; with more
than one backend process the page says so but does not combine them. A **Noticed** time is when
this process first saw a condition, so after a restart it is the restart.

**Required change:** none; 0.2 supports one backend replica.

### Some Health readings are approximate

PostgreSQL store sizes are the planner's estimates, and Elasticsearch store sizes in bytes are
not measured. Memory limits and processor quotas are read from Linux cgroups; elsewhere they read
**Not measured**. Model call and request latencies are approximate (the upper bound of a
histogram bin). Health thresholds are fixed in this release, and chat does not read the Health
figures yet. The top bar's status pill covers the state store and the knowledge corpus only;
**Settings → Organization → Health** checks everything. The strip's tiles explain their state
word on mouse hover only; keyboard and screen reader users get the same explanation from each
group's state word.

**Required change:** none.

### Three Help Center diagrams load their renderer from a public script host

The Help Center's home page, the release channels page and the ingestion architecture page draw
a diagram with Mermaid, which the documentation theme loads from a public script host
(`unpkg.com`). An offline or air-gapped install shows each diagram's source instead of the
drawing, and an online one asks that host for the script. The Help Center's fonts are
self-hosted since 0.2.1.

**Required change:** none for this release; bundling the renderer would add about 3 MB to the
Help Center.

### The Help Center has two accessibility findings

An independent accessibility check of the 0.2.1 `main` commit's build, run with axe-core beside
the release walk, found two serious findings in the 0.2 Help Center. Both are older than 0.2.1,
and the Console's pages, checked the same way, had none:

- **Figure links without a name.** The [What's new](whats-new.md) page draws each screenshot
  twice, one copy for the light theme and one for the dark, each inside a link to its image
  file. The copy meant for the other theme is hidden but stays a focusable link with no
  accessible name, 47 of them at 1440 and 390 pixels wide in both themes, so a keyboard or
  screen reader user meets links that name nothing. The 0.2.0 What's new page was built the
  same way.
- **Light grey text below 4.5:1.** In the light theme the search button's label, the
  navigation links and the phone table of contents label are grey `#737373` on a background of
  `#efefef` to `#f5f5f5`, a contrast of 4.12 to 4.34:1 where WCAG AA asks 4.5:1. It runs
  site-wide (17 elements on the Help Center's home page, 41 on the 0.2.1 release page), and the
  Help Center's stylesheet has not changed a colour since 0.2.0.

The release walk's Help Center checks confirm that its pages load and name the right version;
they do not check a date or run axe, so the walk did not find these.

**Required change:** none for 0.2.1 itself. The maintainer chose to publish 0.2.1 with these
findings and fix them in 0.2.2: a name for each figure link, or no link around the hidden copy,
the light theme's navigation and search text at 4.5:1 or more, and axe in the release walk's
Help Center checks.

## Version 0.2 constraints

### One-click updates support one deployment profile

The unpublished 0.1.2 snapshot introduced source discovery and coherent-pair
activation but did not publish the host supervisor or signed upgrade plan. Version
0.2.0 carries the version-1 supervisor protocol and canonical base-Compose contract
without broadening its supported topology. It still cannot retroactively install a
privileged host component. A supported canonical v0.1.1 installation requires one manual
`scripts/bootstrap-updater.sh` step from the clean, exact annotated `v0.2.1` tag whose
commit remains contained in `origin/main`; that step delegates the full
v0.1.1 to v0.2.1 transition to the signed plan. A deployment bootstrapped on 0.2.0 needs no
second bootstrap and updates from the Console. That tag is not an installation source
until the complete signed publication and canonical runtime acceptance evidence exists.
Testing/source-built 0.1.3 and the
non-installable v0.1.4/v0.1.5 attempts, plus the published-but-bootstrap-blocked
v0.1.6 through v0.1.8 records, failed-publication v0.1.9 through v0.1.11 records,
and the fully published but bootstrap-blocked v0.1.12 record must instead be
reconciled according to their actual installed state and cannot be relabelled
Stable. Version 0.1.7's public, signed artifacts remain an immutable
publication record, but its updater could not create the control socket under the
shipped capability boundary. Version 0.1.8 corrected that startup contract but
canonical bootstrap then failed when cosign 3 tried to initialize its default TUF
cache beneath the read-only `/root` filesystem. Version 0.1.9 placed that trust state
on the writable updater-state volume and replaced an inspectable idle mismatched
supervisor before plan verification, but its constrained updater could not traverse
the runner-owned verification bind source. Its workflow stopped before attestations,
GitHub Release publication, canonical plan assets, Stable convenience tags, or
Stable documentation. Version 0.1.10 corrected that fixture permission boundary but
its signed-release workflow then timed out while the architecture-neutral Web Console
builder ran under target emulation. It published no complete three-image set,
canonical signed plan, GitHub Release, Stable tags, or Stable documentation and is
immutable, superseded, and non-installable. Version 0.1.11 retained the trust and
traversal corrections and moved only architecture-neutral Console builder work to
BuildKit's native platform; the final nginx runtime remained target-specific. Its
workflow then built, signed, anonymously proved, and verified all three images and
its plan, including inside the constrained updater, but post-verification cleanup
failed before attestations, GitHub Release, canonical asset, Stable-tag, or
Stable-documentation publication. It is immutable, superseded, and non-installable.
Version 0.1.12 restored the runner-owned fixture directory to mode `0700` only after
verifier exit, then removed it. That release completed its entire signed/public
publication gate, but canonical v0.1.1 bootstrap failed closed before application
mutation because both legacy images omit the state-schema label and one absence was
normalized while the other remained raw. The never-tagged 0.1.13 candidate, folded
into 0.2.0, normalizes matching absent legacy schema labels symmetrically while
retaining every mixed/later-identity rejection. Version 0.2.0 changes no application
schema, updater protocol, process privilege, or frozen-base bytes. It does change the
publisher identity to the renamed repository (see the release gate above).
Subsequent compatible Stable releases can be installed from the Console only for
the reference, single-replica
standalone Docker Compose topology with PostgreSQL-owned state, durable authentication/secrets, a
coherent known build/schema identity, a base Compose file matching the signed
canonical SHA-256, canonical project/network/service and PostgreSQL-volume identity,
and a signed plan whose migration strategy is `none`.

The updater never transports or replaces the base Compose file. The 0.1.x protocol
pins its version-invariant bytes in `deploy/update-base-v1.sha256`, while signed
release overrides carry component versions and digests. Sequential patch upgrades
therefore retain one base; changing it requires a new protocol and manual bootstrap.

PostgreSQL and Redis infrastructure images are deliberately unchanged. SQLite,
Elasticsearch-owned state, external PostgreSQL, the legacy ELK composition,
custom/forked Compose layouts, Kubernetes, horizontal replicas, runtime-only UI
secrets, migration-bearing releases, and incompatible updater protocols are blocked
with a manual remediation. Automatic rollback depends on retained prior application
image IDs and never restores PostgreSQL. The verified quiesced dump is a break-glass
artifact for explicit operator recovery; a host or storage failure that destroys
those recovery assets remains a manual disaster-recovery event. Image rollback cannot
undo an incompatible data change, which is why migration-bearing plans fail preflight.
Supervisor self-replacement uses a restartable helper whose name-swap transaction is
idempotent across ordinary helper-process, Docker-daemon, and host restarts. A failure
that prevents Docker and all of its containers from running, or destroys Docker
metadata/storage, remains an operator-owned host recovery event.
After bootstrap, raw Compose invocations are unsupported; use
`scripts/agentic-soc-compose.sh` so the active digest override remains in force and
mutating lifecycle commands serialize with the supervised updater. The guard cannot
protect an operator who deliberately bypasses it with raw Docker or Compose commands.
An unknown, malformed, or orphaned durable update marker intentionally fails closed
and requires operator reconciliation; only an exact terminal ledger job is cleared
automatically after restart.

The supervisor has Docker-socket authority, which is effectively root-equivalent on
the host, and is therefore part of the trusted computing base rather than an ordinary
application sidecar. Official update plans are also anonymously pull-only: the three
GHCR packages must be public because the supervisor intentionally stores no registry
credential. See [Upgrades](../operations/upgrades.md).

### Updater artifacts are not auto-pruned

The updater foundation included in version 0.2.0 retains updater jobs, preflights,
signed plan assets, receipts, and deployment snapshots in the updater-state volume
and verified PostgreSQL dumps in the
updater-backup volume. It does not implement age-, count-, or status-based pruning.
Operators must monitor capacity for both volumes and retain, at minimum, every active
job, the latest terminal record, the current installed release's rollback evidence,
any terminal outcome not yet mirrored into application audit, and every break-glass
artifact still covered by local policy.

History is eligible for operator-controlled archive or removal only after a later
successful release supersedes its rollback authority, its exact terminal transition
is confirmed in append-only application audit, and backup/retention policy permits.
There is no supported live per-record purge in this release. Automatic cleanup needs
a future updater/backend protocol that acknowledges the audit mirror, identifies the
authoritative rollback generation, carries policy holds, and commits crash-safe
retention decisions; the updater cannot safely infer those facts from timestamps or a
terminal status alone.

### Rollback loses chat and thread data

On the Elasticsearch state backend, builds with the rebuilt Workspace Chat store case
discussion threads and Workspace Chat history in a new mapping-safe form that older
builds cannot read. The first write after the upgrade converts the whole document,
entries from before the upgrade included. After a manual rollback to an older image,
case threads and the affected users' chat history appear empty, and the older build's
next write to them removes the converted entries. That backend has no supervised
rollback, and portable export does not cover chat or collaboration data.

PostgreSQL and SQLite keep the previous form, so the supervised image-only rollback
keeps case threads and chat transcripts. The older build does not know the
conversation-level fields this release adds: its first chat write for a user drops that
user's conversation pins, linked reports, time ranges, and usage totals. Transcripts
and the reports themselves remain. Nor does it know that up to 10 pinned conversations
may sit beyond the 50-conversation limit: its first saved answer for a user with more
than 50 conversations deletes that user's oldest conversations (by last activity, pinned
ones included) until 50 remain. Before rolling back, users with more than 50
conversations should export the extra conversations they want to keep and delete them.

The current build adds a second, milder rollback loss on every backend: each new chat
answer is stored in full in its own exchange document, which older builds do not read.
Rolled back, they show each message's compact copy, so answers longer than 24,000
characters end at that length and the oldest messages of long conversations appear as
previews or, past 140 messages, are not shown. Rolling forward restores them, except for
conversations the older build trimmed to its own 100-message window in the meantime.

**Required change:** a versioned, reversible data migration for KV documents, so a
rollback can restore the form an older build reads.

### Rolling back to a build before Round 14 is not clean

Builds before Round 14 predate the rollback forward-compatibility contract. After an
image-only rollback to such a build, a stored `audit_export` job record puts it in
factory-reset safe-stop (every route answers `503 factory_reset_in_progress`), its
knowledge projection is refused at the retention floor against the migrated runbook
corpus, and its graceful stop drops every `runbooks.*` setting. The checks and
workarounds are in [Upgrades](../operations/upgrades.md#rolling-back-from-round-14);
if you lower `rag.min_projection_retention` to `0` on the earlier build, restore it after
the return, because the shared preferences keep it. From this build on, unknown job kinds, unknown preference keys and marked corpus
migrations are kept, and a CI lane boots the previous release on each candidate's data
([Rollback forward compatibility](../operations/upgrades.md#rollback-forward-compatibility)).

**Required change:** none for later releases; it cannot be fixed inside the earlier
builds themselves.

### Rolling back from Round 15 resets two settings

The previous release that the rollback lane pins (`45a4c31`, the Round 14 build) predates
the preferences forward contract and rewrites the settings document without the keys it
does not model. After an image-only rollback to it, `team_activity` and
`auto_close_review` read as their defaults again once you return: the Team activity page
and the review sample are on, at a 5% sample, at most 10 a day and 3 per rule. Note any
values you changed and set them again after the return. Screenshots and the review ledger
stay in the store unused while the earlier build runs, and its feedback statistics count
review grades as ordinary grades; this build recognises them again from the case history.
The steps are in [Upgrades](../operations/upgrades.md#rolling-back-from-round-15).

**Required change:** none for later releases, which carry the forward contract.

### Rolling back from 0.2.0 loses what the earlier build cannot keep

Every field 0.2.0 stores is additive, and the earlier builds load documents with fields
they do not know. They drop those fields when they save a document again. After an
image-only rollback and the return:

- **Recorded risk inputs** are lost on every case the earlier build saves again. Back on
  0.2.0, such a case reads "not recorded", and its explanation uses today's weights.
- **Second-factor lock counters** reset, so a locked account can try again at once.
- **The read grants and the server-side forced password change revert** while the
  earlier build runs: a custom role without a read grant can read again, and an account
  that must change its password is not held to it. The rollback lane runs with sign-in
  off, so it does not prove these two losses; they follow from the earlier build's code.
- **The in-memory list of AI investigations** is lost, as on any restart.

Usage-ledger rows are append-only and keep their rate fields. What's new markers
survive, because the earlier build keeps personal preference entries it does not know.
The steps are in [Upgrades](../operations/upgrades.md#rolling-back-from-020).

The rollback to v0.1.1, the only installable Stable release before 0.2.0, was rehearsed
at release preparation; its result is the next section.

**Required change:** none for later releases; the earlier builds cannot be changed.

### Rolling back to v0.1.1 resets the settings it does not model

At release preparation the rollback to v0.1.1 was rehearsed from source on PostgreSQL
16.15 in the order of a real upgrade: v0.1.1 on a fresh database, 0.2.0 on it, v0.1.1
again, then 0.2.0 again. v0.1.1 booted healthy on the data 0.2.0 wrote, listed, opened
and saved its cases, read the audit log and appended to it in the widened `audit.id`,
and read the case spend from the ledger. It has no job registry, so the safe-stop of
the builds before Round 14 does not apply to it. It loses:

- **Settings it does not model.** Its graceful stop, and any settings save it makes,
  rewrite the settings document without them, so back on 0.2.0 they read as defaults:
  the sections `analyst_rule_policies`, `auto_close_review`, `chat_agent`,
  `evidence_fields`, `evidence_max_chars_per_event`, `precedent`, `replay_capture`,
  `resilience` and `team_activity`, and the newer keys inside `caps`, `enrichment`,
  `rag`, `rbac`, `runbooks`, `session_policy` and `threshold_tuning`. In each log source
  the declared severity ceiling `severity_scale_max` is reset too (a Wazuh source reads
  its seeded 16 again, any other source the 0 to 100 identity, which can change its
  severity bands), and in each suppression rule `approval_proposal_id`.
- **Recorded risk inputs** on a case it saves, and the **second-factor lock counter** on
  an account it saves.

Ledger rates, the What's new marker, the auto-close review grade and case screenshots
survive. The rehearsal ran the release's source, not a v0.1.1 Compose deployment through
the updater; that rehearsal on a Docker host is still to run (maintainer action M5, with
its steps in the [0.2.0 release record](0.2.0.md#rollback)).

**Required control:** before rolling back to v0.1.1, note every setting you changed in
0.2.0, and set those settings again after the return.

### The audit id column is widened in place on PostgreSQL

Every published release up to v0.1.12 created the PostgreSQL `audit.id` column as a
32-bit integer. On its first start on such a database, 0.2.0 widens the column and its
sequence to `bigint` in place. PostgreSQL rewrites the audit table to do it and holds an
exclusive lock on it, so a large audit table makes the first start slower and audit
writes wait until it finishes. A rollback never narrows the column again. Measured at
release preparation on PostgreSQL 16.15 with default settings and a 4 vCPU virtual
machine, with rows shaped like v0.1.1's poll row: 1 million rows (0.61 GB with indexes)
took 4 to 5 seconds, 5 million (3.06 GB) 25 seconds and 10 million (6.12 GB) 44 seconds,
inside the plan's 300-second backend timeout. The time follows the table's size on
disk, and the rewrite needs free disk about the size of the table.

**Required control:** on a very large audit table, run the two `ALTER` statements in
[Upgrades](../operations/upgrades.md#the-audit-id-column) in a maintenance window before
upgrading. If the widening fails, the backend still starts, and
`GET /api/diagnostics/health` reports the failed schema migration with the statements
to run; strict audit writes, such as approving a proposal, fail until then.

### Single replica only

Run exactly one backend replica. Signature locks, receiver ownership, schedulers,
recent-event buffers, and the realtime event bus are process-local. The storage
abstractions do not yet provide all of the leases, uniqueness constraints, and
atomic claims needed for active-active replicas.

Adding replicas now can duplicate cases or scheduled work, lose receiver ownership,
and deliver inconsistent live updates. Workspace Chat's running answers are also
process-local: the turn registry, the buffer a browser rejoins a running answer from,
Stop, and the questions-at-once bounds live in one backend process. A backend restart
ends running answers (nothing is saved for them, and the question can be asked again),
and a second replica would neither see nor stop the first one's answers. The list of AI
investigations in progress is process-local too: `GET /api/investigations/active`, the
**AI working** chip, the queue marks and the navigation count show only the runs of the
backend that serves the request, and a restart forgets them (the case itself keeps the
run's result). The guard against a second reinvestigation of the same case is held in
the same list. The [scale-out roadmap](../architecture/ingestion.md#scale-out-roadmap)
defines the required worker/lease split. The second-factor sign-in step keeps its
pending tokens in memory too, at most 10,000; the per-account failure count is stored and
stays the lasting bound.

Application background jobs do use strict-CAS mutations and renewable five-minute
leases. That narrow registry protection is not a distributed application runtime: the
runner, foreground-priority investigation gate, archive assembly slot, Inbox/SSE fan-out,
receivers, and schedulers retain process-local authorities. Continue to operate exactly
one backend replica.

### Background-job recovery, cancellation, and retention are bounded

Cancellation is cooperative and does not roll back completed items. After a lost lease,
repeat-safe export/precedent/Runbook work can retry an ambiguous item; unsafe
state-changing items fail closed rather than risk a duplicate effect. This is safer than
blind replay but is not a cross-system exactly-once transaction.

Successful submission/retry and cancel responses, plus terminal Inbox/SSE projection,
wait for the corresponding transition audit. Durable reconciliation repairs an audit
gap before projection. An audit-store outage can therefore delay visible acceptance or
completion even when underlying work is otherwise ready; this is the intended
audit-before-visible boundary, not permission to bypass the Job with a new request.

The strict-CAS registry retains at most 1,000 jobs and 8 MiB of active canonical
parameters. Terminal compaction removes large inputs/item maps and retains only bounded
failure detail. ZIP artifacts are separate filesystem state, count-pruned to the newest
50 attachments, and can disappear while the terminal job record remains. Download and
retain important artifacts independently.

Case completion links deliberately carry a privacy-bounded current status/assignee/tag
context rather than every attempted case ID. They can include other matching cases or
omit a case that changed again, so they are not exact immutable result cohorts. Audit,
case history, job counts, and bounded failures are the accountability sources.

The unified Jobs page projects related LLM Batch records for `models:read`. Only newly
accepted local rows freeze a strict, generation-bound audience, capped at 200 active
effective-`models:read` accounts, and reconcile one stable safe progress/terminal Inbox
note per recipient. Strict authorization-store outage stays pending/retryable;
permission or generation loss removes and fail-closed filters a note. The audience does
not expand later, so legacy rows, later users/grants, and recipients beyond the bound
remain list-only. Notes expose bounded provider/model copy and counts only and have no
Batch Cancel, Download, or completion toast. The bounded audience/outbox contract is
regression-backed; the Jobs list is authoritative for every non-recipient. Scheduler health is intentionally list-only
and never personal Inbox work.

Factory reset's job registry retains only one privileged actorless sanitized receipt
after purging prior Jobs, Inbox state, and artifacts. The supported single-backend-process
profile closes and drains HTTP mutation admission/SSE, quiesces tenant producers and
detached writers, and strictly clears all non-protected tenant StateStore data plus RAG,
usage/audit ledgers, runtime projections, and runtime secret overlays before auditing the
receipt and releasing its fences. This guarantee is process-local; do not claim an atomic
distributed factory reset across arbitrary application replicas. There is no synchronous reset bypass:
the retired `POST /api/admin/reset` route returns 410 and canonical mutation is a
`tiered_reset` Job. A privacy-boundary failure leaves the application fenced/degraded,
blocks ordinary work, and admits only a new freshly authorized factory-reset attempt.

### Volatile push evidence and realtime replay

Push-source browse/live-tail keeps only the latest 500 events per source in process
memory. Realtime SSE replay is also process-local. Restarting the backend clears
both, and another replica would not share them.

Cases retain selected event IDs and evidence, but the suite does not yet provide a
durable raw-event archive for pushed data. Keep the authoritative event in the
source/broker/object store during evaluation.

On a push source, correlation looks back over the last 500 events that source delivered,
held in memory and lost on restart. A rule with a long window on a busy push source
therefore sees at most those 500 events, not its whole window. A case built from a push
source always says its events are not retrievable on the Evidence tab, even while that
memory still holds them.

### Receiver supervision is process-local

Source create/update/delete and secret rotation now reconcile the live receiver set
with a coarse stop-and-rebuild cycle. A failed long-running receiver is restarted
with bounded exponential backoff, preserving broker redelivery after processing
errors. There is still no persisted last-error/restart state, lease, or distributed
ownership, and a permanently invalid configuration retries locally until corrected.
Verify the health/coverage surface after topology changes and alert on repeated
receiver restart logs during evaluation.

### Pull replay and late-arrival handling are bounded

Elasticsearch uses a PIT with `search_after` and a stable `_shard_doc` tie-breaker; an
endpoint that declines PIT falls back to offset paging. Each tick is bounded to 64 frontier
pages and 32 late-overlap pages, with remaining frontier rows continuing on the next tick. The
late-event-time overlap is five minutes and its exact recent-ID ledger is capped at 100,000 entries;
saturation disables optional late acceptance rather than risking replay.

The first-class Elasticsearch path uses PIT. The offset fallback is safe for a
quiescent view but is not claimed exactly-once while an index refreshes. Monitor
cursor saturation/catch-up lag and retain the source long enough to replay events
outside the five-minute overlap.

### Default event routing requires workload calibration

Source-native alert feeds are prioritised for investigation. Raw event feeds use a
pre-enrichment routing score normalised over the signals that are actually available,
plus per-tick and hard daily-budget bounds. Extreme zero-config bursts can now cross
the balanced floor while ordinary activity remains a candidate; the canonical
persisted risk score and deterministic case decision are unchanged. These profile
floors have not yet been benchmarked across representative source mixes. Candidates
deferred only by the per-tick cap are now read from durable case state and drained on
a later quiet tick; risk/policy candidates intentionally await operator action or new
evidence.

Since 0.2.1, a feed declared as **Events** sends a cluster to an investigation only when a
signal fires (Settings → Advanced → Event routing, **On a signal** by default), and event
investigations stop at the events share of the budget (60% by default); feeds that declare
no role keep the routing score described above. See
[Automation](../automation/index.md#event-routing).

Do not assume “all events are read” means “all events receive an LLM call.” That
would be prohibitively expensive. Validate that enabled deterministic detectors,
baselines, and risk settings produce the expected candidates and latency for each
source.

### Noise Reduction case drill-down is bounded by the loaded Cases window

Noise Reduction aggregate counts can cover more records than the Cases page loads in
one request. Outcome activation applies the exact Auto-cleared, Escalated, or
Closed-by-human definition and selected time window to that loaded set, but the visible
rows are a lower bound when the case store reports more records than were fetched.

Use the aggregate stage count, counter-coverage state, and truncation notices for volume
reporting. A complete drill-down requires server-side time/outcome filtering with
cursor pagination rather than a larger hard client limit.

### Dashboard figures are exact up to 20,000 cases per window

The store-wide case totals are exact at any store size: the Open cases stock and the
case counts on **Analytics → Metrics** (Total cases (all time), and the counts by
status, verdict, and disposition). Every other dashboard figure, including every
Overview figure for the selected window (Total cases, Total critical, Resolved or closed,
Auto-closed, and the AI-verdict FP rate) and the heavier rollups (timing, verdict mix,
ATT&CK coverage, auto-close health, agent improvement, and similar), analyses every case
in its window up to 20,000 cases. A larger window, typically all time on a large store,
is analysed over its newest 20,000 cases and reported as truncated with the exact window
size: its counts show as lower bounds (`≥`) and its rates are withheld. Chat's case
counts and breakdowns have no such bound, so for a window that large the chat figure and
the dashboard figure differ, and the chat figure is the exact one.

### Chat conversation summaries are not shown

When a long conversation is summarised to fit the model's context window, the run log
says so, but the summary text itself is not shown anywhere in the console or returned by
an API route. It stays inside the conversation's stored data and is used only as
untrusted context for later questions.

### The context note overstates in Case Manager chat

The composer's context card says "Long conversations are summarised automatically near
the limit, so the chat keeps going. There is no hard cap." That holds for a saved
Workspace conversation. Case Manager chat, and a Workspace conversation that is not
saved, keep no running summary: when the conversation outgrows the model's context
window, only the newest exchanges that fit are sent, and the oldest are left out without
a notice. The card shows the same note there.

### Chat suggestions have bounded scope

The suggested questions on a new chat follow each analyst's own visits: a first visit
after 8 hours or more away counts as the start of a shift, and the handoff card appears 7
to 13 hours later. There is no configured team shift schedule. While row-level object
scope is turned on for a role, no suggestion about cases and no "Since …" line is shown,
because chat's case lookups do not apply that scope yet and a suggestion must never state
a count its answer would contradict. Case lists in chat answers name a case by its title
and a short ID until the lookups return case numbers, and chat cannot yet filter cases by
the signed-in analyst, so the answer to "Which of my open cases should I work on first?"
says so and shows the open queue by assignee.

### Case chat is a sixth tab

A case has six tabs this release: Summary (the Brief in 0.2.0), Evidence, AI
investigation, Response, Activity and Chat. Alt+2, Alt+4 and Alt+5 open different tabs than in earlier releases, and Chat
moved to Alt+6. A later release is planned to move case chat into the case facts column,
which brings the tabs back to five and changes the keys again.

### Explanations of older records use today's settings

Cases scored, decisions made and model calls recorded before 0.2.0 did not keep their
inputs, thresholds or rates. Their explanations say "not recorded" and, where they can,
use today's weights or policy, marked as such. A model call recorded before 0.2.0 shows
its stored cost and says its rates were not recorded; it is never repriced. On
Elasticsearch, a deployment
whose client may not read or change index templates cannot add the new cases mapping,
so its cases keep no risk inputs either; the backend logs this once.

### Single sign-on maps only built-in roles

A provider's default role and each group mapping must be a built-in role, and a custom
role name is refused when the provider is saved. Mapping a group to a custom role is in
the backlog. A provider saved before 0.2.0 with a custom role value is kept as stored
until it is next changed. Give an SSO user custom-role grants on their account after
their first sign-in. A generic OIDC provider saved with no display name shows its id on its
sign-in button; give it a display name.

### Single sign-on behind a TLS ingress

The backend builds the single sign-on callback address from the request it receives. In the
reference Compose stack that request comes from the Web container over plain HTTP, and the
backend image runs without trusting the Web container's forwarded headers, so behind a TLS
ingress the callback it sends to the identity provider starts with `http://` although the
provider editor's **Callback URL** shows the `https://` address. A provider registered with
the `https://` callback then refuses the sign-in with a redirect URI mismatch. This holds in
0.2.0 and 0.2.1. To check, open `https://<your host>/api/auth/sso/authorize?provider=<id>` and
read the `redirect_uri` parameter of the returned `auth_url`: when it starts with
`http%3A%2F%2F`, SSO cannot complete behind that ingress. Use password sign-in with two-factor
authentication there, and keep a local administrator account.

### Two-factor setup screens differ

The optional **Secure your account** step of the first-run setup keeps the Settings card
layout: the QR code beside the text and a secret that is cut off. In the required
two-factor setup on the sign-in page, the "I have saved my recovery codes" box and the
Copy, Copy all and Download buttons are smaller than 44 px on a phone.

### The sign-in code step draws six boxes (resolved in 0.2.1)

The sign-in's second-factor challenge now carries `mfa_digits`, and the signed-in account
carries it too, so the **Enter your code** step and the **Confirm your identity** dialog
draw and check as many digits as `mfa.digits` asks for (6 to 8), as MFA setup does.

### Cost figures in recorded text follow cost:view, but search still matches them

Without `cost:view`, the cost figures in the text of a case's timeout, decision, runbook
AI and budget rows, and in a replay experiment's spend row, read "hidden", and amounts
"(amount hidden)": in the trace, the timeline, the activity feed, the case rationale,
chat answers about the case, the Audit log list and record, and an audit log export. A
budget refusal's reason shown on a case reads "(amount hidden)" too. Tool output and log
evidence are shown as they were recorded and are never rewritten. Three limits remain:

- Search reads the stored text. A person without `cost:view` can still search the Audit
  log, or filter an audit log export, by free text such as a cost figure, and a row that
  matches shows that the hidden figure is there.
- The full application export (`data_export:export`) keeps every audit row, and a budget
  refusal's figure in the case's error text, as stored: it is an administrator backup.
- A replay experiment's own job record shows its spend to the person who ran it: its
  cancel reason ("replay spend bound $... reached") and its report. That person set the
  bound and needs `models:manage`; the reason is written to no audit row.

### Demo user and host cases score low

The seeded Demo runs with the tenant's asset criticality map, which is normally empty, so
its user and host cases score about 10 to 40 and their impact reads low. A Demo asset map
would raise about half of the seeded scores by some 9 points and change two seeded
cases; it is not shipped.

### The Demo does not show every live behaviour

- A change to the auto-close policy in **Settings** changes the sentence in a case's
  Summary Decision, but the Demo keeps deciding with its own policy, so the two disagree until
  you undo the change.
- The Demo runs every AI investigation at once, without the investigation slots, so "AI
  queued" and the queue's notice about waiting runs never show there.
- The seeded cases were decided without a recorded gate, so their decision explanations use
  today's thresholds until you reinvestigate a case.

### Entity investigation searches one pull source

With no source named, **Run investigation** on Entity investigation searches the main log
source first, then, in Demo Mode, the other Demo sources, or otherwise the recent events each
push source delivered (up to its last 500, held in memory). Other pull sources are not
searched, so name the source when the entity's events are in one of them. The first source
with matching events builds the case, even when a later source matches in a shorter window.

### A lookback in months is read as minutes

A lookback written with an upper-case `M` for months, such as `now-1M`, is searched as one
minute, while the case's sentence says "in the last month". Write months as days (`now-30d`).
The default lookback and the widening windows (24 hours, 7 days, 30 days and 365 days) are
not affected.

### Small gaps in AI run signals and explanations

- In a bulk close or status dialog, the end of an AI run on the case you are looking at is
  announced twice: once by the dialog's note and once by the case header's chip.
- Chat answers and the knowledge text show a case's trigger sentence as it was stored, so a
  severity range with the same number at both ends reads as a range there. The Console reads
  it as one value.
- The auto-close review medians on Agent effectiveness show no worked median, and the
  explanation of why a case was investigated still names the feed setting `severity_floor`
  in the engine's spelling.
- At 1440 px with the navigation expanded, the case page is a little narrower than the case
  facts column needs, so the facts open as a side sheet. Collapse the navigation or fold the
  queue with `[` to show them beside the tabs.

### A copied event id can stand in during a reinvestigation

The Evidence tab reads each of a case's events by its index and id. A reinvestigation still
rebuilds the case's evidence by event id alone, so where the same id exists in other indices
of the source's data view, a copy from another index can stand in for the case's own event in
that run's evidence.

### Three accessibility findings remain

The closing accessibility check of 0.2.0 left three findings that are not serious:

- Seven tables, among them Users, Models and Roles & permissions, have a column of row
  actions with no header text, so a screen reader reads an empty column header there.
- The title of an alert is a level 5 heading, so a heading level is skipped in the Demo
  section of Settings, in the Reinvestigate dialog and in the close dialog while an AI run
  works.
- A hover card or tooltip that opens while the page scrolls, such as a trend card on
  Overview, sits outside the page's landmark regions.

### Screenshots are checked, not decoded

The server never decodes a screenshot's pixels and has no image library. It accepts PNG,
JPEG and WebP by their magic bytes, checks each file's structure, removes its metadata,
and refuses an image over 2 MiB, 8,192 pixels a side or 40 megapixels. The compressed
image data and a colour profile are stored as sent, so a crafted image aimed at a
browser's image decoder is not detected; the type allowlist, the structure check, the size
limits, sign-in, the audit row and strict response headers are the mitigations. The server
does not re-encode or downscale either: the Console does that before it uploads, so an API
client must send an image that already fits. A screenshot without a thumbnail is served in
full for `variant=thumb`, and the Console shows **No preview** for it in the gallery.

The upload bounds of 30 a minute and 2 at once per person are kept in the backend
process, like the other request bounds. A deleted screenshot keeps its caption, uploader
and time on the case; a case keeps at most 100 such entries, the oldest dropped first.

### Team activity counts are bounded and come from the audit log

Team activity counts audit rows, not distinct cases, in calendar days of the SLA time
zone; there are no shift-based buckets. It reads at most 92 days (`422
team_window_too_long`) and at most 250,000 audit rows. On Elasticsearch, a read that
cannot hold a point in time stops at 10,000 rows, and a store without paging support stops
at its own scan limit; the page then marks its counts as lower bounds ("at least") and
says why (`partial_reason` `row_limit` or `store_limit`). The median time to acknowledge
covers at most 5,000 cases and is left out above that. Answers are cached per viewer and
window for 60 seconds, so a new action can take that long to appear.

The audit row of a case action, assignment, tag change or comment is still written after
the change (best effort), so an action whose row could not be written is not counted.
Rows written before Round 15 or with sign-in off may name no person; they are grouped as
**Not attributed** and have no events list. Counts last as long as the audit rows do.

### Auto-close review bounds

- **Not a blind review.** The review card asks for the reviewer's own classification
  before it shows the AI verdict, but the rest of the case page still shows the verdict
  while a review is pending.
- **Agreement describes the sample only.** It is unweighted and is not an estimate of
  auto-close precision; the rate and its interval appear only from 30 reviews.
- **No backfill and a bounded ledger.** Sampling starts with the first automatic close
  after the upgrade. The ledger keeps the newest 2,000 picks (completed and expired ones are
  dropped first) and the daily counts for 90 days; once a pick is dropped, a case that is
  closed automatically again can be picked again, and the Agent effectiveness module marks
  a window that reaches past the dropped picks as incomplete. Its count of eligible
  automatic closes reads at most 20,000 cases and says when it could not read them all.
- **The Review scope reads whole cases.** `GET /api/cases?review=` reads every case the
  ledger names for that state (up to 2,000) on each request before it filters and pages
  them.
- **A pick on a case reopened outside the review stays pending.** It stays in the Review
  scope and its count, and a review of it is refused with `409 review_not_agent_closed`
  until the case is closed again.
- **One review at a time per process.** Recording a review is serialised by a lock in the
  backend process, and the ledger by strict compare-and-set; run one backend replica.
- **Bulk changes leave out agent-closed cases in the Console only.** Bulk Set status and
  Set disposition in Case Manager and Cases leave out the cases the AI agent closed among
  those the Console has loaded. A selected case the Console never loaded is sent as
  before, and the bulk API and jobs do not refuse agent-closed cases.

### Baseline learning and anomaly promotion are separate

The normal pull/push path now observes and persists aggregate-only source and cluster
volume series, so the baseline genuinely warms across restarts without retaining raw
logs or affecting case decisions. Its realtime anomaly signal remains advisory. An
automatic anomaly detection is promoted through the separate event funnel only when
that funnel's baseline/batch gates are enabled.

Before treating adaptive detection as autonomous, validate warm-up, late data,
poisoning bounds, drift, false-positive feedback, candidate deduplication, and
rollback on a replayable workload. Keep baseline changes versioned and outside the
deterministic close/escalate policy.

### The daily budget is a preflight ceiling, not an atomic reservation

The default application budget is enabled at `$10/day`, warns at 80%, and blocks new
provider calls over the ceiling; a blocked investigation persists/fails safe to
`NEEDS_HUMAN`. Workspace and Case Manager chat are outside this budget, daily and
monthly: their calls are ledgered but neither blocked by nor counted toward it. Chat
spend is bounded only by the optional daily chat spending limit (there is no monthly
chat limit), which is off by default and, like the budget,
is a preflight check: concurrent chat calls already in flight can finish above it. The check does not reserve spend atomically, so calls already in flight
can finish above the boundary. It also cannot prevent costs created outside this
backend. Keep concurrency conservative, configure provider-side budgets/rate limits,
and alert on ledger/provider disagreement.

### Discounted inference depends on provider capacity and reporting

Compatible official OpenAI alert/case work prefers live Flex, but Flex is a
best-effort service tier. Eligibility is intentionally narrow and the configured
standard fallback may cost more than Flex. The Agentic SOC ledger records the tier
actually returned; it remains an estimate and must be reconciled with provider
billing. The separate asynchronous Batch queue is opt-in and can add material
latency or return results out of order.

Batch submission uses a durable five-minute lease so the immediate submit path and
the scheduler do not POST the same local outbox concurrently. Provider acceptance and
local provider-ID persistence still cannot be one transaction; a process failure in
that narrow boundary can be retried after lease expiry because neither bundled API
offers a universal recovery/idempotency key. SQL-backed state uses an atomic revision
predicate across workers. The bundled Elasticsearch state path uses native
sequence-number/primary-term optimistic concurrency (and create-only insertion) for
the shared Batch registry, so submission and re-entry claims are CAS-safe across
backend workers. This narrow Batch guarantee does not remove the application-wide
single-replica constraint above: receivers, schedulers, case signatures, recent-event
buffers, and realtime delivery still lack distributed ownership.

### Portable export is not backup or tenant isolation

The primary Data export workflow now submits a background archive or segment job. Both
walk every selected scope server-side and retain one verified ZIP; the segment strategy
packages its internal numbered envelopes rather than asking the browser to remain open.
The 5,000-record and 25 MiB limits are per internal page/segment, not archive lifetime
bounds. Only one archive assembly slot exists per backend process, and the artifact must
fit available server disk. The older direct archive/segment endpoints remain executable,
explicitly OpenAPI-deprecated compatibility primitives with their synchronous/proxy-
timeout and cursor constraints. They are not canonical Console workflows.

An artifact proves that the server completed and verified the ZIP, not that selected
scopes share a transaction or that a download reached the client. It covers only
selected supported safe scopes, excludes secrets/users/sessions/chat/collaboration/user
preferences/raw logs/raw knowledge chunks, and has no import endpoint. It is suitable
for support and offline analysis, not disaster recovery. Elasticsearch cases/audit/
usage use a PIT; SQL reports a bounded-at-start, non-exact view, and configuration/KV
scopes report live-at-read semantics. PIT cursors expire after ten minutes without
renewal and must be restarted after expiration or backend restart. Automation/knowledge collections
are still materialized before response slicing, so very large catalogs can consume
server memory even though responses stay bounded.
`data_export:export` is also broad scope access rather than per-analyst row isolation;
grant it to custom roles only after reviewing the disclosure boundary.

Job artifacts are retained separately from StateStore metadata and only for the newest
50 attachments. A terminal export row can therefore outlive its Download action. This
count-bounded cache is not an evidence-retention or disaster-recovery policy.

The Console is Jobs-only for long work, but direct precedent bootstrap, RAG import, and
full-catalog Runbook reindex also remain executable OpenAPI-deprecated compatibility
primitives. They retain their request-bound behavior and do not inherit the durable Job
surface merely because an equivalent Job kind exists. Targeted single-Runbook reindex
remains a normal direct operation. Direct reset and storage apply are the exception:
those mutations return 410 rather than executing.

### Storage lifecycle does not yet provide end-to-end archival

The desired default is 180 days Hot, 90 days Warm, and archive from day 270 to AWS
S3 Glacier Flexible Retrieval, with deletion permanently off. Native enforcement is
currently narrower than that desired policy:

- Elasticsearch ILM is applied only to append-only audit and usage/cost ledgers,
  and only after an explicit capability preview plus a freshly authenticated
  `storage_lifecycle_apply` Job;
- mutable cases and live metadata stay Hot;
- PostgreSQL is advisory until partitioning/tablespace/scheduler work exists;
- SQLite is export-only; and
- connected SIEM/log retention remains external and read-only.

The retired direct `POST /api/storage/lifecycle/apply` mutation returns 410; GET, PUT,
and preview remain direct. This prevents a synchronous bypass around the durable Job.

There is no independent Glacier writer, immutable manifest, checksum verifier,
catalog, or tested restore workflow yet. Consequently Archive is reported as not
configured and Warm data is not deleted. Do not work around this by transitioning an
Elasticsearch snapshot-repository prefix to Glacier: Elasticsearch requires direct
access to every repository object and the transition can make snapshots unusable.

### Mapping is not yet a versioned lifecycle

The current sample analyser offers deterministic suggestions from a pasted record;
it does not profile a representative sample, persist immutable mapping versions,
dual-run in shadow, monitor drift, or roll back automatically. Operators own field
validation and should start with synthetic data. The target workflow is documented
under [the mapping assistant](../architecture/ingestion.md#normalisation-and-the-mapping-assistant).

### Campaign operation is single-replica and active-view only

Campaign correlation now enforces configured hourly/daily/weekly/manual cadence,
performs full-set active reconciliation, removes stale campaigns from the current
view, and records a durable last-success anchor. It remains an in-process worker with
no distributed lease or concurrent-replica ownership. Full-set replacement also does
not preserve an immutable campaign split/merge/expiry lifecycle. Scans and component
sizes remain bounded. Treat the result as the current advisory related-case view, not
an incident-history ledger.

### Intelligence improvement evidence is deliberately bounded

- Threshold tuning observes broadly but learns only from independently
  analyst-confirmed outcomes. It is review-first by default; sparse labels produce
  Collecting/proposals rather than an automatic-learning claim.
- Telemetry recommendations require versioned query/tool proof and support only the
  three v1 mappings for outbound DNS, endpoint process, and identity authentication.
  The scan stops at 20,000 cases and reports truncation. Missing connectors alone are
  never evidence.
- The runbook match preview reads the last 500 cases of the last 30 days. When a month
  of runs is too large to count in full, the runbook figures read "at least". Matching
  is exact and deterministic. A runbook that was published is never deleted, only
  retired.
- Scheduler health is process-local. Tuner/campaign success anchors recover from
  durable state; the event-driven baseline producer reports on-ingest attempt,
  confirmed-success, error, and processed evidence independently of the cadence-loop
  runtime flag. Distributed ownership and a complete immutable attempt history are not
  implemented.
- Local embedding fallback is explicitly marked and is not equivalent to a provider
  embedding. Changing embedding space requires managed-corpus reseeding, so retrieval
  may be temporarily incomplete while that reconciliation runs.

### Connector-specific boundaries

- Syslog supports UDP, TCP, and TLS 1.2+; TLS requires mounted certificate/private-key
  files, and optional client-CA verification enables mTLS. TLS configuration is
  fail-closed rather than silently falling back to plaintext.
- S3 supports text formats and gzip, but not Security Lake OCSF Parquet.
- MQTT currently schedules processing from its client callback, so protocol
  acknowledgement can precede a successful ingest; exclude it from loss-intolerant
  evaluations until manual acknowledgement is implemented.
- Queue/cloud/object-store clients ship in the default `full` image but are absent
  from the explicitly lean `core` target; neither target implies live certification.
- Native pull/search connectors for Splunk, Sentinel, QRadar, Chronicle,
  CrowdStrike, SentinelOne, and Defender are reserved but not implemented.
- There is no published live-vendor, throughput, or long-duration soak matrix.

See the [source support matrix](../sources/support-matrix.md) for exact package and
protocol status.

### Deployment hardening is operator-owned

The Compose stack is an evaluation topology. Do not expose backend, database,
receiver, or web ports directly to the internet. Production work still needs a
trusted TLS ingress, network policy, secure-cookie/auth settings, credential
rotation, state backup/restore, log retention, monitoring, image scanning, and a
documented incident/upgrade procedure.

The project has not published a compliance certification or an independent
production security assessment for version 0.2.

## What is safe to evaluate

Use generated or non-sensitive data on one backend replica. Keep the original event
in a durable source, use least-privilege source credentials, enable authentication,
rotate default/demo credentials, and rehearse every documented upgrade or reset on a
backup before applying it to retained state.

Suitable evaluation goals include:

- UI and analyst workflow review;
- deterministic OCSF mapping checks;
- rule/correlation quality on replayable synthetic datasets;
- model quality and cost-ledger comparison;
- case provenance, audit, collaboration, and notification UX;
- fault-injection and performance work needed to close the blockers above.

Version 0.2 should not be marketed as lossless, horizontally scalable, production
certified, or independently assessed until the corresponding evidence is published.

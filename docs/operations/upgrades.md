---
title: Upgrades and promotion
description: Promote Agentic SOC from Testing to Stable/main and upgrade versioned deployments safely.
---

# Upgrades and promotion

Agentic SOC's intended release contract uses two permanent branches:

```text
feature branches → Testing → main (Stable)
```

`Testing` is the integration and acceptance branch. `main` is the supported Stable
branch. The current release is represented as `0.2.1` in packages/images and is
Stable only from the exact accepted `main` commit with the immutable `v0.2.1` tag; it is
installable once its complete signed/public artifact set passes every publication and
canonical runtime acceptance gate. Its documentation line is `0.2`.

!!! note "Canonical topology and administrative controls"

    The remote uses `Testing` for integration and `main` for accepted Stable source. Version 0.2.1 is Stable only when the exact verified `main`
    commit has the immutable `v0.2.1` tag, matching signed/public artifacts, and
    completed canonical runtime acceptance. The `v0.2.0` tag and its signed release were
    published on 2026-12-02; its canonical runtime acceptance is still open, so the last
    Stable release verified as installable remains v0.1.1.
    Pull-request protections,
    required checks, and release-environment policy are repository settings rather
    than source-code guarantees. Administrators must verify them independently;
    branch and tag names alone do not prove acceptance.

    The immutable `v0.1.4` and `v0.1.5` tags are failed, non-installable publication
    attempts. Neither has the canonical signed plan and public GitHub Release needed
    for installation. Never use them as deployment, bootstrap, or update sources.

    The immutable `v0.1.6` tag has valid signed/public artifacts, but canonical
    macOS Bash 3.2 bootstrap acceptance failed before supervisor installation. It
    remains historical evidence and is not a supported deployment, bootstrap, or
    update source.

    The immutable `v0.1.7` tag also has valid signed/public artifacts. Canonical
    Docker Desktop acceptance reached the updater container, then `cap_drop: ALL`
    denied its unconditional control-socket ownership change before `/v1/status`.
    It is also historical, superseded, and not a supported installation source.

    The immutable `v0.1.8` tag also has valid signed/public artifacts. Canonical
    bootstrap reached signed-plan verification, where cosign 3 tried to initialize
    its default TUF cache at `/root/.sigstore` beneath the updater's read-only root
    filesystem. It is historical, bootstrap-blocked, and superseded.

    The immutable `v0.1.9` tag built, signed, and anonymously proved all three
    images, but constrained plan verification could not traverse the runner-owned
    verification directory. The workflow stopped before GitHub Release publication,
    so no installable signed plan exists for that tag. It is also historical,
    bootstrap-blocked, and superseded by 0.2.0.

    The immutable `v0.1.10` tag passed source and exact-tag CI, then its signed-release
    workflow timed out while the architecture-neutral Web Console builder ran under
    target emulation. It has no complete three-image set, canonical signed plan,
    GitHub Release, Stable tags, or Stable Help Center. It is non-installable,
    superseded, and must never be moved, reused, or used as an update source.

    The immutable `v0.1.11` tag passed every image and plan-verification gate,
    including verification inside the constrained updater. Its post-verification
    cleanup then failed before attestations, GitHub Release, canonical asset,
    Stable-tag, or Stable-documentation publication. It too is non-installable,
    superseded, and immutable.

    The immutable `v0.1.12` tag completed protected source and exact-tag CI and the
    full signed/public release: all three dual-platform digest images, attestations,
    canonical plan and bundle, GitHub Release, Stable aliases, Stable documentation,
    anonymous reads, and keyless signatures verified. Canonical v0.1.1 bootstrap
    then failed closed before application mutation because both legacy application
    images omit the state-schema label and the updater compared one normalized
    absence with one raw absence. It is cryptographically valid but
    bootstrap-blocked, superseded, and not a supported installation source.

## Promotion gate

Before promoting `Testing` to `main`:

- review the complete diff and release notes;
- pass backend, web, generated-contract, version-consistency, Compose, and documentation
  gates;
- exercise clean install, restart, source ingest, investigation, authentication, and
  notification smoke tests;
- back up and restore the reference state backend;
- record known limitations and rollback criteria;
- ensure every package, image, OpenAPI document, and documentation page uses the same
  release identity.

Promote through a reviewed pull request. Tag the accepted `main` commit `v0.2.2` and
publish artifacts identified by digest. Do not move a release tag.

### Version and promotion checklist

1. Update the root `VERSION` once; synchronize backend/package metadata, web
   package and lockfile, OpenAPI, Compose build defaults, Docker labels, MkDocs,
   release notes, and the matching documentation line. Keep one active
   `[Unreleased]` section during development; the final frozen preparation moves its
   accepted entries under `[X.Y.Z]`, opens a fresh `[Unreleased]`, and then promotes
   that exact prepared tree without drift.
2. Run `python3 scripts/check_version.py` and `python3 scripts/check_docs.py`.
3. Run the complete backend suite and the Console typecheck, lint, design gates,
   test, and production build.
4. Regenerate and verify OpenAPI/TypeScript contracts; validate both Compose files;
   build the strict docs site.
5. Build the candidate with `TLSOC_RELEASE_CHANNEL=testing` plus its exact
   `TLSOC_BUILD_SHA` and `TLSOC_BUILD_DATE`. Confirm the OCI source URL (the
   Dockerfile defaults to this repository; forks must override the build argument),
   then record digests and `/api/health/build-info`.
6. Freeze and accept that Testing source tree. Promote it without content changes
   through the protected PR, then rerun the full gate on the resulting `main` SHA.
7. Build that verified SHA with `TLSOC_RELEASE_CHANNEL=stable`, tag it exactly once,
   publish by digest, and let the docs workflow move `stable`/`latest`.

`TLSOC_VERSION` and `TLSOC_RELEASE_CHANNEL` answer different questions. Promoting
`0.2.2` from Testing to Stable changes provenance, not its SemVer.

## Supported one-click upgrades

Agentic SOC 0.2 includes the updater foundation for the reference deployment (since
0.2.0; 0.2.1 moves only the updater's own version), and a release becomes installable only
after it completes the immutable Stable publication and canonical runtime acceptance gates.
After one explicit bootstrap, a built-in `super_admin` can authorize a compatible
Stable release from the Console and the updater performs the host-side work. The
ordinary backend and browser never receive Docker access, registry credentials,
arbitrary command execution, or a writable deployment file.

The 0.2.0 updater bakes
`TUF_ROOT=/var/lib/agentic-soc-updater/sigstore-root`, so cosign's TUF trust state
lives on the existing writable updater-state volume while the root filesystem stays
read-only. Stable publication materializes the canonical plan and bundle as read-only
files beneath an explicitly traversable verification directory, then verifies them
inside the real digest-pinned updater under the production `read-only`, `cap_drop: ALL`, and
`no-new-privileges` constraints. Its architecture-neutral Web Console documentation
and application builder stages run on BuildKit's native platform while the final
nginx runtime remains target-platform-specific. After the constrained verifier exits,
release-fixture cleanup restores its runner-owned parent directory to private mode
`0700`, then removes it; the plan and bundle remain mode `0444` beneath mode `0555`
throughout verification. There is no state-schema,
updater-protocol, process-privilege, or frozen-base change. The publisher identity
does change, to the renamed repository; see "The repository was renamed" below.

The first implementation is deliberately narrow:

| Requirement | Supported value |
| --- | --- |
| Deployment | Unmodified reference standalone Compose project `tlsoc-agentic-soc` |
| Application state | The reference `tlsoc-postgres` PostgreSQL service |
| Runtime shape | One backend, one Web, and one updater container with canonical service/container names |
| Release channel | Immutable Stable tag and GitHub Release |
| Updated components | Backend, Web Console, installed Help Center, and a compatible updater |
| Infrastructure | Existing PostgreSQL and Redis versions remain operator managed |

SQLite, Elasticsearch-owned state, external PostgreSQL, the legacy ELK merge,
Kubernetes, horizontal replicas, a modified/forked Compose topology, or an update
requiring an unknown state transform fails closed as **Manual upgrade required**. A
source branch, mutable image tag, or bare SemVer is never sufficient installation
authority.

The updater does not download, replace, or rewrite the host's base
`deploy/docker-compose.agnostic.yml`. Every one-click target must therefore name the
same canonical base-file SHA-256 that is mounted on the host. A release that changes
that file is a manual upgrade even when every image and signature is otherwise valid.

### The unavoidable first bootstrap

An installation made before the updater exists cannot grant itself host update
authority. The supported transition from the final pre-supervisor Stable release,
v0.1.1, to v0.2.1 therefore requires one host-authorized bootstrap. On the host:

1. keep the existing reference PostgreSQL Compose deployment running;
2. configure durable `.env` values for `TLSOC_PG_PASSWORD`,
   `TLSOC_AUTH_ENABLED=true`, a `TLSOC_AUTH_JWT_SECRET` of at least 32 characters,
   and the trusted repository, exactly
   `AGENTIC_SOC_UPDATE_REPOSITORY=ARYDESTROYER/Kavach-AgenticSOC`. A v0.1.1 `.env`
   usually has no such line or names the repository's former name; add or change it
   first. The bootstrap refuses a missing line, the former name in any letter case,
   and the new name in the wrong letter case, prints the line to add, and never
   edits `.env`;
3. after the complete publication and acceptance evidence verifies, check out the
   clean, exact annotated `v0.2.1` tag whose commit is contained in
   `origin/main`; and
4. run `./scripts/bootstrap-updater.sh` from that checkout.

The script refuses an unclean checkout, a lightweight or mismatched tag, a tag whose
commit is not contained in `origin/main`, an unsupported running topology, or missing
durable secrets. If no supervisor exists, it installs one. If a supervisor exists, the
script first reads its private status: it reuses a healthy compatible idle supervisor
only when its reported updater version exactly matches the target release, or replaces
an idle protocol-, capability-, readiness-, or version-incompatible one while
preserving the active digest override. When
no active override exists, it instead records the exact immutable image ID of the prior
supervisor in a restricted recovery override. Either form is restored if installation
fails before job submission, and the temporary preserved copy is removed only after
the signed update succeeds. Before sending `/v1/jobs`, bootstrap transfers lifecycle
ownership to the durable supervisor. Its EXIT trap never rewrites release pins after
that boundary, including when the client loses an accepted response. One mode-0600,
unpredictable start key is retained per release commit and reused after interruption;
it is deleted only after bootstrap observes that exact job terminal. An unreadable or
invalid supervisor or any active job fails closed for operator recovery; bootstrap
never force-replaces work in progress.
It builds only the initial supervisor transport from the verified checkout, then
asks that supervisor to fetch, verify, preflight, and apply the signed v0.2.1 plan.
The full transition therefore uses the same digest-pinned pull, quiesce, verified
backup, identity/health checks, durable receipt, and automatic rollback state machine
as later Console-initiated updates. It is not an unverified local rebuild of the
application pair.

!!! warning "Testing/source builds are not bootstrap identities"

    A Testing- or source-built 0.1.3 deployment, the non-installable `v0.1.4` /
    `v0.1.5` publication attempts, and the published-but-bootstrap-blocked `v0.1.6`
    through `v0.1.8` records and the failed-publication `v0.1.9` through `v0.1.11` records cannot be
    relabelled Stable. If an earlier attempt left
    an inspectable idle older supervisor while the application
    remained on v0.1.1, the v0.2.1 bootstrap preserves durable state and replaces
    that version-mismatched supervisor before signed-plan verification. Reconcile
    other states only through the documented 0.2.1 path appropriate to their actual
    installed release. Bootstrap also requires a strictly newer target, so an
    already-running 0.2.1 deployment cannot bootstrap itself from the 0.2.1 plan.

### The repository was renamed

The repository is now `ARYDESTROYER/Kavach-AgenticSOC`. From 0.2.0 on, that name is
the update trust root: the signing identity of every release plan, the GHCR namespace
`ghcr.io/arydestroyer/kavach-agenticsoc`, the OCI source label, the release discovery
default and the public documentation address. The updater passes it verbatim to the
signature check, which compares it exactly, letter case included.

- The frozen base Compose file cannot change under updater protocol 1, so it still
  defaults `AGENTIC_SOC_UPDATE_REPOSITORY` to the former name. That is why the
  bootstrap requires the line in `.env` (step 2 above).
- Artifacts of v0.1.12 and earlier stay valid under the former identity. They are
  not re-signed.
- GitHub does not redirect project Pages after a rename, so old
  `arydestroyer.github.io/Agentic-Kibana/` links answer 404. The public Help Center is
  now `https://arydestroyer.github.io/Kavach-AgenticSOC/`.
- A saved **Updates & releases** preference that names the former repository, in any
  letter case and with or without `.git`, reads as the new repository. Any other
  repository, a fork included, is kept.

Once a supported 0.2.0 deployment has the supervisor, later compatible Stable
releases can be applied from the Console: a bootstrapped 0.2.0 reaches 0.2.1 through
**Update v0.2.1**, which also replaces its installed supervisor (the updater's version
moves from 0.2.0 to 0.2.1), with no second bootstrap. A missing supervisor or a safely inspectable,
idle older protocol or version is remediated by the host-authorized bootstrap; active, unreadable,
or invalid supervisor state remains an explicit manual blocker. The product never
labels any of those states one-click ready before reconciliation succeeds.

After bootstrap, use `./scripts/agentic-soc-compose.sh` for **every** manual Compose
lifecycle command. The wrapper fixes the reference project identity and automatically
layers `.agentic-soc-runtime/active-release.compose.yml`, which contains the
supervisor-selected public digest pins. Running raw `docker compose -f
deploy/docker-compose.agnostic.yml ...` after bootstrap can silently bypass those
pins and is unsupported.

The signed target override is not made active when images are pulled or when the
supervisor hands off to its target image. It remains a private pending file until the
backend writer is stopped, the PostgreSQL backup is checksumed and catalog-verified,
and cancellation is durably closed. Promotion to the updater-private and host-visible
active overrides is the deployment switch boundary.

The wrapper and supervisor serialize mutations through the same advisory lifecycle
lock. `ps`, `logs`, `config`, and other read-only inspection commands remain usable
during an update; `up`, `down`, `restart`, `stop`, `rm`, `pull`, and other mutating or
unknown commands are refused until the durable job is terminal. A restart clears a
leftover marker only when it names an exact terminal job in the updater ledger.
Malformed, unknown, orphaned, or non-terminal markers stay fail-closed for operator
recovery. Direct raw Compose commands bypass this guard as well as the digest override
and remain unsupported.

The updater fsyncs the recoverable queued job before publishing its lifecycle marker;
the idempotency map is only a repairable index. Preflight reservations and start,
cancel, and rollback intents embed their request keys in the same authoritative record
as the accepted intent. Startup repairs missing indexes from those records. On restart,
a marker therefore has durable job truth, while a queued job saved just before marker
publication resumes by acquiring the lock and revalidating mutable deployment state
before any host mutation.

### What every installable release carries

The immutable GitHub Release includes a canonical signed upgrade plan and signature
bundle. The plan is data, not a shell script. It contains only schema-versioned,
allow-listed fields:

- the exact tag, version, Stable channel, source commit, publication time, and
  minimum updater protocol;
- exact digest-pinned backend, Web, and updater images from the trusted repository;
- supported source versions, PostgreSQL state backend, state-schema identity,
  pinned version-invariant v1 reference-Compose SHA-256, and whether a verified
  backup is mandatory;
- an allow-listed migration strategy identifier; and
- bounded readiness and observation timeouts.

It cannot carry a shell command, host path, Compose fragment, registry credential,
arbitrary URL, or browser-selected image. The updater independently verifies the
plan signature, trusted GitHub Actions workflow identity, repository, tag, commit,
image signatures and digests, compatibility, and local deployment identity before
allowing a preflight to pass. Release assets follow the official Sigstore bundle
verification model and GitHub's digest-pinned container publication contract.
The release workflow creates and signs these canonical assets before the GitHub Release
is public. It first creates an exact tag/SHA draft, uploads both files, downloads and
byte-compares them, verifies the Sigstore identity, and only then publishes the draft
in one transition. A retry may clean an interrupted draft upload and resume only that
exact draft; it must revalidate the plan and signature before publication. Once a
release is public, the workflow treats it as immutable. A missing, partial, duplicate,
or unexpected published asset set is never repaired under that tag; publish a new patch
release instead.

Changing **Settings → Organization → Updates & releases** changes the public source observation;
it does not silently change the updater's trusted publisher. A fork must be
explicitly bootstrapped with its own trusted repository and release-workflow
identity on the host.

The official supervisor deliberately has no container-registry credentials. Before
publishing an installable release, the repository owner must make the three GHCR
packages (`backend`, `webui`, and `updater`) public and prove each digest is anonymously
pullable. The release workflow checks that property before publication. The updater
pulls and inspects all three images after a job starts but before it changes the
running application; an unavailable or private package therefore fails the job
without mutating the deployment.

### Operator experience

The top bar may offer **Update vX.Y.Z** after the public, mutable Stable branch exposes
a newer root `VERSION`, that version resolves through an exact annotated `vX.Y.Z` tag
to an immutable commit, and the host reports the required supervisor capability. The
branch head remains observation-only and may advance after the tag; the candidate's
commit is the dereferenced tag commit. That offer is still not installation authority.
Selecting it causes the backend to derive the canonical immutable GitHub Release
assets and opens a signed supervisor preflight. Only a preflight with no blockers is
installable. It reports:

- target release version, tag, commit, channel, and repository plus current/target
  component versions and scope;
- signed plan and component identities, source-version compatibility, installed
  release and state-schema coherence, exact canonical Compose-file hash,
  single-replica Compose project/network/service shape, canonical PostgreSQL volume,
  Docker/Compose availability, durable authentication and PostgreSQL settings,
  PostgreSQL/updater health, and backup-capacity checks;
- the reason and remediation for every blocker or warning; and
- the planned backup and rollback behavior.

Known unsaved drafts block confirmation. Installation requires a built-in
`super_admin`, an active registered session, current token version, and recent
reauthentication. The request contains only the server-issued release identifier,
short-lived release-bound preflight token, and an idempotency key.
The backend separately authenticates, authorizes, and audits the operator for both
preflight and start; the supervisor token itself is not an operator identity token.

The updater then persists and reports these stages:

1. validate the signed release and local deployment;
2. pull and verify every digest before changing the running pair;
3. quiesce the backend writers;
4. create a PostgreSQL custom-format backup, record its SHA-256, and validate its
   catalog with `pg_restore --list`;
5. recreate the backend from the pinned digest and verify readiness plus exact
   version/channel/commit identity;
6. recreate the Web Console from its matching digest and verify health,
   `/release.json`, entry document, and installed Help Center;
7. observe the coherent release; and
8. commit a durable success receipt or automatically roll back.

The Console shows a persistent stage/progress view. A short backend disconnect is a
planned **Reconnecting after update** state, not a generic outage alarm. Closing or
reopening the tab does not cancel the job: the updater's host volume is
authoritative and the Console resumes from the active job when the backend returns.
After success, the browser repeats the no-store release-manifest, build-info,
readiness, and entry-document checks before reloading the same hash route.

The prior same-origin activation check remains a compatibility fallback for a
coherent backend/Web pair that an external deployment system already installed. It
does not convert mutable upstream source metadata into an install action.

### Automatic rollback and receipts

Before mutation the updater records the exact prior backend, Web, and updater image
IDs; the base Compose-file and environment-file SHA-256 values (never secret values);
the coherent application version, channel, and commit; the job identifier; and, after
quiescing, the verified backup path, size, and checksum. It does not claim to snapshot
rendered Compose or a database/server version. The signed v1 plan is restricted to
`migration.strategy=none`. Preflight proves the installed backend/Web schema-identity
labels match the signed target (except for the explicit legacy v0.1.1 bootstrap); it
does not introspect an independent database-migration ledger.

A signed-artifact or image pull/digest/label failure ends the job before application
mutation. Once switching begins, backup, handoff, recreation, readiness, release-
identity, Help Center, or observation failure triggers image rollback.

If an in-flight update fails after application switching has started, the updater
stops the candidate pair, restores the exact prior backend/Web images, leaves
PostgreSQL untouched, and verifies the old coherent release. Cancellation is accepted
only before switching and also restores image selection without rewriting the
database. The updater never deliberately leaves a mixed old/new pair. The final
receipt distinguishes **Update succeeded**, **Update failed; rollback succeeded**,
and **Rollback failed; manual recovery required**.

The catalog-verified quiesced PostgreSQL dump is retained as a break-glass recovery
artifact, but no automatic or post-success rollback consumes it. Restoring it after
the target backend accepted a write could discard valid data. This image-only
rollback contract is safe only inside the v1 `migration.strategy=none` compatibility
boundary. If a release changes persisted state incompatibly, one-click installation
and image rollback are both the wrong procedure; ship a forward fix or follow a
release-specific, operator-controlled restore plan.

**Upgrade and rollback: case threads and chat history.** Builds with the rebuilt
Workspace Chat keep that boundary on PostgreSQL: after an image-only rollback the older
build still reads and writes case discussion threads and chat transcripts. It does not
know the conversation-level fields those builds add, so its first chat write for a user
drops that user's conversation pins, linked reports, time ranges, and usage totals; the
transcripts and the reports themselves remain. It does not know the pin exemption
either: those builds let up to 10 pinned conversations sit beyond the 50-conversation
limit, so the older build's first saved answer for a user with more than 50
conversations deletes that user's oldest conversations (by last activity, pinned ones
included) until 50 remain. Before rolling back, ask users with more than 50
conversations to export the extra conversations they want to keep (history row menu →
**Export**) and delete them. On the Elasticsearch state backend, which has no
supervised rollback, the new storage form is one-way: after a manual rollback, case
threads and chat history appear empty and the older build's next write removes them.
See
[Known limitations](../releases/known-limitations.md#rollback-loses-chat-and-thread-data).

No updater can make a host power loss, full disk failure, corrupt storage device, or
external registry/network outage literally fail-proof. The supported contract is
fail-closed and idempotent, with host-durable job state across browser/backend
reconnects and ordinary supervisor-process restarts. It also creates a verified backup
and automatically restores prior application images for supported failures.

Updater self-replacement is coordinated by a restartable helper container whose
name-swap transaction is idempotent. After an ordinary helper-process, Docker-daemon,
or host restart, it observes the existing container names and immutable image IDs,
then resumes the replacement or restores the prior healthy supervisor. The durable
ledger, selected override, backup, and recorded prior image IDs remain recovery
evidence. A host, Docker installation, or Docker metadata/storage failure that prevents
all containers from running still requires ordinary host-level disaster recovery; the
updater does not claim zero downtime or immunity from loss of its trusted host.

### Updater retention and capacity

Version 0.2.0 does **not** automatically prune updater jobs, preflights, cached signed
plans and signature bundles, deployment snapshots/receipts, or PostgreSQL backups.
The reference deployment keeps updater state in the persistent
`agentic-soc-updater-state` volume and verified dumps in the separate
`agentic-soc-updater-backups` volume. Accumulation is intentional in this release:
monitor free bytes and inodes for both volumes, include them in the operator's backup
and capacity alerts, and do not interpret a terminal Console status as permission to
delete its underlying evidence.

Never remove or rotate away:

- an active job, its lifecycle marker, or any state needed for its restart;
- the latest terminal job record and the `last-job` reference used to report it;
- the current installed release's signed plan, deployment snapshot, receipts, prior
  image identity, active override, or other evidence that still carries rollback
  authority;
- a terminal job whose exact `job_id` and terminal status have not yet been mirrored
  into the application's append-only audit; or
- a verified break-glass backup or related artifact that remains inside the site's
  backup, incident, legal-hold, or rollback-retention policy.

Archive or remove eligible history only after **all** of these are true: a later
successfully installed release has superseded the record's rollback authority; the
exact terminal outcome is present in application audit; and the operator's backup and
retention policy permits disposal. Version 0.2.0 provides no supported online,
per-record cleanup command, so do not delete individual live-volume files while the
supervisor is running or infer eligibility from age alone.

Safe automatic pruning requires a future versioned acknowledgement and retention
protocol between the updater and backend. That protocol must durably bind the exact
job and terminal transition to its mirrored audit event, identify which snapshot and
artifacts still authorize rollback for the installed release, carry policy/hold
decisions, and make selection plus deletion crash-safe and replay-safe. Until both
sides can prove those facts, age-, count-, or status-only pruning could erase the only
restart, audit, or recovery evidence and therefore remains intentionally absent.

## Manual deployment upgrade procedure

Use the manual path for the first bootstrap, unsupported deployments, or a release
that correctly reports **Manual upgrade required**:

1. Read the release notes and limitations for both versions.
2. Capture `/api/health/build-info` and exact image digests.
3. Stop or quiesce ingestion as required by the state backend.
4. Create and verify a state backup plus a separate secret/config backup.
5. Pull/build the exact accepted release artifacts.
6. Apply only explicitly documented configuration and migration changes.
7. Start state dependencies, backend, Web, then the updater where supported.
8. Require readiness and coherent release identity before traffic.
9. Validate login, sources/cursors, a synthetic case, cost ledger, notifications,
   installed Help Center, and updater capability.
10. Retain old artifacts and the verified backup until the observation window closes.

## Changes that need attention when upgrading to this build

This build (version `0.2.2`, which also carries every change of 0.2.1, of 0.2.0 and of the
never-tagged 0.1.13 candidate, described in the sections below) adds no new index or table and
no migration step you run by hand. On a PostgreSQL database that has not yet run 0.2.0 or later,
its first start widens one column in place (see [The audit id column](#the-audit-id-column)).
It changes these behaviours, which operators should know about before upgrading.

### Changes made for 0.2.2

Version 0.2.2 adds no key-value namespace, index, table or migration, and it changes no updater
protocol, signed plan schema or frozen Compose base. On Elasticsearch it adds one property to the
cases index through the cases mapping extension it already has (a property that exists is never
changed): `selection_facts`, an object stored and never indexed, because it holds rule names and
techniques your sources sent. It records what the runbook selection read when a new case was
investigated. When the mapping cannot be proven to hold it, the case store leaves the facts out
and logs it once, and the case's selection reads them as not recorded.
`deploy/mappings/tlsoc-agent-cases.template.json` matches. There is no operator step.

Read these before upgrading:

- **abuse.ch lookups need a key.** URLhaus, ThreatFox and MalwareBazaar were keyless and on by
  default. abuse.ch has required a free Auth-Key since 30 June 2025, so keyless lookups already
  came back without an answer; from this release the three send nothing and show **Needs key**
  until the key is saved. Save it once, in any of their panels or as `TLSOC_ABUSECH_AUTH_KEY`
  in `.env` (a key saved only in the Console lasts until the backend restarts), and all three
  run. A deployment that already sets the key sees no change. See
  [abuse.ch needs a key](../intelligence/enrichment.md#abusech-needs-a-key).
- **A poll reads up to the moment it starts.** Each poll of an Elasticsearch source reads up to
  this server's present time and never past it, so a sender whose clock runs ahead can no
  longer move a feed's read position into the future and make later events skip. An event
  dated in the future waits for its time, and Test connection's **Future-dated events** check
  counts such events. A read position an earlier version already moved ahead is not rewound:
  that feed resumes when the time passes it, and **Poll preview** warns about it meanwhile.
  Keep this server's clock synchronised, because a clock that runs behind delays every event
  by as much. See
  [Events dated in the future are not in cases yet](troubleshooting.md#events-dated-in-the-future-are-not-in-cases-yet).
- **Held-back event investigations start again on PostgreSQL.** The pass that starts event
  investigations held back by the per-tick cap or by the events share of the AI budget could
  not read its queue on PostgreSQL. It now reads it, so the first ticks after the upgrade can
  start investigations that were waiting, within the same caps and budget. See
  [Event cases that wait for budget room did not start on PostgreSQL](troubleshooting.md#event-cases-that-wait-for-budget-room-did-not-start-on-postgresql).
- **A push source's severity ladder maximum is applied once.** It was applied a second time by
  every later reader, so a push source with a ladder maximum, such as 10 for CEF, read every
  event as Critical. Pull sources are unchanged. See
  [Severity is read once](../sources/presets.md#severity-is-read-once).
- **A pushed record without a readable time is dated.** It takes the time in the message, the
  queue's time or the time it arrived, in that order, where it used to be dated at epoch 0. So
  rule clusters of such records (no address, user or host) that shared one bucket at epoch 0
  start new cases after the upgrade. See
  [The time of a pushed record](../sources/presets.md#the-time-of-a-pushed-record).
- **OpenSearch and Wazuh say they cannot be read yet.** This backend reads Elasticsearch only,
  as in 0.2.1; the connector catalogue and the connection form now say so before you add one,
  and `GET /api/connectors` marks both with `read_support` `not_yet`.
- **Teams channels keep their format.** A Teams channel saved before 0.2.2 keeps sending the
  older message card until you change its **Message format**; a new channel sends an Adaptive
  Card to a Workflows webhook (`payload_format` `adaptive_card`). See
  [Microsoft Teams](../administration/notifications.md#microsoft-teams).
- **How a runbook is chosen.** The new `runbooks.selection` block chooses among the Published
  runbooks. Rules, the default, chooses as 0.2.1 did, so nothing changes until an administrator
  chooses Weighted score or AI picks from a shortlist (which makes a model call on a close call,
  in the daily AI budget). The quality rule that let those two through, which leaves out a
  misleading pick Rules makes too, was set after the second set of test cases was read. Similar
  description is held back: `PUT /api/settings` naming `similar` answers `422`. A rule in
  Applies when that starts with `pattern:` is now a
  [rule name pattern](../intelligence/runbooks.md#rule-name-patterns): a stored runbook whose
  rule id starts with `pattern:` now matches rule names by it, and the backend logs each such
  Published version at startup. A case created before the upgrade has no selection facts.
- **Guided tours.** Each new account is offered the Console tour once. Existing accounts are
  not offered one; every tour stays in the Help Center, search and page help. See
  [Guided tours](../getting-started/tours.md).

### Rolling back from 0.2.2

Every field 0.2.2 stores is additive, and the earlier builds ignore fields they do not know. The
rollback lane boots the previous release pinned in `scripts/rollback_previous_release.json`
(`v0.2.0` in this build) on data this build wrote, and checks what it keeps. For this release it
proves that:

- the previous release's full save of a case drops its selection facts, and back on this build
  that case's selection reads them as not recorded;
- the previous release keeps the `runbooks.selection` block and its values, because it keeps
  preference keys it does not model;
- the previous release compares a `pattern:` rule as a literal, so a runbook named by patterns
  does not match there, and it matches again on the return; and
- a Teams channel keeps its `payload_format`.

From 0.2.1's code, not from the lane, a rollback to 0.2.1 also:

- sends the older message card to every Teams channel, whatever its `payload_format`;
- runs URLhaus, ThreatFox and MalwareBazaar as keyless again: without a key abuse.ch does not
  answer them, and with `TLSOC_ABUSECH_AUTH_KEY` set they send it as before;
- stops applying a push source's records list, severity values and the time chain, so a push
  source with a severity ladder maximum reads its events as Critical again;
- no longer bounds a poll at its start, so a sender whose clock runs ahead can move a feed's
  read position into the future again; and
- chooses every runbook by its Applies when conditions, as Rules does, whatever method
  `runbooks.selection.mode` names.

### Changes made for 0.2.1

Version 0.2.1 adds three key-value namespaces: `runbook_trials`, for the runbook trials and
their records, which a cases reset clears; `source_tests`, for each source's last Test
connection report and key check, which the sources reset and the factory reset clear; and
`hunts`, for the daily event review's schedule, reports, lead index, lead day documents,
metrics months and suppressions, whose reports, leads and metrics the cases and sources resets
remove (the schedule and suppressions stay) and which the factory reset clears. It adds no
index, table or migration, and it changes no updater protocol, signed plan schema or frozen
Compose base. On Elasticsearch it adds properties to two existing mappings, each through the
one additive extension its contract already has (a property that exists is never changed):

- **The cases index** gains `member_count` (`long`) and, on each evidence item,
  `evidence.event_refs` (an object of keyword fields: `source_id`, `index`, `id`, `cited`,
  `read_ref`), `evidence.read_refs` (`keyword`) and `evidence.queries` (stored, never indexed,
  because it holds query renderings with values from your logs). When the mapping of
  `evidence.queries` cannot be proven, the case store leaves it out of the stored case and the
  references stay. `deploy/mappings/tlsoc-agent-cases.template.json` matches.
- **The config index** extension, which Round 15 added for the screenshot field
  `case_file_data`, now adds every missing property of the config mapping: among them the
  eight opaque fields of the `hunts` namespace (`hunt_schedule_json`, `hunt_report_json`,
  `hunt_report_detail_json`, `hunt_index_json`, `hunt_lead_index_json`, `hunt_leads_json`,
  `hunt_metrics_json`, `hunt_suppressions_json`), as text that is never indexed, so a daily
  report of up to 256 KiB is not indexed as text. A field an earlier write already mapped
  another way is left as it is (writes still work) and logged.

There is no operator step for either. Read these before upgrading:

- **Investigations keep their original log access, with a new audit row and a shared limit.**
  `investigator_logs.mode` stays `v1` (the case's own source over the last 24 hours); reading
  all log sources is opt-in in **Settings → Advanced → Investigator log access** (see
  [What the investigator reads](../analyst/investigation.md#what-the-investigator-reads)).
  On the default path too, every investigation read now writes an `ES_QUERY` audit row before
  it is sent and an outcome after it, so the audit log grows by about one row a read, and chat,
  investigations, the daily event review and trial investigations share one read limit per
  source, `caps.max_log_reads_per_minute_per_source` (120 a minute in each backend process,
  10 to 6,000), with chat first; a read over it reports "Not read: the source is busy." and is
  not sent. `caps.max_log_reads_per_investigation` (12) bounds an investigation that reads all
  sources. A malformed stored value of either reads its default; a write out of range answers
  422.
- **The daily event review is off.** It reads your SIEM on a schedule, so it stays off until
  someone with `hunts:manage` turns it on from **Triage → Workspace → Hunts** after a passing
  source test (see [Daily event review](../analyst/daily-event-review.md)). The new `hunts`
  grants (`read`, `run`, `manage`) are in the built-in roles; a custom role needs them added.
  `PUT /api/settings` refuses a change to `hunting` (`409 hunting_moved`); the plan is edited
  through `PUT /api/hunts/schedule`. `POST /api/jobs` refuses the new job kind `hunt_run`
  (`422 hunt_run_not_submittable`).
- **Chat and the Health page.** The chat page is rebuilt (its conversations, reports and
  settings carry over; a stored **Comfortable** width now caps charts and tables at 48rem),
  and **Settings → Organization → Health** is new, for every reader of Settings.

- **A source key goes only to its own address.** A source with its own URL that relied on
  the deployment's read key reads **Error** until it gets its own key. A source whose
  connection settings could not be used, which was silently reading the deployment's
  cluster, now reads **Error** with the reason. A CA certificate on an http address is
  ignored. A key lost at a restart shows as lost until it is entered again. Changing a saved
  source's address needs the key for the new address (`422 source_key_required`), and a key
  with more access than Agentic SOC allows is refused when a new or changed connection is
  saved (`422 source_key_too_powerful`); a saved source with such a key keeps polling with
  an Error finding. Saving the primary source no longer rewrites the deployment's own
  Elasticsearch connection, and choosing the deployment's connection on a source clears
  that source's own key. Open **Sources** after the upgrade and run **Test now** on each source
  (see [Sources](../sources/index.md)). Scripts and API clients change too:
    - Changing `es_url` to another endpoint through `POST /api/setup/secrets` now needs,
      for each read or management key the deployment holds, the key for the new address or
      a null to clear it, and no source may use the deployment's address with a key of its
      own; otherwise it answers `422 deployment_key_required` and changes nothing.
    - A new or changed source key (`es_api_key`) sent in a source's config goes to the
      in-memory secret tier at that save, so it is entered again after a restart like every
      other source key. A key stored in a config before the upgrade keeps working, unseen,
      until it is replaced or cleared. `PUT /api/settings` refuses a new key in a source's
      config with `422 source_secret_in_settings`; enter it on the source's page.
    - A secret field stored in a source's config (a RabbitMQ URL, a webhook token) is no
      longer cleared by sending it empty or leaving it out. Clear it with `secrets:
      {"<field>": null}` on `POST /api/sources`.
    - A webhook that holds a source key in its config and is turned into a pull type needs
      the key for its address, or `secrets: {"es_api_key": null}`, in the same save.
    - Write an IPv4 source address as four decimal numbers (`10.0.0.5`). A number in another
      form, and a URL with a backslash, a space or an unusual character, is refused.
- **Event clusters go to an investigation on a signal.** Only a deployment with a feed
  explicitly declared as **Events** changes: its event clusters now go to an investigation
  when a signal fires instead of on the routing score, and the rest wait as Event activity in
  Case Manager. **Settings → Advanced → Event routing** says "Changed on upgrade" until an
  admin changes the mode or chooses **Keep On a signal**; **On the routing score** restores
  the earlier behaviour. Feeds that declare no role keep the routing score, and the same
  group lists their sources. Event investigations stop at 60% of the AI budget by default
  (`budget.events_share`). An open candidate from before the upgrade gains its origin on its
  next event-born attach, so until then it stays in Active and on the SLA clock. See
  [Automation](../automation/index.md#event-routing).
- **Audit times follow your time zone.** The Audit log's times follow the **Appearance**
  time zone (Local by default) instead of Audit's own UTC default, and the page offers an
  earlier UTC choice back once.
- **`POST /api/connectors/test` is deprecated.** It keeps its answer shape, is audited as
  `source.tested` and answers `409 source_demo_active` while Demo Mode is on; scripts move to
  `POST /api/sources/test`.

- **A fresh sign-in checks the second factor.** For an account with two-factor sign-in,
  `POST /api/auth/reauth` needs a current authenticator code or a recovery code beside the
  password. A script that confirms its identity for such an account sends the optional
  `code` field (see [Authentication](../administration/authentication.md#mfa)).
- **Runbook requests are larger.** A runbook library request may be up to 5 MiB. The
  bundled Web UI proxy allows it on `/api/runbooks`; a reverse proxy of your own needs the
  same allowance, or a long runbook save fails with HTTP 413.
- **The guidance limit is a setting.** `runbooks.investigator_guidance_max_chars` is 6,000
  characters by default. A Published version over it guides people only. Raise
  `caps.max_tokens` with a higher limit (see
  [Runbooks](../intelligence/runbooks.md#limits)).
- **Rolling back to 0.2.0** keeps every runbook and run readable, and the N to N-1 rollback
  lane proves that 0.2.0 boots healthy on this release's data and keeps the daily event
  review's plan, reports and job rows; see
  [Rolling back to 0.2.0](../releases/known-limitations.md#rolling-back-to-020) for what it
  keeps and drops, and what 0.2.0 refuses after the runbook limits grew.

### Changes made for 0.2.0

Version 0.2.0 adds no key-value namespace, index or table. Read these before upgrading:

- **Set the repository first.** Add
  `AGENTIC_SOC_UPDATE_REPOSITORY=ARYDESTROYER/Kavach-AgenticSOC` to `.env`, in exactly
  that letter case, before the bootstrap. It refuses to run without it and prints the
  line to add (see [The repository was renamed](#the-repository-was-renamed)). A
  deployment that is not on the reference PostgreSQL Compose stack shows **Updates
  unavailable** in the top bar, and its update panel says "This deployment cannot update
  itself"; upgrade it by hand.
- **Reads need their grant.** With role-based access on, every read asks for the grant of
  the data it returns. The built-in roles hold every such grant; a custom role without
  one now gets `403` on that read (see
  [Permissions](../reference/permissions.md#read-grants-on-every-read)). The Standup now
  needs `metrics:view`, and the Models page `models:read`.
- **Account rules the server enforces.** An account an administrator created or reset
  must change its password before any other request (`403 password_change_required`). A
  password reset signs the account out everywhere, and changing your own password signs
  out your other sessions. Ten wrong second-factor codes lock second-factor checks for
  the account for 5 minutes, doubling up to an hour. Only a stored Super admin with a
  fresh sign-in can change single sign-on, and an SSO default role or group mapping must
  be a built-in role.
- **No refresh tokens.** `POST /api/auth/refresh` is deprecated and answers `401
  session_invalid`. A client signs in again when its access token expires.
- **Reinvestigation.** `POST /api/cases/{case_id}/reinvestigate` answers `409
  investigation_running` while a run on the case is in progress and `409
  open_case_exists` for a closed case whose events another open case holds; `wait:
  false` answers `202` at once. A script that reinvestigated a case twice in a row must
  wait for the first run.
- **Recorded inputs.** Cases scored by 0.2.0 keep their risk inputs, each decision records
  the thresholds it compared in its audit row, and each new usage-ledger row records its
  rates. Older records are not backfilled and read "not recorded".
- **Elasticsearch cases index.** At startup the backend adds two mappings to the cases
  index template and to every live cases index that lacks them: `risk_breakdown.inputs`,
  stored but never indexed, and `awaiting_reason`, text with a `keyword` subfield, the
  same as the mapping Elasticsearch made for it before. There is no operator step. When
  the mapping cannot be added (the client may not read or change templates, or the call
  fails), the case store leaves the inputs out, logs it once, and such cases read "not
  recorded".
- **What's new.** After the update, each person sees a short What's new welcome once
  after signing in. Accounts created after the update start with it marked as seen.
- **Communication.** The **Notifications** navigation group is now **Communication**,
  with **Inbox** and **What's new**. Its stored id is unchanged.
- **Case Manager.** Cases have six tabs on Alt+1 to Alt+6: Alt+2 now opens Evidence,
  Alt+4 Response and Alt+5 Activity, and Chat moved to Alt+6. Old `#/case_manager` links
  with a `tab` keep working.

### The audit id column

In every published release up to v0.1.12, the PostgreSQL `audit.id` column is a 32-bit
integer, while the strict
audit path writes a larger key. On its first start on an existing PostgreSQL database,
this build widens the column and its sequence to `bigint` in place. PostgreSQL rewrites
the table to do it and holds an exclusive lock on it meanwhile, so the first start takes
longer on a large audit table, and audit writes wait until it is done.

Measured at release preparation with the backend's own migration code on PostgreSQL
16.15 with its default settings, on a 4 vCPU virtual machine with 16 GB of memory, on an
audit table built like v0.1.1's and filled with rows shaped like its poll row:

| Audit rows | Table and indexes | Widening |
| --- | --- | --- |
| 1,000,000 | 0.61 GB | 4.9 s and 4.1 s (two runs) |
| 5,000,000 | 3.06 GB | 25.0 s |
| 10,000,000 | 6.12 GB | 44.3 s |

The time follows the table's size on disk, 7 to 8 seconds per GB there; other disks and
larger rows change it. Read the size of yours with
`SELECT pg_size_pretty(pg_total_relation_size('audit'));`. The rewrite needs free disk
about the size of the table. Ten million rows stay well inside the signed plan's
300-second backend rollout timeout, so 0.2.0 keeps that timeout.

On a very large audit table, stop the backend and run the widening yourself in a
maintenance window before the upgrade, then start the backend again. A backend that
stays up while the column changes fails each pooled connection's next query once.

```sql
ALTER TABLE audit ALTER COLUMN id TYPE bigint;
ALTER SEQUENCE audit_id_seq AS bigint;
```

The backend then finds the column already widened and does nothing. If the widening
fails at startup, the backend still starts, logs the error with these statements, and
`GET /api/diagnostics/health` reports the schema migration as failed: strict audit
writes, such as approving or rejecting a proposal, fail until you apply it. SQLite and a
fresh PostgreSQL database need nothing.

### Rolling back from 0.2.0

Every field 0.2.0 stores is additive, and the earlier builds ignore fields they do not
know. The rollback lane boots the previous release pinned in
`scripts/rollback_previous_release.json` on data this build wrote, and checks what it
keeps. After an image-only rollback and the return:

- **Recorded risk inputs** are lost on every case the earlier build saves again. Back on
  this build, such a case reads "not recorded" and its explanation uses today's weights.
- **Second-factor lock counters** reset.
- **Usage-ledger rows** are append-only and keep their rate fields.
- **What's new markers** survive, because the earlier build keeps unknown personal
  preference keys.
- **The read grants and the server-side forced password change** revert while the
  earlier build runs: a custom role without a read grant can read again, and an account
  flagged to change its password is not held to it. The lane runs with sign-in off, so it
  does not prove these two; they follow from the earlier build's code.
- **The `audit.id` column** stays `bigint`. It is never narrowed again.
- **The in-memory investigation list** is lost, as on any restart.

The rollback to v0.1.1 was rehearsed at release preparation from source on PostgreSQL:
v0.1.1 boots healthy on the data 0.2.0 wrote and reads and writes cases and audit rows,
but its graceful stop, and any settings save it makes, reset every setting it does not
model. Before rolling back to v0.1.1, note the settings you changed in 0.2.0 and set them
again after the return. The full result is in
[Known limitations](../releases/known-limitations.md#rolling-back-to-v011-resets-the-settings-it-does-not-model)
and the [0.2.0 release record](../releases/0.2.0.md#rollback).

### Round 15 changes

Round 15 (built as the 0.1.13 candidate, now part of 0.2.0) adds no database migration,
index or table. Case
screenshots and the auto-close review ledger live in two new key-value namespaces,
`case_files` and `auto_close_review`. Read these before upgrading:

- **Role-based access has its own switch.** **Settings → Security & access → Roles &
  permissions** turns it on or off, and so does `PUT /api/rbac` (stored role Super admin
  and a recent sign-in). `PUT /api/settings` answers `409 rbac_switch_moved` when a body
  would change `rbac.enabled`, and any other changed `rbac` field (`roles`, `resources`,
  `custom_roles`, `denies`, `default_role`) now needs `roles:manage` and a fresh sign-in.
  A script that sends the whole settings document with `rbac.enabled` unchanged keeps
  working. See [Turn on role-based access](../administration/users-rbac.md#turn-on-role-based-access).
- **New permission `team:view`.** SOC managers and Auditors get it by default (Super
  admins hold every grant). A stored role override that names other resources keeps it.
  While role-based access is off, Team activity is still limited to accounts whose
  stored role is Super admin, SOC manager or Auditor. That limit covers the page only:
  every account then still holds `audit:view` and `users:manage`, so it can read the same
  rows in the Audit log or change its own role. Turn role-based access on to keep
  per-person work private.
- **Only a Super admin manages Super admin accounts.** Giving an account the Super admin
  role, or changing, disabling or deleting an account that has it, now needs a caller
  whose stored role is Super admin and a recent sign-in (`403 super_admin_only`
  otherwise). A script that used a SOC manager's account for this needs a Super admin's.
- **Two new settings, on by default.** `team_activity.enabled` (the Team activity page)
  and `auto_close_review` (5% of automatic closes, at most 10 a day and 3 per rule,
  expiring after 7 days). The review sample starts with the first automatic close after
  the upgrade; earlier closes are never sampled. Neither changes a case decision.
- **Front proxy body size.** A case screenshot is uploaded as one request of up to
  3 MiB. The bundled Web UI allows it on that path; a TLS proxy in front of the Console
  needs `client_max_body_size 3m` or more, or uploads fail with HTTP 413.
- **Elasticsearch config index.** At startup the backend adds the `binary` mapping of the
  new `case_file_data` field to the config index; there is no operator step. If it cannot,
  it logs a warning and uploads still work, at the indexing cost described in
  [Health, backup, and restore](health-backup.md#case-screenshots-in-the-backup).
- **Audit rows for human case work.** New rows from case actions, assignments, tags,
  comments and grades carry a structured `case.*` action, the case as target, the request
  context and the changes; bulk actions add `run_id` `bulk-<id>`. Their `action_type`,
  `surface` and `result_summary` are unchanged, so existing filters and parsers keep
  working, and older rows are not rewritten.
- **Attribution and re-investigation.** With sign-in on, the actor of a comment, tag
  change or assignment, and the stored comment author, are the signed-in person. Rebuilding
  a case after a new investigation keeps its owner, comments, grades, status history,
  acknowledgement and an analyst's disposition.
- **Feedback statistics.** `GET /api/feedback/stats` averages each sub-score over the
  grades that rated it and adds three `*_rated` counts; grades recorded by an auto-close
  review are left out of it.

### Rolling back from Round 15

The previous release pinned for the rollback lane (`45a4c31`, the Round 14 build) does
not carry the preferences forward contract, and it rewrites the settings document without
the keys it does not model. After an image-only rollback and the return:

- `team_activity` and `auto_close_review` read as their defaults again (both on, with the
  default sample rate and caps). Note any values you changed before the rollback and set
  them again after the return.
- `rbac.enabled` is kept, because the earlier build models it, and that build changes it
  through `PUT /api/settings` again.
- Screenshots and the review ledger stay in the store and are not shown while the earlier
  build runs. Its own `cases` reset does not know them and leaves them; the next `cases`
  reset on this release removes them.
- A grade recorded by an auto-close review loses its `origin` and `review_id` fields the
  first time the earlier build saves that case, but the case history keeps the review
  event, so this build still recognises it as a review grade and keeps it out of the
  agent statistics. While the earlier build runs, its own statistics count it.
- The structured audit fields, `actions_taken` and `review_via` on history entries stay
  stored; the earlier build ignores them.

### Round 14 changes

Round 14 (built as the same candidate) adds no database migration, index or table. Its
new state lives in the existing key-value store. Read these before upgrading:

- **Elasticsearch audit mapping.** New audit rows carry structured fields (outcome,
  actor type, action, client, session, target, changes, request id, run id), and the
  shipped audit template turns date detection off. On an Elasticsearch state backend
  upgraded from an earlier build, bootstrap applies it itself at every start since 0.2.0,
  with the management key's documented grants (`manage_index_templates` and `manage` on
  `tlsoc-agent-*`). It adds the missing audit properties and `date_detection: false` to
  the stored `tlsoc-agent-audit-template`, and keeps everything else that template holds,
  the Storage & retention lifecycle settings included. It adds the same to every existing
  audit index. It only adds: a property that is already mapped is left as it is, and
  nothing is reindexed or rolled over. The manual step in
  [Applying the Round 14 audit template](#applying-the-round-14-audit-template) below is a
  fallback, needed only when the backend logs one of these warnings:
  - "Audit template tlsoc-agent-audit-template could not be read" or "could not be
    updated" (the management key may not read or write templates);
  - "Audit index mappings could not be read" or "Audit index ... mapping could not be
    extended";
  - "Audit index ... already maps ... another way", where rolling the audit write index
    over is enough.

  Until the mapping is extended, a date-like value in a new audit row (a runbook review
  date, a runbook id such as `2026-10-28`) can map a field as a date, and later
  audit-first writes then answer `503 audit_unavailable`. A deployment whose audit index
  was first created by Round 14 or later needs nothing; PostgreSQL and SQLite need
  nothing.
- **Settings and other changes are recorded first.** A settings save, a user or role
  change, a source change, a runbook or dashboard change and every job file download now
  write their audit row before the change takes effect. When the audit log cannot be
  written, the change is not made and the request answers `503 audit_unavailable`
  (before Round 14 a settings save went through and its audit row was best-effort).
  Sign-ins, sign-outs and session events are never blocked. Settings saves that race
  each other can answer `409 settings_conflict`. See the list in the
  [API reference](../reference/api.md#writes-that-are-recorded-first).
- **Client addresses in the audit log.** New rows record the client address, taken
  from `X-Forwarded-For` only when the request came through a proxy named in the backend
  setting `TRUSTED_PROXIES` (default `tlsoc-webui`, the bundled Web UI). A deployment
  with another proxy or load balancer in front adds it there; see
  [Configuration](../reference/configuration.md#trusted-proxies-for-the-audit-log).
  The address and the user agent are personal data, kept as long as the audit log.
- **Chat limits version 2.** The Chat assistant's "Timeouts and capacity" defaults are
  tripled: 12 lookups at once, 45 seconds per lookup, 900 seconds before a silent model
  call counts as stalled, 12 questions at once per user and 48 per backend. A stored
  value that still equals the Round 12 default (4, 15, 300, 4, 16) moves once, in both
  limits modes; a value an administrator chose stays. One limitation: a value an
  administrator chose that happens to equal the old default cannot be told apart from it
  and moves once. The report summary wait stays capped at 280 seconds. See
  [Configuration](../reference/configuration.md#chat-assistant-bounds).
- **One Runbooks feature.** The earlier response procedures and reference runbooks are
  one feature, **Intelligence → Runbooks**. On the first start, every stored procedure
  and reference runbook is converted once into a runbook, by the system actor
  `runbook_migration`, before the library is used:
  - a converted document that passes the checks is **Published**, marked Imported and
    due for review at once; one that does not is a **Draft** with its problems listed;
  - a document that was never used before the upgrade lands as a Draft and never
    matches until someone publishes it: one whose id a bundled document of its own kind
    owned (renamed `<id>-imported`), and, when a procedure folder was configured, every
    procedure stored in the database (only the folder was read before);
  - match conditions are carried over by meaning: beside a rule or another hard
    condition, techniques become the runbook's coverage, and tags or keywords are left
    out (they would otherwise stop it ever matching); a condition that cannot be kept
    and whose loss would widen the match makes the runbook a Draft, so trusted guidance
    never reaches more cases than before;
  - nothing is dropped: every move is written in the runbook's import notes, and every
    conversion is recorded in the audit log ("Runbook converted", "Runbook not
    converted", "Runbook conversion finished");
  - the knowledge index is then rebuilt from Published runbooks only. Until that
    finishes, no text from before the upgrade is served to the investigator or chat as
    trusted.
  The library shows a one-time note with the counts and a **Show imported** filter.
  Review each imported runbook: the investigator now reads each step's title and focus
  line.
- **Runbooks attach to cases.** By default, the matching Published runbook attaches to
  every case that needs a person, and the built-in Generic incident runbook attaches
  when nothing else matches (Settings → Integrations → Runbooks). A runbook never closes
  a case. Closing a case by hand with required steps still open asks for a short reason,
  which is recorded; it never blocks the close.
- **Runbooks can shift the verdict mix.** By default the investigator is also given the
  Published runbook that specifically matches a case (its rules, techniques or other
  conditions) as trusted guidance, with the runbook's search phrases. That text can
  change the verdict the agent returns, and so which cases close automatically; the
  close and escalate decision itself is unchanged. The Generic incident fallback is
  never given to the investigator as guidance (no runbook block and no extra searches):
  it is a checklist for people. A Round 14 Testing build did give it to the
  investigator, and on a staging copy that moved about half of the FALSE_POSITIVE
  verdicts to NEEDS_HUMAN. A case whose rules no specific runbook covers gets no runbook
  guidance. Like every Published runbook, its text stays in the knowledge search while
  `runbooks.rag_corpus` is on, so a case's own search can still return a passage of it.
  To give the agent no runbook guidance, set `runbooks.investigator_guidance: false`
  (**Guide the agent with the matching runbook** in Settings); to keep runbook text out
  of its knowledge search as well, also set `runbooks.rag_corpus: false` (**Use
  Published runbooks in retrieval**). The built-in Generic incident runbook is now
  version 2: two of its escalation lines name evidence of harm instead of conditions
  most alerts meet.
- **Settings keys from earlier versions.** `playbooks.enabled: false` becomes
  `runbooks.investigator_guidance: false`; the earlier `runbooks.enabled: false` (stop
  reference runbook retrieval) and `rag.use_runbooks: false` become
  `runbooks.rag_corpus: false`. The new `runbooks.enabled` is always on after the
  upgrade. See [Configuration](../reference/configuration.md#runbooks).
- **Permissions.** Stored grants and denies that name `playbooks` keep working in every
  layer (role overrides, the resource layer, denies and custom roles) and are read as
  `runbooks`: `playbooks:manage` also gives the new `runbooks:publish`, and a stored
  `runbooks:manage` grant gains `runbooks:publish` once (a stored deny of manage denies
  publish too), so no role loses or gains the ability to make runbook text trusted.
  After the first load, a `runbooks` entry wins over a `playbooks` key kept beside it.
  `runbooks:run` is new and granted to every built-in role except auditor, and
  `audit:export` is new for super admin, SOC manager and auditor. See
  [Permissions](../reference/permissions.md#grants-stored-before-round-14).
- **Discounted inference moved.** The Flex and Batch policy is now in **Settings →
  General → Discounted inference** and saves with Settings, so it needs
  `settings:manage` (on the Jobs page it needed `models:manage`). Every built-in role
  holds both grants or neither.
- **HTTP changes.** `GET /api/playbooks`, `GET /api/playbooks/{id}`,
  `/api/playbooks/coverage` and `/api/playbooks/selection/{case_id}`, and `?shape=v1` on
  `GET /api/runbooks` and `GET /api/runbooks/{id}`, answer from the runbook library in
  the earlier shape for one release, with `Deprecation` headers. Every write of the
  earlier shapes, including `POST /api/cases/{case_id}/run-playbook`, answers `410
  runbooks_moved`: an old-shape write cannot be honoured without making unreviewed text
  trusted. Update scripts to the `/api/runbooks` routes. See
  [Retired procedure routes](../reference/api.md#retired-procedure-routes).
- **Automation rules that ran a procedure now attach a runbook.** A case-automation rule
  with the action stored as `run_playbook` keeps its stored form, but it now attaches
  the runbook its target became (at no model cost) instead of starting a new
  investigation. A target that is unknown, a Draft or retired is skipped and recorded as
  "Runbook not attached" (`run.attach_skipped`), and the rule list shows "Needs a
  runbook" beside it.
- **Audit log page.** The audit log is server-paged with three scopes; `GET /api/audit`
  keeps every earlier parameter's meaning, but a call without `scope` now returns 100
  rows by default and at most 200 per call (a larger `limit` is clamped, never refused),
  with a `next_cursor`, instead of up to 500 at once. Audit exports are a new job kind
  that needs `audit:export` and a fresh sign-in.
- **Dashboards and navigation.** The landing page is unchanged. The navigation's
  Overview entry now opens the Dashboards library, and the Automated scans page is gone
  (`#/scans` opens Case Manager filtered to cases the agent closed).
- **Sign-in notice.** The automatic sign-out notice no longer states how long the
  session lasted; `/api/auth/me` still sends `lifetime_seconds` for API clients.

#### Applying the Round 14 audit template

Run these only when the backend logged one of the warnings above, with the management
API key (its `manage_index_templates` cluster grant and `manage` on `tlsoc-agent-*` cover
both calls). A build before 0.2.0 could not apply the upgrade itself; on such a build,
run them before the backend starts. `ES_URL`, `ES_CA_CERT`
and `TLSOC_ES_MGMT_API_KEY` stand for your cluster's URL, its CA file and the encoded
management key:

```bash
curl --cacert "$ES_CA_CERT" -H "Authorization: ApiKey $TLSOC_ES_MGMT_API_KEY" \
  -X PUT "$ES_URL/_index_template/tlsoc-agent-audit-template" \
  -H 'Content-Type: application/json' \
  --data-binary @deploy/mappings/tlsoc-agent-audit.template.json
curl --cacert "$ES_CA_CERT" -H "Authorization: ApiKey $TLSOC_ES_MGMT_API_KEY" \
  -X POST "$ES_URL/tlsoc-agent-audit/_rollover"
```

The first call replaces the stored audit template with the shipped one; the second makes
a new audit write index from it, so every row from then on is mapped with date detection
off. Earlier indices keep their mapping.

**If Storage & retention is active.** Applying Storage & retention on Elasticsearch adds
its lifecycle policy to this same template (the `index.lifecycle.name` and
`index.lifecycle.rollover_alias` settings). The shipped file has no lifecycle settings,
so the first call above drops them, and the index the rollover creates is not managed by
the policy. Look at the stored template before the first call:

```bash
curl --cacert "$ES_CA_CERT" -H "Authorization: ApiKey $TLSOC_ES_MGMT_API_KEY" \
  "$ES_URL/_index_template/tlsoc-agent-audit-template"
```

If its `template.settings` show a `lifecycle` entry, do one of these:

- Keep the policy through the step: in a copy of the shipped file, add the two lifecycle
  settings the stored template shows to `template.settings`, and send that copy in the
  first call instead. With the policy Agentic SOC applies, the settings read:

  ```json
  "settings": {
    "number_of_shards": 1,
    "number_of_replicas": 0,
    "index.lifecycle.name": "tlsoc-agent-ledgers-hot-warm",
    "index.lifecycle.rollover_alias": "tlsoc-agent-audit"
  }
  ```

- Or put the policy back afterwards: once the backend has started, open
  **Settings → Organization → Storage & retention** and use **Apply supported
  lifecycle** again. That puts the policy back on the audit template and on every audit
  index, including the one the rollover created. Until then, Storage & retention shows
  the lifecycle as drifted rather than active.

**Confirming the upgrade.** Check that `GET _index_template/tlsoc-agent-audit-template`
shows `"date_detection": false` under `template.mappings`, and that the audit write index
shows it too: `GET _alias/tlsoc-agent-audit` names the index with
`"is_write_index": true`, and `GET <that index>/_mapping` shows
`"date_detection": false`. When both do, nothing more is needed, whether bootstrap or the
manual fallback made the change.

### Rolling back from Round 14

A build before Round 14 predates the rollback forward-compatibility contract (see
[Rollback](#rollback)), so three things it finds in Round 14 data break it. Check for
them on a copy of the data before an image-only rollback to such a build:

- **An audit export job puts it in safe-stop.** The earlier build cannot read a job
  record of the `audit_export` kind, treats the whole job registry as corrupt and starts
  in factory-reset safe-stop: every route, `/api/health/ready` included, answers
  `503 factory_reset_in_progress`, and the container reports unhealthy. Read-only check
  on PostgreSQL:
  `SELECT j.value->>'kind', count(*) FROM kv, json_each(kv.value->'jobs') j WHERE kv.namespace='jobs' AND kv.key='jobs' GROUP BY 1;`.
  There is no product way to remove such a record from the earlier build; removing it
  by hand edits durable state and needs explicit approval.
- **Its knowledge projection is refused.** The earlier build rebuilds 9 legacy runbook
  chunks against the 51 `runbook-library:` chunks Round 14 wrote, refuses the projection
  at the retention floor (`RAG projection REFUSED (retention_floor)`), serves no runbook
  passage and re-embeds the corpus on every investigation. Lowering
  `rag.min_projection_retention` to `0` on that build lets its projection through.
  This needs a working settings API, so resolve the audit export safe-stop first. Set it
  back to `0.5` (or the value it had) as soon as you return to Round 14 or later: the
  value is kept in the shared preferences, and `0` leaves every knowledge source without
  its retention floor.
- **Its graceful stop drops runbook settings.** It rewrites the preferences document
  from its own schema: every `runbooks.*` setting is removed, so after returning to
  Round 14 they read as their defaults again. Note the values first (**Settings →
  Integrations → Runbooks**) and set them again after the return.

Apart from those, an image-only rollback to a build before Round 14 keeps working,
with these effects:

- The stored procedure and reference runbook documents were never changed, so the
  earlier build finds them as they were. Runbooks written or published in Round 14, and
  runs on cases, stay in the store unused.
- Stored `playbooks` grants and the `run_playbook` automation rules are read as before.
  A `runbooks:publish` or `runbooks:run` grant means nothing to the earlier build.
- New audit rows keep their extra fields; the earlier build ignores them.
- Chat limits that Round 14 saved keep the lookup timeout (45 s), the stall timeout
  (900 s) and the backend-wide limit (48 questions). Lookups at once and questions per
  user read as 8 and 10, the earlier build's maximums, instead of 12. Set them by hand if
  other values are wanted.

### Round 12 and Round 13 changes

These earlier changes in the same candidate still apply:

- **Chat limits migrate once.** The stored chat configuration moves to **Unlimited**
  per-question limits on first read unless an administrator had changed a per-question
  limit; then it stays **Bounded** with those values. The old defaults for the model
  call timeout (30 → 300 seconds, Unlimited only) and the questions-at-once bounds
  (2 → 4 per user, 8 → 16 per backend) move to the new ones. Review **Settings →
  General → Chat assistant** after the upgrade. See
  [Configuration](../reference/configuration.md#chat-assistant-bounds).
- **Chat is outside the AI budget, daily and monthly.** Chat calls are never blocked by
  the daily or the monthly AI budget (`budget.daily_usd`, `budget.monthly_usd`), and
  their spend no longer counts toward either. Chat is still metered and shown on the
  Cost page. Its only spending bound is the optional daily chat spending limit
  (`chat_agent.chat_daily_cap_usd`, off by default) in the same settings section; there
  is no monthly chat limit. If you relied on the monthly budget as a hard ceiling for
  all AI spend, set the daily chat limit or a provider-side budget.
- **Sign-in cookies.** A sign-in without **Remember me** now uses a browser-session
  cookie instead of a persistent 12-hour cookie, and `AUTH_TOKEN_HOURS` now sets the
  token lifetime of those sign-ins only; a remembered sign-in lasts the policy's
  remembered duration (24 hours by default, at most 24). Users who relied on staying
  signed in across browser restarts should use **Remember me**. Bearer-token API clients
  are unaffected by the cookie change; their token lifetime is `AUTH_TOKEN_HOURS`, now
  at most 144 hours.
- **`AUTH_TOKEN_HOURS` is capped at 144 hours.** A value above 144 is reduced to 144,
  with a warning at startup, so a revoked token can never outlive its session-registry
  record. This applies to every token, including the bearer tokens of API clients and
  automation: a deployment that set, for example, `TLSOC_AUTH_TOKEN_HOURS=720` now
  issues tokens that expire after 6 days, so schedule re-authentication accordingly.
- **Remember me needs HTTPS.** It is offered only when the server marks cookies as
  secure (`AUTH_COOKIE_SECURE=true` behind TLS), or on a direct request from the server
  itself, unless an administrator allowed it on plain HTTP
  (`session_policy.remember_me.allow_insecure_http`, not recommended). A reverse proxy
  on the backend's own host must send `X-Forwarded-For` (or another forwarding header),
  or it looks like a local browser; the bundled Web container already does. See
  [Security hardening](security.md#session-lifetimes).
- **Dashboard counts.** The Open cases stock and the case totals on **Analytics →
  Metrics** are exact store-wide counts at any size. Every Overview figure for the
  selected window and the heavier rollups analyse up to 20,000 cases per window instead
  of a fixed newest page; a larger window shows lower bounds (`≥`) and withholds rates.
  Some figures on large stores therefore change on upgrade. The Overview tile **False
  Positive Rate** is now labelled **AI-verdict FP rate**, and the Metrics tile **Total
  cases (7d)** is now **Total cases (all time)**, which is what it always counted.
- **Chat storage.** Every new Workspace answer is also stored in full in its own
  document in the existing chat namespace (an exchange document, a running
  conversation summary, step results, and a small live-state document per user), and
  answer ratings in a new `chat_feedback` namespace. Nothing is removed from existing
  conversations. These use the existing KV store and never add Elasticsearch mapping
  fields.

### Rolling back past Round 12

An image-only rollback to an earlier build keeps working, with these losses:

- **Long answers and long conversations.** The earlier build reads only the compact
  copy kept in the conversation row. Answers longer than 24,000 characters end at that
  length with a "truncated" marker, the oldest messages of a long conversation appear
  as short previews, and in a conversation that grew past 140 messages the oldest
  messages, which this build moved to archive pages, are not shown.
  Rolling forward again restores the full text, except for conversations the earlier
  build answered in after it trimmed them to its own 100-message window.
- **New fields.** The earlier build drops the conversation summary marker on its next
  write for a user and ignores the running and unread state; the stored summaries,
  ratings, and step results stay in the store, unused, until a later build reads them
  again.
- **Chat limits.** The earlier build ignores `limits_mode` and the daily chat spending
  limit, applies its own per-question limits again, and counts chat against the daily
  AI budget.
- **Sign-in.** Remembered sessions keep working until their token expires (at most
  24 hours), under the earlier build's idle limit; new sign-ins get the earlier build's
  persistent cookie.

The Elasticsearch storage-form notes for case threads and chat history from the
earlier chat rebuild still apply; see
[Known limitations](../releases/known-limitations.md#rollback-loses-chat-and-thread-data).

## Observe upstream source revisions

Open **Settings → Organization → Updates & releases** to configure the public
GitHub repository and the branch used for each release channel. Fresh installations
observe:

```text
Repository: https://github.com/ARYDESTROYER/Kavach-AgenticSOC
Stable branch: main
Testing branch: Testing
Check interval: 360 minutes
```

The backend checks public GitHub metadata through a fixed, bounded, read-only path.
For both channels it reads the branch head and root `VERSION`. For Stable it also
requires an exact annotated `vVERSION` tag and dereferences that tag to its immutable
commit. The branch head remains source-observation metadata; the tag commit is the only
commit projected into a supervised update candidate. Results are cached for the
configured interval and exposed to authenticated operators. Discovery does not clone,
pull, execute, build, deploy, restart, migrate, promote, or roll back anything. The
browser never contacts GitHub directly. Operators can use **Check now** after saving
changed repository or branch settings; the manual endpoint has its own short cooldown.

A newer observed SemVer, or a different SHA on the same current version, may produce
a **Source available** section in the release badge's popover, marked by a dot on the
badge. The section links to the immutable public commit and explicitly means “source
exists upstream,” not “this deployment can update.” Older versions are never offered as upgrades. Network/rate-limit
failures do not interrupt the Console; a last verified observation may remain visible
as stale.

The blue **Update vX.Y.Z** action may appear when the saved Stable observation
identifies a newer SemVer, its annotated tag resolves to an immutable commit, and the
isolated updater reports the required capability. Source discovery alone never
authorizes installation. Selecting the action derives the canonical immutable release
assets for that exact tag commit and starts preflight; the updater then
independently verifies the signed tag workflow identity, release plan, component
signatures and digest identities, compatibility range, backup readiness, and runtime
shape. Confirmation remains unavailable until every blocker is cleared. After job
creation, it pulls the images and inspects their actual labels before application
mutation.

!!! important "Static-asset retention is part of a graceful rollout"

    An open tab may still request an old lazy-loaded hashed asset before the operator
    activates the new release. The reference one-click, single-container updater
    force-recreates the Web service and cannot retain the prior container's chunks or
    provide blue-green serving. A short reconnect or old-chunk miss is therefore a
    documented limitation: save work before updating and reload if an old chunk is
    unavailable. Sites that require zero-downtime asset continuity must use an
    operator-owned external deployment with retained artifacts or blue-green serving;
    that topology is outside the supported one-click profile.

Release observation and supervised installation are independent of the runbook library
under **Intelligence → Runbooks**: an update never edits, publishes or retires a runbook;
see [Runbooks](../intelligence/runbooks.md).

## Rollback

Rollback is not merely starting an older image. A newer version may have written state
that older code does not understand. Version 0.2 does not provide a general schema
migration framework. The v1 supervisor therefore accepts only signed plans whose
migration strategy is `none`, verifies a PostgreSQL custom-format backup before
switching, and retains it only for explicit break-glass recovery. Automatic in-flight,
cancellation, and deliberate post-success rollback restore the prior application
images without rewriting PostgreSQL or discarding post-snapshot writes. Any release
that needs a schema migration is blocked from one-click installation and must follow
a release-specific manual procedure.

### Rollback forward compatibility

From this build on, the running build tolerates and keeps what a newer build wrote, so
the release after it can be rolled back to it with an image-only rollback:

- **Jobs of an unknown kind.** A well-formed job record of a kind this build does not
  know is kept exactly as stored through every registry write. It is never run, listed
  or cancelled here, it counts toward the 1,000-job capacity, and it is pruned like any
  other record once its status is terminal. It never puts startup into safe-stop; only a
  corrupt record (not an object, or missing what makes it a job) still does.
- **Preference keys it does not model.** A settings save keeps every stored key this
  build does not model, at the top level and inside each settings section, and keeps a
  stored value it only clamped for its own use (a chat limit above its ceiling) unless an
  administrator changed that value. A migration stamp keeps only a newer build's valid
  stamp; a malformed one is saved as the stamp this build set, so a once-only migration
  does not run again on every load. A save whose read of the stored document fails
  writes nothing rather than erase what it would have kept. Keys this build retired
  on purpose (`playbooks.llm_select`) are not brought back. Items of a list (sources,
  rules) are saved as this build models them.
- **Intentional knowledge corpus migrations.** A release that replaces a knowledge
  source's documents with a new document-id scheme records a marker (the KV namespace
  `rag_corpus_migration`, one document per source naming its scheme and the schemes it
  replaced). The projection guard reads it on either side of the migration: another
  build's marked documents are replaced rather than counted as a shrink, so no
  retention-floor refusal and no re-embedding on every investigation. A projection
  reaching zero is still refused, and an unmarked shrink still trips the floor.

The CI rollback lane (`scripts/rollback_lane.py`) boots this release on PostgreSQL,
writes the data it introduces (an audit export job, the migrated runbook corpus, changed
`runbooks.*` settings), then boots the previous release pinned in
`scripts/rollback_previous_release.json` on that data and checks health, the corpus and
the settings, and finally boots this release again. A second scenario repeats the steps
with this release as the previous one and plants synthetic future data (an unknown job
kind, unknown preference keys, a marker-identified corpus) that it must keep, so the lane
gates this release's own forward contract whatever the pin is. When a release is cut, pin
it as the previous release for the next one, and set `forward_contract` to `true` once
the pinned release carries this contract, so the pinned scenario plants that data too.

Stable fixes start on a focused branch from the affected source, merge into
`Testing`, pass the same acceptance gate, and promote forward to `main` as a patch
release. Emergency timing may shorten review, but it must not reverse the permanent
Testing-to-Stable direction or patch only `main`.

See [Version 0.2](../releases/0.2.md),
[Documentation versions](../releases/documentation-versions.md), and
[Health, backup, and restore](health-backup.md).
